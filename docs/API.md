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
| GET | /invoices?q=&status=&page= | Tìm kiếm, lọc, phân trang 20 hồ sơ |
| POST | /invoices | Multipart `file`; trả 202 và id; xử lý theo hàng đợi cục bộ |
| GET | /invoices/:id | Dữ liệu, phiên bản, lỗi/cảnh báo, đối chiếu, lịch sử |
| PUT | /invoices/:id | JSON `{version,data}`; cần ở bản nháp, đã xử lý |
| POST | /invoices/:id/retry | Xử lý lại tài liệu bị lỗi |
| POST | /invoices/:id/review | `{version,action,reason}`; action: submit/accept/reject/reopen |
| POST | /invoices/:id/company/captcha | `{version,previousSessionId?}`; ảnh và phiên CAPTCHA |
| POST | /invoices/:id/company/verify | `{version,sessionId,captcha}`; MST lấy từ hồ sơ |
| POST | /invoices/:id/manual-verification | Multipart: version, outcome, note, checkedAt, evidence |
| GET | /documents/:id | Đọc tệp thuộc tài khoản hiện tại |
| GET | /invoices/export.csv | Xuất danh sách CSV UTF-8, mở được trong Excel |
| GET | /history | 200 sự kiện gần nhất |
| GET | /settings | Phạm vi và quy tắc đang áp dụng |

Lỗi trả `{error:{code,message}}`. Các mã chính: UNAUTHENTICATED (401), VERSION_CONFLICT (409), VALIDATION_BLOCKED (409), SOURCE_MISMATCH (409), REASON_REQUIRED (400), DATABASE_UNAVAILABLE (503). Lỗi TLS/CAPTCHA/timeout giữ phân loại từ bộ kết nối nguồn MST.

Bằng chứng bắt buộc khi ghi nhận MATCH hoặc MISMATCH thủ công. Outcome UNAVAILABLE cho phép không có tệp. Nguồn đối chiếu hóa đơn cố định là cổng thuế; không nhận URL tùy ý từ người dùng.
