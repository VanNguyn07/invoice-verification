import { useRef, useState } from 'react';
import {
  UploadCloud,
  FileCode2,
  FileText,
  ArrowRight,
  ScanLine,
  CheckCheck,
  ShieldCheck,
  Eye,
  ReceiptText,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useUpload, useSettings } from '../hooks/useInvoices';
import { invoiceService } from '../services/invoice.service';
import { PageHeading, Alert, Button, Modal, Badge, money } from '../components/ui';
import XmlInvoicePreview, { signatureLabels } from '../components/XmlInvoicePreview';
import PurchaseBillForm from '../components/PurchaseBillForm';
import {
  emptyBill,
  emptyBillItem,
  isBillEmpty,
  validateBillForm,
  calculateBillTotal,
} from '../utils/bill';

function isPdfOrImageFile(file) {
  if (!file) return false;
  return (
    file.type === 'application/pdf' ||
    file.type.startsWith('image/') ||
    /\.(?:pdf|png|jpe?g)$/i.test(file.name || '')
  );
}

function isXmlFile(file) {
  if (!file) return false;
  return (
    file.type === 'application/xml' ||
    file.type === 'text/xml' ||
    /\.xml$/i.test(file.name || '')
  );
}

export default function Upload() {
  const xmlInput = useRef();
  const pdfInput = useRef();

  const [xmlFile, setXmlFile] = useState(null);
  const [xmlPreview, setXmlPreview] = useState(null);
  const [xmlLoading, setXmlLoading] = useState(false);
  const [xmlError, setXmlError] = useState('');
  const [xmlDrag, setXmlDrag] = useState(false);
  const [showXmlModal, setShowXmlModal] = useState(false);

  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billAttached, setBillAttached] = useState(false);
  const [bill, setBill] = useState(() => emptyBill());
  const [fieldErrors, setFieldErrors] = useState({});
  const [warnings, setWarnings] = useState([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const [pdfFile, setPdfFile] = useState(null);
  const [pdfDrag, setPdfDrag] = useState(false);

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
  }

  function handleItemChange(index, key, value) {
    setBill((prev) => ({
      ...prev,
      items: prev.items.map((it, idx) => (idx === index ? { ...it, [key]: value } : it)),
    }));
    clearErrorKeys([`items.${index}.${key}`, 'items', 'totalAmount']);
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

  function handleConfirmBillModal() {
    if (isBillEmpty(bill)) {
      setBillAttached(false);
      setBillModalOpen(false);
      return;
    }
    const validation = validateBillForm(bill);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      return;
    }
    setFieldErrors({});
    setBillAttached(true);
    setBillModalOpen(false);
  }

  function handleClearBill() {
    setBill(emptyBill());
    setBillAttached(false);
    setFieldErrors({});
    setWarnings([]);
    setImportError('');
    setBillModalOpen(false);
  }

  async function handleXmlSelection(selected) {
    if (!selected || busy || xmlLoading) return;
    setXmlError('');
    setError('');
    if (!isXmlFile(selected)) {
      setXmlError('Vui lòng chọn tệp XML hóa đơn hợp lệ (.xml).');
      return;
    }
    setXmlLoading(true);
    try {
      const res = await invoiceService.previewXml(selected);
      setXmlFile(selected);
      setXmlPreview(res);
    } catch (e) {
      setXmlFile(null);
      setXmlPreview(null);
      setXmlError(e.message || 'Không đọc được tệp XML hóa đơn.');
    } finally {
      setXmlLoading(false);
    }
  }

  function getNormalizedOptionalBill() {
    if (!billAttached || isBillEmpty(bill)) return null;
    const validation = validateBillForm(bill);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      return false;
    }
    return validation.normalizedBill;
  }

  async function handlePdfSelection(selected) {
    if (!selected || busy) return;
    setError('');
    if (!isPdfOrImageFile(selected)) {
      setError('Vui lòng chọn tệp PDF, PNG hoặc JPG bản thể hiện hóa đơn.');
      return;
    }
    const optionalBill = getNormalizedOptionalBill();
    if (optionalBill === false) {
      setError('Bill mua hàng đang mở còn thiếu thông tin. Vui lòng kiểm tra hoặc gỡ bill.');
      setBillModalOpen(true);
      return;
    }
    setPdfFile(selected);
    await upload(selected, optionalBill, xmlFile || null);
  }

  async function handleManualSubmit() {
    if (!pdfFile || busy) return;
    const optionalBill = getNormalizedOptionalBill();
    if (optionalBill === false) {
      setBillModalOpen(true);
      return;
    }
    await upload(pdfFile, optionalBill, xmlFile || null);
  }

  const billTotal = calculateBillTotal(bill.items);

  return (
    <>
      <PageHeading
        eyebrow="TIẾP NHẬN HỒ SƠ HÓA ĐƠN"
        title="Tải PDF hóa đơn và nguồn đối chiếu"
        description="PDF là tài liệu chính để tạo hồ sơ và trích xuất dữ liệu. Tệp XML (khuyến nghị) và bill mua hàng là tùy chọn, có thể đính kèm ngay hoặc bổ sung sau trong Workspace."
      />

      <div className="grid gap-7 xl:grid-cols-[1.7fr_1fr]">
        <div className="space-y-6">
          {/* Tài liệu chính: PDF / Ảnh */}
          <section className="panel p-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                <FileText size={15} />
                Hóa đơn PDF / Ảnh (Dữ liệu chính)
              </div>
              <Badge state="passed">Sẵn sàng tiếp nhận</Badge>
            </div>
            <p className="mb-5 text-xs leading-6 text-slate-500">
              Chọn hoặc kéo thả tệp PDF hóa đơn GTGT (hoặc ảnh) để tạo hồ sơ và trích xuất dữ liệu
              ngay lập tức, không bắt buộc phải có sẵn XML hay bill mua hàng.
            </p>

            <input
              ref={pdfInput}
              type="file"
              aria-label="Tải lên tài liệu hóa đơn"
              className="hidden"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                const selected = e.target.files?.[0] || null;
                e.target.value = '';
                void handlePdfSelection(selected);
              }}
            />

            <button
              type="button"
              disabled={busy}
              onClick={() => pdfInput.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setPdfDrag(true);
              }}
              onDragLeave={() => setPdfDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setPdfDrag(false);
                if (!busy) void handlePdfSelection(e.dataTransfer.files?.[0] || null);
              }}
              className={`flex min-h-52 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 transition ${
                pdfDrag
                  ? 'border-emerald-600 bg-emerald-50'
                  : 'border-slate-200 bg-[#fafbf8] hover:border-emerald-300'
              }`}
            >
              <span className="mb-4 grid size-14 place-items-center rounded-2xl border border-emerald-100 bg-white text-emerald-800 shadow-sm">
                <UploadCloud size={26} />
              </span>
              <span className="text-base font-medium text-slate-900">
                {busy
                  ? 'Đang tạo hồ sơ và trích xuất dữ liệu…'
                  : 'Kéo thả tệp PDF hóa đơn vào đây'}
              </span>
              <span className="mt-2 text-sm text-slate-500">
                hoặc <span className="font-medium text-emerald-800">chọn tệp PDF từ máy</span>
              </span>
              <span className="mt-4 text-[11px] text-slate-400">
                PDF · PNG · JPG / Tối đa {settings?.maxUploadMb || 15} MB
              </span>
            </button>

            {pdfFile && (
              <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-4">
                <FileText size={22} className="shrink-0 text-emerald-700" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{pdfFile.name}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {(pdfFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Bỏ chọn tệp PDF"
                  disabled={busy}
                  onClick={() => setPdfFile(null)}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            <div className="mt-5">
              <Alert>{error}</Alert>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-6">
              <p className="max-w-sm text-[11px] leading-5 text-slate-400">
                {xmlPreview
                  ? 'Đã gắn XML tham chiếu — hệ thống sẽ tự động đối chiếu PDF–XML sau khi trích xuất.'
                  : 'Chưa gắn XML — bạn vẫn tạo hồ sơ bình thường và có thể bổ sung XML sau trong Workspace.'}
              </p>
              <Button busy={busy} disabled={!pdfFile} onClick={handleManualSubmit}>
                Tạo hồ sơ <ArrowRight size={16} />
              </Button>
            </div>
          </section>

          {/* Nguồn đối chiếu chính (Khuyến nghị · Tùy chọn): XML */}
          <section className="panel p-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                <FileCode2 size={15} />
                Tệp XML tham chiếu (Khuyến nghị · Tùy chọn)
              </div>
              {xmlPreview ? (
                <Badge state="matched">Đã đọc XML</Badge>
              ) : (
                <Badge state="pending">Tùy chọn</Badge>
              )}
            </div>
            <p className="mb-5 text-xs leading-6 text-slate-500">
              XML là nguồn đối chiếu chính được khuyến nghị cho hóa đơn điện tử. Hệ thống tự động
              đọc trước để kiểm tra và đối chiếu ngay khi có PDF, không ghi đè dữ liệu trích xuất từ
              PDF.
            </p>

            <input
              ref={xmlInput}
              type="file"
              aria-label="Chọn tệp XML hóa đơn"
              className="hidden"
              accept=".xml,text/xml,application/xml"
              onChange={(e) => {
                const selected = e.target.files?.[0] || null;
                e.target.value = '';
                void handleXmlSelection(selected);
              }}
            />

            {!xmlPreview ? (
              <button
                type="button"
                disabled={busy || xmlLoading}
                onClick={() => xmlInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setXmlDrag(true);
                }}
                onDragLeave={() => setXmlDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setXmlDrag(false);
                  if (!busy && !xmlLoading) void handleXmlSelection(e.dataTransfer.files?.[0] || null);
                }}
                className={`flex min-h-40 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 transition ${
                  xmlDrag
                    ? 'border-emerald-600 bg-emerald-50'
                    : 'border-slate-200 bg-[#fafbf8] hover:border-emerald-300'
                }`}
              >
                <span className="mb-3 grid size-12 place-items-center rounded-2xl border border-emerald-100 bg-white text-emerald-800 shadow-sm">
                  <FileCode2 size={22} />
                </span>
                <span className="text-sm font-medium text-slate-800">
                  {xmlLoading
                    ? 'Đang đọc cấu trúc XML…'
                    : 'Chọn hoặc kéo thả tệp XML hóa đơn (không bắt buộc)'}
                </span>
                <span className="mt-1.5 text-xs text-slate-500">
                  Định dạng chuẩn Thông tư 78 (.xml) · Có thể bổ sung sau trong Workspace
                </span>
              </button>
            ) : (
              <div className="rounded-2xl border border-emerald-200/80 bg-[#f6faf4] p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <FileCode2 size={18} className="shrink-0 text-emerald-800" />
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {xmlPreview.fileName}
                      </p>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        ({(xmlPreview.byteSize / 1024).toFixed(1)} KB)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {xmlPreview.extras?.formNumber ? `Mẫu ${xmlPreview.extras.formNumber} · ` : ''}
                      Ký hiệu <strong>{xmlPreview.data.symbol || '—'}</strong> · Số{' '}
                      <strong>{xmlPreview.data.number || '—'}</strong> · Ngày{' '}
                      <strong>{xmlPreview.data.date || '—'}</strong>
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button type="button" variant="secondary" onClick={() => setShowXmlModal(true)}>
                      <Eye size={14} />
                      Xem XML
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || xmlLoading}
                      onClick={() => xmlInput.current?.click()}
                    >
                      Đổi XML
                    </Button>
                    <button
                      type="button"
                      aria-label="Xóa tệp XML đã chọn"
                      disabled={busy}
                      onClick={() => {
                        setXmlFile(null);
                        setXmlPreview(null);
                        setXmlError('');
                      }}
                      className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-red-600"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-emerald-200/60 pt-4 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] text-slate-400">Người bán</p>
                    <p className="mt-0.5 truncate text-xs font-medium text-slate-800">
                      {xmlPreview.data.sellerName || '—'}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      MST: {xmlPreview.data.sellerTaxCode || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Người mua / Dòng hàng</p>
                    <p className="mt-0.5 truncate text-xs font-medium text-slate-800">
                      {xmlPreview.data.buyerName || 'Khách lẻ / Không ghi tên'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(xmlPreview.data.items || []).length} dòng hàng · Thuế{' '}
                      {xmlPreview.data.taxRate || '—'}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-[11px] text-slate-400">Tổng thanh toán (XML)</p>
                    <p className="mt-0.5 font-mono text-base font-semibold text-emerald-900">
                      {money(xmlPreview.data.total)} ₫
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {signatureLabels[xmlPreview.extras?.signatureVerification?.status] ||
                        signatureLabels.unverified}
                    </p>
                  </div>
                </div>

                {xmlPreview.duplicate && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                    <TriangleAlert size={15} className="mt-0.5 shrink-0 text-amber-700" />
                    <span>
                      Đã tồn tại hồ sơ cùng MST người bán, ký hiệu và số hóa đơn trong hệ thống.
                    </span>
                  </div>
                )}
              </div>
            )}

            {xmlError && (
              <div className="mt-4">
                <Alert>{xmlError}</Alert>
              </div>
            )}
          </section>

          {/* Nguồn đối chiếu bổ sung (Tùy chọn): Bill mua hàng */}
          <section className="panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <ReceiptText size={14} />
                  Bill mua hàng (Tùy chọn · Bổ sung)
                </div>
                <p className="text-xs leading-5 text-slate-500">
                  {billAttached
                    ? `${bill.sellerName || bill.sellerTaxCode || 'Bill mua hàng'} · ${(bill.items || []).length} dòng hàng · Tổng ${money(billTotal)} ₫`
                    : 'Hỗ trợ nhập tay hoặc import Excel (.xlsx) để đối chiếu tham khảo thêm. Không bắt buộc.'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {billAttached && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={handleClearBill}
                  >
                    <Trash2 size={14} />
                    Gỡ bill
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setBillModalOpen(true)}
                >
                  <ReceiptText size={14} />
                  {billAttached ? 'Chỉnh sửa bill' : 'Thêm bill mua hàng'}
                </Button>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <div className="panel p-6">
            <p className="text-[10px] font-semibold tracking-widest text-emerald-800">
              QUY TRÌNH XỬ LÝ LINH HOẠT
            </p>
            <div className="mt-6 space-y-7">
              {[
                [
                  ScanLine,
                  '01',
                  'Tạo hồ sơ trực tiếp từ PDF',
                  'Tải PDF hóa đơn GTGT để trích xuất ngay mà không cần chờ có sẵn XML hoặc bill mua hàng.',
                ],
                [
                  FileCode2,
                  '02',
                  'XML tham chiếu (Khuyến nghị)',
                  'Đính kèm XML ngay lúc tiếp nhận hoặc bổ sung sau trong Workspace để tự động đối chiếu từng trường và dòng hàng.',
                ],
                [
                  CheckCheck,
                  '03',
                  'SmartBill Connector & Bill tùy chọn',
                  'Kiểm tra Cổng thuế khi có XML tham chiếu và đối chiếu bổ sung bill mua hàng bất kỳ lúc nào mà không chặn luồng chính.',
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

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-xs leading-6 text-slate-600">
            <div className="mb-1.5 flex items-center gap-2 font-semibold text-slate-800">
              <ShieldCheck size={15} className="text-emerald-800" />
              Nguyên tắc toàn vẹn dữ liệu
            </div>
            Đối chiếu PDF–XML không ghi đè dữ liệu trích xuất PDF. Thiếu nguồn đối chiếu không chặn
            tạo hồ sơ và chỉ hiển thị trạng thái chưa có nguồn đối chiếu.
          </div>
        </aside>
      </div>

      {showXmlModal && xmlPreview && (
        <Modal
          wide
          title={`Xem trước XML · ${xmlPreview.fileName}`}
          onClose={() => setShowXmlModal(false)}
        >
          <div className="-m-6">
            <XmlInvoicePreview
              data={xmlPreview.data}
              fields={xmlPreview.preview}
              extras={xmlPreview.extras}
            />
          </div>
        </Modal>
      )}

      {billModalOpen && (
        <Modal
          wide
          title="Bill mua hàng (Tùy chọn bổ sung)"
          onClose={() => setBillModalOpen(false)}
        >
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
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-5">
            {billAttached && (
              <Button type="button" variant="secondary" onClick={handleClearBill}>
                Gỡ bill khỏi hồ sơ
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={() => setBillModalOpen(false)}>
              Đóng
            </Button>
            <Button type="button" onClick={handleConfirmBillModal}>
              Xác nhận bill
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
