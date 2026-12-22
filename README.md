# SmartBill

Ứng dụng xử lý hóa đơn GTGT với ReactJS, TailwindCSS, Node.js/Express theo MVC và PostgreSQL. Giao diện dùng tiếng Việt, một loại vai trò **người vận hành**, hỗ trợ đăng ký và đăng nhập; mỗi tài khoản quản lý hồ sơ riêng.

Luồng làm việc: **tải PDF/ảnh hóa đơn (tùy chọn kèm XML khuyến nghị hoặc bill mua hàng) → trích xuất PDF → tự động đối chiếu khi có XML/bill → bổ sung XML hoặc bill sau trong Workspace → kiểm tra qua SmartBill Connector / Cổng thuế → xét duyệt nội bộ → lưu lịch sử**.

Tài liệu nghiệp vụ: [Luồng hệ thống, vai trò và tác vụ](LUONG_HE_THONG.md).

## Chạy trên máy của bạn

Yêu cầu Node.js 22.16+ hoặc 24, npm và PostgreSQL. Đứng tại thư mục chứa `package.json` ở gốc dự án:

```bash
npm install
npm run db:check
npm run db:migrate
npm run dev
```

Mở **http://127.0.0.1:5173**. Backend mặc định **http://127.0.0.1:3001**.

- File `.env` nằm ở gốc dự án, cùng cấp `package.json`; không đặt trong client.
- Bản trên máy đã có `.env`, schema được chuẩn bị; không cần tạo lại nếu đã sẵn sàng. Có thể bắt đầu bằng `npm run dev`.
- Lần đầu mở ứng dụng: thiết lập tài khoản đầu tiên. Khi đã có tài khoản, màn hình đăng nhập có nút **Đăng ký tài khoản**. Điền tên, email, mật khẩu và xác nhận mật khẩu; có nút hiện/ẩn ở ô mật khẩu. Không có tài khoản/mật khẩu mặc định.
- Nếu terminal cũ đang chạy bản trước, dừng bằng Ctrl+C rồi chạy lại.
- PDF có văn bản được đọc bằng PDF.js. Ảnh/PDF scan hoặc trường quan trọng chưa đọc rõ cần Gemini và sẽ hỏi xác nhận trước khi gửi; không tự chuyển sang OCR.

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

1. Đăng nhập, vào **Tiếp nhận tài liệu**:
   - **Hóa đơn PDF / Ảnh (Dữ liệu chính)**: chọn hoặc kéo thả tệp **PDF hóa đơn GTGT** (hoặc ảnh) để tạo hồ sơ và trích xuất dữ liệu ngay lập tức mà không bắt buộc phải có XML hay bill mua hàng. Mặc định tối đa 15 MB, PDF tối đa 10 trang.
   - **Tệp XML tham chiếu (Khuyến nghị · Tùy chọn)**: có thể chọn tệp `.xml` ngay lúc tiếp nhận (hệ thống đọc cấu trúc tức thì và mở nút **Xem XML**) hoặc bỏ qua và bổ sung sau trong Workspace.
   - **Bill mua hàng (Tùy chọn bổ sung)**: có thể nhấn **Thêm bill mua hàng** để nhập tay hoặc **Import Excel (.xlsx)** trong modal đối chiếu tham khảo thêm.
2. Mở hồ sơ trong **Workspace**: khung trái mặc định hiển thị **PDF gốc** (khi có XML cho phép chuyển sang **XML tham chiếu**). Nếu hồ sơ chưa có XML tham chiếu, hệ thống hiển thị trạng thái trung tính **Chưa có nguồn đối chiếu** và nút thêm XML trực tiếp mà không báo lỗi hay chặn xét duyệt. Khung phải giữ 3 tab: **Dữ liệu**, **Đối chiếu**, và **Cổng thuế**.
3. Sửa thông tin PDF chưa chính xác (không có dấu phân cách hàng nghìn, dùng dấu chấm thập phân) rồi bấm **Lưu và kiểm tra** để hệ thống tự đối chiếu lại PDF–XML.
4. Trong tab **Cổng thuế**, bấm **Kiểm tra trên Cổng thuế** để mở Cổng hóa đơn điện tử gắn kết với hồ sơ qua **SmartBill Connector** (thu thập kết quả DOM trình duyệt, tự động tái sử dụng trạng thái MST người bán), hoặc dùng tra cứu CAPTCHA backend / ghi nhận thủ công kèm bằng chứng.
5. Sai lệch PDF–XML (`MISMATCHED`) hoặc lỗi dữ liệu bắt buộc chặn **Gửi xét duyệt**; thiếu bill mua hàng hay chênh lệch bill chỉ là cảnh báo bổ sung không chặn luồng chính. Chấp nhận nội bộ khi còn cảnh báo/thiếu nguồn cần lý do ít nhất 10 ký tự.
6. Xem **Lịch sử hoạt động** (nhóm theo `invoice_id`, mỗi hồ sơ một dòng), tra cứu danh sách hoặc xuất CSV để mở bằng Excel.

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

## Trích xuất ảnh hóa đơn bằng Gemini (tùy chọn)

Giữ nguyên PDF.js cho PDF có văn bản; Gemini đọc trực tiếp PNG/JPG/PDF scan và bổ sung trường quan trọng còn thiếu khi được cho phép. Cấu hình `GEMINI_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL` ở backend. Khi cần Gemini, xác nhận hộp thoại để tự động tiếp tục trích xuất; nút **Xử lý lại tài liệu** dùng cùng luồng xác nhận. XML tham chiếu và bill không được gửi. Xem [cấu hình, bảo mật và kiểm thử Gemini](docs/GEMINI-EXTRACTION.md).
