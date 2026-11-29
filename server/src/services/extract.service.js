import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { config } from '../config/env.js';
import { parseLocalNumber } from './invoice-data.service.js';
import { AppError } from '../lib/errors.js';
const fold = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
const empty = () => ({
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
  taxRate: '',
  taxAmount: '',
  total: '',
  items: [],
});
export function extractText(text) {
  const data = empty(),
    lines = text
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
    plain = fold(text);
  const taxes = [
    ...plain.matchAll(
      /(?:Ma\s*so\s*thue|Tax\s*code)\s*(?:\([^)]*\))?\s*[:：]\s*(\d{10}(?:-?\d{3})?)/gi,
    ),
  ];
  data.sellerTaxCode = taxes[0]?.[1] || '';
  data.buyerTaxCode = taxes[1]?.[1] || '';
  const buyerStart = lines.findIndex((l) =>
    /ho ten nguoi mua|ten don vi:|ten don vi\s*\(/i.test(fold(l)),
  );
  const sellerEnd = buyerStart >= 0 ? buyerStart : Math.min(lines.length, 14);
  const sellerLines = lines.slice(0, sellerEnd),
    buyerLines = lines.slice(sellerEnd);
  const getAfter = (arr, re) => {
    const l = arr.find((x) => re.test(fold(x)));
    return l ? l.slice(l.indexOf(':') + 1).trim() : '';
  };
  data.sellerName =
    getAfter(sellerLines, /don vi (?:ban hang|ban)|(?:issued)\)/i) ||
    sellerLines.find((x) => /cong ty|doanh nghiep|ho kinh doanh/i.test(fold(x))) ||
    '';
  data.sellerName = data.sellerName.replace(/^.*?:\s*/, '');
  data.buyerName = getAfter(buyerLines, /ten don vi|company name/i);
  data.sellerAddress = getAfter(sellerLines, /dia chi|address/i);
  data.buyerAddress = getAfter(buyerLines, /dia chi|address/i);
  const sym = plain.match(/Ky hieu\s*(?:\([^)]*\))?\s*:\s*(1?[CK][A-Z0-9]{5})/i);
  data.symbol = sym?.[1]?.toUpperCase() || '';
  data.number = plain.match(/(?:^|\s)So\s*(?:\([^)]*\))?\s*:\s*(\d{1,8})/im)?.[1] || '';
  const dt =
    plain.match(
      /Ngay\s*(?:\([^)]*\))?\s*(\d{1,2})\s*thang\s*(?:\([^)]*\))?\s*(\d{1,2})\s*nam\s*(?:\([^)]*\))?\s*(\d{4})/i,
    ) || plain.match(/Ngay\s*:?\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})/i);
  if (dt) data.date = `${dt[3]}-${dt[2].padStart(2, '0')}-${dt[1].padStart(2, '0')}`;
  const lastNumber = (l) => [...l.matchAll(/\d[\d.,]*/g)].at(-1)?.[0] || '';
  const totalLine = lines.find((l) => /tong(?: cong)?\s*(?:tien)?\s*thanh toan/i.test(fold(l)));
  const subtotalLine = lines.find((l) => /cong tien hang|total amount/i.test(fold(l)));
  const taxLine = lines.find((l) => /tien thue (?:GTGT|VAT)|VAT Amount/i.test(fold(l)));
  data.total = parseLocalNumber(lastNumber(totalLine || ''));
  data.subtotal = parseLocalNumber(lastNumber(subtotalLine || ''));
  data.taxAmount = parseLocalNumber(lastNumber(taxLine || ''));
  const rate = plain.match(
    /Thue suat(?:\s*GTGT)?\s*(?:\([^)]*\))?\s*:\s*(KKKNT|KCT|\d+(?:[.,]\d+)?\s*%)/i,
  );
  data.taxRate = rate ? rate[1].replace('%', '').trim().toUpperCase() : '';
  if (['KKKNT', 'KCT'].includes(data.taxRate) && !data.taxAmount) data.taxAmount = '0';
  data.paymentMethod = getAfter(lines, /hinh thuc thanh toan|payment method/i).split(
    /\s{2,}(?:Số tài khoản|Account No)/i,
  )[0];
  for (const l of lines) {
    const match = l.match(
      /^(\d{1,3})\s+(.+?)\s+([A-Za-zÀ-ỹ]{1,10})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/u,
    );
    if (match)
      data.items.push({
        position: data.items.length + 1,
        description: match[2].trim(),
        unit: match[3],
        quantity: parseLocalNumber(match[4]),
        unitPrice: parseLocalNumber(match[5]),
        amount: parseLocalNumber(match[6]),
        taxRate: data.taxRate,
        taxAmount: '',
      });
  }
  return data;
}
export function extractXML(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || XMLValidator.validate(text) !== true)
    throw new AppError(
      'XML không hợp lệ hoặc có khai báo thực thể không được hỗ trợ.',
      'XML_INVALID',
    );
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
    const val = xmlNum(it?.STCKhau);
    return val ? acc + Number(val) : acc;
  }, 0);
  const discountAmount =
    xmlNum(p.TTCKTMai) || xmlNum(p.TTCK) || (itemDiscountSum > 0 ? String(itemDiscountSum) : '');
  const feeList = p.DSLPhi?.LPhi ? (Array.isArray(p.DSLPhi.LPhi) ? p.DSLPhi.LPhi : [p.DSLPhi.LPhi]) : [];
  const itemFeeSum = feeList.reduce((acc, fee) => {
    const val = xmlNum(fee?.TPhi);
    return val ? acc + Number(val) : acc;
  }, 0);
  const feeAmount = xmlNum(p.TTPhi) || xmlNum(p.TPhi) || (itemFeeSum > 0 ? String(itemFeeSum) : '');
  const hasSignatureNode = /<(?:[a-z0-9_]+:)?Signature\b/i.test(text);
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
      },
      digitalSignatureVerified: false,
      notes: ['XML chỉ được đọc cấu trúc; chưa xác minh chữ ký số.'],
    },
  };
}
async function ocrImage(bytes) {
  const { createWorker } = await import('tesseract.js');
  const langPath = resolve(config.storage, 'ocr-models');
  const { access } = await import('node:fs/promises');
  try {
    for (const lang of config.ocrLang.split('+'))
      // config.ocrLang là ngôn ngữ nhận dạng mặc định là 'vie+eng', có thể mở rộng thêm các ngôn ngữ khác.
      await access(resolve(langPath, lang + '.traineddata.gz'));
  } catch {
    throw new AppError(
      'Chưa có dữ liệu OCR. Chạy npm run ocr:prepare rồi xử lý lại tài liệu.',
      'OCR_NOT_CONFIGURED',
      503,
    );
  }
  const worker = await createWorker(config.ocrLang, 1, {
    // Khởi tạo bộ máy OCR Tesseract.js
    langPath, //Thư mục chứa dữ liệu ngôn ngữ
    cachePath: langPath,
    logger: () => {},
  });
  try {
    const { data } = await worker.recognize(bytes); // thực hiện nhận dạng chữ trong ảnh
    return { text: data.text, confidence: data.confidence };
  } finally {
    await worker.terminate();
  }
}
export async function extractDocument(path, mime) {
  const buffer = await readFile(path);
  if (mime === 'application/xml') {
    const raw = buffer.toString('utf8');
    return { ...extractXML(raw), rawText: raw, method: 'xml' };
  }
  if (mime.startsWith('image/')) {
    const result = await ocrImage(buffer);
    return {
      data: extractText(result.text),
      rawText: result.text,
      method: 'ocr',
      metadata: {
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
    const texts = [],
      methods = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        content = await page.getTextContent();
      const items = content.items.filter((x) => x.str?.trim() && Math.abs(x.transform[1]) < 1);
      if (items.reduce((n, x) => n + x.str.length, 0) >= 80) {
        const lines = [];
        for (const it of items.sort(
          (a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4],
        )) {
          let l = lines.find((x) => Math.abs(x.y - it.transform[5]) < 3);
          if (!l) {
            l = { y: it.transform[5], items: [] };
            lines.push(l);
          }
          l.items.push(it);
        }
        texts.push(
          lines
            .sort((a, b) => b.y - a.y)
            .map((l) =>
              l.items
                .sort((a, b) => a.transform[4] - b.transform[4])
                .map((x) => x.str)
                .join('  '),
            )
            .join('\n'),
        );
        methods.push('pdf_text');
      } else {
        const { createCanvas } = await import('@napi-rs/canvas');
        const viewport = page.getViewport({ scale: 1.8 });
        if (viewport.width * viewport.height > 24_000_000)
          throw new AppError('Trang PDF quá lớn để OCR.', 'PDF_DIMENSIONS');
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const result = await ocrImage(canvas.toBuffer('image/png'));
        texts.push(result.text);
        methods.push('ocr');
      }
    }
    const rawText = texts.join('\n');
    return {
      data: extractText(rawText),
      rawText,
      method: methods.every((x) => x === 'pdf_text')
        ? 'pdf_text'
        : methods.every((x) => x === 'ocr')
          ? 'ocr'
          : 'mixed',
      metadata: {
        pageCount: doc.numPages,
        pageMethods: methods,
        notes: ['Dữ liệu trích xuất cần được người dùng đối chiếu với bản gốc.'],
      },
    };
  } finally {
    await doc.destroy();
  }
}
