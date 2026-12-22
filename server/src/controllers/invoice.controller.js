import { pool } from '../config/database.js';
import * as model from '../models/invoice.model.js';
import * as service from '../services/invoice.service.js';
import { filePath } from '../services/storage.service.js';
import { fail } from '../lib/errors.js';
export async function list(req, res) {
  res.json(await model.list(req.user.id, req.query));
}
export async function dashboard(req, res) {
  res.json(await model.dashboard(req.user.id));
}
export async function history(req, res) {
  res.json(await model.history(req.user.id, req.query));
}
export async function detail(req, res) {
  const result = await model.detail(req.params.id, req.user.id);
  if (!result) fail('Không tìm thấy hồ sơ.', 'NOT_FOUND', 404);
  res.json(result);
}
export async function upload(req, res) {
  const pdfFile = req.files?.file?.[0] || req.file;
  const xmlFile = req.files?.xmlFile?.[0] || null;
  res.status(202).json(
    await service.upload(req.user.id, pdfFile, req.body?.bill, xmlFile, {
      cloudAiConsent: req.body?.cloudAiConsent === 'true',
    }),
  );
}
export async function save(req, res) {
  res.json(await service.save(req.params.id, req.user.id, req.body));
}
export async function review(req, res) {
  res.json(await service.review(req.params.id, req.user.id, req.body));
}
export async function retry(req, res) {
  res.json(
    await service.retry(req.params.id, req.user.id, {
      cloudAiConsent: req.body?.cloudAiConsent === true,
    }),
  );
}
export async function manual(req, res) {
  res
    .status(201)
    .json(await service.manualVerification(req.params.id, req.user.id, req.body, req.file));
}
export async function document(req, res, next) {
  const doc = (
    await pool.query('SELECT * FROM documents WHERE id=$1 AND owner_id=$2', [
      req.params.id,
      req.user.id,
    ])
  ).rows[0];
  if (!doc) fail('Không tìm thấy tài liệu.', 'NOT_FOUND', 404);
  res.set({
    'Content-Type': doc.mime_type,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'Content-Disposition': `${doc.mime_type === 'application/xml' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`,
  });
  res.sendFile(filePath(doc.storage_key), (e) => {
    if (e) next(e);
  });
}
export async function exportCsv(req, res) {
  const { rows } = await pool.query(
    'SELECT * FROM invoices WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 10000',
    [req.user.id],
  );
  const escape = (v) =>
    '"' +
    String(v ?? '')
      .replace(/^[=+@\-\t\r]/, "'$&")
      .replace(/"/g, '""') +
    '"';
  const lines = [
    [
      'MST người bán',
      'Tên người bán',
      'Ký hiệu',
      'Số hóa đơn',
      'Ngày',
      'Tổng thanh toán',
      'Xét duyệt',
      'Phiên bản',
    ],
    ...rows.map((i) => [
      i.data.sellerTaxCode,
      i.data.sellerName,
      i.data.symbol,
      i.data.number,
      i.data.date,
      i.data.total,
      i.review_state,
      i.data_version,
    ]),
  ];
  res
    .set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="smartbill-invoices.csv"',
    })
    .send('\uFEFF' + lines.map((l) => l.map(escape).join(',')).join('\r\n'));
}
