DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'documents'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE documents DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE documents
    ADD CONSTRAINT documents_purpose_check
    CHECK (purpose IN ('invoice', 'evidence', 'xml_reference'));

  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'verification_checks'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) LIKE '%kind%' OR pg_get_constraintdef(oid) LIKE '%method%')
  LOOP
    EXECUTE format('ALTER TABLE verification_checks DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE verification_checks
    ADD CONSTRAINT verification_checks_kind_check
    CHECK (kind IN ('company', 'invoice', 'xml_portal'));

  ALTER TABLE verification_checks
    ADD CONSTRAINT verification_checks_method_check
    CHECK (method IN ('backend', 'manual', 'extension_dom'));
END $$;

CREATE TABLE IF NOT EXISTS invoice_xml_references (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1,
  xml_sha256 char(64) NOT NULL,
  extracted_json jsonb NOT NULL,
  preview_json jsonb NOT NULL,
  extras_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  signature_present boolean NOT NULL DEFAULT false,
  digital_signature_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xml_reconciliations (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  xml_reference_id uuid REFERENCES invoice_xml_references(id) ON DELETE SET NULL,
  invoice_version integer NOT NULL,
  xml_version integer NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('extraction', 'pdf_updated', 'xml_replaced', 'manual')),
  status text NOT NULL CHECK (status IN ('MATCHED', 'MISMATCHED', 'INSUFFICIENT_DATA', 'PENDING')),
  summary_json jsonb NOT NULL,
  fields_json jsonb NOT NULL,
  items_json jsonb NOT NULL,
  bill_snapshot_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connector_verification_sessions (
  id uuid PRIMARY KEY,
  token_hash char(64) NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  xml_reference_id uuid NOT NULL REFERENCES invoice_xml_references(id) ON DELETE CASCADE,
  invoice_version integer NOT NULL,
  xml_version integer NOT NULL,
  xml_sha256 char(64) NOT NULL,
  expected_identity jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'completed', 'expired', 'mismatched', 'rejected')),
  portal_url text NOT NULL DEFAULT 'https://hoadondientu.gdt.gov.vn/',
  submission_fingerprint char(64),
  result_check_id uuid REFERENCES verification_checks(id) ON DELETE SET NULL,
  error_code text,
  error_message text,
  expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_xml_refs_owner_invoice
  ON invoice_xml_references(owner_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_xml_reconciliations_invoice_created
  ON xml_reconciliations(invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_connector_sessions_invoice_created
  ON connector_verification_sessions(invoice_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_connector_sessions_fingerprint
  ON connector_verification_sessions(owner_id, submission_fingerprint)
  WHERE submission_fingerprint IS NOT NULL AND state = 'completed';

INSERT INTO schema_migrations (name)
VALUES ('003_xml_reconciliation_and_connector')
ON CONFLICT DO NOTHING;
