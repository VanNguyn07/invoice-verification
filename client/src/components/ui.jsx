import { LoaderCircle, AlertCircle, ArrowUpRight, CheckCircle2, X } from 'lucide-react';
export const money = (v) =>
  v == null || v === ''
    ? '—'
    : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(Number(v));
export const date = (v) =>
  v
    ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(
        new Date(v),
      )
    : '—';
export const reviewLabels = {
  draft: 'Bản nháp',
  pending: 'Chờ xét duyệt',
  accepted: 'Chấp nhận nội bộ',
  rejected: 'Đã từ chối',
};
export function Badge({ state, children }) {
  const styles = {
    draft: 'bg-slate-100 text-slate-600',
    pending: 'bg-amber-50 text-amber-800',
    accepted: 'bg-emerald-50 text-emerald-800',
    rejected: 'bg-red-50 text-red-700',
    errors: 'bg-red-50 text-red-700',
    warnings: 'bg-amber-50 text-amber-800',
    passed: 'bg-emerald-50 text-emerald-800',
    FOUND: 'bg-emerald-50 text-emerald-800',
    MATCH: 'bg-emerald-50 text-emerald-800',
    MISMATCH: 'bg-red-50 text-red-700',
    NOT_FOUND: 'bg-red-50 text-red-700',
    ERROR: 'bg-red-50 text-red-700',
    MATCHED: 'bg-emerald-50 text-emerald-800',
    MISMATCHED: 'bg-red-50 text-red-700',
    INSUFFICIENT_DATA: 'bg-amber-50 text-amber-800',
    AMOUNT_MISMATCH: 'bg-red-50 text-red-700',
    SELLER_TAX_CODE_MISMATCH: 'bg-red-50 text-red-700',
    SELLER_UNIDENTIFIED: 'bg-amber-50 text-amber-800',
    INSUFFICIENT_PDF_DATA: 'bg-slate-100 text-slate-700',
    NEEDS_RECONCILIATION: 'bg-amber-50 text-amber-800',
    PENDING: 'bg-slate-100 text-slate-600',
    matched: 'bg-emerald-50 text-emerald-800',
    mismatched: 'bg-red-50 text-red-700',
    missing: 'bg-amber-50 text-amber-800',
    unreadable: 'bg-slate-100 text-slate-600',
    not_applicable: 'bg-slate-50 text-slate-500',
  };
  return (
    <span
      className={
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ' +
        (styles[state] || 'bg-slate-100 text-slate-600')
      }
    >
      <span className="size-1.5 rounded-full bg-current opacity-60" />
      {children || reviewLabels[state] || state}
    </span>
  );
}
export function Button({ children, variant = 'primary', className = '', busy = false, ...props }) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={`btn ${variant === 'primary' ? 'btn-primary' : variant === 'danger' ? 'btn-danger' : 'btn-secondary'} ${className}`}
    >
      {busy && <LoaderCircle size={16} className="animate-spin" />}
      {children}
    </button>
  );
}
export function Alert({ children, success = false }) {
  return children ? (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-xl border p-4 text-sm leading-6 ${success ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-100 bg-red-50 text-red-800'}`}
    >
      {success ? (
        <CheckCircle2 size={18} className="mt-1 shrink-0" />
      ) : (
        <AlertCircle size={18} className="mt-1 shrink-0" />
      )}
      <div>{children}</div>
    </div>
  ) : null;
}
export function Loading() {
  return (
    <div className="flex min-h-60 items-center justify-center gap-3 text-sm text-slate-500">
      <LoaderCircle size={20} className="animate-spin" />
      Đang tải dữ liệu…
    </div>
  );
}
export function Empty({ title = 'Chưa có hồ sơ', children }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-8 py-14 text-center">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
        <ArrowUpRight size={24} />
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      <div className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">{children}</div>
    </div>
  );
}
export function PageHeading({ eyebrow, title, description, children }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        <div className="mb-2 text-[10px] font-bold uppercase tracking-[.19em] text-emerald-800">
          {eyebrow || 'KHÔNG GIAN LÀM VIỆC'}
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && (
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}
export function Field({ label, value, onChange, type = 'text', disabled = false, hint }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-slate-600">{label}</span>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="input"
      />
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}
export function Modal({ title, onClose, children, wide = false }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`max-h-[90vh] w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} overflow-y-auto rounded-2xl bg-white shadow-2xl`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 p-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label="Đóng" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-5 p-6">{children}</div>
      </div>
    </div>
  );
}
