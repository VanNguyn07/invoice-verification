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
import { invoiceService } from '../services/invoice.service';
import { PageHeading, Alert, Button } from '../components/ui';
import PurchaseBillForm from '../components/PurchaseBillForm';
import { emptyBill, emptyBillItem, isBillEmpty, validateBillForm } from '../utils/bill';

function isPdfFile(file) {
  if (!file) return false;
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
}

export default function Upload() {
  const [bill, setBill] = useState(() => emptyBill());
  const [fieldErrors, setFieldErrors] = useState({});
  const [warnings, setWarnings] = useState([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const input = useRef();
  const { upload, busy, error, setError } = useUpload();
  const { data: settings } = useSettings();

  function clearErrorKeys(keys) {
    setFieldErrors((prev) => {
      if (!Object.keys(prev).length) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  }

  function handleFieldChange(key, value) {
    setBill((prev) => ({ ...prev, [key]: value }));
    clearErrorKeys([key, 'seller', 'sellerName', 'sellerTaxCode']);
    setError('');
  }

  function handleItemChange(index, key, value) {
    setBill((prev) => ({
      ...prev,
      items: prev.items.map((it, idx) => (idx === index ? { ...it, [key]: value } : it)),
    }));
    clearErrorKeys([`items.${index}.${key}`, 'items', 'totalAmount']);
    setError('');
  }

  function handleAddItem() {
    setBill((prev) => ({ ...prev, items: [...prev.items, emptyBillItem()] }));
    clearErrorKeys(['items', 'totalAmount']);
  }

  function handleRemoveItem(index) {
    setBill((prev) => {
      if (prev.items.length <= 1) return prev;
      return { ...prev, items: prev.items.filter((_, idx) => idx !== index) };
    });
    setFieldErrors({});
    setWarnings((prev) => prev.filter((w) => w.rowIndex !== index));
  }

  async function handleImportExcel(excelFile) {
    setImporting(true);
    setImportError('');
    setError('');
    try {
      const res = await invoiceService.importBillExcel(excelFile);
      const imported = res.bill || emptyBill();
      setBill({
        sellerName: imported.sellerName || '',
        sellerTaxCode: imported.sellerTaxCode || '',
        source: 'excel',
        sourceFileName: imported.sourceFileName || excelFile.name,
        items: imported.items?.length ? imported.items : [emptyBillItem()],
      });
      setFieldErrors(res.fieldErrors || {});
      setWarnings(res.warnings || []);
    } catch (e) {
      setImportError(e.message);
    } finally {
      setImporting(false);
    }
  }

  async function handleInvoiceSelection(selected) {
    if (!selected || busy) return;
    setError('');

    if (isPdfFile(selected)) {
      const validation = validateBillForm(bill);
      if (!validation.valid) {
        setFieldErrors(validation.fieldErrors);
        setFile(null);
        setError('Bill mua hàng chưa hợp lệ. Vui lòng hoàn thiện các trường được đánh dấu trước khi tải PDF hóa đơn.');
        return;
      }
      setFieldErrors({});
      setFile(selected);
      const result = await upload(selected, validation.normalizedBill);
      if (result?.error?.diagnostics?.fieldErrors) {
        setFieldErrors(result.error.diagnostics.fieldErrors);
      }
      return;
    }

    setFile(selected);
  }

  async function handleManualSubmit() {
    if (!file || busy) return;
    const empty = isBillEmpty(bill);
    if (empty && !isPdfFile(file)) {
      await upload(file, null);
      return;
    }
    const validation = validateBillForm(bill);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      setError('Bill mua hàng chưa hợp lệ. Vui lòng hoàn thiện các trường được đánh dấu.');
      return;
    }
    setFieldErrors({});
    const result = await upload(file, validation.normalizedBill);
    if (result?.error?.diagnostics?.fieldErrors) {
      setFieldErrors(result.error.diagnostics.fieldErrors);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="TIẾP NHẬN TÀI LIỆU & BILL MUA HÀNG"
        title="Hoàn thiện bill mua hàng và tải hóa đơn GTGT"
        description="Nhập bill mua hàng thủ công hoặc import Excel (.xlsx), sau đó chọn hoặc kéo thả PDF hóa đơn GTGT để hệ thống tự động trích xuất và đối chiếu."
      />
      <div className="grid gap-7 xl:grid-cols-[1.7fr_1fr]">
        <div className="space-y-6">
          <section className="panel p-7">
            <div className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              <span className="grid size-5 place-items-center rounded-full bg-emerald-100 text-[10px]">
                1
              </span>
              Bước 1 · Bill mua hàng
            </div>
            <PurchaseBillForm
              bill={bill}
              onChangeField={handleFieldChange}
              onChangeItem={handleItemChange}
              onAddItem={handleAddItem}
              onRemoveItem={handleRemoveItem}
              onImportExcel={handleImportExcel}
              importing={importing}
              importError={importError}
              fieldErrors={fieldErrors}
              warnings={warnings}
              disabled={busy}
            />
          </section>

          <section className="panel p-7">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              <span className="grid size-5 place-items-center rounded-full bg-emerald-100 text-[10px]">
                2
              </span>
              Bước 2 · Hóa đơn GTGT
            </div>
            <h2 className="text-base font-semibold">Tải tài liệu hóa đơn GTGT</h2>
            <p className="mb-6 mt-2 text-xs leading-6 text-slate-500">
              Khi bạn chọn hoặc kéo thả tệp PDF, hệ thống sẽ kiểm tra bill mua hàng; nếu hợp lệ sẽ
              tải PDF lên, trích xuất và tự động đối chiếu ngay lập tức.
            </p>
            <input
              ref={input}
              type="file"
              aria-label="Tải lên tài liệu hóa đơn"
              className="hidden"
              accept=".pdf,.png,.jpg,.jpeg,.xml"
              onChange={(e) => {
                const selected = e.target.files?.[0] || null;
                e.target.value = '';
                void handleInvoiceSelection(selected);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (!busy) void handleInvoiceSelection(e.dataTransfer.files?.[0] || null);
              }}
              className={`flex min-h-60 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 transition ${drag ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-[#fafbf8] hover:border-emerald-300'}`}
            >
              <span className="mb-4 grid size-14 place-items-center rounded-2xl border border-emerald-100 bg-white text-emerald-800 shadow-sm">
                <UploadCloud size={26} />
              </span>
              <span className="text-base font-medium">
                {busy ? 'Đang kiểm tra bill và tải tài liệu…' : 'Kéo thả tài liệu hóa đơn vào đây'}
              </span>
              <span className="mt-2 text-sm text-slate-500">
                hoặc <span className="font-medium text-emerald-800">chọn tệp từ máy</span>
              </span>
              <span className="mt-5 text-[11px] text-slate-400">
                PDF (tự động tạo hồ sơ & đối chiếu) · PNG · JPG · XML / Tối đa{' '}
                {settings?.maxUploadMb || 15} MB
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
                <button
                  type="button"
                  aria-label="Bỏ chọn tệp"
                  disabled={busy}
                  onClick={() => setFile(null)}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            <div className="mt-5">
              <Alert>{error}</Alert>
            </div>
            <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
              <p className="max-w-sm text-[11px] leading-5 text-slate-400">
                Tài liệu gốc và dữ liệu bill được lưu theo phiên bản để theo dõi lịch sử đối chiếu.
              </p>
              <Button busy={busy} disabled={!file} onClick={handleManualSubmit}>
                Tạo hồ sơ <ArrowRight size={16} />
              </Button>
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <div className="panel p-6">
            <p className="text-[10px] font-semibold tracking-widest text-emerald-800">
              QUY TRÌNH ĐỐI CHIẾU TỰ ĐỘNG
            </p>
            <div className="mt-6 space-y-7">
              {[
                [
                  ScanLine,
                  '01',
                  'Hoàn thiện bill mua hàng',
                  'Nhập tay hoặc import Excel (.xlsx). Hệ thống tự tính thành tiền từng dòng và tổng thanh toán VND.',
                ],
                [
                  CheckCheck,
                  '02',
                  'Tải PDF & đối chiếu ngầm',
                  'Chọn hoặc kéo thả PDF: hệ thống kiểm tra bill, trích xuất hóa đơn và tự động đối chiếu bên bán và tổng tiền.',
                ],
                [
                  FolderCheck,
                  '03',
                  'Theo dõi lịch sử & cổng thuế',
                  'Kết quả đối chiếu bill được lưu theo phiên bản và hiển thị tách biệt với kết quả xác minh cổng thuế.',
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
            Đối chiếu tự động chỉ sử dụng ba trường từ hóa đơn (tên bên bán, MST bên bán và tổng
            thanh toán) và không thay thế việc kiểm tra bản gốc hoặc xác minh trên cổng thuế.
          </div>
        </aside>
      </div>
    </>
  );
}
