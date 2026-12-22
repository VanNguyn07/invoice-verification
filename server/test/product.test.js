import { createAiInvoiceFixtures } from './fixtures/ai-invoices.js';
import { signXml } from './fixtures/signed-xml.js';
import { getActiveXmlPortalCheck } from '../../client/src/utils/portal.js';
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
  for (const name of [
    '001_initial.sql',
    '002_purchase_bills_reconciliation.sql',
    '003_xml_reconciliation_and_connector.sql',
  ]) {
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

    // Sửa bill làm lệch tổng tiền -> tự động đối chiếu lại ngay -> AMOUNT_MISMATCH + giữ lịch sử 2 lượt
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
    assert.equal(afterBillEdit.billReconciliation.status, 'AMOUNT_MISMATCH');
    assert.equal(afterBillEdit.billReconciliation.history.length, 2);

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
    assert.equal(afterBillEdit.billReconciliation.history.length, 3);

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

    // Tiếp nhận chỉ với tài liệu chính (không cần XML và không cần bill) -> đối chiếu/xét duyệt không bị chặn, sau đó bổ sung XML & bill trong Workspace
    const pdfOnlyXml = xml.replace('<SHDon>00002924</SHDon>', '<SHDon>00003001</SHDon>');
    const onlyPrimaryForm = new FormData();
    onlyPrimaryForm.append(
      'file',
      new Blob([pdfOnlyXml], { type: 'application/xml' }),
      'only-primary.xml',
    );
    const onlyPrimaryCreated = await api('/invoices', { method: 'POST', body: onlyPrimaryForm });
    assert.equal(onlyPrimaryCreated.r.status, 202);
    let onlyPrimary = await ready(onlyPrimaryCreated.data.id);
    assert.equal(onlyPrimary.processing_state, 'ready', onlyPrimary.processing_error);
    assert.equal(onlyPrimary.xmlReference, null);
    assert.equal(onlyPrimary.xmlReconciliation, null);
    assert.equal(onlyPrimary.purchaseBill, null);

    // Gửi xét duyệt và chấp nhận nội bộ khi chưa có XML và chưa có bill
    const onlySubmit = await api(`/invoices/${onlyPrimary.id}/review`, {
      method: 'POST',
      body: { action: 'submit', reason: '', version: onlyPrimary.data_version },
    });
    assert.equal(onlySubmit.r.status, 200);
    const onlyAccept = await api(`/invoices/${onlyPrimary.id}/review`, {
      method: 'POST',
      body: {
        action: 'accept',
        reason: 'Hồ sơ chỉ có bản gốc PDF và đã kiểm tra đầy đủ theo nghiệp vụ.',
        version: onlyPrimary.data_version,
      },
    });
    assert.equal(onlyAccept.r.status, 200);
    assert.equal(onlyAccept.data.state, 'accepted');
    await api(`/invoices/${onlyPrimary.id}/review`, {
      method: 'POST',
      body: { action: 'reopen', reason: '', version: onlyPrimary.data_version },
    });

    // Bổ sung XML tham chiếu và bill mua hàng trực tiếp sau khi đã tạo hồ sơ -> tự động đối chiếu
    const attachXmlLater = new FormData();
    attachXmlLater.append(
      'file',
      new Blob([pdfOnlyXml], { type: 'application/xml' }),
      'later-ref.xml',
    );
    attachXmlLater.append('version', String(onlyPrimary.data_version));
    const attachedLaterRes = await api(`/invoices/${onlyPrimary.id}/xml`, {
      method: 'PUT',
      body: attachXmlLater,
    });
    assert.equal(attachedLaterRes.r.status, 200);
    assert.equal(attachedLaterRes.data.xmlReference.version, 1);
    assert.equal(attachedLaterRes.data.xmlReconciliation.status, 'MATCHED');

    const addBillLaterRes = await api(`/invoices/${onlyPrimary.id}/bill`, {
      method: 'PUT',
      body: {
        bill: {
          sellerName: 'Công ty mẫu A',
          sellerTaxCode: '6000518360',
          items: [{ description: 'Phân bón', quantity: '10', unitPrice: '10500' }],
        },
      },
    });
    assert.equal(addBillLaterRes.r.status, 200);
    const afterLaterAttachments = (await api('/invoices/' + onlyPrimary.id)).data;
    assert.equal(afterLaterAttachments.xmlReconciliation.status, 'MATCHED');
    assert.equal(afterLaterAttachments.billReconciliation.status, 'MATCHED');

    // Tiếp nhận cặp PDF/chính + XML sai lệch -> tự phát hiện MISMATCHED
    const mismatchedXml = xml.replace('<TgTTTBSo>105000</TgTTTBSo>', '<TgTTTBSo>109000</TgTTTBSo>');
    const previewForm = new FormData();
    previewForm.append('file', new Blob([mismatchedXml], { type: 'application/xml' }), 'ref.xml');
    const previewRes = await api('/xml/preview', { method: 'POST', body: previewForm });
    assert.equal(previewRes.r.status, 200);
    assert.equal(previewRes.data.data.total, '109000');
    assert.equal(
      previewRes.data.duplicate.seller_tax_code || Boolean(previewRes.data.duplicate),
      true,
    );

    const pairedUpload = new FormData();
    const primaryXml = xml.replace('<SHDon>00002924</SHDon>', '<SHDon>00002999</SHDon>');
    pairedUpload.append('file', new Blob([primaryXml], { type: 'application/xml' }), 'primary.xml');
    pairedUpload.append(
      'xmlFile',
      new Blob([mismatchedXml.replace('<SHDon>00002924</SHDon>', '<SHDon>00002999</SHDon>')], {
        type: 'application/xml',
      }),
      'ref-2999.xml',
    );
    const pairedCreated = await api('/invoices', { method: 'POST', body: pairedUpload });
    assert.equal(pairedCreated.r.status, 202);
    let paired = await ready(pairedCreated.data.id);
    assert.equal(paired.processing_state, 'ready', paired.processing_error);
    assert.equal(paired.xmlReference.data.number, '00002999');
    assert.equal(paired.xmlReconciliation.status, 'MISMATCHED');

    // Sai lệch PDF-XML chặn gửi xét duyệt
    const blockedSubmit = await api(`/invoices/${paired.id}/review`, {
      method: 'POST',
      body: { action: 'submit', reason: '', version: paired.data_version },
    });
    assert.equal(blockedSubmit.r.status, 409);
    assert.equal(blockedSubmit.data.error.code, 'XML_RECONCILIATION_MISMATCH');

    // Thay thế XML tham chiếu để khớp dữ liệu chính -> giữ nguyên dữ liệu chính, cập nhật xml_version và tự đối chiếu lại -> MATCHED
    const matchingRefForm = new FormData();
    matchingRefForm.append(
      'file',
      new Blob([primaryXml], { type: 'application/xml' }),
      'ref-match.xml',
    );
    matchingRefForm.append('version', String(paired.data_version));
    const replacedXml = await api(`/invoices/${paired.id}/xml`, {
      method: 'PUT',
      body: matchingRefForm,
    });
    assert.equal(replacedXml.r.status, 200);
    assert.equal(replacedXml.data.xmlReference.version, 2);
    assert.equal(replacedXml.data.xmlReconciliation.status, 'MATCHED');

    // Không cần bill mua hàng vẫn gửi xét duyệt được sau khi PDF-XML MATCHED
    const allowedSubmit = await api(`/invoices/${paired.id}/review`, {
      method: 'POST',
      body: { action: 'submit', reason: '', version: paired.data_version },
    });
    assert.equal(allowedSubmit.r.status, 200);
    assert.equal(allowedSubmit.data.state, 'pending');
    const reopened = await api(`/invoices/${paired.id}/review`, {
      method: 'POST',
      body: { action: 'reopen', reason: '', version: paired.data_version },
    });
    assert.equal(reopened.r.status, 200);

    // Gỡ bill khỏi hồ sơ ở bản nháp
    const removeBillRes = await api(`/invoices/${createdWithBill.data.id}/bill`, {
      method: 'DELETE',
    });
    assert.equal(removeBillRes.r.status, 200);
    assert.equal((await api('/invoices/' + createdWithBill.data.id)).data.purchaseBill, null);

    // Phiên SmartBill Connector: bảo vệ Origin, sai hóa đơn, thành công + tái sử dụng MST, chống replay
    const sessionRes = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    assert.equal(sessionRes.r.status, 201);
    const { token } = sessionRes.data;

    assert.equal(
      (
        await api('/connector/submissions', {
          method: 'POST',
          auth: false,
          origin: 'https://untrusted.example',
          body: { token, payload: {} },
        })
      ).r.status,
      403,
    );

    const wrongIdentityPayload = {
      capturedAt: new Date().toISOString(),
      page: {
        url: 'https://hoadondientu.gdt.gov.vn/',
        verificationTimestampText: '29/11/2026 02:00:00',
      },
      xmlSupplied: {
        sellerTaxCode: '6000518360',
        invoiceSymbol: 'C26THT',
        invoiceNumber: '00001111',
        totalAmountText: '105.000',
      },
      portalReturned: {
        issuanceAndCodeStatus: 'Hóa đơn đã được cấp mã của cơ quan thuế.',
        sellerTaxpayer: { taxCode: '6000518360', activityStatus: 'NNT đang hoạt động' },
      },
    };
    const mismatchSubmit = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token, payload: wrongIdentityPayload },
    });
    assert.equal(mismatchSubmit.r.status, 422);
    assert.equal(mismatchSubmit.data.error.code, 'CONNECTOR_IDENTITY_MISMATCH');

    const sessionRes2 = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    assert.equal(sessionRes2.r.status, 201);
    const validPayload = {
      capturedAt: new Date().toISOString(),
      page: {
        url: 'https://hoadondientu.gdt.gov.vn/',
        title: 'Tra cứu hóa đơn',
        verificationTimestampText: '29/11/2026 02:05:00',
      },
      xmlSupplied: {
        sellerTaxCode: '6000518360',
        invoiceSymbol: 'C26THT',
        invoiceNumber: '00002999',
        totalAmountText: '105.000',
      },
      portalReturned: {
        issuanceAndCodeStatus: 'Hóa đơn đã được cấp mã của cơ quan thuế.',
        sellerTaxpayer: {
          taxCode: '6000518360',
          name: 'Công ty mẫu A',
          activityStatus: 'NNT đang hoạt động',
        },
      },
    };
    const okSub = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: sessionRes2.data.token, payload: validPayload },
    });
    assert.equal(okSub.r.status, 200);
    assert.equal(okSub.data.xmlPortalOutcome, 'MATCH');
    assert.equal(okSub.data.companyOutcome, 'FOUND');
    const afterPortalDetail = await api(`/invoices/${paired.id}`);
    const latestPortalCheck = afterPortalDetail.data.checks.find((c) => c.kind === 'xml_portal');
    assert.equal(latestPortalCheck.result.portalReturned.totalAmountText, null);
    assert.equal(latestPortalCheck.result.portalDisplayed.totalAmountText, '105.000');
    assert.equal(latestPortalCheck.result.portalXmlReconciliation.status, 'INSUFFICIENT_DATA');
    assert.equal(latestPortalCheck.result.portalXmlReconciliation.summary.schemaVersion, 2);
    const totalField = latestPortalCheck.result.portalXmlReconciliation.fields.find(
      (f) => f.key === 'total',
    );
    assert.equal(totalField.status, 'matched');
    assert.equal(totalField.provenance, 'portal_displayed');
    assert.equal(totalField.independentlyVerified, false);

    // Gửi lặp lại y hệt kết quả trên cùng token đã hoàn tất -> idempotent 200, không tạo check trùng
    const idempotentRetry = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: sessionRes2.data.token, payload: validPayload },
    });
    assert.equal(idempotentRetry.r.status, 200);
    assert.equal(idempotentRetry.data.ok, true);
    assert.equal(idempotentRetry.data.idempotent, true);
    assert.equal(idempotentRetry.data.portalCheckId, okSub.data.portalCheckId);

    // Dùng lại token cũ với payload khác (capturedAt mới) -> 409 CONNECTOR_SESSION_USED
    const reuseRes = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: {
        token: sessionRes2.data.token,
        payload: { ...validPayload, capturedAt: new Date(Date.now() + 5000).toISOString() },
      },
    });
    assert.equal(reuseRes.r.status, 409);
    assert.equal(reuseRes.data.error.code, 'CONNECTOR_SESSION_USED');

    // Tạo phiên mới nhưng gửi lại ảnh chụp y hệt đã hoàn tất trước đó -> chống replay 409
    const sessionRes3 = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    const replayRes = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: sessionRes3.data.token, payload: validPayload },
    });
    assert.equal(replayRes.r.status, 409);
    assert.equal(replayRes.data.error.code, 'CONNECTOR_REPLAY_DETECTED');

    // Tạo phiên mới nhưng gửi ảnh chụp quá khứ (cũ hơn thời điểm tạo phiên) -> chống replay 409
    const sessionRes3b = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    const staleRes = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: {
        token: sessionRes3b.data.token,
        payload: {
          ...validPayload,
          capturedAt: new Date(Date.now() - 60_000).toISOString(),
        },
      },
    });
    assert.equal(staleRes.r.status, 409);
    assert.equal(staleRes.data.error.code, 'CONNECTOR_REPLAY_DETECTED');

    // Kiểm tra lại hợp lệ trong cùng ngày (verificationTimestampText chỉ có ngày DD/MM/YYYY) bằng phiên mới & ảnh chụp mới -> 200 OK
    const sessionRes4 = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    const freshRecheckPayload1 = {
      ...validPayload,
      capturedAt: new Date().toISOString(),
      page: { ...validPayload.page, verificationTimestampText: '29/11/2026' },
    };
    const recheck1 = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: sessionRes4.data.token, payload: freshRecheckPayload1 },
    });
    assert.equal(recheck1.r.status, 200);
    assert.notEqual(recheck1.data.portalCheckId, okSub.data.portalCheckId);

    const sessionRes5 = await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' });
    const freshRecheckPayload2 = {
      ...validPayload,
      capturedAt: new Date(Date.now() + 1000).toISOString(),
      page: { ...validPayload.page, verificationTimestampText: '29/11/2026' },
    };
    const recheck2 = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: sessionRes5.data.token, payload: freshRecheckPayload2 },
    });
    assert.equal(recheck2.r.status, 200);
    assert.notEqual(recheck2.data.portalCheckId, recheck1.data.portalCheckId);

    // Passive portal failures have no invoice grid; require explicit session/hash binding.
    for (const code of ['NOT_FOUND', 'CAPTCHA_REJECTED', 'NETWORK_ERROR', 'UNAVAILABLE']) {
      const session = (await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' }))
        .data;
      const payload = {
        capturedAt: new Date().toISOString(),
        page: { url: 'https://hoadondientu.gdt.gov.vn/' },
        binding: { sessionId: session.sessionId, xmlSha256: session.xmlSha256 },
        failure: { code, message: code === 'NOT_FOUND' ? 'Không tồn tại hóa đơn' : code },
      };
      const wrongBinding = await api('/connector/submissions', {
        method: 'POST',
        auth: false,
        origin: 'moz-extension://test-extension-id',
        body: {
          token: session.token,
          payload: { ...payload, binding: { ...payload.binding, xmlSha256: 'wrong-file' } },
        },
      });
      assert.equal(wrongBinding.r.status, 422);
      assert.equal(wrongBinding.data.error.code, 'CONNECTOR_BINDING_INVALID');
      const response = await api('/connector/submissions', {
        method: 'POST',
        auth: false,
        origin: 'moz-extension://test-extension-id',
        body: { token: session.token, payload },
      });
      assert.equal(response.r.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.xmlPortalOutcome, code === 'NETWORK_ERROR' ? 'ERROR' : code);
      const detail = (await api(`/invoices/${paired.id}`)).data;
      const check = detail.checks.find((c) => c.id === response.data.portalCheckId);
      assert.equal(check.result.failure.code, code);
      assert.equal(check.result.portalReturned.verifiedByPortalResponse, false);
      assert.equal(check.result.portalXmlReconciliation.status, 'INSUFFICIENT_DATA');
    }
    const staleSession = (
      await api(`/invoices/${paired.id}/connector-sessions`, { method: 'POST' })
    ).data;
    const signed = signXml(primaryXml);
    const replace = async (text) => {
      const form = new FormData();
      form.append('file', new Blob([text], { type: 'application/xml' }), 'signed-synthetic.xml');
      return api(`/invoices/${paired.id}/xml`, { method: 'PUT', body: form });
    };
    const signedRef = await replace(signed);
    assert.equal(signedRef.r.status, 200);
    assert.equal(signedRef.data.xmlReference.extras.signatureVerification.status, 'valid');
    const tampered = await replace(
      signed.replace('<TgTTTBSo>105000</TgTTTBSo>', '<TgTTTBSo>105001</TgTTTBSo>'),
    );
    assert.equal(tampered.r.status, 200);
    assert.equal(tampered.data.xmlReference.extras.signatureVerification.status, 'invalid');
    assert.equal(tampered.data.xmlReconciliation.status, 'MISMATCHED');
    assert.equal(tampered.data.xmlReference.digital_signature_verified, false);
    const replacedDetail = (await api(`/invoices/${paired.id}`)).data;
    assert.equal(getActiveXmlPortalCheck(replacedDetail), null);
    const staleSubmit = await api('/connector/submissions', {
      method: 'POST',
      auth: false,
      origin: 'moz-extension://test-extension-id',
      body: { token: staleSession.token, payload: validPayload },
    });
    assert.equal(staleSubmit.r.status, 409);

    // Synthetic-only cloud integration: bind authorization to the original primary bytes.
    const previousGemini = config.gemini;
    const nativeFetch = globalThis.fetch;
    const aiFixture = createAiInvoiceFixtures()[0];
    const cloudCalls = [];
    let failCloud = false;
    config.gemini = {
      ...previousGemini,
      enabled: true,
      apiKey: 'INTEGRATION_TEST_SECRET',
      model: 'gemini-3.8-flash',
    };
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
        cloudCalls.push({ url, options });
        if (failCloud) throw new Error('SENSITIVE_PROVIDER_BODY');
        if (!String(url).endsWith(':generateContent'))
          return new Response(
            JSON.stringify({
              supportedGenerationMethods: ['generateContent'],
              outputTokenLimit: 32768,
            }),
          );
        const request = JSON.parse(options.body);
        assert.deepEqual(
          Buffer.from(request.contents[0].parts[0].inlineData.data, 'base64'),
          aiFixture.bytes,
        );
        assert.equal(request.contents[0].parts[0].inlineData.mimeType, 'image/png');
        assert.equal(request.contents[0].parts.length, 2);
        assert.ok(!options.body.includes('REFERENCE BILL ONLY'));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        invoice: aiFixture.expected,
                        uncertainFields: ['items.0.quantity'],
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 300,
              candidatesTokenCount: 250,
              totalTokenCount: 550,
            },
          }),
        );
      }
      return nativeFetch(url, options);
    };
    try {
      const form = new FormData();
      form.append('file', new Blob([aiFixture.bytes], { type: 'image/png' }), 'synthetic-ai.png');
      form.append('cloudAiConsent', 'true');
      form.append(
        'xmlFile',
        new Blob([xml], { type: 'application/xml' }),
        'unrelated-reference.xml',
      );
      form.append(
        'bill',
        JSON.stringify({
          sellerName: 'REFERENCE BILL ONLY',
          sellerTaxCode: '0109998888',
          items: [{ description: 'Reference only', quantity: '1', unitPrice: '9999999' }],
        }),
      );
      const created = await api('/invoices', { method: 'POST', body: form });
      assert.equal(created.r.status, 202);
      const detail = await ready(created.data.id);
      assert.equal(detail.processing_state, 'ready', detail.processing_error);
      assert.equal(detail.data.number, aiFixture.expected.number);
      assert.equal(detail.data.sellerTaxCode, aiFixture.expected.sellerTaxCode);
      assert.equal(detail.data.total, aiFixture.expected.total);
      assert.equal(detail.data.items.length, 3);
      assert.equal(detail.extraction.method, 'gemini');
      assert.equal(detail.extraction.metadata.originalInvoice.discountAmount, null);
      assert.equal(detail.extraction.metadata.usage.totalTokenCount, 550);
      assert.ok(
        detail.findings.some((f) => f.field === 'items.0.quantity' && f.code === 'AI_UNCERTAIN'),
      );
      assert.ok(detail.findings.some((f) => f.code === 'AI_MANUAL_REVIEW'));
      assert.equal(detail.xmlReconciliation.status, 'MISMATCHED');
      const consent = await pool.query(
        "SELECT details FROM audit_logs WHERE invoice_id=$1 AND action='cloud_ai_authorized'",
        [detail.id],
      );
      assert.equal(consent.rowCount, 1);
      assert.equal(consent.rows[0].details.scope, 'primary_document');
      assert.ok(consent.rows[0].details.documentSha256);
      const settings = (await api('/settings')).data;
      assert.equal(settings.cloudAi.enabled, true);
      assert.ok(!JSON.stringify(settings).includes('INTEGRATION_TEST_SECRET'));
      const callCount = cloudCalls.length;
      const noConsent = new FormData();
      noConsent.append(
        'file',
        new Blob([aiFixture.bytes], { type: 'image/png' }),
        'unconsented.png',
      );
      const blocked = await api('/invoices', { method: 'POST', body: noConsent });
      const failed = await ready(blocked.data.id);
      assert.equal(failed.processing_state, 'failed');
      assert.match(failed.processing_error, /cho phép/i);
      assert.equal(cloudCalls.length, callCount);
      assert.equal(failed.extractionError.code, 'AI_CONSENT_REQUIRED');
      const retryWithoutConsent = await api(`/invoices/${failed.id}/retry`, { method: 'POST' });
      assert.equal(retryWithoutConsent.r.status, 409);
      assert.equal(retryWithoutConsent.data.error.code, 'AI_CONSENT_REQUIRED');
      const invalidConsent = await api(`/invoices/${failed.id}/retry`, {
        method: 'POST',
        body: { cloudAiConsent: 'true' },
      });
      assert.equal(invalidConsent.r.status, 409);
      assert.equal(cloudCalls.length, callCount);
      const approvedRetry = await api(`/invoices/${failed.id}/retry`, {
        method: 'POST',
        body: { cloudAiConsent: true },
      });
      assert.equal(approvedRetry.r.status, 200);
      const resumed = await ready(failed.id);
      assert.equal(resumed.processing_state, 'ready', resumed.processing_error);
      assert.equal(resumed.extraction.method, 'gemini');
      assert.equal(resumed.data.total, '660000');
      assert.equal(resumed.extractionError, null);
      assert.equal(cloudCalls.length, callCount + 2);
      failCloud = true;
      const badCloud = new FormData();
      badCloud.append(
        'file',
        new Blob([aiFixture.bytes], { type: 'image/png' }),
        'failed-cloud.png',
      );
      badCloud.append('cloudAiConsent', 'true');
      const failedCloud = await ready(
        (await api('/invoices', { method: 'POST', body: badCloud })).data.id,
      );
      assert.equal(failedCloud.processing_state, 'failed');
      assert.ok(!failedCloud.processing_error.includes('SENSITIVE_PROVIDER_BODY'));
      assert.ok(!failedCloud.data.total);
    } finally {
      config.gemini = previousGemini;
      globalThis.fetch = nativeFetch;
    }

    assert.equal((await api('/auth/logout', { method: 'POST' })).r.status, 200);
    assert.equal((await api('/auth/me')).r.status, 401);
  },
);
