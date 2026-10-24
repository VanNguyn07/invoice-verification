import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extractDocument } from '../server/src/services/extract.service.js';
import { sanitizeInvoice, validateInvoice } from '../server/src/services/invoice-data.service.js';
const samples = [
  ['/home/vannguyen/Downloads/6001621201-C26THH28.pdf', '6001621201', '4248986000', '28'],
  [
    '/home/vannguyen/Downloads/1C26THT_00002924_6001396732.pdf',
    '6000518360',
    '73200000',
    '00002924',
  ],
];
for (const [file, tax, total, number] of samples) {
  const r = await extractDocument(file, 'application/pdf');
  const data = sanitizeInvoice(r.data);
  assert.equal(data.sellerTaxCode, tax);
  assert.equal(data.total, total);
  assert.equal(data.number, number);
  assert.equal(data.items.length, 1);
  assert.notEqual(validateInvoice(data).state, 'errors');
  console.log(
    'PDF PASS:',
    file.split('/').at(-1),
    'MST, số, tổng tiền và dòng hàng đúng dữ liệu mẫu.',
  );
}
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
const { createCanvas } = await import('@napi-rs/canvas');
const doc = await getDocument({
  data: new Uint8Array(await readFile(samples[0][0])),
  useSystemFonts: true,
  isEvalSupported: false,
}).promise;
try {
  const page = await doc.getPage(1),
    viewport = page.getViewport({ scale: 1.5 }),
    canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  await mkdir('/tmp/smartbill-ocr-check', { recursive: true });
  const path = '/tmp/smartbill-ocr-check/sample.png';
  await writeFile(path, canvas.toBuffer('image/png'));
  const result = await extractDocument(path, 'image/png');
  assert.equal(result.method, 'ocr');
  assert.ok(result.rawText.length > 100);
  console.log(
    'OCR PASS: chạy Tesseract.js trên ảnh dựng từ PDF; nhận được văn bản. Độ chính xác từng trường cần người dùng kiểm tra.',
  );
} finally {
  await doc.destroy();
}
