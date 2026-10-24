import { Link } from 'react-router-dom';
import { Plus, ArrowUpRight, Files, Clock3, CheckCircle2, TriangleAlert } from 'lucide-react';
import { useDashboard } from '../hooks/useInvoices';
import { useAuth } from '../hooks/useAuth';
import { PageHeading, Loading, Alert, Empty, money } from '../components/ui';
import InvoiceTable from '../components/InvoiceTable';
export default function Dashboard() {
  const { data, loading, error } = useDashboard(),
    { user } = useAuth();
  if (loading) return <Loading />;
  return (
    <>
      <PageHeading
        eyebrow="TỔNG QUAN HỒ SƠ"
        title={`Chào ${user.name.split(' ').at(-1)}, cùng bắt đầu nhé.`}
        description="Theo dõi tài liệu, kiểm tra dữ liệu và hoàn tất những hồ sơ đang chờ bạn."
      >
        <Link className="btn btn-primary" to="/upload">
          <Plus size={17} />
          Thêm hóa đơn
        </Link>
      </PageHeading>
      <Alert>{error}</Alert>
      {data && (
        <>
          <div className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                Files,
                'Tổng hồ sơ',
                data.total,
                'Tài liệu đã tiếp nhận',
                'bg-slate-100 text-slate-600',
              ],
              [
                Clock3,
                'Chờ xét duyệt',
                data.pending,
                'Cần quyết định nội bộ',
                'bg-amber-50 text-amber-700',
              ],
              [
                CheckCircle2,
                'Đã chấp nhận',
                data.accepted,
                'Đã hoàn tất xét duyệt',
                'bg-emerald-50 text-emerald-700',
              ],
              [
                TriangleAlert,
                'Cần sửa dữ liệu',
                data.errors,
                'Có lỗi dữ liệu bắt buộc',
                'bg-red-50 text-red-700',
              ],
            ].map(([Icon, label, n, note, color]) => (
              <div key={label} className="panel p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-500">{label}</p>
                  <span className={'rounded-lg p-2 ' + color}>
                    <Icon size={17} />
                  </span>
                </div>
                <p className="mt-3 text-3xl font-semibold tracking-tight">{n}</p>
                <p className="mt-2 text-[11px] text-slate-400">{note}</p>
              </div>
            ))}
          </div>
          <div className="mb-8 grid gap-5 xl:grid-cols-[1.6fr_1fr]">
            <div className="relative overflow-hidden rounded-2xl bg-[#123f35] p-7 text-white">
              <p className="text-[10px] font-medium tracking-[.18em] text-[#c9edb0]">
                GIÁ TRỊ HỒ SƠ ĐÃ TRÍCH XUẤT
              </p>
              <p className="mt-4 font-mono text-3xl font-medium tracking-tight">
                {money(data.amount)} <span className="text-lg text-white/50">VND</span>
              </p>
              <p className="mt-4 max-w-md text-xs leading-6 text-white/55">
                Tổng tiền từ dữ liệu hiện có, bao gồm hồ sơ chưa đối chiếu hoặc chưa xét duyệt. Kiểm
                tra bản gốc trước khi sử dụng.
              </p>
              <Link
                to="/invoices"
                className="mt-6 inline-flex items-center gap-2 text-xs text-[#d6efc1]"
              >
                Xem tất cả hồ sơ <ArrowUpRight size={15} />
              </Link>
            </div>
            <div className="panel p-6">
              <p className="text-sm font-semibold">Từ tài liệu đến quyết định</p>
              <div className="mt-5 space-y-4">
                {[
                  'Tải tài liệu và trích xuất dữ liệu',
                  'Xem bản gốc, sửa và kiểm tra lại',
                  'Đối chiếu nguồn, lưu căn cứ xử lý',
                ].map((t, i) => (
                  <div key={t} className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="grid size-6 place-items-center rounded-full border border-emerald-100 bg-emerald-50 text-[10px] font-semibold text-emerald-800">
                      0{i + 1}
                    </span>
                    {t}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h2 className="text-sm font-semibold">Hồ sơ gần đây</h2>
                <p className="mt-1 text-[11px] text-slate-400">
                  Những tài liệu mới nhất trong không gian của bạn
                </p>
              </div>
              <Link to="/invoices" className="flex items-center gap-2 text-xs text-emerald-800">
                Xem tất cả <ArrowUpRight size={14} />
              </Link>
            </div>
            {data.recent.length ? (
              <InvoiceTable items={data.recent} />
            ) : (
              <div className="p-6">
                <Empty>Tải hóa đơn đầu tiên để bắt đầu trích xuất và kiểm tra dữ liệu.</Empty>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
