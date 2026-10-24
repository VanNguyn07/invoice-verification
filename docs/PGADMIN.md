# Lỗi permission denied for table users trong pgAdmin

SQLSTATE 42501 là lỗi quyền truy cập PostgreSQL. Ở cấu hình đã kiểm tra:

- Database: smart_bill.
- Chủ bảng public.users và tài khoản backend: smart_bill.
- Kết nối pgAdmin trong ảnh dùng vku_app: có USAGE trên schema public nhưng chưa có SELECT trên users.

## Cách dùng cho dự án này

Tạo một kết nối pgAdmin riêng (Register → Server), không cần đổi kết nối VKU Local đang dùng cho các database khác:

- Name: SmartBill.
- Host name/address: 127.0.0.1.
- Port: 5433.
- Maintenance database: smart_bill.
- Username: smart_bill.
- Password: giá trị DB_PASSWORD trong .env trên máy của bạn.

Mở Query Tool từ database smart_bill của kết nối mới:

```sql
SELECT current_user, current_database();
SELECT id, name, email, role, created_at
FROM public.users
ORDER BY created_at DESC;
```

Không cần cấp SUPERUSER hoặc đổi mật khẩu database để xử lý lỗi này. Nếu muốn tiếp tục dùng vku_app, chủ bảng/quản trị có thể cấp quyền đọc phù hợp; việc cấp quyền phải xét theo mục đích của tài khoản đó. Bản cập nhật ứng dụng không tự mở rộng quyền của vku_app.

Tài khoản PostgreSQL (smart_bill/vku_app) khác tài khoản đăng nhập SmartBill (email và mật khẩu do người dùng đăng ký). Các tài khoản ứng dụng đều có vai trò operator và mỗi tài khoản chỉ xem/sửa hồ sơ của mình. Mật khẩu ứng dụng được băm trong password_hash; nút con mắt chỉ hiện nội dung người dùng đang nhập, không đọc ngược mật khẩu từ database.
