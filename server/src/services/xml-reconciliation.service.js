import Decimal from 'decimal.js';
import { parseLocalNumber } from './invoice-data.service.js';

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');

const normText = (s) =>
  String(s || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[.,;]+$/g, '')
    .trim()
    .toLowerCase();

const normTaxCode = (s) =>
  String(s || '')
    .replace(/\s+/g, '')
    .toUpperCase();

const normSymbol = (s) =>
  String(s || '')
    .trim()
    .toUpperCase()
    .replace(/^[1-9](?=[CK])/, '');

const normNumber = (s) =>
  String(s || '')
    .trim()
    .replace(/^0+(?=\d)/, '');

const normTaxRate = (s) => {
  const v = String(s || '')
    .trim()
    .replace(/%/g, '')
    .toUpperCase();
  if (!v) return '';
  if (/^\d+(?:\.\d+)?$/.test(v)) return new Decimal(v).toFixed();
  return v;
};

function compareValues(type, pdfVal, xmlVal) {
  if (type === 'number' || type === 'total') {
    const a = String(pdfVal ?? '').trim();
    const b = String(xmlVal ?? '').trim();
    if (!a || !b) return false;
    try {
      return type === 'total' ? new Decimal(a).eq(b) : new Decimal(a).minus(b).abs().lte(2);
    } catch {
      return false;
    }
  }
  if (type === 'date')
    return (
      String(pdfVal || '')
        .trim()
        .slice(0, 10) ===
      String(xmlVal || '')
        .trim()
        .slice(0, 10)
    );
  if (type === 'taxCode') return normTaxCode(pdfVal) === normTaxCode(xmlVal);
  if (type === 'symbol') return normSymbol(pdfVal) === normSymbol(xmlVal);
  if (type === 'invoiceNumber') return normNumber(pdfVal) === normNumber(xmlVal);
  if (type === 'taxRate') return normTaxRate(pdfVal) === normTaxRate(xmlVal);
  if (type === 'currency') return normText(pdfVal) === normText(xmlVal);
  if (type === 'formNumber') return normText(pdfVal) === normText(xmlVal);
  return normText(pdfVal) === normText(xmlVal);
}

/**
 * Extracts optional invoice fields present in raw PDF/OCR text without modifying primary invoice fields.
 */
export function extractPdfSupplementaryFields(rawText = '', pdfData = {}) {
  const plain = fold(rawText);
  const explicitForm =
    plain.match(
      /Mau\s*so(?:\s*[-–/]\s*Ky\s*hieu)?(?:\s*hoa\s*don)?(?:\s*\([^)]*\))?\s*[:：]\s*([1-6])/i,
    )?.[1] ||
    plain.match(/Mau\s*so(?:\s*hoa\s*don)?(?:\s*\([^)]*\))?\s*[:：]\s*([0-9A-Za-z/-]{1,20})/i)?.[1];
  const symbolForm =
    !explicitForm &&
    /^[1-9](?=[CK][A-Z0-9]{5}$)/.test(
      String(pdfData.symbol || '')
        .trim()
        .toUpperCase(),
    )
      ? String(pdfData.symbol).trim()[0]
      : '';
  const formNumber = explicitForm || symbolForm || '';

  const taxAuthorityCode =
    plain.match(
      /Ma\s*(?:(?:cua\s*)?co\s*quan\s*thue|CQT)(?:\s*\([^)]*\))?\s*[:：]\s*([0-9A-Z-]{8,64})/i,
    )?.[1] || '';

  const discountMatch = plain.match(
    /(?:Tien\s*)?Chiet\s*khau(?:\s*thuong\s*mai)?(?:\s*\([^)]*\))?\s*[:：]\s*([\d.,]+)/i,
  )?.[1];
  const parsedDiscount = discountMatch ? parseLocalNumber(discountMatch) : '';
  const discountAmount =
    pdfData.discountAmount || (parsedDiscount && Number(parsedDiscount) > 0 ? parsedDiscount : '');

  const feeMatch = plain.match(
    /(?:Tien\s*phi|Phi\s*khac|Phu\s*thu)(?:\s*\([^)]*\))?\s*[:：]\s*([\d.,]+)/i,
  )?.[1];
  const parsedFee = feeMatch ? parseLocalNumber(feeMatch) : '';
  const feeAmount = parsedFee && Number(parsedFee) > 0 ? parsedFee : '';

  return {
    formNumber,
    taxAuthorityCode,
    discountAmount,
    feeAmount,
  };
}

const FIELD_DEFS = [
  { key: 'symbol', label: 'Ký hiệu hóa đơn', group: 'identity', type: 'symbol', critical: true },
  { key: 'number', label: 'Số hóa đơn', group: 'identity', type: 'invoiceNumber', critical: true },
  { key: 'date', label: 'Ngày hóa đơn', group: 'identity', type: 'date', critical: true },
  {
    key: 'formNumber',
    label: 'Mẫu số hóa đơn',
    group: 'identity',
    type: 'formNumber',
    critical: false,
    supplementary: true,
  },
  {
    key: 'taxAuthorityCode',
    label: 'Mã CQT',
    group: 'identity',
    type: 'taxCode',
    critical: false,
    supplementary: true,
  },
  {
    key: 'sellerTaxCode',
    label: 'MST người bán',
    group: 'seller',
    type: 'taxCode',
    critical: true,
  },
  { key: 'sellerName', label: 'Tên người bán', group: 'seller', type: 'text', critical: false },
  {
    key: 'sellerAddress',
    label: 'Địa chỉ người bán',
    group: 'seller',
    type: 'text',
    critical: false,
  },
  { key: 'buyerTaxCode', label: 'MST người mua', group: 'buyer', type: 'taxCode', critical: false },
  { key: 'buyerName', label: 'Tên người mua', group: 'buyer', type: 'text', critical: false },
  {
    key: 'buyerAddress',
    label: 'Địa chỉ người mua',
    group: 'buyer',
    type: 'text',
    critical: false,
  },
  { key: 'currency', label: 'Loại tiền', group: 'payment', type: 'currency', critical: true },
  {
    key: 'paymentMethod',
    label: 'Hình thức thanh toán',
    group: 'payment',
    type: 'text',
    critical: false,
  },
  { key: 'subtotal', label: 'Cộng tiền hàng', group: 'payment', type: 'number', critical: true },
  { key: 'taxRate', label: 'Thuế suất', group: 'tax', type: 'taxRate', critical: false },
  { key: 'taxAmount', label: 'Tiền thuế GTGT', group: 'tax', type: 'number', critical: true },
  {
    key: 'discountAmount',
    label: 'Chiết khấu thương mại',
    group: 'discount_fee',
    type: 'number',
    critical: false,
    supplementary: true,
  },
  {
    key: 'feeAmount',
    label: 'Phí / Phụ thu',
    group: 'discount_fee',
    type: 'number',
    critical: false,
    supplementary: true,
  },
  { key: 'total', label: 'Tổng thanh toán', group: 'payment', type: 'total', critical: true },
];

function classifyField(def, pdfVal, xmlVal, hasRawText) {
  const p = String(pdfVal ?? '').trim();
  const x = String(xmlVal ?? '').trim();
  if (!p && !x) return 'not_applicable';
  if (p && x) {
    if (def.key === 'symbol') {
      const pdfForm = /^[1-9](?=[CK][A-Z0-9]{5}$)/.test(p.toUpperCase()) ? p.trim()[0] : '';
      const xmlForm = String(def.xmlFormNumber || '').trim();
      if (pdfForm && xmlForm && pdfForm !== xmlForm) return 'mismatched';
    }
    return compareValues(def.type, p, x) ? 'matched' : 'mismatched';
  }
  if (def.supplementary) {
    return x && !p ? (hasRawText ? 'unreadable' : 'unreadable') : 'missing';
  }
  return 'missing';
}

function normalizePortalDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
  }
  return '';
}

function isZeroNonTaxableAmount(colKey, pv, xv, taxRateRaw) {
  if (colKey !== 'taxAmount' || pv || !xv) return false;
  try {
    if (!new Decimal(xv).isZero()) return false;
  } catch {
    return false;
  }
  const rate = normTaxRate(taxRateRaw);
  return rate === '' || rate === '0' || rate === 'KCT' || rate === 'KKKNT';
}

function reconcileLineItems(pdfItems = [], xmlItems = []) {
  const max = Math.max(pdfItems.length, xmlItems.length);
  const rows = [];
  for (let i = 0; i < max; i++) {
    const p = pdfItems[i] || null;
    const x = xmlItems[i] || null;
    const columns = [
      { key: 'description', label: 'Tên hàng hóa, dịch vụ', type: 'text' },
      { key: 'unit', label: 'Đơn vị tính', type: 'text' },
      { key: 'quantity', label: 'Số lượng', type: 'number' },
      { key: 'unitPrice', label: 'Đơn giá', type: 'number' },
      { key: 'amount', label: 'Thành tiền', type: 'number' },
      { key: 'taxRate', label: 'Thuế suất', type: 'taxRate' },
      { key: 'taxAmount', label: 'Tiền thuế', type: 'number' },
    ];
    const diffs = [];
    let hasMissing = false;
    let hasMismatch = false;
    if (!p || !x) {
      hasMissing = true;
    } else {
      for (const col of columns) {
        const pv = String(p[col.key] ?? '').trim();
        const xv = String(x[col.key] ?? '').trim();
        if (!pv && !xv) continue;
        if (!pv || !xv) {
          if (isZeroNonTaxableAmount(col.key, pv, xv, p.taxRate || x.taxRate)) continue;
          hasMissing = true;
          diffs.push({
            key: col.key,
            label: col.label,
            status: 'missing',
            pdfValue: pv,
            xmlValue: xv,
          });
        } else if (!compareValues(col.type, pv, xv)) {
          hasMismatch = true;
          diffs.push({
            key: col.key,
            label: col.label,
            status: 'mismatched',
            pdfValue: pv,
            xmlValue: xv,
          });
        }
      }
    }
    const status = hasMismatch ? 'mismatched' : !p || !x || hasMissing ? 'missing' : 'matched';
    rows.push({
      position: i + 1,
      status,
      pdfItem: p,
      xmlItem: x,
      diffs,
    });
  }
  return rows;
}

/**
 * Computes overall XML reconciliation state without hiding per-field statuses.
 */
export function computeXmlReconciliationState(fields, items, summary) {
  if (summary.mismatched > 0 || summary.mismatchedItems > 0) return 'MISMATCHED';
  const hasCriticalMissing = fields.some(
    (f) => f.critical && ['missing', 'unreadable'].includes(f.status),
  );
  if (
    hasCriticalMissing ||
    summary.itemCountPdf !== summary.itemCountXml ||
    summary.matched === 0
  ) {
    return 'INSUFFICIENT_DATA';
  }
  return 'MATCHED';
}

/**
 * Reconciles extracted PDF invoice data against parsed XML reference data.
 */
export function reconcilePdfWithXml({
  pdfData,
  rawText = '',
  xmlData,
  xmlExtras = {},
  bill = null,
}) {
  if (!xmlData) return null;
  if (!pdfData) {
    return {
      status: 'PENDING',
      summary: {
        totalFields: FIELD_DEFS.length,
        matched: 0,
        mismatched: 0,
        missing: 0,
        unreadable: 0,
        notApplicable: 0,
        unresolvedApplicable: 0,
        itemCountPdf: 0,
        itemCountXml: (xmlData.items || []).length,
        matchedItems: 0,
        mismatchedItems: 0,
        missingItems: 0,
      },
      fields: [],
      items: [],
      billSnapshot: bill ? buildBillSnapshot(pdfData, xmlData, bill) : null,
    };
  }

  const sup = extractPdfSupplementaryFields(rawText, pdfData);
  const hasRawText = Boolean(String(rawText || '').trim());
  const pdfMap = { ...pdfData, ...sup };
  const xmlMap = {
    ...xmlData,
    formNumber: xmlExtras.formNumber || '',
    taxAuthorityCode: xmlExtras.taxAuthorityCode || '',
    discountAmount: xmlExtras.discountAmount || '',
    feeAmount: xmlExtras.feeAmount || '',
  };

  const fields = FIELD_DEFS.map((def) => {
    const pdfValue = String(pdfMap[def.key] ?? '').trim();
    const xmlValue = String(xmlMap[def.key] ?? '').trim();
    const status = classifyField(
      { ...def, xmlFormNumber: xmlExtras.formNumber || '' },
      pdfValue,
      xmlValue,
      hasRawText,
    );
    return {
      key: def.key,
      label: def.label,
      group: def.group,
      critical: def.critical,
      status,
      pdfValue,
      xmlValue,
    };
  });

  const items = reconcileLineItems(pdfData.items || [], xmlData.items || []);
  const summary = {
    totalFields: fields.length,
    matched: fields.filter((f) => f.status === 'matched').length,
    mismatched: fields.filter((f) => f.status === 'mismatched').length,
    missing: fields.filter((f) => f.status === 'missing').length,
    unreadable: fields.filter((f) => f.status === 'unreadable').length,
    notApplicable: fields.filter((f) => f.status === 'not_applicable').length,
    unresolvedApplicable:
      fields.filter((f) => f.status === 'missing' || f.status === 'unreadable').length +
      items.filter((r) => r.status === 'missing').length,
    itemCountPdf: (pdfData.items || []).length,
    itemCountXml: (xmlData.items || []).length,
    matchedItems: items.filter((r) => r.status === 'matched').length,
    mismatchedItems: items.filter((r) => r.status === 'mismatched').length,
    missingItems: items.filter((r) => r.status === 'missing').length,
  };

  const status = computeXmlReconciliationState(fields, items, summary);
  return {
    status,
    summary,
    fields,
    items,
    billSnapshot: bill ? buildBillSnapshot(pdfData, xmlData, bill) : null,
  };
}

function normalizeEntityName(raw) {
  let s = fold(String(raw || '').normalize('NFC'))
    .toLowerCase()
    .replace(/[&+]/g, ' va ')
    .replace(/[.,;()'"\-_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const replacements = [
    [/\bcty\b/g, 'cong ty'],
    [/\btrach nhiem huu han\b/g, 'tnhh'],
    [/\bco phan\b/g, 'cp'],
    [/\btnhh\s+(?:mot thanh vien|mtv)\b/g, 'tnhh'],
    [/\bthuong mai\b/g, 'tm'],
    [/\bdich vu\b/g, 'dv'],
    [/\bxuat nhap khau\b/g, 'xnk'],
    [/\bsan xuat\b/g, 'sx'],
    [/\bxay dung\b/g, 'xd'],
    [/\bdau tu\b/g, 'dt'],
    [/\bphat trien\b/g, 'pt'],
    [/\bhop tac xa\b/g, 'htx'],
    [/\bho kinh doanh\b/g, 'hkd'],
    [/\bchi nhanh\b/g, 'cn'],
    [/\bphong giao dich\b/g, 'pgd'],
    [/\bviet nam\b/g, 'vn'],
    [/\bthanh pho\b/g, 'tp'],
  ];
  for (const [re, rep] of replacements) s = s.replace(re, rep);
  return s.replace(/\s+/g, ' ').trim();
}

export function compareEntityNames(a, b) {
  const na = normalizeEntityName(a);
  const nb = normalizeEntityName(b);
  if (!na || !nb) return false;
  return na === nb;
}

function normalizeAddressString(raw) {
  return fold(String(raw || '').normalize('NFC'))
    .toLowerCase()
    .replace(/\btp\.\s*/g, 'thanh pho ')
    .replace(/\btx\.\s*/g, 'thi xa ')
    .replace(/\btt\.\s*/g, 'thi tran ')
    .replace(/\bp\.\s*/g, 'phuong ')
    .replace(/\bq\.\s*/g, 'quan ')
    .replace(/\bh\.\s*/g, 'huyen ')
    .replace(/\bx\.\s*/g, 'xa ')
    .replace(/\bt\.\s*/g, 'tinh ')
    .replace(/\bkcn\b/g, 'khu cong nghiep')
    .replace(/\bkdt\b/g, 'khu do thi')
    .replace(/\bvn\b/g, 'viet nam')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeAddress(raw) {
  return normalizeAddressString(raw)
    .replace(/[.,;()'"\-_/\\]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Compares XML and Tax Portal addresses handling incomplete truncated portal addresses
 * and administrative formatting variants without masking genuine address contradictions.
 */
export function compareAddresses(xmlAddr, portalAddr) {
  const fullNorm = tokenizeAddress(xmlAddr).join(' ');
  const portalNorm = tokenizeAddress(portalAddr).join(' ');
  if (!fullNorm || !portalNorm) return 'insufficient_data';
  if (fullNorm === portalNorm) return 'matched';

  const xmlSegs = normalizeAddressString(xmlAddr)
    .split(/,+/)
    .map((seg) => tokenizeAddress(seg).join(' '))
    .filter(Boolean);
  const portalSegs = normalizeAddressString(portalAddr)
    .split(/,+/)
    .map((seg) => tokenizeAddress(seg).join(' '))
    .filter(Boolean);

  if (
    portalSegs.length > 0 &&
    portalSegs.length < xmlSegs.length &&
    portalSegs.every((seg, i) => seg === xmlSegs[i])
  ) {
    return 'insufficient_data';
  }

  if (fullNorm.startsWith(`${portalNorm} `) && portalNorm.length < fullNorm.length) {
    return 'insufficient_data';
  }

  const portalTokens = tokenizeAddress(portalAddr);
  const xmlTokens = tokenizeAddress(xmlAddr);
  const xmlSet = new Set(xmlTokens);
  if (
    portalTokens.length >= 1 &&
    portalTokens.length < xmlTokens.length &&
    portalTokens.every((t) => xmlSet.has(t))
  ) {
    return 'insufficient_data';
  }

  return 'mismatched';
}

/**
 * Reconciles uploaded XML fields against all Connector-captured Tax Portal values using
 * three user-facing statuses (`matched`, `mismatched`, `insufficient_data`), while preserving
 * internal provenance (`portal_verified` vs `portal_displayed`).
 */
export function reconcileXmlWithPortal({
  xmlData = null,
  portalReturned = null,
  xmlSupplied = null,
} = {}) {
  if (!xmlData || !portalReturned || portalReturned.verifiedByPortalResponse === false) {
    return {
      status: 'INSUFFICIENT_DATA',
      summary: {
        schemaVersion: 2,
        totalFields: 0,
        matched: 0,
        mismatched: 0,
        insufficientData: 0,
        notApplicable: 0,
      },
      fields: [],
    };
  }

  const normalizeAmount = (raw) => (raw ? parseLocalNumber(String(raw)) || String(raw).trim() : '');

  const portalMap = {
    total: normalizeAmount(portalReturned.totalAmountText ?? portalReturned.totalAmount ?? ''),
    number: String(portalReturned.invoiceNumber || '').trim(),
    symbol: String(portalReturned.invoiceSymbol || '').trim(),
    date: normalizePortalDate(portalReturned.issueDateText),
    sellerTaxCode: String(portalReturned.sellerTaxpayer?.taxCode || '').trim(),
    sellerName: String(portalReturned.sellerTaxpayer?.name || '').trim(),
    sellerAddress: String(portalReturned.sellerTaxpayer?.address || '').trim(),
    buyerTaxCode: String(portalReturned.buyerTaxpayer?.taxCode || '').trim(),
    buyerName: String(portalReturned.buyerTaxpayer?.name || '').trim(),
    buyerAddress: String(portalReturned.buyerTaxpayer?.address || '').trim(),
  };

  const displayedMap = {
    total: normalizeAmount(xmlSupplied?.totalAmountText ?? ''),
    symbol: String(xmlSupplied?.invoiceSymbol || '').trim(),
    number: String(xmlSupplied?.invoiceNumber || '').trim(),
    date: normalizePortalDate(xmlSupplied?.issueDateText),
    sellerTaxCode: String(xmlSupplied?.sellerTaxCode || '').trim(),
  };

  const PORTAL_FIELD_DEFS = [
    { key: 'total', label: 'Tổng tiền thanh toán', type: 'total', critical: true },
    { key: 'symbol', label: 'Ký hiệu hóa đơn', type: 'symbol', critical: true },
    { key: 'number', label: 'Số hóa đơn', type: 'invoiceNumber', critical: true },
    { key: 'date', label: 'Ngày lập hóa đơn', type: 'date', critical: true },
    { key: 'sellerTaxCode', label: 'MST người bán', type: 'taxCode', critical: true },
    { key: 'sellerName', label: 'Tên người bán', type: 'entityName', critical: false },
    { key: 'sellerAddress', label: 'Địa chỉ người bán', type: 'address', critical: false },
    { key: 'buyerTaxCode', label: 'MST người mua', type: 'taxCode', critical: true },
    { key: 'buyerName', label: 'Tên người mua', type: 'entityName', critical: false },
    { key: 'buyerAddress', label: 'Địa chỉ người mua', type: 'address', critical: false },
  ];

  const fields = PORTAL_FIELD_DEFS.map((def) => {
    const xmlValue = String(xmlData[def.key] ?? '').trim();
    const portalValue = String(portalMap[def.key] ?? '').trim();
    const displayedValue = String(displayedMap[def.key] ?? '').trim();
    const capturedValue = portalValue || displayedValue || '';
    const independentlyVerified = Boolean(portalValue);
    const provenance = portalValue
      ? 'portal_verified'
      : displayedValue
        ? 'portal_displayed'
        : 'unavailable';

    let status;
    if (!xmlValue && !capturedValue) {
      status = 'not_applicable';
    } else if (!xmlValue || !capturedValue) {
      status = 'insufficient_data';
    } else if (def.type === 'address') {
      status = compareAddresses(xmlValue, capturedValue);
    } else if (def.type === 'entityName') {
      status = compareEntityNames(xmlValue, capturedValue) ? 'matched' : 'mismatched';
    } else {
      status = compareValues(def.type, xmlValue, capturedValue) ? 'matched' : 'mismatched';
    }

    return {
      key: def.key,
      label: def.label,
      critical: def.critical,
      status,
      provenance,
      independentlyVerified,
      xmlValue,
      capturedValue,
      portalValue,
      displayedValue,
    };
  });

  const summary = {
    schemaVersion: 2,
    totalFields: fields.length,
    matched: fields.filter((f) => f.status === 'matched').length,
    mismatched: fields.filter((f) => f.status === 'mismatched').length,
    insufficientData: fields.filter((f) => f.status === 'insufficient_data').length,
    notApplicable: fields.filter((f) => f.status === 'not_applicable').length,
  };
  const status =
    summary.mismatched > 0
      ? 'MISMATCHED'
      : summary.matched > 0 &&
          !fields.some((f) => f.critical && (f.status !== 'matched' || !f.independentlyVerified))
        ? 'VERIFIED'
        : 'INSUFFICIENT_DATA';
  return { status, summary, fields };
}

function buildBillSnapshot(pdfData, xmlData, bill) {
  if (!bill) return null;
  const diffNum = (a, b) => {
    if (!a || !b) return null;
    try {
      return new Decimal(a).eq(b);
    } catch {
      return false;
    }
  };
  return {
    billId: bill.id || null,
    billNumber: bill.bill_number || bill.billNumber || '',
    billDate: bill.bill_date || bill.billDate || '',
    supplierName: bill.supplier_name || bill.supplierName || '',
    supplierTaxCode: bill.supplier_tax_code || bill.supplierTaxCode || '',
    pdfTotal: pdfData?.total || '',
    xmlTotal: xmlData?.total || '',
    billTotal: bill.total_amount ?? bill.totalAmount ?? '',
    pdfMatchesBillTotal: diffNum(pdfData?.total, bill.total_amount ?? bill.totalAmount),
    xmlMatchesBillTotal: diffNum(xmlData?.total, bill.total_amount ?? bill.totalAmount),
  };
}
