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
- Bill mua hàng tùy chọn & đối chiếu bổ sung (`bill-reconciliation.test.js`, `product.test.js`, `check-browser.mjs`): nhập thủ công hoặc import `.xlsx` qua modal, giữ nguyên quy trình chính khi không có bill, cảnh báo chênh lệch không chặn xét duyệt, gỡ bill ở bản nháp, và giữ lịch sử theo phiên bản bill/hóa đơn.
- Đối chiếu PDF–XML & SmartBill Connector (`xml-reconciliation.test.js`, `product.test.js`, `extension/test/parser.test.mjs`, `check-browser.mjs`): đọc trước XML (`POST /api/xml/preview`), tách riêng `xmlExtras` (`KHMSHDon`, `MCCQT`, chiết khấu/phí, nút chữ ký số), tự động đối chiếu PDF–XML với phân loại `MATCHED`/`MISMATCHED`/`INSUFFICIENT_DATA`/`PENDING` và trạng thái từng trường (`matched`/`mismatched`/`missing`/`unreadable`/`not_applicable`), chặn xét duyệt khi `MISMATCHED`, thay XML giữ nguyên dữ liệu PDF, tạo phiên SmartBill Connector, từ chối sai origin / sai hóa đơn / token đã dùng / replay DOM, và tái sử dụng trạng thái người nộp thuế (`extension_dom`) phân biệt với API xác thực độc lập.
- Lịch sử hoạt động & Workspace (`product.test.js`, `check-browser.mjs`): `GET /api/history` nhóm theo `invoice_id` trước khi phân trang, cập nhật thứ tự theo hoạt động mới nhất và giữ nguyên `audit_logs`; Workspace có trình chuyển `PDF gốc` / `XML tham chiếu` (mặc định PDF), đúng 3 tab (`Dữ liệu`, `Đối chiếu`, `Cổng thuế`) và mỗi hồ sơ trên trang Lịch sử hoạt động chỉ có 1 liên kết tới Workspace.
- Trình duyệt thật (`check-browser.mjs`): tiếp nhận trực tiếp PDF không cần XML/bill, xem trước modal XML tùy chọn và bỏ chọn trước khi tải PDF, trạng thái `Chưa có nguồn đối chiếu` trong Workspace khi chưa có XML (không chặn `Gửi xét duyệt`), bổ sung XML ngay trong Workspace kích hoạt `Khớp PDF · XML` và bộ chuyển PDF/XML viewer, sửa dữ liệu gây `Lệch PDF · XML` và khóa nút gửi, tab `Đối chiếu` + bộ lọc + thêm bill modal, tab `Cổng thuế` với SmartBill Connector + ghi nhận thủ công, xét duyệt, danh sách/lịch sử/cấu hình, màn hình di động.
- Hai PDF mẫu: đọc MST, số hóa đơn, tổng tiền và dòng hàng. Không đưa tệp hóa đơn riêng vào Git.
- OCR trên ảnh dựng từ PDF: xác nhận bộ máy OCR hoạt động, chưa đánh giá độ chính xác đại diện cho mọi loại hóa đơn.

Các kiểm thử này không khẳng định đã tra cứu hóa đơn thật qua backend thành công. Không có tự giải CAPTCHA hoặc tự lặp truy vấn cổng thuế trong kiểm thử.
