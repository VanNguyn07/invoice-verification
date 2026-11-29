# SmartBill — Luồng nghiệp vụ, vai trò và tác vụ

> Tài liệu mô tả chức năng đang có trong mã nguồn tại thời điểm cập nhật gần nhất. Nội dung phân biệt xử lý tài liệu thật, kiểm tra nội bộ, đối chiếu tự động PDF–XML, SmartBill Connector, bill mua hàng tùy chọn và quyết định của người dùng.

## 1. Hệ thống đang làm gì?

SmartBill tiếp nhận **PDF/ảnh hóa đơn GTGT (dữ liệu trích xuất chính)** và tùy chọn đính kèm **XML tham chiếu (khuyến nghị)** hoặc **bill mua hàng** qua modal ngay khi tiếp nhận hoặc bổ sung sau trong Workspace; trích xuất dữ liệu PDF để giảm nhập tay; tự động đối chiếu PDF–XML/bill mỗi khi thêm hoặc cập nhật nguồn tham chiếu mà không ghi đè dữ liệu PDF; hỗ trợ kiểm tra qua **SmartBill Connector** (thu thập DOM Cổng thuế gắn theo phiên) hoặc tra MST/ghi nhận thủ công; xét duyệt và lưu lịch sử xử lý.

Luồng tổng quát:

**Đăng ký/đăng nhập → tải PDF hóa đơn (tùy chọn kèm XML tham chiếu & bill mua hàng) → trích xuất PDF & tự động đối chiếu nếu có nguồn → xem/sửa dữ liệu PDF cạnh bản gốc (hoặc bổ sung XML/bill sau trong Workspace) → kiểm tra Cổng thuế (SmartBill Connector / CAPTCHA / thủ công) → xét duyệt nội bộ → lưu và tra cứu hồ sơ.**

Đối chiếu nguồn Cổng thuế tách biệt hoàn toàn với đối chiếu PDF–XML và bill mua hàng tùy chọn, gồm ba phương thức riêng:

- **SmartBill Connector (`extension/`):** mở Cổng hóa đơn điện tử với phiên gắn chặt theo tài khoản, hồ sơ và phiên bản XML; sau khi người dùng tải XML và nhập CAPTCHA trên Cổng thuế, extension đọc DOM trả về, gửi về SmartBill (đánh dấu thu thập trình duyệt, không phải API xác thực độc lập) và tự động tái sử dụng trạng thái hoạt động của MST người bán.
- **Thông tin người nộp thuế (MST):** backend gọi nguồn thuế, người dùng tự đọc và nhập CAPTCHA (nếu chưa tái sử dụng từ Connector).
- **Hóa đơn GTGT thủ công:** người dùng tra trực tiếp trên cổng hóa đơn, sau đó ghi nhận kết quả thủ công và bằng chứng vào SmartBill.

Ứng dụng hiện tiếp nhận tài liệu thật. Kết quả hiển thị trên luồng sử dụng không lấy từ dữ liệu giả của bộ test. Tuy nhiên, lấy được dữ liệu từ tài liệu, đáp ứng quy tắc số học và đối chiếu được nguồn là ba kết quả khác nhau.

## 2. Vai trò và phạm vi quyền

### 2.1. Người chưa đăng nhập

Đây là trạng thái truy cập, không phải một giá trị role lưu trong bảng users.

Được phép:

- Tạo tài khoản đầu tiên nếu hệ thống chưa có người dùng.
- Đăng ký tài khoản mới khi đã có người dùng.
- Đăng nhập.
- Hiện/ẩn nội dung đang nhập ở ô mật khẩu và xác nhận mật khẩu.

Không được đọc danh sách hóa đơn, tài liệu gốc, bằng chứng, lịch sử hoặc dữ liệu hồ sơ.

### 2.2. Người vận hành — `operator`

Đây là **một loại vai trò hiện được triển khai**. Có thể có nhiều tài khoản cùng vai trò này; mỗi tài khoản có không gian hồ sơ riêng.

Người vận hành được:

1. Tiếp nhận tài liệu của mình.
2. Xem tài liệu gốc và kết quả trích xuất.
3. Chỉnh sửa thông tin hóa đơn và dòng hàng trong hồ sơ bản nháp.
4. Lưu dữ liệu và chạy lại kiểm tra.
5. Tra MST bằng CAPTCHA nhập tay.
6. Ghi nhận đối chiếu hóa đơn thủ công cùng bằng chứng.
7. Gửi hồ sơ chờ xét duyệt.
8. Tự chấp nhận hoặc từ chối hồ sơ nội bộ theo điều kiện hệ thống.
9. Mở lại hồ sơ để chỉnh sửa.
10. Tìm kiếm, lọc, xuất CSV và xem lịch sử của mình.
11. Đọc thông tin tài khoản, phạm vi hỗ trợ và quy tắc trên trang cấu hình.
12. Đăng xuất.

Không được xem hoặc sửa hồ sơ/tệp của tài khoản khác. Kiểm tra hóa đơn trùng cũng giới hạn trong dữ liệu thuộc tài khoản hiện tại.

Hệ thống chưa có vai trò quản trị hoặc người xét duyệt độc lập. Quyết định của người tạo hồ sơ tự xét duyệt được ghi đúng là thao tác nội bộ bởi cùng người vận hành.

### 2.3. Các thành phần tham gia khác

| Thành phần | Trách nhiệm |
|---|---|
| ReactJS + TailwindCSS | Giao diện đăng nhập, danh sách, tiếp nhận, Workspace, lịch sử, cấu hình |
| Hooks phía client | Quản lý trạng thái, dữ liệu chưa lưu, điều phối thao tác và cập nhật tiến độ xử lý |
| API services phía client | Gọi HTTP API tới backend |
| Backend Node.js/Express | Xác thực, kiểm tra quyền, điều phối xử lý, kiểm tra dữ liệu và lưu kết quả |
| Bộ trích xuất | Đọc PDF, OCR ảnh/trang scan và phân tích XML |
| PostgreSQL | Lưu tài khoản, dữ liệu có cấu trúc, kết quả kiểm tra/đối chiếu và lịch sử |
| Kho tệp | Lưu tài liệu gốc, bằng chứng và dữ liệu ngôn ngữ OCR |
| Cổng thuế | Nguồn bên ngoài phục vụ đối chiếu; SmartBill không quản lý quyền truy cập của cổng |

Các thành phần kỹ thuật này không phải vai trò đăng nhập của người dùng.

Tài khoản PostgreSQL như `smart_bill`, `vku_app` cũng khác tài khoản ứng dụng đăng nhập bằng email. Xem thêm [hướng dẫn pgAdmin](docs/PGADMIN.md).

## 3. Ma trận tác vụ và điều kiện

| Tác vụ | Người chưa đăng nhập | Người vận hành | Điều kiện chính |
|---|---|---|---|
| Đăng ký/đăng nhập | Có | Có thể đăng xuất để chuyển tài khoản | Email duy nhất; mật khẩu 8–128 ký tự; đăng ký cần xác nhận mật khẩu |
| Xem dashboard, danh sách | Không | Có | Chỉ dữ liệu của mình |
| Tải tài liệu | Không | Có | PDF/PNG/JPG/XML được hỗ trợ; giới hạn dung lượng |
| Xem bản gốc/bằng chứng | Không | Có | Tệp thuộc tài khoản hiện tại |
| Sửa dữ liệu/thêm xóa dòng hàng | Không | Có | Xử lý tài liệu đã xong, hồ sơ đang bản nháp |
| Lưu và kiểm tra | Không | Có | Phiên bản gửi lên khớp phiên bản server |
| Tra MST | Không | Có | Hồ sơ sẵn sàng, đang bản nháp; dữ liệu đã lưu |
| Ghi nhận đối chiếu hóa đơn | Không | Có | Hồ sơ sẵn sàng, đang bản nháp; có nhận xét và bằng chứng theo kết quả |
| Gửi xét duyệt | Không | Có | Bản nháp, xử lý xong, không còn lỗi dữ liệu bắt buộc |
| Chấp nhận nội bộ | Không | Có | Đang chờ xét duyệt; đáp ứng quy tắc ở mục 10 |
| Từ chối | Không | Có | Đang chờ xét duyệt; lý do ít nhất 10 ký tự |
| Mở lại bản nháp | Không | Có | Hồ sơ xử lý xong, không đang bản nháp |
| Xử lý lại tài liệu | Không | Có | Trạng thái trích xuất là thất bại |
| Xuất CSV | Không | Có | Chỉ hồ sơ của mình; tối đa 10.000 hồ sơ trong một lượt |
| Xem lịch sử/cấu hình | Không | Có | Lịch sử thuộc tài khoản hiện tại; cấu hình hiện là thông tin đọc |

Hiện chưa có nút/API xóa hồ sơ hóa đơn, quản trị người dùng hoặc đổi mật khẩu sau đăng ký. Không mô tả những tác vụ này như chức năng đã hoàn thành.

## 4. Sơ đồ luồng tổng thể

```mermaid
flowchart TD
    A[Đăng ký hoặc đăng nhập] --> B[Người vận hành tải tài liệu]
    B --> C[Kiểm tra định dạng và dung lượng]
    C --> D[Lưu tài liệu gốc và tạo hồ sơ]
    D --> E[Đưa vào hàng đợi xử lý]
    E --> F{Loại tài liệu}
    F -->|PDF có lớp chữ| G[Đọc văn bản bằng PDF.js]
    F -->|Ảnh hoặc trang scan| H[OCR cục bộ bằng Tesseract.js]
    F -->|XML hỗ trợ| I[Phân tích cấu trúc XML]
    G --> J[Ánh xạ và chuẩn hóa trường]
    H --> J
    I --> J
    J --> K[Kiểm tra dữ liệu nội bộ]
    K --> L[Workspace: xem bản gốc cạnh dữ liệu]
    L --> M{Cần chỉnh sửa?}
    M -->|Có| N[Lưu dữ liệu, tăng phiên bản và kiểm tra lại]
    N --> L
    M -->|Đã kiểm tra| O[Tra MST và/hoặc ghi nhận đối chiếu hóa đơn]
    O --> P{Còn lỗi dữ liệu bắt buộc?}
    P -->|Có| L
    P -->|Không| Q[Gửi xét duyệt nội bộ]
    Q --> R{Quyết định và điều kiện}
    R -->|Đủ điều kiện| S[Chấp nhận nội bộ]
    R -->|Có lý do từ chối| T[Từ chối]
    R -->|Cần xử lý thêm| U[Mở lại bản nháp]
    S --> V[Lưu kết quả và lịch sử]
    T --> V
    U --> L
    V --> W[Tra cứu hồ sơ hoặc xuất CSV]
```

Đối chiếu nguồn chưa hoàn tất không tự động chặn gửi xét duyệt. Khi chấp nhận, hệ thống yêu cầu lý do nếu còn cảnh báo hoặc thiếu kết quả đối chiếu. Nếu nguồn hiện hành ghi nhận hóa đơn không khớp thì cần làm rõ trước khi chấp nhận.

## 5. Luồng tài khoản và đăng nhập

1. Người dùng mở ứng dụng.
2. Nếu chưa có tài khoản nào, giao diện cho thiết lập tài khoản đầu tiên. API thiết lập này đóng sau khi đã có người dùng.
3. Nếu đã có tài khoản, người dùng chọn đăng nhập hoặc đăng ký tài khoản mới.
4. Đăng ký gồm họ tên, email, mật khẩu, xác nhận mật khẩu.
5. Client kiểm tra xác nhận mật khẩu; backend cũng kiểm tra lại ở API đăng ký.
6. Email được chuẩn hóa về chữ thường và không được trùng tài khoản đã có.
7. Mật khẩu được băm bằng scrypt trước khi lưu; không lưu mật khẩu dạng rõ.
8. Đăng ký/đăng nhập thành công tạo phiên, gửi cookie HttpOnly và đưa người dùng về tổng quan.
9. Backend dùng phiên để xác định tài khoản khi xử lý API; client không được tự truyền user_id để nhận hồ sơ của người khác.
10. Đăng xuất kết thúc phiên hiện tại.

Nút con mắt chỉ thay đổi cách hiển thị nội dung đang nhập; không đọc ngược mật khẩu đã băm từ DB.

## 6. Luồng tiếp nhận và trích xuất tài liệu

### 6.1. Tiếp nhận

- Người dùng chọn một tệp trong trang Tiếp nhận tài liệu.
- Backend kiểm tra đuôi và dấu hiệu nội dung tệp, không chỉ tin vào tên tệp.
- Tài liệu được lưu tại kho tệp; bảng documents lưu tên, loại, dung lượng, dấu băm và khóa tham chiếu.
- Tạo hồ sơ invoices gắn owner_id của người đang đăng nhập và document_id.
- API trả mã hồ sơ; giao diện chuyển sang Workspace và cập nhật tiến độ xử lý.

Giới hạn mặc định: 15 MB/tệp, 10 trang đối với PDF hóa đơn được trích xuất. Một tài liệu tương ứng một hồ sơ hóa đơn; chưa tự chia một tệp chứa nhiều hóa đơn thành nhiều hồ sơ.

### 6.2. Trích xuất theo loại tài liệu

| Loại | Cách xử lý |
|---|---|
| PDF có đủ lớp văn bản | PDF.js đọc văn bản, sắp xếp nội dung theo vị trí rồi ánh xạ trường |
| Trang PDF không đủ lớp văn bản | Dựng trang thành ảnh, sau đó OCR |
| Ảnh PNG/JPG | OCR cục bộ bằng Tesseract.js với bộ tiếng Việt/Anh |
| XML có cấu trúc được hỗ trợ | fast-xml-parser đọc DLHDon, TTChung, NDHDon và các trường liên quan |

OCR cần bộ ngôn ngữ đã chuẩn bị bằng `npm run ocr:prepare`. Khi xử lý, nội dung ảnh không được gửi tới Google Vision hoặc dịch vụ AI bên ngoài.

XML có DTD/thực thể hoặc cấu trúc chưa được hỗ trợ bị từ chối bằng thông báo phù hợp. Đọc XML chưa bao gồm xác minh chữ ký số.

### 6.3. Kết quả trích xuất

Thông tin nhận diện gồm:

- Người bán/người mua: MST, tên, địa chỉ.
- Hóa đơn: ký hiệu, số, ngày, hình thức thanh toán, loại tiền.
- Dòng hàng: mô tả, đơn vị, số lượng, đơn giá, thành tiền và thông tin thuế khi đọc được.
- Tổng tiền hàng, thuế suất, tiền thuế, tổng thanh toán.

Lưu kết quả trích xuất ban đầu trong extraction_runs, đồng thời tạo bản dữ liệu làm việc của hồ sơ. Trường thiếu hoặc đọc sai được người dùng sửa trong Workspace; không thay đổi tệp gốc.

Nếu xử lý thất bại, giao diện hiển thị lý do. Người dùng có thể yêu cầu xử lý lại sau khi khắc phục nguyên nhân. Hàng đợi hiện chạy trong một tiến trình backend; khi khởi động lại, tác vụ đang chờ/dở được đưa về hàng đợi.

## 7. Luồng kiểm tra và chỉnh sửa trong Workspace

1. Tài liệu gốc nằm bên trái; dữ liệu có cấu trúc nằm bên phải.
2. Người dùng xem thông tin được trích xuất và kết quả kiểm tra nội bộ.
3. Ở bản nháp đã xử lý xong, người dùng có thể sửa trường, thêm hoặc xóa dòng hàng.
4. Khi có thay đổi chưa lưu, cần lưu trước khi gửi xét duyệt hoặc đối chiếu từ giao diện.
5. Bấm Lưu và kiểm tra: backend kiểm tra phiên bản, chuẩn hóa, kiểm tra trùng, ghi dữ liệu và lỗi/cảnh báo mới.
6. Mỗi lần lưu hợp lệ tăng data_version. Nếu server đã có phiên bản khác, trả VERSION_CONFLICT để tránh ghi đè.
7. Các đối chiếu của phiên bản trước được giữ trong lịch sử, nhưng không dùng làm kết quả hiện hành cho phiên bản mới.

### 7.1. Các kiểm tra chính đang có

| Kiểm tra | Cách phân loại |
|---|---|
| Thiếu MST người bán, tên người bán, ký hiệu, số, ngày, tiền hàng, tiền thuế hoặc tổng thanh toán | Lỗi bắt buộc |
| Định dạng MST/ký hiệu/số không phù hợp | Lỗi bắt buộc |
| Tiền tệ ngoài VND | Lỗi không hỗ trợ |
| Ngày không tồn tại, dữ liệu số không hợp lệ hoặc âm | Từ chối lưu dữ liệu đầu vào |
| Tiền hàng + tiền thuế khác tổng thanh toán quá ngưỡng | Lỗi bắt buộc |
| Trùng MST người bán + ký hiệu + số hóa đơn trong cùng tài khoản | Lỗi bắt buộc |
| Chưa có dòng hàng | Cảnh báo để bổ sung/kiểm tra |
| Có dòng hàng nhưng thiếu tên hoặc thành tiền | Lỗi bắt buộc |
| Số lượng × đơn giá khác thành tiền quá ngưỡng | Cảnh báo |
| Tổng thành tiền các dòng khác tiền hàng | Cảnh báo |
| Tiền thuế khác số tính từ thuế suất chung | Cảnh báo |
| Ngày ở tương lai | Cảnh báo |

Ngưỡng số học hiện tại là **2 VND**, do ứng dụng đặt, không phải khẳng định đây là ngưỡng pháp luật quy định. Cảnh báo có thể xuất hiện do làm tròn, chiết khấu hoặc trường chưa được mô hình hóa; người dùng cần đọc bản gốc.

Ví dụ từ tài liệu mẫu: 10.000 × 6.971,43 = 69.714.300, trong khi PDF ghi thành tiền 69.714.286. Chênh 14 đồng tạo cảnh báo; chưa đủ căn cứ kết luận hóa đơn sai. Không tự thay thành tiền của bản gốc chỉ để xóa cảnh báo.

## 8. Luồng tra cứu thông tin người nộp thuế

1. Người dùng kiểm tra và lưu MST người bán trong hồ sơ.
2. Ở tab Đối chiếu, bấm Lấy CAPTCHA.
3. Backend tạo phiên riêng, mở nguồn và lấy CAPTCHA trong cùng kết nối có cookie của phiên.
4. Trình duyệt hiển thị ảnh; người dùng tự đọc và nhập đúng ký tự.
5. Khi gửi tra, backend lấy MST từ hồ sơ; kiểm tra tài khoản, mã hồ sơ và phiên bản gắn với CAPTCHA.
6. Phiên bị tiêu thụ sau một lượt gửi; nếu cần thử lại phải lấy CAPTCHA mới.
7. Backend đọc phản hồi nguồn và ghi nhận outcome, nguồn, thời điểm, tham số tra và phiên bản.

| Kết quả | Ý nghĩa trong ứng dụng |
|---|---|
| FOUND | Có dòng MST khớp chính xác trong phản hồi đọc được |
| NOT_FOUND | Không tìm thấy MST khớp trong phản hồi đã nhận diện |
| CAPTCHA_REJECTED | Nguồn từ chối mã xác nhận; chưa có kết quả tra cứu |
| UNRECOGNIZED_RESPONSE | Chưa diễn giải được phản hồi, không suy thành không tìm thấy |
| UNAVAILABLE | Chưa đối chiếu được, ví dụ lỗi kết nối/TLS/timeout |

Cookie, key và CAPTCHA của nguồn được giữ theo phiên trong bộ nhớ, không lưu vào DB hồ sơ. Không tự giải CAPTCHA hoặc tự gửi lặp khi nguồn từ chối.

Tìm thấy MST là kết quả tra thông tin người nộp thuế. Nó không thay thế việc đối chiếu hóa đơn cụ thể.

## 9. Luồng đối chiếu hóa đơn GTGT thủ công

1. Người dùng xem thông tin tra cứu đã lưu: MST người bán, ký hiệu, số hóa đơn, tổng thanh toán.
2. Có thể sao chép thông tin và mở cổng https://hoadondientu.gdt.gov.vn/ ở tab riêng.
3. Người dùng tự thực hiện tra cứu trên cổng, kể cả CAPTCHA của cổng.
4. Trở lại SmartBill, chọn Ghi nhận kết quả.
5. Chọn kết quả và viết nhận xét ít nhất 10 ký tự.
6. Nhập thời điểm đã đối chiếu; không cho thời điểm ở tương lai vượt giới hạn kiểm tra.
7. Đính kèm bằng chứng theo điều kiện dưới đây và lưu.
8. Hệ thống lưu người thực hiện, method=manual, nguồn cố định, snapshot thông tin tra và phiên bản dữ liệu.

| Kết quả | Bằng chứng |
|---|---|
| MATCH — thông tin khớp | Bắt buộc ảnh hoặc PDF |
| MISMATCH — thông tin không khớp | Bắt buộc ảnh hoặc PDF |
| UNAVAILABLE — chưa đối chiếu được | Có thể không đính kèm tệp; vẫn cần nhận xét |

Kết quả thủ công được hiển thị rõ là người dùng ghi nhận. SmartBill không tự đọc tab trình duyệt cổng thuế để xác nhận nội dung bằng chứng.

Luồng sản phẩm hiện không tiếp tục tự gọi endpoint truy vấn hóa đơn đã bị nguồn trả HTTP 403 trong các lần kiểm tra trước.

## 10. Luồng xét duyệt nội bộ

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending: Gửi xét duyệt, không còn lỗi bắt buộc
    pending --> accepted: Chấp nhận, đáp ứng điều kiện
    pending --> rejected: Từ chối, có lý do
    pending --> draft: Mở lại bản nháp
    accepted --> draft: Mở lại bản nháp
    rejected --> draft: Mở lại bản nháp
```

### 10.1. Gửi xét duyệt

- Chỉ từ trạng thái draft.
- Tài liệu phải xử lý xong.
- Phiên bản phải khớp.
- Backend kiểm tra lại dữ liệu; lỗi bắt buộc chặn gửi.
- Chuyển sang pending và ghi sự kiện.

### 10.2. Chấp nhận nội bộ

- Chỉ khi hồ sơ đang pending và dữ liệu không có lỗi bắt buộc.
- Nếu kết quả đối chiếu hiện hành có MISMATCH: chặn chấp nhận, cần làm rõ và ghi nhận lại kết quả phù hợp.
- Nếu còn cảnh báo hoặc chưa đủ đối chiếu MST/hóa đơn: cần lý do ít nhất 10 ký tự.
- Nếu dữ liệu đáp ứng quy tắc và đủ đối chiếu, không bắt buộc lý do, nhưng có thể ghi chú.
- Chấp nhận chỉ đổi trạng thái xét duyệt; không đổi UNAVAILABLE hoặc dữ liệu chưa đối chiếu thành đã xác minh.

### 10.3. Từ chối và mở lại

- Từ chối chỉ từ pending, cần lý do ít nhất 10 ký tự.
- Muốn chỉnh sửa hồ sơ pending/accepted/rejected, dùng Mở lại bản nháp trước.
- Mở lại được ghi lịch sử. Việc sửa và lưu tiếp theo mới tăng phiên bản dữ liệu.

Người vận hành tự xét duyệt được ghi cùng user_id với người thao tác. Đây chưa phải cơ chế người lập và người duyệt độc lập.

## 11. Bốn nhóm trạng thái cần phân biệt

| Nhóm | Giá trị | Câu hỏi trả lời |
|---|---|---|
| Xử lý tài liệu | queued, processing, ready, failed | Đã đọc/trích xuất xong tệp chưa? |
| Kiểm tra nội bộ | unchecked, errors, warnings, passed | Dữ liệu đáp ứng quy tắc của ứng dụng chưa? |
| Đối chiếu nguồn | Theo từng lượt: FOUND, MATCH, MISMATCH, UNAVAILABLE và các phản hồi khác | Nguồn trả gì, hoặc người dùng đã ghi nhận gì? |
| Xét duyệt nội bộ | draft, pending, accepted, rejected | Người vận hành đã quyết định xử lý thế nào? |

Ví dụ: một hồ sơ có thể đồng thời ready, warnings, đối chiếu hóa đơn UNAVAILABLE và accepted với lý do đã lưu. Các trạng thái này không thay thế nhau.

Đối chiếu được đánh giá theo kết quả mới nhất của từng nguồn trên đúng phiên bản dữ liệu hiện tại. Kết quả phiên bản trước chỉ dùng xem lịch sử.

## 12. Danh sách, dashboard, lịch sử và cấu hình

- **Dashboard:** tổng hồ sơ, chờ xét duyệt, đã chấp nhận, hồ sơ có lỗi; tổng tiền của hồ sơ đã trích xuất và các hồ sơ mới nhất. Tổng tiền này vẫn có thể gồm hồ sơ chưa đối chiếu/chưa được chấp nhận.
- **Danh sách:** tìm theo MST, tên người bán, số hóa đơn hoặc tên tài liệu; lọc trạng thái xét duyệt; phân trang 20 hồ sơ.
- **CSV:** xuất tối đa 10.000 hồ sơ thuộc tài khoản, UTF-8 để mở bằng Excel; chưa xuất file XLSX chuyên biệt.
- **Lịch sử:** trang Lịch sử hoạt động nhóm theo từng hồ sơ (`invoice_id`), mỗi hồ sơ chỉ hiển thị một dòng duy nhất với trạng thái hiện tại và thời điểm hoạt động gần nhất (sắp xếp mới nhất trước). Workspace giữ ba tab (`Dữ liệu`, `Đối chiếu bill`, `Cổng thuế`); lịch sử đối chiếu bill theo phiên bản vẫn nằm trong tab `Đối chiếu bill`. Bảng `audit_logs` vẫn tiếp tục ghi nhận đầy đủ mọi sự kiện phục vụ truy vết nội bộ.
- **Cấu hình:** hiển thị thông tin người vận hành, định dạng, giới hạn và quy tắc. Hiện chưa có giao diện chỉnh sửa các tham số triển khai.

## 13. Lưu trữ và dấu vết thao tác

| Bảng/nhóm | Nội dung |
|---|---|
| users, auth_sessions | Tài khoản ứng dụng và phiên đăng nhập |
| documents | Metadata tệp gốc/bằng chứng, khóa tệp và chủ sở hữu |
| invoices, invoice_items | Hồ sơ làm việc, phiên bản và các dòng hàng hiện tại |
| extraction_runs | Kết quả trích xuất ban đầu và phương thức xử lý |
| validation_findings | Lỗi/cảnh báo theo phiên bản |
| verification_checks | Kết quả nguồn, phương thức, snapshot tham số, người ghi nhận và bằng chứng |
| review_events | Thao tác gửi, chấp nhận, từ chối, mở lại và lý do |
| audit_logs | Lịch sử tiếp nhận, xử lý, chỉnh sửa, đối chiếu và xét duyệt |
| schema_migrations | Dấu vết khởi tạo schema |

Tài liệu gốc và bằng chứng nằm trong kho tệp riêng. Route đọc tệp có xác thực và kiểm tra chủ sở hữu; không mở thư mục tệp thành static URL công khai.

Lịch sử lưu các sự kiện quan trọng, phiên bản và tên trường thay đổi. Hiện chưa cung cấp đầy đủ ảnh chụp dữ liệu trước/sau cho mọi phiên bản để khôi phục hồ sơ tùy ý.

## 14. Luồng kỹ thuật MVC và client

```mermaid
flowchart LR
    V[Pages và Components React] --> H[Hooks: trạng thái và logic màn hình]
    H --> S[Client Services: gọi API]
    S --> R[Express Routes và Middleware]
    R --> C[Controllers]
    C --> B[Services nghiệp vụ]
    B --> M[Models và truy vấn có tham số]
    M --> P[(PostgreSQL)]
    B --> F[Kho tệp và bộ trích xuất]
    B --> T[Nguồn MST]
```

- Pages/components xử lý hiển thị và tương tác.
- Hooks điều phối dữ liệu chưa lưu, tiến độ, thông báo và các thao tác của màn hình.
- Services phía client quản lý HTTP API.
- Routes xác định endpoint, xác thực, giới hạn thao tác và tiếp nhận tệp.
- Controllers nhận request và trả HTTP response; các truy vấn đọc đơn giản có thể gọi model trực tiếp.
- Services phía backend xử lý quy tắc, phiên bản, xét duyệt, trích xuất và kết nối ngoài.
- Models chứa truy vấn PostgreSQL có tham số.

Danh sách endpoint: [docs/API.md](docs/API.md). Chi tiết cấu trúc: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 15. Dữ liệu thật và file kiểm thử

### 15.1. Những gì đang chạy với dữ liệu thật

- Tệp người dùng tải lên được lưu và xử lý thật.
- PostgreSQL lưu hồ sơ, tài khoản, kết quả và lịch sử thật.
- PDF.js/Tesseract.js/XML parser thực hiện xử lý, không điền kết quả mẫu từ test.
- Luồng MST gọi nguồn thật khi người dùng chủ động lấy CAPTCHA và gửi tra.
- Đối chiếu hóa đơn là nội dung người dùng tự ghi nhận sau khi tra ngoài cổng; không được gắn nhãn tự động.

### 15.2. Những file nên giữ

| File/nhóm | Vì sao giữ |
|---|---|
| server/test/invoice-data.test.js | Kiểm tra số tiền, dữ liệu đầu vào, phiên bản và điều kiện xét duyệt |
| server/test/product.test.js | Kiểm tra API với DB tạm, đăng ký và quyền giữa các tài khoản |
| server/test/core.test.js | Kiểm tra bộ kết nối nguồn, CAPTCHA, TLS và phân loại lỗi |
| scripts/check-browser.mjs | Kiểm tra thao tác thực tế bằng Chromium |
| scripts/check-samples.mjs | Kiểm tra đọc PDF mẫu và hoạt động OCR |
| scripts/run-integration.mjs, scripts/verify-product.mjs | Điều phối bộ kiểm thử sản phẩm |
| server/src/legacy-app.js | Harness phục vụ core.test.js; không được entry point ứng dụng chính khởi chạy |
| server/src/diagnose.js | Lệnh kiểm tra kết nối khi gặp lỗi, không phải dữ liệu giả |
| server/db, server/scripts, certs | Khởi tạo DB, chuẩn bị OCR và xác minh HTTPS |

Ứng dụng dùng dữ liệu thật không khiến các file kiểm thử thành thừa. Khi thay đổi code, test giúp phát hiện lỗi trước khi ảnh hưởng tài liệu thật.

Các file này không tự chạy khi mở ứng dụng bằng npm run dev hoặc npm start. Integration/browser dùng database tạm smartbill_test riêng, không dùng smart_bill của người dùng. Xem [KIEM_THU.md](KIEM_THU.md).

### 15.3. Những gì có thể dọn hoặc tái tạo

- Tệp log tạm và ảnh chụp kiểm thử không còn cần dùng.
- Báo cáo tự sinh trong playwright-report/test-results nếu có; có thể tạo lại.
- Bản build client/dist có thể tạo lại bằng npm run build, nhưng npm start cần bản build này.
- Tài liệu cũ mô tả bản thử đã được thay thế, sau khi lưu bản sao nếu cần lịch sử.

Không coi storage/files, dữ liệu DB, .env hoặc mô hình OCR đã tải là file test để xóa. Xóa chúng có thể mất tài liệu hoặc làm chức năng dừng hoạt động.

## 16. Phạm vi chưa được triển khai

- Xác minh chữ ký số XML và chuỗi chứng thư của chữ ký hóa đơn.
- Xác nhận giao dịch thực tế hoặc tự kết luận tính hợp pháp của hóa đơn.
- Tra cứu hóa đơn tự động qua backend sau khi nguồn chặn.
- Phân quyền quản trị/người lập/người duyệt độc lập.
- Xử lý đầy đủ mọi mẫu hóa đơn, chiết khấu/phí phức tạp, ngoại tệ hoặc một tệp chứa nhiều hóa đơn.
- Đánh giá độ chính xác OCR trên tập dữ liệu đại diện quy mô lớn.

Các mục này là giới hạn hoặc hướng phát triển, không ghi nhận như tính năng đang hoạt động.
