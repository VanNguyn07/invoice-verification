import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLocalNumber,
  sanitizeInvoice,
  validateInvoice,
  reviewPolicy,
  querySnapshot,
} from '../src/services/invoice-data.service.js';
import { extractText, extractXML } from '../src/services/extract.service.js';
const data = () =>
  sanitizeInvoice({
    sellerTaxCode: '6001621201',
    sellerName: 'Công ty mẫu',
    symbol: '1C26THH',
    number: '00000028',
    date: '2026-08-06',
    currency: 'VND',
    subtotal: '100000',
    taxRate: '5',
    taxAmount: '5000',
    total: '105000',
    items: [
      { description: 'Sản phẩm', unit: 'KG', quantity: '10', unitPrice: '10000', amount: '100000' },
    ],
  });
const invoice = { data_version: 2, processing_state: 'ready', review_state: 'pending' };
test('Đọc số Việt Nam, giữ chính xác tiền lớn và phần thập phân', () => {
  assert.equal(parseLocalNumber('4.248.986.000'), '4248986000');
  assert.equal(parseLocalNumber('10.046,61'), '10046.61');
  assert.equal(parseLocalNumber('6.971,43'), '6971.43');
  assert.equal(parseLocalNumber('43.357'), '43357');
  assert.equal(parseLocalNumber('123456789012345678'), '123456789012345678');
});
test('Kiểm tra số học dùng Decimal; lỗi tổng thanh toán khác cảnh báo làm tròn dòng', () => {
  assert.equal(validateInvoice(data()).state, 'passed');
  const d = data();
  d.total = '105100';
  assert.equal(
    validateInvoice(d).findings.find((x) => x.code === 'TOTAL_MISMATCH').severity,
    'error',
  );
  d.total = '105000';
  d.items[0].amount = '99997';
  assert.equal(
    validateInvoice(d).findings.find((x) => x.code === 'ITEM_ARITHMETIC').severity,
    'warning',
  );
});
test('Thiếu dữ liệu, định dạng MST, số hóa đơn, trùng hồ sơ có lỗi riêng', () => {
  const d = data();
  d.sellerTaxCode = '123';
  d.number = '0';
  d.sellerName = '';
  const codes = validateInvoice(d, { duplicate: true }).findings.map((x) => x.code);
  for (const c of ['TAX_CODE_FORMAT', 'NUMBER_ZERO', 'REQUIRED', 'DUPLICATE_INVOICE'])
    assert.ok(codes.includes(c));
});
test('Không nhận số âm, NaN, ngày không tồn tại hoặc đối tượng thay chuỗi', () => {
  for (const values of [
    { total: '-1' },
    { total: 'NaN' },
    { date: '2026-02-30' },
    { sellerName: { bad: true } },
  ])
    assert.throws(() => sanitizeInvoice({ ...data(), ...values }));
});
test('Chưa đối chiếu chỉ được chấp nhận nội bộ khi có lý do; không đổi trạng thái nguồn', () => {
  assert.throws(
    () => reviewPolicy(invoice, [], [], 'accept', ''),
    (e) => e.code === 'REASON_REQUIRED',
  );
  assert.equal(
    reviewPolicy(invoice, [], [], 'accept', 'Đã kiểm tra tài liệu gốc và chấp nhận nội bộ'),
    'accepted',
  );
});
test('Lỗi dữ liệu bắt buộc chặn gửi và chấp nhận; hồ sơ sai trạng thái bị chặn', () => {
  const findings = [{ severity: 'error' }];
  assert.throws(
    () => reviewPolicy(invoice, findings, [], 'accept', 'Lý do hợp lệ để xử lý'),
    (e) => e.code === 'VALIDATION_BLOCKED',
  );
  assert.throws(
    () => reviewPolicy({ ...invoice, review_state: 'draft' }, findings, [], 'submit', ''),
    (e) => e.code === 'VALIDATION_BLOCKED',
  );
  assert.throws(
    () => reviewPolicy({ ...invoice, review_state: 'draft' }, [], [], 'accept', 'Lý do đủ dài'),
    (e) => e.code === 'REVIEW_STATE',
  );
});
test('Kết quả cũ không dùng để xét duyệt; kết quả mới nhất theo từng nguồn được áp dụng', () => {
  const old = [
    { kind: 'company', invoice_version: 1, outcome: 'FOUND' },
    { kind: 'invoice', invoice_version: 1, outcome: 'MATCH' },
  ];
  assert.throws(
    () => reviewPolicy(invoice, [], old, 'accept', ''),
    (e) => e.code === 'REASON_REQUIRED',
  );
  const fresh = [
    { kind: 'invoice', invoice_version: 2, outcome: 'MATCH' },
    { kind: 'company', invoice_version: 2, outcome: 'FOUND' },
    { kind: 'invoice', invoice_version: 2, outcome: 'MISMATCH' },
  ];
  assert.equal(reviewPolicy(invoice, [], fresh, 'accept', ''), 'accepted');
  fresh.unshift({ kind: 'invoice', invoice_version: 2, outcome: 'MISMATCH' });
  assert.throws(
    () => reviewPolicy(invoice, [], fresh, 'accept', 'Lý do dài nhưng chưa giải quyết'),
    (e) => e.code === 'SOURCE_MISMATCH',
  );
});
test('Query lưu MST, ký hiệu và số đúng định dạng nguồn, không tự đổi CAPTCHA', () => {
  assert.deepEqual(querySnapshot(data()), {
    taxCode: '6001621201',
    symbol: 'C26THH',
    number: '28',
    total: '105000',
  });
});
test('Đọc XML theo cấu trúc, giữ số hóa đơn có số 0 đầu và không khẳng định chữ ký hợp lệ', () => {
  const xml =
    '<HDon><DLHDon><TTChung><KHHDon>C26THT</KHHDon><SHDon>00002924</SHDon><NLap>2026-10-17</NLap><DVTTe>VND</DVTTe></TTChung><NDHDon><NBan><MST>6000518360</MST><Ten>Công ty A</Ten></NBan><NMua><MST>6001396732</MST><Ten>Công ty B</Ten></NMua><DSHHDVu><HHDVu><THHDVu>Phân bón</THHDVu><SLuong>10000.00</SLuong><DGia>6971.43</DGia><ThTien>69714286</ThTien><TSuat>5%</TSuat></HHDVu></DSHHDVu><TToan><TgTCThue>69714286</TgTCThue><TgTThue>3485714</TgTThue><TgTTTBSo>73200000</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>';
  const result = extractXML(xml);
  assert.equal(result.data.number, '00002924');
  assert.equal(result.data.total, '73200000');
  assert.equal(result.data.items[0].unitPrice, '6971.43');
  assert.equal(result.metadata.digitalSignatureVerified, false);
});
test('Từ chối XML lỗi, DTD và cấu trúc chưa hỗ trợ', () => {
  for (const s of ['<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><x/>', '<x>', '<x/>'])
    assert.throws(() => extractXML(s));
});
test('Trích xuất văn bản có KKKNT thành tiền thuế 0; không kéo số tài khoản vào phương thức', () => {
  const text =
    'CÔNG TY MẪU\nMã số thuế: 6001621201\nKý hiệu: 1C26THH\nSố: 28\nNgày 06 tháng 08 năm 2026\nTên đơn vị: CÔNG TY MUA\nMã số thuế: 6001396732\nHình thức thanh toán: TM/CK  Số tài khoản:\n1  CÀ PHÊ NHÂN XÔ  KG  43.357  98.000  4.248.986.000\nCộng tiền hàng: 4.248.986.000\nThuế suất GTGT: KKKNT  Tiền thuế GTGT: .....\\....\nTổng cộng tiền thanh toán: 4.248.986.000';
  const d = extractText(text);
  assert.equal(d.paymentMethod, 'TM/CK');
  assert.equal(d.taxAmount, '0');
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].quantity, '43357');
});
