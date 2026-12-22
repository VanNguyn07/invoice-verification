import { extractWithGemini, ITEM_FIELDS } from './gemini-extraction.service.js';
import { verifyXmlSignatures } from './xml-signature.service.js';
import { readFile } from 'node:fs/promises';
import Decimal from 'decimal.js';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { config } from '../config/env.js';
import { detectInvoiceType } from './invoice-data.service.js';
import { AppError } from '../lib/errors.js';
import { fold, detectNumberStyle, buildLayoutLines } from './pdf-extraction/layout.js';
import { segmentDocument } from './pdf-extraction/sections.js';
import {
  extractTemplateAndSymbol,
  extractInvoiceNumber,
  extractInvoiceDate,
  extractSellerFields,
  extractBuyerFields,
  extractPaymentAndTotals,
} from './pdf-extraction/fields.js';
import { extractItemsFromLayout, extractItemsFromText } from './pdf-extraction/table.js';
import { evaluateExtractionConfidence } from './pdf-extraction/confidence.js';

const empty = () => ({
  invoiceType: '',
  sellerTaxCode: '',
  sellerName: '',
  sellerAddress: '',
  buyerTaxCode: '',
  buyerName: '',
  buyerAddress: '',
  symbol: '',
  number: '',
  date: '',
  paymentMethod: '',
  currency: 'VND',
  subtotal: '',
  discountAmount: '',
  taxRate: '',
  taxAmount: '',
  total: '',
  items: [],
});

export function extractText(text, options = {}) {
  const data = empty();
  const allLines = String(text || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const numberStyle = detectNumberStyle(text);
  const { bodyLines, preTableLines, postTableLines, sellerLines, buyerLines } =
    segmentDocument(allLines);

  const { symbol } = extractTemplateAndSymbol(preTableLines.length ? preTableLines : bodyLines);
  data.symbol = symbol;
  data.number = extractInvoiceNumber(preTableLines.length ? preTableLines : bodyLines);
  data.date = extractInvoiceDate(preTableLines, bodyLines, allLines);

  const seller = extractSellerFields(sellerLines, allLines);
  const buyer = extractBuyerFields(buyerLines);
  data.sellerTaxCode = seller.sellerTaxCode;
  data.sellerName = seller.sellerName;
  data.sellerAddress = seller.sellerAddress;
  data.buyerTaxCode = buyer.buyerTaxCode;
  data.buyerName = buyer.buyerName;
  data.buyerAddress = buyer.buyerAddress;

  // Fallback for unstructured compact text where buyer header was absent
  if (!data.sellerTaxCode) {
    const plainBody = fold(bodyLines.join('\n'));
    const fallbackTaxes = [
      ...plainBody.matchAll(
        /(?:Ma\s*so\s*thue|MST|Can\s*cuoc\s*cong\s*dan|CCCD|Tax\s*code)\s*(?:\([^)]*\))?\s*[:：]\s*([0-9][0-9\s-]{8,19}[0-9])/gi,
      ),
    ]
      .map((m) => m[1].replace(/\s+/g, ''))
      .filter((v) => /^(?:\d{10}(?:-?\d{3})?|\d{12})$/.test(v));
    data.sellerTaxCode = fallbackTaxes[0] || '';
    if (!data.buyerTaxCode && fallbackTaxes[1]) data.buyerTaxCode = fallbackTaxes[1];
  }

  const paymentTotals = extractPaymentAndTotals(
    preTableLines,
    postTableLines,
    bodyLines,
    numberStyle,
  );
  data.paymentMethod = paymentTotals.paymentMethod;
  data.currency = paymentTotals.currency;
  data.taxRate = paymentTotals.taxRate;
  data.subtotal = paymentTotals.subtotal;
  data.discountAmount = paymentTotals.discountAmount;
  data.taxAmount = paymentTotals.taxAmount;
  data.total = paymentTotals.total;

  const typeInfo = detectInvoiceType(data, bodyLines.join('\n'));
  data.invoiceType = typeInfo.type;

  if (!typeInfo.isSales && ['KKKNT', 'KCT', '0'].includes(data.taxRate) && !data.taxAmount) {
    data.taxAmount = '0';
  }

  const layoutItems = Array.isArray(options.layoutPagesRows)
    ? extractItemsFromLayout(options.layoutPagesRows, data.taxRate, numberStyle)
    : [];
  data.items = layoutItems.length
    ? layoutItems
    : extractItemsFromText(bodyLines, data.taxRate, numberStyle);

  const distinctRates = [...new Set(data.items.map((x) => x.taxRate).filter(Boolean))];
  if (!data.taxRate && distinctRates.length === 1) {
    data.taxRate = distinctRates[0];
  } else if (distinctRates.length > 1) {
    data.taxRate = 'MIXED';
  }

  return data;
}

export function extractXML(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || XMLValidator.validate(text) !== true)
    throw new AppError(
      'XML không hợp lệ hoặc có khai báo thực thể không được hỗ trợ.',
      'XML_INVALID',
    );
  const signatureVerification = verifyXmlSignatures(text);
  const tree = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  }).parse(text);
  const find = (o, key) => {
    if (!o || typeof o !== 'object') return null;
    if (o[key]) return o[key];
    for (const v of Object.values(o)) {
      if (v && typeof v === 'object') {
        const r = find(v, key);
        if (r) return r;
      }
    }
    return null;
  };
  const dl = find(tree, 'DLHDon');
  if (!dl?.TTChung || !dl?.NDHDon)
    throw new AppError(
      'Chưa hỗ trợ cấu trúc XML này. Cần XML có DLHDon, TTChung và NDHDon.',
      'XML_UNSUPPORTED',
    );
  const t = dl.TTChung,
    n = dl.NDHDon,
    p = n.TToan || {},
    data = empty();
  const xmlText = (v, maxLength = 200) => (typeof v === 'string' ? v.slice(0, maxLength) : '');
  const xmlNum = (v) => (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v) ? v : '');
  const positiveXmlNum = (v) => {
    const s = xmlNum(v);
    if (!s) return '';
    try {
      return new Decimal(s).gt(0) ? s : '';
    } catch {
      return '';
    }
  };

  Object.assign(data, {
    sellerTaxCode: n.NBan?.MST || '',
    sellerName: n.NBan?.Ten || '',
    sellerAddress: n.NBan?.DChi || '',
    buyerTaxCode: n.NMua?.MST || '',
    buyerName: n.NMua?.Ten || '',
    buyerAddress: n.NMua?.DChi || '',
    symbol: t.KHHDon || '',
    number: t.SHDon || '',
    date: (t.NLap || '').slice(0, 10),
    paymentMethod: t.HTTToan || '',
    currency: t.DVTTe || 'VND',
    subtotal: xmlNum(p.TgTCThue),
    taxAmount: xmlNum(p.TgTThue),
    total: xmlNum(p.TgTTTBSo),
  });
  const raw = n.DSHHDVu?.HHDVu;
  const items = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
  data.items = items.map((x, i) => ({
    position: i + 1,
    description: x.THHDVu || '',
    unit: x.DVTinh || '',
    quantity: xmlNum(x.SLuong),
    unitPrice: xmlNum(x.DGia),
    amount: xmlNum(x.ThTien),
    taxRate: String(x.TSuat || '').replace('%', ''),
    taxAmount: xmlNum(x.TThue),
  }));
  const rates = [...new Set(data.items.map((x) => x.taxRate).filter(Boolean))];
  data.taxRate = rates.length === 1 ? rates[0] : rates.length > 1 ? 'MIXED' : '';
  const mccqt = find(tree, 'MCCQT');
  const taxAuthorityCode = typeof mccqt === 'string' ? mccqt.slice(0, 64) : '';
  const itemDiscountSum = items.reduce((acc, it) => {
    const val = positiveXmlNum(it?.STCKhau);
    return val ? acc + Number(val) : acc;
  }, 0);
  const discountAmount =
    positiveXmlNum(p.TTCKTMai) ||
    positiveXmlNum(p.TTCK) ||
    (itemDiscountSum > 0 ? String(itemDiscountSum) : '');
  data.discountAmount = discountAmount;
  const feeList = p.DSLPhi?.LPhi
    ? Array.isArray(p.DSLPhi.LPhi)
      ? p.DSLPhi.LPhi
      : [p.DSLPhi.LPhi]
    : [];
  const itemFeeSum = feeList.reduce((acc, fee) => {
    const val = positiveXmlNum(fee?.TPhi);
    return val ? acc + Number(val) : acc;
  }, 0);
  const feeAmount =
    positiveXmlNum(p.TTPhi) || positiveXmlNum(p.TPhi) || (itemFeeSum > 0 ? String(itemFeeSum) : '');
  const hasSignatureNode = /<(?:[a-z0-9_]+:)?Signature\b/i.test(text);

  data.invoiceType = detectInvoiceType(
    {
      ...data,
      symbol: t.KHMSHDon ? `${String(t.KHMSHDon).trim()}${data.symbol}` : data.symbol,
      invoiceTitle: xmlText(t.THDon, 200),
    },
    `${xmlText(t.THDon, 200)} ${taxAuthorityCode}`,
  ).type;

  return {
    data,
    metadata: {
      xmlPreview: {
        formNumber: xmlText(t.KHMSHDon, 32),
        sellerPhone: xmlText(n.NBan?.SDThoai, 64),
        sellerAccount: xmlText(n.NBan?.STKNHang, 64),
        sellerBank: xmlText(n.NBan?.TNHang),
        buyerContact: xmlText(n.NMua?.HVTNMHang),
        buyerAccount: xmlText(n.NMua?.STKNHang, 64),
        buyerBank: xmlText(n.NMua?.TNHang),
        totalInWords: xmlText(p.TgTTTBChu, 1000),
      },
      xmlExtras: {
        formNumber: xmlText(t.KHMSHDon, 32),
        invoiceTitle: xmlText(t.THDon, 200),
        taxAuthorityCode,
        discountAmount,
        feeAmount,
        hasSignatureNode,
        signatureVerification,
      },
      digitalSignatureVerified: false,
      signatureVerification,
      notes: [
        'Đã kiểm tra toàn vẹn chữ ký XML; độ tin cậy chứng thư và thu hồi chưa được xác minh.',
      ],
    },
  };
}

export async function extractDocument(path, mime, options = {}) {
  const buffer = await readFile(path);
  const runAi = typeof options.geminiFn === 'function' ? options.geminiFn : extractWithGemini;
  const ai = (mimeType) => {
    if (!config.gemini.enabled || !config.gemini.apiKey)
      throw new AppError(
        'Chưa cấu hình Gemini ở máy chủ để đọc tài liệu này.',
        'AI_NOT_CONFIGURED',
        503,
      );
    if (options.cloudAiAuthorized !== true)
      throw new AppError(
        'Cần cho phép gửi tệp hóa đơn này tới Gemini trước khi trích xuất.',
        'AI_CONSENT_REQUIRED',
        403,
      );
    return runAi(buffer, mimeType, { authorized: true });
  };
  if (mime === 'application/xml') {
    const raw = buffer.toString('utf8');
    return { ...extractXML(raw), rawText: raw, method: 'xml' };
  }
  if (mime.startsWith('image/')) return ai(mime);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    stopAtErrors: true,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages > config.maxPages)
      throw new AppError(
        `PDF vượt quá ${config.maxPages} trang. Hãy tách tài liệu trước khi tải.`,
        'PDF_PAGE_LIMIT',
      );
    const texts = [];
    const methods = [];
    const layoutPagesRows = [];

    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const items = content.items.filter((x) => x.str?.trim() && Math.abs(x.transform[1]) < 1);
      if (items.reduce((n, x) => n + x.str.length, 0) >= 80) {
        const rows = buildLayoutLines(items);
        layoutPagesRows.push(rows);
        texts.push(rows.map((r) => r.text).join('\n'));
        methods.push('pdf_text');
      } else {
        // Original scanned PDFs go directly to Gemini, never through implicit OCR.
        methods.push('scanned');
        texts.push('');
      }
    }

    let rawText = texts.join('\n');
    const data = extractText(rawText, { layoutPagesRows });

    // Gemini is needed only for scans or missing critical PDF text fields/items.
    const confidence = evaluateExtractionConfidence(data, methods);
    const { missingCritical } = confidence;

    if (methods.includes('scanned')) {
      const result = await ai('application/pdf');
      return {
        ...result,
        rawText,
        metadata: {
          ...result.metadata,
          mode: 'direct_pdf',
          pageCount: doc.numPages,
          pdfTextData: structuredClone(data),
          pageMethods: methods,
        },
      };
    }
    if (missingCritical.length > 0 || confidence.missingItemsDespiteTotal) {
      const pdfTextData = structuredClone(data);
      try {
        const result = await ai('application/pdf');
        const sources = Object.fromEntries(
          Object.keys(data)
            .filter((key) => key !== 'items')
            .map((key) => [key, data[key] ? 'pdf_text' : 'unreadable']),
        );
        const conflicts = [];
        const differs = (field, a, b) => {
          if (
            [
              'subtotal',
              'discountAmount',
              'taxAmount',
              'total',
              'quantity',
              'unitPrice',
              'amount',
            ].includes(field)
          ) {
            try {
              return !new Decimal(a).eq(b);
            } catch {
              /* Compare unreadable values as text. */
            }
          }
          return (
            String(a ?? '')
              .normalize('NFC')
              .replace(/\s+/g, ' ')
              .trim() !==
            String(b ?? '')
              .normalize('NFC')
              .replace(/\s+/g, ' ')
              .trim()
          );
        };
        const supplied = new Set();
        for (const key of Object.keys(data).filter((key) => key !== 'items')) {
          if (!data[key] && result.data[key]) {
            data[key] = result.data[key];
            sources[key] = 'gemini';
            supplied.add(key);
          } else if (data[key] && result.data[key] && differs(key, data[key], result.data[key]))
            conflicts.push({ field: key, code: 'AI_SOURCE_CONFLICT' });
        }
        if (!data.items.length && result.data.items.length) {
          data.items = result.data.items;
          sources.items = 'gemini';
          supplied.add('items');
        } else {
          sources.items = data.items.length ? 'pdf_text' : 'unreadable';
          if (data.items.length && data.items.length !== result.data.items.length)
            conflicts.push({ field: 'items', code: 'AI_SOURCE_CONFLICT' });
          data.items.forEach((item, index) => {
            if (!result.data.items[index]) return;
            for (const field of ITEM_FIELDS)
              if (differs(field, item[field], result.data.items[index][field]))
                conflicts.push({ field: `items.${index}.${field}`, code: 'AI_SOURCE_CONFLICT' });
          });
        }
        const reviewFields = (result.metadata.reviewFields || []).filter((finding) => {
          const key = finding.field.split('.')[0];
          return supplied.has(key) || !(key === 'items' ? data.items.length : data[key]);
        });
        const fieldSources = { ...result.metadata.fieldSources, ...sources };
        if (sources.items === 'pdf_text') {
          for (const key of Object.keys(fieldSources))
            if (key.startsWith('items.')) delete fieldSources[key];
          data.items.forEach((item, index) => {
            for (const field of ITEM_FIELDS)
              fieldSources[`items.${index}.${field}`] = item[field] ? 'pdf_text' : 'unreadable';
          });
        }
        return {
          data,
          rawText,
          method: 'pdf_text_gemini',
          metadata: {
            ...result.metadata,
            source: 'pdf_text+gemini',
            mode: 'fallback',
            pageCount: doc.numPages,
            pdfTextData,
            fieldSources,
            reviewFields: [...reviewFields, ...conflicts],
          },
        };
      } catch (error) {
        // Consent must reach the UI so it can resume this same document automatically.
        if (error instanceof AppError && error.code === 'AI_CONSENT_REQUIRED') throw error;
        // Keep genuine PDF text on provider/configuration failure; never fall back to OCR.
        return {
          data,
          rawText,
          method: 'pdf_text',
          metadata: {
            source: 'pdf_text',
            pageCount: doc.numPages,
            pdfTextData,
            aiFailure: { code: error instanceof AppError ? error.code : 'AI_UNAVAILABLE' },
            reviewFields: missingCritical.map((field) => ({
              field,
              code: 'AI_FALLBACK_UNAVAILABLE',
            })),
            notes: [
              'Chưa bổ sung được trường còn thiếu bằng AI; vui lòng kiểm tra và nhập thủ công.',
            ],
          },
        };
      }
    }

    return {
      data,
      rawText,
      method: 'pdf_text',
      metadata: {
        invoiceType: data.invoiceType,
        pageCount: doc.numPages,
        pageMethods: methods,
        ocrFallbackUsed: false,
        ocrFallbackFields: [],
        notes: ['Dữ liệu trích xuất cần được người dùng đối chiếu với bản gốc.'],
      },
    };
  } finally {
    await doc.destroy();
  }
}
