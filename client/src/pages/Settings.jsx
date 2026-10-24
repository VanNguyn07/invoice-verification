import { useSettings } from '../hooks/useInvoices';
import { useAuth } from '../hooks/useAuth';
import { PageHeading, Alert, Loading } from '../components/ui';
export default function Settings() {
  const { data, loading, error } = useSettings(),
    { user } = useAuth();
  return (
    <>
      <PageHeading
        eyebrow="KHÔNG GIAN CỦA BẠN"
        title="Tài khoản và cấu hình"
        description="Thông tin người vận hành, phạm vi tài liệu và quy tắc xử lý đang áp dụng."
      />
      <Alert>{error}</Alert>
      {loading ? (
        <Loading />
      ) : (
        data && (
          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-6">
              <h2 className="text-base font-semibold">Người vận hành</h2>
              <dl className="mt-5 space-y-4 text-sm">
                {[
                  ['Họ và tên', user.name],
                  ['Email', user.email],
                  ['Vai trò', 'Người vận hành'],
                  ['Quyền xử lý', 'Tiếp nhận, sửa dữ liệu, đối chiếu và tự xét duyệt nội bộ'],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="grid grid-cols-[110px_1fr] gap-4 border-b border-slate-100 pb-4"
                  >
                    <dt className="text-xs text-slate-400">{k}</dt>
                    <dd className="text-xs leading-6">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-5 text-xs leading-6 text-slate-500">
                Hệ thống ghi nhận cùng tài khoản khi người tạo hồ sơ tự ra quyết định. Chưa áp dụng
                quy trình phê duyệt độc lập giữa nhiều vai trò.
              </p>
            </section>
            <section className="panel p-6">
              <h2 className="text-base font-semibold">Phạm vi xử lý</h2>
              <dl className="mt-5 space-y-4">
                {[
                  ['Loại hóa đơn', 'Hóa đơn GTGT · VND'],
                  ['Tài liệu', data.supportedTypes.join(', ')],
                  ['Giới hạn', `${data.maxUploadMb} MB / tệp · ${data.maxPdfPages} trang PDF`],
                  ['Trích xuất ảnh', 'OCR cục bộ; người dùng kiểm tra lại'],
                  ['Đối chiếu MST', 'Backend, CAPTCHA do người dùng nhập'],
                  ['Đối chiếu hóa đơn', 'Tra trực tiếp và ghi nhận thủ công'],
                ].map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[130px_1fr] gap-4 text-xs">
                    <dt className="text-slate-400">{k}</dt>
                    <dd className="leading-6">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="panel p-6 xl:col-span-2">
              <h2 className="text-base font-semibold">Quy tắc hoàn tất hồ sơ</h2>
              <div className="mt-4 grid gap-5 text-xs leading-6 text-slate-500 md:grid-cols-3">
                <p>
                  <strong className="block text-slate-800">Lỗi dữ liệu bắt buộc</strong>Cần sửa
                  trước khi gửi xét duyệt. Hồ sơ trùng cùng MST, ký hiệu và số hóa đơn sẽ bị chặn.
                </p>
                <p>
                  <strong className="block text-slate-800">Cảnh báo hoặc chưa đối chiếu</strong>Có
                  thể chấp nhận nội bộ khi ghi rõ lý do. Trạng thái đối chiếu vẫn giữ nguyên.
                </p>
                <p>
                  <strong className="block text-slate-800">Thông tin nguồn không khớp</strong>Cần
                  làm rõ và ghi nhận đối chiếu mới trước khi chấp nhận. Chỉnh sửa dữ liệu tạo phiên
                  bản mới.
                </p>
              </div>
            </section>
          </div>
        )
      )}
    </>
  );
}
