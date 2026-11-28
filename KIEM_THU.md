# Kiểm thử SmartBill

## Các lệnh

- `npm test`: kiểm thử đơn vị và bộ kết nối cũ; không gửi dữ liệu đến cổng thuế thật.
- `npm run build`: biên dịch React/Tailwind.
- `npm run db:check`: kiểm tra PostgreSQL cấu hình trong `.env`.
- `npm run test:product -- /đường/dẫn/env-database-tạm`: bộ kiểm thử API/PostgreSQL, trình duyệt và mẫu tài liệu. Đây là kiểm thử dành cho phát triển, cần Chromium (`npx playwright install chromium`), database tạm riêng và các PDF mẫu của người dùng.

## Database kiểm thử tách biệt

Script chỉ cho phép database `smartbill_test`, cổng 55439, bật cờ kiểm thử rõ ràng. Không dùng database `smart_bill` để chạy integration/browser. Bộ kiểm thử **xóa dữ liệu database tạm** trước mỗi lượt, sau đó tạo các hồ sơ giả cho kiểm thử.

File env database tạm có các biến POSTGRES_DB=smartbill_test, POSTGRES_USER và POSTGRES_PASSWORD. Mật khẩu chỉ để trong file cục bộ, không commit. Test sử dụng PostgreSQL 17; không giả lập truy vấn SQL.

## Các trường hợp quan trọng

- Đăng nhập, tài khoản người vận hành đầu tiên, cookie HttpOnly, không tự tạo thêm tài khoản qua setup.
- Chặn truy cập tài liệu khi chưa đăng nhập và khi ID không tồn tại.
- XML đúng cấu trúc, XML có DTD hoặc không được hỗ trợ; file giả đuôi PDF bị từ chối.
- Số tiền Việt Nam, số thập phân, số lớn; tổng tiền, thuế, dòng hàng; lỗi bắt buộc khác cảnh báo.
- Xung đột phiên bản, sửa hồ sơ ở trạng thái không cho phép, hồ sơ trùng MST/ký hiệu/số.
- Bằng chứng bắt buộc khi ghi nhận khớp/không khớp thủ công; giữ nguồn và phương thức.
- Chấp nhận còn cảnh báo/chưa đối chiếu cần lý do; nguồn không khớp chặn chấp nhận.
- Phản hồi nguồn cũ không dùng cho phiên bản dữ liệu mới; kết quả nguồn không đổi thành “đã xác minh” khi chấp nhận nội bộ.
- Bill mua hàng & đối chiếu tự động (`bill-reconciliation.test.js`, `product.test.js`, `check-browser.mjs`): nhập thủ công và import `.xlsx` (giữ trường nhận diện khi thiếu dữ liệu, cảnh báo chênh thành tiền dòng, từ chối `.xlsx` hỏng/XXE), chặn tải PDF khi bill chưa hợp lệ, đối chiếu ưu tiên MST rồi tên bên bán và tổng tiền cho cả 6 trạng thái (bao gồm PDF scan ngoài phạm vi hỗ trợ), và giữ lịch sử theo phiên bản bill/hóa đơn khi cần đối chiếu lại.
- Lịch sử hoạt động & Workspace (`product.test.js`, `check-browser.mjs`): `GET /api/history` nhóm theo `invoice_id` trước khi phân trang, cập nhật thứ tự theo hoạt động mới nhất và giữ nguyên `audit_logs`; Workspace chỉ còn 3 tab (`Dữ liệu`, `Đối chiếu bill`, `Cổng thuế`) và mỗi hồ sơ trên trang Lịch sử hoạt động chỉ có 1 liên kết tới Workspace.
- Trình duyệt thật: nhập bill, chặn PDF khi bill lỗi, tải PDF tự động đối chiếu, xem PDF, sửa dữ liệu, ghi nhận đối chiếu cổng thuế, xét duyệt, danh sách/lịch sử/cấu hình, màn hình di động.
- Hai PDF mẫu: đọc MST, số hóa đơn, tổng tiền và dòng hàng. Không đưa tệp hóa đơn riêng vào Git.
- OCR trên ảnh dựng từ PDF: xác nhận bộ máy OCR hoạt động, chưa đánh giá độ chính xác đại diện cho mọi loại hóa đơn.

Các kiểm thử này không khẳng định đã tra cứu hóa đơn thật qua backend thành công. Không có tự giải CAPTCHA hoặc tự lặp truy vấn cổng thuế trong kiểm thử.
