import Decimal from 'decimal.js';
import { fail } from '../lib/errors.js';
export const fields = [
  'invoiceType',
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
  'discountAmount',
  'taxRate',
  'taxAmount',
  'total',
];
const decimalFields = new Set(['subtotal', 'discountAmount', 'taxAmount', 'total']);
const VALID_INVOICE_TYPES = new Set(['', 'vat', 'sales', 'pos_vat', 'pos_sales']);
const TAX_CODE_RE = /^(?:\d{10}(?:-?\d{3})?|\d{12})$/;
const SYMBOL_RE = /^[1-6]?[CK][A-Z0-9]{5}$/;

const foldText = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

export const INVOICE_TYPE_LABELS = {
  vat: 'Hóa đơn GTGT',
  sales: 'Hóa đơn bán hàng',
  pos_vat: 'Hóa đơn GTGT (MTT)',
  pos_sales: 'Hóa đơn bán hàng (MTT)',
};

/**
 * Detect Vietnamese invoice category (VAT vs Sales, standard vs POS cash register).
 */
export function detectInvoiceType(data = {}, rawText = '') {
  const explicit = String(data?.invoiceType || '').trim();
  const symbol = String(data?.symbol || '')
    .trim()
    .toUpperCase();
  const plain = foldText(`${rawText}\n${data?.invoiceTitle || ''}`);

  const formMatch = symbol.match(/^([1-6])(?=[CK])/);
  const formNumber = formMatch ? formMatch[1] : '';
  const hasPosSymbol = /^[1-6]?[CK]\d{2}M/.test(symbol);
  const hasPosCue =
    hasPosSymbol ||
    /may tinh tien|khoi tao tu may tinh tien|\bm[1-6]-\d{2}-/.test(plain);
  const hasSalesCue = /hoa don ban hang|sales invoice/.test(plain);
  const hasVatCue = /hoa don gia tri gia tang|vat invoice/.test(plain);

  let type = explicit;
  if (!type || !VALID_INVOICE_TYPES.has(type)) {
    const isSales =
      hasSalesCue ||
      (!hasVatCue && formNumber === '2') ||
      (!hasVatCue &&
        !String(data?.subtotal || '').trim() &&
        !String(data?.taxRate || '').trim() &&
        !String(data?.taxAmount || '').trim() &&
        Boolean(String(data?.total || '').trim()) &&
        hasPosSymbol);
    const isPos = hasPosCue;
    type = isSales ? (isPos ? 'pos_sales' : 'sales') : isPos ? 'pos_vat' : 'vat';
  }

  return {
    type,
    isSales: type === 'sales' || type === 'pos_sales',
    isPos: type === 'pos_vat' || type === 'pos_sales',
    formNumber: formNumber || (type === 'sales' || type === 'pos_sales' ? '2' : '1'),
    label: INVOICE_TYPE_LABELS[type] || INVOICE_TYPE_LABELS.vat,
  };
}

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
  if (value === '' || value == null) return '';
  let s = String(value)
    .trim()
    .replace(/\u00a0/g, '')
    .replace(/(?:vnđ|vnd|đ)/gi, '');
  if (/^\d+(?:\s+\d{3})+(?:[.,]\d+)?$/.test(s)) s = s.replace(/\s+/g, '');
  s = s.replace(/[^\d.,-]/g, '');
  if (!s || s === '-') return '';
  if (s.includes(',') && s.includes('.'))
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.')
        ? s.replace(/\./g, '').replace(',', '.')
        : s.replace(/,/g, '');
  else if (s.includes(',')) {
    if (/^-?\d{1,3}(?:,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  } else if (s.includes('.') && /^-?\d{1,3}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  try {
    return new Decimal(s).toFixed();
  } catch {
    return '';
  }
}
export function sanitizeInvoice(body, { preserveMissingCurrency = false } = {}) {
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
  out.currency = out.currency || (preserveMissingCurrency ? '' : 'VND');
  if (!VALID_INVOICE_TYPES.has(out.invoiceType)) fail('Loại hóa đơn không hợp lệ.');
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
  const typeInfo = detectInvoiceType(data);
  const isSales = typeInfo.isSales;
  const required = {
    sellerTaxCode: 'MST / CCCD người bán',
    sellerName: 'Tên người bán',
    symbol: 'Ký hiệu hóa đơn',
    number: 'Số hóa đơn',
    date: 'Ngày hóa đơn',
    ...(isSales ? {} : { subtotal: 'Cộng tiền hàng', taxAmount: 'Tiền thuế' }),
    total: 'Tổng thanh toán',
  };
  for (const [f, label] of Object.entries(required))
    if (!data[f]) add('error', 'REQUIRED', f, `Cần kiểm tra và bổ sung ${label.toLowerCase()}.`);
  for (const f of ['sellerTaxCode', 'buyerTaxCode'])
    if (data[f] && !TAX_CODE_RE.test(data[f]))
      add('error', 'TAX_CODE_FORMAT', f, 'MST/CCCD cần 10, 12 chữ số hoặc MST chi nhánh 13 chữ số.');
  if (data.symbol && !SYMBOL_RE.test(data.symbol))
    add(
      'error',
      'SYMBOL_FORMAT',
      'symbol',
      'Ký hiệu hóa đơn cần dạng 1C26THH, 2C26MYY hoặc C26THH.',
    );
  if (data.number && !/^\d{1,8}$/.test(data.number))
    add('error', 'NUMBER_FORMAT', 'number', 'Số hóa đơn cần từ 1 đến 8 chữ số.');
  else if (data.number && new Decimal(data.number).isZero())
    add('error', 'NUMBER_ZERO', 'number', 'Số hóa đơn phải lớn hơn 0.');
  if (data.currency !== 'VND')
    add('error', 'CURRENCY_UNSUPPORTED', 'currency', 'Phiên bản hiện tại chỉ xử lý tiền VND.');
  if (data.date && data.date > new Date().toISOString().slice(0, 10))
    add('warning', 'FUTURE_DATE', 'date', 'Ngày hóa đơn ở tương lai. Cần đối chiếu lại tài liệu.');
  const tolerance = new Decimal(2);
  const discount = data.discountAmount ? new Decimal(data.discountAmount) : new Decimal(0);
  if (isSales) {
    if (data.taxAmount && new Decimal(data.taxAmount).gt(0))
      add(
        'warning',
        'SALES_INVOICE_HAS_TAX',
        'taxAmount',
        'Hóa đơn bán hàng thông thường không tách tiền thuế GTGT. Kiểm tra lại loại hóa đơn.',
      );
    if (data.subtotal && data.total) {
      const sub = new Decimal(data.subtotal);
      const tot = new Decimal(data.total);
      const directOk = sub.minus(tot).abs().lte(tolerance);
      const discountedOk = discount.gt(0) && sub.minus(discount).minus(tot).abs().lte(tolerance);
      if (!directOk && !discountedOk)
        add(
          'error',
          'TOTAL_MISMATCH',
          'total',
          'Tổng thanh toán không khớp với cộng tiền bán hàng (sai lệch vượt 2 VND).',
        );
    }
  } else if (data.subtotal && data.taxAmount && data.total) {
    const sub = new Decimal(data.subtotal);
    const tax = new Decimal(data.taxAmount);
    const tot = new Decimal(data.total);
    const directOk = sub.plus(tax).minus(tot).abs().lte(tolerance);
    const discountedOk =
      discount.gt(0) && sub.minus(discount).plus(tax).minus(tot).abs().lte(tolerance);
    if (!directOk && !discountedOk)
      add(
        'error',
        'TOTAL_MISMATCH',
        'total',
        'Tổng thanh toán không bằng cộng tiền hàng và tiền thuế (sai lệch vượt 2 VND).',
      );
  }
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
  const itemsComparisonTarget = data.subtotal || (isSales ? data.total : '');
  const itemsComparisonField = data.subtotal ? 'subtotal' : 'total';
  if (data.items.length && data.items.every((i) => i.amount) && itemsComparisonTarget) {
    const sum = data.items.reduce((s, i) => s.plus(i.amount), new Decimal(0));
    const target = new Decimal(itemsComparisonTarget);
    const directOk = sum.minus(target).abs().lte(tolerance);
    const discountedOk = discount.gt(0) && sum.minus(discount).minus(target).abs().lte(tolerance);
    if (!directOk && !discountedOk)
      add(
        'warning',
        'SUBTOTAL_MISMATCH',
        itemsComparisonField,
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
  symbol: d.symbol.replace(/^[1-6](?=[CK])/, '').toUpperCase(),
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
