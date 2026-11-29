import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  TriangleAlert,
  AlertCircle,
  Info,
  LoaderCircle,
  RefreshCw,
  ReceiptText,
  Trash2,
  Upload,
} from 'lucide-react';
import { Alert, Badge, Button, Modal, date, money } from './ui';
import PurchaseBillForm from './PurchaseBillForm';
import {
  reconciliationMeta,
  xmlReconciliationMeta,
  xmlFieldStatusMeta,
} from '../utils/bill';

const FILTER_OPTIONS = [
  ['all', 'Tất cả'],
  ['matched', 'Khớp'],
  ['mismatched', 'Sai lệch'],
  ['missing', 'Thiếu / Chưa đọc'],
  ['not_applicable', 'Không áp dụng'],
];

const GROUP_LABELS = {
  identity: 'Định danh',
  seller: 'Người bán',
  buyer: 'Người mua',
  payment: 'Thanh toán',
  tax: 'Thuế GTGT',
  discount_fee: 'Chiết khấu / Phí',
};

export function ReconciliationBanner({ state, onOpenTab, onOpenBillModal }) {
  const { invoice, busy, replaceXml } = state;
  const bannerXmlRef = useRef(null);
  const xmlRec = invoice?.xmlReconciliation;
  const billRec = invoice?.billReconciliation;
  const isProcessing = ['queued', 'processing'].includes(invoice?.processing_state);
  const editable = invoice?.review_state === 'draft';

  const xmlMeta = xmlRec ? xmlReconciliationMeta[xmlRec.status] || xmlReconciliationMeta.PENDING : null;
  const hasBillWarning =
    billRec && ['AMOUNT_MISMATCH', 'SELLER_TAX_CODE_MISMATCH'].includes(billRec.status);

  let boxClass = 'border-slate-200 bg-slate-50/70 text-slate-800';
  let Icon = Info;
  if (xmlRec?.status === 'MATCHED') {
    boxClass = 'border-emerald-200 bg-emerald-50/80 text-emerald-950';
    Icon = CheckCircle2;
  } else if (xmlRec?.status === 'MISMATCHED') {
    boxClass = 'border-red-200 bg-red-50/90 text-red-950';
    Icon = AlertCircle;
  } else if (xmlRec?.status === 'INSUFFICIENT_DATA') {
    boxClass = 'border-amber-200 bg-amber-50/80 text-amber-950';
    Icon = TriangleAlert;
  } else if (isProcessing) {
    boxClass = 'border-slate-200 bg-slate-50 text-slate-700';
    Icon = LoaderCircle;
  }

  return (
    <div
      className={`mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 ${boxClass}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={19} className={`mt-0.5 shrink-0 ${isProcessing ? 'animate-spin' : ''}`} />
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {xmlMeta ? (
              <Badge state={xmlRec.status}>{xmlMeta.label}</Badge>
            ) : (
              <Badge state="pending">Chưa có nguồn đối chiếu</Badge>
            )}
            {xmlRec?.summary && xmlRec.status !== 'PENDING' && (
              <span className="text-xs font-medium">
                {xmlRec.summary.matched}/{xmlRec.summary.totalFields} trường khớp ·{' '}
                {xmlRec.summary.mismatched} sai lệch
              </span>
            )}
            {billRec && (
              <Badge state={billRec.status}>
                {reconciliationMeta[billRec.status]?.label || billRec.status}
              </Badge>
            )}
          </div>
          <p className="text-xs leading-5 opacity-90">
            {xmlMeta
              ? xmlMeta.description
              : 'Hồ sơ hiện chỉ có dữ liệu trích xuất từ PDF. Bạn có thể bổ sung tệp XML (khuyến nghị) hoặc bill mua hàng bất kỳ lúc nào mà không cần tải lại PDF.'}
          </p>
          {hasBillWarning && (
            <p className="text-[11px] text-amber-900">
              Cảnh báo bổ sung (không chặn luồng chính): {reconciliationMeta[billRec.status]?.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {!xmlRec && editable && replaceXml && (
          <>
            <input
              ref={bannerXmlRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              aria-label="Thêm XML tham chiếu từ banner"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void replaceXml(file);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => bannerXmlRef.current?.click()}
            >
              <Upload size={14} />
              Thêm XML tham chiếu
            </Button>
          </>
        )}
        {xmlRec?.status === 'MATCHED' && !invoice?.purchaseBill && onOpenBillModal && (
          <Button type="button" variant="secondary" onClick={onOpenBillModal}>
            <ReceiptText size={14} />
            Thêm bill tùy chọn
          </Button>
        )}
        {onOpenTab && (
          <Button type="button" variant="secondary" onClick={onOpenTab}>
            Xem chi tiết đối chiếu
          </Button>
        )}
      </div>
    </div>
  );
}

export default function ReconciliationPanel({ state, openBillSignal = 0 }) {
  const {
    invoice,
    billDraft,
    billDirty,
    billFieldErrors,
    billWarnings,
    importingBill,
    billImportError,
    busy,
    startBill,
    updateBill,
    updateBillItem,
    addBillItem,
    removeBillItem,
    importBillExcel,
    saveBill,
    removeBill,
    clearBillDraft,
    rerunBillReconciliation,
    replaceXml,
  } = state;

  const [filter, setFilter] = useState('all');
  const [billModalOpen, setBillModalOpen] = useState(false);
  const xmlInputRef = useRef(null);

  useEffect(() => {
    if (openBillSignal > 0 && invoice.review_state === 'draft') {
      if (!billDraft) startBill();
      setBillModalOpen(true);
    }
  }, [openBillSignal]);

  const editable = invoice.review_state === 'draft';
  const xmlRec = invoice.xmlReconciliation;
  const xmlRef = invoice.xmlReference;
  const bill = invoice.purchaseBill;
  const billRec = invoice.billReconciliation;
  const isBillMismatch =
    billRec && ['AMOUNT_MISMATCH', 'SELLER_TAX_CODE_MISMATCH'].includes(billRec.status);

  const filteredFields = useMemo(() => {
    const list = xmlRec?.fields || [];
    if (filter === 'all') return list;
    if (filter === 'missing') return list.filter((f) => ['missing', 'unreadable'].includes(f.status));
    return list.filter((f) => f.status === filter);
  }, [xmlRec, filter]);

  async function handleBillSubmit(e) {
    e.preventDefault();
    const res = await saveBill();
    if (res) setBillModalOpen(false);
  }

  function openBillModal() {
    if (!billDraft) startBill();
    setBillModalOpen(true);
  }

  function closeBillModal() {
    clearBillDraft();
    setBillModalOpen(false);
  }

  return (
    <div className="space-y-6">
      {/* Khối 1: Đối chiếu tự động PDF - XML */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              1. Đối chiếu tự động PDF &amp; XML
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Chạy tự động khi trích xuất PDF, lưu sửa dữ liệu PDF hoặc thay thế XML. XML là chuẩn
              đối chiếu, không ghi đè dữ liệu PDF.
            </p>
          </div>
          {editable && (
            <div>
              <input
                ref={xmlInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                className="hidden"
                aria-label="Cập nhật tệp XML tham chiếu"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void replaceXml(file);
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => xmlInputRef.current?.click()}
              >
                <Upload size={14} />
                {xmlRef ? 'Đổi tệp XML' : 'Thêm tệp XML'}
              </Button>
            </div>
          )}
        </div>

        {!xmlRef ? (
          <div className="space-y-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-xs leading-6 text-slate-600">
            <div>
              <Badge state="pending">Chưa có nguồn đối chiếu</Badge>
            </div>
            <p>
              Hồ sơ được tạo từ PDF và vẫn xử lý, xét duyệt bình thường khi chưa có XML. Bạn có
              thể bấm <strong>Thêm tệp XML</strong> (khuyến nghị) để hệ thống tự động đối chiếu
              từng trường mà không cần tải lại PDF.
            </p>
          </div>
        ) : xmlRec?.status === 'PENDING' ? (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
            <LoaderCircle size={16} className="animate-spin text-emerald-700" />
            Đang trích xuất PDF để đối chiếu tự động với XML v{xmlRef.version}.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Khớp', xmlRec?.summary?.matched ?? 0, 'text-emerald-800 bg-emerald-50/70'],
                ['Sai lệch', xmlRec?.summary?.mismatched ?? 0, 'text-red-700 bg-red-50/80'],
                [
                  'Thiếu / Chưa đọc',
                  (xmlRec?.summary?.missing ?? 0) + (xmlRec?.summary?.unreadable ?? 0),
                  'text-amber-800 bg-amber-50/80',
                ],
                ['Không áp dụng', xmlRec?.summary?.notApplicable ?? 0, 'text-slate-600 bg-slate-50'],
              ].map(([lbl, val, cls]) => (
                <div key={lbl} className={`rounded-xl border border-slate-100 p-3.5 ${cls}`}>
                  <div className="text-[11px] opacity-80">{lbl}</div>
                  <div className="mt-1 font-mono text-lg font-semibold">{val}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {FILTER_OPTIONS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    filter === key
                      ? 'bg-[#143a29] text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Trường dữ liệu</th>
                    <th className="px-4 py-3 font-medium">Dữ liệu PDF</th>
                    <th className="px-4 py-3 font-medium">Chuẩn XML</th>
                    <th className="px-4 py-3 font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFields.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        Không có trường nào thuộc bộ lọc đã chọn.
                      </td>
                    </tr>
                  ) : (
                    filteredFields.map((f) => (
                      <tr key={f.key} className="border-t border-slate-100 first:border-0">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-800">{f.label}</div>
                          <div className="text-[10px] text-slate-400">
                            {GROUP_LABELS[f.group] || f.group}
                          </div>
                        </td>
                        <td className="max-w-52 break-words px-4 py-3 font-mono text-[11px] text-slate-700">
                          {f.pdfValue || <span className="text-slate-300">—</span>}
                        </td>
                        <td className="max-w-52 break-words px-4 py-3 font-mono text-[11px] text-slate-700">
                          {f.xmlValue || <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          <Badge state={f.status}>
                            {xmlFieldStatusMeta[f.status]?.label || f.status}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Đối chiếu dòng hàng (PDF: {xmlRec?.summary?.itemCountPdf ?? 0} · XML:{' '}
                  {xmlRec?.summary?.itemCountXml ?? 0})
                </h3>
                <span className="text-[11px] text-slate-400">
                  XML v{xmlRef.version} · PDF v{invoice.data_version}
                </span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">#</th>
                      <th className="px-3 py-2.5 font-medium">Dòng PDF</th>
                      <th className="px-3 py-2.5 font-medium">Dòng XML</th>
                      <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!(xmlRec?.items || []).length ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-5 text-center text-slate-400">
                          Không có dòng hàng để đối chiếu.
                        </td>
                      </tr>
                    ) : (
                      xmlRec.items.map((row) => (
                        <tr key={row.position} className="border-t border-slate-100">
                          <td className="px-3 py-3 font-mono text-slate-400">{row.position}</td>
                          <td className="px-3 py-3">
                            {row.pdfItem ? (
                              <>
                                <div className="font-medium text-slate-800">
                                  {row.pdfItem.description || '—'}
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  SL {row.pdfItem.quantity || '—'} × {money(row.pdfItem.unitPrice)} ={' '}
                                  {money(row.pdfItem.amount)} ₫
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-300">Thiếu dòng trên PDF</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            {row.xmlItem ? (
                              <>
                                <div className="font-medium text-slate-800">
                                  {row.xmlItem.description || '—'}
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  SL {row.xmlItem.quantity || '—'} × {money(row.xmlItem.unitPrice)} ={' '}
                                  {money(row.xmlItem.amount)} ₫
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-300">Thiếu dòng trên XML</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <Badge state={row.status}>
                              {xmlFieldStatusMeta[row.status]?.label || row.status}
                            </Badge>
                            {row.diffs?.length > 0 && (
                              <p className="mt-1 text-[10px] text-slate-500">
                                {row.diffs.map((d) => d.label).join(', ')}
                              </p>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Khối 2: So sánh nhanh 3 nguồn & Bill mua hàng (Tùy chọn) */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              2. So sánh tổng tiền &amp; Bill mua hàng (Tùy chọn bổ sung)
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Bill mua hàng chỉ đóng vai trò cảnh báo tham khảo thêm và không chặn quy trình xử lý
              hay xét duyệt hóa đơn.
            </p>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              {bill && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    busy={busy}
                    onClick={rerunBillReconciliation}
                  >
                    <RefreshCw size={14} />
                    Đối chiếu lại bill
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={removeBill}>
                    <Trash2 size={14} />
                    Gỡ bill
                  </Button>
                </>
              )}
              <Button type="button" variant="secondary" disabled={busy} onClick={openBillModal}>
                <ReceiptText size={14} />
                {bill ? 'Chỉnh sửa bill' : 'Thêm bill mua hàng'}
              </Button>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] text-slate-400">Tổng thanh toán (PDF)</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900">
              {money(invoice.data?.total)} ₫
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] text-slate-400">Tổng thanh toán (XML chuẩn)</p>
            <p className="mt-1 font-mono text-base font-semibold text-emerald-900">
              {xmlRef ? `${money(xmlRef.data?.total)} ₫` : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] text-slate-400">Bill mua hàng (Tùy chọn)</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900">
              {bill ? `${money(bill.totalAmount)} ₫` : 'Chưa đính kèm'}
            </p>
          </div>
        </div>

        {isBillMismatch && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
            <TriangleAlert size={15} className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <strong>Cảnh báo chênh lệch bill mua hàng (không chặn xét duyệt):</strong>{' '}
              {billRec.latest?.summary || reconciliationMeta[billRec.status]?.description}
            </div>
          </div>
        )}

        {billRec?.history?.length > 0 && (
          <details className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              Lịch sử đối chiếu bill · {billRec.history.length} bản ghi
            </summary>
            <div className="mt-3 space-y-2">
              {billRec.history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge state={item.status}>
                      {reconciliationMeta[item.status]?.label || item.status}
                    </Badge>
                    <span className="text-[10px] text-slate-400">
                      Bill v{item.bill_version} · HĐ v{item.invoice_version} · {date(item.created_at)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-600">{item.summary}</p>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      {billModalOpen && billDraft && (
        <Modal
          wide
          title={bill ? 'Chỉnh sửa bill mua hàng' : 'Thêm bill mua hàng (Tùy chọn)'}
          onClose={() => !busy && closeBillModal()}
        >
          <form onSubmit={handleBillSubmit} className="space-y-5">
            <PurchaseBillForm
              bill={billDraft}
              onChangeField={updateBill}
              onChangeItem={updateBillItem}
              onAddItem={addBillItem}
              onRemoveItem={removeBillItem}
              onImportExcel={importBillExcel}
              importing={importingBill}
              importError={billImportError}
              fieldErrors={billFieldErrors}
              warnings={billWarnings}
              disabled={!editable || busy}
            />
            <Alert>{state.actionError}</Alert>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <Button type="button" variant="secondary" disabled={busy} onClick={closeBillModal}>
                Đóng
              </Button>
              <Button type="submit" busy={busy} disabled={!editable || (!billDirty && !!bill)}>
                Lưu bill mua hàng
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
