import Decimal from 'decimal.js';
import { fail } from '../lib/errors.js';
export const fields = [
  'sellerTaxCode',
  'sellerName',
  'sellerAddress',
  'buyerTaxCode',
  'buyerName',
  'buyerAddress',
  'symbol',
  'number',
  'date',
  'paymentMethod',
  'currency',
  'subtotal',
  'taxRate',
  'taxAmount',
  'total',
];
const decimalFields = new Set(['subtotal', 'taxAmount', 'total']);
export function canonicalNumber(value) {
  if (value === '' || value == null) return '';
  const s = String(value).trim();
  if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(s))
    fail(
      'Số lượng và số tiền phải là số không âm, dùng dấu chấm cho phần thập phân.',
      'INVALID_NUMBER',
    );
  return new Decimal(s).toFixed();
}
export function parseLocalNumber(value) {
  if (!value) return '';
  let s = String(value).replace(/[^\d.,-]/g, '');
  if (!s || s === '-') return '';
  if (s.includes(',') && s.includes('.'))
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.')
        ? s.replace(/\./g, '').replace(',', '.')
        : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  else if (s.includes('.') && /^-?\d{1,3}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  try {
    return new Decimal(s).toFixed();
  } catch {
    return '';
  }
}
export function sanitizeInvoice(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    fail('Dữ liệu hóa đơn không hợp lệ.');
  const out = {};
  for (const f of fields) {
    if (typeof body[f] !== 'string' && typeof body[f] !== 'number' && body[f] != null)
      fail('Trường hóa đơn không hợp lệ.');
    const s = String(body[f] ?? '')
      .trim()
      .normalize('NFC');
    if (s.length > 1000) fail('Nội dung trường quá dài.');
    out[f] = decimalFields.has(f) ? canonicalNumber(s) : s;
  }
  if (out.date && !/^\d{4}-\d{2}-\d{2}$/.test(out.date))
    fail('Ngày hóa đơn phải theo định dạng YYYY-MM-DD.');
  if (out.date) {
    const d = new Date(out.date + 'T00:00:00Z');
    if (Number.isNaN(+d) || d.toISOString().slice(0, 10) !== out.date)
      fail('Ngày hóa đơn không tồn tại.');
  }
  out.symbol = out.symbol.toUpperCase();
  out.currency = out.currency || 'VND';
  if (!Array.isArray(body.items) || body.items.length > 300)
    fail('Danh sách dòng hàng không hợp lệ, tối đa 300 dòng.');
  out.items = body.items.map((it, i) => {
    if (!it || typeof it !== 'object') fail('Dòng hàng không hợp lệ.');
    const n = {
      position: i + 1,
      description: String(it.description ?? '')
        .trim()
        .slice(0, 1000),
      unit: String(it.unit ?? '')
        .trim()
        .slice(0, 30),
      taxRate: String(it.taxRate ?? '')
        .trim()
        .slice(0, 30),
    };
    for (const f of ['quantity', 'unitPrice', 'amount', 'taxAmount']) n[f] = canonicalNumber(it[f]);
    return n;
  });
  return out;
}
export function validateInvoice(data, { duplicate = false } = {}) {
  const findings = [];
  const add = (severity, code, field, message) => findings.push({ severity, code, field, message });
  const required = {
    sellerTaxCode: 'MST người bán',
    sellerName: 'Tên người bán',
    symbol: 'Ký hiệu hóa đơn',
    number: 'Số hóa đơn',
    date: 'Ngày hóa đơn',
    subtotal: 'Cộng tiền hàng',
    taxAmount: 'Tiền thuế',
    total: 'Tổng thanh toán',
  };
  for (const [f, label] of Object.entries(required))
    if (!data[f]) add('error', 'REQUIRED', f, `Cần kiểm tra và bổ sung ${label.toLowerCase()}.`);
  for (const f of ['sellerTaxCode', 'buyerTaxCode'])
    if (data[f] && !/^\d{10}(?:-?\d{3})?$/.test(data[f]))
      add('error', 'TAX_CODE_FORMAT', f, 'MST cần 10 chữ số hoặc MST chi nhánh 13 chữ số.');
  if (data.symbol && !/^1?[CK][A-Z0-9]{5}$/.test(data.symbol))
    add('error', 'SYMBOL_FORMAT', 'symbol', 'Ký hiệu GTGT cần dạng C26THH hoặc 1C26THH.');
  if (data.number && !/^\d{1,8}$/.test(data.number))
    add('error', 'NUMBER_FORMAT', 'number', 'Số hóa đơn cần từ 1 đến 8 chữ số.');
  else if (data.number && new Decimal(data.number).isZero())
    add('error', 'NUMBER_ZERO', 'number', 'Số hóa đơn phải lớn hơn 0.');
  if (data.currency !== 'VND')
    add('error', 'CURRENCY_UNSUPPORTED', 'currency', 'Phiên bản hiện tại chỉ xử lý tiền VND.');
  if (data.date && data.date > new Date().toISOString().slice(0, 10))
    add('warning', 'FUTURE_DATE', 'date', 'Ngày hóa đơn ở tương lai. Cần đối chiếu lại tài liệu.');
  const tolerance = new Decimal(2);
  if (
    data.subtotal &&
    data.taxAmount &&
    data.total &&
    new Decimal(data.subtotal).plus(data.taxAmount).minus(data.total).abs().gt(tolerance)
  )
    add(
      'error',
      'TOTAL_MISMATCH',
      'total',
      'Tổng thanh toán không bằng cộng tiền hàng và tiền thuế (sai lệch vượt 2 VND).',
    );
  if (!data.items.length)
    add(
      'warning',
      'NO_ITEMS',
      'items',
      'Chưa nhận diện được dòng hàng. Cần đọc tài liệu gốc và bổ sung.',
    );
  for (const [i, it] of data.items.entries()) {
    if (!it.description)
      add(
        'error',
        'ITEM_DESCRIPTION',
        `items.${i}.description`,
        'Dòng hàng cần tên hàng hóa hoặc dịch vụ.',
      );
    if (!it.amount) add('error', 'ITEM_AMOUNT', `items.${i}.amount`, 'Dòng hàng cần thành tiền.');
    if (
      it.quantity &&
      it.unitPrice &&
      it.amount &&
      new Decimal(it.quantity).times(it.unitPrice).minus(it.amount).abs().gt(tolerance)
    )
      add(
        'warning',
        'ITEM_ARITHMETIC',
        `items.${i}.amount`,
        `Dòng ${i + 1}: số lượng × đơn giá khác thành tiền; có thể do làm tròn hoặc chiết khấu, cần kiểm tra.`,
      );
  }
  if (data.items.length && data.items.every((i) => i.amount) && data.subtotal) {
    const sum = data.items.reduce((s, i) => s.plus(i.amount), new Decimal(0));
    if (sum.minus(data.subtotal).abs().gt(tolerance))
      add(
        'warning',
        'SUBTOTAL_MISMATCH',
        'subtotal',
        'Tổng thành tiền các dòng khác cộng tiền hàng. Kiểm tra chiết khấu hoặc phí chưa được mô hình hóa.',
      );
  }
  if (
    data.taxRate &&
    /^\d+(?:\.\d+)?$/.test(data.taxRate) &&
    data.subtotal &&
    data.taxAmount &&
    new Decimal(data.subtotal)
      .times(data.taxRate)
      .div(100)
      .minus(data.taxAmount)
      .abs()
      .gt(tolerance)
  )
    add(
      'warning',
      'TAX_ARITHMETIC',
      'taxAmount',
      'Tiền thuế khác số tính từ thuế suất chung. Kiểm tra mức thuế theo dòng và cách làm tròn.',
    );
  if (
    ['KKKNT', 'KCT', 'KHONG_CHIU_THUE'].includes(data.taxRate) &&
    data.taxAmount &&
    new Decimal(data.taxAmount).gt(0)
  )
    add(
      'warning',
      'NON_TAX_AMOUNT',
      'taxAmount',
      'Mức thuế không tính thuế nhưng tiền thuế khác 0. Cần xem lại tài liệu.',
    );
  if (duplicate)
    add(
      'error',
      'DUPLICATE_INVOICE',
      'number',
      'Đã có hồ sơ cùng MST người bán, ký hiệu và số hóa đơn. Kiểm tra bản trùng trước khi hoàn tất.',
    );
  return {
    findings,
    state: findings.some((x) => x.severity === 'error')
      ? 'errors'
      : findings.length
        ? 'warnings'
        : 'passed',
  };
}
export const querySnapshot = (d) => ({
  taxCode: d.sellerTaxCode,
  symbol: d.symbol.replace(/^1(?=[CK])/, '').toUpperCase(),
  number: d.number.replace(/^0+(?=\d)/, ''),
  total: d.total,
});
export function reviewPolicy(invoice, findings, checks, action, reason, xmlReconciliation = null) {
  if (!['submit', 'accept', 'reject', 'reopen'].includes(action))
    fail('Thao tác xét duyệt không hợp lệ.');
  if (invoice.processing_state !== 'ready') fail('Tài liệu chưa xử lý xong.', 'NOT_READY', 409);
  if (action === 'reopen') {
    if (invoice.review_state === 'draft') fail('Hồ sơ đang ở bản nháp.');
    return 'draft';
  }
  if (action === 'submit' && invoice.review_state !== 'draft')
    fail('Chỉ gửi xét duyệt từ bản nháp.', 'REVIEW_STATE', 409);
  if (['accept', 'reject'].includes(action) && invoice.review_state !== 'pending')
    fail('Hồ sơ phải ở trạng thái chờ xét duyệt.', 'REVIEW_STATE', 409);
  if (['submit', 'accept'].includes(action) && findings.some((f) => f.severity === 'error'))
    fail(
      'Cần sửa hết lỗi dữ liệu bắt buộc trước khi gửi hoặc chấp nhận.',
      'VALIDATION_BLOCKED',
      409,
    );
  if (['submit', 'accept'].includes(action) && xmlReconciliation?.status === 'MISMATCHED')
    fail(
      'Kết quả đối chiếu PDF và XML đang có sai lệch. Cần kiểm tra hoặc cập nhật trước khi gửi hoặc chấp nhận.',
      'XML_RECONCILIATION_MISMATCH',
      409,
    );
  const current = [
    ...new Map(
      checks
        .filter((x) => x.invoice_version === invoice.data_version)
        .toReversed()
        .map((x) => [x.kind, x]),
    ).values(),
  ];
  const incomplete = !['company', 'invoice'].every((kind) =>
    current.some(
      (x) =>
        x.kind === kind &&
        x.method !== 'extension_dom' &&
        ['FOUND', 'MATCH'].includes(x.outcome),
    ),
  );
  const mismatch = current.some((x) => x.outcome === 'MISMATCH');
  if (action === 'accept' && mismatch)
    fail(
      'Kết quả nguồn đang không khớp. Cần xử lý hoặc đối chiếu lại trước khi chấp nhận.',
      'SOURCE_MISMATCH',
      409,
    );
  const xmlInsufficient = xmlReconciliation?.status === 'INSUFFICIENT_DATA';
  if (
    (action === 'reject' ||
      (action === 'accept' &&
        (incomplete || xmlInsufficient || findings.some((f) => f.severity === 'warning')))) &&
    reason.trim().length < 10
  )
    fail(
      'Cần ghi lý do ít nhất 10 ký tự khi từ chối hoặc chấp nhận còn cảnh báo/chưa đối chiếu.',
      'REASON_REQUIRED',
    );
  return { submit: 'pending', accept: 'accepted', reject: 'rejected' }[action];
}
