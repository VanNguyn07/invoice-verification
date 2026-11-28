import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  parseBillNumber,
  validateAndNormalizeBill,
  normalizeSellerName,
  matchSellerName,
  reconcileBillWithInvoice,
  computeReconciliationState,
} from '../src/services/bill.service.js';
import { parseExcelBill } from '../src/services/excel-bill.service.js';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files, { compress = true } = {}) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const nameBuf = Buffer.from(name, 'utf8');
    const data = compress ? deflateRawSync(raw) : raw;
    const method = compress ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localChunks.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralChunks.push(central);

    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralBuf, eocd]);
}

function colLetter(idx) {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildXlsx(rows, { sharedStrings = null, richTextIndex = null, compress = true } = {}) {
  const strings = sharedStrings || [];
  const stringMap = new Map(strings.map((s, i) => [s, i]));

  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((cell, cIdx) => {
          if (cell === '' || cell == null) return '';
          const ref = `${colLetter(cIdx)}${rNum}`;
          if (typeof cell === 'number') {
            return `<c r="${ref}"><v>${cell}</v></c>`;
          }
          if (typeof cell === 'object' && cell.inline) {
            return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(cell.inline)}</t></is></c>`;
          }
          const text = String(cell);
          if (!stringMap.has(text)) {
            stringMap.set(text, strings.length);
            strings.push(text);
          }
          return `<c r="${ref}" t="s"><v>${stringMap.get(text)}</v></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  const siXml = strings
    .map((s, idx) => {
      if (idx === richTextIndex) {
        const mid = Math.ceil(s.length / 2);
        return `<si><r><t>${escapeXml(s.slice(0, mid))}</t></r><r><t>${escapeXml(s.slice(mid))}</t></r></si>`;
      }
      return `<si><t>${escapeXml(s)}</t></si>`;
    })
    .join('');

  return buildZip(
    {
      '[Content_Types].xml':
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
      'xl/workbook.xml':
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="BillMuaHang" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><sst>${siXml}</sst>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData></worksheet>`,
    },
    { compress },
  );
}

test('parseBillNumber: xử lý số Việt Nam, khoa học, đơn vị tiền và từ chối số âm/lỗi Excel', () => {
  assert.equal(parseBillNumber('4.248.986.000').value, '4248986000');
  assert.equal(parseBillNumber('10.046,61').value, '10046.61');
  assert.equal(parseBillNumber('1,500,000 VND').value, '1500000');
  assert.equal(parseBillNumber(1e7).value, '10000000');
  assert.equal(parseBillNumber('1.5e6').value, '1500000');
  assert.equal(parseBillNumber('-100').valid, false);
  assert.equal(parseBillNumber('#VALUE!').valid, false);
  assert.equal(parseBillNumber('').empty, true);
});

test('validateAndNormalizeBill: tự tính thành tiền từng dòng, tổng thanh toán và đánh dấu lỗi từng trường', () => {
  const ok = validateAndNormalizeBill({
    sellerName: 'Công ty TNHH Mẫu',
    sellerTaxCode: '',
    items: [
      { description: 'Cà phê nhân xô', quantity: '43.357', unitPrice: '98.000' },
      { description: 'Phí vận chuyển', quantity: '2.5', unitPrice: '100000.5' },
    ],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.bill.items[0].lineTotal, '4248986000');
  assert.equal(ok.bill.items[1].lineTotal, '250001.25');
  assert.equal(ok.bill.totalAmount, '4249236001.25');

  assert.throws(
    () =>
      validateAndNormalizeBill({
        sellerName: '',
        sellerTaxCode: '',
        items: [{ description: '', quantity: '0', unitPrice: '-5' }],
      }),
    (err) => {
      assert.equal(err.code, 'INVALID_BILL');
      assert.ok(err.diagnostics.fieldErrors.sellerName);
      assert.ok(err.diagnostics.fieldErrors.sellerTaxCode);
      assert.ok(err.diagnostics.fieldErrors['items.0.description']);
      assert.ok(err.diagnostics.fieldErrors['items.0.quantity']);
      assert.ok(err.diagnostics.fieldErrors['items.0.unitPrice']);
      return true;
    },
  );
});

test('parseExcelBill: đọc .xlsx hợp lệ với rich text, cột thưa và cảnh báo chênh thành tiền dòng', () => {
  const xlsx = buildXlsx(
    [
      ['Đơn vị bán hàng:', 'Công ty Cổ phần Nông sản Việt'],
      ['MST bên bán', '6001621201'],
      ['Người mua:', 'Công ty Mua Hàng'],
      [],
      ['STT', 'Tên hàng hóa', '', 'Số lượng', 'Đơn giá (đã gồm thuế)', 'Thành tiền'],
      [1, 'Cà phê nhân xô', '', 10, 98000, 980000],
      [2, { inline: 'Bao bì đóng gói' }, '', '2,5', 10000, 30000],
      ['Tổng cộng', '', '', '', '', 1010000],
    ],
    { richTextIndex: 1 },
  );

  const res = parseExcelBill(xlsx, 'bill-test.xlsx');
  assert.equal(res.valid, true);
  assert.equal(res.bill.sellerName, 'Công ty Cổ phần Nông sản Việt');
  assert.equal(res.bill.sellerTaxCode, '6001621201');
  assert.equal(res.bill.items.length, 2);
  assert.equal(res.bill.items[0].lineTotal, '980000');
  assert.equal(res.bill.items[1].lineTotal, '25000');
  assert.equal(res.bill.totalAmount, '1005000');
  assert.equal(res.warnings.length, 1);
  assert.equal(res.warnings[0].code, 'EXCEL_LINE_AMOUNT_MISMATCH');
  assert.equal(res.warnings[0].rowIndex, 1);
  assert.equal(res.warnings[0].excelRow, 7);
});

test('parseExcelBill: giữ lại dữ liệu đã nhận diện khi thiếu trường và đánh dấu trường lỗi', () => {
  const xlsx = buildXlsx(
    [
      ['Tên hàng hóa', 'Số lượng', 'Đơn giá', 'Thành tiền'],
      ['Phân bón NPK', 5, '', 500000],
      ['', 2, 100000, 200000],
    ],
    { compress: false },
  );

  const res = parseExcelBill(xlsx, 'partial.xlsx');
  assert.equal(res.valid, false);
  assert.equal(res.bill.items.length, 2);
  assert.equal(res.bill.items[0].description, 'Phân bón NPK');
  assert.equal(res.bill.items[0].quantity, '5');
  assert.ok(res.fieldErrors.sellerName);
  assert.ok(res.fieldErrors.sellerTaxCode);
  assert.ok(res.fieldErrors['items.0.unitPrice']);
  assert.ok(res.fieldErrors['items.1.description']);
});

test('parseExcelBill: từ chối file hỏng hoặc XML chứa DTD/ENTITY', () => {
  assert.throws(() => parseExcelBill(Buffer.from('not-xlsx'), 'bad.xlsx'), (e) => e.code === 'INVALID_EXCEL');
  assert.throws(() => parseExcelBill(Buffer.from('PK'), 'bad.xls'), (e) => e.code === 'INVALID_EXCEL');

  const xxeXlsx = buildZip({
    'xl/workbook.xml': '<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]><workbook/>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
  });
  assert.throws(() => parseExcelBill(xxeXlsx, 'xxe.xlsx'), (e) => e.code === 'INVALID_EXCEL');
});

test('matchSellerName: nhận diện viết tắt phổ biến và từ chối tên không đủ căn cứ hoặc khác loại hình', () => {
  assert.equal(
    matchSellerName('Cty TNHH Thương mại Dịch vụ Á Châu', 'CÔNG TY TRÁCH NHIỆM HỮU HẠN TM DV Á CHÂU'),
    true,
  );
  assert.equal(
    matchSellerName('Công ty CP ABC Việt Nam', 'Công ty TNHH ABC Việt Nam'),
    false,
  );
  assert.equal(matchSellerName('Công ty TNHH', 'Công ty TNHH'), false);
  assert.equal(normalizeSellerName('Cty CP Đầu tư XYZ').legalForms[0], 'cp');
});

test('reconcileBillWithInvoice: kiểm tra đủ 6 trạng thái và thứ tự ưu tiên MST -> Tên -> Tổng tiền', () => {
  const baseBill = validateAndNormalizeBill({
    sellerName: 'Công ty TNHH Mẫu A',
    sellerTaxCode: '6001621201',
    items: [{ description: 'Hàng A', quantity: '10', unitPrice: '100000' }],
  }).bill;

  // 1. MATCHED theo MST (ưu tiên MST ngay cả khi tên bên bán viết khác)
  const matched = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6001621201', sellerName: 'Tên rút gọn khác', total: '1000000' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(matched.status, 'MATCHED');
  assert.equal(matched.matchedBy, 'tax_code');

  // 2. AMOUNT_MISMATCH (invoice higher & invoice lower)
  const higher = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6001621201', sellerName: 'Công ty TNHH Mẫu A', total: '1050000' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(higher.status, 'AMOUNT_MISMATCH');
  assert.equal(higher.differenceDirection, 'invoice_higher');
  assert.equal(higher.differenceAmount, '50000');

  const lower = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6001621201', sellerName: 'Công ty TNHH Mẫu A', total: '920000' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(lower.status, 'AMOUNT_MISMATCH');
  assert.equal(lower.differenceDirection, 'invoice_lower');
  assert.equal(lower.differenceAmount, '80000');

  // 3. SELLER_TAX_CODE_MISMATCH (không đối chiếu tổng tiền dù tổng tiền giống nhau)
  const taxMismatch = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '0100100100', sellerName: 'Công ty TNHH Mẫu A', total: '1000000' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(taxMismatch.status, 'SELLER_TAX_CODE_MISMATCH');
  assert.equal(taxMismatch.invoiceTotal, null);

  // 4. Fallback đối chiếu tên bên bán khi thiếu MST một bên -> MATCHED hoặc SELLER_UNIDENTIFIED
  const billNoTax = validateAndNormalizeBill({
    sellerName: 'Cty TNHH TM Thành Công',
    sellerTaxCode: '',
    items: [{ description: 'Hàng A', quantity: '1', unitPrice: '500000' }],
  }).bill;
  const nameMatched = reconcileBillWithInvoice({
    bill: { ...billNoTax, dataVersion: 1 },
    invoiceData: {
      sellerTaxCode: '6009998887',
      sellerName: 'Công ty Trách nhiệm hữu hạn Thương mại Thành Công',
      total: '500000',
    },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(nameMatched.status, 'MATCHED');
  assert.equal(nameMatched.matchedBy, 'seller_name');

  const unidentified = reconcileBillWithInvoice({
    bill: { ...billNoTax, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6009998887', sellerName: 'Công ty TNHH Khác Biệt', total: '500000' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(unidentified.status, 'SELLER_UNIDENTIFIED');

  // 5. INSUFFICIENT_PDF_DATA (PDF scan OCR và PDF thiếu dữ liệu)
  const scannedPdf = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6001621201', sellerName: 'Công ty TNHH Mẫu A', total: '1000000' },
    extraction: { method: 'ocr' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(scannedPdf.status, 'INSUFFICIENT_PDF_DATA');
  assert.equal(scannedPdf.reasonCode, 'SCANNED_PDF_UNSUPPORTED');

  const missingTotal = reconcileBillWithInvoice({
    bill: { ...baseBill, dataVersion: 1 },
    invoiceData: { sellerTaxCode: '6001621201', sellerName: 'Công ty TNHH Mẫu A', total: '' },
    extraction: { method: 'pdf_text' },
    mimeType: 'application/pdf',
    invoiceVersion: 1,
    processingState: 'ready',
  });
  assert.equal(missingTotal.status, 'INSUFFICIENT_PDF_DATA');
  assert.equal(missingTotal.reasonCode, 'MISSING_PDF_TOTAL');

  // 6. NEEDS_RECONCILIATION khi bill hoặc dữ liệu tham chiếu hóa đơn thay đổi
  const latestRecord = {
    id: 'rec-1',
    bill_version: 1,
    invoice_version: 1,
    status: 'MATCHED',
    reason_code: 'AMOUNT_MATCHED',
    invoice_snapshot: {
      sellerName: 'Công ty TNHH Mẫu A',
      sellerTaxCode: '6001621201',
      total: '1000000',
    },
  };
  const freshState = computeReconciliationState({
    invoice: {
      processing_state: 'ready',
      data_version: 2,
      data: {
        sellerName: 'Công ty TNHH Mẫu A',
        sellerTaxCode: '6001621201',
        total: '1000000',
        buyerAddress: 'Sửa trường không tham chiếu',
      },
    },
    bill: { data_version: 1 },
    history: [latestRecord],
  });
  assert.equal(freshState.status, 'MATCHED');

  const staleByInvoiceTotal = computeReconciliationState({
    invoice: {
      processing_state: 'ready',
      data_version: 2,
      data: { sellerName: 'Công ty TNHH Mẫu A', sellerTaxCode: '6001621201', total: '1200000' },
    },
    bill: { data_version: 1 },
    history: [latestRecord],
  });
  assert.equal(staleByInvoiceTotal.status, 'NEEDS_RECONCILIATION');

  const staleByBill = computeReconciliationState({
    invoice: {
      processing_state: 'ready',
      data_version: 1,
      data: { sellerName: 'Công ty TNHH Mẫu A', sellerTaxCode: '6001621201', total: '1000000' },
    },
    bill: { data_version: 2 },
    history: [latestRecord],
  });
  assert.equal(staleByBill.status, 'NEEDS_RECONCILIATION');
});
