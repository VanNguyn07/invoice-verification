import { useState } from 'react';
import { ExternalLink, RefreshCw, Copy, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Field, Modal, date, money } from './ui';
import { invoiceService } from '../services/invoice.service';
const outcomeLabels = {
  FOUND: 'Tìm thấy MST',
  MATCH: 'Thông tin khớp (thủ công)',
  MISMATCH: 'Thông tin không khớp',
  NOT_FOUND: 'Không tìm thấy MST',
  CAPTCHA_REJECTED: 'Cổng từ chối CAPTCHA',
  UNAVAILABLE: 'Chưa đối chiếu được',
  UNRECOGNIZED_RESPONSE: 'Chưa đọc được phản hồi',
};
export default function SourceChecks({ state }) {
  const { invoice, dirty, busy, captcha, getCaptcha, verifyCompany, recordManual } = state;
  const [code, setCode] = useState(''),
    [manual, setManual] = useState(false),
    [copied, setCopied] = useState(''),
    [form, setForm] = useState({
      outcome: 'MATCH',
      note: '',
      checkedAt: new Date().toISOString(),
      evidence: null,
    });
  const disabled =
    dirty || busy || invoice.review_state !== 'draft' || invoice.processing_state !== 'ready';
  const latest = (kind) =>
    invoice.checks.find((c) => c.kind === kind && c.invoice_version === invoice.data_version);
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
        Xác minh qua <strong>cổng thuế</strong> (MST người nộp thuế và hóa đơn GTGT trên cổng GDT)
        tách biệt hoàn toàn với kết quả <strong>đối chiếu bill mua hàng</strong>.
      </div>
      {dirty && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
          Lưu dữ liệu trước khi đối chiếu để kết quả gắn đúng phiên bản hồ sơ.
        </div>
      )}
      <section className="rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">1. Thông tin người nộp thuế</h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              Tra MST người bán từ backend. Bạn tự đọc và nhập CAPTCHA; mỗi lượt gửi kết thúc phiên.
            </p>
          </div>
          <Badge state={latest('company')?.outcome || 'unchecked'}>
            {outcomeLabels[latest('company')?.outcome] || 'Chưa đối chiếu'}
          </Badge>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button variant="secondary" disabled={disabled} onClick={getCaptcha}>
            <RefreshCw size={14} />
            {captcha ? 'Lấy CAPTCHA mới' : 'Lấy CAPTCHA'}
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
        {latest('company')?.result?.company && (
          <div className="mt-5 rounded-xl bg-emerald-50/70 p-4 text-xs leading-6">
            <p className="font-medium">{latest('company').result.company.name}</p>
            <p>{latest('company').result.company.address}</p>
            <p className="text-emerald-800">{latest('company').result.company.taxStatus}</p>
          </div>
        )}
      </section>
      <section className="rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">2. Đối chiếu hóa đơn GTGT</h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              Bạn tra trực tiếp trên cổng hóa đơn rồi ghi nhận kết quả. Đây là kết quả thủ công, có
              người thực hiện và bằng chứng.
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
      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Lịch sử đối chiếu · {invoice.checks.length} lượt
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
                    {c.kind === 'company' ? 'MST' : 'Hóa đơn'} ·{' '}
                    {c.method === 'manual' ? 'Ghi nhận thủ công' : 'Qua backend'} · v
                    {c.invoice_version}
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
