import { randomUUID } from 'node:crypto';
import { pool, transaction } from '../config/database.js';
import * as model from '../models/invoice.model.js';
import { storeFile, discardFile, filePath } from './storage.service.js';
import { extractDocument } from './extract.service.js';
import {
  sanitizeInvoice,
  validateInvoice,
  reviewPolicy,
  querySnapshot,
} from './invoice-data.service.js';
import { fail, AppError } from '../lib/errors.js';
const queue = [];
let running = false;
export const assertVersion = (invoice, version) => {
  if (!Number.isInteger(Number(version)) || Number(version) !== invoice.data_version)
    fail('Hồ sơ đã thay đổi. Tải lại để tránh ghi đè dữ liệu.', 'VERSION_CONFLICT', 409);
};
export async function owned(c, id, user, lock = false) {
  const invoice = await model.getInvoice(c, id, user, lock);
  if (!invoice) fail('Không tìm thấy hồ sơ.', 'NOT_FOUND', 404);
  return invoice;
}
export async function upload(user, file) {
  const doc = await storeFile(file);
  try {
    const id = await transaction(async (c) =>
      model.createInvoice(c, user, await model.insertDocument(c, doc, user, 'invoice')),
    );
    enqueue(id);
    return { id };
  } catch (e) {
    await discardFile(doc.key);
    throw e;
  }
}
export function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  void drain();
}
async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      await processInvoice(id).catch(() => {});
    }
  } finally {
    running = false;
  }
}
export async function recoverQueue() {
  const { rows } = await pool.query(
    "UPDATE invoices SET processing_state='queued' WHERE processing_state IN ('processing','queued') RETURNING id",
  );
  for (const r of rows) queue.push(r.id);
  void drain();
}
export async function processInvoice(id) {
  let row;
  try {
    row = (
      await pool.query(
        "UPDATE invoices SET processing_state='processing',processing_error=NULL WHERE id=$1 AND processing_state='queued' RETURNING *",
        [id],
      )
    ).rows[0];
    if (!row) return;
    const doc = (await pool.query('SELECT * FROM documents WHERE id=$1', [row.document_id]))
      .rows[0];
    const extracted = await extractDocument(filePath(doc.storage_key), doc.mime_type);
    const data = sanitizeInvoice(extracted.data);
    await transaction(async (c) => {
      const invoice = await owned(c, id, row.owner_id, true);
      const validation = validateInvoice(data, { duplicate: await model.duplicate(c, id, data) });
      await model.saveData(c, id, data, invoice.data_version, validation);
      await c.query(
        'INSERT INTO extraction_runs(id,invoice_id,method,raw_text,extracted_data,metadata,status) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          randomUUID(),
          id,
          extracted.method,
          extracted.rawText,
          data,
          extracted.metadata,
          'completed',
        ],
      );
      await model.audit(c, row.owner_id, id, 'extraction_completed', {
        method: extracted.method,
        validation: validation.state,
      });
    });
  } catch (e) {
    if (row) {
      const message =
        e instanceof AppError
          ? e.message
          : 'Không trích xuất được tài liệu. Kiểm tra tệp có bị hỏng, có mật khẩu hoặc cấu trúc chưa được hỗ trợ.';
      await transaction(async (c) => {
        await c.query(
          "UPDATE invoices SET processing_state='failed',processing_error=$2,updated_at=now() WHERE id=$1",
          [id, message],
        );
        await model.audit(c, row.owner_id, id, 'extraction_failed', {
          code: e instanceof AppError ? e.code : 'EXTRACTION_ERROR',
        });
      }).catch(() => {});
    }
  }
}
export async function save(id, user, body) {
  return transaction(async (c) => {
    const invoice = await owned(c, id, user, true);
    assertVersion(invoice, body.version);
    if (invoice.processing_state !== 'ready' || invoice.review_state !== 'draft')
      fail(
        'Chỉ chỉnh sửa hồ sơ đã xử lý xong và đang ở bản nháp. Mở lại hồ sơ trước nếu cần.',
        'EDIT_STATE',
        409,
      );
    const data = sanitizeInvoice(body.data);
    const version = invoice.data_version + 1;
    const validation = validateInvoice(data, { duplicate: await model.duplicate(c, id, data) });
    await model.saveData(c, id, data, version, validation);
    await model.audit(c, user, id, 'invoice_updated', {
      fromVersion: invoice.data_version,
      toVersion: version,
      changedFields: Object.keys(data).filter(
        (k) => JSON.stringify(data[k]) !== JSON.stringify(invoice.data[k]),
      ),
    });
    return { ok: true, version };
  });
}
export async function review(id, user, body) {
  const reason = String(body.reason || '')
    .trim()
    .slice(0, 2000);
  return transaction(async (c) => {
    const invoice = await owned(c, id, user, true);
    assertVersion(invoice, body.version);
    const validation = validateInvoice(invoice.data, {
      duplicate: await model.duplicate(c, id, invoice.data),
    });
    const currentChecks = await model.checks(c, id);
    const state = reviewPolicy(invoice, validation.findings, currentChecks, body.action, reason);
    await c.query('UPDATE invoices SET review_state=$2,updated_at=now() WHERE id=$1', [id, state]);
    await c.query(
      'INSERT INTO review_events(id,invoice_id,user_id,invoice_version,action,reason) VALUES($1,$2,$3,$4,$5,$6)',
      [randomUUID(), id, user, invoice.data_version, body.action, reason],
    );
    await model.audit(c, user, id, 'review_' + body.action, {
      reason,
      version: invoice.data_version,
      selfReview: true,
    });
    return { ok: true, state };
  });
}
export async function retry(id, user) {
  await transaction(async (c) => {
    const i = await owned(c, id, user, true);
    if (i.processing_state !== 'failed') fail('Chỉ xử lý lại tài liệu bị lỗi.');
    await c.query(
      "UPDATE invoices SET processing_state='queued',processing_error=NULL WHERE id=$1",
      [id],
    );
    await model.audit(c, user, id, 'extraction_retried');
  });
  enqueue(id);
  return { ok: true };
}
export async function manualVerification(id, user, body, file) {
  if (!['MATCH', 'MISMATCH', 'UNAVAILABLE'].includes(body.outcome)) fail('Chọn kết quả đối chiếu.');
  const note = String(body.note || '')
    .trim()
    .slice(0, 2000);
  if (note.length < 10) fail('Ghi nhận xét ít nhất 10 ký tự.');
  if (body.outcome !== 'UNAVAILABLE' && !file)
    fail('Cần đính kèm ảnh hoặc PDF bằng chứng cho kết quả khớp/không khớp.', 'EVIDENCE_REQUIRED');
  const at = new Date(body.checkedAt || Date.now());
  if (Number.isNaN(+at) || +at > Date.now() + 60000) fail('Thời điểm đối chiếu không hợp lệ.');
  const doc = file ? await storeFile(file, 'evidence') : null;
  try {
    return await transaction(async (c) => {
      const i = await owned(c, id, user, true);
      assertVersion(i, body.version);
      if (i.processing_state !== 'ready' || i.review_state !== 'draft')
        fail('Ghi nhận đối chiếu khi hồ sơ đã xử lý và ở bản nháp.');
      const evidence = doc ? await model.insertDocument(c, doc, user, 'evidence') : null;
      await model.insertCheck(c, {
        id,
        user,
        version: i.data_version,
        kind: 'invoice',
        method: 'manual',
        outcome: body.outcome,
        source: 'https://hoadondientu.gdt.gov.vn/',
        query: querySnapshot(i.data),
        note,
        evidence,
        checkedAt: at.toISOString(),
        result: { enteredByUser: true },
      });
      return { ok: true };
    });
  } catch (e) {
    if (doc) await discardFile(doc.key);
    throw e;
  }
}
