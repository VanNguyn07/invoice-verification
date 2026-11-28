BEGIN;
-- 	Lịch sử migration
CREATE TABLE IF NOT EXISTS schema_migrations (
name text PRIMARY KEY, 
applied_at timestamptz NOT NULL DEFAULT now());

-- 	Tài khoản
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, 
 name text NOT NULL, 
 email text NOT NULL UNIQUE, 
 password_hash text NOT NULL,
 role text NOT NULL DEFAULT 'operator' CHECK (role='operator'), 
 created_at timestamptz NOT NULL DEFAULT now()
);
-- 	Phiên đăng nhập
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash text PRIMARY KEY, 
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, 
 created_at timestamptz NOT NULL DEFAULT now()
);

-- 	Thông tin file
CREATE TABLE IF NOT EXISTS documents (
 id uuid PRIMARY KEY, 
 owner_id uuid NOT NULL REFERENCES users(id), 
 original_name text NOT NULL,
 storage_key text NOT NULL UNIQUE, 
 mime_type text NOT NULL, 
 byte_size bigint NOT NULL, 
 sha256 text NOT NULL,
 purpose text NOT NULL CHECK (purpose IN ('invoice','evidence')), 
 created_at timestamptz NOT NULL DEFAULT now()
);

-- Hồ sơ hóa đơn
CREATE TABLE IF NOT EXISTS invoices (
 id uuid PRIMARY KEY, 
 owner_id uuid NOT NULL REFERENCES users(id), 
 document_id uuid NOT NULL REFERENCES documents(id),
 data jsonb NOT NULL DEFAULT '{}', 
 data_version integer NOT NULL DEFAULT 1,
 seller_tax_code text, 
 invoice_symbol text, 
 invoice_number text, 
 invoice_date date, 
 total_amount numeric(24,2),
 processing_state text NOT NULL DEFAULT 'queued' CHECK (processing_state IN ('queued','processing','ready','failed')),
 validation_state text NOT NULL DEFAULT 'unchecked' CHECK (validation_state IN ('unchecked','errors','warnings','passed')),
 review_state text NOT NULL DEFAULT 'draft' CHECK (review_state IN ('draft','pending','accepted','rejected')),
 processing_error text, 
 created_at timestamptz NOT NULL DEFAULT now(), 
 updated_at timestamptz NOT NULL DEFAULT now()
);

-- Các dòng hàng
CREATE TABLE IF NOT EXISTS invoice_items (
 id uuid PRIMARY KEY, 
 invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, 
 position integer NOT NULL,
 description text NOT NULL DEFAULT '', 
 unit text, 
 quantity numeric(24,6), 
 unit_price numeric(24,6), 
 amount numeric(24,2),
 tax_rate text, 
 tax_amount numeric(24,2), 
 UNIQUE(invoice_id,position)
);

-- Kết quả trích xuất
CREATE TABLE IF NOT EXISTS extraction_runs (
 id uuid PRIMARY KEY, 
 invoice_id uuid NOT NULL REFERENCES invoices(id), 
 method text NOT NULL,
 raw_text text, 
 extracted_data jsonb NOT NULL DEFAULT '{}', 
 metadata jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL, 
 created_at timestamptz NOT NULL DEFAULT now()
);

-- Lỗi và cảnh báo
CREATE TABLE IF NOT EXISTS validation_findings (
 id uuid PRIMARY KEY, invoice_id uuid NOT NULL REFERENCES invoices(id), 
 invoice_version integer NOT NULL,
 severity text NOT NULL CHECK (severity IN ('error','warning')), 
 code text NOT NULL, field text, message text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- 	Kết quả đối chiếu
CREATE TABLE IF NOT EXISTS verification_checks (
 id uuid PRIMARY KEY, 
 invoice_id uuid NOT NULL REFERENCES invoices(id), 
 user_id uuid NOT NULL REFERENCES users(id),
 invoice_version integer NOT NULL, 
 kind text NOT NULL CHECK (kind IN ('company','invoice')),
 method text NOT NULL CHECK (method IN ('backend','manual')), 
 outcome text NOT NULL, 
 source text NOT NULL,
 query_snapshot jsonb NOT NULL, result jsonb NOT NULL DEFAULT '{}', note text, 
--  query_snapshot is Dữ liệu dùng để tra cứu tại thời điểm đó
 evidence_document_id uuid REFERENCES documents(id), 
 checked_at timestamptz NOT NULL DEFAULT now(), 
-- checked_at là thời điểm đối chiếu
 created_at timestamptz NOT NULL DEFAULT now()
);

-- 	Lịch sử xét duyệt
CREATE TABLE IF NOT EXISTS review_events (
 id uuid PRIMARY KEY, 
 invoice_id uuid NOT NULL REFERENCES invoices(id), 
 user_id uuid NOT NULL REFERENCES users(id),
 invoice_version integer NOT NULL, 
 action text NOT NULL, 
 reason text NOT NULL DEFAULT '', 
 created_at timestamptz NOT NULL DEFAULT now()
);

-- 	Nhật ký thao tác
CREATE TABLE IF NOT EXISTS audit_logs (
 id uuid PRIMARY KEY, 
 invoice_id uuid REFERENCES invoices(id), 
 user_id uuid NOT NULL REFERENCES users(id),
 action text NOT NULL, 
 details jsonb NOT NULL DEFAULT '{}', 
 created_at timestamptz NOT NULL DEFAULT now()
);


INSERT INTO schema_migrations(name) VALUES ('001_initial') ON CONFLICT DO NOTHING;
COMMIT;


CREATE INDEX IF NOT EXISTS invoices_owner_created ON invoices(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_duplicate_key ON invoices(seller_tax_code,invoice_symbol,invoice_number);