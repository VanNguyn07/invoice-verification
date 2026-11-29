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

await pool.query('TRUNCATE users CASCADE');
const server = createProductApp().listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
config.origins.add(base);

let browser;
const errors = [];
const dir = '/tmp/smartbill-browser-check';
await mkdir(dir, { recursive: true });

const sampleXmlPath = `${dir}/sample-6001621201-C26THH28.xml`;
const sampleXmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <THDon>HÓA ĐƠN GIÁ TRỊ GIA TĂNG</THDon>
      <KHMSHDon>1</KHMSHDon>
      <KHHDon>C26THH</KHHDon>
      <SHDon>00000028</SHDon>
      <NLap>2026-08-06</NLap>
      <DVTTe>VND</DVTTe>
      <HTTToan>TM/CK</HTTToan>
    </TTChung>
    <NDHDon>
      <NBan>
        <MST>6001621201</MST>
        <Ten>CÔNG TY TNHH XĂNG DẦU HẢI HÀ</Ten>
        <DChi>Buôn Ea Bi, Xã Dlie Ya, Tỉnh Đắk Lắk, Việt Nam</DChi>
      </NBan>
      <NMua>
        <MST>6001396732</MST>
        <Ten>CÔNG TY TNHH NÔNG SẢN HỒNG QUỐC</Ten>
        <DChi>Thôn Tân Quảng, Xã Dliê Ya, Tỉnh Đắk Lắk, Việt Nam</DChi>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <THHDVu>CÀ PHÊ NHÂN XÔ</THHDVu>
          <DVTinh>KG</DVTinh>
          <SLuong>43357</SLuong>
          <DGia>98000</DGia>
          <ThTien>4248986000</ThTien>
          <TSuat>KKKNT</TSuat>
          <TThue>0</TThue>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>4248986000</TgTCThue>
        <TgTThue>0</TgTThue>
        <TgTTTBSo>4248986000</TgTTTBSo>
        <TgTTTBChu>Bốn tỷ hai trăm bốn mươi tám triệu chín trăm tám mươi sáu nghìn đồng</TgTTTBChu>
      </TToan>
    </NDHDon>
  </DLHDon>
  <DSCKS><NBan><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></NBan></DSCKS>
</HDon>`;
await writeFile(sampleXmlPath, sampleXmlContent, 'utf8');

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
  await expect(xmlDialog.getByText('CÀ PHÊ NHÂN XÔ')).toBeVisible();
  await xmlDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(xmlDialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Xóa tệp XML đã chọn', exact: true }).click();
  await expect(page.getByText('Đã đọc XML', { exact: true })).toHaveCount(0);

  // Mở thử modal bill mua hàng tùy chọn và đóng vẫn tiếp tục tạo hồ sơ từ PDF
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).click();
  const billModal = page.getByRole('dialog');
  await expect(billModal.getByText('Thông tin bill mua hàng')).toBeVisible();
  await billModal.getByRole('button', { name: 'Đóng', exact: true }).first().click();
  await expect(billModal).not.toBeVisible();

  // Tải PDF trực tiếp không cần XML và không cần bill -> tạo hồ sơ và trích xuất thành công
  await page
    .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
    .setInputFiles('/home/vannguyen/Downloads/6001621201-C26THH28.pdf');
  await page.waitForURL(/\/invoices\/[a-f0-9-]+/);

  await expect(page.getByLabel('Mã số thuế', { exact: true }).first()).toHaveValue('6001621201', {
    timeout: 20000,
  });
  await expect(page.getByLabel('Tổng thanh toán', { exact: true })).toHaveValue('4248986000');
  await expect(page.getByText('Chưa có nguồn đối chiếu', { exact: true }).first()).toBeVisible({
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
  await expect(page.getByText('CÀ PHÊ NHÂN XÔ')).toBeVisible();
  await page.getByRole('button', { name: 'PDF gốc', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();

  await page.screenshot({ path: dir + '/02-workspace.png', fullPage: true });

  // Sửa trường gây sai lệch với XML -> tự đối chiếu lại Lệch PDF · XML và chặn Gửi xét duyệt
  const buyerAddrInput = page.getByLabel('Địa chỉ', { exact: true }).last();
  const originalBuyerAddr = await buyerAddrInput.inputValue();
  await buyerAddrInput.fill('Địa chỉ khác để kiểm tra sai lệch XML');
  await page.getByRole('button', { name: 'Lưu và kiểm tra' }).click();
  await expect(page.getByText(/Phiên bản PDF 2/)).toBeVisible();
  await expect(page.getByText('Lệch PDF · XML', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeDisabled();

  // Khôi phục khớp XML -> Khớp PDF · XML và cho phép Gửi xét duyệt
  await buyerAddrInput.fill(originalBuyerAddr);
  await page.getByRole('button', { name: 'Lưu và kiểm tra' }).click();
  await expect(page.getByText(/Phiên bản PDF 3/)).toBeVisible();
  await expect(page.getByText('Khớp PDF · XML', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeEnabled();

  // Kiểm tra đúng 3 tab: Dữ liệu, Đối chiếu, Cổng thuế (không còn Lịch sử)
  await expect(page.getByRole('button', { name: 'Lịch sử', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dữ liệu', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Đối chiếu/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cổng thuế', exact: true })).toBeVisible();

  // Tab Đối chiếu: xem bảng so sánh tự động, lọc và thêm bill tùy chọn qua modal
  await page.getByRole('button', { name: /Đối chiếu/ }).click();
  await expect(page.getByText('1. Đối chiếu tự động PDF & XML')).toBeVisible();
  await page.getByRole('button', { name: 'Sai lệch', exact: true }).click();
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm bill mua hàng', exact: true }).click();
  const wsBillModal = page.getByRole('dialog');
  await wsBillModal.getByPlaceholder('10 hoặc 13 chữ số, ví dụ 6001621201').fill('6001621201');
  await wsBillModal.getByLabel('Bill dòng 1 tên hàng hóa').fill('Cà phê nhân xô');
  await wsBillModal.getByLabel('Bill dòng 1 số lượng').fill('43357');
  await wsBillModal.getByLabel('Bill dòng 1 đơn giá').fill('98000');
  await wsBillModal.getByRole('button', { name: 'Lưu bill mua hàng', exact: true }).click();
  await expect(wsBillModal).not.toBeVisible();
  await expect(page.getByText('Khớp số tiền', { exact: true }).first()).toBeVisible();

  // Tab Cổng thuế: có mục SmartBill Connector + ghi nhận thủ công
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
  await expect(page.getByText('1. Kiểm tra XML qua SmartBill Connector')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kiểm tra trên Cổng thuế', exact: true })).toBeEnabled();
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
  await expect(page.getByText('1C26THH · 28', { exact: true })).toBeVisible();
  await page.screenshot({ path: dir + '/03-invoices.png', fullPage: true });

  await page.getByRole('link', { name: 'Lịch sử hoạt động', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lịch sử xử lý theo hồ sơ' })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.getByText('1C26THH · 28', { exact: true })).toBeVisible();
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
