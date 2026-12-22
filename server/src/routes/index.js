import { Router } from 'express';
import multer from 'multer';
import * as auth from '../controllers/auth.controller.js';
import * as invoices from '../controllers/invoice.controller.js';
import * as company from '../controllers/company.controller.js';
import * as bills from '../controllers/bill.controller.js';
import * as xml from '../controllers/xml.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { config } from '../config/env.js';
import { fail } from '../lib/errors.js';
export const router = Router();
const uploads = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxBytes, files: 1, fields: 12, fieldSize: 512 * 1024 },
});
const uploadPair = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxBytes, files: 2, fields: 12, fieldSize: 512 * 1024 },
});
const counts = new Map();
function limit(max, minutes) {
  return (req, res, next) => {
    const key = req.ip + req.baseUrl + req.path,
      now = Date.now();
    for (const [k, v] of counts) if (v.end < now) counts.delete(k);
    const item = counts.get(key) || { n: 0, end: now + minutes * 60000 };
    if (++item.n > max) {
      res.set('Retry-After', String(Math.ceil((item.end - now) / 1000)));
      return next(
        Object.assign(new Error('Thao tác quá nhanh. Vui lòng chờ rồi thử lại.'), {
          status: 429,
          code: 'RATE_LIMIT',
        }),
      );
    }
    counts.set(key, item);
    next();
  };
}
router.get('/auth/status', auth.status);
router.post('/auth/setup', limit(5, 15), auth.login);
router.post('/auth/login', limit(10, 15), auth.login);
router.post('/auth/register', limit(5, 15), auth.login);
router.post('/connector/submissions', limit(120, 10), xml.submitConnectorResult);
router.use(requireAuth);
router.get('/auth/me', auth.me);
router.post('/auth/logout', auth.logout);
router.get('/dashboard', invoices.dashboard);
router.get('/history', invoices.history);
router.get('/settings', (req, res) =>
  res.json({
    role: 'operator',
    supportedTypes: ['PDF', 'PNG', 'JPG', 'XML'],
    maxUploadMb: config.maxBytes / 1024 / 1024,
    maxPdfPages: config.maxPages,
    ocr: 'Không tự động sử dụng OCR',
    cloudAi: { enabled: config.gemini.enabled && Boolean(config.gemini.apiKey), provider: 'Gemini' },
    database: 'PostgreSQL',
    invoiceVerification: 'manual',
    storage: 'Kho tệp riêng',
    reviewPolicy:
      'Lỗi bắt buộc chặn gửi; chấp nhận còn cảnh báo/chưa đối chiếu cần lý do. Một vai trò được tự xét duyệt nội bộ.',
  }),
);
router.get('/invoices/export.csv', invoices.exportCsv);
router.post('/xml/preview', limit(30, 10), uploads.single('file'), xml.previewXml);
router.post('/bills/import-excel', limit(30, 10), uploads.single('file'), bills.importExcel);
router.get('/invoices', invoices.list);
router.post(
  '/invoices',
  limit(20, 10),
  uploadPair.fields([
    { name: 'file', maxCount: 1 },
    { name: 'xmlFile', maxCount: 1 },
  ]),
  invoices.upload,
);
router.param('id', (req, res, next, id) => {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    return next(
      Object.assign(new Error('Mã hồ sơ không hợp lệ.'), { status: 400, code: 'INVALID_ID' }),
    );
  next();
});
router.get('/invoices/:id', invoices.detail);
router.put('/invoices/:id', invoices.save);
router.put('/invoices/:id/xml', uploads.single('file'), xml.replaceXml);
router.put('/invoices/:id/bill', bills.saveBill);
router.delete('/invoices/:id/bill', xml.removeBill);
router.post('/invoices/:id/bill-reconciliation/rerun', bills.rerunReconciliation);
router.post('/invoices/:id/connector-sessions', limit(20, 10), xml.createConnectorSession);
router.post('/invoices/:id/review', invoices.review);
router.post('/invoices/:id/retry', invoices.retry);
router.post('/invoices/:id/company/captcha', limit(10, 1), company.captcha);
router.post('/invoices/:id/company/verify', limit(10, 1), company.lookup);
router.post('/invoices/:id/manual-verification', uploads.single('evidence'), invoices.manual);
router.get('/documents/:id', invoices.document);
