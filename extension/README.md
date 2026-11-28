# SmartBill Connector (Firefox MV3 PoC)

Extension trình duyệt Firefox (Manifest V3) độc lập nằm trong thư mục `extension/`. Mục tiêu là hỗ trợ người dùng đọc thụ động kết quả **kiểm tra hóa đơn XML** đang hiển thị trên cổng chính thức `https://hoadondientu.gdt.gov.vn/` (khi thao tác thủ công trên trình duyệt thành công nhưng backend gọi thẳng bị HTTP 403 hoặc in PDF từ trình duyệt bị trang trắng) và xuất JSON có cấu trúc phục vụ kiểm thử.

---

## 1. Cài đặt tạm thời và kiểm thử trên Firefox

1. Mở Firefox (khuyến nghị Firefox 109 trở lên).
2. Truy cập `about:debugging#/runtime/this-firefox`.
3. Chọn **Load Temporary Add-on…** (Tải tiện ích tạm thời…).
4. Chọn tệp `extension/manifest.json`.
5. Mở `https://hoadondientu.gdt.gov.vn/` và thực hiện kiểm tra XML thủ công (tải tệp `.xml`, tự đọc và nhập CAPTCHA).
6. Khi khung **KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN** xuất hiện trên trang, biểu tượng **SmartBill Connector** trên thanh công cụ sẽ hiện huy hiệu `OK`.
7. Nhấn vào biểu tượng **SmartBill Connector** để xem:
   - **Dữ liệu do Cổng thuế trả về** (`portalReturned`)
   - **Dữ liệu từ tệp XML đã tải lên** (`xmlSupplied`)
   - Các cảnh báo phạm vi/độ tin cậy (`warnings`)
8. Dùng **Xuất JSON** để tải tệp `smartbill-xml-check-<kyhieu>-<so>.json` hoặc **Sao chép JSON**.

---

## 2. Nguồn gốc dữ liệu & phân tách tin cậy

Extension phân tách rõ hai nguồn dữ liệu dựa trên chính mã hiển thị `InformationInvoice` của cổng thuế:

| Nhóm trong JSON | Trường | Nguồn thực tế | Có phải xác nhận độc lập từ cổng thuế? |
|---|---|---|---|
| `page` | `verificationTimestampText`, `url` | Khối tiêu đề trang kết quả (`Tại thời điểm ngày ...`) | Thời điểm render kết quả trên trình duyệt |
| `xmlSupplied` | `sellerTaxCode`, `invoiceTemplateName`, `invoiceSymbol`, `invoiceNumber`, `totalAmountText` | Trích từ tệp `.xml` của người dùng và được UI cổng thuế hiển thị lại | **Không** (`verifiedByPortalResponse: false`) |
| `portalReturned` | `issueDateText`, `signDateText`, `issuanceAndCodeStatus` (`ttcm`) | Dữ liệu do API `validate-xml` trả về và hiển thị trên DOM | **Có** (theo phản hồi cổng thuế tại thời điểm tra) |
| `portalReturned` | `sellerTaxpayer`, `buyerTaxpayer` (`taxCode`, `activityStatus`, `name`, `address`, `present`, `statusMessage`) | Tình trạng đăng ký & hoạt động MST từ dữ liệu cơ quan thuế | **Có** |
| `portalReturned` | `digitalSignatures` (`available`, `seller`, `buyer`, `crlStatusText`, `crlValid`) | Thông tin chứng thư & kiểm tra chữ ký số do cổng thuế hiển thị (nếu có) | **Có** khi `available: true`; vắng mặt với XML chưa ký |

---

## 3. Mẫu JSON đầu ra

```json
{
  "schemaVersion": "1.0",
  "connector": {
    "name": "SmartBill Connector",
    "version": "0.1.0",
    "captureMethod": "passive_dom_read"
  },
  "capturedAt": "2026-11-29T00:00:00.000Z",
  "fingerprint": "068096003702|C26MYY|00004570|...",
  "page": {
    "url": "https://hoadondientu.gdt.gov.vn/",
    "title": "Tra cứu hóa đơn",
    "resultHeading": "KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN",
    "verificationTimestampText": "29/11/2026 00:00:00"
  },
  "xmlSupplied": {
    "source": "user_xml_echoed_by_portal_ui",
    "verifiedByPortalResponse": false,
    "sellerTaxCode": "068096003702",
    "invoiceTemplateName": "Hóa đơn bán hàng",
    "invoiceSymbol": "C26MYY",
    "invoiceNumber": "00004570",
    "totalAmountText": "216.144"
  },
  "portalReturned": {
    "source": "tax_portal_validate_xml_dom",
    "verifiedByPortalResponse": true,
    "issueDateText": "04/11/2026",
    "signDateText": null,
    "issuanceAndCodeStatus": "...",
    "sellerTaxpayer": {
      "taxCode": "068096003702",
      "activityStatus": "NNT đang hoạt động",
      "name": "...",
      "address": "..."
    },
    "buyerTaxpayer": {
      "present": false,
      "statusMessage": "Không có thông tin người mua",
      "taxCode": null,
      "activityStatus": null,
      "name": null,
      "address": null
    },
    "digitalSignatures": {
      "available": false,
      "seller": null,
      "buyer": null,
      "crlStatusText": null,
      "crlValid": null
    }
  },
  "warnings": [
    "..."
  ]
}
```

---

## 4. Tuân thủ giới hạn sử dụng & bảo mật

- **Quyền tối thiểu**: Chỉ khai báo `"storage"` trong `manifest.json` và giới hạn `content_scripts` đúng origin `https://hoadondientu.gdt.gov.vn/*`. Không xin quyền `cookies`, `webRequest`, `downloads`, `history` hay `<all_urls>`.
- **Cô lập theo từng tab và cửa sổ (`tabId`)**: Mỗi kết quả và huy hiệu thanh công cụ (`OK`) được lưu riêng theo khóa `tabResult:<tabId>`. Popup luôn đọc trực tiếp từ tab đang hoạt động trong cửa sổ hiện tại (`tabs.query({ active: true, currentWindow: true })`), không dùng khóa dùng chung giữa các tab/cửa sổ và tự dọn dữ liệu khi tab đóng hoặc điều hướng sang trang khác.
- **Không vượt kiểm soát truy cập**: Không giải hoặc tự điền CAPTCHA, không gọi lại hoặc phát lại API `validate-xml` bị HTTP 403, không đọc hoặc xuất cookie/token phiên của cổng thuế.
- **Chỉ đọc thụ động (Read-only DOM)**: Dùng `MutationObserver` đọc khung kết quả sau khi **chính người dùng** thao tác hợp lệ trên trình duyệt.

---

## 5. Độ tin cậy, giới hạn & tính khả thi tích hợp với SmartBill

- **Phụ thuộc cấu trúc DOM**: Parser dựa vào các tiêu đề và nhãn tiếng Việt hiện tại của cổng thuế. Nếu cổng thuế thay đổi giao diện React/HTML, parser cần cập nhật tương ứng.
- **Tin cậy ở phía client**: Dữ liệu đọc từ DOM trình duyệt không có chữ ký xác thực từ cổng thuế gửi trực tiếp tới backend SmartBill; người dùng vẫn phải xem là tài liệu tham khảo/đối chiếu hỗ trợ. Nếu tích hợp vào SmartBill ở giai đoạn sau, nên coi đây là **bằng chứng hỗ trợ nhập tay** (gắn cờ nguồn `extension_dom` hoặc yêu cầu ảnh/PDF đối chiếu kèm theo nếu cần), không tự động coi là kết quả API backend chính thức.
- **Khác biệt giữa hóa đơn máy tính tiền và hóa đơn GTGT chuẩn**: Hóa đơn máy tính tiền mẫu không có khối chữ ký số hoặc thông tin MST người mua; hóa đơn GTGT chuẩn có chữ ký số dự kiến sẽ hiển thị thêm khối `THÔNG TIN CHỮ KÝ SỐ TRÊN HÓA ĐƠN` (`digitalSignatures.available = true`) và cần kiểm thử trực tiếp trên Firefox với một tệp XML GTGT chuẩn có chữ ký số.
- **Tính khả thi tích hợp**: Cao cho quy trình "human-in-the-loop" (thay thế việc in PDF bị trang trắng hoặc copy/paste thủ công): bước tiếp theo có thể là thêm nút xuất/nhập JSON vào quy trình ghi nhận thủ công trong SmartBill mà vẫn không gửi request tự động tới cổng thuế.
