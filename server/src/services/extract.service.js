import { verifyXmlSignatures } from './xml-signature.service.js';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import Decimal from 'decimal.js';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { config, root } from '../config/env.js';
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

async function ocrImage(bytes) {
  const { createWorker } = await import('tesseract.js');
  const baseStorage = process.env.STORAGE_DIR
    ? resolve(root, process.env.STORAGE_DIR)
    : config.storage;
  const langPath = resolve(baseStorage, 'ocr-models');
  const { access } = await import('node:fs/promises');
  try {
    for (const lang of config.ocrLang.split('+'))
      await access(resolve(langPath, lang + '.traineddata.gz'));
  } catch {
    throw new AppError(
      'Chưa có dữ liệu OCR. Chạy npm run ocr:prepare rồi xử lý lại tài liệu.',
      'OCR_NOT_CONFIGURED',
      503,
    );
  }
  const worker = await createWorker(config.ocrLang, 1, {
    langPath,
    cachePath: langPath,
    logger: () => {},
  });
  try {
    const { data } = await worker.recognize(bytes);
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}

async function renderPagePng(page, { scale = 2.0, region = 'full' } = {}) {
  const { createCanvas } = await import('@napi-rs/canvas');
  let viewport = page.getViewport({ scale });
  if (viewport.width * viewport.height > 24_000_000) {
    const ratio = Math.sqrt(24_000_000 / (viewport.width * viewport.height));
    viewport = page.getViewport({ scale: Math.max(1.0, scale * ratio) });
  }
  const fullW = Math.ceil(viewport.width);
  const fullH = Math.ceil(viewport.height);
  if (fullW * fullH > 24_000_000) {
    throw new AppError('Trang PDF quá lớn để OCR.', 'PDF_DIMENSIONS');
  }
  const fullCanvas = createCanvas(fullW, fullH);
  await page.render({ canvasContext: fullCanvas.getContext('2d'), viewport }).promise;

  if (region === 'full') return fullCanvas.toBuffer('image/png');
  const cropH = Math.max(1, Math.ceil(fullH * 0.52));
  const yStart = region === 'bottom' ? Math.max(0, fullH - cropH) : 0;
  const cropCanvas = createCanvas(fullW, cropH);
  cropCanvas.getContext('2d').drawImage(fullCanvas, 0, yStart, fullW, cropH, 0, 0, fullW, cropH);
  return cropCanvas.toBuffer('image/png');
}

function mergeMissingFromOcr(primary, ocrData) {
  const filledFields = [];
  const mergeKeys = [
    'sellerTaxCode',
    'sellerName',
    'sellerAddress',
    'buyerTaxCode',
    'buyerName',
    'buyerAddress',
    'symbol',
    'number',
    'date',
    'paymentMethod',
    'subtotal',
    'discountAmount',
    'taxRate',
    'taxAmount',
    'total',
  ];
  for (const key of mergeKeys) {
    if (!primary[key] && ocrData[key]) {
      primary[key] = ocrData[key];
      filledFields.push(key);
    }
  }
  if (!primary.items.length && ocrData.items.length) {
    primary.items = ocrData.items;
    filledFields.push('items');
  }
  return filledFields;
}

export async function extractDocument(path, mime, options = {}) {
  const runOcr = typeof options.ocrFn === 'function' ? options.ocrFn : ocrImage;
  const buffer = await readFile(path);
  if (mime === 'application/xml') {
    const raw = buffer.toString('utf8');
    return { ...extractXML(raw), rawText: raw, method: 'xml' };
  }
  if (mime.startsWith('image/')) {
    const result = await runOcr(buffer);
    const data = extractText(result.text);
    return {
      data,
      rawText: result.text,
      method: 'ocr',
      metadata: {
        invoiceType: data.invoiceType,
        confidence: result.confidence,
        notes: ['OCR có thể nhận dạng sai; cần kiểm tra với tài liệu gốc.'],
      },
    };
  }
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
        const png = await renderPagePng(page, { scale: 1.8, region: 'full' });
        const result = await runOcr(png);
        texts.push(result.text);
        methods.push('ocr');
      }
    }

    let rawText = texts.join('\n');
    const data = extractText(rawText, { layoutPagesRows });

    // Confidence-based targeted OCR fallback when pdf_text pages miss critical fields or items
    const confidence = evaluateExtractionConfidence(data, methods);
    const { missingCritical, shouldFallbackOcr } = confidence;

    let ocrFallbackUsed = false;
    let ocrFallbackFields = [];
    const notes = ['Dữ liệu trích xuất cần được người dùng đối chiếu với bản gốc.'];

    if (shouldFallbackOcr) {
      try {
        const missingOnlyTotals =
          !data.total &&
          ['sellerTaxCode', 'symbol', 'number', 'date'].every((k) => Boolean(data[k]));
        const missingOnlyHeader =
          Boolean(data.total) && data.items.length > 0 && missingCritical.length > 0;
        const targets = [];

        if (missingOnlyTotals) {
          targets.push({ pageNum: doc.numPages, region: 'bottom' });
        } else if (missingOnlyHeader) {
          targets.push({ pageNum: 1, region: 'top' });
        } else {
          targets.push({ pageNum: 1, region: 'full' });
          if (doc.numPages > 1 && !data.total) {
            targets.push({ pageNum: doc.numPages, region: 'bottom' });
          }
        }

        const ocrTexts = [];
        for (const t of targets) {
          const page = await doc.getPage(t.pageNum);
          const png = await renderPagePng(page, { scale: 2.0, region: t.region });
          const ocrRes = await runOcr(png);
          if (ocrRes.text?.trim()) ocrTexts.push(ocrRes.text);
        }

        if (ocrTexts.length) {
          const ocrJoined = ocrTexts.join('\n');
          const ocrData = extractText(ocrJoined);
          ocrFallbackFields = mergeMissingFromOcr(data, ocrData);
          if (ocrFallbackFields.length) {
            ocrFallbackUsed = true;
            rawText = `${rawText}\n[OCR_FALLBACK]\n${ocrJoined}`.trim();
            notes.push(
              `Đã bổ sung trường còn thiếu bằng OCR có mục tiêu (${ocrFallbackFields.join(', ')}).`,
            );
          }
        }
      } catch (e) {
        if (e instanceof AppError && e.code === 'OCR_NOT_CONFIGURED') {
          notes.push('Chưa cấu hình dữ liệu OCR nên chưa thể chạy OCR bổ sung.');
        } else {
          notes.push('OCR bổ sung gặp lỗi; giữ nguyên dữ liệu trích xuất văn bản.');
        }
      }
    }

    const effectiveMethod =
      ocrFallbackUsed || (methods.includes('pdf_text') && methods.includes('ocr'))
        ? 'mixed'
        : methods.every((x) => x === 'ocr')
          ? 'ocr'
          : 'pdf_text';

    return {
      data,
      rawText,
      method: effectiveMethod,
      metadata: {
        invoiceType: data.invoiceType,
        pageCount: doc.numPages,
        pageMethods: methods,
        ocrFallbackUsed,
        ocrFallbackFields,
        notes,
      },
    };
  } finally {
    await doc.destroy();
  }
}
