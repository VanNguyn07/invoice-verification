// Chẩn đoán kết nối nguồn thuế, hỗ trợ tìm nguyên nhân khi kết nối bên ngoài gặp vấn đề
import { lookup } from 'node:dns/promises';
import { getDefaultResultOrder } from 'node:dns';
import { createUpstreamClient, loadTrustedCaCertificates, URLS } from './providers.js';
console.log(
  'Node:',
  process.version,
  '| OS:',
  process.platform,
  '| DNS order:',
  getDefaultResultOrder(),
);
for (const key of [
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'all_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
])
  console.log(key, process.env[key] ? 'đang được đặt' : 'không đặt');
const { loadedFiles } = loadTrustedCaCertificates();
console.log('CA trung gian đã nạp cho HTTPS agent:', loadedFiles.length ? loadedFiles.join(', ') : 'không có');
console.log('Không in giá trị proxy, cookie, CAPTCHA, key hoặc nội dung HTML. Không tắt TLS.');
await Promise.all(
  [
    { kind: 'MST', page: URLS.companyPage, captcha: URLS.companyCaptcha },
    { kind: 'HÓA ĐƠN', page: URLS.invoicePage, captcha: URLS.invoiceCaptcha },
  ].map(async (item) => {
    const host = new URL(item.page).hostname;
    try {
      const addresses = await lookup(host, { all: true });
      console.log(`[${item.kind}] DNS`, JSON.stringify(addresses));
    } catch (e) {
      console.log(`[${item.kind}] DNS lỗi`, e.code);
      return;
    }
    const client = createUpstreamClient();
    for (const [label, url] of [
      ['trang', item.page],
      ['CAPTCHA', item.captcha],
    ]) {
      const start = Date.now();
      try {
        const r = await client.get(url, {
          responseType: 'arraybuffer',
          headers: { Referer: item.page },
        });
        console.log(
          `[${item.kind}] ${label}: HTTP ${r.status}; ${r.headers['content-type'] || '?'}; ${Date.now() - start}ms; ${r.data.byteLength} bytes`,
        );
      } catch (e) {
        console.log(
          `[${item.kind}] ${label}: HTTP=${e.response?.status || 'không có'}; code=${e.code || e.cause?.code || 'UNKNOWN'}; ${Date.now() - start}ms`,
        );
      }
    }
  }),
);
console.log('Chẩn đoán chỉ thử kết nối và tải CAPTCHA, chưa xác minh MST/hóa đơn.');
