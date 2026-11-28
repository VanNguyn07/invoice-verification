import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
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
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1536, height: 1100 }, locale: 'vi-VN' });
  page.on('pageerror', (e) => errors.push(e.message));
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
  await expect(page.getByRole('heading', { name: 'Hoàn thiện bill mua hàng và tải hóa đơn GTGT' })).toBeVisible();
  // Kiểm tra chặn tải PDF khi bill chưa hợp lệ
  await page
    .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
    .setInputFiles('/home/vannguyen/Downloads/6001621201-C26THH28.pdf');
  await expect(page.getByText('Bill mua hàng chưa hợp lệ', { exact: false })).toBeVisible();
  // Nhập bill hợp lệ khớp với PDF mẫu rồi tải PDF -> tự động tạo hồ sơ và đối chiếu
  await page.getByPlaceholder('10 hoặc 13 chữ số, ví dụ 6001621201').fill('6001621201');
  await page.getByLabel('Bill dòng 1 tên hàng hóa').fill('Cà phê nhân xô');
  await page.getByLabel('Bill dòng 1 số lượng').fill('43357');
  await page.getByLabel('Bill dòng 1 đơn giá').fill('98000');
  await page
    .locator('input[aria-label="Tải lên tài liệu hóa đơn"]')
    .setInputFiles('/home/vannguyen/Downloads/6001621201-C26THH28.pdf');
  await page.waitForURL(/\/invoices\/[a-f0-9-]+/);
  await expect(page.getByLabel('Mã số thuế', { exact: true }).first()).toHaveValue('6001621201', {
    timeout: 20000,
  });
  await expect(page.getByLabel('Tổng thanh toán', { exact: true })).toHaveValue('4248986000');
  await expect(page.getByText('Khớp số tiền', { exact: true }).first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Gửi xét duyệt', exact: true })).toBeEnabled();
  await expect(page.getByText('Đang hiển thị tài liệu…')).not.toBeVisible();
  const canvasSize = await page
    .locator('canvas')
    .evaluate((c) => ({ width: c.width, height: c.height }));
  if (canvasSize.width < 100 || canvasSize.height < 100)
    throw new Error('PDF gốc chưa được hiển thị.');
  await page.screenshot({ path: dir + '/02-workspace.png', fullPage: true });
  await page
    .getByLabel('Địa chỉ', { exact: true })
    .last()
    .fill('Địa chỉ đã được người dùng kiểm tra với bản gốc');
  await page.getByRole('button', { name: 'Lưu và kiểm tra' }).click();
  await expect(page.getByText(/Phiên bản 2/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lịch sử', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dữ liệu', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Đối chiếu bill', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cổng thuế', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cổng thuế', exact: true }).click();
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
    'Browser PASS: luồng hóa đơn, mobile, hiện/ẩn mật khẩu, đăng ký, xác nhận mật khẩu, email trùng, đăng nhập và hồ sơ riêng.',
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
