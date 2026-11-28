import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { pool } from '../src/config/database.js';
import { config } from '../src/config/env.js';
import { createProductApp } from '../src/app.js';
const enabled =
  process.env.SMARTBILL_TEST_DATABASE === '1' && process.env.DB_NAME === 'smartbill_test';
let server, base, cookie, invoiceId, version;
const xml = `<HDon><DLHDon><TTChung><KHHDon>C26THT</KHHDon><SHDon>00002924</SHDon><NLap>2026-10-17</NLap><DVTTe>VND</DVTTe></TTChung><NDHDon><NBan><MST>6000518360</MST><Ten>Công ty mẫu A</Ten></NBan><NMua><MST>6001396732</MST><Ten>Công ty mẫu B</Ten></NMua><DSHHDVu><HHDVu><THHDVu>Phân bón</THHDVu><SLuong>10</SLuong><DGia>10000</DGia><ThTien>100000</ThTien><TSuat>5%</TSuat></HHDVu></DSHHDVu><TToan><TgTCThue>100000</TgTCThue><TgTThue>5000</TgTThue><TgTTTBSo>105000</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>`;
async function api(path, { method = 'GET', body, auth = true, origin } = {}) {
  const headers = {};
  if (auth && cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + '/api' + path, {
    method,
    headers,
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { r, data };
}
async function ready(id) {
  for (let n = 0; n < 60; n++) {
    const { data } = await api('/invoices/' + id);
    if (['ready', 'failed'].includes(data.processing_state)) return data;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Không xử lý xong tài liệu trong kiểm thử.');
}
before(async () => {
  if (!enabled) return;
  for (const name of ['001_initial.sql', '002_purchase_bills_reconciliation.sql']) {
    await pool.query(await readFile(new URL(`../db/${name}`, import.meta.url), 'utf8'));
  }
  await pool.query('TRUNCATE users CASCADE');
  server = createProductApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  config.origins.add(base);
});
after(async () => {
  if (server)
    await new Promise((r) => {
      server.close(r);
      server.closeAllConnections();
    });
  await pool.end();
});
test(
  'MVC API + PostgreSQL thật: tài khoản, trích xuất XML, phiên bản, bằng chứng và xét duyệt',
  { skip: !enabled },
  async () => {
    assert.equal((await api('/invoices', { auth: false })).r.status, 401);
    assert.equal(
      (await api('/auth/login', { method: 'POST', origin: 'https://untrusted.example', body: {} }))
        .r.status,
      403,
    );
    const account = {
      name: 'Người kiểm tra',
      email: `test-${randomUUID()}@smartbill.local`,
      password: randomUUID(),
    };
    const setup = await api('/auth/setup', { method: 'POST', body: account });
    assert.equal(setup.r.status, 200);
    assert.equal(setup.data.user.role, 'operator');
    assert.match(setup.r.headers.get('set-cookie'), /HttpOnly/);
    cookie = setup.r.headers.get('set-cookie').split(';')[0];
    assert.equal((await api('/auth/setup', { method: 'POST', body: account })).r.status, 409);
    assert.equal(
      (
        await api('/auth/login', {
          method: 'POST',
          body: { ...account, password: 'incorrect-password' },
        })
      ).r.status,
      401,
    );
    const upload = new FormData();
    upload.append('file', new Blob([xml], { type: 'application/xml' }), 'sample.xml');
    const created = await api('/invoices', { method: 'POST', body: upload });
    assert.equal(created.r.status, 202);
    invoiceId = created.data.id;
    let i = await ready(invoiceId);
    assert.equal(i.processing_state, 'ready', i.processing_error);
    assert.equal(i.data.total, '105000');
    assert.equal(i.validation_state, 'passed');
    assert.equal(i.extraction.method, 'xml');
    version = i.data_version;
    assert.equal((await api('/documents/' + i.document_id, { auth: false })).r.status, 401);
    assert.equal((await api('/documents/' + randomUUID())).r.status, 404);
    assert.equal(
      (await api('/invoices/' + invoiceId, { method: 'PUT', body: { data: i.data, version: 999 } }))
        .r.status,
      409,
    );
    i.data.sellerAddress = 'Địa chỉ mới';
    const saved = await api('/invoices/' + invoiceId, {
      method: 'PUT',
      body: { data: i.data, version },
    });
    assert.equal(saved.r.status, 200);
    version = saved.data.version;
    assert.equal(version, 2);
    const missingEvidence = new FormData();
    for (const [k, v] of Object.entries({
      version,
      outcome: 'MATCH',
      note: 'Đã đối chiếu dữ liệu hóa đơn',
    }))
      missingEvidence.append(k, v);
    assert.equal(
      (
        await api(`/invoices/${invoiceId}/manual-verification`, {
          method: 'POST',
          body: missingEvidence,
        })
      ).r.status,
      400,
    );
    const unavailable = new FormData();
    for (const [k, v] of Object.entries({
      version,
      outcome: 'UNAVAILABLE',
      note: 'Cổng chưa trả kết quả đối chiếu, lưu để xử lý sau',
    }))
      unavailable.append(k, v);
    assert.equal(
      (
        await api(`/invoices/${invoiceId}/manual-verification`, {
          method: 'POST',
          body: unavailable,
        })
      ).r.status,
      201,
    );
    assert.equal(
      (
        await api(`/invoices/${invoiceId}/review`, {
          method: 'POST',
          body: { version, action: 'submit' },
        })
      ).r.status,
      200,
    );
    assert.equal(
      (await api('/invoices/' + invoiceId, { method: 'PUT', body: { data: i.data, version } })).r
        .status,
      409,
    );
    const noReason = await api(`/invoices/${invoiceId}/review`, {
      method: 'POST',
      body: { version, action: 'accept' },
    });
    assert.equal(noReason.data.error.code, 'REASON_REQUIRED');
    assert.equal(
      (
        await api(`/invoices/${invoiceId}/review`, {
          method: 'POST',
          body: {
            version,
            action: 'accept',
            reason: 'Đã đọc bản gốc và chấp nhận hồ sơ nội bộ; chưa đối chiếu nguồn',
          },
        })
      ).r.status,
      200,
    );
    i = (await api('/invoices/' + invoiceId)).data;
    assert.equal(i.review_state, 'accepted');
    assert.equal(i.checks[0].outcome, 'UNAVAILABLE');
    assert.ok(i.events.some((e) => e.action === 'review_accept' && e.details.selfReview));
    assert.equal(
      (
        await api(`/invoices/${invoiceId}/review`, {
          method: 'POST',
          body: { version, action: 'reopen' },
        })
      ).r.status,
      200,
    );
    const mismatch = new FormData();
    for (const [k, v] of Object.entries({
      version,
      outcome: 'MISMATCH',
      note: 'Thông tin số hóa đơn không khớp với nguồn đã kiểm tra',
    }))
      mismatch.append(k, v);
    mismatch.append(
      'evidence',
      new Blob([Buffer.from('89504e470d0a1a0a00000000', 'hex')], { type: 'image/png' }),
      'evidence.png',
    );
    assert.equal(
      (await api(`/invoices/${invoiceId}/manual-verification`, { method: 'POST', body: mismatch }))
        .r.status,
      201,
    );
    await api(`/invoices/${invoiceId}/review`, {
      method: 'POST',
      body: { version, action: 'submit' },
    });
    const blocked = await api(`/invoices/${invoiceId}/review`, {
      method: 'POST',
      body: { version, action: 'accept', reason: 'Lý do chưa đủ để bỏ qua nguồn không khớp' },
    });
    assert.equal(blocked.data.error.code, 'SOURCE_MISMATCH');
    await api(`/invoices/${invoiceId}/review`, {
      method: 'POST',
      body: { version, action: 'reopen' },
    });
    const badFile = new FormData();
    badFile.append('file', new Blob(['not pdf']), 'fake.pdf');
    assert.equal((await api('/invoices', { method: 'POST', body: badFile })).r.status, 400);
    const duplicate = new FormData();
    duplicate.append('file', new Blob([xml]), 'same-invoice.xml');
    const dupe = await api('/invoices', { method: 'POST', body: duplicate });
    const duplicateInvoice = await ready(dupe.data.id);
    assert.equal(duplicateInvoice.processing_state, 'ready', duplicateInvoice.processing_error);
    assert.ok(duplicateInvoice.findings.some((f) => f.code === 'DUPLICATE_INVOICE'));
    assert.equal(
      (
        await api(`/invoices/${dupe.data.id}/review`, {
          method: 'POST',
          body: { version: 1, action: 'submit' },
        })
      ).data.error.code,
      'VALIDATION_BLOCKED',
    );
    assert.equal((await api('/invoices?q=' + encodeURIComponent("' OR 1=1 --"))).r.status, 200);
    assert.equal((await api('/dashboard')).data.total, 2);
    assert.match((await api('/invoices/export.csv')).data, /MST người bán/);
    const badConfirmation = await api('/auth/register', {
      method: 'POST',
      body: {
        name: 'Tài khoản B',
        email: 'new-account@smartbill.local',
        password: randomUUID(),
        confirmPassword: 'different-password',
      },
    });
    assert.equal(badConfirmation.data.error.code, 'PASSWORD_CONFIRMATION_MISMATCH');
    const duplicateEmail = await api('/auth/register', {
      method: 'POST',
      body: { ...account, confirmPassword: account.password },
    });
    assert.equal(duplicateEmail.r.status, 409);
    assert.equal(duplicateEmail.data.error.code, 'EMAIL_IN_USE');
    const accountB = {
      name: 'Người vận hành B',
      email: `second-${randomUUID()}@smartbill.local`,
      password: randomUUID(),
      role: 'admin',
    };
    const registered = await api('/auth/register', {
      method: 'POST',
      body: { ...accountB, confirmPassword: accountB.password },
    });
    assert.equal(registered.r.status, 201);
    assert.equal(registered.data.user.role, 'operator');
    assert.equal('password_hash' in registered.data.user, false);
    cookie = registered.r.headers.get('set-cookie').split(';')[0];
    assert.equal((await api('/dashboard')).data.total, 0);
    assert.equal((await api('/invoices')).data.total, 0);
    assert.equal((await api('/invoices/' + invoiceId)).r.status, 404);
    assert.equal((await api('/documents/' + i.document_id)).r.status, 404);
    assert.equal(
      (await api('/invoices/' + invoiceId, { method: 'PUT', body: { version, data: i.data } })).r
        .status,
      404,
    );
    const ownUpload = new FormData();
    ownUpload.append('file', new Blob([xml]), 'own-invoice.xml');
    const ownCreated = await api('/invoices', { method: 'POST', body: ownUpload });
    const ownInvoice = await ready(ownCreated.data.id);
    assert.equal(ownInvoice.processing_state, 'ready');
    assert.equal(
      ownInvoice.findings.some((f) => f.code === 'DUPLICATE_INVOICE'),
      false,
    );
    assert.equal((await api('/dashboard')).data.total, 1);

    // Luồng bill mua hàng + tự động đối chiếu + cập nhật bill + đối chiếu lại + giữ lịch sử
    const invalidBillUpload = new FormData();
    invalidBillUpload.append('file', new Blob([xml], { type: 'application/xml' }), 'blocked.xml');
    invalidBillUpload.append(
      'bill',
      JSON.stringify({
        sellerName: '',
        sellerTaxCode: '',
        items: [{ description: 'Hàng hóa', quantity: '10', unitPrice: '10000' }],
      }),
    );
    const rejectedUpload = await api('/invoices', { method: 'POST', body: invalidBillUpload });
    assert.equal(rejectedUpload.r.status, 400);
    assert.equal(rejectedUpload.data.error.code, 'INVALID_BILL');
    assert.equal((await api('/invoices')).data.total, 1);

    const validBillUpload = new FormData();
    validBillUpload.append('file', new Blob([xml], { type: 'application/xml' }), 'with-bill.xml');
    validBillUpload.append(
      'bill',
      JSON.stringify({
        sellerName: 'Công ty mẫu A',
        sellerTaxCode: '6000518360',
        items: [{ description: 'Phân bón', quantity: '10', unitPrice: '10500' }],
      }),
    );
    const createdWithBill = await api('/invoices', { method: 'POST', body: validBillUpload });
    assert.equal(createdWithBill.r.status, 202);
    const reconciledInv = await ready(createdWithBill.data.id);
    assert.equal(reconciledInv.purchaseBill.totalAmount, '105000');
    assert.equal(reconciledInv.billReconciliation.status, 'MATCHED');
    assert.equal(reconciledInv.billReconciliation.history.length, 1);

    // Sửa bill làm lệch tổng tiền -> trạng thái NEEDS_RECONCILIATION -> đối chiếu lại -> AMOUNT_MISMATCH + giữ lịch sử 2 lượt
    const updatedBill = await api(`/invoices/${createdWithBill.data.id}/bill`, {
      method: 'PUT',
      body: {
        version: 1,
        bill: {
          sellerName: 'Công ty mẫu A',
          sellerTaxCode: '6000518360',
          items: [{ description: 'Phân bón', quantity: '10', unitPrice: '10000' }],
        },
      },
    });
    assert.equal(updatedBill.r.status, 200);
    assert.equal(updatedBill.data.version, 2);
    let afterBillEdit = (await api('/invoices/' + createdWithBill.data.id)).data;
    assert.equal(afterBillEdit.billReconciliation.status, 'NEEDS_RECONCILIATION');

    const rerunRes = await api(`/invoices/${createdWithBill.data.id}/bill-reconciliation/rerun`, {
      method: 'POST',
      body: { billVersion: 2, invoiceVersion: afterBillEdit.data_version },
    });
    assert.equal(rerunRes.r.status, 201);
    assert.equal(rerunRes.data.status, 'AMOUNT_MISMATCH');
    assert.equal(rerunRes.data.difference_direction, 'invoice_higher');
    assert.equal(rerunRes.data.difference_amount, '5000');
    afterBillEdit = (await api('/invoices/' + createdWithBill.data.id)).data;
    assert.equal(afterBillEdit.billReconciliation.status, 'AMOUNT_MISMATCH');
    assert.equal(afterBillEdit.billReconciliation.history.length, 2);

    // Lịch sử hoạt động nhóm theo từng hồ sơ invoice_id, sắp theo hoạt động mới nhất và phân trang sau khi nhóm
    const histInitial = await api('/history');
    assert.equal(histInitial.r.status, 200);
    assert.equal(histInitial.data.total, 2);
    assert.equal(histInitial.data.items.length, 2);
    assert.equal(histInitial.data.items[0].invoice_id, createdWithBill.data.id);
    assert.equal(histInitial.data.items[0].bill_reconciliation_status, 'AMOUNT_MISMATCH');
    assert.ok(histInitial.data.items[0].latest_activity_at);
    assert.equal(histInitial.data.items[1].invoice_id, ownInvoice.id);
    assert.equal(histInitial.data.items[1].bill_reconciliation_status, null);

    // Tạo hoạt động mới trên hồ sơ cũ hơn -> cập nhật thời điểm và đưa hồ sơ đó lên đầu, không thêm dòng trùng
    const editedOld = await api('/invoices/' + ownInvoice.id, {
      method: 'PUT',
      body: {
        version: ownInvoice.data_version,
        data: { ...ownInvoice.data, sellerAddress: 'Cập nhật địa chỉ mới' },
      },
    });
    assert.equal(editedOld.r.status, 200);
    const histAfterUpdate = await api('/history');
    assert.equal(histAfterUpdate.r.status, 200);
    assert.equal(histAfterUpdate.data.total, 2);
    assert.equal(histAfterUpdate.data.items.length, 2);
    assert.equal(histAfterUpdate.data.items[0].invoice_id, ownInvoice.id);
    assert.equal(histAfterUpdate.data.items[1].invoice_id, createdWithBill.data.id);

    // Kiểm tra phân trang sau khi nhóm theo invoice_id
    const histPage1 = await api('/history?page=1&pageSize=1');
    const histPage2 = await api('/history?page=2&pageSize=1');
    assert.equal(histPage1.data.total, 2);
    assert.equal(histPage1.data.items.length, 1);
    assert.equal(histPage1.data.items[0].invoice_id, ownInvoice.id);
    assert.equal(histPage2.data.items.length, 1);
    assert.equal(histPage2.data.items[0].invoice_id, createdWithBill.data.id);

    // Dữ liệu audit_logs nội bộ vẫn được giữ đầy đủ
    const ownDetail = (await api('/invoices/' + ownInvoice.id)).data;
    assert.ok(ownDetail.events.some((e) => e.action === 'invoice_updated'));

    assert.equal((await api('/auth/logout', { method: 'POST' })).r.status, 200);
    assert.equal((await api('/auth/me')).r.status, 401);
  },
);
