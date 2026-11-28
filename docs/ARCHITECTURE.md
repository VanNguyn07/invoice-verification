# Kiến trúc và quy tắc SmartBill

Backend dùng MVC với lớp service cho nghiệp vụ. Trong ứng dụng REST, view do client React đảm nhiệm.

- `server/src/routes/`: khai báo API, middleware xác thực và tiếp nhận tệp.
- `server/src/controllers/`: đọc request, gọi service/model, trả HTTP response.
- `server/src/services/`: trích xuất, kiểm tra, lưu hồ sơ, xét duyệt, kết nối nguồn và quản lý tệp.
- `server/src/models/`: truy vấn PostgreSQL có tham số.
- `server/src/config/`: cấu hình môi trường và connection pool.
- `server/src/middleware/`: xác thực bằng cookie phiên đăng nhập.
- `client/src/pages/`, `components/`: giao diện và tương tác hiển thị.
- `client/src/hooks/`: trạng thái màn hình, điều phối thao tác, kiểm soát dữ liệu chưa lưu, polling trạng thái xử lý.
- `client/src/services/`: lớp gọi REST API; không chứa mật khẩu DB.

## Một vai trò, các hành động có trách nhiệm

Nhiều tài khoản có cùng vai trò `operator`, đăng ký bằng email duy nhất và quản lý hồ sơ riêng. Kiểm tra trùng cũng giới hạn trong hồ sơ của tài khoản hiện tại. Vai trò `operator` tiếp nhận, sửa, tra MST, ghi nhận đối chiếu và tự xét duyệt. Không trình bày việc tự xét duyệt như kiểm soát độc lập. Mỗi sự kiện lưu user_id, thời điểm, phiên bản và lý do. Mở lại hồ sơ để sửa là hành động riêng và được ghi lịch sử.

## Bốn trạng thái riêng

1. Xử lý tài liệu: queued/processing/ready/failed.
2. Kiểm tra dữ liệu: unchecked/errors/warnings/passed.
3. Đối chiếu: từng nguồn, phương thức backend/manual, snapshot tham số và phiên bản.
4. Xét duyệt nội bộ: draft/pending/accepted/rejected.

Lỗi dữ liệu chặn gửi và chấp nhận. Cảnh báo hoặc thiếu kết quả nguồn yêu cầu lý do ít nhất 10 ký tự khi chấp nhận; trạng thái nguồn không đổi. Kết quả hóa đơn MISMATCH hiện hành chặn chấp nhận đến khi được làm rõ. Từ chối cần lý do. Chỉnh sửa tăng phiên bản; toàn bộ đối chiếu trước phiên bản mới phải được làm lại (quy tắc bảo thủ của phiên bản đầu).

## Trích xuất

PDF.js đọc trang có lớp chữ; trang không có đủ văn bản được dựng thành ảnh và OCR qua Tesseract.js. OCR tiếng Việt/Anh chạy trên máy chủ; bộ ngôn ngữ cần tải một lần bằng `npm run ocr:prepare`. XML dùng fast-xml-parser với DTD/thực thể bị từ chối. Chưa xác minh chữ ký số. Giá trị trích xuất ban đầu được lưu riêng, người dùng sửa bản dữ liệu làm việc.

Chuẩn hóa số dựa vào dấu phân cách Việt Nam. Nội bộ dùng chuỗi thập phân và Decimal.js để tính, PostgreSQL numeric để lưu. Sai lệch số học vượt 2 VND sinh lỗi tổng thanh toán hoặc cảnh báo theo dòng. Đây là quy tắc kỹ thuật trong ứng dụng; chưa bao phủ mọi chiết khấu, phụ phí, nhiều mức thuế và hóa đơn điều chỉnh. Người dùng phải kiểm tra tài liệu gốc.

## Lưu trữ

PostgreSQL lưu users, auth_sessions, documents (metadata), invoices, invoice_items, extraction_runs, validation_findings, verification_checks, purchase_bills, purchase_bill_items, bill_reconciliations, review_events, audit_logs. Tệp nằm trong storage/files; không phục vụ bằng static URL công khai. Chỉ route đã xác thực được đọc. CAPTCHA và cookie/key nguồn chỉ ở bộ nhớ của phiên MST, không lưu DB.

## Đối chiếu bill mua hàng và hóa đơn GTGT

- Phạm vi: 1 bill mua hàng : 1 hóa đơn GTGT, thanh toán toàn bộ, đơn vị VND, không chiết khấu hoặc phụ phí toàn đơn.
- Thành tiền từng dòng của bill được tính bằng `Decimal.js` (`số lượng × đơn giá đã gồm thuế`, làm tròn 2 chữ số thập phân) và tổng thanh toán là tổng thành tiền các dòng.
- Import Excel (`.xlsx`) xử lý hoàn toàn nội bộ bằng `node:zlib` và `fast-xml-parser` (từ chối DTD/ENTITY), giữ nguyên các trường đã nhận diện được khi thiếu/sai dữ liệu và cảnh báo nếu thành tiền trong Excel khác kết quả tính toán.
- Tái sử dụng nguyên quy trình trích xuất hóa đơn hiện tại (`extract.service.js`), sau đó đối chiếu ngầm trên ba trường `sellerName`, `sellerTaxCode`, `total` theo thứ tự: ưu tiên MST bên bán → đối chiếu tên bên bán khi không đủ MST → đối chiếu tổng tiền khi xác định được bên bán khớp. Không đối chiếu chi tiết từng mặt hàng.
- Kết quả đối chiếu bill lưu trong `bill_reconciliations` theo `bill_version` và `invoice_version`, tách biệt hoàn toàn với `verification_checks` (xác minh qua cổng thuế). Khi bill hoặc dữ liệu tham chiếu hóa đơn thay đổi, hệ thống đánh dấu `NEEDS_RECONCILIATION` để người dùng đối chiếu lại mà vẫn giữ lịch sử.

## Giới hạn vận hành

Hàng đợi xử lý cục bộ phù hợp một tiến trình backend; chưa dùng nhiều replica. Khi khởi động lại, tác vụ chưa xong được đưa về hàng đợi. Hóa đơn GTGT, tiền VND; mỗi tệp một hồ sơ, mặc định tối đa 15 MB và 10 trang PDF. CSV xuất tối đa 10.000 hồ sơ. Chưa có dịch vụ đám mây hay suy luận AI, chưa xác thực sự tồn tại giao dịch hoặc kết luận tính hợp pháp của hóa đơn.

`legacy-app.js` và các fixture trong `core.test.js` chỉ giữ kiểm thử bộ kết nối cũ. Entry point chạy `app.js` và các route MVC; không mở lại API thử hóa đơn bị chặn.
