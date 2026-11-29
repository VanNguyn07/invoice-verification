import { Link } from 'react-router-dom';
import { ArrowUpRight, FileText, LoaderCircle } from 'lucide-react';
import { Badge, money, reviewLabels } from './ui';
import { reconciliationMeta, xmlReconciliationMeta } from '../utils/bill';
export default function InvoiceTable({ items }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-wider text-slate-400">
            <th className="px-5 py-4 font-medium">Hóa đơn / tài liệu</th>
            <th className="px-5 py-4 font-medium">Người bán</th>
            <th className="px-5 py-4 text-right font-medium">Tổng thanh toán</th>
            <th className="px-5 py-4 font-medium">Trạng thái</th>
            <th className="px-5 py-4" />
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr
              key={i.id}
              className="group border-b border-slate-100 last:border-0 hover:bg-emerald-50/30"
            >
              <td className="px-5 py-5">
                <Link to={'/invoices/' + i.id} className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-400">
                    <FileText size={17} />
                  </span>
                  <span>
                    <span className="block max-w-52 truncate font-medium text-slate-800">
                      {i.data.number ? `${i.data.symbol} · ${i.data.number}` : i.original_name}
                    </span>
                    <span className="mt-1 block text-[11px] text-slate-400">
                      {i.data.date || new Date(i.created_at).toLocaleDateString('vi-VN')}
                    </span>
                  </span>
                </Link>
              </td>
              <td className="px-5 py-5">
                <p className="max-w-64 truncate text-xs font-medium">
                  {i.data.sellerName || 'Chưa trích xuất người bán'}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {i.data.sellerTaxCode || 'Đang chờ dữ liệu'}
                </p>
              </td>
              <td className="px-5 py-5 text-right font-mono text-xs font-medium">
                {money(i.data.total)} <span className="text-[10px] text-slate-400">₫</span>
              </td>
              <td className="px-5 py-5">
                {['queued', 'processing'].includes(i.processing_state) ? (
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    <LoaderCircle size={14} className="animate-spin" />
                    Đang xử lý
                  </span>
                ) : i.processing_state === 'failed' ? (
                  <Badge state="errors">Lỗi trích xuất</Badge>
                ) : (
                  <div className="space-y-1">
                    <Badge state={i.review_state} />
                    <div>
                      {i.xml_reconciliation_status ? (
                        <Badge state={i.xml_reconciliation_status}>
                          {xmlReconciliationMeta[i.xml_reconciliation_status]?.label ||
                            i.xml_reconciliation_status}
                        </Badge>
                      ) : (
                        <Badge state="pending">Chưa có nguồn đối chiếu</Badge>
                      )}
                    </div>
                    {i.bill_reconciliation_status && (
                      <div>
                        <Badge state={i.bill_reconciliation_status}>
                          {reconciliationMeta[i.bill_reconciliation_status]?.label ||
                            i.bill_reconciliation_status}
                        </Badge>
                      </div>
                    )}
                    {i.validation_state === 'errors' && (
                      <p className="text-[10px] text-red-600">Cần sửa dữ liệu</p>
                    )}
                  </div>
                )}
              </td>
              <td className="px-5 py-5">
                <Link
                  to={'/invoices/' + i.id}
                  aria-label={'Mở hồ sơ ' + (i.data.number || i.original_name)}
                  className="inline-flex rounded-lg p-2 text-slate-400 group-hover:bg-emerald-100 group-hover:text-emerald-800"
                >
                  <ArrowUpRight size={17} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
