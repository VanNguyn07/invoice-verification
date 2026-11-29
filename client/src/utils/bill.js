const EXCEL_ERROR_RE = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA)$/i;

export function emptyBillItem() {
  return {
    description: '',
    quantity: '',
    unitPrice: '',
    lineTotal: '',
    excelAmount: '',
  };
}

export function emptyBill() {
  return {
    sellerName: '',
    sellerTaxCode: '',
    source: 'manual',
    sourceFileName: null,
    items: [emptyBillItem()],
  };
}

export function isBillEmpty(bill) {
  if (!bill) return true;
  if ((bill.sellerName || '').trim() || (bill.sellerTaxCode || '').trim()) return false;
  return !(bill.items || []).some(
    (it) =>
      String(it.description || '').trim() ||
      String(it.quantity ?? '').trim() ||
      String(it.unitPrice ?? '').trim() ||
      String(it.excelAmount ?? '').trim(),
  );
}

export function parseClientDecimal(raw) {
  if (raw === '' || raw == null) return { value: '', valid: true, empty: true };
  let s = String(raw)
    .trim()
    .replace(/\u00a0/g, '')
    .replace(/(?:vnđ|vnd|đ)/gi, '')
    .replace(/\s+/g, '');

  if (!s) return { value: '', valid: true, empty: true };
  if (EXCEL_ERROR_RE.test(s) || s.startsWith('-')) return { value: '', valid: false, empty: false };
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
  return { value: canonicalizeDecimalString(s), valid: true, empty: false };
}

function splitDecimal(str) {
  const [intPart, fracPart = ''] = String(str).split('.');
  return {
    digits: BigInt((intPart || '0') + fracPart),
    scale: fracPart.length,
  };
}

function formatScaled2(scaled) {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const intPart = abs / 100n;
  const fracPart = abs % 100n;
  let out = intPart.toString();
  if (fracPart !== 0n) {
    const fracStr = fracPart.toString().padStart(2, '0').replace(/0+$/, '');
    out += '.' + fracStr;
  }
  return neg ? '-' + out : out;
}

function canonicalizeDecimalString(str) {
  const [rawInt, rawFrac = ''] = String(str).split('.');
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0';
  const fracPart = rawFrac.replace(/0+$/, '');
  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

function toScaled2(str) {
  const { digits, scale } = splitDecimal(str);
  if (scale === 2) return digits;
  if (scale < 2) return digits * 10n ** BigInt(2 - scale);
  const factor = 10n ** BigInt(scale - 2);
  const q = digits / factor;
  const rem = digits % factor;
  return rem * 2n >= factor ? q + 1n : q;
}

export function calculateLineTotal(quantityRaw, unitPriceRaw) {
  const q = parseClientDecimal(quantityRaw);
  const p = parseClientDecimal(unitPriceRaw);
  if (q.empty || p.empty || !q.valid || !p.valid) return '';
  if (splitDecimal(q.value).digits <= 0n) return '';

  const a = splitDecimal(q.value);
  const b = splitDecimal(p.value);
  const prod = a.digits * b.digits;
  const totalScale = a.scale + b.scale;

  let scaled2;
  if (totalScale === 2) {
    scaled2 = prod;
  } else if (totalScale < 2) {
    scaled2 = prod * 10n ** BigInt(2 - totalScale);
  } else {
    const factor = 10n ** BigInt(totalScale - 2);
    const quo = prod / factor;
    const rem = prod % factor;
    scaled2 = rem * 2n >= factor ? quo + 1n : quo;
  }
  return formatScaled2(scaled2);
}

export function calculateBillTotal(items = []) {
  let sum = 0n;
  for (const it of items) {
    const line = calculateLineTotal(it.quantity, it.unitPrice);
    if (line) sum += toScaled2(line);
  }
  return formatScaled2(sum);
}

export function lineExcelMismatch(item) {
  if (!item?.excelAmount) return null;
  const calc = calculateLineTotal(item.quantity, item.unitPrice);
  const parsedExcel = parseClientDecimal(item.excelAmount);
  if (!calc || !parsedExcel.valid || parsedExcel.empty) return null;
  const excelScaled = toScaled2(parsedExcel.value);
  const calcScaled = toScaled2(calc);
  if (excelScaled === calcScaled) return null;
  return {
    excelAmount: formatScaled2(excelScaled),
    calculatedAmount: calc,
  };
}

export function validateBillForm(bill) {
  const fieldErrors = {};
  const sellerName = String(bill?.sellerName || '').trim();
  const sellerTaxCode = String(bill?.sellerTaxCode || '')
    .trim()
    .replace(/\s+/g, '');

  if (!sellerName && !sellerTaxCode) {
    const msg = 'Bắt buộc nhập tên bên bán hoặc MST bên bán.';
    fieldErrors.seller = msg;
    fieldErrors.sellerName = msg;
    fieldErrors.sellerTaxCode = msg;
  }

  if (sellerTaxCode && !/^\d{10}(?:-?\d{3})?$/.test(sellerTaxCode)) {
    fieldErrors.sellerTaxCode = 'MST bên bán cần 10 chữ số hoặc MST chi nhánh 13 chữ số.';
  }

  const rawItems = Array.isArray(bill?.items) ? bill.items : [];
  if (!rawItems.length) {
    fieldErrors.items = 'Bill mua hàng cần ít nhất một dòng hàng.';
  } else if (rawItems.length > 300) {
    fieldErrors.items = 'Bill mua hàng tối đa 300 dòng hàng.';
  }

  let totalScaled = 0n;
  let allItemsValid = rawItems.length > 0 && rawItems.length <= 300;
  const normalizedItems = [];

  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i] || {};
    const description = String(it.description || '').trim();
    if (!description) {
      allItemsValid = false;
      fieldErrors[`items.${i}.description`] = 'Nhập tên hàng hóa.';
    }

    const qty = parseClientDecimal(it.quantity);
    let validQty = false;
    if (qty.empty) {
      fieldErrors[`items.${i}.quantity`] = 'Nhập số lượng.';
    } else if (!qty.valid || splitDecimal(qty.value).digits <= 0n) {
      fieldErrors[`items.${i}.quantity`] = 'Số lượng phải là số dương hợp lệ.';
    } else {
      validQty = true;
    }
    if (!validQty) allItemsValid = false;

    const price = parseClientDecimal(it.unitPrice);
    let validPrice = false;
    if (price.empty) {
      fieldErrors[`items.${i}.unitPrice`] = 'Nhập đơn giá đã gồm thuế.';
    } else if (!price.valid) {
      fieldErrors[`items.${i}.unitPrice`] = 'Đơn giá phải là số không âm hợp lệ.';
    } else {
      validPrice = true;
    }
    if (!validPrice) allItemsValid = false;

    const lineTotal = validQty && validPrice ? calculateLineTotal(qty.value, price.value) : '';
    if (lineTotal) totalScaled += toScaled2(lineTotal);

    const parsedExcel = parseClientDecimal(it.excelAmount);
    const excelAmount =
      !parsedExcel.empty && parsedExcel.valid ? formatScaled2(toScaled2(parsedExcel.value)) : '';

    normalizedItems.push({
      description,
      quantity: validQty ? qty.value : String(it.quantity ?? '').trim(),
      unitPrice: validPrice ? price.value : String(it.unitPrice ?? '').trim(),
      lineTotal,
      excelAmount,
    });
  }

  const totalAmount = formatScaled2(totalScaled);
  if (allItemsValid && totalScaled <= 0n) {
    fieldErrors.totalAmount = 'Tổng thanh toán của bill phải lớn hơn 0.';
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    totalAmount,
    normalizedBill: {
      sellerName,
      sellerTaxCode,
      source: bill?.source === 'excel' ? 'excel' : 'manual',
      sourceFileName: bill?.sourceFileName || null,
      items: normalizedItems,
    },
  };
}

export const reconciliationMeta = {
  MATCHED: {
    label: 'Khớp số tiền',
    tone: 'emerald',
    description: 'Đã xác định đúng bên bán và tổng thanh toán giữa bill và hóa đơn khớp nhau.',
  },
  AMOUNT_MISMATCH: {
    label: 'Chênh lệch số tiền',
    tone: 'red',
    description: 'Bên bán khớp nhưng tổng thanh toán giữa bill mua hàng và hóa đơn có chênh lệch.',
  },
  SELLER_TAX_CODE_MISMATCH: {
    label: 'MST bên bán không khớp',
    tone: 'red',
    description: 'Mã số thuế bên bán trên bill và hóa đơn khác nhau; không đối chiếu tổng tiền.',
  },
  SELLER_UNIDENTIFIED: {
    label: 'Chưa xác định được bên bán',
    tone: 'amber',
    description: 'Không đủ MST để so sánh và tên bên bán chưa đủ căn cứ để khẳng định khớp.',
  },
  INSUFFICIENT_PDF_DATA: {
    label: 'Chưa đủ dữ liệu từ PDF',
    tone: 'slate',
    description: 'PDF chưa trích xuất đủ dữ liệu hoặc thuộc PDF scan ngoài phạm vi đối chiếu tự động.',
  },
  NEEDS_RECONCILIATION: {
    label: 'Cần đối chiếu lại',
    tone: 'amber',
    description: 'Dữ liệu tham chiếu của bill hoặc hóa đơn đã thay đổi sau lần đối chiếu gần nhất.',
  },
  PENDING: {
    label: 'Đang trích xuất để đối chiếu',
    tone: 'slate',
    description: 'Hệ thống đang trích xuất PDF hóa đơn và sẽ tự động đối chiếu ngay sau khi hoàn tất.',
  },
};

export const xmlReconciliationMeta = {
  MATCHED: {
    label: 'Khớp PDF · XML',
    tone: 'matched',
    description: 'Dữ liệu trích xuất từ PDF khớp với tệp XML tham chiếu.',
  },
  MISMATCHED: {
    label: 'Lệch PDF · XML',
    tone: 'mismatched',
    description: 'Phát hiện sai lệch giữa dữ liệu PDF và tệp XML tham chiếu. Cần kiểm tra hoặc cập nhật trước khi xét duyệt.',
  },
  INSUFFICIENT_DATA: {
    label: 'Thiếu dữ liệu PDF/XML',
    tone: 'insufficient',
    description: 'Một số trường cốt lõi giữa PDF và XML còn thiếu hoặc chưa đọc được.',
  },
  PENDING: {
    label: 'Chờ đối chiếu XML',
    tone: 'pending',
    description: 'Hệ thống đang trích xuất PDF để tự động đối chiếu với XML.',
  },
};

export const xmlFieldStatusMeta = {
  matched: { label: 'Khớp' },
  mismatched: { label: 'Sai lệch' },
  missing: { label: 'Thiếu dữ liệu' },
  unreadable: { label: 'Không đọc được' },
  not_applicable: { label: 'Không áp dụng' },
};
