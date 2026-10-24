import { mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config } from '../src/config/env.js';
const dir = resolve(config.storage, 'ocr-models');
await mkdir(dir, { recursive: true });
try {
  for (const lang of config.ocrLang.split('+')) {
    if (!/^(vie|eng)$/.test(lang)) throw new Error('Chỉ hỗ trợ vie và eng trong bộ chuẩn bị.');
    console.log('Đang tải dữ liệu OCR:', lang);
    const r = await fetch(`https://tessdata.projectnaptha.com/4.0.0/${lang}.traineddata.gz`, {
      signal: AbortSignal.timeout(120000),
    });
    if (!r.ok) throw new Error('Không tải được dữ liệu OCR.');
    const tmp = resolve(dir, lang + '.tmp');
    await writeFile(tmp, Buffer.from(await r.arrayBuffer()));
    await rename(tmp, resolve(dir, lang + '.traineddata.gz'));
  }
  console.log(
    'Dữ liệu OCR đã sẵn sàng trên máy; xử lý hóa đơn không gửi ảnh đến dịch vụ bên ngoài.',
  );
} catch (e) {
  console.error('Chưa chuẩn bị được OCR:', e.message);
  process.exitCode = 1;
}
