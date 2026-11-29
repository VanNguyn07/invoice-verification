# SmartBill API

API bắt đầu bằng `/api`. Trừ status/setup/login/register/health và endpoint tiếp nhận dữ liệu từ SmartBill Connector (`/api/connector/submissions` xác thực bằng token phiên ngắn hạn một lần), các route yêu cầu cookie đăng nhập HttpOnly.
Frontend dùng proxy Vite; không gửi cookie/token của cổng thuế sang trình duyệt.

| Method | Path | Mục đích |
|---|---|---|
| GET | /health | Trạng thái API và kết nối PostgreSQL |
| GET | /auth/status | Có cần thiết lập tài khoản đầu tiên |
| POST | /auth/setup | Tạo người vận hành đầu tiên: name, email, password |
| POST | /auth/register | Đăng ký: name, email, password, confirmPassword; trả 201 và phiên đăng nhập |
| POST | /auth/login | Đăng nhập: email, password |
| GET | /auth/me | Tài khoản hiện tại |
| POST | /auth/logout | Kết thúc phiên |
| GET | /dashboard | Thống kê và hồ sơ mới nhất |
| GET | /invoices?q=&status=&page= | Tìm kiếm, lọc, phân trang 20 hồ sơ (kèm `xml_reconciliation_status` và `bill_reconciliation_status`) |
| POST | /xml/preview | Multipart `file` (.xml); đọc cấu trúc XML tức thì, trích xuất tóm tắt/preview và kiểm tra trùng |
| POST | /invoices | Multipart `file` (PDF/ảnh chính), tùy chọn `xmlFile` (XML tham chiếu) và tùy chọn JSON `bill`; trả 202 và id |
| POST | /bills/import-excel | Multipart `file` (.xlsx); nhận diện và chuẩn hóa dữ liệu bill mua hàng cùng cảnh báo dòng |
| GET | /invoices/:id | Dữ liệu PDF chính, phiên bản, lỗi/cảnh báo, `xmlReference`, `xmlReconciliation`, `xmlReconciliationHistory`, `connectorSession`, `purchaseBill`, `billReconciliation` |
| PUT | /invoices/:id | JSON `{version,data}`; cập nhật dữ liệu PDF (không ghi đè bằng XML) và tự động đối chiếu lại PDF–XML/bill |
| PUT | /invoices/:id/xml | Multipart `file` (.xml), tùy chọn `version`; gắn/cập nhật XML tham chiếu và tự động đối chiếu lại PDF–XML |
| PUT | /invoices/:id/bill | JSON `{version?,bill}`; lưu/cập nhật bill mua hàng tùy chọn và tự động đối chiếu lại bill |
| DELETE | /invoices/:id/bill | Gỡ bill mua hàng tùy chọn khỏi hồ sơ ở bản nháp |
| POST | /invoices/:id/bill-reconciliation/rerun | JSON `{billVersion?,invoiceVersion?}`; đối chiếu lại bill với hóa đơn và lưu lịch sử |
| POST | /invoices/:id/connector-sessions | Tạo phiên SmartBill Connector (token ngẫu nhiên một lần, TTL 15 phút, gắn `invoice_version` & `xml_sha256`) |
| POST | /connector/submissions | Endpoint token-authenticated cho SmartBill Connector gửi kết quả DOM Cổng thuế (`kind: xml_portal` + tái sử dụng `company`) |
| POST | /invoices/:id/retry | Xử lý lại tài liệu bị lỗi |
| POST | /invoices/:id/review | `{version,action,reason}`; action: submit/accept/reject/reopen (sai lệch PDF–XML `MISMATCHED` chặn submit/accept; thiếu bill không chặn) |
| POST | /invoices/:id/company/captcha | `{version,previousSessionId?}`; ảnh và phiên CAPTCHA tra MST backend |
| POST | /invoices/:id/company/verify | `{version,sessionId,captcha}`; MST lấy từ hồ sơ |
| POST | /invoices/:id/manual-verification | Multipart: version, outcome, note, checkedAt, evidence |
| GET | /documents/:id | Đọc tệp (PDF/ảnh/XML/bằng chứng) thuộc tài khoản hiện tại |
| GET | /invoices/export.csv | Xuất danh sách CSV UTF-8, mở được trong Excel |
| GET | /history?page=&pageSize= | Danh sách hồ sơ được nhóm theo `invoice_id` (mỗi hồ sơ 1 dòng), sắp xếp theo hoạt động gần nhất |
| GET | /settings | Phạm vi và quy tắc đang áp dụng |

Lỗi trả `{error:{code,message,diagnostics?}}`. Các mã chính: `UNAUTHENTICATED` (401), `XML_INVALID` (400), `XML_REQUIRED` (400), `XML_RECONCILIATION_MISMATCH` (409), `INVALID_BILL` (400), `INVALID_EXCEL` (400), `VERSION_CONFLICT` (409), `VALIDATION_BLOCKED` (409), `SOURCE_MISMATCH` (409), `REASON_REQUIRED` (400), `CONNECTOR_SESSION_INVALID` (401), `CONNECTOR_SESSION_USED` (409), `CONNECTOR_SESSION_EXPIRED` (409), `CONNECTOR_SESSION_STALE` (409), `CONNECTOR_IDENTITY_MISMATCH` (422), `CONNECTOR_REPLAY_DETECTED` (409), `DATABASE_UNAVAILABLE` (503).

Kết quả SmartBill Connector được đánh dấu rõ `provenance: 'browser_assisted_dom'`, `authenticatedApi: false` và không tự động giải CAPTCHA hay vượt cơ chế bảo vệ của Cổng thuế.
