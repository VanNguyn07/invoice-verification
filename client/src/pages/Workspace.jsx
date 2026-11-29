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
import { xmlFieldStatusMeta } from '../utils/bill';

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

function Findings({ items }) {
  return (
    <div className="space-y-2">
      {items.length ? (
        items.map((f) => (
          <div
            key={f.id || f.code + f.field}
            className={`flex items-start gap-2 rounded-lg px-3 py-3 text-xs leading-5 ${f.severity === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}
          >
            <TriangleAlert size={14} className="mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">
                {f.severity === 'error' ? 'Cần sửa' : 'Cần xem xét'}:{' '}
              </span>
              {f.message}
            </div>
          </div>
        ))
      ) : (
        <div className="rounded-xl bg-emerald-50 p-4 text-xs leading-6 text-emerald-900">
          Dữ liệu hiện tại đáp ứng các quy tắc nội bộ đang hỗ trợ. Kết quả này chưa thay thế đối
          chiếu nguồn thuế.
        </div>
      )}
    </div>
  );
}

function XmlFieldIndicator({ field }) {
  if (!field || field.status === 'not_applicable') return null;
  if (field.status === 'matched') {
    return (
      <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700">
        ✓ Khớp XML
      </span>
    );
  }
  if (field.status === 'mismatched') {
    return (
      <span className="mt-1 block text-[10px] font-medium text-red-600">
        Lệch XML · chuẩn: {field.xmlValue || '—'}
      </span>
    );
  }
  return (
    <span className="mt-1 block text-[10px] font-medium text-amber-700">
      {xmlFieldStatusMeta[field.status]?.label || field.status}
      {field.xmlValue ? ` · XML: ${field.xmlValue}` : ''}
    </span>
  );
}

export default function Workspace() {
  const { id } = useParams();
  const s = useInvoice(id);
  const [tab, setTab] = useState('data');
  const [docView, setDocView] = useState('pdf');
  const [billModalSignal, setBillModalSignal] = useState(0);
  const [review, setReview] = useState(null);
  const [reason, setReason] = useState('');
  const [original, setOriginal] = useState(false);

  const { invoice: i, draft: d } = s;
  if (s.loading) return <Loading />;
  if (!i) return <Alert>{s.error || 'Không tìm thấy hồ sơ.'}</Alert>;

  const isLegacyXmlDoc = i.mime_type === 'application/xml';
  const hasXmlRef = Boolean(i.xmlReference);
  const effectiveDocView = isLegacyXmlDoc ? 'xml' : hasXmlRef && docView === 'xml' ? 'xml' : 'pdf';
  const processing = ['queued', 'processing'].includes(i.processing_state);
  const editable = i.processing_state === 'ready' && i.review_state === 'draft';
  const errors = i.findings.filter((f) => f.severity === 'error').length;
  const xmlMismatched = i.xmlReconciliation?.status === 'MISMATCHED';

  const xmlFieldMap = new Map(
    (i.xmlReconciliation?.fields || []).map((f) => [f.key, f]),
  );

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
        Trở lại hồ sơ hóa đơn
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              {d?.number ? `Hóa đơn ${d.symbol} · ${d.number}` : 'Workspace hóa đơn'}
            </h1>
            <Badge state={i.review_state} />
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {i.original_name}
            {hasXmlRef ? ` · XML ${i.xmlReference.original_name} (v${i.xmlReference.version})` : ''} ·
            Phiên bản PDF {i.data_version}
            {s.dirty ? ' · Có thay đổi chưa lưu' : ''}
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
          setBillModalSignal((n) => n + 1);
        }}
      />

      {processing && (
        <div className="panel mb-6 flex items-center gap-4 p-6">
          <LoaderCircle size={24} className="animate-spin text-emerald-700" />
          <div>
            <p className="text-sm font-semibold">
              {i.processing_state === 'queued'
                ? 'Tài liệu đang chờ xử lý'
                : 'Đang đọc và trích xuất tài liệu'}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Bạn có thể xem bản gốc PDF hoặc XML tham chiếu trong lúc chờ. Kết quả đối chiếu sẽ
              chạy tự động khi trích xuất hoàn tất.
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
        {/* Cột trái: Trình xem PDF / XML tham chiếu */}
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
              <span className="flex items-center gap-2 text-xs font-semibold">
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
                'Tải XML gốc'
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
                className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-5 text-xs font-medium ${tab === key ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-400 hover:text-slate-700'}`}
              >
                <Icon size={15} />
                {label}
                {key === 'data' && errors > 0 && (
                  <span className="rounded-full bg-red-100 px-1.5 text-[10px] text-red-700">
                    {errors}
                  </span>
                )}
                {key === 'reconcile' && i.xmlReconciliation?.status === 'MISMATCHED' && (
                  <span className="rounded-full bg-red-100 px-1.5 text-[10px] text-red-700">
                    Lệch
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="p-5 lg:p-6">
            {tab === 'data' && d && (
              <div className="space-y-7">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold">Kết quả kiểm tra nội bộ</h2>
                    <Badge state={i.validation_state}>
                      {
                        {
                          passed: 'Đáp ứng quy tắc',
                          errors: 'Có lỗi bắt buộc',
                          warnings: 'Có cảnh báo',
                          unchecked: 'Chưa kiểm tra',
                        }[i.validation_state]
                      }
                    </Badge>
                  </div>
                  <Findings items={i.findings} />
                  {s.dirty && (
                    <p className="mt-3 text-[11px] leading-5 text-amber-800">
                      Cảnh báo đang theo phiên bản đã lưu. Bấm “Lưu và kiểm tra” để đánh giá và đối
                      chiếu lại dữ liệu mới.
                    </p>
                  )}
                </div>

                {groups.map(([label, fs]) => (
                  <section key={label}>
                    <h3 className="section-label">{label}</h3>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {fs.map(([key, fieldLabel, type]) => (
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
                          />
                          <XmlFieldIndicator field={xmlFieldMap.get(key)} />
                        </div>
                      ))}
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
                        className="flex items-center gap-1 text-xs text-emerald-800"
                        onClick={s.addItem}
                      >
                        <Plus size={14} />
                        Thêm dòng
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] text-slate-500">
                        <tr>
                          {['Tên hàng hóa', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền', ''].map(
                            (t, n) => (
                              <th key={n} className="px-2 py-3 font-medium">
                                {t}
                              </th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {(d.items || []).map((it, n) => (
                          <tr key={n} className="border-t border-slate-100">
                            {['description', 'unit', 'quantity', 'unitPrice', 'amount'].map((k) => (
                              <td key={k} className="p-1">
                                <input
                                  aria-label={`Dòng ${n + 1} ${k}`}
                                  disabled={!editable || s.busy}
                                  className={
                                    'input rounded-md px-2 py-2 text-[11px] ' +
                                    (k === 'description' ? 'min-w-40' : 'min-w-20')
                                  }
                                  value={it[k] || ''}
                                  onChange={(e) => s.updateItem(n, k, e.target.value)}
                                />
                              </td>
                            ))}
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[10px] leading-5 text-slate-400">
                    Nhập số không có dấu phân cách hàng nghìn; dùng dấu chấm cho phần thập phân, ví
                    dụ 10046.61.
                  </p>
                </section>

                <section>
                  <h3 className="section-label">Tổng hợp số tiền · VND</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {[
                      ['subtotal', 'Cộng tiền hàng'],
                      ['taxRate', 'Thuế suất (%) / KKKNT / KCT'],
                      ['taxAmount', 'Tiền thuế GTGT'],
                      ['total', 'Tổng thanh toán'],
                    ].map(([key, fieldLabel]) => (
                      <div key={key}>
                        <Field
                          label={fieldLabel}
                          value={d[key]}
                          disabled={!editable || s.busy}
                          onChange={(v) => s.update(key, v)}
                        />
                        <XmlFieldIndicator field={xmlFieldMap.get(key)} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 flex items-center justify-between rounded-xl bg-[#eef4eb] p-4">
                    <span className="text-xs text-emerald-900">Tổng thanh toán (PDF)</span>
                    <strong className="font-mono text-lg text-emerald-900">
                      {money(d.total)} ₫
                    </strong>
                  </div>
                </section>

                {i.extraction && (
                  <section className="border-t border-slate-100 pt-5">
                    <button
                      type="button"
                      className="text-xs text-slate-500"
                      onClick={() => setOriginal(!original)}
                    >
                      {original ? 'Ẩn' : 'Xem'} dữ liệu trích xuất ban đầu · {i.extraction.method}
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
              <ReconciliationPanel state={s} openBillSignal={billModalSignal} />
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
              Bạn đang thao tác với vai trò người vận hành. Hệ thống ghi nhận tài khoản, phiên bản
              dữ liệu và thời điểm. Chấp nhận nội bộ chưa phải xác nhận tính hợp pháp của hóa đơn.
            </p>
            {review === 'accept' && (
              <p className="rounded-xl bg-amber-50 p-4 text-xs leading-6 text-amber-900">
                Nếu còn cảnh báo, thiếu dữ liệu PDF/XML hoặc chưa đối chiếu đủ nguồn xác thực, cần
                ghi lý do ít nhất 10 ký tự.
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
