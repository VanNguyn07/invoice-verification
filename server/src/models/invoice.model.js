import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import * as billModel from './bill.model.js';
import * as xmlModel from './xml.model.js';
import { computeReconciliationState } from '../services/bill.service.js';
import { reconcileXmlWithPortal } from '../services/xml-reconciliation.service.js';
export async function audit(c, userId, invoiceId, action, details = {}) {
  await c.query(
    'INSERT INTO audit_logs(id,user_id,invoice_id,action,details) VALUES($1,$2,$3,$4,$5)',
    [randomUUID(), userId, invoiceId, action, details],
  );
}
export async function insertDocument(c, doc, userId, purpose) {
  const id = randomUUID();
  await c.query(
    'INSERT INTO documents(id,owner_id,original_name,storage_key,mime_type,byte_size,sha256,purpose) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [id, userId, doc.name, doc.key, doc.mime, doc.size, doc.hash, purpose],
  );
  return id;
}
export async function createInvoice(c, userId, documentId) {
  const id = randomUUID();
  await c.query('INSERT INTO invoices(id,owner_id,document_id) VALUES($1,$2,$3)', [
    id,
    userId,
    documentId,
  ]);
  await audit(c, userId, id, 'document_uploaded');
  return id;
}
export async function getInvoice(c, id, owner, lock = false) {
  return (
    await c.query(
      `SELECT i.*, d.original_name, d.mime_type, d.byte_size FROM invoices i JOIN documents d ON d.id=i.document_id WHERE i.id=$1 AND i.owner_id=$2 ${lock ? 'FOR UPDATE OF i' : ''}`,
      [id, owner],
    )
  ).rows[0];
}
export async function duplicate(c, id, data) {
  if (!data.sellerTaxCode || !data.symbol || !data.number) return false;
  return (
    (
      await c.query(
        "SELECT 1 FROM invoices WHERE id<>$1 AND owner_id=(SELECT owner_id FROM invoices WHERE id=$1) AND seller_tax_code=$2 AND regexp_replace(invoice_symbol,'^[1-6](?=[CK])','')=regexp_replace($3,'^[1-6](?=[CK])','') AND ltrim(invoice_number,'0')=ltrim($4,'0') LIMIT 1",
        [id, data.sellerTaxCode, data.symbol, data.number],
      )
    ).rowCount > 0
  );
}
export async function saveData(c, id, data, version, validation) {
  await c.query(
    "UPDATE invoices SET data=$2,data_version=$3,seller_tax_code=$4,invoice_symbol=$5,invoice_number=$6,invoice_date=$7,total_amount=$8,validation_state=$9,processing_state='ready',processing_error=NULL,updated_at=now() WHERE id=$1",
    [
      id,
      data,
      version,
      data.sellerTaxCode || null,
      data.symbol || null,
      data.number || null,
      data.date || null,
      data.total || null,
      validation.state,
    ],
  );
  await c.query('DELETE FROM invoice_items WHERE invoice_id=$1', [id]);
  for (const [i, it] of data.items.entries())
    await c.query(
      'INSERT INTO invoice_items(id,invoice_id,position,description,unit,quantity,unit_price,amount,tax_rate,tax_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        randomUUID(),
        id,
        i + 1,
        it.description,
        it.unit,
        it.quantity || null,
        it.unitPrice || null,
        it.amount || null,
        it.taxRate,
        it.taxAmount || null,
      ],
    );
  for (const f of validation.findings)
    await c.query(
      'INSERT INTO validation_findings(id,invoice_id,invoice_version,severity,code,field,message) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [randomUUID(), id, version, f.severity, f.code, f.field, f.message],
    );
}
export async function detail(id, owner) {
  const invoice = await getInvoice(pool, id, owner);
  if (!invoice) return null;
  const [
    findings,
    checks,
    events,
    runs,
    purchaseBill,
    billReconciliations,
    xmlReference,
    xmlReconciliations,
    connectorSession,
  ] = await Promise.all([
    pool.query(
      'SELECT * FROM validation_findings WHERE invoice_id=$1 AND invoice_version=$2 ORDER BY severity,created_at',
      [id, invoice.data_version],
    ),
    pool.query(
      'SELECT v.*,d.original_name AS evidence_name FROM verification_checks v LEFT JOIN documents d ON d.id=v.evidence_document_id WHERE v.invoice_id=$1 ORDER BY v.created_at DESC',
      [id],
    ),
    pool.query(
      'SELECT a.*,u.name AS actor FROM audit_logs a JOIN users u ON u.id=a.user_id WHERE a.invoice_id=$1 ORDER BY a.created_at DESC LIMIT 100',
      [id],
    ),
    pool.query(
      'SELECT id,method,extracted_data,metadata,status,created_at FROM extraction_runs WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 1',
      [id],
    ),
    billModel.getBillByInvoice(pool, id, owner),
    billModel.listReconciliations(pool, id),
    xmlModel.getXmlReferenceByInvoice(pool, id, owner),
    xmlModel.listXmlReconciliations(pool, id),
    xmlModel.latestConnectorSessionForInvoice(pool, id),
  ]);
  const billReconciliation = computeReconciliationState({
    invoice,
    bill: purchaseBill,
    history: billReconciliations,
  });
  const latestXmlReconciliation = xmlReconciliations[0] || null;
  const xmlReconciliation = xmlReference
    ? latestXmlReconciliation || {
        status: ['queued', 'processing'].includes(invoice.processing_state)
          ? 'PENDING'
          : 'INSUFFICIENT_DATA',
        summary: {
          totalFields: 0,
          matched: 0,
          mismatched: 0,
          missing: 0,
          unreadable: 0,
          notApplicable: 0,
          unresolvedApplicable: 0,
          itemCountPdf: (invoice.data?.items || []).length,
          itemCountXml: (xmlReference.data?.items || []).length,
          matchedItems: 0,
          mismatchedItems: 0,
          missingItems: 0,
        },
        fields: [],
        items: [],
        billSnapshot: null,
      }
    : null;
  const enrichedChecks = checks.rows.map((chk) => {
    if (
      chk.kind === 'xml_portal' &&
      xmlReference &&
      chk.result?.portalReturned &&
      chk.result?.portalXmlReconciliation?.summary?.schemaVersion !== 2 &&
      chk.result?.xmlVersion === xmlReference.version &&
      chk.result?.xmlSha256 === xmlReference.xml_sha256
    ) {
      return {
        ...chk,
        result: {
          ...chk.result,
          portalXmlReconciliation: reconcileXmlWithPortal({
            xmlData: xmlReference.data || null,
            portalReturned: chk.result.portalReturned,
            xmlSupplied: chk.result.portalDisplayed || chk.result.xmlSupplied || null,
          }),
        },
      };
    }
    return chk;
  });
  const latestFailure =
    invoice.processing_state === 'failed'
      ? events.rows.find((event) => event.action === 'extraction_failed')
      : null;
  return {
    ...invoice,
    extractionError: latestFailure
      ? { id: latestFailure.id, code: latestFailure.details?.code || 'EXTRACTION_ERROR' }
      : null,
    findings: findings.rows,
    checks: enrichedChecks,
    events: events.rows,
    extraction: runs.rows[0] || null,
    purchaseBill,
    billReconciliation,
    xmlReference,
    xmlReconciliation,
    xmlReconciliationHistory: xmlReconciliations,
    connectorSession,
  };
}
async function attachBillReconciliationStatus(rows) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const [{ billsByInvoice, latestByInvoice }, { xmlRefsByInvoice, latestXmlRecByInvoice }] =
    await Promise.all([
      billModel.latestReconciliationsForInvoices(pool, ids),
      xmlModel.latestXmlReconciliationsForInvoices(pool, ids),
    ]);
  for (const r of rows) {
    const bill = billsByInvoice.get(r.id) || null;
    const latest = latestByInvoice.get(r.id) || null;
    const state = computeReconciliationState({
      invoice: r,
      bill,
      history: latest ? [latest] : [],
    });
    r.bill_reconciliation_status = state ? state.status : null;
    const xmlRef = xmlRefsByInvoice.get(r.id) || null;
    const latestXmlRec = latestXmlRecByInvoice.get(r.id) || null;
    r.xml_reference_present = Boolean(xmlRef);
    r.xml_reconciliation_status = xmlRef
      ? latestXmlRec?.status ||
        (['queued', 'processing'].includes(r.processing_state) ? 'PENDING' : null)
      : null;
  }
  return rows;
}
export async function list(owner, { q = '', status = '', page = 1 } = {}) {
  const values = [owner],
    where = ['i.owner_id=$1'];
  if (q) {
    values.push('%' + q.slice(0, 100) + '%');
    where.push(
      `(i.seller_tax_code ILIKE $${values.length} OR i.invoice_number ILIKE $${values.length} OR i.data->>'sellerName' ILIKE $${values.length} OR d.original_name ILIKE $${values.length})`,
    );
  }
  if (['draft', 'pending', 'accepted', 'rejected'].includes(status)) {
    values.push(status);
    where.push(`i.review_state=$${values.length}`);
  }
  const w = where.join(' AND '),
    count = (
      await pool.query(
        `SELECT count(*) FROM invoices i JOIN documents d ON d.id=i.document_id WHERE ${w}`,
        values,
      )
    ).rows[0].count;
  const n = Math.max(1, Math.min(100000, Number.parseInt(page) || 1));
  values.push(20, (n - 1) * 20);
  const rows = (
    await pool.query(
      `SELECT i.*,d.original_name FROM invoices i JOIN documents d ON d.id=i.document_id WHERE ${w} ORDER BY i.created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    )
  ).rows;
  await attachBillReconciliationStatus(rows);
  return { items: rows, total: Number(count), page: n, pageSize: 20 };
}
export async function dashboard(owner) {
  const { rows } = await pool.query(
    "SELECT count(*)::int AS total,count(*) FILTER(WHERE review_state='pending')::int AS pending,count(*) FILTER(WHERE review_state='accepted')::int AS accepted,count(*) FILTER(WHERE validation_state='errors')::int AS errors,coalesce(sum(total_amount) FILTER(WHERE processing_state='ready'),0)::text AS amount FROM invoices WHERE owner_id=$1",
    [owner],
  );
  return { ...rows[0], recent: (await list(owner)).items.slice(0, 6) };
}
export async function checks(c, id) {
  return (
    await c.query(
      'SELECT * FROM verification_checks WHERE invoice_id=$1 ORDER BY created_at DESC',
      [id],
    )
  ).rows;
}
export async function insertCheck(
  c,
  {
    id,
    user,
    version,
    kind,
    method,
    outcome,
    source,
    query,
    result = {},
    note = '',
    evidence = null,
    checkedAt = null,
  },
) {
  const checkId = randomUUID();
  await c.query(
    'INSERT INTO verification_checks(id,invoice_id,user_id,invoice_version,kind,method,outcome,source,query_snapshot,result,note,evidence_document_id,checked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,coalesce($13::timestamptz,now()))',
    [
      checkId,
      id,
      user,
      version,
      kind,
      method,
      outcome,
      source,
      query,
      result,
      note,
      evidence,
      checkedAt,
    ],
  );
  await audit(c, user, id, 'verification_recorded', { kind, method, outcome, version });
  return checkId;
}
export async function history(owner, { page = 1, pageSize = 20 } = {}) {
  const n = Math.max(1, Math.min(100000, Number.parseInt(page) || 1));
  const size = Math.max(1, Math.min(100, Number.parseInt(pageSize) || 20));
  const [countRes, rowsRes] = await Promise.all([
    pool.query(
      `SELECT count(DISTINCT a.invoice_id)::int AS total
       FROM audit_logs a
       JOIN invoices i ON i.id=a.invoice_id
       WHERE a.user_id=$1 AND i.owner_id=$1 AND a.invoice_id IS NOT NULL`,
      [owner],
    ),
    pool.query(
      `WITH latest_activity AS (
         SELECT a.invoice_id, MAX(a.created_at) AS latest_activity_at
         FROM audit_logs a
         JOIN invoices i ON i.id=a.invoice_id
         WHERE a.user_id=$1 AND i.owner_id=$1 AND a.invoice_id IS NOT NULL
         GROUP BY a.invoice_id
       )
       SELECT i.*, i.id AS invoice_id, d.original_name, la.latest_activity_at
       FROM latest_activity la
       JOIN invoices i ON i.id=la.invoice_id
       JOIN documents d ON d.id=i.document_id
       ORDER BY la.latest_activity_at DESC, i.created_at DESC, i.id DESC
       LIMIT $2 OFFSET $3`,
      [owner, size, (n - 1) * size],
    ),
  ]);
  const rows = rowsRes.rows;
  await attachBillReconciliationStatus(rows);
  return {
    items: rows,
    total: countRes.rows[0]?.total || 0,
    page: n,
    pageSize: size,
  };
}
