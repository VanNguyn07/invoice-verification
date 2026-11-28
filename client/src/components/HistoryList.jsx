import { Link } from 'react-router-dom';
import { date } from './ui';
export const eventLabels = {
  document_uploaded: 'Tiếp nhận tài liệu',
  extraction_completed: 'Hoàn tất trích xuất',
  extraction_failed: 'Trích xuất chưa thành công',
  extraction_retried: 'Yêu cầu xử lý lại',
  invoice_updated: 'Chỉnh sửa dữ liệu',
  bill_created: 'Tạo bill mua hàng',
  bill_updated: 'Cập nhật bill mua hàng',
  bill_reconciliation_recorded: 'Đối chiếu bill mua hàng',
  verification_recorded: 'Ghi nhận đối chiếu nguồn',
  review_submit: 'Gửi xét duyệt',
  review_accept: 'Chấp nhận nội bộ',
  review_reject: 'Từ chối hồ sơ',
  review_reopen: 'Mở lại bản nháp',
};
export default function HistoryList({ items, links = false }) {
  return (
    <div>
      {items.map((e) => (
        <div key={e.id} className="flex gap-4 border-b border-slate-100 px-5 py-5 last:border-0">
          <div className="mt-1.5 size-2 shrink-0 rounded-full bg-emerald-700/60" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{eventLabels[e.action] || e.action}</p>
              <time className="text-[11px] text-slate-400">{date(e.created_at)}</time>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {e.actor} · Người vận hành
              {e.details?.toVersion ? ` · Phiên bản ${e.details.toVersion}` : ''}
              {e.details?.method
                ? ` · ${e.details.method === 'manual' ? 'Ghi nhận thủ công' : 'Tra qua backend'}`
                : ''}
            </p>
            {e.details?.reason && (
              <p className="mt-2 text-xs leading-6 text-slate-600">Lý do: {e.details.reason}</p>
            )}
            {links && e.invoice_id && (
              <Link
                to={'/invoices/' + e.invoice_id}
                className="mt-2 inline-block text-xs text-emerald-800"
              >
                Mở hồ sơ {e.invoice_symbol} {e.invoice_number} →
              </Link>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
