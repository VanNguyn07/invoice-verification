-- Chạy bằng tài khoản quản trị PostgreSQL, bên ngoài transaction.
-- Bỏ qua câu lệnh CREATE nếu role/database đã tồn tại. Thay mật khẩu trong máy của bạn.
CREATE ROLE smart_bill WITH LOGIN PASSWORD 'mat_khau_ban_tu_dat';
CREATE DATABASE smart_bill OWNER smart_bill;
-- Sau đó chạy npm run db:migrate tại thư mục gốc dự án.
