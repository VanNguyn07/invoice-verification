import Decimal from 'decimal.js';
import { AppError } from '../lib/errors.js';

const foldVietnamese = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');

const EXCEL_ERROR_RE = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA)$/i;

/**
 * Parse a numeric input from manual form or Excel into a canonical non-negative decimal string.
 */
export function parseBillNumber(raw) {
  if (raw === '' || raw == null) return { value: '', valid: true, empty: true };

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return { value: '', valid: false, empty: false };
    try {
      const cleaned = Number.isInteger(raw)
        ? new Decimal(raw).toFixed()
        : new Decimal(Number(raw).toPrecision(15)).toFixed();
      if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(cleaned)) {
        const rounded = new Decimal(cleaned).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed();
        if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(rounded)) {
          return { value: '', valid: false, empty: false };
        }
        return { value: rounded, valid: true, empty: false };
      }
      return { value: cleaned, valid: true, empty: false };
    } catch {
      return { value: '', valid: false, empty: false };
    }
  }

  if (typeof raw !== 'string') return { value: '', valid: false, empty: false };

  let s = raw
    .trim()
    .replace(/\u00a0/g, '')
    .replace(/(?:vnđ|vnd|đ)/gi, '')
    .replace(/\s+/g, '');

  if (!s) return { value: '', valid: true, empty: true };
  if (EXCEL_ERROR_RE.test(s) || s.startsWith('-')) return { value: '', valid: false, empty: false };

  // Handle scientific notation strings from XML/Excel (e.g. "1.5e6", "1E+7")
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(s)) {
    try {
      const dec = new Decimal(s).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed();
      if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(dec)) return { value: '', valid: false, empty: false };
      return { value: dec, valid: true, empty: false };
    } catch {
      return { value: '', valid: false, empty: false };
    }
  }

  if (!/^[\d.,]+$/.test(s)) return { value: '', valid: false, empty: false };

  if (s.includes(',') && s.includes('.')) {
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.')
        ? s.replace(/\./g, '').replace(',', '.')
        : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    if (/^\d{1,3}(?:,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  } else if (s.includes('.')) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  }

  if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(s)) return { value: '', valid: false, empty: false };

  try {
    const normalized = new Decimal(s).toFixed();
    if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(normalized)) {
      return { value: '', valid: false, empty: false };
    }
    return { value: normalized, valid: true, empty: false };
  } catch {
    return { value: '', valid: false, empty: false };
  }
}

/**
 * Validate and normalize a purchase bill payload. Throws AppError when strict=true and invalid.
 */
export function validateAndNormalizeBill(input, { strict = true } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const err = new AppError('Dữ liệu bill mua hàng không hợp lệ.', 'INVALID_BILL', 400);
    err.diagnostics = { fieldErrors: { bill: 'Dữ liệu bill mua hàng không hợp lệ.' } };
    throw err;
  }

  const fieldErrors = {};
  const warnings = [];

  const sellerName =
    typeof input.sellerName === 'string'
      ? input.sellerName.trim().normalize('NFC').slice(0, 1000)
      : '';
  const sellerTaxCode =
    typeof input.sellerTaxCode === 'string' || typeof input.sellerTaxCode === 'number'
      ? String(input.sellerTaxCode).trim().replace(/\s+/g, '').slice(0, 32)
      : '';
  const source = input.source === 'excel' ? 'excel' : 'manual';
  const sourceFileName =
    typeof input.sourceFileName === 'string' && input.sourceFileName.trim()
      ? input.sourceFileName.trim().slice(0, 200)
      : null;

  if (!sellerName && !sellerTaxCode) {
    const msg = 'Bắt buộc nhập tên bên bán hoặc MST bên bán.';
    fieldErrors.seller = msg;
    fieldErrors.sellerName = msg;
    fieldErrors.sellerTaxCode = msg;
  }

  if (sellerTaxCode && !/^(?:\d{10}(?:-?\d{3})?|\d{12})$/.test(sellerTaxCode)) {
    fieldErrors.sellerTaxCode = 'MST/CCCD bên bán cần 10, 12 chữ số hoặc MST chi nhánh 13 chữ số.';
  }

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (!rawItems.length) {
    fieldErrors.items = 'Bill mua hàng cần ít nhất một dòng hàng.';
  } else if (rawItems.length > 300) {
    fieldErrors.items = 'Bill mua hàng tối đa 300 dòng hàng.';
  }

  let runningTotal = new Decimal(0);
  let allItemsValid = rawItems.length > 0 && rawItems.length <= 300;
  const items = [];

  for (let i = 0; i < Math.min(rawItems.length, 300); i++) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== 'object') {
      allItemsValid = false;
      fieldErrors[`items.${i}.description`] = 'Dòng hàng không hợp lệ.';
      items.push({
        position: i + 1,
        description: '',
        quantity: '',
        unitPrice: '',
        lineTotal: '',
        excelAmount: '',
      });
      continue;
    }

    const description =
      typeof raw.description === 'string'
        ? raw.description.trim().normalize('NFC').slice(0, 1000)
        : '';
    if (!description) {
      allItemsValid = false;
      fieldErrors[`items.${i}.description`] = 'Nhập tên hàng hóa.';
    }

    const qty = parseBillNumber(raw.quantity);
    let validQty = false;
    if (qty.empty) {
      fieldErrors[`items.${i}.quantity`] = 'Nhập số lượng.';
    } else if (!qty.valid || new Decimal(qty.value).lte(0)) {
      fieldErrors[`items.${i}.quantity`] = 'Số lượng phải là số dương hợp lệ.';
    } else {
      validQty = true;
    }
    if (!validQty) allItemsValid = false;

    const price = parseBillNumber(raw.unitPrice);
    let validPrice = false;
    if (price.empty) {
      fieldErrors[`items.${i}.unitPrice`] = 'Nhập đơn giá đã gồm thuế.';
    } else if (!price.valid || new Decimal(price.value).lt(0)) {
      fieldErrors[`items.${i}.unitPrice`] = 'Đơn giá phải là số không âm hợp lệ.';
    } else {
      validPrice = true;
    }
    if (!validPrice) allItemsValid = false;

    let lineTotal = '';
    if (validQty && validPrice) {
      const calc = new Decimal(qty.value)
        .times(price.value)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      lineTotal = calc.toFixed();
      runningTotal = runningTotal.plus(calc);
    }

    let excelAmount = '';
    if (raw.excelAmount !== '' && raw.excelAmount != null) {
      const parsedExcelAmount = parseBillNumber(raw.excelAmount);
      if (parsedExcelAmount.valid && !parsedExcelAmount.empty) {
        excelAmount = new Decimal(parsedExcelAmount.value)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toFixed();
        if (lineTotal && !new Decimal(excelAmount).eq(lineTotal)) {
          warnings.push({
            rowIndex: i,
            code: 'EXCEL_LINE_AMOUNT_MISMATCH',
            field: `items.${i}.lineTotal`,
            excelAmount,
            calculatedAmount: lineTotal,
            message: `Dòng ${i + 1}: Thành tiền trong Excel (${excelAmount}) khác kết quả tính toán (${lineTotal}). Hệ thống dùng giá trị tính toán.`,
          });
        }
      }
    }

    items.push({
      position: i + 1,
      description,
      quantity: validQty ? qty.value : typeof raw.quantity === 'string' ? raw.quantity.trim() : String(raw.quantity ?? ''),
      unitPrice: validPrice ? price.value : typeof raw.unitPrice === 'string' ? raw.unitPrice.trim() : String(raw.unitPrice ?? ''),
      lineTotal,
      excelAmount,
    });
  }

  const totalAmount = runningTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed();
  if (allItemsValid && runningTotal.lte(0)) {
    fieldErrors.totalAmount = 'Tổng thanh toán của bill phải lớn hơn 0.';
  }

  const bill = {
    sellerName,
    sellerTaxCode,
    currency: 'VND',
    items,
    totalAmount,
    source,
    sourceFileName,
  };

  const valid = Object.keys(fieldErrors).length === 0;
  if (strict && !valid) {
    const err = new AppError(
      'Bill mua hàng chưa hợp lệ. Kiểm tra các trường được đánh dấu.',
      'INVALID_BILL',
      400,
    );
    err.diagnostics = { fieldErrors };
    throw err;
  }

  return { bill, fieldErrors, warnings, valid };
}

export const normalizeTaxCode = (v) => String(v || '').replace(/[\s-]+/g, '').trim();

const LEGAL_FORM_TOKENS = new Set(['tnhh', 'cp', 'dntn', 'hkd']);
const GENERIC_COMPANY_WORDS = new Set([
  'cong',
  'ty',
  'tnhh',
  'mtv',
  'cp',
  'dntn',
  'hkd',
  'doanh',
  'nghiep',
  'don',
  'vi',
  'co',
  'ltd',
  'jsc',
  'company',
  'limited',
  'inc',
  'corp',
]);

/**
 * Normalize Vietnamese seller name and extract legal form and core identifying tokens.
 */
export function normalizeSellerName(name) {
  let plain = foldVietnamese(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!plain) {
    return { full: '', core: '', coreTokens: [], legalForms: [] };
  }

  const phraseRules = [
    [/\btrach nhiem huu han\b/g, 'tnhh'],
    [/\bmot thanh vien\b/g, 'mtv'],
    [/\bco phan\b/g, 'cp'],
    [/\bthuong mai\b/g, 'tm'],
    [/\bdich vu\b/g, 'dv'],
    [/\bsan xuat\b/g, 'sx'],
    [/\bxuat nhap khau\b/g, 'xnk'],
    [/\bxay dung\b/g, 'xd'],
    [/\bdoanh nghiep tu nhan\b/g, 'dntn'],
    [/\bho kinh doanh\b/g, 'hkd'],
    [/\bchi nhanh\b/g, 'cn'],
    [/\bcty\b/g, 'cong ty'],
  ];

  for (const [re, replacement] of phraseRules) {
    plain = plain.replace(re, replacement);
  }

  const tokens = plain
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((t) => {
      if (t === 'tmdv') return ['tm', 'dv'];
      if (t === 'sxkd') return ['sx', 'kd'];
      if (t === 'sxtm') return ['sx', 'tm'];
      return [t];
    });

  const full = tokens.join(' ');
  const legalForms = [...new Set(tokens.filter((t) => LEGAL_FORM_TOKENS.has(t)))];
  const coreTokens = tokens.filter((t) => !GENERIC_COMPANY_WORDS.has(t));
  const core = coreTokens.join(' ');

  return { full, core, coreTokens, legalForms };
}

/**
 * Determine whether two seller names have sufficient basis to confirm the same seller.
 */
export function matchSellerName(billName, invoiceName) {
  const billNorm = normalizeSellerName(billName);
  const invNorm = normalizeSellerName(invoiceName);

  if (!billNorm.full || !invNorm.full) return false;
  if (billNorm.core.length < 3 || invNorm.core.length < 3) return false;

  if (
    billNorm.legalForms.length > 0 &&
    invNorm.legalForms.length > 0 &&
    !billNorm.legalForms.some((f) => invNorm.legalForms.includes(f))
  ) {
    return false;
  }

  if (billNorm.full === invNorm.full) return true;

  return (
    billNorm.core === invNorm.core &&
    (billNorm.core.length >= 4 || billNorm.coreTokens.length >= 2)
  );
}

/**
 * Reconcile a normalized purchase bill against extracted invoice data.
 */
export function reconcileBillWithInvoice({
  bill,
  invoiceData,
  extraction,
  mimeType,
  invoiceVersion,
  processingState,
}) {
  const billSnapshot = {
    sellerName: bill.sellerName || '',
    sellerTaxCode: bill.sellerTaxCode || '',
    totalAmount: bill.totalAmount || '',
  };
  const invoiceSnapshot = {
    sellerName: invoiceData?.sellerName || '',
    sellerTaxCode: invoiceData?.sellerTaxCode || '',
    total: invoiceData?.total || '',
    extractionMethod: extraction?.method || null,
    mimeType: mimeType || null,
  };

  const base = {
    billVersion: Number(bill.dataVersion || bill.data_version || 1),
    invoiceVersion: Number(invoiceVersion || 1),
    matchedBy: null,
    billTotal: billSnapshot.totalAmount || null,
    invoiceTotal: null,
    differenceAmount: null,
    differenceDirection: null,
    billSnapshot,
    invoiceSnapshot,
  };

  if (processingState === 'failed') {
    return {
      ...base,
      status: 'INSUFFICIENT_PDF_DATA',
      reasonCode: 'EXTRACTION_FAILED',
      summary: 'Không thể trích xuất dữ liệu từ PDF hóa đơn nên chưa đủ dữ liệu để đối chiếu.',
    };
  }

  if (
    mimeType === 'application/pdf' &&
    ['ocr', 'mixed'].includes(extraction?.method) &&
    Number(invoiceVersion || 1) === 1
  ) {
    return {
      ...base,
      status: 'INSUFFICIENT_PDF_DATA',
      reasonCode: 'SCANNED_PDF_UNSUPPORTED',
      summary:
        'PDF scan/OCR nằm ngoài phạm vi đối chiếu tự động; kiểm tra dữ liệu hóa đơn và đối chiếu lại nếu cần.',
    };
  }

  if (!invoiceSnapshot.sellerTaxCode && !invoiceSnapshot.sellerName) {
    return {
      ...base,
      status: 'INSUFFICIENT_PDF_DATA',
      reasonCode: 'MISSING_PDF_SELLER',
      summary: 'PDF hóa đơn chưa trích xuất được MST hoặc tên bên bán để đối chiếu.',
    };
  }

  let matchedBy = null;
  if (billSnapshot.sellerTaxCode && invoiceSnapshot.sellerTaxCode) {
    if (
      normalizeTaxCode(billSnapshot.sellerTaxCode) !==
      normalizeTaxCode(invoiceSnapshot.sellerTaxCode)
    ) {
      return {
        ...base,
        status: 'SELLER_TAX_CODE_MISMATCH',
        reasonCode: 'TAX_CODE_MISMATCH',
        summary: `MST bên bán không khớp: bill ghi ${billSnapshot.sellerTaxCode}, hóa đơn ghi ${invoiceSnapshot.sellerTaxCode}.`,
      };
    }
    matchedBy = 'tax_code';
  } else {
    if (!matchSellerName(billSnapshot.sellerName, invoiceSnapshot.sellerName)) {
      return {
        ...base,
        status: 'SELLER_UNIDENTIFIED',
        reasonCode: 'SELLER_NAME_NOT_CONFIRMED',
        summary:
          !billSnapshot.sellerName || !invoiceSnapshot.sellerName
            ? 'Không đủ MST và thiếu tên bên bán để đối chiếu, chưa xác định được bên bán.'
            : `Không đủ MST để so sánh và tên bên bán chưa đủ căn cứ khớp ("${billSnapshot.sellerName}" vs "${invoiceSnapshot.sellerName}").`,
      };
    }
    matchedBy = 'seller_name';
  }

  const parsedInvoiceTotal = parseBillNumber(invoiceSnapshot.total);
  if (parsedInvoiceTotal.empty || !parsedInvoiceTotal.valid) {
    return {
      ...base,
      matchedBy,
      status: 'INSUFFICIENT_PDF_DATA',
      reasonCode: 'MISSING_PDF_TOTAL',
      summary: 'Đã xác định được bên bán nhưng hóa đơn chưa có tổng thanh toán hợp lệ để đối chiếu.',
    };
  }

  const billTotalDec = new Decimal(billSnapshot.totalAmount).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP,
  );
  const invoiceTotalDec = new Decimal(parsedInvoiceTotal.value).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP,
  );
  const diff = invoiceTotalDec.minus(billTotalDec);

  if (diff.isZero()) {
    return {
      ...base,
      matchedBy,
      status: 'MATCHED',
      reasonCode: 'AMOUNT_MATCHED',
      billTotal: billTotalDec.toFixed(),
      invoiceTotal: invoiceTotalDec.toFixed(),
      differenceAmount: '0',
      differenceDirection: 'equal',
      summary: `Khớp số tiền thanh toán (${billTotalDec.toFixed()} VND) theo ${matchedBy === 'tax_code' ? 'MST bên bán' : 'tên bên bán'}.`,
    };
  }

  const direction = diff.gt(0) ? 'invoice_higher' : 'invoice_lower';
  const absDiff = diff.abs().toFixed();
  return {
    ...base,
    matchedBy,
    status: 'AMOUNT_MISMATCH',
    reasonCode: direction === 'invoice_higher' ? 'INVOICE_HIGHER' : 'INVOICE_LOWER',
    billTotal: billTotalDec.toFixed(),
    invoiceTotal: invoiceTotalDec.toFixed(),
    differenceAmount: absDiff,
    differenceDirection: direction,
    summary: `Chênh lệch tổng thanh toán: hóa đơn ${direction === 'invoice_higher' ? 'cao hơn' : 'thấp hơn'} bill ${absDiff} VND (Bill: ${billTotalDec.toFixed()} VND, Hóa đơn: ${invoiceTotalDec.toFixed()} VND).`,
  };
}

/**
 * Compute current reconciliation state including staleness (NEEDS_RECONCILIATION).
 */
export function computeReconciliationState({ invoice, bill, history = [] }) {
  if (!bill) return null;

  const currentBillVersion = Number(bill.data_version ?? bill.dataVersion ?? 1);
  const currentInvoiceVersion = Number(invoice.data_version ?? 1);
  const latest = history[0] || null;

  if (['queued', 'processing'].includes(invoice.processing_state)) {
    return {
      status: 'PENDING',
      stale: false,
      staleReasons: [],
      currentBillVersion,
      currentInvoiceVersion,
      summary: 'Đang trích xuất hóa đơn để tự động đối chiếu với bill mua hàng.',
      latest,
      history,
    };
  }

  if (!latest) {
    return {
      status: 'NEEDS_RECONCILIATION',
      stale: true,
      staleReasons: ['Chưa có lượt đối chiếu cho bill mua hàng hiện tại.'],
      currentBillVersion,
      currentInvoiceVersion,
      summary: 'Cần đối chiếu lại vì chưa có kết quả đối chiếu cho dữ liệu hiện tại.',
      latest: null,
      history,
    };
  }

  const staleReasons = [];
  if (currentBillVersion !== Number(latest.bill_version)) {
    staleReasons.push(`Bill mua hàng đã cập nhật lên phiên bản ${currentBillVersion}.`);
  }

  const invData = invoice.data || {};
  const snap = latest.invoice_snapshot || {};
  const refChanged =
    String(invData.sellerName || '').trim() !== String(snap.sellerName || '').trim() ||
    String(invData.sellerTaxCode || '').trim() !== String(snap.sellerTaxCode || '').trim() ||
    String(invData.total || '').trim() !== String(snap.total || '').trim() ||
    (latest.reason_code === 'EXTRACTION_FAILED' && invoice.processing_state === 'ready');

  if (refChanged) {
    staleReasons.push(
      `Dữ liệu tham chiếu của hóa đơn (tên bên bán, MST hoặc tổng tiền) đã thay đổi ở phiên bản ${currentInvoiceVersion}.`,
    );
  }

  if (staleReasons.length > 0) {
    return {
      ...latest,
      status: 'NEEDS_RECONCILIATION',
      stale: true,
      staleReasons,
      currentBillVersion,
      currentInvoiceVersion,
      summary: 'Cần đối chiếu lại: dữ liệu tham chiếu giữa bill và hóa đơn đã thay đổi.',
      latest,
      history,
    };
  }

  return {
    ...latest,
    stale: false,
    staleReasons: [],
    currentBillVersion,
    currentInvoiceVersion,
    latest,
    history,
  };
}
