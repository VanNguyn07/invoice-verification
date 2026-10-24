import { Link } from 'react-router-dom';
import { Search, Plus, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { useInvoices } from '../hooks/useInvoices';
import { Alert, Loading, Empty, PageHeading, Button } from '../components/ui';
import InvoiceTable from '../components/InvoiceTable';
export default function Invoices() {
  const r = useInvoices();
  return (
    <>
      <PageHeading
        eyebrow="QUẢN LÝ HỒ SƠ"
        title="Hồ sơ hóa đơn"
        description="Tìm kiếm, kiểm tra và theo dõi trạng thái từng hóa đơn."
      >
        <div className="flex gap-3">
          <a className="btn btn-secondary" href="/api/invoices/export.csv">
            <Download size={16} />
            Xuất CSV
          </a>
          <Link className="btn btn-primary" to="/upload">
            <Plus size={16} />
            Thêm hóa đơn
          </Link>
        </div>
      </PageHeading>
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-5">
          <label className="relative w-full max-w-md">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <input
              aria-label="Tìm hóa đơn"
              value={r.q}
              onChange={(e) => r.setQ(e.target.value)}
              className="input pl-10"
              placeholder="Tìm MST, người bán, số hóa đơn hoặc tên tệp…"
            />
          </label>
          <select
            aria-label="Lọc trạng thái"
            className="input w-auto min-w-44"
            value={r.status}
            onChange={(e) => r.setStatus(e.target.value)}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="pending">Chờ xét duyệt</option>
            <option value="accepted">Chấp nhận nội bộ</option>
            <option value="rejected">Đã từ chối</option>
          </select>
        </div>
        {r.error && (
          <div className="p-5">
            <Alert>{r.error}</Alert>
          </div>
        )}
        {r.loading ? (
          <Loading />
        ) : r.data?.items.length ? (
          <InvoiceTable items={r.data.items} />
        ) : (
          <div className="p-6">
            <Empty title={r.q || r.status ? 'Không có hồ sơ phù hợp' : 'Chưa có hồ sơ'}>
              Thay đổi bộ lọc hoặc tải tài liệu mới để bắt đầu.
            </Empty>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4 text-xs text-slate-500">
          <span>
            {r.data?.total || 0} hồ sơ · Trang {r.page}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={r.page <= 1}
              onClick={() => r.setPage(r.page - 1)}
            >
              <ChevronLeft size={15} />
            </Button>
            <Button
              variant="secondary"
              disabled={!r.data || r.page * r.data.pageSize >= r.data.total}
              onClick={() => r.setPage(r.page + 1)}
            >
              <ChevronRight size={15} />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
