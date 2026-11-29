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

const normTaxCode = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();

const normSymbol = (s) =>
  String(s || '')
    .trim()
    .toUpperCase()
    .replace(/^[1-9](?=[CK])/, '');

const normNumber = (s) => String(s || '').trim().replace(/^0+(?=\d)/, '');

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
  if (type === 'number') {
    const a = String(pdfVal ?? '').trim();
    const b = String(xmlVal ?? '').trim();
    if (!a || !b) return false;
    try {
      return new Decimal(a).minus(b).abs().lte(2);
    } catch {
      return false;
    }
  }
  if (type === 'date') return String(pdfVal || '').trim().slice(0, 10) === String(xmlVal || '').trim().slice(0, 10);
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
  const explicitForm = plain.match(
    /Mau\s*so(?:\s*hoa\s*don)?(?:\s*\([^)]*\))?\s*[:：]\s*([0-9A-Za-z/-]{1,20})/i,
  )?.[1];
  const symbolForm =
    !explicitForm && /^[1-9](?=[CK][A-Z0-9]{5}$)/.test(String(pdfData.symbol || '').trim().toUpperCase())
      ? String(pdfData.symbol).trim()[0]
      : '';
  const formNumber = explicitForm || symbolForm || '';

  const taxAuthorityCode =
    plain.match(
      /Ma\s*(?:cua\s*)?co\s*quan\s*thue(?:\s*\([^)]*\))?\s*[:：]\s*([0-9A-Z-]{8,64})/i,
    )?.[1] || '';

  const discountMatch = plain.match(
    /(?:Tien\s*)?Chiet\s*khau(?:\s*thuong\s*mai)?(?:\s*\([^)]*\))?\s*[:：]\s*([\d.,]+)/i,
  )?.[1];
  const discountAmount = discountMatch ? parseLocalNumber(discountMatch) : '';

  const feeMatch = plain.match(
    /(?:Tien\s*phi|Phi\s*khac|Phu\s*thu)(?:\s*\([^)]*\))?\s*[:：]\s*([\d.,]+)/i,
  )?.[1];
  const feeAmount = feeMatch ? parseLocalNumber(feeMatch) : '';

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
  { key: 'sellerTaxCode', label: 'MST người bán', group: 'seller', type: 'taxCode', critical: true },
  { key: 'sellerName', label: 'Tên người bán', group: 'seller', type: 'text', critical: false },
  { key: 'sellerAddress', label: 'Địa chỉ người bán', group: 'seller', type: 'text', critical: false },
  { key: 'buyerTaxCode', label: 'MST người mua', group: 'buyer', type: 'taxCode', critical: false },
  { key: 'buyerName', label: 'Tên người mua', group: 'buyer', type: 'text', critical: false },
  { key: 'buyerAddress', label: 'Địa chỉ người mua', group: 'buyer', type: 'text', critical: false },
  { key: 'currency', label: 'Loại tiền', group: 'payment', type: 'currency', critical: true },
  { key: 'paymentMethod', label: 'Hình thức thanh toán', group: 'payment', type: 'text', critical: false },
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
  { key: 'total', label: 'Tổng thanh toán', group: 'payment', type: 'number', critical: true },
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
          if (['description', 'amount'].includes(col.key)) hasMissing = true;
          diffs.push({ key: col.key, label: col.label, status: 'missing', pdfValue: pv, xmlValue: xv });
        } else if (!compareValues(col.type, pv, xv)) {
          hasMismatch = true;
          diffs.push({ key: col.key, label: col.label, status: 'mismatched', pdfValue: pv, xmlValue: xv });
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
  if (hasCriticalMissing || summary.itemCountPdf !== summary.itemCountXml || summary.matched === 0) {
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

function buildBillSnapshot(pdfData, xmlData, bill) {
  if (!bill) return null;
  const diffNum = (a, b) => {
    if (!a || !b) return null;
    try {
      return new Decimal(a).minus(b).abs().lte(2);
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
