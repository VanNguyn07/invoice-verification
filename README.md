# SmartBill

Ứng dụng xử lý hóa đơn GTGT với ReactJS, TailwindCSS, Node.js/Express theo MVC và PostgreSQL. Giao diện dùng tiếng Việt, một loại vai trò **người vận hành**, hỗ trợ đăng ký và đăng nhập; mỗi tài khoản quản lý hồ sơ riêng.

Luồng làm việc: **tải ảnh/PDF/XML → trích xuất → kiểm tra và sửa cạnh bản gốc → đối chiếu nguồn → xét duyệt nội bộ → lưu lịch sử**.

Tài liệu nghiệp vụ: [Luồng hệ thống, vai trò và tác vụ](LUONG_HE_THONG.md).

## Chạy trên máy của bạn

Yêu cầu Node.js 22.16+ hoặc 24, npm và PostgreSQL. Đứng tại thư mục chứa `package.json` ở gốc dự án:

```bash
npm install
npm run db:check
npm run db:migrate
npm run ocr:prepare
npm run dev
```

Mở **http://127.0.0.1:5173**. Backend mặc định **http://127.0.0.1:3001**.

- File `.env` nằm ở gốc dự án, cùng cấp `package.json`; không đặt trong client.
- Bản trên máy đã có `.env`, schema và dữ liệu ngôn ngữ OCR được chuẩn bị; không cần tạo lại nếu đã sẵn sàng. Có thể bắt đầu bằng `npm run dev`.
- Lần đầu mở ứng dụng: thiết lập tài khoản đầu tiên. Khi đã có tài khoản, màn hình đăng nhập có nút **Đăng ký tài khoản**. Điền tên, email, mật khẩu và xác nhận mật khẩu; có nút hiện/ẩn ở ô mật khẩu. Không có tài khoản/mật khẩu mặc định.
- Nếu terminal cũ đang chạy bản trước, dừng bằng Ctrl+C rồi chạy lại.
- `npm run ocr:prepare` tải bộ tiếng Việt/Anh một lần. Nội dung hóa đơn khi OCR được xử lý trên máy, không gửi đến Google Vision hay dịch vụ AI bên ngoài.

Nếu cài mới, sao chép `.env.example` thành `.env`, điền cấu hình của bạn:

```dotenv
DB_HOST=127.0.0.1
DB_PORT=5433
DB_NAME=smart_bill
DB_USER=smart_bill
DB_PASSWORD=mat_khau_thuc_te_cua_ban
```

Không commit `.env`. Nếu chưa có role/database, xem `server/db/000_create_database.sql`; chỉ chạy câu lệnh tạo những đối tượng chưa tồn tại. `npm run db:migrate` tạo schema trong database đã cấu hình, không tạo database hay tự đổi mật khẩu PostgreSQL.

## Sử dụng

1. Đăng nhập, vào **Tiếp nhận tài liệu**, hoàn thiện **bill mua hàng** (nhập thủ công hoặc **Import Excel (.xlsx)** với tên/MST bên bán và dòng hàng đơn giá đã gồm thuế, đơn vị VND). Sau đó chọn hoặc kéo thả tệp PDF hóa đơn GTGT để hệ thống kiểm tra bill, trích xuất hóa đơn và tự động đối chiếu ngầm (hệ thống cũng vẫn hỗ trợ tải PNG, JPG hoặc XML). Mặc định tối đa 15 MB, PDF tối đa 10 trang; mỗi tài liệu chứa một hóa đơn.
2. Mở hồ sơ trong **Workspace**, xem bản gốc ở bên trái và dữ liệu bên phải. Tab **Đối chiếu bill** hiển thị trạng thái và lịch sử đối chiếu bill mua hàng riêng biệt với tab **Cổng thuế**. PDF có lớp chữ được đọc trực tiếp; ảnh/trang scan dùng Tesseract.js; XML được đọc cấu trúc.
3. Sửa thông tin chưa chính xác. Số tiền/số lượng nhập không có dấu phân cách hàng nghìn, dùng dấu chấm nếu có phần thập phân. Bấm **Lưu và kiểm tra**.
4. Tab **Đối chiếu**: lấy CAPTCHA cho MST, tự đọc và nhập; hệ thống dùng kết nối backend đã tích hợp. Không tự giải CAPTCHA hoặc tự lặp request khi bị từ chối.
5. Với hóa đơn: mở cổng thuế, tự tra rồi ghi nhận khớp/không khớp/chưa đối chiếu được. Kết quả khớp hoặc không khớp cần ảnh/PDF bằng chứng. Kết quả được ghi rõ là **thủ công**.
6. Sửa hết lỗi bắt buộc rồi **Gửi xét duyệt**. Người vận hành được tự quyết định nội bộ; khi còn cảnh báo/chưa đối chiếu cần lý do ít nhất 10 ký tự. Thông tin nguồn không khớp phải được làm rõ trước khi chấp nhận.
7. Xem **Lịch sử hoạt động** (mỗi hồ sơ một dòng theo hoạt động gần nhất), tra cứu danh sách hoặc xuất CSV để mở bằng Excel.

Chỉnh sửa tăng phiên bản dữ liệu. Kết quả đối chiếu của phiên bản cũ chỉ còn giá trị lịch sử; cần đối chiếu lại. Muốn sửa hồ sơ đã gửi/hoàn tất, dùng **Mở lại bản nháp**.

## Cấu trúc MVC và client

```text
server/
  db/                 SQL khởi tạo database và schema
  scripts/            Kiểm tra DB, migration, chuẩn bị OCR
  src/
    app.js            Express app chính
    routes/           Khai báo endpoint và middleware
    controllers/      Nhận request, trả response
    services/         Nghiệp vụ hồ sơ, trích xuất, kiểm tra, xét duyệt
    models/           Truy vấn PostgreSQL có tham số
    middleware/       Xác thực cookie đăng nhập
    config/           .env, PostgreSQL pool
    providers.js      Bộ kết nối nguồn thuế cũ được tái sử dụng cho MST
client/src/
  pages/              Các trang ứng dụng
  components/         Thành phần giao diện và trình xem PDF
  hooks/              Trạng thái, logic và điều phối màn hình
  services/           HTTP client và API services
storage/
  files/              Tài liệu gốc và bằng chứng (không public static)
  ocr-models/         Dữ liệu ngôn ngữ cho OCR cục bộ
```

Lỗi quyền trong pgAdmin: xem [hướng dẫn kết nối đúng tài khoản](docs/PGADMIN.md).

Chi tiết: [Kiến trúc](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Kiểm thử](KIEM_THU.md).

## Lệnh khác

```bash
npm test             # Các kiểm thử quy tắc + bộ kết nối cũ; integration bị bỏ qua nếu thiếu DB test
npm run build        # Build frontend
npm start            # Backend phục vụ bản build tại http://127.0.0.1:3001
npm run diagnose     # Chẩn đoán kết nối nguồn thuế, không xác minh hóa đơn
```

Các lệnh `dev`, `start`, `diagnose` nạp CA theo đường dẫn tuyệt đối trước khi khởi động Node, giữ kiểm tra TLS. Cấu hình CA không được dùng để vượt việc nguồn từ chối truy cập. Giao diện sản phẩm không gọi lại endpoint truy vấn hóa đơn bị HTTP 403.

## Giới hạn hiện tại

- Phạm vi hóa đơn GTGT, tiền VND; chưa hỗ trợ đầy đủ hóa đơn điều chỉnh, chiết khấu/phí phức tạp hoặc mọi mẫu XML.
- OCR và ánh xạ theo nhãn có thể sai hoặc thiếu trường. Luôn xem bản gốc; chưa đo độ chính xác trên tập dữ liệu lớn.
- Chưa xác minh chữ ký số XML, chưa xác thực giao dịch thực tế hoặc tự kết luận hóa đơn hợp pháp.
- Xét duyệt là quyết định nội bộ bởi cùng người vận hành; chưa phải quy trình phê duyệt độc lập nhiều vai trò.
- Hàng đợi cục bộ phù hợp một tiến trình backend. Cần thiết kế thêm khi triển khai nhiều máy chủ.

## Tài liệu thư viện

[React](https://react.dev/) · [Tailwind/Vite](https://tailwindcss.com/docs/installation/using-vite) · [PDF.js](https://mozilla.github.io/pdf.js/examples/) · [Tesseract.js](https://github.com/naptha/tesseract.js) · [node-postgres](https://node-postgres.com/).
