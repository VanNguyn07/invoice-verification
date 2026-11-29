import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Send,
  Check,
  RotateCcw,
  Plus,
  Trash2,
  ExternalLink,
  FileText,
  FileCode2,
  LoaderCircle,
  Eye,
  ShieldCheck,
  TriangleAlert,
  Scale,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useInvoice } from '../hooks/useInvoice';
import { invoiceService } from '../services/invoice.service';
import {
  Alert,
  Badge,
  Button,
  Field,
  Loading,
  Modal,
  money,
} from '../components/ui';
import SourceChecks from '../components/SourceChecks';
import ReconciliationPanel, { ReconciliationBanner } from '../components/ReconciliationPanel';
import PdfViewer from '../components/PdfViewer';
import XmlInvoicePreview from '../components/XmlInvoicePreview';
import { getActiveXmlPortalCheck, hasSupersededXmlPortalCheck } from '../utils/portal';

const groups = [
  [
    'Thông tin hóa đơn',
    [
      ['symbol', 'Ký hiệu'],
      ['number', 'Số hóa đơn'],
      ['date', 'Ngày hóa đơn', 'date'],
      ['paymentMethod', 'Hình thức thanh toán'],
    ],
  ],
  [
    'Người bán',
    [
      ['sellerTaxCode', 'Mã số thuế'],
      ['sellerName', 'Tên đơn vị'],
      ['sellerAddress', 'Địa chỉ'],
    ],
  ],
  [
    'Người mua',
    [
      ['buyerTaxCode', 'Mã số thuế'],
      ['buyerName', 'Tên đơn vị'],
      ['buyerAddress', 'Địa chỉ'],
    ],
  ],
];

const INVOICE_TYPE_TAG = {
  sales: 'Hóa đơn bán hàng',
  pos_sales: 'Hóa đơn bán hàng · Máy tính tiền',
  pos_vat: 'Hóa đơn GTGT · Máy tính tiền',
};

function resolveFieldAttention(key, findingByField, xmlFieldMap) {
  const f = findingByField.get(key);
  const xf = xmlFieldMap.get(key);
  if (f?.severity === 'error') return { error: f.message };
  if (xf?.status === 'mismatched') {
    return { error: `Lệch XML: ${xf.xmlValue || 'trống'}` };
  }
  if (f?.severity === 'warning') return { warning: f.message };
  if (xf?.critical && ['missing', 'unreadable'].includes(xf.status)) {
    return { warning: `Cần bổ sung · XML: ${xf.xmlValue || 'trống'}` };
  }
  return {};
}

export default function Workspace() {
  const { id } = useParams();
  const s = useInvoice(id);
  const [tab, setTab] = useState('data');
  const [docView, setDocView] = useState('pdf');
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [review, setReview] = useState(null);
  const [reason, setReason] = useState('');
  const [original, setOriginal] = useState(false);
  const [showFindings, setShowFindings] = useState(false);
  const [showSalesTaxDetails, setShowSalesTaxDetails] = useState(false);

  const { invoice: i, draft: d } = s;
  if (s.loading) return <Loading />;
  if (!i) return <Alert>{s.error || 'Không tìm thấy hồ sơ.'}</Alert>;

  const isLegacyXmlDoc = i.mime_type === 'application/xml';
  const hasXmlRef = Boolean(i.xmlReference);
  const effectiveDocView = isLegacyXmlDoc ? 'xml' : hasXmlRef && docView === 'xml' ? 'xml' : 'pdf';
  const processing = ['queued', 'processing'].includes(i.processing_state);
  const editable = i.processing_state === 'ready' && i.review_state === 'draft';

  const findings = i.findings || [];
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warningsCount = findings.filter((f) => f.severity === 'warning').length;
  const xmlMismatched = i.xmlReconciliation?.status === 'MISMATCHED';

  const xmlFieldMap = new Map(
    (i.xmlReconciliation?.fields || []).map((f) => [f.key, f]),
  );
  const xmlItemMap = new Map(
    (i.xmlReconciliation?.items || []).map((r) => [r.position, r]),
  );
  const findingByField = new Map();
  for (const f of findings) {
    if (!f.field) continue;
    const prev = findingByField.get(f.field);
    if (!prev || (prev.severity !== 'error' && f.severity === 'error')) {
      findingByField.set(f.field, f);
    }
  }

  const detectedType = d?.invoiceType || i.extraction?.metadata?.invoiceType || '';
  const typeTag = INVOICE_TYPE_TAG[detectedType] || '';
  const isSalesInvoice =
    ['sales', 'pos_sales'].includes(detectedType) ||
    /^2[CK]/.test(String(d?.symbol || '').trim().toUpperCase());
  const hasVatValues = Boolean(d?.subtotal || d?.taxRate || d?.taxAmount);
  const showFullTaxFields = !isSalesInvoice || hasVatValues || showSalesTaxDetails;

  const activeXmlPortalCheck = getActiveXmlPortalCheck(i);
  const supersededXmlPortal = hasSupersededXmlPortalCheck(i);

  function openBillModal() {
    if (!s.billDraft) s.startBill();
    setBillModalOpen(true);
  }

  function closeBillModal() {
    s.clearBillDraft();
    setBillModalOpen(false);
  }

  async function doReview(e) {
    e.preventDefault();
    const result = await s.review(review, reason);
    if (result) {
      setReview(null);
      setReason('');
    }
  }

  return (
    <>
      <Link to="/invoices" className="mb-5 inline-flex items-center gap-2 text-xs text-slate-500">
        <ArrowLeft size={14} />
        Trở lại danh sách
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {d?.number ? `Hóa đơn ${d.symbol} · ${d.number}` : 'Chi tiết hóa đơn'}
            </h1>
            <Badge state={i.review_state} />
            {typeTag && (
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                {typeTag}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {i.original_name}
            {hasXmlRef ? ` · Kèm ${i.xmlReference.original_name}` : ''}
            {s.dirty ? ' · Chưa lưu thay đổi' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {editable && (
            <>
              <Button variant="secondary" busy={s.busy} disabled={!s.dirty} onClick={s.save}>
                <Save size={15} />
                Lưu và kiểm tra
              </Button>
              <Button
                busy={s.busy}
                disabled={s.dirty || !!errors || xmlMismatched}
                onClick={() => {
                  setReview('submit');
                  setReason('');
                }}
              >
                <Send size={15} />
                Gửi xét duyệt
              </Button>
            </>
          )}
          {i.review_state === 'pending' && (
            <>
              <Button
                variant="danger"
                disabled={s.busy}
                onClick={() => {
                  setReview('reject');
                  setReason('');
                }}
              >
                Từ chối
              </Button>
              <Button
                disabled={s.busy || xmlMismatched}
                onClick={() => {
                  setReview('accept');
                  setReason('');
                }}
              >
                <Check size={15} />
                Chấp nhận nội bộ
              </Button>
            </>
          )}
          {i.review_state !== 'draft' && (
            <Button
              variant="secondary"
              disabled={s.busy}
              onClick={() => {
                setReview('reopen');
                setReason('');
              }}
            >
              <RotateCcw size={14} />
              Mở lại bản nháp
            </Button>
          )}
        </div>
      </div>

      <div className="mb-4 space-y-3">
        <Alert>{s.actionError || s.error}</Alert>
        <Alert success>{s.message}</Alert>
      </div>

      <ReconciliationBanner
        state={s}
        onOpenTab={() => setTab('reconcile')}
        onOpenBillModal={() => {
          setTab('reconcile');
          openBillModal();
        }}
      />

      {processing && (
        <div className="panel mb-6 flex items-center gap-4 p-6">
          <LoaderCircle size={22} className="animate-spin text-emerald-700" />
          <div>
            <p className="text-sm font-semibold">
              {i.processing_state === 'queued'
                ? 'Đang chờ xử lý tài liệu'
                : 'Đang đọc nội dung hóa đơn'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Hệ thống sẽ tự động hiển thị dữ liệu và đối chiếu khi hoàn tất.
            </p>
          </div>
        </div>
      )}

      {i.processing_state === 'failed' && (
        <div className="mb-6 space-y-3">
          <Alert>{i.processing_error}</Alert>
          <Button variant="secondary" onClick={s.retry} busy={s.busy}>
            <RotateCcw size={15} />
            Xử lý lại tài liệu
          </Button>
        </div>
      )}

      <div className="grid items-start gap-6 2xl:grid-cols-[.9fr_1.1fr] xl:grid-cols-2">
        {/* Cột trái: Trình xem tài liệu */}
        <section className="panel min-w-0 overflow-hidden xl:sticky xl:top-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
            {hasXmlRef && !isLegacyXmlDoc ? (
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setDocView('pdf')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    effectiveDocView === 'pdf'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <FileText size={13} />
                  PDF gốc
                </button>
                <button
                  type="button"
                  onClick={() => setDocView('xml')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    effectiveDocView === 'xml'
                      ? 'bg-white text-emerald-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <FileCode2 size={13} />
                  XML tham chiếu
                </button>
              </div>
            ) : (
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <FileText size={15} />
                Tài liệu gốc
              </span>
            )}

            <a
              href={invoiceService.documentUrl(
                effectiveDocView === 'xml' && hasXmlRef
                  ? i.xmlReference.document_id
                  : i.document_id,
              )}
              target={effectiveDocView === 'xml' ? undefined : '_blank'}
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800"
            >
              {effectiveDocView === 'xml' ? (
                'Tải XML'
              ) : (
                <>
                  Mở riêng <ExternalLink size={12} />
                </>
              )}
            </a>
          </div>

          <div className={effectiveDocView === 'xml' ? 'bg-[#e8ebe6]' : 'min-h-[600px] bg-[#e8ebe6]'}>
            {effectiveDocView === 'xml' ? (
              <XmlInvoicePreview
                data={hasXmlRef ? i.xmlReference.data : i.extraction?.extracted_data}
                fields={hasXmlRef ? i.xmlReference.preview : i.extraction?.metadata?.xmlPreview}
                extras={hasXmlRef ? i.xmlReference.extras : i.extraction?.metadata}
                portalCheck={activeXmlPortalCheck}
                hasSupersededPortal={supersededXmlPortal}
                processing={!hasXmlRef && processing}
              />
            ) : i.mime_type === 'application/pdf' ? (
              <PdfViewer url={invoiceService.documentUrl(i.document_id)} />
            ) : i.mime_type.startsWith('image/') ? (
              <img
                className="w-full object-contain p-3"
                src={invoiceService.documentUrl(i.document_id)}
                alt="Tài liệu hóa đơn gốc"
              />
            ) : null}
          </div>
        </section>

        {/* Cột phải: 3 tab Dữ liệu | Đối chiếu | Cổng thuế */}
        <section className="panel min-w-0 overflow-hidden">
          <div className="flex overflow-x-auto border-b border-slate-200 px-4">
            {[
              ['data', 'Dữ liệu', Eye],
              ['reconcile', 'Đối chiếu', Scale],
              ['checks', 'Cổng thuế', ShieldCheck],
            ].map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-4 text-xs font-medium ${tab === key ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-400 hover:text-slate-700'}`}
              >
                <Icon size={15} />
                {label}
                {key === 'data' && errors > 0 && (
                  <span className="rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">
                    {errors}
                  </span>
                )}
                {key === 'reconcile' && i.xmlReconciliation?.status === 'MISMATCHED' && (
                  <span className="rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">
                    Lệch
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="p-5 lg:p-6">
            {tab === 'data' && d && (
              <div className="space-y-6">
                {findings.length > 0 && (
                  <div
                    className={`rounded-xl border ${
                      errors > 0
                        ? 'border-red-200 bg-red-50/70 text-red-900'
                        : 'border-amber-200 bg-amber-50/70 text-amber-950'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={showFindings}
                      onClick={() => setShowFindings((v) => !v)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-medium"
                    >
                      <span className="flex items-center gap-2">
                        <TriangleAlert size={15} className="shrink-0" />
                        <span>
                          {errors > 0 ? `Cần kiểm tra ${errors} mục` : `${warningsCount} lưu ý cần xem`}
                          {errors > 0 && warningsCount > 0 ? ` · ${warningsCount} lưu ý` : ''}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold opacity-80">
                        {showFindings ? 'Thu gọn' : 'Xem'}
                        {showFindings ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </span>
                    </button>
                    {showFindings && (
                      <ul className="space-y-1.5 border-t border-black/5 px-4 py-3 text-xs leading-5">
                        {findings.map((f) => (
                          <li key={f.id || f.code + f.field} className="flex items-start gap-2">
                            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-current opacity-70" />
                            <span>{f.message}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {s.dirty && (
                  <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Bạn vừa chỉnh sửa thông tin. Bấm <strong>Lưu và kiểm tra</strong> để cập nhật kết quả.
                  </p>
                )}

                {groups.map(([label, fs]) => (
                  <section key={label}>
                    <h3 className="section-label">{label}</h3>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {fs.map(([key, fieldLabel, type]) => {
                        const attention = resolveFieldAttention(key, findingByField, xmlFieldMap);
                        return (
                          <div
                            key={key}
                            className={
                              key.endsWith('Name') || key.endsWith('Address') ? 'sm:col-span-2' : ''
                            }
                          >
                            <Field
                              label={fieldLabel}
                              value={d[key]}
                              type={type || 'text'}
                              disabled={!editable || s.busy}
                              onChange={(v) => s.update(key, v)}
                              error={attention.error}
                              warning={attention.warning}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}

                <section>
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="section-label mb-0">Hàng hóa, dịch vụ</h3>
                    {editable && (
                      <button
                        type="button"
                        disabled={s.busy}
                        className="flex items-center gap-1 text-xs font-medium text-emerald-800"
                        onClick={s.addItem}
                      >
                        <Plus size={14} />
                        Thêm dòng
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] text-slate-500">
                        <tr>
                          {['Tên hàng hóa', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền', ''].map(
                            (t, n) => (
                              <th key={n} className="px-2 py-2.5 font-medium">
                                {t}
                              </th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {(d.items || []).map((it, n) => {
                          const xmlRow = xmlItemMap.get(n + 1);
                          const diffKeys = new Set((xmlRow?.diffs || []).map((df) => df.key));
                          const rowNeedsAttention =
                            xmlRow?.status === 'mismatched' ||
                            xmlRow?.status === 'missing' ||
                            ['description', 'amount'].some((k) =>
                              findingByField.has(`items.${n}.${k}`),
                            );
                          return (
                            <tr
                              key={n}
                              className={`border-t border-slate-100 ${rowNeedsAttention ? 'bg-amber-50/35' : ''}`}
                            >
                              {['description', 'unit', 'quantity', 'unitPrice', 'amount'].map((k) => {
                                const cellFinding = findingByField.get(`items.${n}.${k}`);
                                const cellMismatch = diffKeys.has(k);
                                const cellError =
                                  cellFinding?.severity === 'error' || cellMismatch;
                                const cellWarn = !cellError && cellFinding?.severity === 'warning';
                                return (
                                  <td key={k} className="p-1">
                                    <input
                                      aria-label={`Dòng ${n + 1} ${k}`}
                                      disabled={!editable || s.busy}
                                      title={cellFinding?.message || (cellMismatch ? 'Khác với XML' : undefined)}
                                      className={
                                        'input rounded-md px-2 py-2 text-[11px] ' +
                                        (k === 'description' ? 'min-w-40 ' : 'min-w-20 ') +
                                        (cellError
                                          ? 'border-red-300 bg-red-50/40'
                                          : cellWarn
                                            ? 'border-amber-300 bg-amber-50/30'
                                            : '')
                                      }
                                      value={it[k] || ''}
                                      onChange={(e) => s.updateItem(n, k, e.target.value)}
                                    />
                                  </td>
                                );
                              })}
                              <td>
                                {editable && (
                                  <button
                                    type="button"
                                    aria-label={'Xóa dòng ' + (n + 1)}
                                    disabled={s.busy}
                                    onClick={() => s.removeItem(n)}
                                    className="p-2 text-slate-400 hover:text-red-600"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section>
                  <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-[10px] font-semibold uppercase tracking-[.12em] text-slate-400">
                      Số tiền thanh toán · VND
                    </h3>
                    {isSalesInvoice && !hasVatValues && (
                      <button
                        type="button"
                        onClick={() => setShowSalesTaxDetails((v) => !v)}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                      >
                        {showSalesTaxDetails ? 'Ẩn chi tiết thuế' : 'Hiển thị chi tiết thuế'}
                      </button>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(showFullTaxFields
                      ? [
                          ['subtotal', 'Cộng tiền hàng'],
                          ['taxRate', 'Thuế suất (%)'],
                          ['taxAmount', 'Tiền thuế GTGT'],
                          ...(d.discountAmount ? [['discountAmount', 'Chiết khấu']] : []),
                          ['total', 'Tổng thanh toán'],
                        ]
                      : [
                          ...(d.discountAmount ? [['discountAmount', 'Chiết khấu']] : []),
                          ['total', 'Tổng thanh toán'],
                        ]
                    ).map(([key, fieldLabel]) => {
                      const attention = resolveFieldAttention(key, findingByField, xmlFieldMap);
                      return (
                        <div key={key}>
                          <Field
                            label={fieldLabel}
                            value={d[key]}
                            disabled={!editable || s.busy}
                            onChange={(v) => s.update(key, v)}
                            error={attention.error}
                            warning={attention.warning}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-5 flex items-center justify-between rounded-xl bg-[#eef4eb] p-4">
                    <span className="text-xs font-medium text-emerald-900">
                      Tổng thanh toán (PDF)
                    </span>
                    <strong className="font-mono text-lg tabular-nums text-emerald-900">
                      {money(d.total)} ₫
                    </strong>
                  </div>
                </section>

                {i.extraction && (
                  <section className="border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      aria-expanded={original}
                      className="text-xs text-slate-400 hover:text-slate-700"
                      onClick={() => setOriginal(!original)}
                    >
                      {original ? 'Ẩn' : 'Xem'} dữ liệu đọc ban đầu
                    </button>
                    {original && (
                      <pre className="mt-3 max-h-64 overflow-auto rounded-xl bg-slate-50 p-4 text-[10px] leading-5 text-slate-500">
                        {JSON.stringify(i.extraction.extracted_data, null, 2)}
                      </pre>
                    )}
                  </section>
                )}
              </div>
            )}

            {tab === 'reconcile' && (
              <ReconciliationPanel
                state={s}
                billModalOpen={billModalOpen}
                onOpenBillModal={openBillModal}
                onCloseBillModal={closeBillModal}
              />
            )}

            {tab === 'checks' && <SourceChecks state={s} />}
          </div>
        </section>
      </div>

      {review && (
        <Modal
          title={
            {
              submit: 'Gửi hồ sơ xét duyệt',
              accept: 'Chấp nhận hồ sơ nội bộ',
              reject: 'Từ chối hồ sơ',
              reopen: 'Mở lại để chỉnh sửa',
            }[review]
          }
          onClose={() => !s.busy && setReview(null)}
        >
          <form className="space-y-5" onSubmit={doReview}>
            <p className="text-xs leading-6 text-slate-500">
              Hệ thống ghi nhận tài khoản, dữ liệu và thời điểm xử lý. Chấp nhận nội bộ không thay
              thế xác minh pháp lý từ Cổng thuế.
            </p>
            {review === 'accept' && (
              <p className="rounded-xl bg-amber-50 p-4 text-xs leading-6 text-amber-900">
                Nếu còn lưu ý hoặc chưa đối chiếu đủ nguồn, vui lòng ghi rõ lý do ít nhất 10 ký tự.
              </p>
            )}
            <label className="block text-xs font-medium">
              Lý do / ghi chú
              <textarea
                className="input mt-2 min-h-28"
                maxLength={2000}
                required={review === 'reject'}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ghi rõ căn cứ xử lý hồ sơ…"
              />
            </label>
            <Alert>{s.actionError}</Alert>
            <Button type="submit" busy={s.busy}>
              Xác nhận thao tác
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
