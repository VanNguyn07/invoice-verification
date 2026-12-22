import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { config } from '../src/config/env.js';
import { extractDocument, extractText, extractXML } from '../src/services/extract.service.js';
import {
  detectInvoiceType,
  sanitizeInvoice,
  validateInvoice,
} from '../src/services/invoice-data.service.js';
import { reconcilePdfWithXml } from '../src/services/xml-reconciliation.service.js';
import {
  buildSyntheticPdf,
  createBilingualVatPdf,
  createBkavBilingualPdf,
  createMisaCombinedHeaderVatPdf,
  createMisaPosSalesPdfAndXml,
  createViettelBilingualAnnotationPdf,
  createViettelKkkntPdfAndXml,
} from './fixtures/pdf-fixture-builder.js';

const FIXTURE_DIR = '/tmp/smartbill-pdf-fixtures';
async function writeFixture(name, bytes) {
  await mkdir(FIXTURE_DIR, { recursive: true });
  const filePath = resolve(FIXTURE_DIR, name);
  await writeFile(filePath, bytes);
  return filePath;
}

function buildPartialTextImagePdfBuffer() {
  const canvas = createCanvas(520, 260);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 520, 260);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Ma so thue: 0109990999', 24, 48);
  ctx.fillText('Cong tien hang: 1.000.000', 24, 96);
  ctx.fillText('Thue suat GTGT: 10%  Tien thue GTGT: 100.000', 24, 144);
  ctx.fillText('Tong cong tien thanh toan: 1.100.000', 24, 192);

  return buildSyntheticPdf({
    items: [
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 180, y: 760 },
      { text: 'Đơn vị bán hàng: CÔNG TY PDF TEXT MẪU', x: 40, y: 720 },
      { text: 'Ký hiệu: 1C26TOC', x: 40, y: 690 },
      { text: 'Số: 00001234', x: 240, y: 690 },
      { text: 'Ngày 15 tháng 10 năm 2026', x: 40, y: 660 },
    ],
    jpegImage: {
      buffer: canvas.toBuffer('image/jpeg'),
      width: 520,
      height: 260,
      x: 36,
      y: 120,
      drawWidth: 520,
      drawHeight: 260,
    },
  });
}

test('Synthetic PDF fixtures extract accurately across VAT, bilingual, combined-header, and POS Sales formats', async () => {
  const viettel = createViettelKkkntPdfAndXml();
  const bilingual = createBilingualVatPdf();
  const misaVat = createMisaCombinedHeaderVatPdf();
  const misaPos = createMisaPosSalesPdfAndXml();

  const cases = [
    {
      name: 'viettel-kkknt.pdf',
      bytes: viettel.pdf,
      type: 'vat',
      sellerTaxCode: '0109990001',
      buyerTaxCode: '0109990002',
      symbol: '1C26TMA',
      number: '28',
      total: '4248986000',
      itemDesc: 'Hàng hóa nông sản mẫu',
      unit: 'KG',
      quantity: '43357',
      expectedValidation: 'passed',
    },
    {
      name: 'bilingual-5pct.pdf',
      bytes: bilingual,
      type: 'vat',
      sellerTaxCode: '0109990003',
      buyerTaxCode: '0109990002',
      symbol: '1C25TMB',
      number: '6',
      total: '1244774979',
      itemDesc: 'Nông sản sơ chế mẫu',
      unit: 'KG',
      quantity: '10046.61',
      expectedValidation: 'passed',
    },
    {
      name: 'misa-combined-header.pdf',
      bytes: misaVat,
      type: 'vat',
      sellerTaxCode: '0109990004',
      buyerTaxCode: '0109990002',
      symbol: '1C26TMC',
      number: '00002924',
      total: '73200000',
      itemDesc: 'Vật tư nông nghiệp mẫu',
      unit: 'kg',
      quantity: '10000',
      expectedValidation: 'warnings', // 10000 * 6971.43 differs from 69714286 by 14 VND
    },
    {
      name: 'misa-pos-sales.pdf',
      bytes: misaPos.pdf,
      type: 'pos_sales',
      sellerTaxCode: '001099000123',
      buyerTaxCode: '',
      symbol: '2C26MYY',
      number: '00069670',
      total: '70000',
      itemDesc: 'Sản phẩm tiêu dùng mẫu',
      unit: 'Cái',
      quantity: '10',
      expectedValidation: 'passed',
    },
  ];

  for (const c of cases) {
    const filePath = await writeFixture(c.name, c.bytes);
    const res = await extractDocument(filePath, 'application/pdf');
    const data = sanitizeInvoice(res.data);
    assert.equal(data.invoiceType, c.type, c.name);
    assert.equal(data.sellerTaxCode, c.sellerTaxCode, c.name);
    assert.equal(data.buyerTaxCode, c.buyerTaxCode, c.name);
    assert.equal(data.symbol, c.symbol, c.name);
    assert.equal(data.number, c.number, c.name);
    assert.equal(data.total, c.total, c.name);
    assert.equal(data.items.length, 1, c.name);
    assert.equal(data.items[0].description, c.itemDesc, c.name);
    assert.equal(data.items[0].unit, c.unit, c.name);
    assert.equal(data.items[0].quantity, c.quantity, c.name);
    assert.equal(validateInvoice(data).state, c.expectedValidation, c.name);
  }
});

test('Generalized pipeline extracts Bkav spaced-MST & Viettel annotation-row multi-label layouts cleanly', async () => {
  const bkavPath = await writeFixture('bkav-bilingual.pdf', createBkavBilingualPdf());
  const bkavRes = await extractDocument(bkavPath, 'application/pdf');
  const bkav = sanitizeInvoice(bkavRes.data);
  assert.equal(bkav.sellerTaxCode, '0109990006');
  assert.equal(bkav.buyerTaxCode, '0109990007');
  assert.equal(bkav.buyerName, 'CÔNG TY TNHH KHÁCH MẪU G');
  assert.equal(bkav.buyerAddress, 'Xã Mẫu B, Tỉnh Đắk Lắk');
  assert.equal(bkav.paymentMethod, 'Chuyển khoản/Cấn trừ');
  assert.equal(bkav.items.length, 1);
  assert.equal(bkav.items[0].description, 'Nông sản mẫu loại I');
  assert.equal(bkav.items[0].unit, 'Kg');
  assert.equal(bkav.items[0].amount, '2420132500');

  const viettelAnnPath = await writeFixture(
    'viettel-annotation.pdf',
    createViettelBilingualAnnotationPdf(),
  );
  const vRes = await extractDocument(viettelAnnPath, 'application/pdf');
  const viettel = sanitizeInvoice(vRes.data);
  assert.equal(viettel.buyerTaxCode, '0109990007');
  assert.equal(viettel.paymentMethod, 'TM/CK');
  assert.equal(viettel.items.length, 1);
  assert.equal(viettel.items[0].description, 'Cà phê sơ chế mẫu');
  assert.equal(viettel.items[0].unit, 'Kg');
  assert.equal(viettel.items[0].quantity, '5312.5');
  assert.equal(viettel.items[0].unitPrice, '80000');
  assert.equal(viettel.items[0].amount, '425000000');
});

test('Generalized pipeline handles unseen item-code multi-item layout without label or annotation leakage', async () => {
  const unseenPdf = buildSyntheticPdf({
    items: [
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 180, y: 780 },
      { text: 'Ký hiệu: 1C26TZZ', x: 400, y: 780 },
      { text: 'Số: 00000099', x: 400, y: 764 },
      { text: 'Ngày 15 tháng 10 năm 2026', x: 180, y: 745 },
      { text: 'CÔNG TY CP CUNG ỨNG MẪU Z', x: 35, y: 715 },
      { text: 'Mã số thuế: 0309991122', x: 35, y: 699 },
      { text: 'Tên đơn vị: CÔNG TY TNHH KHÁCH HÀNG Z', x: 35, y: 660 },
      { text: 'Mã số thuế: 0308887766', x: 35, y: 644 },
      { text: 'Hình thức thanh toán: Chuyển khoản', x: 35, y: 628 },
      { text: 'STT', x: 30, y: 580 },
      { text: 'Mã hàng', x: 65, y: 580 },
      { text: 'Tên hàng hóa', x: 130, y: 580 },
      { text: 'ĐVT', x: 295, y: 580 },
      { text: 'SL', x: 345, y: 580 },
      { text: 'Đơn giá', x: 405, y: 580 },
      { text: 'Thành tiền', x: 490, y: 580 },
      { text: 'A  B  C  D  1  2  3=1x2', x: 30, y: 562 },
      { text: '1', x: 32, y: 544 },
      { text: 'SP01', x: 65, y: 544 },
      { text: 'Thiết bị đo lường', x: 120, y: 544 },
      { text: 'Bộ', x: 298, y: 544 },
      { text: '2', x: 348, y: 544 },
      { text: '1.500.000', x: 405, y: 544 },
      { text: '3.000.000', x: 490, y: 544 },
      { text: 'Cộng tiền hàng: 3.000.000', x: 35, y: 490 },
      { text: 'Thuế suất GTGT: 10%', x: 35, y: 472 },
      { text: 'Tiền thuế GTGT: 300.000', x: 240, y: 472 },
      { text: 'Tổng tiền thanh toán: 3.300.000', x: 35, y: 454 },
    ],
  });
  const unseenPath = await writeFixture('unseen-sku.pdf', unseenPdf);
  const res = await extractDocument(unseenPath, 'application/pdf');
  const d = sanitizeInvoice(res.data);
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].description, 'Thiết bị đo lường');
  assert.equal(d.items[0].unit, 'Bộ');
  assert.equal(d.items[0].quantity, '2');
  assert.equal(d.items[0].unitPrice, '1500000');
  assert.equal(d.items[0].amount, '3000000');
});

test('Synthetic MISA POS Sales PDF reconciles cleanly with its XML reference and never backfills missing PDF fields', async () => {
  const { pdf, xml } = createMisaPosSalesPdfAndXml();
  const pdfPath = await writeFixture('misa-pos-reconcile.pdf', pdf);

  const extractedPdf = await extractDocument(pdfPath, 'application/pdf');
  const parsedXml = extractXML(xml);
  const pdfData = sanitizeInvoice(extractedPdf.data);

  const matched = reconcilePdfWithXml({
    pdfData,
    rawText: extractedPdf.rawText,
    xmlData: parsedXml.data,
    xmlExtras: parsedXml.metadata.xmlExtras,
  });

  assert.equal(matched.status, 'MATCHED');
  assert.equal(matched.summary.mismatched, 0);
  assert.equal(matched.summary.mismatchedItems, 0);
  assert.equal(matched.items[0].status, 'matched');
  assert.equal(matched.fields.find((f) => f.key === 'taxAuthorityCode').status, 'matched');
  assert.equal(matched.fields.find((f) => f.key === 'discountAmount').status, 'not_applicable');

  // Remove invoice number from PDF data and confirm XML never fills it in
  const incompletePdf = { ...pdfData, number: '' };
  const insufficient = reconcilePdfWithXml({
    pdfData: incompletePdf,
    rawText: extractedPdf.rawText,
    xmlData: parsedXml.data,
    xmlExtras: parsedXml.metadata.xmlExtras,
  });
  assert.equal(incompletePdf.number, '');
  assert.equal(insufficient.status, 'INSUFFICIENT_DATA');
  assert.equal(insufficient.fields.find((f) => f.key === 'number').status, 'missing');
  assert.equal(insufficient.fields.find((f) => f.key === 'number').pdfValue, '');
  assert.equal(insufficient.fields.find((f) => f.key === 'number').xmlValue, '00069670');
});

test('extractText supports combined template/symbol, 12-digit CCCD, discounts, multi-rate tax, wrapped items, and excludes provider MST', () => {
  const vatText = [
    'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ',
    'MẪU THỬ NGHIỆM',
    'MST: 0312345678',
    'Địa chỉ: 120 Đường Mẫu, Quận 1, TP HCM',
    'HÓA ĐƠN GIÁ TRỊ GIA TĂNG',
    'Mẫu số - Ký hiệu: 1/C26TMA',
    'Số hóa đơn: 00001580',
    'Ngày lập: 14/09/2026',
    'Đơn vị mua hàng: CÔNG TY CP KHÁCH HÀNG MẪU',
    'Mã số thuế: 0109876543-001',
    'Địa chỉ: Quận Cầu Giấy, TP Hà Nội',
    'Hình thức thanh toán: Chuyển khoản  Số tài khoản: 123456789',
    'STT  Tên hàng hóa, dịch vụ  ĐVT  Số lượng  Đơn giá  Thành tiền  Thuế suất  Tiền thuế',
    '1  Phần mềm quản lý kho  Gói  1  10.000.000  10.000.000  10%  1.000.000',
    'phiên bản doanh nghiệp',
    '2  Dịch vụ bảo trì  Tháng  2  1.000.000  2.000.000  8%  160.000',
    'Cộng tiền hàng hóa, dịch vụ: 12.000.000',
    'Chiết khấu thương mại: 500.000',
    'Tổng tiền thuế GTGT: 1.160.000',
    'Số tiền phải thanh toán: 12.660.000',
    'Đơn vị cung cấp dịch vụ Hóa đơn điện tử: Nhà cung cấp Mẫu, MST: 0100109106',
  ].join('\n');

  const d = sanitizeInvoice(extractText(vatText));
  assert.equal(d.sellerName, 'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ MẪU THỬ NGHIỆM');
  assert.equal(d.sellerTaxCode, '0312345678');
  assert.equal(d.buyerTaxCode, '0109876543-001');
  assert.equal(d.symbol, '1C26TMA');
  assert.equal(d.number, '00001580');
  assert.equal(d.date, '2026-09-14');
  assert.equal(d.paymentMethod, 'Chuyển khoản');
  assert.equal(d.subtotal, '12000000');
  assert.equal(d.discountAmount, '500000');
  assert.equal(d.taxRate, 'MIXED');
  assert.equal(d.taxAmount, '1160000');
  assert.equal(d.total, '12660000');
  assert.equal(d.items.length, 2);
  assert.equal(d.items[0].description, 'Phần mềm quản lý kho phiên bản doanh nghiệp');
  assert.equal(d.items[1].taxRate, '8');
  assert.equal(validateInvoice(d).state, 'passed');
});

test('validateInvoice applies type-specific rules for Sales vs VAT invoices', () => {
  const sales = sanitizeInvoice({
    invoiceType: 'sales',
    sellerTaxCode: '001099000123',
    sellerName: 'Hộ kinh doanh Mẫu',
    symbol: '2C26MYY',
    number: '12',
    date: '2026-10-01',
    currency: 'VND',
    subtotal: '',
    taxRate: '',
    taxAmount: '',
    total: '500000',
    items: [
      {
        description: 'Hàng hóa A',
        unit: 'Cái',
        quantity: '5',
        unitPrice: '100000',
        amount: '500000',
      },
    ],
  });
  assert.equal(detectInvoiceType(sales).isSales, true);
  assert.equal(validateInvoice(sales).state, 'passed');

  const vatMissingTax = sanitizeInvoice({ ...sales, invoiceType: 'vat', symbol: '1C26TAA' });
  const vatValidation = validateInvoice(vatMissingTax);
  assert.equal(vatValidation.state, 'errors');
  assert.ok(vatValidation.findings.some((f) => f.code === 'REQUIRED' && f.field === 'taxAmount'));
});

test('Gemini fallback receives the original PDF and fills blanks without implicit OCR', async () => {
  const previous = config.gemini;
  config.gemini = { ...previous, enabled: true, apiKey: 'PDF_TEST_ONLY' };
  try {
    const pdfPath = await writeFixture('partial-text-gemini.pdf', buildPartialTextImagePdfBuffer());
    let receivedPdf = null;
    const extracted = await extractDocument(pdfPath, 'application/pdf', {
      cloudAiAuthorized: true,
      ocrFn: async () => assert.fail('OCR must not run'),
      geminiFn: async (bytes, mime) => {
        receivedPdf = bytes;
        assert.equal(mime, 'application/pdf');
        return {
          method: 'gemini',
          rawText: '',
          metadata: {},
          data: extractText(
            [
              'Đơn vị bán hàng: TÊN AI ĐỌC KHÁC KHÔNG ĐƯỢC GHI ĐÈ',
              'Mã số thuế: 0109990999',
              'Cộng tiền hàng: 1.000.000',
              'Thuế suất GTGT: 10%  Tiền thuế GTGT: 100.000',
              'Tổng cộng tiền thanh toán: 1.100.000',
            ].join('\n'),
          ),
        };
      },
    });
    assert.equal(receivedPdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(extracted.method, 'pdf_text_gemini');
    assert.equal(extracted.data.sellerName, 'CÔNG TY PDF TEXT MẪU');
    assert.equal(extracted.data.symbol, '1C26TOC');
    assert.equal(extracted.data.total, '1100000');
    assert.equal(extracted.metadata.fieldSources.total, 'gemini');
  } finally {
    config.gemini = previous;
  }
});

test('missing PDF fallback consent is surfaced for confirmation, not swallowed or sent to OCR', async () => {
  const previous = config.gemini;
  config.gemini = { ...previous, enabled: true, apiKey: 'PDF_TEST_ONLY' };
  try {
    const path = await writeFixture('partial-needs-consent.pdf', buildPartialTextImagePdfBuffer());
    await assert.rejects(
      extractDocument(path, 'application/pdf', {
        ocrFn: async () => assert.fail('No OCR fallback'),
        geminiFn: async () => assert.fail('No AI without consent'),
      }),
      { code: 'AI_CONSENT_REQUIRED' },
    );
  } finally {
    config.gemini = previous;
  }
});

test('disabled Gemini preserves partial PDF text without silently invoking OCR', async () => {
  const previous = config.gemini;
  config.gemini = { ...previous, enabled: false };
  try {
    const path = await writeFixture('partial-unconfigured.pdf', buildPartialTextImagePdfBuffer());
    const extracted = await extractDocument(path, 'application/pdf', {
      ocrFn: async () => assert.fail('No OCR fallback'),
    });
    assert.equal(extracted.method, 'pdf_text');
    assert.equal(extracted.metadata.aiFailure.code, 'AI_NOT_CONFIGURED');
    assert.equal(extracted.data.sellerName, 'CÔNG TY PDF TEXT MẪU');
    assert.equal(extracted.data.total, '');
  } finally {
    config.gemini = previous;
  }
});
