import XmlSignatureVerification from './XmlSignatureVerification';
import { useState } from 'react';
import {
  ExternalLink,
  RefreshCw,
  Copy,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Eye,
} from 'lucide-react';
import { Alert, Badge, Button, Field, Modal, date, money } from './ui';
import { invoiceService } from '../services/invoice.service';
import { xmlFieldStatusMeta } from '../utils/bill';
import {
  PORTAL_OUTCOME_LABELS,
  getActiveXmlPortalCheck,
  hasSupersededXmlPortalCheck,
  formatVerificationHistoryEntry,
} from '../utils/portal';

function summarizeSignature(sig) {
  if (!sig) return { text: 'Chưa có thông tin', tone: 'text-slate-500' };
  if (!sig.available) return { text: 'Không có chữ ký số', tone: 'text-slate-600' };
  const sellerValid = sig.seller?.statusValid;
  const crlValid = sig.crlValid;
  if (sellerValid === false || crlValid === false) {
    return {
      text: sig.seller?.statusMessage || 'Chữ ký số cần kiểm tra',
      tone: 'text-red-700',
    };
  }
  if (sellerValid === true) {
    return { text: 'Chữ ký số hợp lệ', tone: 'text-emerald-800' };
  }
  return {
    text: sig.seller?.statusMessage || 'Có thông tin chữ ký số',
    tone: 'text-slate-800',
  };
}

function formatPortalAmount(raw) {
  if (!raw) return '—';
  const cleaned = String(raw).trim();
  if (/^\d+(?:\.\d{3})*(?:,\d+)?$/.test(cleaned)) return `${cleaned} ₫`;
  const numeric = Number(cleaned.replace(/[^\d.]/g, ''));
  if (Number.isFinite(numeric) && numeric > 0) return `${money(numeric)} ₫`;
  return cleaned;
}

function SignatureDetailBlock({ title, sig }) {
  if (!sig) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
      <p className="font-semibold text-slate-800">{title}</p>
      <dl className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <div>
          <dt className="text-[11px] text-slate-400">Ký bởi</dt>
          <dd className="font-medium text-slate-800">{sig.subject || '—'}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-400">Nhà cung cấp</dt>
          <dd className="text-slate-700">{sig.issuer || '—'}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-400">Hiệu lực</dt>
          <dd className="text-slate-700">
            {sig.validityText ||
              (sig.validFromText || sig.validToText
                ? `${sig.validFromText || '—'} đến ${sig.validToText || '—'}`
                : '—')}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-400">Serial number</dt>
          <dd className="font-mono text-[11px] text-slate-700">{sig.serialNumber || '—'}</dd>
        </div>
      </dl>
      {sig.statusMessage && (
        <p
          className={`mt-2.5 text-xs font-medium ${
            sig.statusValid === false
              ? 'text-red-700'
              : sig.statusValid === true
                ? 'text-emerald-800'
                : 'text-slate-700'
          }`}
        >
          {sig.statusMessage}
        </p>
      )}
    </div>
  );
}

export default function SourceChecks({ state }) {
  const {
    invoice,
    dirty,
    busy,
    captcha,
    getCaptcha,
    verifyCompany,
    recordManual,
    startConnectorVerification,
    connectorState,
  } = state;

  const [code, setCode] = useState('');
  const [manual, setManual] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [copied, setCopied] = useState('');
  const [form, setForm] = useState({
    outcome: 'MATCH',
    note: '',
    checkedAt: new Date().toISOString(),
    evidence: null,
  });

  const disabled =
    dirty || busy || invoice.review_state !== 'draft' || invoice.processing_state !== 'ready';
  const hasXml = Boolean(invoice.xmlReference);

  const latest = (kind) =>
    invoice.checks.find((c) => c.kind === kind && c.invoice_version === invoice.data_version);

  const latestXmlPortal = getActiveXmlPortalCheck(invoice);
  const supersededXmlPortal = hasSupersededXmlPortalCheck(invoice);
  const latestCompany = latest('company');
  const latestInvoiceManual = latest('invoice');

  const portalResult = latestXmlPortal?.result || null;
  const portalReturned = portalResult?.portalReturned || null;
  const portalDisplayed = portalResult?.portalDisplayed || portalResult?.xmlSupplied || null;
  const portalXmlRec = portalResult?.portalXmlReconciliation || null;
  const portalTotal =
    portalReturned?.totalAmountText ||
    portalReturned?.totalAmount ||
    portalDisplayed?.totalAmountText ||
    null;
  const sigSummary = summarizeSignature(portalReturned?.digitalSignatures);
  const sellerActivity =
    portalReturned?.sellerTaxpayer?.activityStatus ||
    (!supersededXmlPortal &&
      (latestCompany?.result?.status || latestCompany?.result?.company?.taxStatus)) ||
    (latestCompany?.method !== 'extension_dom' &&
      (latestCompany?.result?.company?.taxStatus || latestCompany?.result?.status)) ||
    'Chưa có thông tin';

  const toolsExpanded = showTools || Boolean(captcha);

  async function copy() {
    const d = invoice.data;
    try {
      await navigator.clipboard.writeText(
        `MST người bán: ${d.sellerTaxCode}\nKý hiệu: ${d.symbol.replace(/^[1-6](?=[CK])/, '')}\nSố hóa đơn: ${d.number}\nTổng thanh toán: ${d.total}`,
      );
      setCopied('Đã sao chép');
    } catch {
      setCopied('Trình duyệt chưa cho phép sao chép.');
    }
  }

  async function submit(e) {
    e.preventDefault();
    const r = await recordManual({ ...form, checkedAt: new Date(form.checkedAt).toISOString() });
    if (r) setManual(false);
  }

  return (
    <div className="space-y-5">
      <XmlSignatureVerification
        result={
          invoice.xmlReference
            ? invoice.xmlReference.extras?.signatureVerification
            : invoice.extraction?.metadata?.signatureVerification
        }
      />
      {portalResult?.failure && (
        <Alert>
          {
            {
              NOT_FOUND: 'Không tồn tại hóa đơn trên Cổng thuế.',
              CAPTCHA_REJECTED:
                'Mã CAPTCHA không hợp lệ. Hãy tạo phiên mới và nhập lại trên Cổng thuế.',
              NETWORK_ERROR: 'Lỗi kết nối Cổng thuế.',
              UNAVAILABLE: 'Cổng thuế chưa có kết quả.',
            }[portalResult.failure.code]
          }
        </Alert>
      )}
      {dirty && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Lưu dữ liệu PDF trước khi kiểm tra để kết quả gắn đúng hóa đơn hiện tại.
        </div>
      )}

      {/* Thanh thao tác chính */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck size={16} className="shrink-0 text-emerald-800" />
            Kiểm tra trên XML Cổng thuế
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {!hasXml
              ? 'Cần đính kèm tệp XML để kiểm tra qua SmartBill Connector.'
              : connectorState?.detected
                ? 'SmartBill Connector đã sẵn sàng trên trình duyệt.'
                : 'Mở Cổng thuế với tiện ích SmartBill Connector để đồng bộ kết quả.'}
          </p>
        </div>
        <Button
          type="button"
          disabled={!hasXml || busy || dirty}
          onClick={() => void startConnectorVerification()}
        >
          <ExternalLink size={14} />
          Kiểm tra trên Cổng thuế
        </Button>
      </div>

      {connectorState && connectorState.status !== 'idle' && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-5 ${
            connectorState.status === 'synced'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : connectorState.status === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          {connectorState.status === 'synced' ? (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-700" />
          ) : connectorState.status === 'error' ? (
            <AlertCircle size={15} className="mt-0.5 shrink-0 text-red-600" />
          ) : (
            <LoaderCircle size={15} className="mt-0.5 shrink-0 animate-spin text-emerald-700" />
          )}
          <div>
            {connectorState.error || connectorState.message || 'Đang chờ kết quả từ Cổng thuế…'}
          </div>
        </div>
      )}

      {/* Thẻ kết quả Cổng thuế gọn */}
      {portalResult ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge state={latestXmlPortal.outcome}>
                {PORTAL_OUTCOME_LABELS[latestXmlPortal.outcome] || latestXmlPortal.outcome}
              </Badge>
              <span className="text-xs text-slate-500">
                {portalResult.verificationTimestampText || date(latestXmlPortal.checked_at)}
              </span>
            </div>
            <Button type="button" variant="secondary" onClick={() => setDetailOpen(true)}>
              <Eye size={14} />
              Xem chi tiết
            </Button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] text-slate-400">Trạng thái hóa đơn</p>
              <p className="mt-1 text-xs font-semibold leading-5 text-slate-900">
                {portalReturned?.issuanceAndCodeStatus || 'Chưa có thông tin'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] text-slate-400">Chữ ký số</p>
              <p className={`mt-1 text-xs font-semibold leading-5 ${sigSummary.tone}`}>
                {sigSummary.text}
              </p>
              {portalReturned?.signDateText && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Ngày ký: {portalReturned.signDateText}
                </p>
              )}
            </div>
            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] text-slate-400">Hoạt động người bán</p>
              <p className="mt-1 text-xs font-semibold leading-5 text-slate-900">
                {sellerActivity}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] text-slate-400">Tổng thanh toán</p>
              {portalTotal ? (
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  {formatPortalAmount(portalTotal)}
                </p>
              ) : (
                <p className="mt-1 text-xs font-medium text-slate-500">Chưa có thông tin</p>
              )}
            </div>
          </div>

          {portalXmlRec && (
            <div
              className={`mt-3 rounded-lg px-3.5 py-2.5 text-xs ${
                portalXmlRec.status === 'MISMATCHED'
                  ? 'bg-red-50 text-red-900'
                  : 'bg-slate-50 text-slate-600'
              }`}
            >
              {portalXmlRec.status === 'MISMATCHED' ? (
                <span>
                  Phát hiện {portalXmlRec.summary?.mismatched || 0} thông tin sai lệch giữa tệp XML
                  và Cổng thuế.
                </span>
              ) : (portalXmlRec.summary?.matched || 0) > 0 ? (
                <span>
                  Đối chiếu tự động XML – Cổng thuế: {portalXmlRec.summary.matched} trường khớp
                  {(portalXmlRec.summary.insufficientData || 0) > 0
                    ? ` · ${portalXmlRec.summary.insufficientData} trường chưa đủ thông tin`
                    : ''}
                  .
                </span>
              ) : (
                <span>Đã ghi nhận trạng thái từ Cổng thuế · chưa đủ thông tin đối chiếu.</span>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-xs leading-6 text-slate-600">
          {supersededXmlPortal ? (
            <p className="font-medium text-amber-900">
              Tệp XML đã được thay thế. Kết quả kiểm tra trước đó không còn áp dụng — vui lòng kiểm
              tra lại trên Cổng thuế cho tệp XML hiện tại.
            </p>
          ) : (
            <p>Chưa có kết quả kiểm tra từ Cổng thuế cho hóa đơn này.</p>
          )}
          {(latestCompany || latestInvoiceManual) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {latestCompany && latestCompany.method !== 'extension_dom' && (
                <Badge state={latestCompany.outcome}>
                  MST: {PORTAL_OUTCOME_LABELS[latestCompany.outcome] || latestCompany.outcome}
                </Badge>
              )}
              {latestInvoiceManual && (
                <Badge state={latestInvoiceManual.outcome}>
                  Thủ công:{' '}
                  {PORTAL_OUTCOME_LABELS[latestInvoiceManual.outcome] ||
                    latestInvoiceManual.outcome}
                </Badge>
              )}
            </div>
          )}
        </section>
      )}

      {/* Công cụ bổ sung (thu gọn khỏi giao diện chính) */}
      <section className="rounded-xl border border-slate-200">
        <button
          type="button"
          aria-expanded={toolsExpanded}
          onClick={() => setShowTools((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <span>
            Công cụ bổ sung (Tra cứu MST, ghi nhận thủ công, lịch sử · {invoice.checks.length})
          </span>
          {toolsExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {toolsExpanded && (
          <div className="space-y-5 border-t border-slate-200 p-4">
            {/* Tra cứu MST người bán */}
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800">
                    Tra cứu MST người bán (CAPTCHA)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Kiểm tra tình trạng hoạt động từ cổng tra cứu người nộp thuế.
                  </p>
                </div>
                <Badge state={latestCompany?.outcome || 'unchecked'}>
                  {PORTAL_OUTCOME_LABELS[latestCompany?.outcome] || 'Chưa tra cứu'}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button variant="secondary" disabled={disabled} onClick={getCaptcha}>
                  <RefreshCw size={14} />
                  {captcha ? 'Lấy CAPTCHA mới' : 'Tra MST qua CAPTCHA'}
                </Button>
                <a
                  href="https://tracuunnt.gdt.gov.vn/tcnnt/mstdn.jsp"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-slate-400 hover:text-slate-700"
                >
                  Mở trang nguồn <ExternalLink size={12} className="inline" />
                </a>
              </div>
              {captcha && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void verifyCompany(code);
                    setCode('');
                  }}
                  className="mt-4 rounded-xl bg-slate-50 p-4"
                >
                  <img
                    src={captcha.image}
                    alt="CAPTCHA từ cổng tra cứu MST"
                    className="mb-3 max-h-20 max-w-full bg-white"
                  />
                  <label className="mb-2 block text-xs text-slate-500">
                    Nhập đúng chữ hoa/chữ thường theo ảnh, không dấu.
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <input
                      className="input max-w-60"
                      aria-label="Mã CAPTCHA"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <Button busy={busy} type="submit">
                      Tra MST
                    </Button>
                  </div>
                </form>
              )}
              {latestCompany?.result?.company && (
                <div className="mt-4 rounded-xl bg-emerald-50/70 p-3.5 text-xs leading-6">
                  <p className="font-medium text-slate-900">{latestCompany.result.company.name}</p>
                  <p className="text-slate-600">{latestCompany.result.company.address}</p>
                  <p className="font-medium text-emerald-800">
                    {latestCompany.result.company.taxStatus}
                  </p>
                </div>
              )}
              {latestCompany?.method === 'extension_dom' && latestCompany?.result && (
                <div className="mt-4 rounded-xl bg-emerald-50/70 p-3.5 text-xs leading-6">
                  <p className="font-medium text-slate-900">
                    {latestCompany.result.name || `MST ${latestCompany.result.taxCode || '—'}`}
                  </p>
                  {latestCompany.result.address && (
                    <p className="text-slate-600">{latestCompany.result.address}</p>
                  )}
                  <p className="font-medium text-emerald-800">{latestCompany.result.status}</p>
                </div>
              )}
            </div>

            {/* Ghi nhận đối chiếu thủ công */}
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800">
                    Ghi nhận đối chiếu hóa đơn thủ công
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Đính kèm ảnh hoặc PDF bằng chứng sau khi tự tra cứu trên Cổng thuế.
                  </p>
                </div>
                <Badge state={latestInvoiceManual?.outcome || 'unchecked'}>
                  {PORTAL_OUTCOME_LABELS[latestInvoiceManual?.outcome] || 'Chưa đối chiếu'}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  className="btn btn-secondary"
                  href="https://hoadondientu.gdt.gov.vn/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Mở cổng hóa đơn <ExternalLink size={14} />
                </a>
                <Button variant="secondary" onClick={copy}>
                  <Copy size={14} />
                  Sao chép thông tin
                </Button>
                <Button
                  disabled={disabled}
                  onClick={() => {
                    setForm({
                      outcome: 'MATCH',
                      note: '',
                      checkedAt: new Date().toISOString(),
                      evidence: null,
                    });
                    setManual(true);
                  }}
                >
                  Ghi nhận kết quả
                </Button>
              </div>
              {copied && (
                <p className="mt-2 text-xs text-emerald-700" role="status">
                  {copied}
                </p>
              )}
            </div>

            {/* Lịch sử kiểm tra nguồn */}
            <div>
              <h3 className="mb-2 text-xs font-semibold text-slate-700">
                Lịch sử kiểm tra ({invoice.checks.length})
              </h3>
              {!invoice.checks.length ? (
                <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-400">
                  Chưa có lượt kiểm tra nào.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {invoice.checks.map((c) => {
                    const entry = formatVerificationHistoryEntry(c, invoice);
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-slate-200 p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge state={entry.outcome}>{entry.outcomeLabel}</Badge>
                          <span className="text-[11px] font-medium text-slate-700">
                            {entry.title}
                          </span>
                          <span className="text-[11px] text-slate-400">· {entry.sourceLabel}</span>
                          {entry.isOutdatedVersion && (
                            <span className="text-[10px] font-medium text-amber-700">
                              Phiên bản cũ
                            </span>
                          )}
                        </div>
                        <p className="mt-2 break-words leading-5 text-slate-600">{entry.summary}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                          <time>{date(entry.checkedAt)}</time>
                          {entry.evidenceDocumentId && (
                            <a
                              href={invoiceService.documentUrl(entry.evidenceDocumentId)}
                              target="_blank"
                              rel="noreferrer"
                              className="text-emerald-800"
                            >
                              Xem bằng chứng ↗
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Modal "Xem chi tiết" kết quả Cổng thuế */}
      {detailOpen && portalResult && (
        <Modal wide title="Chi tiết kết quả Cổng thuế" onClose={() => setDetailOpen(false)}>
          <div className="space-y-5">
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
                  Thông tin Cổng thuế trả về
                </h3>
                <Badge state={latestXmlPortal.outcome}>
                  {PORTAL_OUTCOME_LABELS[latestXmlPortal.outcome] || latestXmlPortal.outcome}
                </Badge>
              </div>

              <div className="grid gap-3 rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4 text-xs sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <span className="text-[11px] text-slate-400">Tình trạng cấp mã &amp; xử lý</span>
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {portalReturned?.issuanceAndCodeStatus || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400">Thời điểm kiểm tra</span>
                  <p className="mt-0.5 text-slate-800">
                    {portalResult.verificationTimestampText || date(latestXmlPortal.checked_at)}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400">Ngày lập / Ngày ký</span>
                  <p className="mt-0.5 text-slate-800">
                    {portalReturned?.issueDateText || '—'} · Ký:{' '}
                    {portalReturned?.signDateText || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400">Tổng thanh toán</span>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900">
                    {portalTotal ? formatPortalAmount(portalTotal) : 'Chưa đủ thông tin'}
                  </p>
                </div>
              </div>

              {portalDisplayed &&
                (portalDisplayed.invoiceSymbol ||
                  portalDisplayed.invoiceNumber ||
                  portalDisplayed.sellerTaxCode ||
                  portalDisplayed.totalAmountText) && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                    <p className="font-semibold text-slate-800">
                      Thông tin hóa đơn từ trang Cổng thuế
                    </p>
                    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <dt className="text-[11px] text-slate-400">Mẫu hóa đơn</dt>
                        <dd className="mt-0.5 text-slate-800">
                          {portalDisplayed.invoiceTemplateName || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-400">Ký hiệu · Số hóa đơn</dt>
                        <dd className="mt-0.5 font-mono text-slate-800">
                          {portalDisplayed.invoiceSymbol || '—'} ·{' '}
                          {portalDisplayed.invoiceNumber || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-400">MST người bán</dt>
                        <dd className="mt-0.5 font-mono text-slate-800">
                          {portalDisplayed.sellerTaxCode || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-400">Tổng tiền thanh toán</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                          {portalDisplayed.totalAmountText
                            ? formatPortalAmount(portalDisplayed.totalAmountText)
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

              {portalReturned?.digitalSignatures?.available ? (
                <div className="space-y-3">
                  <SignatureDetailBlock
                    title="Chữ ký số người bán"
                    sig={portalReturned.digitalSignatures.seller}
                  />
                  {portalReturned.digitalSignatures.crlStatusText && (
                    <p
                      className={`px-1 text-xs font-medium ${
                        portalReturned.digitalSignatures.crlValid === false
                          ? 'text-red-700'
                          : 'text-emerald-800'
                      }`}
                    >
                      Chứng thư số: {portalReturned.digitalSignatures.crlStatusText}
                    </p>
                  )}
                  <SignatureDetailBlock
                    title="Chữ ký số người mua"
                    sig={portalReturned.digitalSignatures.buyer}
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  Cổng thuế không ghi nhận chữ ký số trên kết quả trả về.
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4 text-xs">
                  <p className="font-semibold text-slate-800">Người nộp thuế — Người bán</p>
                  <p className="mt-2 font-medium text-slate-900">
                    {portalReturned?.sellerTaxpayer?.name || '—'}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-600">
                    MST: {portalReturned?.sellerTaxpayer?.taxCode || '—'}
                  </p>
                  <p className="mt-1 font-medium text-emerald-800">
                    {portalReturned?.sellerTaxpayer?.activityStatus || '—'}
                  </p>
                  {portalReturned?.sellerTaxpayer?.address && (
                    <p className="mt-1 text-slate-500">{portalReturned.sellerTaxpayer.address}</p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 text-xs">
                  <p className="font-semibold text-slate-800">Người nộp thuế — Người mua</p>
                  {portalReturned?.buyerTaxpayer?.present ? (
                    <>
                      <p className="mt-2 font-medium text-slate-900">
                        {portalReturned.buyerTaxpayer.name || '—'}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-slate-600">
                        MST: {portalReturned.buyerTaxpayer.taxCode || '—'}
                      </p>
                      <p className="mt-1 font-medium text-emerald-800">
                        {portalReturned.buyerTaxpayer.activityStatus || '—'}
                      </p>
                      {portalReturned.buyerTaxpayer.address && (
                        <p className="mt-1 text-slate-500">
                          {portalReturned.buyerTaxpayer.address}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="mt-2 text-slate-500">
                      {portalReturned?.buyerTaxpayer?.statusMessage ||
                        'Không có thông tin người mua'}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {portalXmlRec?.fields?.length > 0 && (
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Đối chiếu tự động XML – Cổng thuế
                </h3>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[500px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Trường thông tin</th>
                        <th className="px-3 py-2.5 font-medium">Trên XML</th>
                        <th className="px-3 py-2.5 font-medium">Trên Cổng thuế</th>
                        <th className="px-3 py-2.5 font-medium">Kết quả</th>
                      </tr>
                    </thead>
                    <tbody>
                      {portalXmlRec.fields
                        .filter((f) => f.status !== 'not_applicable')
                        .map((f) => {
                          const displayVal =
                            f.capturedValue || f.portalValue || f.displayedValue || '';
                          return (
                            <tr key={f.key} className="border-t border-slate-100 first:border-0">
                              <td className="px-3 py-2.5 font-medium text-slate-800">{f.label}</td>
                              <td className="max-w-44 break-words px-3 py-2.5 font-mono text-[11px] text-slate-700">
                                {f.xmlValue || '—'}
                              </td>
                              <td className="max-w-44 break-words px-3 py-2.5 font-mono text-[11px] text-slate-700">
                                {displayVal || (
                                  <span className="font-sans text-slate-400">
                                    Chưa có thông tin
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <Badge state={f.status}>
                                  {xmlFieldStatusMeta[f.status]?.label || 'Chưa đủ thông tin'}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-slate-500">
                  Trạng thái Khớp phản ánh sự nhất quán giữa tệp XML và kết quả tra cứu trên Cổng
                  thuế, không thay thế xác thực hóa đơn độc lập.
                </p>
              </section>
            )}
          </div>
        </Modal>
      )}

      {manual && (
        <Modal title="Ghi nhận đối chiếu hóa đơn" onClose={() => !busy && setManual(false)}>
          <form onSubmit={submit} className="space-y-5">
            <p className="text-xs leading-6 text-slate-500">
              Chỉ ghi nhận sau khi bạn đã tự tra cứu trực tiếp trên Cổng thuế.
            </p>
            <label className="block text-xs font-medium">
              Kết quả
              <select
                className="input mt-2"
                value={form.outcome}
                onChange={(e) => setForm({ ...form, outcome: e.target.value })}
              >
                <option value="MATCH">Thông tin khớp</option>
                <option value="MISMATCH">Thông tin không khớp</option>
                <option value="UNAVAILABLE">Chưa đối chiếu được</option>
              </select>
            </label>
            <Field
              label="Thời điểm đối chiếu"
              type="datetime-local"
              value={new Date(
                new Date(form.checkedAt).getTime() - new Date().getTimezoneOffset() * 60000,
              )
                .toISOString()
                .slice(0, 16)}
              onChange={(v) => v && setForm({ ...form, checkedAt: new Date(v).toISOString() })}
            />
            <label className="block text-xs font-medium">
              Nhận xét và căn cứ
              <textarea
                className="input mt-2 min-h-24"
                required
                minLength={10}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder="Ghi rõ nội dung bạn đã tra và kết quả quan sát…"
              />
            </label>
            <label className="block text-xs font-medium">
              Bằng chứng (ảnh hoặc PDF)
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.pdf"
                required={form.outcome !== 'UNAVAILABLE'}
                className="input mt-2 text-xs"
                onChange={(e) => setForm({ ...form, evidence: e.target.files[0] || null })}
              />
            </label>
            <Alert>{state.actionError}</Alert>
            <Button type="submit" busy={busy}>
              Lưu kết quả thủ công
            </Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
