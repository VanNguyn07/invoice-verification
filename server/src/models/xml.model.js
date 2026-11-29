import { randomUUID } from 'node:crypto';

function formatXmlRef(row) {
  if (!row) return null;
  return {
    id: row.id,
    invoice_id: row.invoice_id,
    owner_id: row.owner_id,
    document_id: row.document_id,
    version: row.version,
    xml_sha256: row.xml_sha256,
    data: row.extracted_json,
    preview: row.preview_json,
    extras: row.extras_json || {},
    signature_present: Boolean(row.signature_present),
    digital_signature_verified: Boolean(row.digital_signature_verified),
    original_name: row.original_name || null,
    mime_type: row.mime_type || 'application/xml',
    byte_size: row.byte_size ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function formatConnectorSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    invoice_id: row.invoice_id,
    xml_reference_id: row.xml_reference_id,
    invoice_version: row.invoice_version,
    xml_version: row.xml_version,
    xml_sha256: row.xml_sha256,
    expected_identity: row.expected_identity,
    state: row.state,
    portal_url: row.portal_url,
    result_check_id: row.result_check_id,
    error_code: row.error_code,
    error_message: row.error_message,
    expires_at: row.expires_at,
    completed_at: row.completed_at,
    created_at: row.created_at,
  };
}

export async function upsertXmlReference(
  c,
  { ownerId, invoiceId, documentId, xmlSha256, extracted, existing = null },
) {
  const version = existing ? existing.version + 1 : 1;
  const id = existing ? existing.id : randomUUID();
  const signaturePresent = Boolean(extracted?.metadata?.xmlExtras?.hasSignatureNode);
  const { rows } = await c.query(
    `INSERT INTO invoice_xml_references(
       id, invoice_id, owner_id, document_id, version, xml_sha256,
       extracted_json, preview_json, extras_json, signature_present, digital_signature_verified
     )
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (invoice_id) DO UPDATE SET
       document_id = EXCLUDED.document_id,
       version = invoice_xml_references.version + 1,
       xml_sha256 = EXCLUDED.xml_sha256,
       extracted_json = EXCLUDED.extracted_json,
       preview_json = EXCLUDED.preview_json,
       extras_json = EXCLUDED.extras_json,
       signature_present = EXCLUDED.signature_present,
       digital_signature_verified = EXCLUDED.digital_signature_verified,
       updated_at = now()
     RETURNING *`,
    [
      id,
      invoiceId,
      ownerId,
      documentId,
      version,
      xmlSha256,
      extracted.data,
      extracted.metadata?.xmlPreview || {},
      extracted.metadata?.xmlExtras || {},
      signaturePresent,
      Boolean(extracted.metadata?.digitalSignatureVerified),
    ],
  );
  return getXmlReferenceByInvoice(c, invoiceId, ownerId, false) || formatXmlRef(rows[0]);
}

export async function getXmlReferenceByInvoice(c, invoiceId, ownerId = null, lock = false) {
  const params = [invoiceId];
  let where = 'x.invoice_id=$1';
  if (ownerId) {
    params.push(ownerId);
    where += ' AND x.owner_id=$2';
  }
  const { rows } = await c.query(
    `SELECT x.*, d.original_name, d.mime_type, d.byte_size
     FROM invoice_xml_references x
     JOIN documents d ON d.id = x.document_id
     WHERE ${where} ${lock ? 'FOR UPDATE OF x' : ''}`,
    params,
  );
  return formatXmlRef(rows[0]);
}

export async function insertXmlReconciliation(
  c,
  { invoiceId, ownerId, xmlReferenceId, invoiceVersion, xmlVersion, trigger, result },
) {
  const id = randomUUID();
  const { rows } = await c.query(
    `INSERT INTO xml_reconciliations(
       id, invoice_id, owner_id, xml_reference_id, invoice_version, xml_version,
       trigger, status, summary_json, fields_json, items_json, bill_snapshot_json
     )
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      id,
      invoiceId,
      ownerId,
      xmlReferenceId,
      invoiceVersion,
      xmlVersion,
      trigger,
      result.status,
      JSON.stringify(result.summary || {}),
      JSON.stringify(result.fields || []),
      JSON.stringify(result.items || []),
      result.billSnapshot ? JSON.stringify(result.billSnapshot) : null,
    ],
  );
  return formatXmlReconciliation(rows[0]);
}

export function formatXmlReconciliation(row) {
  if (!row) return null;
  return {
    id: row.id,
    invoice_id: row.invoice_id,
    xml_reference_id: row.xml_reference_id,
    invoice_version: row.invoice_version,
    xml_version: row.xml_version,
    trigger: row.trigger,
    status: row.status,
    summary: row.summary_json,
    fields: row.fields_json,
    items: row.items_json,
    billSnapshot: row.bill_snapshot_json || null,
    created_at: row.created_at,
  };
}

export async function listXmlReconciliations(c, invoiceId) {
  const { rows } = await c.query(
    'SELECT * FROM xml_reconciliations WHERE invoice_id=$1 ORDER BY created_at DESC LIMIT 30',
    [invoiceId],
  );
  return rows.map(formatXmlReconciliation);
}

export async function latestXmlReconciliationsForInvoices(c, invoiceIds) {
  if (!invoiceIds.length) return { xmlRefsByInvoice: new Map(), latestXmlRecByInvoice: new Map() };
  const [refsRes, recsRes] = await Promise.all([
    c.query(
      'SELECT invoice_id, version, signature_present FROM invoice_xml_references WHERE invoice_id = ANY($1::uuid[])',
      [invoiceIds],
    ),
    c.query(
      `SELECT DISTINCT ON (invoice_id) *
       FROM xml_reconciliations
       WHERE invoice_id = ANY($1::uuid[])
       ORDER BY invoice_id, created_at DESC`,
      [invoiceIds],
    ),
  ]);
  const xmlRefsByInvoice = new Map(refsRes.rows.map((r) => [r.invoice_id, r]));
  const latestXmlRecByInvoice = new Map(
    recsRes.rows.map((r) => [r.invoice_id, formatXmlReconciliation(r)]),
  );
  return { xmlRefsByInvoice, latestXmlRecByInvoice };
}

export async function createConnectorSession(
  c,
  {
    tokenHash,
    invoiceId,
    ownerId,
    xmlReferenceId,
    invoiceVersion,
    xmlVersion,
    xmlSha256,
    expectedIdentity,
    expiresAt,
  },
) {
  await c.query(
    "UPDATE connector_verification_sessions SET state='expired', error_code='SESSION_SUPERSEDED', error_message='Đã tạo phiên kiểm tra mới.' WHERE invoice_id=$1 AND state='pending'",
    [invoiceId],
  );
  const id = randomUUID();
  const { rows } = await c.query(
    `INSERT INTO connector_verification_sessions(
       id, token_hash, invoice_id, owner_id, xml_reference_id,
       invoice_version, xml_version, xml_sha256, expected_identity,
       state, expires_at
     )
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10)
     RETURNING *`,
    [
      id,
      tokenHash,
      invoiceId,
      ownerId,
      xmlReferenceId,
      invoiceVersion,
      xmlVersion,
      xmlSha256,
      expectedIdentity,
      expiresAt,
    ],
  );
  return formatConnectorSession(rows[0]);
}

export async function getConnectorSessionByTokenHash(c, tokenHash, lock = false) {
  const { rows } = await c.query(
    `SELECT * FROM connector_verification_sessions WHERE token_hash=$1 ${lock ? 'FOR UPDATE' : ''}`,
    [tokenHash],
  );
  return rows[0] || null;
}

export async function latestConnectorSessionForInvoice(c, invoiceId) {
  const { rows } = await c.query(
    `SELECT * FROM connector_verification_sessions
     WHERE invoice_id=$1
     ORDER BY created_at DESC
     LIMIT 1`,
    [invoiceId],
  );
  return formatConnectorSession(rows[0]);
}

export async function updateConnectorSession(
  c,
  id,
  { state, submissionFingerprint = null, resultCheckId = null, errorCode = null, errorMessage = null },
) {
  await c.query(
    `UPDATE connector_verification_sessions
     SET state=$2,
         submission_fingerprint=coalesce($3, submission_fingerprint),
         result_check_id=coalesce($4, result_check_id),
         error_code=$5,
         error_message=$6,
         completed_at=CASE WHEN $2='completed' THEN now() ELSE completed_at END
     WHERE id=$1`,
    [id, state, submissionFingerprint, resultCheckId, errorCode, errorMessage],
  );
}

export async function hasCompletedFingerprint(c, ownerId, fingerprint, excludeSessionId = null) {
  const { rowCount } = await c.query(
    `SELECT 1 FROM connector_verification_sessions
     WHERE owner_id=$1 AND submission_fingerprint=$2 AND state='completed'
       AND ($3::uuid IS NULL OR id <> $3::uuid)
     LIMIT 1`,
    [ownerId, fingerprint, excludeSessionId],
  );
  return rowCount > 0;
}

export async function getCompletedConnectorResult(c, session) {
  if (!session?.result_check_id) return null;
  const portalRes = await c.query(
    'SELECT id, outcome FROM verification_checks WHERE id=$1 LIMIT 1',
    [session.result_check_id],
  );
  const portalCheck = portalRes.rows[0];
  if (!portalCheck) return null;
  const companyRes = await c.query(
    `SELECT id, outcome FROM verification_checks
     WHERE invoice_id=$1 AND kind='company' AND result->>'sessionId'=$2
     ORDER BY checked_at DESC LIMIT 1`,
    [session.invoice_id, String(session.id)],
  );
  const companyCheck = companyRes.rows[0] || null;
  return {
    portalCheckId: portalCheck.id,
    xmlPortalOutcome: portalCheck.outcome,
    companyCheckId: companyCheck?.id || null,
    companyOutcome: companyCheck?.outcome || null,
  };
}
