# Kiến trúc và quy tắc SmartBill

Backend dùng MVC với lớp service cho nghiệp vụ. Trong ứng dụng REST, view do client React đảm nhiệm.

- `server/src/routes/`: khai báo API, middleware xác thực và tiếp nhận tệp (`POST /invoices` tiếp nhận cặp `file` + `xmlFile` và tùy chọn `bill`; `POST /connector/submissions` xác thực bằng token phiên một lần).
- `server/src/controllers/`: đọc request, gọi service/model, trả HTTP response (`invoice.controller.js`, `xml.controller.js`, `bill.controller.js`, `company.controller.js`, `auth.controller.js`).
- `server/src/services/`: trích xuất PDF/OCR/XML, đối chiếu tự động PDF–XML (`xml-reconciliation.service.js`), đối chiếu bill bổ sung (`bill.service.js`), xét duyệt, SmartBill Connector session/submission và quản lý tệp.
- `server/src/models/`: truy vấn PostgreSQL có tham số (`invoice.model.js`, `xml.model.js`, `bill.model.js`).
- `server/src/config/`: cấu hình môi trường, CORS/trusted origins và connection pool.
- `server/src/middleware/`: xác thực bằng cookie phiên đăng nhập.
- `extension/`: Firefox Manifest V3 SmartBill Connector độc lập, gồm `bridge.js` giao tiếp theo origin với ứng dụng web và `background.js` / `parser.js` / `content.js` cô lập theo từng `tabId`.
- `client/src/`: giao diện tiếp nhận (tạo hồ sơ trực tiếp từ PDF; XML tham chiếu khuyến nghị tùy chọn + preview modal; bill mua hàng tùy chọn trong modal), Workspace (trình xem PDF/XML mặc định PDF, trạng thái `Chưa có nguồn đối chiếu` khi thiếu XML, bổ sung XML/bill trực tiếp mà không tải lại PDF + 3 tab `Dữ liệu`, `Đối chiếu`, `Cổng thuế`) và `Lịch sử hoạt động`.

## Một vai trò, các hành động có trách nhiệm

Nhiều tài khoản có cùng vai trò `operator`, đăng ký bằng email duy nhất và quản lý hồ sơ riêng. Kiểm tra trùng cũng giới hạn trong hồ sơ của tài khoản hiện tại. Vai trò `operator` tiếp nhận, sửa, đối chiếu XML/bill, kiểm tra Cổng thuế, ghi nhận đối chiếu và tự xét duyệt. Mỗi sự kiện lưu `user_id`, thời điểm, phiên bản và lý do.

## Các trạng thái tách biệt

1. **Xử lý tài liệu PDF/chính**: `queued` / `processing` / `ready` / `failed`.
2. **Kiểm tra nội bộ PDF**: `unchecked` / `errors` / `warnings` / `passed`.
3. **Đối chiếu tự động PDF & XML** (`xml_reconciliations`): `MATCHED` / `MISMATCHED` / `INSUFFICIENT_DATA` / `PENDING` — chạy tự động khi trích xuất xong, khi sửa dữ liệu PDF (`pdf_updated`) và khi thay thế XML (`xml_replaced`). Sai lệch PDF–XML (`MISMATCHED`) chặn gửi xét duyệt và chấp nhận; thiếu dữ liệu PDF/XML (`INSUFFICIENT_DATA`) yêu cầu lý do tối thiểu 10 ký tự khi chấp nhận. Dữ liệu XML không ghi đè dữ liệu trích xuất từ PDF.
4. **Kiểm tra nguồn Cổng thuế** (`verification_checks`):
   - `xml_portal` / `company` với `method: 'extension_dom'` (`provenance: 'browser_assisted_dom'`, `authenticatedApi: false`) từ SmartBill Connector; tự động tái sử dụng trạng thái người nộp thuế.
   - `company` (`method: 'backend'`) qua CAPTCHA người dùng nhập tay; `invoice` (`method: 'manual'`) kèm bằng chứng.
   - Kết quả `MISMATCH` chặn chấp nhận nội bộ (`SOURCE_MISMATCH`).
5. **Bill mua hàng tùy chọn** (`purchase_bills`, `bill_reconciliations`): hoàn toàn tùy chọn và bổ sung. Thiếu bill hoặc chênh lệch bill chỉ hiển thị cảnh báo, không chặn xử lý hoặc xét duyệt hóa đơn.
6. **Xét duyệt nội bộ**: `draft` / `pending` / `accepted` / `rejected`.

## Bảo mật SmartBill Connector

- Mỗi lần bấm **Kiểm tra trên Cổng thuế**, server tạo `connector_verification_sessions` chứa SHA-256 của token ngẫu nhiên một lần, TTL 15 phút, gắn chặt `owner_id`, `invoice_id`, `xml_reference_id`, `invoice_version`, `xml_version`, `xml_sha256` và `expected_identity`.
- Extension gắn phiên theo `tabId` cổng thuế; chỉ mở tab đó, thu thập kết quả DOM sau khi người dùng tự tải XML & nhập CAPTCHA, POST về `/api/connector/submissions` và xóa ngay token trong bộ nhớ cục bộ.
- Server kiểm tra origin, trạng thái `pending`, TTL, độ tươi (`invoice_version`, `xml_sha256`), khớp định danh (`sellerTaxCode`, `symbol`, `number`, và `total` nếu có) và chống gửi lặp qua `submission_fingerprint`.

## Lưu trữ

PostgreSQL lưu `users`, `auth_sessions`, `documents` (gồm `purpose IN ('invoice','evidence','xml_reference')`), `invoices`, `invoice_items`, `extraction_runs`, `validation_findings`, `invoice_xml_references`, `xml_reconciliations`, `connector_verification_sessions`, `verification_checks`, `purchase_bills`, `purchase_bill_items`, `bill_reconciliations`, `review_events`, `audit_logs`. Tệp nằm trong `storage/files`; không phục vụ bằng static URL công khai.
