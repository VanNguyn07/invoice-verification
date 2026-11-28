import { RefreshCw, Save, FileSpreadsheet, ArrowRight } from 'lucide-react';
import { Badge, Button, date, money } from './ui';
import PurchaseBillForm from './PurchaseBillForm';
import { reconciliationMeta } from '../utils/bill';

const toneContainers = {
  emerald: 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
  red: 'border-red-200 bg-red-50/80 text-red-950',
  amber: 'border-amber-200 bg-amber-50/80 text-amber-950',
  slate: 'border-slate-200 bg-slate-50 text-slate-800',
};

function DifferenceLine({ rec }) {
  if (!rec || rec.status !== 'AMOUNT_MISMATCH') return null;
  const dirText =
    rec.difference_direction === 'invoice_higher'
      ? `Hóa đơn cao hơn bill ${money(rec.difference_amount)} ₫`
      : `Hóa đơn thấp hơn bill ${money(rec.difference_amount)} ₫`;
  return (
    <p className="mt-2 text-xs font-medium">
      Tổng bill: <strong>{money(rec.bill_total)} ₫</strong> · Tổng hóa đơn:{' '}
      <strong>{money(rec.invoice_total)} ₫</strong> · <span>{dirText}</span>
    </p>
  );
}

export function BillReconciliationBanner({ state, onOpenTab }) {
  const { invoice, busy, rerunBillReconciliation } = state;
  const rec = invoice?.billReconciliation;
  if (!rec) return null;

  const meta = reconciliationMeta[rec.status] || {
    label: rec.status,
    tone: 'slate',
    description: rec.summary,
  };

  return (
    <div className={`mb-6 rounded-2xl border p-5 ${toneContainers[meta.tone] || toneContainers.slate}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-widest opacity-70">
              Đối chiếu bill mua hàng
            </span>
            <Badge state={rec.status}>{meta.label}</Badge>
            <span className="text-[11px] opacity-70">
              Bill v{rec.currentBillVersion} · Hóa đơn v{rec.currentInvoiceVersion}
            </span>
          </div>
          <p className="mt-2 text-xs leading-6">{rec.summary}</p>
          <DifferenceLine rec={rec} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rec.status === 'NEEDS_RECONCILIATION' && (
            <Button
              type="button"
              busy={busy}
              disabled={state.dirty || state.billDirty}
              onClick={rerunBillReconciliation}
            >
              <RefreshCw size={14} />
              Đối chiếu lại
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onOpenTab}>
            Chi tiết đối chiếu bill
            <ArrowRight size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function BillReconciliation({ state }) {
  const {
    invoice,
    billDraft,
    billDirty,
    billFieldErrors,
    billWarnings,
    importingBill,
    billImportError,
    busy,
    dirty,
    startBill,
    updateBill,
    updateBillItem,
    addBillItem,
    removeBillItem,
    importBillExcel,
    saveBill,
    rerunBillReconciliation,
  } = state;

  const editable = invoice.review_state === 'draft';
  const rec = invoice.billReconciliation;
  const history = rec?.history || [];
  const meta = rec ? reconciliationMeta[rec.status] : null;
  const canRerun =
    !!invoice.purchaseBill &&
    !['queued', 'processing'].includes(invoice.processing_state) &&
    !dirty &&
    !billDirty;

  return (
    <div className="space-y-7">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs leading-6 text-slate-600">
        Kết quả <strong>Đối chiếu bill mua hàng</strong> được quản lý và lưu lịch sử riêng biệt,
        không thay thế hoặc gộp chung với kết quả <strong>Xác minh qua cổng thuế</strong> ở tab Cổng
        thuế.
      </div>

      {rec ? (
        <section className={`rounded-2xl border p-5 ${toneContainers[meta?.tone || 'slate']}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">Kết quả đối chiếu hiện tại</h3>
                <Badge state={rec.status}>{meta?.label || rec.status}</Badge>
              </div>
              <p className="mt-2 text-xs leading-6">{rec.summary}</p>
              <DifferenceLine rec={rec} />
              {rec.staleReasons?.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs leading-6">
                  {rec.staleReasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>
            <Button
              type="button"
              busy={busy}
              disabled={!canRerun}
              onClick={rerunBillReconciliation}
            >
              <RefreshCw size={14} />
              Đối chiếu lại
            </Button>
          </div>

          {(dirty || billDirty) && (
            <p className="mt-3 text-[11px] font-medium text-amber-900">
              Lưu các thay đổi của bill mua hàng và hóa đơn trước khi bấm Đối chiếu lại.
            </p>
          )}

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-black/5 bg-white/80 p-3.5 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                MST bên bán
              </p>
              <p className="mt-1.5 text-slate-600">
                Bill: <strong className="text-slate-900">{invoice.purchaseBill?.sellerTaxCode || '—'}</strong>
              </p>
              <p className="mt-1 text-slate-600">
                Hóa đơn: <strong className="text-slate-900">{invoice.data?.sellerTaxCode || '—'}</strong>
              </p>
            </div>
            <div className="rounded-xl border border-black/5 bg-white/80 p-3.5 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Tên bên bán
              </p>
              <p className="mt-1.5 truncate text-slate-600" title={invoice.purchaseBill?.sellerName || ''}>
                Bill: <strong className="text-slate-900">{invoice.purchaseBill?.sellerName || '—'}</strong>
              </p>
              <p className="mt-1 truncate text-slate-600" title={invoice.data?.sellerName || ''}>
                Hóa đơn: <strong className="text-slate-900">{invoice.data?.sellerName || '—'}</strong>
              </p>
            </div>
            <div className="rounded-xl border border-black/5 bg-white/80 p-3.5 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Tổng thanh toán (VND)
              </p>
              <p className="mt-1.5 text-slate-600">
                Bill:{' '}
                <strong className="font-mono text-slate-900">
                  {money(invoice.purchaseBill?.totalAmount)} ₫
                </strong>
              </p>
              <p className="mt-1 text-slate-600">
                Hóa đơn:{' '}
                <strong className="font-mono text-slate-900">
                  {money(invoice.data?.total)} ₫
                </strong>
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            Hồ sơ này chưa có bill mua hàng đi kèm
          </p>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            Bạn có thể bổ sung bill mua hàng (nhập tay hoặc import Excel) để hệ thống tự động đối
            chiếu với hóa đơn hiện tại.
          </p>
          {!billDraft && editable && (
            <Button type="button" className="mt-4" onClick={startBill}>
              <FileSpreadsheet size={15} />
              Nhập bill mua hàng
            </Button>
          )}
        </section>
      )}

      {billDraft && (
        <section className="rounded-2xl border border-slate-200 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <span className="text-xs text-slate-500">
              {invoice.purchaseBill
                ? `Bill phiên bản ${invoice.purchaseBill.data_version}${billDirty ? ' · Có thay đổi chưa lưu' : ''}`
                : 'Bill mua hàng mới (chưa lưu)'}
            </span>
            {editable && (
              <Button
                type="button"
                busy={busy}
                disabled={!billDirty && !!invoice.purchaseBill}
                onClick={saveBill}
              >
                <Save size={14} />
                {invoice.purchaseBill ? 'Lưu bill mua hàng' : 'Lưu bill & đối chiếu'}
              </Button>
            )}
          </div>
          <PurchaseBillForm
            bill={billDraft}
            onChangeField={updateBill}
            onChangeItem={updateBillItem}
            onAddItem={addBillItem}
            onRemoveItem={removeBillItem}
            onImportExcel={editable ? importBillExcel : null}
            importing={importingBill}
            importError={billImportError}
            fieldErrors={billFieldErrors}
            warnings={billWarnings}
            disabled={!editable || busy}
          />
        </section>
      )}

      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Lịch sử đối chiếu bill · {history.length} lượt
        </h3>
        {!history.length ? (
          <p className="rounded-xl bg-slate-50 p-5 text-xs text-slate-400">
            Chưa có lượt đối chiếu bill nào được ghi nhận cho hồ sơ này.
          </p>
        ) : (
          <div className="space-y-3">
            {history.map((item) => {
              const itemMeta = reconciliationMeta[item.status] || { label: item.status };
              const isStaleItem =
                invoice.purchaseBill &&
                (Number(item.bill_version) !== Number(invoice.purchaseBill.data_version) ||
                  String(item.invoice_snapshot?.sellerName || '').trim() !==
                    String(invoice.data?.sellerName || '').trim() ||
                  String(item.invoice_snapshot?.sellerTaxCode || '').trim() !==
                    String(invoice.data?.sellerTaxCode || '').trim() ||
                  String(item.invoice_snapshot?.total || '').trim() !==
                    String(invoice.data?.total || '').trim());

              return (
                <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge state={item.status}>{itemMeta.label}</Badge>
                    <span className="text-[11px] text-slate-500">
                      Bill v{item.bill_version} · Hóa đơn v{item.invoice_version} ·{' '}
                      {item.trigger === 'auto' ? 'Tự động' : 'Đối chiếu lại'}
                    </span>
                    {isStaleItem && (
                      <span className="text-[10px] font-medium text-amber-700">
                        Phiên bản tham chiếu cũ
                      </span>
                    )}
                  </div>
                  <p className="mt-2.5 text-xs leading-6 text-slate-700">{item.summary}</p>
                  <DifferenceLine rec={item} />
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-[10px] text-slate-400">
                    <time>{date(item.created_at)}</time>
                    {item.matched_by && (
                      <span>
                        Khớp bên bán theo:{' '}
                        {item.matched_by === 'tax_code' ? 'MST bên bán' : 'Tên bên bán'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
