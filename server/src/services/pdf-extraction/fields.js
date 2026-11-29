import { fold, parseDocNumber, lastNumber } from './layout.js';

const BILINGUAL_PAREN = '(?:\\s*\\([^)]{1,45}\\))?';
const COLON = '\\s*[:：]';

const LABEL_PATTERNS = [
  ['taxAuthorityCode', new RegExp(`Ma\\s*(?:(?:cua\\s*)?co\\s*quan\\s*thue|CQT)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'formAndSymbol',
    new RegExp(
      `(?:Ky\\s*hieu\\s*)?Mau\\s*so\\s*[-–/]\\s*Ky\\s*hieu(?:\\s*hoa\\s*don)?${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  ['symbol', new RegExp(`Ky\\s*hieu(?:\\s*hoa\\s*don)?${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['formNumber', new RegExp(`(?:Ky\\s*hieu\\s*)?Mau\\s*(?:so)?(?:\\s*hoa\\s*don)?${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['invoiceNumber', new RegExp(`So(?:\\s*hoa\\s*don)?${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'sellerName',
    new RegExp(
      `(?:Ten\\s*)?(?:Don\\s*vi\\s*ban(?:\\s*hang)?|Nguoi\\s*ban(?:\\s*hang)?|Seller|Issued)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  [
    'buyerPersonName',
    new RegExp(
      `(?:Ho\\s*(?:va\\s*)?ten\\s*nguoi\\s*mua(?:\\s*hang)?|Nguoi\\s*mua(?:\\s*hang)?|Khach\\s*hang|Buyer(?:'s)?\\s*name)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  [
    'buyerCompanyName',
    new RegExp(`(?:Ten\\s*)?Don\\s*vi(?:\\s*mua(?:\\s*hang)?)?${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'taxCode',
    new RegExp(
      `(?:MST\\s*/\\s*CCCD(?:\\s*chu\\s*ho)?|Ma\\s*so\\s*thue(?:\\s*nguoi\\s*(?:ban|mua))?|MST|Ma\\s*so\\s*doanh\\s*nghiep|Tax\\s*code|Tax\\s*ID)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  [
    'citizenId',
    new RegExp(
      `(?:CCCD(?:\\s*nguoi\\s*mua)?|Can\\s*cuoc\\s*cong\\s*dan|So\\s*CCCD|So\\s*dinh\\s*danh(?:\\s*ca\\s*nhan)?)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  ['address', new RegExp(`(?:Dia\\s*chi|Address)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['phone', new RegExp(`(?:Dien\\s*thoai|Tel|Phone(?:\\s*number)?)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['fax', new RegExp(`Fax${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['email', new RegExp(`(?:Email|Thu\\s*dien\\s*tu)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['website', new RegExp(`Website${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'bankAccount',
    new RegExp(`(?:So\\s*tai\\s*khoan|Tai\\s*khoan|STK|Account\\s*No\\.?)${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  ['bankName', new RegExp(`(?:Ngan\\s*hang|Bank)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'budgetUnitCode',
    new RegExp(`(?:Ma\\s*(?:don\\s*vi\\s*)?(?:quan\\s*he\\s*ngan\\s*sach|DVQHNS))${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'businessLocationCode',
    new RegExp(`Ma\\s*dia\\s*diem\\s*kinh\\s*doanh${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'paymentMethod',
    new RegExp(
      `(?:Hinh\\s*thuc\\s*thanh\\s*toan|Phuong\\s*thuc\\s*thanh\\s*toan|Payment\\s*method)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  [
    'currency',
    new RegExp(`(?:Loai\\s*tien|Don\\s*vi\\s*tien\\s*te|Currency)${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  ['exchangeRate', new RegExp(`(?:Ty\\s*gia|Exchange\\s*rate)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  ['note', new RegExp(`(?:Ghi\\s*chu|Note)${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'subtotal',
    new RegExp(
      `(?:Cong\\s*tien\\s*hang(?:\\s*hoa,?\\s*dich\\s*vu)?(?!.*ban\\s*hang)|Tong\\s*tien\\s*hang|Thanh\\s*tien\\s*chua\\s*thue|Total\\s*amount)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  [
    'salesTotal',
    new RegExp(
      `(?:Cong\\s*tien\\s*ban\\s*hang(?:\\s*hoa,?\\s*dich\\s*vu)?|Tong\\s*tien\\s*ban\\s*hang)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  ['taxRate', new RegExp(`Thue\\s*suat(?:\\s*(?:GTGT|VAT))?${BILINGUAL_PAREN}${COLON}`, 'gi')],
  [
    'taxAmount',
    new RegExp(`(?:Tong\\s*)?(?:Tien\\s*)?thue\\s*(?:GTGT|VAT)${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'discountAmount',
    new RegExp(`(?:Tong\\s*)?(?:Tien\\s*)?chiet\\s*khau(?:\\s*thuong\\s*mai)?${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'feeAmount',
    new RegExp(`(?:Tong\\s*)?(?:Tien\\s*phi|Phi\\s*khac|Phu\\s*thu)${BILINGUAL_PAREN}${COLON}`, 'gi'),
  ],
  [
    'total',
    new RegExp(
      `(?:Tong(?:\\s*cong)?\\s*(?:so\\s*)?(?:tien)?\\s*thanh\\s*toan|So\\s*tien(?:\\s*phai)?\\s*thanh\\s*toan|Tong\\s*thanh\\s*toan|Grand\\s*total)${BILINGUAL_PAREN}${COLON}`,
      'gi',
    ),
  ],
  ['totalInWords', new RegExp(`So\\s*tien\\s*viet\\s*bang\\s*chu${BILINGUAL_PAREN}${COLON}`, 'gi')],
];

const SELLER_ENTITY_RE =
  /\b(?:cong\s*ty|doanh\s*nghiep|ho\s*kinh\s*doanh|chi\s*nhanh|hop\s*tac\s*xa|htx|cua\s*hang|trung\s*tam|ngan\s*hang|benh\s*vien)\b/i;

const TAX_CODE_CLEAN_RE = /^(?:\d{10}(?:-?\d{3})?|\d{12})$/;

function isInvalidInvoiceNumberPrefix(foldedLine, matchIdx) {
  const before = foldedLine.slice(0, matchIdx).trimEnd();
  if (!before) return false;
  // Require word boundary or whitespace before "So" and exclude preceding qualifier words
  const prevChar = foldedLine[matchIdx - 1];
  if (prevChar && /[A-Za-z0-9]/.test(prevChar)) return true;
  return /(?:ma|mau|tai\s*khoan|dien\s*thoai|luong|tien|dinh\s*danh|cccd|cmnd|ma\s*so)$/i.test(
    before,
  );
}

/**
 * Finds all recognized labels on a single row and slices each field's value cleanly
 * up to the start of the next label on the same row. Prevents label bleed-through.
 */
export function extractFieldPairsFromLine(line) {
  const orig = String(line || '').normalize('NFC');
  const folded = fold(orig);
  if (!folded.trim()) return [];
  const aligned = folded.length === orig.length;

  const candidates = [];
  for (const [key, re] of LABEL_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(folded)) !== null) {
      if (key === 'invoiceNumber' && isInvalidInvoiceNumberPrefix(folded, m.index)) {
        continue;
      }
      if (key === 'address' && /bo\s*dia\s*chi/i.test(folded.slice(Math.max(0, m.index - 6), m.index + 12))) {
        continue;
      }
      if (m.index > 0 && /[A-Za-z0-9]/.test(folded[m.index - 1])) {
        continue;
      }
      candidates.push({
        key,
        start: m.index,
        end: m.index + m[0].length,
        length: m[0].length,
      });
    }
  }

  if (!candidates.length) return [];

  // Select non-overlapping matches (earliest start, then longest label wins)
  candidates.sort((a, b) => a.start - b.start || b.length - a.length);
  const chosen = [];
  for (const c of candidates) {
    const prev = chosen.at(-1);
    if (!prev || c.start >= prev.end) {
      chosen.push(c);
    }
  }

  const srcText = aligned ? orig : folded;
  return chosen.map((c, idx) => {
    const next = chosen[idx + 1];
    let val = srcText.slice(c.end, next ? next.start : srcText.length).trim();
    val = val.replace(/^[:：]\s*/, '').replace(/\s+/g, ' ').trim();
    // Strip trailing isolated "Tại" when bank account ends before empty Bank name
    if (c.key === 'bankAccount') {
      val = val.replace(/\s+tại$/i, '').trim();
    }
    return { key: c.key, value: val };
  });
}

function normalizeTaxCodeValue(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  const m = str.match(/([0-9][0-9\s-]{8,19}[0-9])/);
  if (!m) return '';
  const compact = m[1].replace(/\s+/g, '');
  if (TAX_CODE_CLEAN_RE.test(compact)) return compact;
  const digits = compact.replace(/-/g, '');
  if (/^(?:\d{10}|\d{12}|\d{13})$/.test(digits)) return compact;
  return '';
}

function isContinuationCandidate(nextLine) {
  if (!nextLine) return false;
  const trimmed = nextLine.trim();
  if (!trimmed || extractFieldPairsFromLine(trimmed).length > 0) return false;
  if (/[:：]\s*$/.test(trimmed)) return false;
  const f = fold(trimmed);
  if (/^(?:hoa\s*don|ban\s*the\s*hien|ky\s*hieu|mau\s*so|ngay\s+\d|stt\b|ten\s*hang)/i.test(f)) {
    return false;
  }
  return true;
}

/**
 * Collects semantic key-value pairs from a section of lines, supporting wrapped single-column values.
 */
export function collectSectionFields(lines) {
  const fields = new Map();
  const list = [];

  for (let i = 0; i < lines.length; i++) {
    const pairs = extractFieldPairsFromLine(lines[i]);
    if (!pairs.length) continue;

    for (let j = 0; j < pairs.length; j++) {
      const pair = { ...pairs[j] };
      // Allow single-field address or entity name lines to consume wrapped continuation line
      if (
        j === pairs.length - 1 &&
        pairs.length === 1 &&
        pair.value &&
        ['sellerName', 'buyerCompanyName', 'address'].includes(pair.key) &&
        i + 1 < lines.length &&
        isContinuationCandidate(lines[i + 1])
      ) {
        const cont = lines[i + 1].trim();
        if (pair.key === 'sellerName' && cont.length <= 80 && cont === cont.toUpperCase()) {
          pair.value = `${pair.value} ${cont}`.replace(/\s+/g, ' ').trim();
        } else if (pair.key === 'buyerCompanyName' && cont.length <= 80 && cont === cont.toUpperCase()) {
          pair.value = `${pair.value} ${cont}`.replace(/\s+/g, ' ').trim();
        } else if (pair.key === 'address' && cont.length <= 90 && !SELLER_ENTITY_RE.test(fold(cont))) {
          pair.value = `${pair.value} ${cont}`.replace(/\s+/g, ' ').trim();
        }
      }
      list.push(pair);
      if (!fields.has(pair.key) || (!fields.get(pair.key) && pair.value)) {
        fields.set(pair.key, pair.value);
      }
    }
  }
  return { fields, list };
}

export function extractTemplateAndSymbol(lines) {
  const joined = fold(lines.join('\n'));

  const combinedMatch = joined.match(
    /(?:Mau\s*so\s*[-–/]\s*Ky\s*hieu|Ky\s*hieu\s*mau\s*so\s*[-–/]\s*Ky\s*hieu(?:\s*hoa\s*don)?)\s*(?:\([^)]*\))?\s*[:：]\s*([1-6])?\s*[/\-–\s]*([1-6]?[CK][A-Z0-9]{5})\b/i,
  );
  if (combinedMatch) {
    const prefix = combinedMatch[1] || '';
    const sym = combinedMatch[2].toUpperCase();
    return {
      formNumber: prefix || (/^[1-6](?=[CK])/.test(sym) ? sym[0] : ''),
      symbol: prefix && !/^[1-6](?=[CK])/.test(sym) ? `${prefix}${sym}` : sym,
    };
  }

  let formNumber = '';
  let symbol = '';
  for (const line of lines) {
    for (const pair of extractFieldPairsFromLine(line)) {
      if (pair.key === 'formNumber' && !formNumber) {
        const fm = fold(pair.value).match(/^([1-6])\b/);
        if (fm) formNumber = fm[1];
      }
      if (pair.key === 'symbol' && !symbol) {
        const sm = fold(pair.value).match(/([1-6]?[CK][A-Z0-9]{5})\b/i);
        if (sm) symbol = sm[1].toUpperCase();
      }
    }
  }

  if (!formNumber) {
    const formMatch = joined.match(
      /(?:Ky\s*hieu\s*)?Mau\s*(?:so)?(?:\s*hoa\s*don)?(?:\s*\([^)]*\))?\s*[:：]\s*([1-6])\b/i,
    );
    formNumber = formMatch?.[1] || '';
  }
  if (!symbol) {
    const symMatch = joined.match(
      /Ky\s*hieu(?:\s*hoa\s*don)?\s*(?:\([^)]*\))?\s*[:：]\s*([1-6]?[CK][A-Z0-9]{5})\b/i,
    );
    symbol = symMatch?.[1]?.toUpperCase() || '';
  }
  if (!symbol) {
    const bareSym = joined.match(/\b([1-6][CK]\d{2}[A-Z][A-Z0-9]{2})\b/);
    if (bareSym) symbol = bareSym[1].toUpperCase();
  }
  if (symbol && formNumber && /^[CK][A-Z0-9]{5}$/.test(symbol)) {
    symbol = `${formNumber}${symbol}`;
  }

  return {
    formNumber: formNumber || (/^[1-6](?=[CK])/.test(symbol) ? symbol[0] : ''),
    symbol,
  };
}

export function extractInvoiceNumber(lines) {
  for (const line of lines) {
    for (const pair of extractFieldPairsFromLine(line)) {
      if (pair.key === 'invoiceNumber' && pair.value) {
        const m = pair.value.match(/^(\d{1,8})\b/);
        if (m) return m[1];
      }
    }
  }
  return '';
}

export function extractInvoiceDate(preTableLines, bodyLines, allLines) {
  const tryLines = (arr) => {
    for (const line of arr) {
      const f = fold(line);
      if (/^ky\s*ngay/i.test(f)) continue;
      const vnDate = f.match(
        /Ngay\s*(?:\([^)]*\))?\s*(\d{1,2})\s*thang\s*(?:\([^)]*\))?\s*(\d{1,2})\s*nam\s*(?:\([^)]*\))?\s*(\d{4})/i,
      );
      if (vnDate) {
        return `${vnDate[3]}-${vnDate[2].padStart(2, '0')}-${vnDate[1].padStart(2, '0')}`;
      }
      const dmy = f.match(
        /Ngay(?:\s*lap)?\s*(?:\([^)]*\))?\s*[:：]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i,
      );
      if (dmy) {
        return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      }
      const iso = f.match(/Ngay(?:\s*lap)?\s*(?:\([^)]*\))?\s*[:：]?\s*(\d{4})-(\d{2})-(\d{2})/i);
      if (iso) {
        return `${iso[1]}-${iso[2]}-${iso[3]}`;
      }
    }
    return '';
  };

  return tryLines(preTableLines) || tryLines(bodyLines) || tryLines(allLines);
}

export function extractSellerFields(sellerLines, allLines) {
  const { fields, list } = collectSectionFields(sellerLines);

  let sellerTaxCode = '';
  for (const pair of list) {
    if ((pair.key === 'taxCode' || pair.key === 'citizenId') && pair.value) {
      const norm = normalizeTaxCodeValue(pair.value);
      if (norm) {
        sellerTaxCode = norm;
        break;
      }
    }
  }

  let sellerName = fields.get('sellerName') || '';
  if (!sellerName) {
    const idx = sellerLines.findIndex((x) => {
      const f = fold(x);
      if (/^(?:hoa\s*don|ban\s*the\s*hien|ky\s*hieu|mau\s*so|ma\s*cqt|ngay\s+)/i.test(f)) return false;
      if (extractFieldPairsFromLine(x).length > 0) return false;
      return SELLER_ENTITY_RE.test(f);
    });
    if (idx >= 0) {
      sellerName = sellerLines[idx].trim();
      const next = sellerLines[idx + 1];
      if (
        next &&
        isContinuationCandidate(next) &&
        next === next.toUpperCase() &&
        next.length <= 80
      ) {
        sellerName = `${sellerName} ${next.trim()}`.replace(/\s+/g, ' ').trim();
      }
    }
  }

  if (!sellerName) {
    const signedLine = allLines.find((x) => /^ky\s*boi\s*[:：]?/i.test(fold(x)));
    if (signedLine) {
      sellerName = signedLine.replace(/^.*?ky\s*boi\s*[:：]?\s*/i, '').trim();
    }
  }

  const sellerAddress = (fields.get('address') || '').replace(/^\.+\s*$/, '').trim();
  return { sellerTaxCode, sellerName, sellerAddress };
}

export function extractBuyerFields(buyerLines) {
  if (!buyerLines.length) {
    return { buyerTaxCode: '', buyerName: '', buyerAddress: '' };
  }
  const { fields, list } = collectSectionFields(buyerLines);

  let buyerTaxCode = '';
  // Prefer explicit taxCode, fall back to citizenId when buyer MST is blank
  for (const targetKey of ['taxCode', 'citizenId']) {
    if (buyerTaxCode) break;
    for (const pair of list) {
      if (pair.key === targetKey && pair.value) {
        const norm = normalizeTaxCodeValue(pair.value);
        if (norm) {
          buyerTaxCode = norm;
          break;
        }
      }
    }
  }

  const companyName = fields.get('buyerCompanyName') || '';
  const personName = fields.get('buyerPersonName') || '';
  const buyerName = companyName || personName;
  const buyerAddress = (fields.get('address') || '').replace(/^\.+\s*$/, '').trim();

  return { buyerTaxCode, buyerName, buyerAddress };
}

export function extractPaymentAndTotals(preTableLines, postTableLines, bodyLines, numberStyle) {
  const preInfo = collectSectionFields(preTableLines).fields;
  const postInfo = collectSectionFields(postTableLines).fields;
  const allInfo = collectSectionFields(bodyLines).fields;

  const paymentMethod = (
    preInfo.get('paymentMethod') ||
    allInfo.get('paymentMethod') ||
    ''
  ).trim();

  const rawCurrency = (
    preInfo.get('currency') ||
    allInfo.get('currency') ||
    'VND'
  ).trim();
  const currencyMatch = rawCurrency.match(/\b([A-Z]{3})\b/);
  const currency = currencyMatch?.[1] || 'VND';

  const rawRate = postInfo.get('taxRate') || allInfo.get('taxRate') || '';
  let taxRate = '';
  if (rawRate) {
    const rateToken = fold(rawRate).match(
      /^(KKKNT|KCT|KHAC|Khong\s*chiu\s*thue|\d+(?:[.,]\d+)?\s*%?)/i,
    )?.[1];
    if (rateToken) {
      const cleaned = rateToken.replace('%', '').trim().toUpperCase();
      taxRate = /KHONG\s*CHIU\s*THUE/i.test(cleaned) ? 'KCT' : cleaned;
    }
  }

  const pickNumber = (key) => {
    const raw = postInfo.get(key) ?? allInfo.get(key) ?? '';
    return raw ? parseDocNumber(raw, numberStyle) || lastNumber(raw, numberStyle) : '';
  };

  const subtotal = pickNumber('subtotal');
  const discountAmount = pickNumber('discountAmount');
  const taxAmount = pickNumber('taxAmount');
  const total = pickNumber('total') || pickNumber('salesTotal');

  return { paymentMethod, currency, taxRate, subtotal, discountAmount, taxAmount, total };
}
