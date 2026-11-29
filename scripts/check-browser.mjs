import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { chromium, expect } from '@playwright/test';

const file = process.argv[2];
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
const { createViettelKkkntPdfAndXml } = await import('../server/test/fixtures/pdf-fixture-builder.js');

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
  await expect(
    page.getByRole('button', { name: /Kéo thả tệp PDF hóa đơn vào đây/ }),
  ).toBeEnabled();

  // Có thể xem trước XML tùy chọn rồi bỏ chọn để tiếp nhận chỉ với PDF
  await page.locator('input[aria-label="Chọn tệp XML hóa đơn"]').setInputFiles(sampleXmlPath);
  await expect(page.getByText('Đã đọc XML', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xem XML', exact: true }).click();
  const xmlDialog = page.getByRole('dialog');
  await expect(xmlDialog).toBeVisible();
  await expect(xmlDialog.getByText('Hàng hóa nông sản mẫu')).toBeVisible();
  await xmlDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(xmlDialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Xóa tệp XML đã chọn', exact: true }).click();
  await expect(page.getByText('Đã đọc XML', { exact: true })).toHaveCount(0);

  // Mở thử modal bill mua hàng tùy chọn và đóng vẫn tiếp tục tạo hồ sơ từ PDF
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).last().click();
  const billModal = page.getByRole('dialog');
  await expect(billModal.getByText('Thông tin bill mua hàng')).toBeVisible();
  await billModal.getByRole('button', { name: 'Đóng', exact: true }).first().click();
  await expect(billModal).not.toBeVisible();

  // Tải PDF trực tiếp không cần XML và không cần bill -> tạo hồ sơ và trích xuất thành công
  await page
    .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
    .setInputFiles(samplePdfPath);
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
  await expect(page.getByRole('button', { name: 'Thu gọn các mục đã khớp', exact: true })).toBeVisible();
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
  await expect(xmlPreview.getByText('Chưa xác minh chữ ký số XML')).toHaveCount(0);
  await expect(xmlPreview.getByText('Thông tin chữ ký số hợp lệ.')).toBeVisible();
  await expect(xmlPreview.getByText(/Ngày ký: 06\/08\/2026/)).toBeVisible();

  // Thay thế XML -> kết quả Cổng thuế và chữ ký số cho XML cũ bị vô hiệu hóa
  const replacedXmlPath = `${dir}/sample-replaced-v2.xml`;
  await writeFile(replacedXmlPath, fixture.xml + '\n<!-- v2 -->', 'utf8');
  await page.getByRole('button', { name: /Đối chiếu/ }).click();
  await page.locator('input[aria-label="Cập nhật tệp XML tham chiếu"]').setInputFiles(replacedXmlPath);
  await expect(page.getByText('Khớp PDF · XML', { exact: true }).first()).toBeVisible({
    timeout: 15000,
  });
  await expect(
    xmlPreview.getByText('Tệp XML đã được thay thế — cần kiểm tra lại trên Cổng thuế.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
  await expect(page.getByText(/Tệp XML đã được thay thế\./)).toBeVisible();
  await page.getByRole('button', { name: 'PDF gốc', exact: true }).click();

  await page.getByRole('button', { name: /Công cụ bổ sung/ }).click();
  await expect(page.getByText(/Hóa đơn hợp lệ theo kết quả từ Cổng thuế/)).toBeVisible();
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
