# Kết quả kiểm tra bản dựng ngày 24/10/2026

- Build React/Tailwind: thành công.
- 28 kiểm thử đơn vị/bộ kết nối: thành công.
- Integration API với PostgreSQL 17 tạm riêng: thành công (tài khoản, XML, phiên bản, tệp bằng chứng, nguồn chưa đối chiếu/không khớp, xét duyệt, hồ sơ trùng, truy cập tệp, CSV).
- Chromium: thành công (thiết lập tài khoản, tải PDF thật, hiển thị PDF bằng PDF.js, sửa và lưu phiên bản mới, ghi nhận thủ công, xét duyệt có lý do, danh sách, lịch sử, cấu hình, màn hình nhỏ).
- Hai PDF do người dùng cung cấp: nhận diện đúng MST người bán, số hóa đơn, tổng thanh toán và một dòng hàng mỗi tệp. Mẫu 1: 4.248.986.000 VND. Mẫu 2: 73.200.000 VND.
- OCR Tesseract.js trên ảnh dựng từ PDF: chạy thành công và trả văn bản. Đây chưa phải đánh giá độ chính xác trên tập dữ liệu đại diện.
- PostgreSQL thực tế 127.0.0.1:5433 / smart_bill: đã kết nối được sau khi người dùng cập nhật .env; schema đã được tạo.

Không thực hiện truy vấn hóa đơn thật qua backend trong đợt kiểm tra này. Luồng hóa đơn sản phẩm là ghi nhận đối chiếu thủ công có bằng chứng. Bộ kết nối MST được giữ lại và kiểm thử bằng fixture; lượt tra thật cần người dùng tự nhập CAPTCHA.

Test API/trình duyệt chỉ tạo dữ liệu trong database smartbill_test riêng. Không tạo tài khoản mặc định hoặc hóa đơn mẫu trong database smart_bill của người dùng.

## Bổ sung đăng ký và hiện mật khẩu

- API đăng ký có xác nhận mật khẩu; trùng email trả EMAIL_IN_USE; tài khoản luôn có role operator.
- PostgreSQL integration: tài khoản thứ hai không xem/sửa tài liệu/hồ sơ tài khoản đầu; kiểm tra trùng hóa đơn giới hạn theo chủ hồ sơ.
- Chromium: hiện/ẩn mật khẩu và xác nhận, mật khẩu sai xác nhận, email trùng, đăng ký, đăng xuất và đăng nhập lại đều thành công.
- Quyền PostgreSQL: đã xác nhận users thuộc smart_bill, vku_app có USAGE schema nhưng chưa có SELECT trên bảng. Không tự cấp thêm quyền.
