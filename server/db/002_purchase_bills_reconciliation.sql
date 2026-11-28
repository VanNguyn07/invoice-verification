BEGIN;
CREATE TABLE IF NOT EXISTS purchase_bills (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES users(id),
 invoice_id uuid NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
 data jsonb NOT NULL DEFAULT '{}',
 data_version integer NOT NULL DEFAULT 1,
 seller_name text,
 seller_tax_code text,
 total_amount numeric(24,2) NOT NULL DEFAULT 0,
 source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','excel')),
 source_file_name text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_bills_owner_invoice ON purchase_bills(owner_id, invoice_id);

CREATE TABLE IF NOT EXISTS purchase_bill_items (
 id uuid PRIMARY KEY,
 bill_id uuid NOT NULL REFERENCES purchase_bills(id) ON DELETE CASCADE,
 position integer NOT NULL,
 description text NOT NULL,
 quantity numeric(24,6) NOT NULL,
 unit_price numeric(24,6) NOT NULL,
 line_total numeric(24,2) NOT NULL,
 excel_amount numeric(24,2),
 UNIQUE(bill_id, position)
);

CREATE TABLE IF NOT EXISTS bill_reconciliations (
 id uuid PRIMARY KEY,
 invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
 bill_id uuid NOT NULL REFERENCES purchase_bills(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id),
 bill_version integer NOT NULL,
 invoice_version integer NOT NULL,
 status text NOT NULL CHECK (status IN ('MATCHED','AMOUNT_MISMATCH','SELLER_TAX_CODE_MISMATCH','SELLER_UNIDENTIFIED','INSUFFICIENT_PDF_DATA')),
 matched_by text CHECK (matched_by IN ('tax_code','seller_name')),
 reason_code text NOT NULL,
 summary text NOT NULL,
 bill_total numeric(24,2),
 invoice_total numeric(24,2),
 difference_amount numeric(24,2),
 difference_direction text CHECK (difference_direction IN ('equal','invoice_higher','invoice_lower')),
 bill_snapshot jsonb NOT NULL DEFAULT '{}',
 invoice_snapshot jsonb NOT NULL DEFAULT '{}',
 trigger text NOT NULL DEFAULT 'auto' CHECK (trigger IN ('auto','manual_rerun')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bill_reconciliations_invoice_created ON bill_reconciliations(invoice_id, created_at DESC);

INSERT INTO schema_migrations(name) VALUES ('002_purchase_bills_reconciliation') ON CONFLICT DO NOTHING;
COMMIT;
