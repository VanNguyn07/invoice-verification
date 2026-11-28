import { inflateRawSync } from 'node:zlib';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { AppError } from '../lib/errors.js';
import { parseBillNumber, validateAndNormalizeBill } from './bill.service.js';

const MAX_ZIP_ENTRIES = 200;
const MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: false,
  parseTagValue: false,
  isArray: (name) => ['sheet', 'Relationship', 'si', 'r', 'row', 'c'].includes(name),
});

function invalidExcel(message) {
  return new AppError(message, 'INVALID_EXCEL', 400);
}

/**
 * Extract ZIP entries by reading the Central Directory (supports stored & deflate, bit-3 descriptors).
 */
function unzipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw invalidExcel('Tệp Excel không hợp lệ hoặc bị hỏng.');
  }
  if (buffer.readUInt32LE(0) !== LOCAL_SIGNATURE && buffer.readUInt32LE(0) !== EOCD_SIGNATURE) {
    throw invalidExcel('Tệp không đúng định dạng .xlsx hợp lệ.');
  }

  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw invalidExcel('Không tìm thấy cấu trúc ZIP trong tệp .xlsx.');

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries > MAX_ZIP_ENTRIES ||
    centralOffset + centralSize > eocdOffset ||
    centralOffset < 0
  ) {
    throw invalidExcel('Cấu trúc tệp .xlsx vượt giới hạn hoặc không hợp lệ.');
  }

  const entries = new Map();
  let cursor = centralOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > centralOffset + centralSize) {
      throw invalidExcel('Dữ liệu thư mục ZIP trong .xlsx bị hỏng.');
    }
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw invalidExcel('Mục ZIP trong .xlsx không hợp lệ.');
    }

    const compression = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.includes('..') || name.startsWith('/')) {
      throw invalidExcel('Đường dẫn tệp bên trong .xlsx không hợp lệ.');
    }
    if (name.endsWith('/')) continue;

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw invalidExcel('Nội dung giải nén của tệp Excel quá lớn.');
    }

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== LOCAL_SIGNATURE) {
      throw invalidExcel('Header dữ liệu trong .xlsx bị hỏng.');
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw invalidExcel('Kích thước dữ liệu trong .xlsx không hợp lệ.');
    }

    const compressed = buffer.subarray(dataStart, dataEnd);
    let content;
    if (compression === 0) {
      content = Buffer.from(compressed);
    } else if (compression === 8) {
      try {
        content = inflateRawSync(compressed);
      } catch {
        throw invalidExcel('Không thể giải nén nội dung tệp .xlsx.');
      }
    } else {
      throw invalidExcel('Phương thức nén trong tệp .xlsx chưa được hỗ trợ.');
    }

    entries.set(name.replace(/^\/+/, ''), content);
  }

  return entries;
}

function parseSafeXml(xmlBuffer) {
  const xmlText = xmlBuffer.toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/i.test(xmlText) || XMLValidator.validate(xmlText) !== true) {
    throw invalidExcel('XML trong tệp .xlsx không hợp lệ hoặc có khai báo thực thể bị từ chối.');
  }
  return xmlParser.parse(xmlText);
}

function textFromNode(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node);
  }
  if (typeof node === 'object' && '#text' in node) {
    return String(node['#text'] ?? '');
  }
  return '';
}

function parseSharedStrings(entry) {
  if (!entry) return [];
  const doc = parseSafeXml(entry);
  const items = doc?.sst?.si || [];
  return items.map((si) => {
    if (si?.t != null) return textFromNode(si.t);
    if (Array.isArray(si?.r)) {
      return si.r.map((run) => textFromNode(run?.t)).join('');
    }
    return '';
  });
}

function columnIndexFromRef(ref) {
  if (typeof ref !== 'string') return -1;
  const match = ref.match(/^([A-Z]+)\d+$/i);
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function resolveFirstSheet(entries) {
  let sheetName = 'Sheet1';
  let sheetPath = 'xl/worksheets/sheet1.xml';

  const workbookBuf = entries.get('xl/workbook.xml');
  if (workbookBuf) {
    const wb = parseSafeXml(workbookBuf);
    const sheets = wb?.workbook?.sheets?.sheet || [];
    const first = sheets[0];
    if (first) {
      sheetName = first['@_name'] || sheetName;
      const relId = first['@_id'] || first['@_r:id'];
      const relsBuf = entries.get('xl/_rels/workbook.xml.rels');
      if (relId && relsBuf) {
        const relsDoc = parseSafeXml(relsBuf);
        const rels = relsDoc?.Relationships?.Relationship || [];
        const rel = rels.find((r) => r['@_Id'] === relId);
        if (rel?.['@_Target']) {
          const target = String(rel['@_Target']).replace(/^\/+/, '');
          sheetPath = target.startsWith('xl/') ? target : `xl/${target}`;
        }
      }
    }
  }

  if (!entries.has(sheetPath)) {
    const fallback = [...entries.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
    if (!fallback) throw invalidExcel('Không tìm thấy trang tính trong tệp Excel.');
    sheetPath = fallback;
  }

  return { sheetName, sheetPath };
}

function extractSheetRows(sheetEntry, sharedStrings) {
  const doc = parseSafeXml(sheetEntry);
  const rawRows = doc?.worksheet?.sheetData?.row || [];
  const rows = [];

  for (let rIdx = 0; rIdx < rawRows.length; rIdx++) {
    const rawRow = rawRows[rIdx];
    const rowNum = Number(rawRow['@_r']) || rIdx + 1;
    const cells = [];
    const rawCells = rawRow?.c || [];

    for (let cIdx = 0; cIdx < rawCells.length; cIdx++) {
      const c = rawCells[cIdx];
      const colIdx = columnIndexFromRef(c['@_r']);
      const targetIdx = colIdx >= 0 ? colIdx : cIdx;
      const type = c['@_t'] || '';
      let val = '';

      if (type === 's') {
        const sIndex = Number.parseInt(textFromNode(c.v), 10);
        val = Number.isInteger(sIndex) && sharedStrings[sIndex] != null ? sharedStrings[sIndex] : '';
      } else if (type === 'inlineStr') {
        if (c.is?.t != null) val = textFromNode(c.is.t);
        else if (Array.isArray(c.is?.r)) val = c.is.r.map((run) => textFromNode(run?.t)).join('');
      } else if (type === 'str' || type === 'e' || type === 'b') {
        val = textFromNode(c.v);
      } else if (c.v != null) {
        const rawText = textFromNode(c.v).trim();
        if (rawText !== '' && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(rawText)) {
          val = rawText;
        } else {
          val = rawText;
        }
      }

      cells[targetIdx] = String(val ?? '').trim();
    }

    if (cells.some((x) => x !== undefined && x !== '')) {
      rows.push({ rowNum, cells: Array.from(cells, (x) => x ?? '') });
    }
  }

  return rows;
}

const BUYER_LABEL_RE = /(?:nguoi mua|ben mua|khach hang|buyer|don vi mua)/i;
const SELLER_NAME_LABEL_RE =
  /(?:ten\s*(?:ben\s*ban|nguoi\s*ban|don\s*vi\s*ban(?:\s*hang)?|nha\s*cung\s*cap|ncc|shop|cua\s*hang)|don\s*vi\s*ban(?:\s*hang)?|ben\s*ban|nguoi\s*ban|nha\s*cung\s*cap|seller\s*name|vendor|supplier)/i;
const SELLER_TAX_LABEL_RE =
  /(?:ma\s*so\s*thue(?:\s*ben\s*ban|\s*nguoi\s*ban|\s*ncc)?|mst(?:\s*ben\s*ban|\s*nguoi\s*ban|\s*ncc)?|tax\s*code|vat\s*code)/i;

const HEADER_MATCHERS = {
  description: [
    'ten hang hoa',
    'ten hang',
    'hang hoa',
    'san pham',
    'ten san pham',
    'mat hang',
    'mo ta',
    'dien giai',
    'dich vu',
    'description',
    'item name',
    'product',
  ],
  quantity: ['so luong', 'sl', 'qty', 'quantity'],
  unitPrice: ['don gia', 'gia ban', 'gia nhap', 'gia gom thue', 'unit price', 'price'],
  amount: ['thanh tien', 'tien hang', 'line total', 'amount', 'tong tien dong'],
  sellerName: ['ten ben ban', 'ben ban', 'nha cung cap', 'seller name'],
  sellerTaxCode: ['mst ben ban', 'ma so thue ben ban', 'mst', 'tax code'],
};

function matchColumnHeader(cellText) {
  const plain = fold(cellText).replace(/[:*()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return null;
  if (plain === 'stt' || plain === 'no' || plain === 'no.') return 'stt';
  if (plain === 'dvt' || plain === 'don vi tinh' || plain === 'unit') return 'unit';

  for (const [key, patterns] of Object.entries(HEADER_MATCHERS)) {
    if (patterns.some((p) => plain === p || plain.includes(p))) return key;
  }
  return null;
}

function extractSellerFromRows(rows) {
  let sellerName = '';
  let sellerTaxCode = '';

  for (const row of rows) {
    for (let c = 0; c < row.cells.length; c++) {
      const cell = row.cells[c];
      if (!cell) continue;
      const plain = fold(cell);
      if (BUYER_LABEL_RE.test(plain)) continue;

      if (!sellerTaxCode && SELLER_TAX_LABEL_RE.test(plain)) {
        const inlineMatch = cell.match(/:\s*([0-9-\s]{10,16})/);
        if (inlineMatch?.[1]) {
          sellerTaxCode = inlineMatch[1].replace(/\s+/g, '');
        } else {
          for (let k = c + 1; k < Math.min(row.cells.length, c + 4); k++) {
            const nextVal = row.cells[k]?.trim();
            if (nextVal && !SELLER_NAME_LABEL_RE.test(fold(nextVal))) {
              sellerTaxCode = nextVal.replace(/\s+/g, '');
              break;
            }
          }
        }
        continue;
      }

      if (!sellerName && !SELLER_TAX_LABEL_RE.test(plain) && SELLER_NAME_LABEL_RE.test(plain)) {
        const colonIdx = cell.indexOf(':');
        const afterColon = colonIdx >= 0 ? cell.slice(colonIdx + 1).trim() : '';
        if (afterColon && !SELLER_TAX_LABEL_RE.test(fold(afterColon))) {
          sellerName = afterColon;
        } else {
          for (let k = c + 1; k < Math.min(row.cells.length, c + 4); k++) {
            const nextVal = row.cells[k]?.trim();
            if (
              nextVal &&
              !SELLER_TAX_LABEL_RE.test(fold(nextVal)) &&
              !/^\d{10}(?:-?\d{3})?$/.test(nextVal.replace(/\s+/g, ''))
            ) {
              sellerName = nextVal;
              break;
            }
          }
        }
      }
    }
  }

  return { sellerName, sellerTaxCode };
}

const FOOTER_ROW_RE =
  /^(?:tong(?:\s*cong|\s*thanh\s*toan|\s*tien)?|cong\s*tien|total(?:\s*amount)?|grand\s*total|bang\s*chu|ghi\s*chu)\b/i;

/**
 * Parse an .xlsx purchase bill into partial/complete form data with warnings and field errors.
 */
export function parseExcelBill(buffer, fileName = 'bill.xlsx') {
  if (!String(fileName).toLowerCase().endsWith('.xlsx')) {
    throw invalidExcel('Chỉ hỗ trợ import file Excel định dạng .xlsx.');
  }

  const entries = unzipEntries(buffer);
  const { sheetName, sheetPath } = resolveFirstSheet(entries);
  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
  const rows = extractSheetRows(entries.get(sheetPath), sharedStrings);

  if (!rows.length) {
    throw invalidExcel('Tệp Excel không có dữ liệu.');
  }

  // Detect table header row (>= 2 matched columns among description/quantity/unitPrice/amount)
  let headerRowIdx = -1;
  let colMap = {};

  for (let i = 0; i < rows.length; i++) {
    const map = {};
    for (let c = 0; c < rows[i].cells.length; c++) {
      const matched = matchColumnHeader(rows[i].cells[c]);
      if (matched && !(matched in map)) map[matched] = c;
    }
    const coreHits = ['description', 'quantity', 'unitPrice', 'amount'].filter((k) => k in map);
    if (coreHits.length >= 2) {
      headerRowIdx = i;
      colMap = map;
      break;
    }
  }

  const metaRows = headerRowIdx >= 0 ? rows.slice(0, headerRowIdx) : rows;
  const extractedSeller = extractSellerFromRows(metaRows);
  let sellerName = extractedSeller.sellerName;
  let sellerTaxCode = extractedSeller.sellerTaxCode;

  const parsedItems = [];
  const rowNumByIndex = [];

  if (headerRowIdx >= 0) {
    for (let i = headerRowIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      const cells = row.cells;
      const nonEmptyCells = cells.filter(Boolean);
      if (!nonEmptyCells.length) continue;

      const firstRelevant =
        cells[colMap.description] || cells.find((x) => x !== '') || '';
      if (FOOTER_ROW_RE.test(fold(firstRelevant))) break;

      if (!sellerName && colMap.sellerName != null && cells[colMap.sellerName]) {
        sellerName = cells[colMap.sellerName].trim();
      }
      if (!sellerTaxCode && colMap.sellerTaxCode != null && cells[colMap.sellerTaxCode]) {
        sellerTaxCode = cells[colMap.sellerTaxCode].trim().replace(/\s+/g, '');
      }

      const description = colMap.description != null ? cells[colMap.description] || '' : '';
      const quantity = colMap.quantity != null ? cells[colMap.quantity] || '' : '';
      const unitPrice = colMap.unitPrice != null ? cells[colMap.unitPrice] || '' : '';
      const amount = colMap.amount != null ? cells[colMap.amount] || '' : '';

      // Skip rows that only contain STT or trailing metadata labels
      if (!description && !quantity && !unitPrice && !amount) continue;
      if (
        description &&
        !quantity &&
        !unitPrice &&
        (SELLER_NAME_LABEL_RE.test(fold(description)) ||
          SELLER_TAX_LABEL_RE.test(fold(description)))
      ) {
        continue;
      }

      rowNumByIndex.push(row.rowNum);
      parsedItems.push({
        description,
        quantity,
        unitPrice,
        excelAmount: amount,
      });
    }

    // Also inspect rows after footer for seller info if not yet found
    if (!sellerName || !sellerTaxCode) {
      const extraSeller = extractSellerFromRows(rows.slice(headerRowIdx + 1));
      if (!sellerName) sellerName = extraSeller.sellerName;
      if (!sellerTaxCode) sellerTaxCode = extraSeller.sellerTaxCode;
    }
  }

  const normalized = validateAndNormalizeBill(
    {
      sellerName,
      sellerTaxCode,
      items: parsedItems,
      source: 'excel',
      sourceFileName: fileName,
    },
    { strict: false },
  );

  const warnings = normalized.warnings.map((w) => ({
    ...w,
    excelRow: rowNumByIndex[w.rowIndex] || null,
  }));

  return {
    bill: normalized.bill,
    fieldErrors: normalized.fieldErrors,
    warnings,
    valid: normalized.valid,
    meta: {
      sheetName,
      fileName: String(fileName).slice(0, 200),
      recognizedRowCount: parsedItems.length,
    },
  };
}
