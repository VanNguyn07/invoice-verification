import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight, FileText, LoaderCircle } from 'lucide-react';
import { useHistory } from '../hooks/useInvoices';
import { Alert, Badge, Button, Empty, Loading, PageHeading, date, money } from '../components/ui';
import { reconciliationMeta, xmlReconciliationMeta } from '../utils/bill';

export default function History() {
  const { data, loading, error, page, setPage } = useHistory();
  const items = [];
  const seen = new Set();
  for (const item of data?.items || []) {
    const key = item.invoice_id || item.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }

  return (
    <>
      <PageHeading
        eyebrow="LỊCH SỬ HOẠT ĐỘNG"
        title="Lịch sử xử lý theo hồ sơ"
        description="Mỗi hồ sơ hóa đơn hiển thị một dòng duy nhất theo trạng thái hiện tại và thời điểm hoạt động gần nhất."
      />
      <Alert>{error}</Alert>
      {loading ? (
        <Loading />
      ) : items.length ? (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-4 font-medium">Hóa đơn / tài liệu</th>
                  <th className="px-5 py-4 font-medium">Người bán</th>
                  <th className="px-5 py-4 text-right font-medium">Tổng thanh toán</th>
                  <th className="px-5 py-4 font-medium">Trạng thái hiện tại</th>
                  <th className="px-5 py-4 font-medium">Hoạt động gần nhất</th>
                  <th className="px-5 py-4 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const invoiceId = i.invoice_id || i.id;
                  return (
                    <tr
                      key={invoiceId}
                      className="group border-b border-slate-100 last:border-0 hover:bg-emerald-50/30"
                    >
                      <td className="px-5 py-5">
                        <div className="flex items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-400">
                            <FileText size={17} />
                          </span>
                          <div>
                            <span className="block max-w-52 truncate font-medium text-slate-800">
                              {i.data?.number ? `${i.data.symbol} · ${i.data.number}` : i.original_name}
                            </span>
                            <span className="mt-1 block text-[11px] text-slate-400">
                              {i.data?.date || new Date(i.created_at).toLocaleDateString('vi-VN')}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-5">
                        <p className="max-w-64 truncate text-xs font-medium text-slate-800">
                          {i.data?.sellerName || 'Chưa trích xuất người bán'}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {i.data?.sellerTaxCode || 'Đang chờ dữ liệu'}
                        </p>
                      </td>
                      <td className="px-5 py-5 text-right font-mono text-xs font-medium">
                        {money(i.data?.total)} <span className="text-[10px] text-slate-400">₫</span>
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
                      <td className="px-5 py-5 text-xs text-slate-500">
                        <time>{date(i.latest_activity_at || i.created_at)}</time>
                      </td>
                      <td className="px-5 py-5 text-right">
                        <Link
                          to={'/invoices/' + invoiceId}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
                        >
                          Mở hồ sơ
                          <ArrowUpRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4 text-xs text-slate-500">
            <span>
              {data.total || 0} hồ sơ · Trang {page}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={15} />
              </Button>
              <Button
                variant="secondary"
                disabled={!data || page * data.pageSize >= data.total}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={15} />
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <Empty title="Chưa có hoạt động">
          Lịch sử sẽ xuất hiện khi bạn tiếp nhận và xử lý tài liệu.
        </Empty>
      )}
    </>
  );
}
