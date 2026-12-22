import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { chromium, expect } from '@playwright/test';

const file = process.argv[2];
const liveGemini = process.argv.includes('--live-gemini');
if (!file) throw new Error('Cần env database tạm.');
const e = dotenv.parse(readFileSync(file));
if (e.POSTGRES_DB !== 'smartbill_test') throw new Error('Chỉ dùng database smartbill_test.');
Object.assign(process.env, {
  DB_HOST: '127.0.0.1',
  DB_PORT: '55439',
  DB_NAME: e.POSTGRES_DB,
  DB_USER: e.POSTGRES_USER,
  DB_PASSWORD: e.POSTGRES_PASSWORD,
  STORAGE_DIR: '/tmp/smartbill-browser-storage',
});

const { pool } = await import('../server/src/config/database.js');
const { createProductApp } = await import('../server/src/app.js');
const { config } = await import('../server/src/config/env.js');
const { createViettelKkkntPdfAndXml } =
  await import('../server/test/fixtures/pdf-fixture-builder.js');

await pool.query('TRUNCATE users CASCADE');
const server = createProductApp().listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
config.origins.add(base);

let browser;
const errors = [];
const dir = '/tmp/smartbill-browser-check';
await mkdir(dir, { recursive: true });

const fixture = createViettelKkkntPdfAndXml();
const samplePdfPath = `${dir}/sample-0109990001-1C26TMA-28.pdf`;
const sampleXmlPath = `${dir}/sample-0109990001-1C26TMA-28.xml`;
await writeFile(samplePdfPath, fixture.pdf);
await writeFile(sampleXmlPath, fixture.xml, 'utf8');
const { signXml } = await import('../server/test/fixtures/signed-xml.js');
const syntheticUnsigned = fixture.xml
  .replace(/<DSCKS>[\s\S]*?<\/DSCKS>/, '')
  .replace('<DLHDon>', '<DLHDon Id="2918dc62-0279-4acc-9f19-1886202a2bf5">')
  .replace('</HDon>', '<SigningTime Id="signing-time">2026-11-25T16:21:10</SigningTime></HDon>');
const signedPaths = ["//*[local-name()='DLHDon']", "//*[local-name()='SigningTime']"];
const sellerOnlyPath = `${dir}/seller-only.xml`;
const withBuyerPath = `${dir}/seller-and-buyer.xml`;
const unsignedPath = `${dir}/unsigned.xml`;
const unverifiedPath = `${dir}/unverified.xml`;
await writeFile(unsignedPath, syntheticUnsigned);
await writeFile(
  unverifiedPath,
  signXml(syntheticUnsigned, 'NBan', signedPaths).replace(
    /<X509Certificate>.*?<\/X509Certificate>/s,
    '',
  ),
);
await writeFile(sellerOnlyPath, signXml(syntheticUnsigned, 'NBan', signedPaths));
const buyerSigned = signXml(syntheticUnsigned, 'CQT', signedPaths)
  .replace('<CQT>', '<NMua>')
  .replace('</CQT>', '</NMua>');
await writeFile(withBuyerPath, signXml(buyerSigned, 'NBan', signedPaths));

try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1536, height: 1100 }, locale: 'vi-VN' });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(base);
  await expect(page.getByRole('heading', { name: 'Thiết lập tài khoản' })).toBeVisible();
  await page.getByLabel('Họ và tên', { exact: true }).fill('Người kiểm tra');
  await page.getByLabel('Email', { exact: true }).fill('browser@smartbill.local');
  const firstPassword = randomUUID();
  await page.getByLabel('Mật khẩu', { exact: true }).fill(firstPassword);
  await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(firstPassword);
  await page.getByRole('button', { name: 'Tạo tài khoản và bắt đầu' }).click();
  await expect(page.getByRole('heading', { name: /Chào/ })).toBeVisible();
  await page.screenshot({ path: dir + '/01-dashboard.png', fullPage: true });

  await page.getByRole('link', { name: 'Tiếp nhận tài liệu', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Tải PDF hóa đơn và nguồn đối chiếu' }),
  ).toBeVisible();

  // PDF dropzone sẵn sàng ngay cả khi chưa tải XML hoặc bill mua hàng
  await expect(page.getByRole('button', { name: /Kéo thả tệp PDF hóa đơn vào đây/ })).toBeEnabled();

  // Có thể xem trước XML tùy chọn rồi bỏ chọn để tiếp nhận chỉ với PDF
  await page.locator('input[aria-label="Chọn tệp XML hóa đơn"]').setInputFiles(sampleXmlPath);
  await expect(page.getByText('Đã đọc XML', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xem XML', exact: true }).click();
  const xmlDialog = page.getByRole('dialog');
  await expect(xmlDialog).toBeVisible();
  await expect(xmlDialog.getByText('Hàng hóa nông sản mẫu')).toBeVisible();
  await expect(
    xmlDialog
      .locator('footer > div')
      .nth(1)
      .getByRole('group', { name: 'Chữ ký người bán', exact: true }),
  ).toContainText('Chữ ký số hoặc dữ liệu không khớp');
  await expect(xmlDialog.getByRole('group', { name: 'Chữ ký người mua', exact: true })).toHaveCount(
    0,
  );
  await expect(xmlDialog.getByText(/Cổng thuế|Kiểm tra chữ ký số/)).toHaveCount(0);
  await xmlDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(xmlDialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Xóa tệp XML đã chọn', exact: true }).click();
  await expect(page.getByText('Đã đọc XML', { exact: true })).toHaveCount(0);

  // Local party results are available in the upload preview, before a portal session exists.
  for (const [path, hasBuyer] of [
    [sellerOnlyPath, false],
    [withBuyerPath, true],
  ]) {
    await page.locator('input[aria-label="Chọn tệp XML hóa đơn"]').setInputFiles(path);
    await expect(page.getByText('Đã đọc XML', { exact: true })).toBeVisible();
    await expect(page.getByText('Dữ liệu khớp chữ ký số', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Xem XML', exact: true }).click();
    const footer = page.getByRole('dialog').locator('footer');
    const sellerColumn = footer.locator(':scope > div').nth(1);
    await expect(sellerColumn.getByText('Người bán hàng', { exact: true })).toBeVisible();
    await expect(
      sellerColumn.getByRole('group', { name: 'Chữ ký người bán', exact: true }),
    ).toContainText('Dữ liệu khớp chữ ký số');
    await expect(sellerColumn).toContainText('Người ký: SmartBill Synthetic Test Only');
    await expect(sellerColumn).toContainText('Ngày ký: 25/11/2026');
    await expect(
      sellerColumn.getByRole('img', { name: 'Dữ liệu khớp chữ ký số', exact: true }),
    ).toHaveCount(1);
    const buyerColumn = footer.locator(':scope > div').nth(0);
    await expect(
      buyerColumn.getByRole('group', { name: 'Chữ ký người mua', exact: true }),
    ).toHaveCount(hasBuyer ? 1 : 0);
    if (hasBuyer) {
      await expect(buyerColumn).toContainText('Dữ liệu khớp chữ ký số');
      await expect(buyerColumn).toContainText('Người ký: SmartBill Synthetic Authority Only');
      await expect(buyerColumn).toContainText('Ngày ký: 25/11/2026');
      await expect(
        buyerColumn.getByRole('img', { name: 'Dữ liệu khớp chữ ký số', exact: true }),
      ).toHaveCount(1);
    }
    if (!hasBuyer)
      await page.getByRole('dialog').screenshot({ path: `${dir}/signature-stamp.png` });
    await expect(footer.locator(':scope > div')).toHaveCount(2);
    await expect(footer).not.toContainText(/hợp lệ|Cổng thuế|chứng thư|thu hồi|bao phủ|máy chủ/i);
    await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Xóa tệp XML đã chọn', exact: true }).click();
  }

  for (const [path, label] of [
    [unsignedPath, 'Không có chữ ký số'],
    [unverifiedPath, 'Chưa có kết quả kiểm tra'],
  ]) {
    await page.locator('input[aria-label="Chọn tệp XML hóa đơn"]').setInputFiles(path);
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Xem XML', exact: true }).click();
    const signature = page
      .getByRole('dialog')
      .getByRole('group', { name: 'Chữ ký người bán', exact: true });
    await expect(signature).toContainText(label);
    await expect(
      signature.getByRole('img', { name: 'Dữ liệu khớp chữ ký số', exact: true }),
    ).toHaveCount(0);
    await expect(signature.locator('time')).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Xóa tệp XML đã chọn', exact: true }).click();
  }

  // Mở thử modal bill mua hàng tùy chọn và đóng vẫn tiếp tục tạo hồ sơ từ PDF
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).last().click();
  const billModal = page.getByRole('dialog');
  await expect(billModal.getByText('Thông tin bill mua hàng')).toBeVisible();
  await billModal.getByRole('button', { name: 'Đóng', exact: true }).first().click();
  await expect(billModal).not.toBeVisible();

  // Tải PDF trực tiếp không cần XML và không cần bill -> tạo hồ sơ và trích xuất thành công
  await page.locator('input[aria-label="Tải lên tài liệu hóa đơn"]').setInputFiles(samplePdfPath);
  await page.waitForURL(/\/invoices\/[a-f0-9-]+/);

  await expect(page.getByLabel('Mã số thuế', { exact: true }).first()).toHaveValue('0109990001', {
    timeout: 20000,
  });
  await expect(page.getByLabel('Tổng thanh toán', { exact: true })).toHaveValue('4248986000');
  await expect(page.getByText('Chưa có tệp XML đối chiếu', { exact: true }).first()).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeEnabled();

  // PDF gốc phải hiển thị mặc định trước khi gắn XML
  await expect(page.getByText('Đang hiển thị tài liệu…')).not.toBeVisible();
  const canvasSize = await page
    .locator('canvas')
    .evaluate((c) => ({ width: c.width, height: c.height }));
  if (canvasSize.width < 100 || canvasSize.height < 100) {
    throw new Error('PDF gốc chưa được hiển thị mặc định.');
  }

  // Bổ sung XML trực tiếp ngay trong Workspace (không tải lại PDF) -> tự động đối chiếu Khớp PDF · XML và mở khóa bộ chuyển PDF/XML
  await page
    .locator('input[aria-label="Thêm XML tham chiếu từ banner"]')
    .setInputFiles(sampleXmlPath);
  await expect(page.getByText('Khớp PDF · XML', { exact: true }).first()).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'XML tham chiếu', exact: true }).click();
  await expect(page.getByText('Hàng hóa nông sản mẫu')).toBeVisible();
  await page.getByRole('button', { name: 'PDF gốc', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();

  await page.screenshot({ path: dir + '/02-workspace.png', fullPage: true });

  // Sửa trường gây sai lệch với XML -> tự đối chiếu lại Lệch PDF · XML, chặn Gửi xét duyệt, và tab Đối chiếu chỉ có 1 khối "Cần chú ý" không có bộ lọc thừa
  const buyerAddrInput = page.getByLabel('Địa chỉ', { exact: true }).last();
  const originalBuyerAddr = await buyerAddrInput.inputValue();
  await buyerAddrInput.fill('Địa chỉ khác để kiểm tra sai lệch XML');
  await page.getByRole('button', { name: 'Lưu và kiểm tra' }).click();
  await expect(page.getByText('Lệch PDF · XML', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Xem sai lệch', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Cần chú ý/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tất cả', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sai lệch', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Thiếu / Chưa đọc', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Khớp', exact: true })).toHaveCount(0);

  // Khôi phục khớp XML -> Khớp PDF · XML và cho phép Gửi xét duyệt
  await page.getByRole('button', { name: 'Dữ liệu', exact: true }).click();
  await buyerAddrInput.fill(originalBuyerAddr);
  await page.getByRole('button', { name: 'Lưu và kiểm tra' }).click();
  await expect(page.getByText('Khớp PDF · XML', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeEnabled();

  // Regression: mở modal Thêm bill mua hàng rồi đóng -> bấm Xem đối chiếu KHÔNG được tự mở lại modal bill
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).first().click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Dữ liệu', exact: true }).click();
  await page.getByRole('button', { name: 'Xem đối chiếu', exact: true }).click();
  await expect(page.getByText('Dữ liệu PDF khớp hoàn toàn với XML')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Kiểm tra đúng 3 tab: Dữ liệu, Đối chiếu, Cổng thuế (không còn Lịch sử)
  await expect(page.getByRole('button', { name: 'Lịch sử', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dữ liệu', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Đối chiếu/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cổng thuế', exact: true })).toBeVisible();

  // Tab Đối chiếu: tóm tắt thành công gọn, xem các mục đã khớp và thêm bill tùy chọn qua modal
  await page.getByRole('button', { name: /Xem chi tiết/ }).click();
  await expect(
    page.getByRole('button', { name: 'Thu gọn các mục đã khớp', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).last().click();
  const wsBillModal = page.getByRole('dialog');
  await wsBillModal.getByPlaceholder('10 hoặc 13 chữ số, ví dụ 6001621201').fill('0109990001');
  await wsBillModal.getByLabel('Bill dòng 1 tên hàng hóa').fill('Hàng hóa nông sản mẫu');
  await wsBillModal.getByLabel('Bill dòng 1 số lượng').fill('43357');
  await wsBillModal.getByLabel('Bill dòng 1 đơn giá').fill('98000');
  await wsBillModal.getByRole('button', { name: 'Lưu bill mua hàng', exact: true }).click();
  await expect(wsBillModal).not.toBeVisible();
  await expect(page.getByText('Khớp số tiền', { exact: true }).first()).toBeVisible();

  // Đồng bộ kết quả Connector (Cổng thuế) -> kiểm tra thẻ gọn, modal chi tiết, đồng bộ chữ ký XML preview và lịch sử
  const invoiceId = page.url().split('/').pop();
  const sessionInfo = await page.evaluate(async (invId) => {
    const r = await fetch(`/api/invoices/${invId}/connector-sessions`, { method: 'POST' });
    return r.json();
  }, invoiceId);
  const subRes = await fetch(`${base}/api/connector/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'moz-extension://smartbill-browser-test',
    },
    body: JSON.stringify({
      token: sessionInfo.token,
      payload: {
        capturedAt: new Date().toISOString(),
        fingerprint: 'browser-e2e-portal-1',
        page: {
          url: 'https://hoadondientu.gdt.gov.vn/',
          title: 'Tra cứu hóa đơn',
          verificationTimestampText: '29/11/2026 09:00:00',
        },
        xmlSupplied: {
          sellerTaxCode: '0109990001',
          invoiceSymbol: 'C26TMA',
          invoiceNumber: '00000028',
          totalAmountText: '4.248.986.000',
        },
        portalReturned: {
          totalAmountText: null,
          issueDateText: '06/08/2026',
          signDateText: '06/08/2026',
          issuanceAndCodeStatus: 'Hóa đơn đã được cấp mã của cơ quan thuế.',
          sellerTaxpayer: {
            taxCode: '0109990001',
            name: 'CÔNG TY TNHH NÔNG SẢN MẪU A',
            address: 'Khu công nghiệp Mẫu',
            activityStatus: 'NNT đang hoạt động',
          },
          digitalSignatures: {
            available: true,
            crlValid: true,
            crlStatusText: 'Chứng thư số hợp lệ tại thời điểm ký.',
            seller: {
              subject: 'CÔNG TY TNHH NÔNG SẢN MẪU A',
              issuer: 'VIETTEL-CA',
              statusValid: true,
              statusMessage: 'Thông tin chữ ký số hợp lệ.',
            },
          },
        },
      },
    }),
  });
  if (!subRes.ok) {
    throw new Error('Gửi kết quả Connector E2E thất bại: ' + (await subRes.text()));
  }

  await page.reload();
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
  await expect(page.locator('section[aria-label="Kiểm tra chữ ký số"]').first()).toContainText(
    'Chữ ký số hoặc dữ liệu không khớp',
  );
  const signatureSection = page.locator('section[aria-label="Kiểm tra chữ ký số"]').first();
  await expect(signatureSection).not.toContainText(/bao phủ|chứng thư|thu hồi|máy chủ|backend/i);
  await expect(page.getByText('4.248.986.000 ₫').first()).toBeVisible();
  await expect(page.getByText(/Đối chiếu tự động XML – Cổng thuế/)).toBeVisible();
  await expect(page.getByText(/6 trường khớp · 4 trường chưa đủ thông tin/)).toBeVisible();
  await expect(page.getByText(/sai lệch giữa tệp XML và Cổng thuế/)).toHaveCount(0);
  await expect(page.getByText('Khớp một phần')).toHaveCount(0);
  await expect(page.getByText('Chưa xác nhận độc lập')).toHaveCount(0);

  await page.getByRole('button', { name: 'Xem chi tiết', exact: true }).click();
  const portalModal = page.getByRole('dialog');
  await expect(portalModal.getByText('Thông tin hóa đơn từ trang Cổng thuế')).toBeVisible();
  await expect(portalModal.getByText('Đối chiếu tự động XML – Cổng thuế')).toBeVisible();
  await expect(portalModal.getByText('Khớp', { exact: true }).first()).toBeVisible();
  await expect(portalModal.getByText('Chưa đủ thông tin', { exact: true }).first()).toBeVisible();
  await expect(portalModal.getByText('Khớp một phần')).toHaveCount(0);
  await expect(portalModal.getByText('Chưa xác nhận độc lập')).toHaveCount(0);
  await expect(portalModal.getByText('Thông tin từ tệp XML tải lên')).toHaveCount(0);
  await expect(portalModal.getByText('Thông tin kỹ thuật & lưu ý')).toHaveCount(0);
  await portalModal.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(portalModal).not.toBeVisible();

  await page.getByRole('button', { name: 'XML tham chiếu', exact: true }).click();
  const xmlPreview = page.getByRole('region', { name: 'Bản xem hóa đơn từ XML' });
  await expect(
    xmlPreview.getByRole('group', { name: 'Chữ ký người bán', exact: true }),
  ).toContainText('Chữ ký số hoặc dữ liệu không khớp');
  await expect(
    xmlPreview.getByRole('group', { name: 'Chữ ký người mua', exact: true }),
  ).toHaveCount(0);
  await expect(
    xmlPreview.getByText(/Cổng thuế|Thông tin chữ ký số hợp lệ|Kiểm tra chữ ký số/),
  ).toHaveCount(0);

  await expect(
    xmlPreview.getByRole('img', { name: 'Dữ liệu khớp chữ ký số', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText('Hóa đơn đáp ứng các điều kiện kiểm tra.', { exact: true }),
  ).toHaveCount(0);

  // A missing-invoice toast is portal evidence only; it must not change XML integrity.
  const failureSession = await page.evaluate(async (invId) => {
    return (await fetch(`/api/invoices/${invId}/connector-sessions`, { method: 'POST' })).json();
  }, invoiceId);
  const notification = await fetch(`${base}/api/connector/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'moz-extension://smartbill-browser-test',
    },
    body: JSON.stringify({
      token: failureSession.token,
      payload: {
        capturedAt: new Date().toISOString(),
        page: { url: 'https://hoadondientu.gdt.gov.vn/' },
        binding: { sessionId: failureSession.sessionId, xmlSha256: failureSession.xmlSha256 },
        failure: { code: 'NOT_FOUND', message: 'Không tồn tại hóa đơn' },
      },
    }),
  });
  expect(notification.ok).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
  await expect(
    page.getByText('Không tồn tại hóa đơn trên Cổng thuế.', { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText(/gian lận|giả mạo|bị sửa đổi/i)).toHaveCount(0);
  await expect(page.locator('section[aria-label="Kiểm tra chữ ký số"]').first()).toContainText(
    'Chữ ký số hoặc dữ liệu không khớp',
  );
  await page.getByRole('button', { name: 'XML tham chiếu', exact: true }).click();

  // Thay thế XML -> kết quả Cổng thuế và chữ ký số cho XML cũ bị vô hiệu hóa
  const replacedXmlPath = `${dir}/sample-replaced-v2.xml`;
  await writeFile(
    replacedXmlPath,
    signXml(signXml(syntheticUnsigned, 'NBan', signedPaths), 'CQT', signedPaths),
    'utf8',
  );
  await page.getByRole('button', { name: /Đối chiếu/ }).click();
  await page
    .locator('input[aria-label="Cập nhật tệp XML tham chiếu"]')
    .setInputFiles(replacedXmlPath);
  await expect(page.getByText('Khớp PDF · XML', { exact: true }).first()).toBeVisible({
    timeout: 15000,
  });
  await expect(
    xmlPreview.getByRole('group', { name: 'Chữ ký người bán', exact: true }),
  ).toContainText('Dữ liệu khớp chữ ký số');
  await expect(
    xmlPreview.getByRole('group', { name: 'Chữ ký người mua', exact: true }),
  ).toHaveCount(0);
  await expect(xmlPreview.getByText(/Cổng thuế|Kiểm tra chữ ký số/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
  await expect(page.getByText(/Tệp XML đã được thay thế\./)).toBeVisible();
  await expect(page.locator('section[aria-label="Kiểm tra chữ ký số"]').first()).toContainText(
    'Dữ liệu khớp chữ ký số',
  );
  await expect(page.locator('section[aria-label="Kiểm tra chữ ký số"]').first()).not.toContainText(
    /hợp lệ|bao phủ|chứng thư|thu hồi|máy chủ|backend/i,
  );
  await expect(
    page.getByText('Vui lòng kiểm tra hóa đơn trên Cổng thuế.', { exact: true }),
  ).toBeVisible();
  const currentInvoice = await page.evaluate(
    async (id) => (await fetch(`/api/invoices/${id}`)).json(),
    invoiceId,
  );
  const successfulSession = await page.evaluate(
    async (id) =>
      (await fetch(`/api/invoices/${id}/connector-sessions`, { method: 'POST' })).json(),
    invoiceId,
  );
  const successfulResponse = await fetch(`${base}/api/connector/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'moz-extension://smartbill-browser-test',
    },
    body: JSON.stringify({
      token: successfulSession.token,
      payload: {
        capturedAt: new Date().toISOString(),
        page: { url: 'https://hoadondientu.gdt.gov.vn/' },
        xmlSupplied: {
          sellerTaxCode: currentInvoice.data.sellerTaxCode,
          invoiceSymbol: currentInvoice.data.symbol,
          invoiceNumber: currentInvoice.data.number,
          totalAmountText: currentInvoice.data.total,
        },
        portalReturned: {
          totalAmountText: currentInvoice.data.total,
          invoiceSymbol: currentInvoice.data.symbol,
          invoiceNumber: currentInvoice.data.number,
          issueDateText: currentInvoice.data.date,
          issuanceAndCodeStatus: 'Hóa đơn đã được cấp mã của cơ quan thuế.',
          sellerTaxpayer: {
            taxCode: currentInvoice.data.sellerTaxCode,
            name: currentInvoice.data.sellerName,
            address: currentInvoice.data.sellerAddress,
            activityStatus: 'NNT đang hoạt động',
          },
          buyerTaxpayer: {
            taxCode: currentInvoice.data.buyerTaxCode,
            name: currentInvoice.data.buyerName,
            address: currentInvoice.data.buyerAddress,
          },
        },
      },
    }),
  });
  expect(successfulResponse.ok).toBe(true);
  await page.reload();
  await expect(
    page.getByText('Hóa đơn đáp ứng các điều kiện kiểm tra.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Vui lòng kiểm tra hóa đơn trên Cổng thuế.', { exact: true }),
  ).toHaveCount(0);
  const notFoundSession = await page.evaluate(
    async (id) =>
      (await fetch(`/api/invoices/${id}/connector-sessions`, { method: 'POST' })).json(),
    invoiceId,
  );
  const notFound = await fetch(`${base}/api/connector/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'moz-extension://smartbill-browser-test',
    },
    body: JSON.stringify({
      token: notFoundSession.token,
      payload: {
        capturedAt: new Date().toISOString(),
        page: { url: 'https://hoadondientu.gdt.gov.vn/' },
        binding: { sessionId: notFoundSession.sessionId, xmlSha256: notFoundSession.xmlSha256 },
        failure: { code: 'NOT_FOUND', message: 'Không tồn tại hóa đơn' },
      },
    }),
  });
  expect(notFound.ok).toBe(true);
  await page.reload();
  await expect(
    page.getByText('Hóa đơn đáp ứng các điều kiện kiểm tra.', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText('Không tồn tại hóa đơn trên Cổng thuế.', { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();

  await page.getByRole('button', { name: 'PDF gốc', exact: true }).click();

  await page.getByRole('button', { name: /Công cụ bổ sung/ }).click();
  await expect(page.getByText(/Cổng thuế ghi nhận thông tin hóa đơn khớp/).first()).toBeVisible();
  await expect(page.getByText(/\b(DOM|API|backend|extension_dom)\b/i)).toHaveCount(0);

  // Ghi nhận bổ sung thủ công trước khi gửi xét duyệt
  await page.getByRole('button', { name: 'Ghi nhận kết quả', exact: true }).click();
  const modal = page.getByRole('dialog');
  await modal.locator('select').selectOption('UNAVAILABLE');
  await modal
    .getByLabel('Nhận xét và căn cứ')
    .fill('Kiểm thử chức năng ghi nhận; chưa thực hiện tra cứu nguồn thuế.');
  await modal.getByRole('button', { name: 'Lưu kết quả thủ công' }).click();
  await expect(modal).not.toBeVisible();

  await page.getByRole('button', { name: 'Gửi xét duyệt', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận thao tác' }).click();
  await expect(page.getByRole('button', { name: 'Chấp nhận nội bộ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Chấp nhận nội bộ', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận thao tác' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('ít nhất 10 ký tự');
  await page
    .getByLabel('Lý do / ghi chú')
    .fill('Đã xem lại bản gốc, chấp nhận nội bộ và giữ trạng thái chưa đối chiếu.');
  await page.getByRole('button', { name: 'Xác nhận thao tác' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByText('Chấp nhận nội bộ', { exact: true }).first()).toBeVisible();

  await page.getByRole('link', { name: 'Hồ sơ hóa đơn', exact: true }).click();
  await expect(page.getByText('1C26TMA · 28', { exact: true })).toBeVisible();
  await page.screenshot({ path: dir + '/03-invoices.png', fullPage: true });

  await page.getByRole('link', { name: 'Lịch sử hoạt động', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lịch sử xử lý theo hồ sơ' })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.getByText('1C26TMA · 28', { exact: true })).toBeVisible();
  await expect(page.getByText('Chấp nhận nội bộ', { exact: true }).first()).toBeVisible();
  await expect(page.locator('tbody tr').first().locator('a[href^="/invoices/"]')).toHaveCount(1);

  await page.getByRole('link', { name: 'Cấu hình', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tài khoản và cấu hình' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await expect(page.getByRole('button', { name: 'Mở menu', exact: true })).toBeVisible();
  const aside = await page.locator('aside').boundingBox();
  if (aside && aside.x + aside.width > 1) throw new Error('Menu chưa đóng trên màn hình nhỏ.');
  await page.screenshot({ path: dir + '/04-mobile.png', fullPage: true });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  if (overflow) throw new Error('Trang cấu hình bị tràn ngang ở màn hình di động.');

  await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible();
  const loginPassword = page.getByLabel('Mật khẩu', { exact: true });
  await loginPassword.fill('temporary-test-value');
  await expect(loginPassword).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click();
  await expect(loginPassword).toHaveAttribute('type', 'text');
  await expect(loginPassword).toHaveValue('temporary-test-value');
  await page.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).click();
  await expect(loginPassword).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Đăng ký tài khoản', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tạo tài khoản SmartBill' })).toBeVisible();
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue('');
  await page.getByLabel('Họ và tên', { exact: true }).fill('Người đăng ký mới');
  await page.getByLabel('Email', { exact: true }).fill('browser@smartbill.local');
  const secondPassword = randomUUID();
  await page.getByLabel('Mật khẩu', { exact: true }).fill(secondPassword);
  await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill('different-password');
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Mật khẩu xác nhận chưa khớp');
  await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(secondPassword);
  await page.getByRole('button', { name: 'Hiện xác nhận mật khẩu', exact: true }).click();
  await expect(page.getByLabel('Xác nhận mật khẩu', { exact: true })).toHaveAttribute(
    'type',
    'text',
  );
  await page.getByRole('button', { name: 'Ẩn xác nhận mật khẩu', exact: true }).click();
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Email này đã được đăng ký');
  await page.getByLabel('Email', { exact: true }).fill('new-browser@smartbill.local');
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Chào/ })).toBeVisible();
  await page.setViewportSize({ width: 1536, height: 1100 });
  await page.getByRole('link', { name: 'Hồ sơ hóa đơn', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chưa có hồ sơ' })).toBeVisible();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('new-browser@smartbill.local');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(secondPassword);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Chào/ })).toBeVisible();

  // The optional live run uses only generated synthetic images through the full upload flow.
  const { createAiInvoiceFixtures } = await import('../server/test/fixtures/ai-invoices.js');
  const aiFixture = createAiInvoiceFixtures()[0];
  const syntheticImage = `${dir}/cloud-synthetic.png`;
  await writeFile(syntheticImage, aiFixture.bytes);
  const previousGemini = config.gemini;
  const nativeFetch = globalThis.fetch;
  let generated = 0;
  let modelRequests = 0;
  const consentDecisions = [];
  let allowCloud = true;
  const onConsent = async (dialog) => {
    expect(dialog.type()).toBe('confirm');
    expect(dialog.message()).toBe(
      'Cho phép gửi tài liệu này tới Google Gemini để trích xuất hóa đơn?',
    );
    consentDecisions.push(allowCloud);
    if (allowCloud) await dialog.accept();
    else await dialog.dismiss();
  };
  page.on('dialog', onConsent);
  config.gemini = {
    ...previousGemini,
    enabled: true,
    apiKey: liveGemini ? previousGemini.apiKey : 'BROWSER_SYNTHETIC_TEST_KEY',
    model: liveGemini ? previousGemini.model : 'gemini-3.8-flash',
  };
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
      if (liveGemini) {
        if (String(url).endsWith(':generateContent')) {
          generated++;
          expect(allowCloud).toBe(true);
          const request = JSON.parse(options.body);
          expect(request.contents[0].parts[0].inlineData.data).toBe(
            aiFixture.bytes.toString('base64'),
          );
        } else modelRequests++;
        return nativeFetch(url, options);
      }
      if (!String(url).endsWith(':generateContent'))
        return new Response(
          JSON.stringify({
            supportedGenerationMethods: ['generateContent'],
            outputTokenLimit: 32768,
          }),
        );
      generated++;
      const request = JSON.parse(options.body);
      expect(request.contents[0].parts[0].inlineData.data).toBe(aiFixture.bytes.toString('base64'));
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
          usageMetadata: { totalTokenCount: 550 },
        }),
      );
    }
    return nativeFetch(url, options);
  };
  try {
    await page.getByRole('link', { name: 'Tiếp nhận tài liệu', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: /Cho phép gửi tệp PDF/ })).toHaveCount(0);
    await page
      .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
      .setInputFiles(syntheticImage);
    await page.waitForURL(/\/invoices\/[a-f0-9-]+/);
    await expect(page.getByLabel('Tổng thanh toán', { exact: true })).toHaveValue('660000', {
      timeout: liveGemini ? 90000 : 20000,
    });
    await expect(page.getByLabel('Mã số thuế', { exact: true }).first()).toHaveValue('0109990001');
    await expect(page.getByLabel('Dòng 1 quantity', { exact: true })).toHaveValue('2.5');
    if (!liveGemini)
      await expect(page.getByLabel('Dòng 1 quantity', { exact: true })).toHaveClass(
        /border-amber-300/,
      );
    await expect(page.getByLabel('Dòng 3 amount', { exact: true })).toHaveValue('50000');
    expect(generated).toBe(1);
    const extraction = await page.evaluate(
      async () =>
        (await (await fetch('/api/invoices/' + location.pathname.split('/').pop())).json())
          .extraction,
    );
    expect(extraction.method).toBe('gemini');
    expect(extraction.metadata.originalInvoice.discountAmount).toBe(null);
    expect(extraction.metadata.model).toBe(config.gemini.model);
    expect(consentDecisions).toEqual([true]);
    const initialInvoiceId = page.url().split('/').pop();
    const initialConsent = await pool.query(
      "SELECT details FROM audit_logs WHERE invoice_id=$1 AND action='cloud_ai_authorized'",
      [initialInvoiceId],
    );
    expect(initialConsent.rowCount).toBe(1);
    expect(initialConsent.rows[0].details.documentSha256).toBeTruthy();

    // Decline on a new upload, then accept through the existing reprocess button.
    allowCloud = false;
    await page.getByRole('link', { name: 'Tiếp nhận tài liệu', exact: true }).click();
    await page
      .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
      .setInputFiles(syntheticImage);
    await page.waitForURL(/\/invoices\/[a-f0-9-]+/);
    await expect(page.getByRole('button', { name: 'Xử lý lại tài liệu', exact: true })).toBeVisible(
      { timeout: 20000 },
    );
    await expect.poll(() => consentDecisions.length).toBe(2);
    expect(consentDecisions).toEqual([true, false]);
    expect(generated).toBe(1);
    const retryInvoiceId = page.url().split('/').pop();
    const declined = await pool.query(
      "SELECT id FROM audit_logs WHERE invoice_id=$1 AND action='cloud_ai_authorized'",
      [retryInvoiceId],
    );
    expect(declined.rowCount).toBe(0);
    allowCloud = true;
    await page.getByRole('button', { name: 'Xử lý lại tài liệu', exact: true }).click();
    await expect(page.getByLabel('Tổng thanh toán', { exact: true })).toHaveValue('660000', {
      timeout: liveGemini ? 90000 : 20000,
    });
    expect(generated).toBe(2);
    expect(consentDecisions).toEqual([true, false, true]);
    const retried = await page.evaluate(
      async () =>
        (await (await fetch('/api/invoices/' + location.pathname.split('/').pop())).json())
          .extraction,
    );
    expect(retried.method).toBe('gemini');
    expect(retried.metadata.model).toBe(config.gemini.model);
    const authorization = await pool.query(
      "SELECT details FROM audit_logs WHERE invoice_id=$1 AND action='cloud_ai_authorized'",
      [retryInvoiceId],
    );
    expect(authorization.rowCount).toBe(1);
    if (liveGemini) {
      expect(extraction.metadata.usage.totalTokenCount).toBeGreaterThan(0);
      expect(retried.metadata.usage.totalTokenCount).toBeGreaterThan(0);
      await writeFile(
        `${dir}/live-gemini-consent-evidence.json`,
        JSON.stringify(
          {
            syntheticOnly: true,
            model: config.gemini.model,
            generationRequests: generated,
            modelRequests,
            consentDecisions,
            initialUpload: {
              invoiceId: initialInvoiceId,
              method: extraction.method,
              usage: extraction.metadata.usage,
            },
            reprocessed: {
              invoiceId: retryInvoiceId,
              method: retried.method,
              usage: retried.metadata.usage,
            },
            checks: [
              'upload-confirm-extract-populate',
              'decline-no-cloud-call',
              'reprocess-confirm-extract-populate',
              'document-hash-bound-authorization',
            ],
          },
          null,
          2,
        ),
      );
    }
  } finally {
    config.gemini = previousGemini;
    globalThis.fetch = nativeFetch;
    page.off('dialog', onConsent);
  }

  if (errors.length) throw new Error('Lỗi JavaScript trên giao diện: ' + errors.join('; '));
  console.log(
    'Browser PASS: XML tham chiếu, đối chiếu PDF-XML, PDF/XML switcher, bill tùy chọn, 3 tab Workspace, Cổng thuế Connector, mobile và xác thực.',
  );
} catch (error) {
  console.error('Browser FAIL:', error.message);
  if (browser) {
    const pages = browser.contexts()[0]?.pages();
    if (pages?.[0]) await pages[0].screenshot({ path: dir + '/failure.png', fullPage: true });
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await new Promise((r) => {
    server.close(r);
    server.closeAllConnections();
  });
  await pool.end();
}
