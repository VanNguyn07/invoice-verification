import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export const root = fileURLToPath(new URL('../../../', import.meta.url));
dotenv.config({ path: resolve(root, '.env'), quiet: true });
const positive = (v, d) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
export const config = {
  port: positive(process.env.PORT, 3001),
  host: process.env.HOST || '127.0.0.1',
  storage: resolve(root, process.env.STORAGE_DIR || 'storage'),
  maxBytes: positive(process.env.UPLOAD_MAX_MB, 15) * 1024 * 1024,
  maxPages: positive(process.env.MAX_PDF_PAGES, 10),
  gemini: {
    enabled: process.env.GEMINI_ENABLED === 'true',
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    timeoutMs: positive(process.env.GEMINI_TIMEOUT_MS, 60000),
    maxBytes: positive(process.env.GEMINI_MAX_MB, 10) * 1024 * 1024,
    maxOutputTokens: positive(process.env.GEMINI_MAX_OUTPUT_TOKENS, 32768),
  },
  ocrLang: process.env.OCR_LANG || 'vie+eng',
  sessionDays: positive(process.env.SESSION_DAYS, 7),
  secureCookie: process.env.COOKIE_SECURE === 'true',
  origins: new Set(
    [
      process.env.APP_ORIGIN,
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:3001',
      'http://127.0.0.1:3001',
    ].filter(Boolean),
  ),
};
