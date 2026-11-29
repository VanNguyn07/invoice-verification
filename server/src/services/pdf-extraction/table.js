import { fold, parseDocNumber } from './layout.js';

const COLUMN_ROLE_RULES = [
  ['stt', /\bstt\b|\bno\.?\b/i],
  ['code', /\bma\s*(?:hang|hh|vat\s*tu|sp|san\s*pham)\b/i],
  ['description', /ten\s*hang|hang\s*hoa|dich\s*vu|noi\s*dung|description/i],
  ['unit', /\bdvt\b|don\s*vi\s*tinh|\bunit\b/i],
  ['quantity', /so\s*luong|\bsl\b|quantity/i],
  ['unitPrice', /don\s*gia|unit\s*price/i],
  ['discountRate', /(?:tl|ty\s*le|%)\s*(?:ck|chiet\s*khau)/i],
  ['discountAmount', /(?:tien\s*)?(?:ck|chiet\s*khau)|discount/i],
  ['taxRate', /thue\s*suat|tsuat|%\s*(?:gtgt|vat)|vat\s*rate/i],
  ['taxAmount', /tien\s*thue|thue\s*(?:gtgt|vat)|vat\s*amount/i],
  ['amount', /thanh\s*tien|cong\s*tien|amount/i],
];

const COMBINED_HEADER_PAIRS = [
  ['unit', 'quantity', /^(.*?\b(?:don\s*vi\s*tinh|dvt|unit))(?:\s+|(?=[A-Z]))((?:so\s*luong|sl|quantity).*)$/i],
  ['quantity', 'unitPrice', /^(.*?\b(?:so\s*luong|sl|quantity))(?:\s+|(?=[A-Z]))((?:don\s*gia|unit\s*price).*)$/i],
  ['unitPrice', 'amount', /^(.*?\b(?:don\s*gia|unit\s*price))(?:\s+|(?=[A-Z]))((?:thanh\s*tien|amount).*)$/i],
  ['taxRate', 'taxAmount', /^(.*?\b(?:thue\s*suat|tsuat|vat\s*rate))(?:\s+|(?=[A-Z]))((?:tien\s*thue|thue\s*gtgt|vat\s*amount).*)$/i],
];

export const TABLE_STOP_RE =
  /^(?:cong\s*tien|tong\s*(?:cong|tien)|thue\s*suat|tien\s*thue|so\s*tien\s*viet\s*bang\s*chu|chiet\s*khau\s*thuong\s*mai|nguoi\s*mua\s*hang|nguoi\s*ban\s*hang|\(can\s*kiem\s*tra|da\s*duoc\s*ky\s*dien\s*tu)/i;

/**
 * Detects table column numbering and formula annotation rows such as
 * "1 2 3 4 5 6 = 4 x 5", "a b c (1) (2) (3) = (1) x (2)", or "A B C 1 2 3=1x2".
 */
export function isColumnAnnotationRow(text, cellTexts = []) {
  const f = fold(text).replace(/\s+/g, ' ').trim();
  if (!f) return false;
  if (
    /^(?:[A-Za-z]\s+){1,5}(?:\d+\s*){2,}|^(?:\d+\s+){3,}\d+(?:\s*=\s*\d+\s*[x×*]\s*\d+(?:\s*[-+]\s*\d+)?)?$/i.test(
      f,
    )
  ) {
    return true;
  }

  const normalizeExprTokens = (rawList) =>
    rawList
      .map((t) =>
        fold(t)
          .replace(/\s*=\s*/g, '=')
          .replace(/\s*([x×*\-+])\s*/gi, '$1')
          .trim(),
      )
      .filter(Boolean);

  let tokens = [];
  if (Array.isArray(cellTexts) && cellTexts.length >= 3) {
    tokens = normalizeExprTokens(cellTexts);
  }
  if (tokens.length < 3) {
    const collapsed = f
      .replace(/\s*=\s*/g, '=')
      .replace(/\s*([x×*\-+])\s*/gi, '$1');
    tokens = collapsed.split(/\s+/).filter(Boolean);
  }
  if (tokens.length < 3) return false;

  const isAnnotationToken = (tok) =>
    /^(?:\(?[A-Za-z]\)?|\(?\d{1,2}\)?|\(?\d{1,2}\)?=\(?\d{1,2}\)?(?:[x×*\-+]\(?\d{1,2}\)?)+)$/i.test(
      tok,
    );

  return tokens.every(isAnnotationToken);
}

export function classifyColumnHeader(text) {
  const f = fold(text).replace(/\s+/g, ' ').trim().toLowerCase();
  if (!f) return null;
  if (/don\s*gia/.test(f)) return 'unitPrice';
  if (/thanh\s*tien/.test(f)) return 'amount';
  if (/tien\s*chiet\s*khau|chiet\s*khau/.test(f) && !/don\s*gia/.test(f)) {
    return /%|ty\s*le|\btl\b/.test(f) ? 'discountRate' : 'discountAmount';
  }
  for (const [role, re] of COLUMN_ROLE_RULES) {
    if (re.test(f)) return role;
  }
  return null;
}

function splitHeaderSpan(span) {
  const f = fold(span.str).replace(/\s+/g, ' ').trim();
  for (const [roleA, roleB, re] of COMBINED_HEADER_PAIRS) {
    const m = f.match(re);
    if (m) {
      const splitRatio = Math.min(0.75, Math.max(0.25, m[1].length / f.length));
      const splitX = span.x + span.width * splitRatio;
      return [
        { role: roleA, xMin: span.x, xMax: splitX, xCenter: (span.x + splitX) / 2, text: m[1] },
        {
          role: roleB,
          xMin: splitX,
          xMax: span.x + span.width,
          xCenter: (splitX + span.x + span.width) / 2,
          text: m[2],
        },
      ];
    }
  }
  const role = classifyColumnHeader(span.str);
  return role
    ? [{ role, xMin: span.x, xMax: span.x + span.width, xCenter: span.x + span.width / 2, text: span.str }]
    : [];
}

function isLikelyHeaderContinuation(row, baseY) {
  const dy = baseY - row.y;
  const f = fold(row.text).toLowerCase();
  if (!f || isColumnAnnotationRow(row.text, (row.spans || row.items || []).map((s) => s.str))) {
    return false;
  }
  if (/^\d{1,3}\s+/.test(f) && /\d{3}/.test(f)) return false;
  if (TABLE_STOP_RE.test(f)) return false;

  if (dy < 0 && Math.abs(dy) <= 24) {
    return (
      /(?:don\s*vi|don\s*gia|chiet\s*khau|thanh\s*tien|so\s*luong|thue|tien|stt|ten\s*hang)/.test(
        f,
      ) && !/[:：]/.test(f)
    );
  }
  if (dy > 0 && dy <= 28) {
    return (
      !(/^\d+\s+/.test(f) && !/^\(\d+\)/.test(f)) &&
      /(?:^\(|tinh|chiet\s*khau|sau\s*thue|truoc\s*thue|vat|description|amount|unit|price|quantity|rate|no\.)/.test(
        f,
      )
    );
  }
  return false;
}

/**
 * Detects multi-row/bilingual table headers and computes column horizontal boundaries.
 */
export function detectLayoutColumns(pageRows) {
  for (let i = 0; i < pageRows.length; i++) {
    const f = fold(pageRows[i].text).toLowerCase();
    const hasMainHeader =
      (/(?:ten\s*hang|hang\s*hoa|noi\s*dung|description)/.test(f) &&
        /(?:so\s*luong|quantity|don\s*gia|unit\s*price|thanh\s*tien|amount)/.test(f)) ||
      (/\bstt\b/.test(f) && /(?:thanh\s*tien|amount)/.test(f));
    if (!hasMainHeader) continue;

    const headerIndices = [i];
    for (let u = i - 1; u >= Math.max(0, i - 3); u--) {
      if (isLikelyHeaderContinuation(pageRows[u], pageRows[i].y)) headerIndices.unshift(u);
      else break;
    }
    let lastHeaderIdx = i;
    for (let d = i + 1; d <= Math.min(pageRows.length - 1, i + 4); d++) {
      if (isLikelyHeaderContinuation(pageRows[d], pageRows[i].y)) {
        headerIndices.push(d);
        lastHeaderIdx = d;
      } else {
        break;
      }
    }

    const columns = [];
    for (const span of pageRows[i].spans || pageRows[i].items || []) {
      for (const col of splitHeaderSpan(span)) {
        columns.push(col);
      }
    }

    // Merge vertical wrapped/bilingual fragments and recover columns stacked slightly above/below main Y
    for (const idx of headerIndices) {
      if (idx === i) continue;
      for (const span of pageRows[idx].spans || pageRows[idx].items || []) {
        const cx = span.x + span.width / 2;
        const nearest = columns
          .map((col) => ({ col, dist: Math.abs(col.xCenter - cx) }))
          .sort((a, b) => a.dist - b.dist)[0];

        // Avoid merging distinct "Đơn vị" into "Tên hàng hóa" or "Số lượng"
        const candidateRole = classifyColumnHeader(span.str);
        const isDistinctNewRole =
          candidateRole &&
          !columns.some((c) => c.role === candidateRole) &&
          (!nearest || nearest.dist > 22);

        if (isDistinctNewRole) {
          columns.push({
            role: candidateRole,
            xMin: span.x,
            xMax: span.x + span.width,
            xCenter: cx,
            text: span.str,
          });
        } else if (nearest && nearest.dist <= 48) {
          nearest.col.xMin = Math.min(nearest.col.xMin, span.x);
          nearest.col.xMax = Math.max(nearest.col.xMax, span.x + span.width);
          nearest.col.xCenter = (nearest.col.xMin + nearest.col.xMax) / 2;
          nearest.col.text = `${nearest.col.text} ${span.str}`.trim();
          const reclassified = classifyColumnHeader(nearest.col.text);
          if (reclassified) nearest.col.role = reclassified;
        }
      }
    }

    columns.sort((a, b) => a.xCenter - b.xCenter);
    if (columns.some((c) => c.role === 'description') && columns.some((c) => c.role === 'amount')) {
      return { columns, bodyStart: lastHeaderIdx + 1 };
    }
  }
  return null;
}

function assignSpanToColumn(span, columns) {
  const cx = span.x + span.width / 2;
  const sttCol = columns.find((c) => c.role === 'stt');
  const textCol = columns.find((c) => c.role === 'code') || columns.find((c) => c.role === 'description');

  // Protect STT from stealing left-aligned product names whose header is wider-centered
  if (sttCol && textCol) {
    const trimmed = span.str.trim();
    const looksLikeIndex = /^\d{1,3}\.?$/.test(trimmed);
    if (looksLikeIndex && span.x >= sttCol.xMin - 10 && span.x + span.width <= sttCol.xMax + 14) {
      return sttCol;
    }
    if (!looksLikeIndex && span.x >= sttCol.xMax + 2 && cx < (textCol.xMax + (columns[columns.indexOf(textCol) + 1]?.xMin ?? 9999)) / 2) {
      return textCol;
    }
  }

  for (let j = 0; j < columns.length; j++) {
    const col = columns[j];
    const next = columns[j + 1];
    const prev = columns[j - 1];

    let rightBound = Infinity;
    if (next) {
      if (col.role === 'stt') {
        rightBound = col.xMax + 8;
      } else {
        rightBound = (col.xMax + next.xMin) / 2;
      }
    }

    let leftBound = -Infinity;
    if (prev) {
      leftBound = prev.role === 'stt' ? prev.xMax + 8 : (prev.xMax + col.xMin) / 2;
    }

    if (cx >= leftBound && cx < rightBound) {
      if (col.role === 'stt' && !/^\d{1,3}\.?$/.test(span.str.trim()) && span.x > col.xMax && textCol) {
        return textCol;
      }
      return col;
    }
  }

  return columns.at(-1) || null;
}

/**
 * Extracts invoice line items using spatial header-column alignment across PDF pages.
 */
export function extractItemsFromLayout(pagesRows, defaultTaxRate, numberStyle) {
  const items = [];
  let activeColumns = null;

  for (const pageRows of pagesRows || []) {
    const detected = detectLayoutColumns(pageRows);
    let startIdx = 0;
    if (detected) {
      activeColumns = detected.columns;
      startIdx = detected.bodyStart;
    } else if (!activeColumns) {
      continue;
    }

    let ended = false;
    for (let r = startIdx; r < pageRows.length; r++) {
      const row = pageRows[r];
      const f = fold(row.text);
      if (!f) continue;
      const spans = row.spans || row.items || [];
      if (isColumnAnnotationRow(f, spans.map((s) => s.str))) continue;
      if (TABLE_STOP_RE.test(f)) {
        ended = true;
        break;
      }

      const buckets = {};
      for (const span of spans) {
        const col = assignSpanToColumn(span, activeColumns);
        if (!col) continue;
        buckets[col.role] = buckets[col.role] ? `${buckets[col.role]} ${span.str}` : span.str;
      }

      const sttVal = (buckets.stt || '').trim();
      const descVal = (buckets.description || '').trim();
      const amountVal = parseDocNumber(buckets.amount, numberStyle);
      const unitPriceVal = parseDocNumber(buckets.unitPrice, numberStyle);
      const qtyVal = parseDocNumber(buckets.quantity, numberStyle);
      const taxAmtVal = parseDocNumber(buckets.taxAmount, numberStyle);
      const rowTaxRate = buckets.taxRate
        ? buckets.taxRate.replace('%', '').trim().toUpperCase()
        : defaultTaxRate;

      const isContinuation =
        !sttVal &&
        descVal &&
        !amountVal &&
        !qtyVal &&
        !unitPriceVal &&
        items.length > 0 &&
        !/^(?:cong|tong)\b/i.test(fold(descVal));

      if (isContinuation) {
        items[items.length - 1].description = `${items[items.length - 1].description} ${descVal}`
          .replace(/\s+/g, ' ')
          .trim();
        continue;
      }

      const looksLikeItem =
        Boolean(descVal) &&
        (Boolean(amountVal) || (/^\d{1,3}$/.test(sttVal) && (Boolean(qtyVal) || Boolean(unitPriceVal))));
      if (!looksLikeItem) continue;

      items.push({
        position: items.length + 1,
        description: descVal,
        unit: (buckets.unit || '').trim(),
        quantity: qtyVal,
        unitPrice: unitPriceVal,
        amount: amountVal,
        taxRate: rowTaxRate || defaultTaxRate,
        taxAmount: taxAmtVal,
      });
    }
    if (ended) activeColumns = null;
  }

  return items;
}

/**
 * Fallback line-item parser for plain text / OCR output where bounding coordinates are unavailable.
 */
export function extractItemsFromText(bodyLines, defaultTaxRate, numberStyle) {
  const items = [];
  const headerIdx = bodyLines.findIndex((l) => {
    const f = fold(l).toLowerCase();
    return (
      (/(?:ten\s*hang|hang\s*hoa|noi\s*dung|description)/.test(f) &&
        /(?:so\s*luong|quantity|don\s*gia|unit\s*price|thanh\s*tien|amount)/.test(f)) ||
      (/\bstt\b/.test(f) && /(?:thanh\s*tien|amount)/.test(f))
    );
  });

  const scanLines = headerIdx >= 0 ? bodyLines.slice(headerIdx + 1) : bodyLines;
  const headerText =
    headerIdx >= 0
      ? fold(
          [bodyLines[headerIdx - 1] || '', bodyLines[headerIdx], bodyLines[headerIdx + 1] || ''].join(' '),
        ).toLowerCase()
      : '';
  const hasDiscountCol = /chiet\s*khau|discount/.test(headerText);
  const hasTaxCol = /thue\s*suat|tien\s*thue|vat\s*rate|vat\s*amount/.test(headerText);

  for (const line of scanLines) {
    const f = fold(line);
    if (!f) continue;
    if (isColumnAnnotationRow(f)) continue;
    if (headerIdx >= 0 && TABLE_STOP_RE.test(f)) break;
    if (/^(?:\([^)]+\)|chi\s*tiet|don\s*gia\s*truoc|chiet\s*khau|tinh)$/i.test(f.trim())) continue;

    // 7+ columns with discount: STT Desc Unit Qty Price Discount Amount
    const m7Discount = hasDiscountCol
      ? line.match(
          /^(\d{1,3})\s+(.+?)\s+([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9/.-]{0,11})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/u,
        )
      : null;
    if (m7Discount) {
      items.push({
        position: items.length + 1,
        description: m7Discount[2].trim(),
        unit: m7Discount[3].trim(),
        quantity: parseDocNumber(m7Discount[4], numberStyle),
        unitPrice: parseDocNumber(m7Discount[5], numberStyle),
        amount: parseDocNumber(m7Discount[7], numberStyle),
        taxRate: defaultTaxRate,
        taxAmount: '',
      });
      continue;
    }

    // 8 columns with tax rate & tax amount: STT Desc Unit Qty Price Amount TaxRate TaxAmount
    const m8Tax = hasTaxCol
      ? line.match(
          /^(\d{1,3})\s+(.+?)\s+([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9/.-]{0,11})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s+(KKKNT|KCT|\d+(?:[.,]\d+)?%?)\s+([\d.,]+)\s*$/iu,
        )
      : null;
    if (m8Tax) {
      items.push({
        position: items.length + 1,
        description: m8Tax[2].trim(),
        unit: m8Tax[3].trim(),
        quantity: parseDocNumber(m8Tax[4], numberStyle),
        unitPrice: parseDocNumber(m8Tax[5], numberStyle),
        amount: parseDocNumber(m8Tax[6], numberStyle),
        taxRate: m8Tax[7].replace('%', '').trim().toUpperCase(),
        taxAmount: parseDocNumber(m8Tax[8], numberStyle),
      });
      continue;
    }

    // 6 columns with optional item code before description: STT Code Desc Unit Qty Price Amount
    const m7Code = line.match(
      /^(\d{1,3})\s+[A-Z0-9_-]{2,20}\s+(.+?)\s+([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9/.-]{0,11})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/u,
    );
    if (m7Code) {
      items.push({
        position: items.length + 1,
        description: m7Code[2].trim(),
        unit: m7Code[3].trim(),
        quantity: parseDocNumber(m7Code[4], numberStyle),
        unitPrice: parseDocNumber(m7Code[5], numberStyle),
        amount: parseDocNumber(m7Code[6], numberStyle),
        taxRate: defaultTaxRate,
        taxAmount: '',
      });
      continue;
    }

    // Standard 6 columns: STT Desc Unit Qty Price Amount
    const m6 = line.match(
      /^(\d{1,3})\s+(.+?)\s+([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9/.-]{0,11})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/u,
    );
    if (m6) {
      items.push({
        position: items.length + 1,
        description: m6[2].trim(),
        unit: m6[3].trim(),
        quantity: parseDocNumber(m6[4], numberStyle),
        unitPrice: parseDocNumber(m6[5], numberStyle),
        amount: parseDocNumber(m6[6], numberStyle),
        taxRate: defaultTaxRate,
        taxAmount: '',
      });
      continue;
    }

    // 5 columns (no unit): STT Desc Qty Price Amount
    const m5 = line.match(/^(\d{1,3})\s+(.+?)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/u);
    if (m5) {
      items.push({
        position: items.length + 1,
        description: m5[2].trim(),
        unit: '',
        quantity: parseDocNumber(m5[3], numberStyle),
        unitPrice: parseDocNumber(m5[4], numberStyle),
        amount: parseDocNumber(m5[5], numberStyle),
        taxRate: defaultTaxRate,
        taxAmount: '',
      });
      continue;
    }

    // Wrapped continuation description line
    if (
      headerIdx >= 0 &&
      items.length > 0 &&
      !/^\d+\s+/.test(line) &&
      !/[:：]/.test(line) &&
      !/\d[\d.,]{2,}$/.test(line)
    ) {
      items[items.length - 1].description = `${items[items.length - 1].description} ${line.trim()}`
        .replace(/\s+/g, ' ')
        .trim();
    }
  }
  return items;
}
