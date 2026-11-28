# SmartBill API

API bắt đầu bằng `/api`. Trừ status/setup/login/health, các route yêu cầu cookie đăng nhập HttpOnly.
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
| GET | /invoices?q=&status=&page= | Tìm kiếm, lọc, phân trang 20 hồ sơ (kèm `bill_reconciliation_status` nếu có bill) |
| POST | /invoices | Multipart `file` và tùy chọn JSON `bill`; trả 202 và id; kiểm tra bill trước khi lưu PDF |
| POST | /bills/import-excel | Multipart `file` (.xlsx); nhận diện và chuẩn hóa dữ liệu bill mua hàng cùng cảnh báo dòng |
| GET | /invoices/:id | Dữ liệu, phiên bản, lỗi/cảnh báo, đối chiếu cổng thuế, `purchaseBill`, `billReconciliation`, lịch sử |
| PUT | /invoices/:id | JSON `{version,data}`; cần ở bản nháp, đã xử lý |
| PUT | /invoices/:id/bill | JSON `{version?,bill}`; lưu/cập nhật bill mua hàng và tăng phiên bản bill |
| POST | /invoices/:id/bill-reconciliation/rerun | JSON `{billVersion?,invoiceVersion?}`; đối chiếu lại bill với hóa đơn và lưu lịch sử |
| POST | /invoices/:id/retry | Xử lý lại tài liệu bị lỗi |
| POST | /invoices/:id/review | `{version,action,reason}`; action: submit/accept/reject/reopen |
| POST | /invoices/:id/company/captcha | `{version,previousSessionId?}`; ảnh và phiên CAPTCHA |
| POST | /invoices/:id/company/verify | `{version,sessionId,captcha}`; MST lấy từ hồ sơ |
| POST | /invoices/:id/manual-verification | Multipart: version, outcome, note, checkedAt, evidence |
| GET | /documents/:id | Đọc tệp thuộc tài khoản hiện tại |
| GET | /invoices/export.csv | Xuất danh sách CSV UTF-8, mở được trong Excel |
| GET | /history?page=&pageSize= | Danh sách hồ sơ được nhóm theo `invoice_id` (mỗi hồ sơ 1 dòng), sắp xếp theo hoạt động gần nhất |
| GET | /settings | Phạm vi và quy tắc đang áp dụng |

Lỗi trả `{error:{code,message,diagnostics?}}`. Các mã chính: UNAUTHENTICATED (401), INVALID_BILL (400), INVALID_EXCEL (400), VERSION_CONFLICT (409), VALIDATION_BLOCKED (409), SOURCE_MISMATCH (409), REASON_REQUIRED (400), DATABASE_UNAVAILABLE (503). Lỗi TLS/CAPTCHA/timeout giữ phân loại từ bộ kết nối nguồn MST.

Bằng chứng bắt buộc khi ghi nhận MATCH hoặc MISMATCH thủ công. Outcome UNAVAILABLE cho phép không có tệp. Nguồn đối chiếu hóa đơn cố định là cổng thuế; không nhận URL tùy ý từ người dùng.
