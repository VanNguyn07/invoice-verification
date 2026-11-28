import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import {
  createUpstreamClient,
  loadCaptcha,
  summarizeInvoiceRejection,
  upstreamError,
  URLS,
} from '../server/src/providers.js';
import { SessionStore } from '../server/src/sessions.js';

const ENDPOINTS = {
  standard: 'https://hoadondientu.gdt.gov.vn/api/query/guest-invoices/validate-xml',
  sco: 'https://hoadondientu.gdt.gov.vn/api/sco-query/guest-invoices/validate-xml',
};

function findNode(obj, key) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj[key]) return obj[key];
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      const found = findNode(val, key);
      if (found) return found;
    }
  }
  return null;
}

function toVietnamUtcJson(nlap) {
  const raw = String(nlap || '').trim();
  if (!raw) return undefined;
  const isoInput = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${raw}T00:00:00+07:00`
    : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      ? raw
      : `${raw}+07:00`;
  const parsed = new Date(isoInput);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toJSON();
}

export function extractValidateXmlRequest(xmlText) {
  if (!xmlText || /<!DOCTYPE|<!ENTITY/i.test(xmlText) || XMLValidator.validate(xmlText) !== true) {
    throw new Error('XML không hợp lệ hoặc chứa khai báo <!DOCTYPE>/<!ENTITY> bị từ chối.');
  }

  const startTag = '<HDon';
  const endTag = '</HDon>';
  const startIdx = xmlText.indexOf(startTag);
  const endIdx = startIdx >= 0 ? xmlText.indexOf(endTag, startIdx + startTag.length) : -1;
  const hdonXml = startIdx >= 0 && endIdx >= 0 ? xmlText.slice(startIdx, endIdx + endTag.length) : xmlText.trim();

  const parsed = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  }).parse(hdonXml);

  const dl = findNode(parsed, 'DLHDon');
  if (!dl?.TTChung || !dl?.NDHDon) {
    throw new Error('Không tìm thấy cấu trúc DLHDon / TTChung / NDHDon trong tệp XML.');
  }

  const tt = dl.TTChung;
  const nd = dl.NDHDon;
  const ttoan = nd.TToan || {};

  const khhdon = String(tt.KHHDon || '').trim();
  const isScoInvoice = /^.{3}M/.test(khhdon);
  const endpoint = isScoInvoice ? ENDPOINTS.sco : ENDPOINTS.standard;

  const xmlBase64 = Buffer.from(hdonXml, 'utf8').toString('base64');
  const khmshdonRaw = tt.KHMSHDon != null ? String(tt.KHMSHDon).trim() : '';
  const khmshdon = khmshdonRaw !== '' && /^\d+$/.test(khmshdonRaw) ? Number(khmshdonRaw) : undefined;

  const payload = {
    xml: xmlBase64,
    nbmst: String(nd.NBan?.MST || '').trim(),
    khhdon,
    shdon: String(tt.SHDon || '').trim(),
    tgtttbso: ttoan.TgTTTBSo != null ? String(ttoan.TgTTTBSo).trim() : undefined,
    tdlap: toVietnamUtcJson(tt.NLap),
  };
  if (khmshdon !== undefined) payload.khmshdon = khmshdon;
  if (nd.NMua?.MST) payload.nmmst = String(nd.NMua.MST).trim();
  if (ttoan.TgTThue != null && String(ttoan.TgTThue).trim() !== '') {
    payload.tgtthue = String(ttoan.TgTThue).trim();
  }

  return {
    endpoint,
    invoiceChannel: isScoInvoice ? 'sco-query (máy tính tiền)' : 'query (hóa đơn chuẩn)',
    xmlBytes: Buffer.byteLength(hdonXml, 'utf8'),
    xmlBase64Length: xmlBase64.length,
    payload,
    suppliedFromXml: {
      nbmst: payload.nbmst,
      khmshdon: payload.khmshdon ?? null,
      khhdon: payload.khhdon,
      shdon: payload.shdon,
      nlapRaw: tt.NLap || null,
      tdlapSent: payload.tdlap ?? null,
      tgtttbsoSent: payload.tgtttbso ?? null,
      tgtthueSent: payload.tgtthue ?? null,
      nmmstSent: payload.nmmst ?? null,
      hasSignatureNode: /<Signature[\s>]/i.test(hdonXml),
    },
  };
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const filePath = args.find((a) => !a.startsWith('--'));

  if (!filePath) {
    console.error('Cách dùng: node scripts/poc-validate-xml.mjs <duong-dan-file.xml> [--dry-run]');
    process.exitCode = 1;
    return;
  }

  const rawXml = await readFile(filePath, 'utf8');
  const prepared = extractValidateXmlRequest(rawXml);

  if (dryRun) {
    const { xml, ...restPayload } = prepared.payload;
    console.log(
      JSON.stringify(
        {
          mode: 'dry-run',
          endpoint: prepared.endpoint,
          invoiceChannel: prepared.invoiceChannel,
          xmlBytes: prepared.xmlBytes,
          xmlBase64Length: prepared.xmlBase64Length,
          requestPreview: {
            ...restPayload,
            xml: `<base64 UTF-8: ${xml.length} chars>`,
            ckey: '<session-captcha-key>',
            cvalue: '<manual-captcha-input>',
          },
          suppliedFromXml: prepared.suppliedFromXml,
          portalResponse: null,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!process.env.NODE_EXTRA_CA_CERTS) {
    console.warn(
      'Cảnh báo: NODE_EXTRA_CA_CERTS chưa được đặt; nếu gặp lỗi TLS với cổng thuế, hãy chạy kèm NODE_EXTRA_CA_CERTS=certs/globalsign-rsa-ov-ssl-ca-2018.pem.',
    );
  }

  const client = createUpstreamClient();
  // Signed invoice XML Base64 payloads often exceed the 64 KB default used for GET queries.
  client.defaults.maxBodyLength = 2 * 1024 * 1024;

  const store = new SessionStore();
  const created = store.create('invoice', client);

  const captcha = await loadCaptcha('invoice', created.entry);
  const svgBase64 = captcha.image.replace(/^data:image\/svg\+xml;base64,/, '');
  const captchaPath = '/tmp/smartbill-poc-captcha.svg';
  await writeFile(captchaPath, Buffer.from(svgBase64, 'base64'));
  console.log(`Đã tải CAPTCHA từ ${URLS.invoiceCaptcha} và lưu tại: ${captchaPath}`);

  const rl = createInterface({ input, output });
  let captchaCode = '';
  try {
    captchaCode = (await rl.question('Nhập mã CAPTCHA (để trống để hủy): ')).trim();
  } finally {
    rl.close();
  }

  if (!captchaCode) {
    console.log('Đã hủy thao tác theo yêu cầu người dùng. Không gửi yêu cầu validate-xml.');
    return;
  }

  const session = store.consume(created.id, 'invoice');
  const requestBody = {
    ...prepared.payload,
    ckey: session.captchaKey,
    cvalue: captchaCode,
  };

  const privateValues = [captchaCode, session.captchaKey];
  const cookieHeader = await session.client.defaults?.jar?.getCookieString(prepared.endpoint);
  for (const cookie of String(cookieHeader || '').split(';')) {
    const eq = cookie.indexOf('=');
    if (eq >= 0) privateValues.push(cookie.slice(eq + 1).trim());
  }

  try {
    const response = await session.client.post(prepared.endpoint, requestBody, {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Referer: URLS.invoicePage,
        Origin: 'https://hoadondientu.gdt.gov.vn',
      },
    });
    const d = response.data || {};
    console.log(
      JSON.stringify(
        {
          mode: 'live',
          endpoint: prepared.endpoint,
          httpStatus: response.status,
          suppliedFromXml: prepared.suppliedFromXml,
          portalResponse: {
            ttcm: d.ttcm ?? null,
            tdlap: d.tdlap ?? null,
            nky: d.nky ?? null,
            nkycrl: d.nkycrl ?? null,
            nkycrlstt: d.nkycrlstt ?? null,
            nkycrt: d.nkycrt ?? null,
            nkycrtstt: d.nkycrtstt ?? null,
            nbmst: d.nbmst ?? null,
            nmmst: d.nmmst ?? null,
            dscks: d.dscks ?? null,
            raw: d,
          },
        },
        null,
        2,
      ),
    );
  } catch (err) {
    const classified = upstreamError(err);
    const rejection = summarizeInvoiceRejection(err.response?.data, {
      privateValues,
      includeMessagePreview: true,
    });
    console.error(
      JSON.stringify(
        {
          mode: 'live-error',
          endpoint: prepared.endpoint,
          httpStatus: err.response?.status ?? null,
          errorCode: classified.code,
          message: classified.message,
          rejectionSummary: rejection,
          suppliedFromXml: prepared.suppliedFromXml,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

run();
