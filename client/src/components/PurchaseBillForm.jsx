import { useRef } from 'react';
import { FileSpreadsheet, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { Button, money } from './ui';
import { calculateBillTotal, calculateLineTotal, lineExcelMismatch } from '../utils/bill';

export default function PurchaseBillForm({
  bill,
  onChangeField,
  onChangeItem,
  onAddItem,
  onRemoveItem,
  onImportExcel,
  importing = false,
  importError = '',
  fieldErrors = {},
  warnings = [],
  disabled = false,
}) {
  const excelInputRef = useRef(null);
  const items = bill?.items || [];
  const totalAmount = calculateBillTotal(items);

  async function handleExcelChange(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportExcel) return;
    await onImportExcel(file);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Thông tin bill mua hàng</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Nhập thủ công hoặc import Excel (.xlsx). Cần có ít nhất tên bên bán hoặc MST bên bán,
            cùng danh sách hàng hóa với đơn giá đã gồm thuế (VND).
          </p>
        </div>
        {onImportExcel && !disabled && (
          <div className="flex items-center gap-2">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              aria-label="Chọn tệp Excel bill mua hàng"
              onChange={handleExcelChange}
            />
            <Button
              type="button"
              variant="secondary"
              busy={importing}
              onClick={() => excelInputRef.current?.click()}
            >
              <FileSpreadsheet size={15} />
              Import Excel (.xlsx)
            </Button>
          </div>
        )}
      </div>

      {bill?.source === 'excel' && bill?.sourceFileName && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
          Dữ liệu đã điền từ tệp Excel: <strong>{bill.sourceFileName}</strong>. Vui lòng kiểm tra
          lại các trường trước khi đối chiếu.
        </div>
      )}

      {importError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {importError}
        </div>
      )}

      <div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-slate-600">
              Tên bên bán
            </span>
            <input
              type="text"
              value={bill?.sellerName ?? ''}
              disabled={disabled}
              placeholder="Ví dụ: Công ty TNHH Thương mại Mẫu"
              onChange={(e) => onChangeField('sellerName', e.target.value)}
              className={`input ${fieldErrors.sellerName ? 'border-red-400 focus:border-red-500 focus:ring-red-500/10' : ''}`}
            />
            {fieldErrors.sellerName && (
              <span className="mt-1 block text-[11px] text-red-600">{fieldErrors.sellerName}</span>
            )}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-slate-600">
              MST bên bán
            </span>
            <input
              type="text"
              value={bill?.sellerTaxCode ?? ''}
              disabled={disabled}
              placeholder="10 hoặc 13 chữ số, ví dụ 6001621201"
              onChange={(e) => onChangeField('sellerTaxCode', e.target.value)}
              className={`input ${fieldErrors.sellerTaxCode ? 'border-red-400 focus:border-red-500 focus:ring-red-500/10' : ''}`}
            />
            {fieldErrors.sellerTaxCode && (
              <span className="mt-1 block text-[11px] text-red-600">
                {fieldErrors.sellerTaxCode}
              </span>
            )}
          </label>
        </div>
        <p className="mt-2 text-[11px] text-slate-400">
          Bắt buộc có ít nhất Tên bên bán hoặc MST bên bán. Nếu cả bill và hóa đơn đều có MST, hệ
          thống ưu tiên đối chiếu theo MST.
        </p>
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Danh sách hàng hóa trên bill
            </h3>
            {fieldErrors.items && (
              <p className="mt-1 text-[11px] text-red-600">{fieldErrors.items}</p>
            )}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={onAddItem}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-950"
            >
              <Plus size={14} />
              Thêm dòng hàng
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-3 font-medium">Tên hàng hóa</th>
                <th className="w-28 px-3 py-3 font-medium">Số lượng</th>
                <th className="w-36 px-3 py-3 font-medium">Đơn giá (đã gồm thuế)</th>
                <th className="w-36 px-3 py-3 text-right font-medium">Thành tiền</th>
                <th className="w-10 px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                const computedLine = calculateLineTotal(it.quantity, it.unitPrice);
                const mismatch = lineExcelMismatch(it);
                const rowServerWarning = warnings.find(
                  (w) => w.rowIndex === idx && w.code === 'EXCEL_LINE_AMOUNT_MISMATCH',
                );
                const errDesc = fieldErrors[`items.${idx}.description`];
                const errQty = fieldErrors[`items.${idx}.quantity`];
                const errPrice = fieldErrors[`items.${idx}.unitPrice`];

                return (
                  <tr key={idx} className="border-t border-slate-100 align-top">
                    <td className="p-2">
                      <input
                        type="text"
                        aria-label={`Bill dòng ${idx + 1} tên hàng hóa`}
                        disabled={disabled}
                        value={it.description ?? ''}
                        placeholder="Tên hàng hóa…"
                        onChange={(e) => onChangeItem(idx, 'description', e.target.value)}
                        className={`input rounded-md px-2.5 py-2 text-xs ${errDesc ? 'border-red-400' : ''}`}
                      />
                      {errDesc && <p className="mt-1 text-[10px] text-red-600">{errDesc}</p>}
                      {(mismatch || rowServerWarning) && (
                        <div className="mt-1.5 flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-900">
                          <TriangleAlert size={13} className="mt-0.5 shrink-0 text-amber-700" />
                          <span>
                            {mismatch
                              ? `Thành tiền Excel (${money(mismatch.excelAmount)} ₫) khác số lượng × đơn giá (${money(mismatch.calculatedAmount)} ₫). Đang tính theo công thức.`
                              : rowServerWarning.message}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        aria-label={`Bill dòng ${idx + 1} số lượng`}
                        disabled={disabled}
                        value={it.quantity ?? ''}
                        placeholder="1"
                        onChange={(e) => onChangeItem(idx, 'quantity', e.target.value)}
                        className={`input rounded-md px-2.5 py-2 text-xs ${errQty ? 'border-red-400' : ''}`}
                      />
                      {errQty && <p className="mt-1 text-[10px] text-red-600">{errQty}</p>}
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        aria-label={`Bill dòng ${idx + 1} đơn giá`}
                        disabled={disabled}
                        value={it.unitPrice ?? ''}
                        placeholder="100000"
                        onChange={(e) => onChangeItem(idx, 'unitPrice', e.target.value)}
                        className={`input rounded-md px-2.5 py-2 text-xs ${errPrice ? 'border-red-400' : ''}`}
                      />
                      {errPrice && <p className="mt-1 text-[10px] text-red-600">{errPrice}</p>}
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-xs font-medium text-slate-800">
                      {computedLine ? `${money(computedLine)} ₫` : '—'}
                    </td>
                    <td className="p-2 text-center">
                      {!disabled && (
                        <button
                          type="button"
                          aria-label={`Xóa dòng hàng ${idx + 1}`}
                          disabled={items.length <= 1}
                          onClick={() => onRemoveItem(idx)}
                          className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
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
        <p className="mt-2 text-[11px] text-slate-400">
          Thành tiền từng dòng = số lượng × đơn giá đã gồm thuế. Không áp dụng chiết khấu hoặc phụ
          phí toàn đơn.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#eef4eb] px-5 py-4">
        <div>
          <span className="text-xs font-medium text-emerald-950">Tổng thanh toán bill (VND)</span>
          {fieldErrors.totalAmount && (
            <p className="mt-1 text-[11px] text-red-700">{fieldErrors.totalAmount}</p>
          )}
        </div>
        <strong className="font-mono text-lg text-emerald-900">
          {money(totalAmount)} ₫
        </strong>
      </div>
    </div>
  );
}
