import { invoiceVerificationMessage } from '../utils/verification';
import { getActiveXmlPortalCheck } from '../utils/portal';
import { useMemo, useRef, useState } from 'react';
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
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Alert, Badge, Button, Modal, date, money } from './ui';
import PurchaseBillForm from './PurchaseBillForm';
import {
  reconciliationMeta,
  xmlReconciliationMeta,
  xmlFieldStatusMeta,
} from '../utils/bill';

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
  const verification = invoiceVerificationMessage(invoice, state.dirty);
  const portal = getActiveXmlPortalCheck(invoice);
  const xmlRec = invoice?.xmlReconciliation;
  const billRec = invoice?.billReconciliation;
  const isProcessing = ['queued', 'processing'].includes(invoice?.processing_state);
  const editable = invoice?.review_state === 'draft';

  const xmlMeta = xmlRec ? xmlReconciliationMeta[xmlRec.status] || xmlReconciliationMeta.PENDING : null;
  const hasBillWarning =
    billRec && ['AMOUNT_MISMATCH', 'SELLER_TAX_CODE_MISMATCH'].includes(billRec.status);

  const mismatchedTotal =
    (xmlRec?.summary?.mismatched ?? 0) + (xmlRec?.summary?.mismatchedItems ?? 0);
  const incompleteTotal =
    (xmlRec?.summary?.missing ?? 0) +
    (xmlRec?.summary?.unreadable ?? 0) +
    (xmlRec?.summary?.missingItems ?? 0);
  const attentionTotal = mismatchedTotal + incompleteTotal;
  const isCleanMatch = xmlRec?.status === 'MATCHED' && attentionTotal === 0;

  let boxClass = 'border-slate-200 bg-slate-50/70 text-slate-800';
  let Icon = Info;
  if (isCleanMatch) {
    boxClass = 'border-emerald-200 bg-emerald-50/80 text-emerald-950';
    Icon = CheckCircle2;
  } else if (xmlRec?.status === 'MISMATCHED') {
    boxClass = 'border-red-200 bg-red-50/90 text-red-950';
    Icon = AlertCircle;
  } else if (xmlRec?.status === 'INSUFFICIENT_DATA' || (xmlRec?.status === 'MATCHED' && attentionTotal > 0)) {
    boxClass = 'border-amber-200 bg-amber-50/80 text-amber-950';
    Icon = TriangleAlert;
  } else if (isProcessing) {
    boxClass = 'border-slate-200 bg-slate-50 text-slate-700';
    Icon = LoaderCircle;
  }

  if (xmlRec?.status !== 'MISMATCHED') {
    if (portal && portal.outcome !== 'MATCH') {
      boxClass = 'border-amber-200 bg-amber-50/80 text-amber-950';
      Icon = TriangleAlert;
    } else if (!portal && isCleanMatch) {
      boxClass = 'border-slate-200 bg-slate-50/70 text-slate-800';
      Icon = Info;
    }
  }

  return (
    <div
      className={`mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-3.5 ${boxClass}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Icon size={18} className={`shrink-0 ${isProcessing ? 'animate-spin' : ''}`} />
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {xmlMeta ? (
              <Badge state={xmlRec.status}>{xmlMeta.label}</Badge>
            ) : (
              <span className="text-xs font-semibold text-slate-700">Chưa có tệp XML đối chiếu</span>
            )}
            {isCleanMatch && xmlRec?.summary && (
              <span className="text-xs text-emerald-900">
                {xmlRec.summary.matched} trường · {xmlRec.summary.matchedItems} dòng hàng khớp
              </span>
            )}
            {xmlRec?.status === 'MATCHED' && attentionTotal > 0 && (
              <span className="text-xs font-medium text-amber-900">
                Thông tin chính khớp · còn {attentionTotal} mục cần chú ý
              </span>
            )}
            {xmlRec?.status === 'MISMATCHED' && (
              <span className="text-xs font-medium text-red-800">
                {mismatchedTotal} mục sai lệch
                {incompleteTotal > 0 ? ` · ${incompleteTotal} mục thiếu dữ liệu` : ''}
              </span>
            )}
            {xmlRec?.status === 'INSUFFICIENT_DATA' && (
              <span className="text-xs font-medium text-amber-900">
                {incompleteTotal} mục thiếu dữ liệu
              </span>
            )}
            {!xmlRec && (
              <span className="text-xs text-slate-500">
                Bạn vẫn xử lý hồ sơ từ PDF bình thường hoặc bổ sung XML bất kỳ lúc nào.
              </span>
            )}
          </div>
          {!portal && (
            <p className="text-xs font-medium" role="status">
              Vui lòng kiểm tra hóa đơn trên Cổng thuế.
            </p>
          )}

          {portal && portal.outcome !== 'MATCH' && (
            <p className="text-xs font-medium" role="status">
              {verification.text}
            </p>
          )}

          {verification.status === 'success' && (
            <p className="text-xs font-medium" role="status">
              {verification.text}
            </p>
          )}
          {hasBillWarning && (
            <p className="text-[11px] text-amber-900">
              Bill mua hàng: {reconciliationMeta[billRec.status]?.label}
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
              Thêm XML
            </Button>
          </>
        )}
        {xmlRec?.status === 'MATCHED' && !invoice?.purchaseBill && onOpenBillModal && (
          <Button type="button" variant="secondary" onClick={onOpenBillModal}>
            <ReceiptText size={14} />
            Thêm bill mua hàng
          </Button>
        )}
        {onOpenTab && (
          <Button type="button" variant="secondary" onClick={onOpenTab}>
            {xmlRec?.status === 'MISMATCHED' ? 'Xem sai lệch' : 'Xem đối chiếu'}
          </Button>
        )}
      </div>
    </div>
  );
}

export default function ReconciliationPanel({
  state,
  billModalOpen: controlledBillModalOpen,
  onOpenBillModal,
  onCloseBillModal,
}) {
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

  const [showAllMatched, setShowAllMatched] = useState(false);
  const [localBillModalOpen, setLocalBillModalOpen] = useState(false);
  const xmlInputRef = useRef(null);

  const isControlledBillModal = typeof controlledBillModalOpen === 'boolean';
  const billModalOpen = isControlledBillModal ? controlledBillModalOpen : localBillModalOpen;

  const editable = invoice.review_state === 'draft';
  const xmlRec = invoice.xmlReconciliation;
  const xmlRef = invoice.xmlReference;
  const bill = invoice.purchaseBill;
  const billRec = invoice.billReconciliation;
  const isBillMismatch =
    billRec && ['AMOUNT_MISMATCH', 'SELLER_TAX_CODE_MISMATCH'].includes(billRec.status);

  const attentionFields = useMemo(
    () =>
      (xmlRec?.fields || []).filter((f) =>
        ['mismatched', 'missing', 'unreadable'].includes(f.status),
      ),
    [xmlRec],
  );
  const matchedFields = useMemo(
    () => (xmlRec?.fields || []).filter((f) => f.status === 'matched'),
    [xmlRec],
  );
  const attentionItems = useMemo(
    () => (xmlRec?.items || []).filter((r) => r.status !== 'matched'),
    [xmlRec],
  );
  const matchedItems = useMemo(
    () => (xmlRec?.items || []).filter((r) => r.status === 'matched'),
    [xmlRec],
  );

  const attentionCount = attentionFields.length + attentionItems.length;
  const isCleanMatch = xmlRec?.status === 'MATCHED' && attentionCount === 0;

  function openBillModal() {
    if (onOpenBillModal) {
      onOpenBillModal();
      return;
    }
    if (!billDraft) startBill();
    setLocalBillModalOpen(true);
  }

  function closeBillModal() {
    if (onCloseBillModal) {
      onCloseBillModal();
      return;
    }
    clearBillDraft();
    setLocalBillModalOpen(false);
  }

  async function handleBillSubmit(e) {
    e.preventDefault();
    const res = await saveBill();
    if (res) {
      if (onCloseBillModal) onCloseBillModal();
      else setLocalBillModalOpen(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Khối 1: Đối chiếu tự động PDF & XML */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Đối chiếu với tệp XML</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {xmlRef
                ? 'Tự động đối chiếu dữ liệu đọc từ PDF với XML gốc.'
                : 'Tùy chọn thêm tệp XML để tự động kiểm tra khớp thông tin.'}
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
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-xs leading-6 text-slate-600">
            Hồ sơ vẫn xử lý và xét duyệt bình thường chỉ với PDF. Nếu có tệp XML hóa đơn điện tử,
            bấm <strong>Thêm tệp XML</strong> để kiểm tra nhanh sai lệch.
          </div>
        ) : xmlRec?.status === 'PENDING' ? (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
            <LoaderCircle size={16} className="animate-spin text-emerald-700" />
            Đang đọc PDF để đối chiếu tự động với XML…
          </div>
        ) : isCleanMatch && !showAllMatched ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={20} className="shrink-0 text-emerald-700" />
              <div>
                <p className="text-xs font-semibold text-emerald-950">
                  Dữ liệu PDF khớp hoàn toàn với XML
                </p>
                <p className="mt-0.5 text-xs text-emerald-800">
                  {matchedFields.length} trường thông tin · {matchedItems.length} dòng hàng hóa
                  trùng khớp
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowAllMatched(true)}
            >
              Xem chi tiết ({matchedFields.length + matchedItems.length})
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {attentionCount > 0 && (
              <section
                aria-label="Cần chú ý"
                className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/35 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <TriangleAlert size={15} className="shrink-0 text-amber-700" />
                    <h3>Cần chú ý ({attentionCount} mục)</h3>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Bao gồm thông tin sai lệch, còn thiếu hoặc chưa đọc được
                  </span>
                </div>

                {attentionFields.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3 font-medium">Trường thông tin</th>
                          <th className="px-4 py-3 font-medium">Trên PDF</th>
                          <th className="px-4 py-3 font-medium">Trên XML</th>
                          <th className="px-4 py-3 font-medium">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attentionFields.map((f) => (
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {attentionItems.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">#</th>
                          <th className="px-3 py-2.5 font-medium">Dòng PDF</th>
                          <th className="px-3 py-2.5 font-medium">Dòng XML</th>
                          <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attentionItems.map((row) => (
                          <tr key={row.position} className="border-t border-slate-100 first:border-0">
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
                                <span className="text-slate-400">Thiếu trên PDF</span>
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
                                <span className="text-slate-400">Thiếu trên XML</span>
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {(matchedFields.length > 0 || matchedItems.length > 0) && (
              <div className="space-y-3">
                <button
                  type="button"
                  aria-expanded={showAllMatched}
                  onClick={() => setShowAllMatched((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
                >
                  {showAllMatched ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  {showAllMatched
                    ? 'Thu gọn các mục đã khớp'
                    : `Xem các mục đã khớp (${matchedFields.length} trường · ${matchedItems.length} dòng hàng)`}
                </button>

                {showAllMatched && (
                  <div className="space-y-4">
                    {matchedFields.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[540px] text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                            <tr>
                              <th className="px-4 py-3 font-medium">Trường thông tin</th>
                              <th className="px-4 py-3 font-medium">Trên PDF</th>
                              <th className="px-4 py-3 font-medium">Trên XML</th>
                              <th className="px-4 py-3 font-medium">Kết quả</th>
                            </tr>
                          </thead>
                          <tbody>
                            {matchedFields.map((f) => (
                              <tr key={f.key} className="border-t border-slate-100 first:border-0">
                                <td className="px-4 py-3 font-medium text-slate-800">{f.label}</td>
                                <td className="max-w-52 break-words px-4 py-3 font-mono text-[11px] text-slate-700">
                                  {f.pdfValue || '—'}
                                </td>
                                <td className="max-w-52 break-words px-4 py-3 font-mono text-[11px] text-slate-700">
                                  {f.xmlValue || '—'}
                                </td>
                                <td className="px-4 py-3">
                                  <Badge state="matched">Khớp</Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {matchedItems.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[540px] text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                            <tr>
                              <th className="px-3 py-2.5 font-medium">#</th>
                              <th className="px-3 py-2.5 font-medium">Dòng hàng hóa</th>
                              <th className="px-3 py-2.5 font-medium">Thành tiền</th>
                              <th className="px-3 py-2.5 font-medium">Kết quả</th>
                            </tr>
                          </thead>
                          <tbody>
                            {matchedItems.map((row) => (
                              <tr key={row.position} className="border-t border-slate-100 first:border-0">
                                <td className="px-3 py-3 font-mono text-slate-400">{row.position}</td>
                                <td className="px-3 py-3 font-medium text-slate-800">
                                  {row.pdfItem?.description || row.xmlItem?.description || '—'}
                                </td>
                                <td className="px-3 py-3 font-mono text-[11px] text-slate-700">
                                  {money(row.pdfItem?.amount ?? row.xmlItem?.amount)} ₫
                                </td>
                                <td className="px-3 py-3">
                                  <Badge state="matched">Khớp</Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Khối 2: Bill mua hàng (Tùy chọn) */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Bill mua hàng (Tùy chọn)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Thêm bill mua hàng để đối chiếu bổ sung giá trị giao dịch thực tế với nhà cung cấp.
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
                    Đối chiếu lại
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

        {!bill ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
            <span>
              Chưa đính kèm bill mua hàng. Bạn có thể bổ sung bất kỳ lúc nào (không bắt buộc).
            </span>
            {billRec && (
              <Badge state={billRec.status}>
                {reconciliationMeta[billRec.status]?.label || billRec.status}
              </Badge>
            )}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <p className="text-[11px] text-slate-400">Tổng tiền (PDF)</p>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {money(invoice.data?.total)} ₫
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <p className="text-[11px] text-slate-400">Tổng tiền (XML)</p>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums text-emerald-900">
                  {xmlRef ? `${money(xmlRef.data?.total)} ₫` : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-400">Bill mua hàng</p>
                  {billRec && (
                    <Badge state={billRec.status}>
                      {reconciliationMeta[billRec.status]?.label || billRec.status}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {money(bill.totalAmount)} ₫
                </p>
              </div>
            </div>

            {isBillMismatch && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
                <TriangleAlert size={15} className="mt-0.5 shrink-0 text-amber-700" />
                <div>
                  {billRec.latest?.summary || reconciliationMeta[billRec.status]?.description}
                </div>
              </div>
            )}

            {billRec?.history?.length > 0 && (
              <details className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                <summary className="cursor-pointer text-xs font-medium text-slate-600">
                  Lịch sử đối chiếu bill ({billRec.history.length})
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
                        <span className="text-[10px] text-slate-400">{date(item.created_at)}</span>
                      </div>
                      <p className="mt-1.5 text-slate-600">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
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
