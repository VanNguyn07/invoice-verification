import axios from 'axios';
import { HttpCookieAgent, HttpsCookieAgent } from 'http-cookie-agent/http';
import { CookieJar } from 'tough-cookie';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { rootCertificates } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { AppError } from './validation.js';
import { parseCompany, interpretInvoice } from './parsers.js';

const CERTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../certs');
const PEM_CERT_RE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
let cachedCaKey = null;
let cachedCaResult = null;

function extractPemCertificates(pemText) {
  return String(pemText || '').match(PEM_CERT_RE) || [];
}

/**
 * Load Node's built-in root CAs plus bundled tax-portal intermediate CAs and NODE_EXTRA_CA_CERTS.
 */
export function loadTrustedCaCertificates() {
  const extraPath = process.env.NODE_EXTRA_CA_CERTS ? resolve(process.env.NODE_EXTRA_CA_CERTS) : '';
  if (cachedCaResult && cachedCaKey === extraPath) return cachedCaResult;

  const certSet = new Set(rootCertificates);
  const loadedFiles = [];

  if (existsSync(CERTS_DIR)) {
    const pemFiles = readdirSync(CERTS_DIR)
      .filter((name) => name.endsWith('.pem'))
      .sort();
    for (const name of pemFiles) {
      const fullPath = resolve(CERTS_DIR, name);
      try {
        const blocks = extractPemCertificates(readFileSync(fullPath, 'utf8'));
        if (blocks.length) {
          for (const block of blocks) certSet.add(block);
          loadedFiles.push(name);
        }
      } catch {
        // Ignore unreadable cert file and rely on other available CAs
      }
    }
  }

  if (extraPath && existsSync(extraPath)) {
    try {
      const blocks = extractPemCertificates(readFileSync(extraPath, 'utf8'));
      if (blocks.length) {
        for (const block of blocks) certSet.add(block);
        if (!loadedFiles.includes(extraPath)) loadedFiles.push(extraPath);
      }
    } catch {
      // Ignore unreadable extra CA path
    }
  }

  cachedCaKey = extraPath;
  cachedCaResult = { ca: [...certSet], loadedFiles };
  return cachedCaResult;
}

export const URLS = {
  companyPage: 'https://tracuunnt.gdt.gov.vn/tcnnt/mstdn.jsp',
  companyCaptcha: 'https://tracuunnt.gdt.gov.vn/tcnnt/captcha.png?uid=',
  invoicePage: 'https://hoadondientu.gdt.gov.vn/',
  invoiceCaptcha: 'https://hoadondientu.gdt.gov.vn/api/captcha',
  invoiceSearch: 'https://hoadondientu.gdt.gov.vn/api/query/guest-invoices',
};
// 	Tạo HTTP client kết nối nguồn
export function createUpstreamClient() {
  const jar = new CookieJar(); //giữ cookie do cổng thuế cấp và gửi lại khi phù hợp.
  const { ca } = loadTrustedCaCertificates();
  const options = {
    cookies: { jar },
    keepAlive: true, // cho phép tái sử dụng kết nối
    maxSockets: 1,
    maxFreeSockets: 1,
  };
  return axios.create({
    jar,
    timeout: 20_000,
    maxRedirects: 4,
    httpAgent: new HttpCookieAgent(options),
    httpsAgent: new HttpsCookieAgent({
      ...options,
      ca,
      rejectUnauthorized: true,
    }),
    maxContentLength: 3 * 1024 * 1024,
    maxBodyLength: 64 * 1024,
    headers: {
      'User-Agent': 'InvoiceVerificationStudentDemo/1.0',
      'Accept-Language': 'vi-VN,vi;q=0.9',
    },
  });
}
const fingerprint = (value) => createHash('sha256').update(value).digest('hex').slice(0, 12);
function safeCookieSummary(header) {
  const cookies = String(header || '')
    .split(';')
    .map((v) => v.trim())
    .filter(Boolean);
  const sessionHashes = cookies
    .filter((v) => v.startsWith('JSESSIONID='))
    .map((v) => fingerprint(v.slice('JSESSIONID='.length)));
  return {
    cookieNames: cookies.map((v) => v.split('=')[0]),
    cookieFingerprints: cookies.map((v) => {
      const equals = v.indexOf('=');
      return { name: v.split('=')[0], hash: fingerprint(equals < 0 ? '' : v.slice(equals + 1)) };
    }),
    sessionCookieCount: sessionHashes.length,
    sessionHashes,
  };
}
async function traceJar(s, stage, url) {
  const jar = s.client.defaults?.jar;
  s.sessionTrace ||= [];
  s.sessionTrace.push({
    stage,
    ...(jar ? safeCookieSummary(await jar.getCookieString(url)) : { unavailable: true }),
  });
}
function traceSent(s, stage, response) {
  const request = response.request?._currentRequest || response.request;
  s.sessionTrace ||= [];
  s.sessionTrace.push({
    stage,
    connectionReused: request?.reusedSocket ?? null,
    serverConnection: response.headers?.connection ?? null,
    ...(typeof request?.getHeader === 'function'
      ? safeCookieSummary(request.getHeader('Cookie'))
      : { unavailable: true }),
  });
}

// Tóm tắt phản hồi bị từ chối
export function summarizeInvoiceRejection(
  data,
  { privateValues = [], includeMessagePreview = false } = {},
) {
  // Giữ phân loại theo danh sách; bản xem trước phải che dữ liệu riêng trước khi cắt ngắn.
  const redact = (value) => {
    let text = value;
    const secrets = privateValues
      .filter((v) => typeof v === 'string' && v.length > 0)
      .flatMap((v) => [v, encodeURIComponent(v)])
      .sort((a, b) => b.length - a.length);
    for (const secret of secrets) text = text.split(secret).join('[REDACTED]');
    return text
      .replace(/https?:\/\/[^\s<>"']+/gi, '[URL REDACTED]')
      .replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [REDACTED]')
      .replace(
        /\b(cookie|authorization|ckey|cvalue|captcha|token|jsessionid)\s*[:=]\s*[^\s,;"']+/gi,
        '$1=[REDACTED]',
      )
      .replace(/[A-Za-z0-9_+/.=%-]{24,}/g, '[REDACTED]')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .slice(0, 400);
  };
  if (typeof data === 'string' && data.length <= 16_384) {
    try {
      data = JSON.parse(data);
    } catch {
      return { recognized: false };
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { recognized: false };
  const messages = new Map([
    ['forbidden', 'FORBIDDEN'],
    ['access denied', 'ACCESS_DENIED'],
    ['access is denied', 'ACCESS_DENIED'],
    ['unauthorized', 'UNAUTHORIZED'],
    ['full authentication is required to access this resource', 'AUTHENTICATION_REQUIRED'],
    ['invalid captcha', 'INVALID_CAPTCHA'],
    ['captcha is invalid', 'INVALID_CAPTCHA'],
    ['captcha expired', 'CAPTCHA_EXPIRED'],
    ['captcha has expired', 'CAPTCHA_EXPIRED'],
    ['mã captcha không đúng', 'INVALID_CAPTCHA'],
    ['mã xác nhận không đúng', 'INVALID_CAPTCHA'],
    ['mã captcha đã hết hạn', 'CAPTCHA_EXPIRED'],
  ]);
  const knownCodes = new Set([...messages.values()]);
  const result = { recognized: false, fieldsPresent: [], signals: [] };
  if (includeMessagePreview) result.redactedMessages = [];
  const read = (object, prefix = '') => {
    for (const field of ['status', 'code', 'error', 'message', 'detail', 'errorCode']) {
      if (!Object.hasOwn(object, field)) continue;
      const path = prefix + field;
      result.fieldsPresent.push(path);
      const value = object[field];
      if (
        ['status', 'code', 'errorCode'].includes(field) &&
        Number.isInteger(value) &&
        Math.abs(value) <= 999_999
      ) {
        result.signals.push({ field: path, value });
      } else if (typeof value === 'string') {
        const signal =
          messages.get(value.normalize('NFC').trim().toLowerCase().replace(/[.!]$/, '')) ||
          (knownCodes.has(value) ? value : null);
        if (signal) result.signals.push({ field: path, value: signal });
        if (includeMessagePreview && ['message', 'detail', 'error'].includes(field)) {
          result.redactedMessages.push({ field: path, text: redact(value) });
        }
      } else if (
        field === 'error' &&
        !prefix &&
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        read(value, 'error.');
      }
    }
  };
  read(data);
  result.recognized = result.signals.some((signal) => typeof signal.value === 'string');
  return result;
}

// 	Lấy CAPTCHA
export async function loadCaptcha(kind, s) {
  const client = s.client;
  if (kind === 'company') {
    await client.get(URLS.companyPage, { responseType: 'text' }); // tải trang tra cứu MST để nhận cookie JSESSIONID
    await traceJar(s, 'beforeCaptcha', URLS.companyCaptcha);
    const r = await client.get(URLS.companyCaptcha, { // tải captcha PNG từ cổng thuế
      responseType: 'arraybuffer',
      headers: { Referer: URLS.companyPage },
    });
    traceSent(s, 'captchaRequestSent', r);
    await traceJar(s, 'afterCaptcha', URLS.companyPage);
    const b = Buffer.from(r.data);
    if (b.length < 8 || !b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
      throw new AppError(
        'Cổng không trả ảnh PNG CAPTCHA (có thể trang chặn/lỗi).',
        'UNRECOGNIZED_RESPONSE',
        502,
      );
    s.ready = true;
    s.captchaLoadedAt = Date.now();
    return { image: `data:image/png;base64,${b.toString('base64')}` };
  }
  await client.get(URLS.invoicePage, { responseType: 'text' });
  await traceJar(s, 'beforeCaptcha', URLS.invoiceCaptcha);
  const r = await client.get(URLS.invoiceCaptcha, {
    headers: { Referer: URLS.invoicePage, Accept: 'application/json' },
  });
  traceSent(s, 'captchaRequestSent', r);
  await traceJar(s, 'afterCaptcha', URLS.invoiceSearch);
  const data = r.data;
  if (
    !data ||
    typeof data.key !== 'string' ||
    typeof data.content !== 'string' ||
    !data.content.includes('<svg')
  )
    throw new AppError(
      'Không nhận được JSON CAPTCHA gồm key và content.',
      'UNRECOGNIZED_RESPONSE',
      502,
    );
  s.captchaKey = data.key;
  s.captchaLoadedAt = Date.now();
  s.ready = true;
  // SVG chỉ hiển thị qua <img> data URI, không chèn HTML từ cổng vào DOM.
  return {
    image: `data:image/svg+xml;base64,${Buffer.from(data.content).toString('base64')}`,
  };
}

// 	Gửi yêu cầu tra cứu
export async function verify(kind, s, input) {
  if (kind === 'company') {
    await traceJar(s, 'beforePost', URLS.companyPage);
    const form = new URLSearchParams({
      cm: 'cm',
      mst: input.taxCode,
      fullname: '',
      address: '',
      cmt: '',
      captcha: input.captcha,
    });
    const r = await s.client.post(URLS.companyPage, form.toString(), {
      responseType: 'text',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: URLS.companyPage,
        Origin: 'https://tracuunnt.gdt.gov.vn',
      },
    });
    traceSent(s, 'postRequestSent', r);
    await traceJar(s, 'afterPost', URLS.companyPage);
    return {
      ...parseCompany(r.data, input.taxCode),
      source: URLS.companyPage,
      httpStatus: r.status,
      checkedAt: new Date().toISOString(),
      query: { taxCode: input.taxCode },
      diagnostics: {
        captchaAgeSeconds: s.captchaLoadedAt
          ? Math.round((Date.now() - s.captchaLoadedAt) / 1000)
          : null,
        sessionTrace: s.sessionTrace,
      },
    };
  }
  const params = {
    khmshdon: '1',
    hdon: '01',
    nbmst: input.taxCode,
    khhdon: input.symbol,
    shdon: input.number,
    tgtttbso: input.total,
    cvalue: input.captcha,
    ckey: s.captchaKey,
  };
  await traceJar(s, 'beforeQuery', URLS.invoiceSearch);
  const privateValues = [input.captcha, s.captchaKey];
  const cookieHeader = await s.client.defaults?.jar?.getCookieString(URLS.invoiceSearch);
  for (const cookie of String(cookieHeader || '').split(';')) {
    const equals = cookie.indexOf('=');
    if (equals >= 0) privateValues.push(cookie.slice(equals + 1).trim());
  }
  const startedAt = Date.now();
  const diagnostics = (response) => ({
    operation: 'invoiceLookup',
    upstreamStatus: response?.status ?? null,
    elapsedMs: Date.now() - startedAt,
    captchaAgeSeconds: s.captchaLoadedAt
      ? Math.round((Date.now() - s.captchaLoadedAt) / 1000)
      : null,
    captchaKeyPresent: typeof s.captchaKey === 'string' && s.captchaKey.length > 0,
    responseType: response
      ? response.data == null || response.data === ''
        ? 'empty'
        : typeof response.data === 'object'
          ? 'json'
          : /^\s*</.test(String(response.data))
            ? 'markup'
            : 'text'
      : 'noResponse',
    sessionTrace: s.sessionTrace,
  });
  let r;
  try {
    r = await s.client.get(URLS.invoiceSearch, {
      params,
      headers: { Referer: URLS.invoicePage, Accept: 'application/json' },
    });
  } catch (error) {
    if (error.response) traceSent(s, 'queryRequestSent', error.response);
    await traceJar(s, 'afterQuery', URLS.invoiceSearch);
    const failure = upstreamError(error);
    // Không chuyển tiếp body/header thô; chỉ trích thông báo sau khi che dữ liệu riêng.
    failure.diagnostics = diagnostics(error.response);
    failure.diagnostics.sourceError = summarizeInvoiceRejection(error.response?.data, {
      privateValues,
      includeMessagePreview: true,
    });
    throw failure;
  }
  traceSent(s, 'queryRequestSent', r);
  await traceJar(s, 'afterQuery', URLS.invoiceSearch);
  return {
    ...interpretInvoice(r.data),
    source: URLS.invoiceSearch,
    httpStatus: r.status,
    diagnostics: diagnostics(r),
    checkedAt: new Date().toISOString(),
    query: {
      taxCode: input.taxCode,
      symbol: input.symbol,
      number: input.number,
      total: input.total,
      tax: input.tax,
    },
  };
}

// 	Phân loại lỗi từ nguồn
export function upstreamError(error) {
  if (error instanceof AppError) return error;
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401)
      return new AppError(
        'Cổng trả HTTP 401: chưa biết do CAPTCHA, phiên hay điều kiện khác. Lấy CAPTCHA mới; đối chiếu lại trên cổng.',
        'UPSTREAM_401',
        502,
      );
    if (status === 403 || status === 429)
      return new AppError(
        `Cổng từ chối hoặc giới hạn truy cập (HTTP ${status}). Dừng thử, tra cứu thủ công; không tự lặp request.`,
        'UPSTREAM_REJECTED',
        502,
      );
    if (status)
      return new AppError(
        `Cổng trả HTTP ${status}. Chưa có kết quả xác minh.`,
        'UPSTREAM_HTTP_ERROR',
        502,
      );
    const code = error.code || error.cause?.code || 'UNKNOWN';
    const explanations = {
      ECONNABORTED: 'Hết thời gian chờ phản hồi (20 giây).',
      ETIMEDOUT: 'Kết nối hết thời gian chờ.',
      ENOTFOUND: 'Không phân giải được tên miền.',
      EAI_AGAIN: 'DNS tạm thời không phản hồi.',
      ECONNREFUSED: 'Kết nối bị từ chối.',
      ECONNRESET: 'Kết nối bị đóng giữa chừng.',
      ENETUNREACH: 'Không có đường mạng tới máy chủ.',
      EHOSTUNREACH: 'Không truy cập được máy chủ.',
      CERT_HAS_EXPIRED: 'Chứng chỉ TLS hết hạn theo kiểm tra của Node.js.',
      UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Node.js không xác minh được chuỗi chứng chỉ TLS.',
      DEPTH_ZERO_SELF_SIGNED_CERT: 'Node.js gặp chứng chỉ tự ký.',
      SELF_SIGNED_CERT_IN_CHAIN: 'Có chứng chỉ tự ký trong chuỗi TLS.',
    };
    const safeCode = /^[A-Z0-9_]+$/.test(code) ? code : 'UNKNOWN';
    if (
      [
        'CERT_HAS_EXPIRED',
        'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        'DEPTH_ZERO_SELF_SIGNED_CERT',
        'SELF_SIGNED_CERT_IN_CHAIN',
        'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
        'ERR_TLS_CERT_ALTNAME_INVALID',
      ].includes(safeCode)
    ) {
      return new AppError(
        `Không xác minh được chứng chỉ HTTPS của cổng thuế. Chưa có kết quả tra cứu. Vui lòng liên hệ người quản trị để kiểm tra chứng chỉ và cấu hình CA của backend. Mã kỹ thuật: ${safeCode}.`,
        'UPSTREAM_TLS_ERROR',
        502,
      );
    }
    return new AppError(
      `${explanations[safeCode] || 'Không thiết lập/hoàn tất được kết nối.'} Mã mạng: ${safeCode}. Chạy npm run diagnose để kiểm tra; chưa có kết quả xác minh.`,
      'UPSTREAM_CONNECTION_ERROR',
      502,
    );
  }
  return new AppError(
    'Có lỗi xử lý nội bộ. Xem mã lỗi, không kết luận xác minh thất bại.',
    'INTERNAL_ERROR',
    500,
  );
}
