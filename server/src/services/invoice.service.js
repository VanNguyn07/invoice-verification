import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { extname, basename } from 'node:path';
import Decimal from 'decimal.js';
import { pool, transaction } from '../config/database.js';
import { config } from '../config/env.js';
import * as model from '../models/invoice.model.js';
import * as billModel from '../models/bill.model.js';
import * as xmlModel from '../models/xml.model.js';
import { storeFile, discardFile, filePath } from './storage.service.js';
import { extractDocument, extractXML } from './extract.service.js';
import {
  sanitizeInvoice,
  validateInvoice,
  reviewPolicy,
  querySnapshot,
  parseLocalNumber,
} from './invoice-data.service.js';
import { validateAndNormalizeBill, reconcileBillWithInvoice } from './bill.service.js';
import { reconcilePdfWithXml, reconcileXmlWithPortal } from './xml-reconciliation.service.js';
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
function parseAndValidateXmlBuffer(file) {
  if (!file) fail('Vui lòng chọn tệp XML hóa đơn.', 'FILE_REQUIRED');
  if (extname(file.originalname || '').toLowerCase() !== '.xml')
    fail('Tệp tham chiếu phải có định dạng .xml.', 'FILE_TYPE');
  if (file.buffer.length > config.maxBytes)
    fail('Tệp XML vượt quá kích thước cho phép.', 'FILE_SIZE');
  const raw = file.buffer.toString('utf8');
  if (!/^\s*(?:<\?xml|<\w)/.test(raw.slice(0, 256)))
    fail('Nội dung tệp không phải XML hóa đơn hợp lệ.', 'XML_INVALID');
  const extracted = extractXML(raw);
  const sha256 = createHash('sha256').update(file.buffer).digest('hex');
  return {
    extracted,
    sha256,
    fileName: basename(file.originalname || 'invoice.xml')
      .replace(/[\x00-\x1f\x7f]/g, '')
      .slice(0, 200),
    byteSize: file.buffer.length,
  };
}

export async function previewXml(userId, file) {
  const { extracted, sha256, fileName, byteSize } = parseAndValidateXmlBuffer(file);
  let duplicate = null;
  if (extracted.data.sellerTaxCode && extracted.data.symbol && extracted.data.number) {
    const dup = await pool.query(
      `SELECT id, invoice_number, invoice_symbol, review_state
       FROM invoices
       WHERE owner_id=$1
         AND seller_tax_code=$2
         AND regexp_replace(invoice_symbol,'^[1-6](?=[CK])','')=regexp_replace($3,'^[1-6](?=[CK])','')
         AND ltrim(invoice_number,'0')=ltrim($4,'0')
       LIMIT 1`,
      [userId, extracted.data.sellerTaxCode, extracted.data.symbol, extracted.data.number],
    );
    duplicate = dup.rows[0] || null;
  }
  return {
    fileName,
    byteSize,
    sha256,
    data: extracted.data,
    preview: extracted.metadata?.xmlPreview || {},
    extras: extracted.metadata?.xmlExtras || {},
    signaturePresent: Boolean(extracted.metadata?.xmlExtras?.hasSignatureNode),
    duplicate,
  };
}

export async function upload(
  user,
  file,
  rawBill = null,
  xmlFile = null,
  { cloudAiConsent = false } = {},
) {
  let normalizedBill = null;
  if (rawBill != null && rawBill !== '') {
    let parsedBill = rawBill;
    if (typeof rawBill === 'string') {
      try {
        parsedBill = JSON.parse(rawBill);
      } catch {
        fail('Dữ liệu bill mua hàng không hợp lệ.', 'INVALID_BILL', 400);
      }
    }
    normalizedBill = validateAndNormalizeBill(parsedBill, { strict: true }).bill;
  }
  const parsedXml = xmlFile ? parseAndValidateXmlBuffer(xmlFile) : null;
  const doc = await storeFile(file, 'invoice');
  let xmlDoc = null;
  try {
    if (xmlFile) xmlDoc = await storeFile(xmlFile, 'xml_reference');
    const id = await transaction(async (c) => {
      const invoiceId = await model.createInvoice(
        c,
        user,
        await model.insertDocument(c, doc, user, 'invoice'),
      );
      if (cloudAiConsent === true && doc.mime !== 'application/xml') {
        await model.audit(c, user, invoiceId, 'cloud_ai_authorized', {
          provider: 'gemini',
          scope: 'primary_document',
          documentSha256: doc.hash,
          policyVersion: 1,
        });
      }
      if (xmlDoc && parsedXml) {
        const xmlDocumentId = await model.insertDocument(c, xmlDoc, user, 'xml_reference');
        const xmlRef = await xmlModel.upsertXmlReference(c, {
          ownerId: user,
          invoiceId,
          documentId: xmlDocumentId,
          xmlSha256: parsedXml.sha256,
          extracted: parsedXml.extracted,
        });
        await model.audit(c, user, invoiceId, 'xml_reference_attached', {
          xmlVersion: xmlRef.version,
          xmlSha256: xmlRef.xml_sha256,
          fileName: parsedXml.fileName,
        });
      }
      if (normalizedBill) {
        await billModel.upsertBill(c, {
          ownerId: user,
          invoiceId,
          bill: normalizedBill,
        });
        await model.audit(c, user, invoiceId, 'bill_created', {
          source: normalizedBill.source,
          totalAmount: normalizedBill.totalAmount,
        });
      }
      return invoiceId;
    });
    enqueue(id);
    return { id };
  } catch (e) {
    await discardFile(doc.key);
    if (xmlDoc) await discardFile(xmlDoc.key);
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
    const authorization = await pool.query(
      "SELECT 1 FROM audit_logs WHERE invoice_id=$1 AND user_id=$2 AND action='cloud_ai_authorized' AND details->>'documentSha256'=$3 AND details->>'provider'='gemini' AND details->>'scope'='primary_document' LIMIT 1",
      [id, row.owner_id, doc.sha256],
    );
    const extracted = await extractDocument(filePath(doc.storage_key), doc.mime_type, {
      cloudAiAuthorized: authorization.rowCount > 0,
    });
    const aiExtraction = Boolean(extracted.metadata?.originalInvoice);
    const data = sanitizeInvoice(extracted.data, { preserveMissingCurrency: aiExtraction });
    await transaction(async (c) => {
      const invoice = await owned(c, id, row.owner_id, true);
      const validation = validateInvoice(data, { duplicate: await model.duplicate(c, id, data) });
      for (const finding of extracted.metadata?.reviewFields || []) {
        if (
          finding.code === 'AI_UNREADABLE' &&
          ![
            'sellerTaxCode',
            'sellerName',
            'symbol',
            'number',
            'date',
            'total',
            'currency',
            'items',
          ].includes(finding.field) &&
          !/^items\.\d+\.(description|quantity|unitPrice|amount)$/.test(finding.field)
        )
          continue;
        if (
          validation.findings.some(
            (existing) => existing.field === finding.field && existing.code === 'REQUIRED',
          )
        )
          continue;
        validation.findings.push({
          severity: 'warning',
          code: finding.code,
          field: finding.field,
          message:
            finding.code === 'AI_SOURCE_CONFLICT'
              ? 'Kết quả đọc từ văn bản và AI chưa thống nhất. Đã giữ giá trị gốc; vui lòng đối chiếu tài liệu.'
              : 'Trường này chưa đọc rõ hoặc cần xác nhận. Vui lòng kiểm tra tài liệu gốc.',
        });
      }
      if (aiExtraction)
        validation.findings.push({
          severity: 'warning',
          code: 'AI_MANUAL_REVIEW',
          field: null,
          message: 'Dữ liệu do AI trích xuất; vui lòng đối chiếu tài liệu gốc trước khi xét duyệt.',
        });
      validation.state = validation.findings.some((finding) => finding.severity === 'error')
        ? 'errors'
        : validation.findings.length
          ? 'warnings'
          : 'passed';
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
      const bill = await billModel.getBillByInvoice(c, id, null, true);
      const xmlRef = await xmlModel.getXmlReferenceByInvoice(c, id, null, false);
      if (xmlRef) {
        const xmlRec = reconcilePdfWithXml({
          pdfData: data,
          rawText: extracted.rawText,
          xmlData: xmlRef.data,
          xmlExtras: xmlRef.extras,
          bill,
        });
        await xmlModel.insertXmlReconciliation(c, {
          invoiceId: id,
          ownerId: row.owner_id,
          xmlReferenceId: xmlRef.id,
          invoiceVersion: invoice.data_version,
          xmlVersion: xmlRef.version,
          trigger: 'extraction',
          result: xmlRec,
        });
        await model.audit(c, row.owner_id, id, 'xml_reconciliation_recorded', {
          status: xmlRec.status,
          invoiceVersion: invoice.data_version,
          xmlVersion: xmlRef.version,
          trigger: 'extraction',
        });
      }
      if (bill) {
        const recResult = reconcileBillWithInvoice({
          bill,
          invoiceData: data,
          extraction: extracted,
          mimeType: doc.mime_type,
          invoiceVersion: invoice.data_version,
          processingState: 'ready',
        });
        await billModel.insertReconciliation(c, {
          invoiceId: id,
          billId: bill.id,
          userId: row.owner_id,
          result: recResult,
          trigger: 'auto',
        });
        await model.audit(c, row.owner_id, id, 'bill_reconciliation_recorded', {
          status: recResult.status,
          billVersion: recResult.billVersion,
          invoiceVersion: recResult.invoiceVersion,
          trigger: 'auto',
        });
      }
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
        const bill = await billModel.getBillByInvoice(c, id, null, true);
        if (bill) {
          const recResult = reconcileBillWithInvoice({
            bill,
            invoiceData: row.data || {},
            extraction: null,
            mimeType: null,
            invoiceVersion: row.data_version,
            processingState: 'failed',
          });
          await billModel.insertReconciliation(c, {
            invoiceId: id,
            billId: bill.id,
            userId: row.owner_id,
            result: recResult,
            trigger: 'auto',
          });
          await model.audit(c, row.owner_id, id, 'bill_reconciliation_recorded', {
            status: recResult.status,
            billVersion: recResult.billVersion,
            invoiceVersion: recResult.invoiceVersion,
            trigger: 'auto',
          });
        }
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
    const extraction = await c.query(
      'SELECT id,method,raw_text,extracted_data,metadata,status,created_at FROM extraction_runs WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 1',
      [id],
    );
    const latestRun = extraction.rows[0] || null;
    const data = sanitizeInvoice(body.data, {
      preserveMissingCurrency: Boolean(latestRun?.metadata?.originalInvoice),
    });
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
    const xmlRef = await xmlModel.getXmlReferenceByInvoice(c, id, user, false);
    const bill = await billModel.getBillByInvoice(c, id, user, true);
    if (xmlRef) {
      const xmlRec = reconcilePdfWithXml({
        pdfData: data,
        rawText: latestRun?.raw_text || '',
        xmlData: xmlRef.data,
        xmlExtras: xmlRef.extras,
        bill,
      });
      await xmlModel.insertXmlReconciliation(c, {
        invoiceId: id,
        ownerId: user,
        xmlReferenceId: xmlRef.id,
        invoiceVersion: version,
        xmlVersion: xmlRef.version,
        trigger: 'pdf_updated',
        result: xmlRec,
      });
      await model.audit(c, user, id, 'xml_reconciliation_recorded', {
        status: xmlRec.status,
        invoiceVersion: version,
        xmlVersion: xmlRef.version,
        trigger: 'pdf_updated',
      });
    }
    if (bill) {
      const recResult = reconcileBillWithInvoice({
        bill,
        invoiceData: data,
        extraction: latestRun,
        mimeType: invoice.mime_type,
        invoiceVersion: version,
        processingState: invoice.processing_state,
      });
      await billModel.insertReconciliation(c, {
        invoiceId: id,
        billId: bill.id,
        userId: user,
        result: recResult,
        trigger: 'auto',
      });
      await model.audit(c, user, id, 'bill_reconciliation_recorded', {
        status: recResult.status,
        billVersion: recResult.billVersion,
        invoiceVersion: recResult.invoiceVersion,
        trigger: 'auto',
      });
    }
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
    const xmlRecs = await xmlModel.listXmlReconciliations(c, id);
    const state = reviewPolicy(
      invoice,
      validation.findings,
      currentChecks,
      body.action,
      reason,
      xmlRecs[0] || null,
    );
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

export async function retry(id, user, { cloudAiConsent = false } = {}) {
  await transaction(async (c) => {
    const i = await owned(c, id, user, true);
    if (i.processing_state !== 'failed') fail('Chỉ xử lý lại tài liệu bị lỗi.');
    const document = (
      await c.query('SELECT sha256, mime_type FROM documents WHERE id=$1', [i.document_id])
    ).rows[0];
    if (cloudAiConsent === true && document.mime_type !== 'application/xml') {
      await model.audit(c, user, id, 'cloud_ai_authorized', {
        provider: 'gemini',
        scope: 'primary_document',
        documentSha256: document.sha256,
        policyVersion: 1,
      });
    } else if (
      config.gemini.enabled &&
      config.gemini.apiKey &&
      document.mime_type !== 'application/xml'
    ) {
      const authorization = await c.query(
        "SELECT 1 FROM audit_logs WHERE invoice_id=$1 AND user_id=$2 AND action='cloud_ai_authorized' AND details->>'documentSha256'=$3 AND details->>'provider'='gemini' AND details->>'scope'='primary_document' LIMIT 1",
        [id, user, document.sha256],
      );
      const failure = (
        await c.query(
          "SELECT details FROM audit_logs WHERE invoice_id=$1 AND action='extraction_failed' ORDER BY created_at DESC LIMIT 1",
          [id],
        )
      ).rows[0];
      if (
        !authorization.rowCount &&
        (document.mime_type.startsWith('image/') ||
          failure?.details?.code === 'AI_CONSENT_REQUIRED')
      ) {
        fail(
          'Cần cho phép gửi tài liệu này tới Gemini trước khi xử lý lại.',
          'AI_CONSENT_REQUIRED',
          409,
        );
      }
    }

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
export async function saveBill(invoiceId, user, body) {
  return transaction(async (c) => {
    const invoice = await owned(c, invoiceId, user, true);
    if (invoice.review_state !== 'draft') {
      fail('Chỉ cập nhật bill mua hàng khi hồ sơ đang ở bản nháp.', 'EDIT_STATE', 409);
    }
    const { bill } = validateAndNormalizeBill(body?.bill, { strict: true });
    const existing = await billModel.getBillByInvoice(c, invoiceId, user, true);
    let version;
    if (existing) {
      if (
        !Number.isInteger(Number(body?.version)) ||
        Number(body.version) !== existing.data_version
      ) {
        fail(
          'Bill mua hàng đã thay đổi. Tải lại để tránh ghi đè dữ liệu.',
          'VERSION_CONFLICT',
          409,
        );
      }
      const saved = await billModel.upsertBill(c, {
        ownerId: user,
        invoiceId,
        bill,
        existingBill: existing,
      });
      version = saved.version;
      await model.audit(c, user, invoiceId, 'bill_updated', {
        fromVersion: existing.data_version,
        toVersion: saved.version,
        totalAmount: bill.totalAmount,
      });
    } else {
      const created = await billModel.upsertBill(c, {
        ownerId: user,
        invoiceId,
        bill,
      });
      version = created.version;
      await model.audit(c, user, invoiceId, 'bill_created', {
        source: bill.source,
        totalAmount: bill.totalAmount,
      });
    }
    if (['ready', 'failed'].includes(invoice.processing_state)) {
      const freshBill = await billModel.getBillByInvoice(c, invoiceId, user, true);
      const xmlRef = await xmlModel.getXmlReferenceByInvoice(c, invoiceId, user, false);
      const runRes = await c.query(
        'SELECT id,method,raw_text,extracted_data,metadata,status,created_at FROM extraction_runs WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 1',
        [invoiceId],
      );
      const extraction = runRes.rows[0] || null;
      const recResult = reconcileBillWithInvoice({
        bill: freshBill,
        invoiceData: invoice.data,
        extraction,
        mimeType: invoice.mime_type,
        invoiceVersion: invoice.data_version,
        processingState: invoice.processing_state,
      });
      await billModel.insertReconciliation(c, {
        invoiceId,
        billId: freshBill.id,
        userId: user,
        result: recResult,
        trigger: 'auto',
      });
      await model.audit(c, user, invoiceId, 'bill_reconciliation_recorded', {
        status: recResult.status,
        billVersion: recResult.billVersion,
        invoiceVersion: recResult.invoiceVersion,
        trigger: 'auto',
      });
      if (xmlRef && invoice.processing_state === 'ready') {
        const xmlRec = reconcilePdfWithXml({
          pdfData: invoice.data,
          rawText: extraction?.raw_text || '',
          xmlData: xmlRef.data,
          xmlExtras: xmlRef.extras,
          bill: freshBill,
        });
        await xmlModel.insertXmlReconciliation(c, {
          invoiceId,
          ownerId: user,
          xmlReferenceId: xmlRef.id,
          invoiceVersion: invoice.data_version,
          xmlVersion: xmlRef.version,
          trigger: 'manual',
          result: xmlRec,
        });
      }
    }
    return { ok: true, version };
  });
}
export async function rerunBillReconciliation(invoiceId, user, body = {}) {
  return transaction(async (c) => {
    const invoice = await owned(c, invoiceId, user, true);
    if (['queued', 'processing'].includes(invoice.processing_state)) {
      fail('Tài liệu đang xử lý. Chờ trích xuất xong trước khi đối chiếu lại.', 'NOT_READY', 409);
    }
    const bill = await billModel.getBillByInvoice(c, invoiceId, user, true);
    if (!bill) fail('Hồ sơ chưa có bill mua hàng để đối chiếu.', 'BILL_NOT_FOUND', 404);
    if (body.billVersion != null && Number(body.billVersion) !== bill.data_version) {
      fail('Bill mua hàng đã thay đổi. Tải lại trước khi đối chiếu lại.', 'VERSION_CONFLICT', 409);
    }
    if (body.invoiceVersion != null && Number(body.invoiceVersion) !== invoice.data_version) {
      fail(
        'Dữ liệu hóa đơn đã thay đổi. Tải lại trước khi đối chiếu lại.',
        'VERSION_CONFLICT',
        409,
      );
    }
    const extraction =
      (
        await c.query(
          'SELECT id,method,extracted_data,metadata,status,created_at FROM extraction_runs WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 1',
          [invoiceId],
        )
      ).rows[0] || null;
    const recResult = reconcileBillWithInvoice({
      bill,
      invoiceData: invoice.data,
      extraction,
      mimeType: invoice.mime_type,
      invoiceVersion: invoice.data_version,
      processingState: invoice.processing_state,
    });
    const inserted = await billModel.insertReconciliation(c, {
      invoiceId,
      billId: bill.id,
      userId: user,
      result: recResult,
      trigger: 'manual_rerun',
    });
    await model.audit(c, user, invoiceId, 'bill_reconciliation_recorded', {
      status: recResult.status,
      billVersion: recResult.billVersion,
      invoiceVersion: recResult.invoiceVersion,
      trigger: 'manual_rerun',
    });
    return inserted;
  });
}

export async function replaceXml(invoiceId, user, file, version = null) {
  const parsedXml = parseAndValidateXmlBuffer(file);
  const xmlDoc = await storeFile(file, 'xml_reference');
  try {
    return await transaction(async (c) => {
      const invoice = await owned(c, invoiceId, user, true);
      if (invoice.review_state !== 'draft') {
        fail('Chỉ cập nhật XML tham chiếu khi hồ sơ đang ở bản nháp.', 'EDIT_STATE', 409);
      }
      if (version != null && version !== '') assertVersion(invoice, version);
      const existing = await xmlModel.getXmlReferenceByInvoice(c, invoiceId, user, true);
      const documentId = await model.insertDocument(c, xmlDoc, user, 'xml_reference');
      const xmlRef = await xmlModel.upsertXmlReference(c, {
        ownerId: user,
        invoiceId,
        documentId,
        xmlSha256: parsedXml.sha256,
        extracted: parsedXml.extracted,
        existing,
      });
      await c.query(
        "UPDATE connector_verification_sessions SET state='expired', error_code='XML_REPLACED', error_message='XML tham chiếu đã thay đổi.' WHERE invoice_id=$1 AND state='pending'",
        [invoiceId],
      );
      await model.audit(
        c,
        user,
        invoiceId,
        existing ? 'xml_reference_updated' : 'xml_reference_attached',
        {
          xmlVersion: xmlRef.version,
          xmlSha256: xmlRef.xml_sha256,
          fileName: parsedXml.fileName,
        },
      );
      let xmlReconciliation = null;
      if (invoice.processing_state === 'ready') {
        const bill = await billModel.getBillByInvoice(c, invoiceId, user, false);
        const runRes = await c.query(
          'SELECT raw_text FROM extraction_runs WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 1',
          [invoiceId],
        );
        const xmlRec = reconcilePdfWithXml({
          pdfData: invoice.data,
          rawText: runRes.rows[0]?.raw_text || '',
          xmlData: xmlRef.data,
          xmlExtras: xmlRef.extras,
          bill,
        });
        xmlReconciliation = await xmlModel.insertXmlReconciliation(c, {
          invoiceId,
          ownerId: user,
          xmlReferenceId: xmlRef.id,
          invoiceVersion: invoice.data_version,
          xmlVersion: xmlRef.version,
          trigger: 'xml_replaced',
          result: xmlRec,
        });
        await model.audit(c, user, invoiceId, 'xml_reconciliation_recorded', {
          status: xmlRec.status,
          invoiceVersion: invoice.data_version,
          xmlVersion: xmlRef.version,
          trigger: 'xml_replaced',
        });
      }
      return { ok: true, xmlReference: xmlRef, xmlReconciliation };
    });
  } catch (e) {
    await discardFile(xmlDoc.key);
    throw e;
  }
}

export async function removeBill(invoiceId, user) {
  return transaction(async (c) => {
    const invoice = await owned(c, invoiceId, user, true);
    if (invoice.review_state !== 'draft') {
      fail('Chỉ gỡ bill mua hàng khi hồ sơ đang ở bản nháp.', 'EDIT_STATE', 409);
    }
    const removed = await billModel.deleteBillByInvoice(c, invoiceId, user);
    if (!removed) fail('Hồ sơ không có bill mua hàng.', 'BILL_NOT_FOUND', 404);
    await model.audit(c, user, invoiceId, 'bill_removed', { invoiceVersion: invoice.data_version });
    return { ok: true };
  });
}

export async function createConnectorSession(invoiceId, user) {
  return transaction(async (c) => {
    const invoice = await owned(c, invoiceId, user, true);
    const xmlRef = await xmlModel.getXmlReferenceByInvoice(c, invoiceId, user, false);
    if (!xmlRef) {
      fail(
        'Cần có tệp XML tham chiếu trước khi kiểm tra qua SmartBill Connector.',
        'XML_REQUIRED',
        400,
      );
    }
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const expectedIdentity = {
      sellerTaxCode: xmlRef.data?.sellerTaxCode || invoice.data?.sellerTaxCode || '',
      symbol: xmlRef.data?.symbol || invoice.data?.symbol || '',
      number: xmlRef.data?.number || invoice.data?.number || '',
      formNumber: xmlRef.extras?.formNumber || '',
      total: xmlRef.data?.total || invoice.data?.total || '',
    };
    const session = await xmlModel.createConnectorSession(c, {
      tokenHash,
      invoiceId,
      ownerId: user,
      xmlReferenceId: xmlRef.id,
      invoiceVersion: invoice.data_version,
      xmlVersion: xmlRef.version,
      xmlSha256: xmlRef.xml_sha256,
      expectedIdentity,
      expiresAt,
    });
    await model.audit(c, user, invoiceId, 'connector_session_created', {
      sessionId: session.id,
      invoiceVersion: invoice.data_version,
      xmlVersion: xmlRef.version,
    });
    return {
      sessionId: session.id,
      token,
      expiresAt: session.expires_at,
      portalUrl: session.portal_url,
      expectedIdentity,
      invoiceVersion: invoice.data_version,
      xmlVersion: xmlRef.version,
      xmlSha256: xmlRef.xml_sha256,
    };
  });
}

const foldConnector = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

const normConnectorSymbol = (s) =>
  String(s || '')
    .trim()
    .toUpperCase()
    .replace(/^[1-9](?=[CK])/, '');

const normConnectorNumber = (s) =>
  String(s || '')
    .trim()
    .replace(/^0+(?=\d)/, '');

function classifyPortalOutcome(statusText) {
  const f = foldConnector(statusText);
  if (!f) return 'UNAVAILABLE';
  if (
    /(?:khong\s+ton\s+tai|da\s+huy|bi\s+thay\s+the|bi\s+dieu\s+chinh|khong\s+hop\s+le|sai\s+thong\s+tin|khong\s+cap\s+ma)/.test(
      f,
    )
  ) {
    return 'MISMATCH';
  }
  if (
    /(?:da\s+(?:duoc\s+)?cap\s+ma|hop\s+le|ton\s+tai\s+hoa\s+don|da\s+phat\s+hanh|da\s+tiep\s+nhan|da\s+(?:tiep\s+)?nhan\s+hoa\s+don|da\s+gui\s+du\s+lieu\s+den\s+co\s+quan\s+thue)/.test(
      f,
    )
  ) {
    return 'MATCH';
  }
  return 'UNAVAILABLE';
}

function classifyTaxpayerOutcome(statusText) {
  const f = foldConnector(statusText);
  if (!f) return null;
  if (/(?:ngung hoat dong|dong ma|khong ton tai|tam ngung|giai the|bo dia chi)/.test(f)) {
    return 'NOT_FOUND';
  }
  if (/(?:dang hoat dong|hoat dong binh thuong)/.test(f)) {
    return 'FOUND';
  }
  return 'ERROR';
}

async function persistSessionRejection(
  session,
  { state, errorCode, errorMessage, auditAction, details = {} },
) {
  await transaction(async (c) => {
    await xmlModel.updateConnectorSession(c, session.id, {
      state,
      errorCode,
      errorMessage,
    });
    await model.audit(c, session.owner_id, session.invoice_id, auditAction, {
      sessionId: session.id,
      errorCode,
      ...details,
    });
  }).catch(() => {});
}

export async function submitConnectorResult(token, payload) {
  if (typeof token !== 'string' || !token.trim()) {
    fail('Thiếu token phiên SmartBill Connector.', 'CONNECTOR_TOKEN_REQUIRED', 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    fail('Dữ liệu từ SmartBill Connector không hợp lệ.', 'CONNECTOR_PAYLOAD_INVALID', 400);
  }
  const tokenHash = createHash('sha256').update(token.trim()).digest('hex');
  const session = await xmlModel.getConnectorSessionByTokenHash(pool, tokenHash, false);
  if (!session) {
    fail(
      'Phiên SmartBill Connector không hợp lệ hoặc không tồn tại.',
      'CONNECTOR_SESSION_INVALID',
      401,
    );
  }
  if (session.state !== 'pending' && session.state !== 'completed') {
    fail('Phiên SmartBill Connector đã được sử dụng hoặc đã đóng.', 'CONNECTOR_SESSION_USED', 409);
  }
  if (session.state === 'pending' && new Date(session.expires_at).getTime() <= Date.now()) {
    await persistSessionRejection(session, {
      state: 'expired',
      errorCode: 'CONNECTOR_SESSION_EXPIRED',
      errorMessage: 'Phiên kiểm tra qua SmartBill Connector đã hết hạn.',
      auditAction: 'connector_submission_rejected',
    });
    fail('Phiên kiểm tra qua SmartBill Connector đã hết hạn.', 'CONNECTOR_SESSION_EXPIRED', 409);
  }

  const failureCodes = ['NOT_FOUND', 'CAPTCHA_REJECTED', 'NETWORK_ERROR', 'UNAVAILABLE'];
  const failure = payload.failure;
  if (
    failure &&
    (!failureCodes.includes(failure.code) ||
      payload.binding?.sessionId !== session.id ||
      payload.binding?.xmlSha256 !== session.xml_sha256)
  ) {
    fail('Thông báo chưa gắn với phiên kiểm tra XML hiện tại.', 'CONNECTOR_BINDING_INVALID', 422);
  }
  let portalUrl;
  try {
    portalUrl = new URL(payload.page?.url);
  } catch {
    /* rejected below */
  }
  if (portalUrl?.origin !== 'https://hoadondientu.gdt.gov.vn') {
    fail('Nguồn kết quả không phải Cổng thuế.', 'CONNECTOR_SOURCE_INVALID', 422);
  }
  const xmlSupplied = failure
    ? {
        sellerTaxCode: session.expected_identity?.sellerTaxCode,
        invoiceSymbol: session.expected_identity?.symbol,
        invoiceNumber: session.expected_identity?.number,
      }
    : payload.xmlSupplied || {};
  const portalReturned = payload.portalReturned || {};
  const page = payload.page || {};

  const capturedTaxCode = String(
    xmlSupplied.sellerTaxCode || portalReturned.sellerTaxpayer?.taxCode || '',
  )
    .replace(/\s+/g, '')
    .toUpperCase();
  const capturedSymbol = String(xmlSupplied.invoiceSymbol || '').trim();
  const capturedNumber = String(xmlSupplied.invoiceNumber || '').trim();
  const capturedTotal = xmlSupplied.totalAmountText
    ? parseLocalNumber(xmlSupplied.totalAmountText)
    : '';

  const expected = session.expected_identity || {};
  if (!capturedTaxCode || !capturedSymbol || !capturedNumber) {
    await persistSessionRejection(session, {
      state: 'rejected',
      errorCode: 'CONNECTOR_INCOMPLETE_RESULT',
      errorMessage: 'Kết quả DOM chưa đủ thông tin định danh hóa đơn (MST, ký hiệu, số hóa đơn).',
      auditAction: 'connector_submission_rejected',
    });
    fail(
      'Kết quả từ SmartBill Connector chưa có đủ MST, ký hiệu hoặc số hóa đơn.',
      'CONNECTOR_INCOMPLETE_RESULT',
      422,
    );
  }

  const taxMatches =
    capturedTaxCode ===
    String(expected.sellerTaxCode || '')
      .replace(/\s+/g, '')
      .toUpperCase();
  const symMatches = normConnectorSymbol(capturedSymbol) === normConnectorSymbol(expected.symbol);
  const numMatches = normConnectorNumber(capturedNumber) === normConnectorNumber(expected.number);
  let totalMatches = true;
  if (capturedTotal && expected.total) {
    try {
      totalMatches = new Decimal(capturedTotal).eq(expected.total);
    } catch {
      totalMatches = false;
    }
  }
  if (!taxMatches || !symMatches || !numMatches || !totalMatches) {
    await persistSessionRejection(session, {
      state: 'mismatched',
      errorCode: 'CONNECTOR_IDENTITY_MISMATCH',
      errorMessage: 'Kết quả Cổng thuế không khớp với hóa đơn trong hồ sơ hiện tại.',
      auditAction: 'connector_submission_mismatched',
      details: {
        expected: {
          sellerTaxCode: expected.sellerTaxCode,
          symbol: expected.symbol,
          number: expected.number,
          total: expected.total,
        },
        captured: {
          sellerTaxCode: capturedTaxCode,
          symbol: capturedSymbol,
          number: capturedNumber,
          total: capturedTotal,
        },
      },
    });
    fail(
      'Kết quả Cổng thuế thuộc hóa đơn khác hoặc không khớp thông tin định danh của hồ sơ hiện tại.',
      'CONNECTOR_IDENTITY_MISMATCH',
      422,
    );
  }

  const capturedStamp = String(payload.capturedAt || payload.fingerprint || '').trim();
  const fingerprintSeed = [
    capturedTaxCode,
    normConnectorSymbol(capturedSymbol),
    normConnectorNumber(capturedNumber),
    capturedTotal,
    String(page.verificationTimestampText || '').trim(),
    String(portalReturned.issuanceAndCodeStatus || failure?.code || '').trim(),
    capturedStamp,
  ].join('|');
  const submissionFingerprint = createHash('sha256').update(fingerprintSeed).digest('hex');

  const outcome = await transaction(async (c) => {
    const lockedSession = await xmlModel.getConnectorSessionByTokenHash(c, tokenHash, true);
    if (!lockedSession) {
      return {
        reject: [
          'expired',
          'CONNECTOR_SESSION_USED',
          'Phiên SmartBill Connector không hợp lệ.',
          409,
        ],
        preserveSessionState: true,
      };
    }
    if (lockedSession.state === 'completed') {
      if (
        lockedSession.submission_fingerprint === submissionFingerprint &&
        lockedSession.result_check_id
      ) {
        const existing = await xmlModel.getCompletedConnectorResult(c, lockedSession);
        if (existing) {
          return {
            ok: true,
            idempotent: true,
            sessionId: lockedSession.id,
            invoiceId: lockedSession.invoice_id,
            ...existing,
          };
        }
      }
      return {
        reject: [
          'completed',
          'CONNECTOR_SESSION_USED',
          'Phiên SmartBill Connector đã được sử dụng.',
          409,
        ],
        preserveSessionState: true,
      };
    }
    if (lockedSession.state !== 'pending') {
      return {
        reject: [
          lockedSession.state,
          'CONNECTOR_SESSION_USED',
          'Phiên SmartBill Connector đã được sử dụng hoặc đã đóng.',
          409,
        ],
        preserveSessionState: true,
      };
    }

    const invoice = await model.getInvoice(
      c,
      lockedSession.invoice_id,
      lockedSession.owner_id,
      true,
    );
    const xmlRef = await xmlModel.getXmlReferenceByInvoice(
      c,
      lockedSession.invoice_id,
      lockedSession.owner_id,
      false,
    );
    if (
      !invoice ||
      !xmlRef ||
      invoice.data_version !== lockedSession.invoice_version ||
      xmlRef.id !== lockedSession.xml_reference_id ||
      xmlRef.version !== lockedSession.xml_version ||
      xmlRef.xml_sha256 !== lockedSession.xml_sha256
    ) {
      return {
        reject: [
          'expired',
          'CONNECTOR_SESSION_STALE',
          'Hồ sơ hoặc tệp XML đã thay đổi sau khi mở SmartBill Connector. Hãy tạo phiên kiểm tra mới.',
          409,
        ],
      };
    }

    const duplicateReplay = await xmlModel.hasCompletedFingerprint(
      c,
      lockedSession.owner_id,
      submissionFingerprint,
      lockedSession.id,
    );
    const capturedMs = payload.capturedAt ? Date.parse(payload.capturedAt) : NaN;
    const sessionCreatedMs = lockedSession.created_at
      ? new Date(lockedSession.created_at).getTime()
      : NaN;
    const staleCapture =
      Number.isFinite(capturedMs) &&
      Number.isFinite(sessionCreatedMs) &&
      capturedMs < sessionCreatedMs - 15_000;
    if (duplicateReplay || staleCapture) {
      return {
        reject: [
          'rejected',
          'CONNECTOR_REPLAY_DETECTED',
          'Kết quả kiểm tra Cổng thuế này đã được ghi nhận trước đó (chống gửi lặp).',
          409,
        ],
      };
    }

    const normalizedPortalReturned = {
      source: 'tax_portal_validate_xml_dom',
      verifiedByPortalResponse: !failure,
      totalAmountText: portalReturned.totalAmountText || portalReturned.totalAmount || null,
      invoiceSymbol: portalReturned.invoiceSymbol || null,
      invoiceNumber: portalReturned.invoiceNumber || null,
      issueDateText: portalReturned.issueDateText || null,
      signDateText: portalReturned.signDateText || null,
      issuanceAndCodeStatus: portalReturned.issuanceAndCodeStatus || null,
      sellerTaxpayer: portalReturned.sellerTaxpayer || null,
      buyerTaxpayer: portalReturned.buyerTaxpayer || null,
      digitalSignatures: portalReturned.digitalSignatures || null,
    };
    const xmlSuppliedPayload = {
      source: 'user_xml_echoed_by_portal_ui',
      verifiedByPortalResponse: false,
      sellerTaxCode: xmlSupplied.sellerTaxCode || null,
      invoiceTemplateName: xmlSupplied.invoiceTemplateName || null,
      invoiceSymbol: xmlSupplied.invoiceSymbol || null,
      invoiceNumber: xmlSupplied.invoiceNumber || null,
      totalAmountText: xmlSupplied.totalAmountText || null,
    };
    const rawPortalDisplayed = payload.portalDisplayed || {};
    const portalDisplayedPayload = {
      source: 'portal_result_page_displayed',
      verifiedByPortalResponse: false,
      sellerTaxCode: rawPortalDisplayed.sellerTaxCode || xmlSuppliedPayload.sellerTaxCode,
      invoiceTemplateName:
        rawPortalDisplayed.invoiceTemplateName || xmlSuppliedPayload.invoiceTemplateName,
      invoiceSymbol: rawPortalDisplayed.invoiceSymbol || xmlSuppliedPayload.invoiceSymbol,
      invoiceNumber: rawPortalDisplayed.invoiceNumber || xmlSuppliedPayload.invoiceNumber,
      totalAmountText: rawPortalDisplayed.totalAmountText || xmlSuppliedPayload.totalAmountText,
      issueDateText: rawPortalDisplayed.issueDateText || normalizedPortalReturned.issueDateText,
      signDateText: rawPortalDisplayed.signDateText || normalizedPortalReturned.signDateText,
    };
    const portalXmlReconciliation = reconcileXmlWithPortal({
      xmlData: xmlRef.data || null,
      portalReturned: normalizedPortalReturned,
      xmlSupplied: portalDisplayedPayload,
    });
    const criticalPortalMismatch = (portalXmlReconciliation.fields || []).some(
      (f) => f.critical && f.status === 'mismatched',
    );
    const xmlPortalOutcome = failure
      ? failure.code === 'NETWORK_ERROR'
        ? 'ERROR'
        : failure.code
      : criticalPortalMismatch
        ? 'MISMATCH'
        : classifyPortalOutcome(normalizedPortalReturned.issuanceAndCodeStatus);
    const sourceUrl = String(
      page.url || lockedSession.portal_url || 'https://hoadondientu.gdt.gov.vn/',
    ).slice(0, 500);
    const portalResultPayload = {
      failure: failure
        ? { code: failure.code, message: String(failure.message || '').slice(0, 1000) }
        : null,
      provenance: 'browser_assisted_dom',
      authenticatedApi: false,
      sessionId: lockedSession.id,
      xmlVersion: lockedSession.xml_version,
      xmlSha256: lockedSession.xml_sha256,
      pageTitle: page.title || null,
      verificationTimestampText: page.verificationTimestampText || null,
      xmlSupplied: xmlSuppliedPayload,
      portalDisplayed: portalDisplayedPayload,
      portalReturned: normalizedPortalReturned,
      portalXmlReconciliation,
      warnings: Array.isArray(payload.warnings) ? payload.warnings.slice(0, 10) : [],
    };

    const portalCheckId = await model.insertCheck(c, {
      id: invoice.id,
      user: lockedSession.owner_id,
      version: invoice.data_version,
      kind: 'xml_portal',
      method: 'extension_dom',
      outcome: xmlPortalOutcome,
      source: sourceUrl,
      query: expected,
      result: portalResultPayload,
      note: failure
        ? {
            NOT_FOUND: 'Không tồn tại hóa đơn.',
            CAPTCHA_REJECTED: 'Mã CAPTCHA không hợp lệ.',
            NETWORK_ERROR: 'Lỗi kết nối Cổng thuế.',
            UNAVAILABLE: 'Chưa có kết quả Cổng thuế.',
          }[failure.code]
        : criticalPortalMismatch
          ? 'Có sai lệch thông tin giữa tệp XML và kết quả trả về từ Cổng thuế.'
          : 'Đã ghi nhận kết quả kiểm tra hóa đơn từ Cổng thuế.',
      checkedAt: payload.capturedAt || null,
    });

    let companyCheckId = null;
    const sellerTaxpayer = failure ? null : portalReturned.sellerTaxpayer;
    const companyOutcome = classifyTaxpayerOutcome(sellerTaxpayer?.activityStatus);
    if (sellerTaxpayer && companyOutcome) {
      companyCheckId = await model.insertCheck(c, {
        id: invoice.id,
        user: lockedSession.owner_id,
        version: invoice.data_version,
        kind: 'company',
        method: 'extension_dom',
        outcome: companyOutcome,
        source: sourceUrl,
        query: { taxCode: sellerTaxpayer.taxCode || expected.sellerTaxCode },
        result: {
          provenance: 'browser_assisted_dom',
          authenticatedApi: false,
          reusedFromConnector: true,
          sessionId: lockedSession.id,
          taxCode: sellerTaxpayer.taxCode || expected.sellerTaxCode,
          name: sellerTaxpayer.name || null,
          address: sellerTaxpayer.address || null,
          status: sellerTaxpayer.activityStatus || null,
        },
        note: 'Đã cập nhật tình trạng hoạt động của người bán từ Cổng thuế.',
        checkedAt: payload.capturedAt || null,
      });
    }

    await xmlModel.updateConnectorSession(c, lockedSession.id, {
      state: 'completed',
      submissionFingerprint,
      resultCheckId: portalCheckId,
      errorCode: null,
      errorMessage: null,
    });
    await model.audit(c, lockedSession.owner_id, invoice.id, 'connector_verification_completed', {
      sessionId: lockedSession.id,
      xmlVersion: lockedSession.xml_version,
      xmlPortalOutcome,
      companyOutcome,
      portalXmlReconciliationStatus: portalXmlReconciliation.status,
    });

    return {
      ok: true,
      sessionId: lockedSession.id,
      invoiceId: invoice.id,
      xmlPortalOutcome,
      companyOutcome,
      portalCheckId,
      companyCheckId,
    };
  });

  if (outcome.reject) {
    const [state, code, msg, status] = outcome.reject;
    if (!outcome.preserveSessionState) {
      await persistSessionRejection(session, {
        state,
        errorCode: code,
        errorMessage: msg,
        auditAction: 'connector_submission_rejected',
      });
    }
    fail(msg, code, status);
  }
  return outcome;
}
