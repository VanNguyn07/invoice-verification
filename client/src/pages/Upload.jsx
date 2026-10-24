import { useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  ArrowRight,
  ScanLine,
  CheckCheck,
  FolderCheck,
  X,
} from 'lucide-react';
import { useUpload, useSettings } from '../hooks/useInvoices';
import { PageHeading, Alert, Button } from '../components/ui';
export default function Upload() {
  const [file, setFile] = useState(null),
    [drag, setDrag] = useState(false),
    input = useRef(),
    { upload, busy, error } = useUpload(),
    { data: settings } = useSettings();
  return (
    <>
      <PageHeading
        eyebrow="TIẾP NHẬN TÀI LIỆU"
        title="Bắt đầu từ hóa đơn của bạn"
        description="Tải tài liệu lên, hệ thống sẽ trích xuất để bạn kiểm tra và xác nhận với bản gốc."
      />
      <div className="grid gap-7 xl:grid-cols-[1.7fr_1fr]">
        <section className="panel p-7">
          <h2 className="text-base font-semibold">Tải tài liệu hóa đơn GTGT</h2>
          <p className="mb-6 mt-2 text-xs leading-6 text-slate-500">
            Mỗi tài liệu tương ứng một hồ sơ. Chọn một hóa đơn để bắt đầu.
          </p>
          <input
            ref={input}
            type="file"
            className="hidden"
            accept=".pdf,.png,.jpg,.jpeg,.xml"
            onChange={(e) => setFile(e.target.files[0] || null)}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!busy) setFile(e.dataTransfer.files[0] || null);
            }}
            className={`flex min-h-72 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 transition ${drag ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-[#fafbf8] hover:border-emerald-300'}`}
          >
            <span className="mb-5 grid size-16 place-items-center rounded-2xl border border-emerald-100 bg-white text-emerald-800 shadow-sm">
              <UploadCloud size={28} />
            </span>
            <span className="text-base font-medium">Kéo thả tài liệu vào đây</span>
            <span className="mt-2 text-sm text-slate-500">
              hoặc <span className="font-medium text-emerald-800">chọn tệp từ máy</span>
            </span>
            <span className="mt-6 text-[11px] text-slate-400">
              PDF · PNG · JPG · XML / Tối đa {settings?.maxUploadMb || 15} MB
            </span>
          </button>
          {file && (
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-4">
              <FileText size={22} className="shrink-0 text-emerald-700" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {(file.size / 1024 / 1024).toFixed(2)} MB
                </p>
              </div>
              <button aria-label="Bỏ chọn tệp" disabled={busy} onClick={() => setFile(null)}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="mt-5">
            <Alert>{error}</Alert>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <p className="max-w-xs text-[11px] leading-5 text-slate-400">
              Tài liệu gốc được giữ lại để bạn đối chiếu trong suốt quá trình xử lý.
            </p>
            <Button busy={busy} disabled={!file} onClick={() => upload(file)}>
              Tạo hồ sơ <ArrowRight size={16} />
            </Button>
          </div>
        </section>
        <aside className="space-y-5">
          <div className="panel p-6">
            <p className="text-[10px] font-semibold tracking-widest text-emerald-800">
              SAU KHI TẢI LÊN
            </p>
            <div className="mt-6 space-y-7">
              {[
                [
                  ScanLine,
                  '01',
                  'Đọc nội dung',
                  'PDF có lớp chữ được đọc trực tiếp; ảnh và trang scan dùng OCR; XML được đọc cấu trúc.',
                ],
                [
                  CheckCheck,
                  '02',
                  'Kiểm tra cùng bản gốc',
                  'Bạn sửa thông tin chưa chính xác, kiểm tra cảnh báo và thực hiện đối chiếu nguồn.',
                ],
                [
                  FolderCheck,
                  '03',
                  'Lưu quyết định',
                  'Ghi nhận kết quả, bằng chứng và quyết định nội bộ trong hồ sơ.',
                ],
              ].map(([Icon, n, t, d]) => (
                <div key={n} className="flex gap-4">
                  <span className="text-emerald-800">
                    <Icon size={20} />
                  </span>
                  <div>
                    <p className="text-sm font-medium">{t}</p>
                    <p className="mt-2 text-xs leading-6 text-slate-500">{d}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200/70 bg-amber-50/60 p-5 text-xs leading-6 text-amber-900">
            Dữ liệu trích xuất cần được kiểm tra. Việc đọc được XML hoặc hình chữ ký trong PDF chưa
            xác nhận chữ ký số hợp lệ.
          </div>
        </aside>
      </div>
    </>
  );
}
