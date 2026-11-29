import { parseLocalNumber } from '../invoice-data.service.js';

/**
 * Normalizes Vietnamese Unicode text to accent-folded ASCII for structural pattern matching.
 */
export function fold(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Detects whether a document predominantly uses Vietnamese (1.234,56) or English (1,234.56) numbers.
 */
export function detectNumberStyle(text) {
  const plain = String(text || '');
  const hasVnPattern = /\d\.\d{3},\d{1,4}\b/.test(plain);
  const hasEnPattern = /\d,\d{3}(?:,\d{3})*\.\d{1,4}\b/.test(plain);
  if (hasEnPattern && !hasVnPattern) return 'en';
  if (hasVnPattern) return 'vn';
  const commaThousands = (plain.match(/\b\d{1,3},\d{3}\b/g) || []).length;
  const dotThousands = (plain.match(/\b\d{1,3}\.\d{3}\b/g) || []).length;
  if (commaThousands > 0 && dotThousands === 0 && !/\b\d+,\d{1,2}\b/.test(plain)) return 'en';
  return 'vn';
}

const FORMULA_OR_INDEX_TOKEN_RE = /[=*×/+()]|(?:\d|\))\s*x\s*(?:\d|\()/i;

/**
 * Parses a numeric cell or total value while rejecting formula expressions and column annotations.
 */
export function parseDocNumber(value, numberStyle = 'vn') {
  if (value === '' || value == null) return '';
  let raw = String(value).trim();
  if (!raw || /^[.\-_/\\]+$/.test(raw)) return '';
  if (FORMULA_OR_INDEX_TOKEN_RE.test(raw)) return '';
  if (numberStyle === 'en' && /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) {
    raw = raw.replace(/,/g, '');
  }
  return parseLocalNumber(raw);
}

/**
 * Extracts the last valid number token from a text fragment.
 */
export function lastNumber(line, numberStyle = 'vn') {
  const str = String(line || '').trim();
  if (!str) return '';
  const tokens = [...str.matchAll(/\d[\d.,]*/g)].map((m) => m[0]);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    if (/^[.\-]+$/.test(t)) continue;
    const parsed = parseDocNumber(t, numberStyle);
    if (parsed !== '') return parsed;
  }
  return '';
}

/**
 * Groups PDF.js text runs into sorted visual rows preserving horizontal span coordinates and column gaps.
 */
export function buildLayoutLines(textItems) {
  const valid = (textItems || []).filter((x) => x.str?.trim() && Math.abs(x.transform[1]) < 1);
  if (!valid.length) return [];

  const heights = valid
    .map((it) => Math.abs(it.height || it.transform?.[3] || 0))
    .filter((h) => h >= 4 && h <= 30)
    .sort((a, b) => a - b);
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 10;
  const yTol = Math.max(3.0, Math.min(5.0, medianH * 0.42));

  const rows = [];
  const sorted = [...valid].sort(
    (a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4],
  );

  for (const it of sorted) {
    const y = it.transform[5];
    const h = Math.abs(it.height || it.transform?.[3] || medianH);
    let row = rows.find((r) => Math.abs(r.y - y) <= yTol);
    if (!row) {
      row = { y, spans: [] };
      rows.push(row);
    }
    const width = Math.max(it.width || it.str.length * 4.5, 4);
    const x = it.transform[4];
    row.spans.push({
      str: it.str.trim(),
      x,
      width,
      xEnd: x + width,
      y,
      height: h,
    });
  }

  for (const row of rows) {
    row.spans.sort((a, b) => a.x - b.x);
    const merged = [];
    for (const span of row.spans) {
      const prev = merged.at(-1);
      if (prev && span.x - prev.xEnd <= 5.5) {
        prev.str = `${prev.str} ${span.str}`.replace(/\s+/g, ' ').trim();
        prev.xEnd = Math.max(prev.xEnd, span.xEnd);
        prev.width = prev.xEnd - prev.x;
        prev.height = Math.max(prev.height, span.height);
      } else {
        merged.push({ ...span });
      }
    }
    row.spans = merged;
    row.items = merged;
    row.text = merged.map((m) => m.str).join('  ');
  }

  return rows.sort((a, b) => b.y - a.y);
}
