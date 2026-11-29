import { useState } from 'react';
import {
  ExternalLink,
  RefreshCw,
  Copy,
  Puzzle,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
} from 'lucide-react';
import { Alert, Badge, Button, Field, Modal, date, money } from './ui';
import { invoiceService } from '../services/invoice.service';

const outcomeLabels = {
  FOUND: 'Tìm thấy MST',
  MATCH: 'Thông tin khớp',
  MISMATCH: 'Thông tin không khớp',
  NOT_FOUND: 'MST không hoạt động / không tìm thấy',
  CAPTCHA_REJECTED: 'Cổng từ chối CAPTCHA',
  UNAVAILABLE: 'Chưa đối chiếu được',
  UNRECOGNIZED_RESPONSE: 'Chưa đọc được phản hồi',
  ERROR: 'Chưa xác định trạng thái NNT',
};

const methodLabels = {
  manual: 'Ghi nhận thủ công',
  backend: 'Qua backend',
  extension_dom: 'Thu thập qua SmartBill Connector (DOM trình duyệt)',
};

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

  const latestXmlPortal = latest('xml_portal');
  const latestCompany = latest('company');

  async function copy() {
    const d = invoice.data;
    try {
      await navigator.clipboard.writeText(
        `MST người bán: ${d.sellerTaxCode}\nKý hiệu: ${d.symbol.replace(/^1(?=[CK])/, '')}\nSố hóa đơn: ${d.number}\nTổng thanh toán: ${d.total}`,
      );
      setCopied('Đã sao chép');
    } catch {
      setCopied('Trình duyệt chưa cho phép sao chép; dùng thông tin trong hồ sơ.');
    }
  }

  async function submit(e) {
    e.preventDefault();
    const r = await recordManual({ ...form, checkedAt: new Date(form.checkedAt).toISOString() });
    if (r) setManual(false);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs leading-6 text-slate-600">
        Kết quả từ <strong>SmartBill Connector</strong> đọc dữ liệu hiển thị trên DOM trình duyệt
        sau khi người dùng hoàn tất CAPTCHA trên <strong>hoadondientu.gdt.gov.vn</strong>, tách
        biệt hoàn toàn với API xác thực độc lập và kết quả đối chiếu bill mua hàng.
      </div>

      {dirty && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
          Lưu dữ liệu PDF trước khi đối chiếu để kết quả gắn đúng phiên bản hồ sơ.
        </div>
      )}

      {/* 1. SmartBill Connector */}
      <section className="rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Puzzle size={15} className="text-emerald-800" />
              1. Kiểm tra XML qua SmartBill Connector
            </h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              Mở Cổng hóa đơn điện tử với phiên gắn kết theo hồ sơ và phiên bản XML v
              {invoice.xmlReference?.version || '—'}. Khi bạn tải XML và nhập CAPTCHA trên cổng
              thuế, SmartBill Connector tự động chuyển kết quả về hồ sơ này.
            </p>
          </div>
          <Badge state={latestXmlPortal?.outcome || 'unchecked'}>
            {latestXmlPortal
              ? outcomeLabels[latestXmlPortal.outcome] || latestXmlPortal.outcome
              : 'Chưa kiểm tra'}
          </Badge>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            disabled={!hasXml || busy || dirty}
            onClick={() => void startConnectorVerification()}
          >
            <ExternalLink size={14} />
            Kiểm tra trên Cổng thuế
          </Button>
          <span className="text-[11px] text-slate-500">
            {!hasXml
              ? 'Chưa có nguồn đối chiếu XML — bổ sung tệp XML tham chiếu để kích hoạt SmartBill Connector.'
              : connectorState?.detected
                ? 'Đã phát hiện SmartBill Connector trên trình duyệt'
                : 'Chưa phát hiện tiện ích SmartBill Connector (hãy nạp thư mục extension/ vào Firefox)'}
          </span>
        </div>

        {connectorState && connectorState.status !== 'idle' && (
          <div
            className={`mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-5 ${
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
              {connectorState.error || connectorState.message || 'Đang xử lý phiên Connector…'}
            </div>
          </div>
        )}

        {latestXmlPortal?.result && (
          <div className="mt-4 space-y-2 rounded-xl border border-emerald-200/70 bg-[#f6faf4] p-4 text-xs leading-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-emerald-950">
                {latestXmlPortal.result.portalReturned?.issuanceAndCodeStatus || 'Đã thu thập kết quả Cổng thuế'}
              </strong>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                Thu thập DOM trình duyệt · XML v{latestXmlPortal.result.xmlVersion}
              </span>
            </div>
            {latestXmlPortal.result.verificationTimestampText && (
              <p className="text-slate-600">
                Thời điểm cổng thuế ghi nhận:{' '}
                <strong>{latestXmlPortal.result.verificationTimestampText}</strong>
              </p>
            )}
            {latestXmlPortal.result.portalReturned?.digitalSignatures && (
              <p className="text-slate-600">
                Chữ ký số:{' '}
                {latestXmlPortal.result.portalReturned.digitalSignatures.available
                  ? latestXmlPortal.result.portalReturned.digitalSignatures.seller?.statusMessage ||
                    'Có thông tin chữ ký số'
                  : 'Trang kết quả không hiển thị khối chữ ký số'}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. Trạng thái người nộp thuế (Tái sử dụng từ Connector hoặc tra cứu CAPTCHA backend) */}
      <section className="rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">2. Trạng thái hoạt động MST người bán</h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              {latestCompany?.method === 'extension_dom'
                ? 'Đã tự động tái sử dụng trạng thái người nộp thuế từ kết quả Cổng thuế qua SmartBill Connector.'
                : 'Có thể tự động tái sử dụng khi chạy SmartBill Connector hoặc tra cứu trực tiếp qua CAPTCHA backend.'}
            </p>
          </div>
          <Badge state={latestCompany?.outcome || 'unchecked'}>
            {outcomeLabels[latestCompany?.outcome] || 'Chưa đối chiếu'}
          </Badge>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button variant="secondary" disabled={disabled} onClick={getCaptcha}>
            <RefreshCw size={14} />
            {captcha ? 'Lấy CAPTCHA mới' : 'Tra MST qua CAPTCHA'}
          </Button>
          <a
            href="https://tracuunnt.gdt.gov.vn/tcnnt/mstdn.jsp"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-slate-400"
          >
            Xem nguồn <ExternalLink size={12} className="inline" />
          </a>
        </div>
        {captcha && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verifyCompany(code);
              setCode('');
            }}
            className="mt-5 rounded-xl bg-slate-50 p-4"
          >
            <img
              src={captcha.image}
              alt="CAPTCHA từ cổng tra cứu MST"
              className="mb-4 max-h-20 max-w-full bg-white"
            />
            <label className="mb-2 block text-xs text-slate-500">
              Nhập đúng chữ hoa/chữ thường theo ảnh, không dấu.
            </label>
            <div className="flex gap-3">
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
          <div className="mt-5 rounded-xl bg-emerald-50/70 p-4 text-xs leading-6">
            <p className="font-medium">{latestCompany.result.company.name}</p>
            <p>{latestCompany.result.company.address}</p>
            <p className="text-emerald-800">{latestCompany.result.company.taxStatus}</p>
          </div>
        )}
        {latestCompany?.method === 'extension_dom' && latestCompany?.result && (
          <div className="mt-5 rounded-xl bg-emerald-50/70 p-4 text-xs leading-6">
            <p className="font-medium">
              {latestCompany.result.name || `MST ${latestCompany.result.taxCode || '—'}`}
            </p>
            {latestCompany.result.address && <p>{latestCompany.result.address}</p>}
            <p className="text-emerald-800">
              {latestCompany.result.status} · (Tái sử dụng từ SmartBill Connector)
            </p>
          </div>
        )}
      </section>

      {/* 3. Ghi nhận đối chiếu hóa đơn thủ công */}
      <section className="rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">3. Ghi nhận đối chiếu hóa đơn thủ công</h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              Dùng khi bạn tự tra trên Cổng thuế và muốn đính kèm bằng chứng ảnh/PDF trực tiếp.
            </p>
          </div>
          <Badge state={latest('invoice')?.outcome || 'unchecked'}>
            {outcomeLabels[latest('invoice')?.outcome] || 'Chưa đối chiếu'}
          </Badge>
        </div>
        <div className="mt-4 rounded-lg bg-slate-50 p-4 text-xs leading-7 text-slate-600">
          <p>
            MST: <strong>{invoice.data.sellerTaxCode || '—'}</strong> · Ký hiệu:{' '}
            <strong>{invoice.data.symbol?.replace(/^1(?=[CK])/, '') || '—'}</strong>
          </p>
          <p>
            Số: <strong>{invoice.data.number || '—'}</strong> · Tổng:{' '}
            <strong>{money(invoice.data.total)} VND</strong>
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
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
      </section>

      {/* 4. Lịch sử đối chiếu */}
      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Lịch sử kiểm tra nguồn · {invoice.checks.length} lượt
        </h3>
        {!invoice.checks.length ? (
          <p className="rounded-xl bg-slate-50 p-5 text-xs text-slate-400">
            Chưa có kết quả. Thông tin chưa đối chiếu không đồng nghĩa hóa đơn không hợp lệ.
          </p>
        ) : (
          <div className="space-y-3">
            {invoice.checks.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge state={c.outcome}>{outcomeLabels[c.outcome] || c.outcome}</Badge>
                  <span className="text-[10px] text-slate-400">
                    {c.kind === 'company'
                      ? 'MST NNT'
                      : c.kind === 'xml_portal'
                        ? 'XML · Cổng thuế'
                        : 'Hóa đơn'}{' '}
                    · {methodLabels[c.method] || c.method} · v{c.invoice_version}
                  </span>
                  {c.invoice_version !== invoice.data_version && (
                    <span className="text-[10px] font-medium text-amber-700">
                      Dữ liệu cũ · cần đối chiếu lại
                    </span>
                  )}
                </div>
                <p className="mt-3 break-words text-xs leading-6 text-slate-600">
                  {c.note || c.result?.message || 'Đã ghi nhận phản hồi từ nguồn.'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                  <time>{date(c.checked_at)}</time>
                  <a href={c.source} target="_blank" rel="noreferrer" className="text-emerald-800">
                    Nguồn tra cứu ↗
                  </a>
                  {c.evidence_document_id && (
                    <a
                      href={invoiceService.documentUrl(c.evidence_document_id)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-800"
                    >
                      Xem bằng chứng ↗
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {manual && (
        <Modal title="Ghi nhận đối chiếu hóa đơn" onClose={() => !busy && setManual(false)}>
          <form onSubmit={submit} className="space-y-5">
            <p className="text-xs leading-6 text-slate-500">
              Chỉ ghi nhận sau khi bạn đã tự tra trên cổng thuế. Kết quả gắn với phiên bản{' '}
              {invoice.data_version} và tài khoản đang đăng nhập.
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
