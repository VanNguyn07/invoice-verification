import { fold } from './layout.js';
import { extractFieldPairsFromLine } from './fields.js';

const FOOTER_START_RE =
  /^(?:don vi cung cap dich vu hoa don dien tu|phat hanh boi phan mem|giai phap hoa don dien tu|tra cuu hoa don dien tu|tra cuu tai website|ma tra cuu(?:\s*hddt)?\b|\(?can kiem tra,?\s*doi chieu|nguoi mua hang\s+.*nguoi ban hang|buyer\s+.*seller|\(?ky,?\s*ghi ro ho|don vi phat hanh phan mem|da duoc ky dien tu boi)/i;

const TABLE_HEADER_LINE_RE = (f) =>
  (/(?:ten\s*hang|hang\s*hoa|noi\s*dung|description)/.test(f) &&
    /(?:so\s*luong|quantity|don\s*gia|unit\s*price|thanh\s*tien|amount)/.test(f)) ||
  (/\bstt\b/.test(f) && /(?:thanh\s*tien|amount)/.test(f));

const BUYER_SECTION_START_RE =
  /^(?:ho\s*(?:va\s*)?ten\s*nguoi\s*mua|nguoi\s*mua(?:\s*hang)?(?:\s*\([^)]*\))?\s*[:：]|khach\s*hang(?:\s*\([^)]*\))?\s*[:：]|buyer(?:'s)?\s*name|mst\s*\/\s*cccd\s*chu\s*ho|ten\s*don\s*vi(?:\s*mua(?:\s*hang)?)?(?:\s*\([^)]*\))?\s*[:：]|don\s*vi\s*mua(?:\s*hang)?(?:\s*\([^)]*\))?\s*[:：]|ma\s*(?:don\s*vi\s*)?(?:quan\s*he\s*ngan\s*sach|dvqhns)(?:\s*\([^)]*\))?\s*[:：])/i;

/**
 * Separates body from signature/provider footer, locates the line-item table boundary,
 * and partitions pre-table header lines into seller and buyer zones.
 */
export function segmentDocument(allLines) {
  const footerIdx = allLines.findIndex((l) => FOOTER_START_RE.test(fold(l)));
  const bodyLines = footerIdx >= 0 ? allLines.slice(0, footerIdx) : allLines;
  const footerLines = footerIdx >= 0 ? allLines.slice(footerIdx) : [];

  const tableStartIdx = bodyLines.findIndex((l) => TABLE_HEADER_LINE_RE(fold(l).toLowerCase()));
  const preTableLines = tableStartIdx >= 0 ? bodyLines.slice(0, tableStartIdx) : bodyLines;
  const postTableLines = tableStartIdx >= 0 ? bodyLines.slice(tableStartIdx) : bodyLines;

  let buyerStart = preTableLines.findIndex((l) => BUYER_SECTION_START_RE.test(fold(l)));

  // Fallback for forms starting buyer block with bare "Đơn vị (Company name):" after seller block
  if (buyerStart < 0) {
    let seenSellerCue = false;
    for (let i = 0; i < preTableLines.length; i++) {
      const f = fold(preTableLines[i]);
      const pairs = extractFieldPairsFromLine(preTableLines[i]);
      if (pairs.some((p) => p.key === 'sellerName' || p.key === 'taxCode' || p.key === 'address')) {
        seenSellerCue = true;
      }
      if (
        seenSellerCue &&
        pairs.some((p) => p.key === 'buyerCompanyName' || p.key === 'buyerPersonName')
      ) {
        buyerStart = i;
        break;
      }
      if (
        !seenSellerCue &&
        /\b(?:cong\s*ty|doanh\s*nghiep|ho\s*kinh\s*doanh)\b/i.test(f) &&
        !/hoa\s*don/i.test(f)
      ) {
        seenSellerCue = true;
      }
    }
  }

  // Structural fallback: second taxCode/citizenId line before the table belongs to buyer
  if (buyerStart < 0) {
    let taxSeen = 0;
    for (let i = 0; i < preTableLines.length; i++) {
      const pairs = extractFieldPairsFromLine(preTableLines[i]);
      if (pairs.some((p) => p.key === 'taxCode' || p.key === 'citizenId')) {
        taxSeen += 1;
        if (taxSeen === 2) {
          buyerStart = Math.max(1, i - 1);
          break;
        }
      }
    }
  }

  const sellerEnd = buyerStart >= 0 ? buyerStart : preTableLines.length;
  const sellerLines = preTableLines.slice(0, sellerEnd);
  const buyerLines = buyerStart >= 0 ? preTableLines.slice(buyerStart) : [];

  return {
    bodyLines,
    footerLines,
    tableStartIdx,
    preTableLines,
    postTableLines,
    sellerLines,
    buyerLines,
  };
}
