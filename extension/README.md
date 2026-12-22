# SmartBill Connector (Firefox MV3)

Extension trình duyệt Firefox (Manifest V3) độc lập nằm trong thư mục `extension/`. Mục tiêu là hỗ trợ người dùng đọc thụ động kết quả **kiểm tra hóa đơn XML** đang hiển thị trên cổng chính thức `https://hoadondientu.gdt.gov.vn/` (khi thao tác thủ công trên trình duyệt thành công nhưng backend gọi thẳng bị HTTP 403 hoặc in PDF từ trình duyệt bị trang trắng), xuất JSON có cấu trúc và đồng bộ trực tiếp về hồ sơ **SmartBill** thông qua phiên gắn kết ngắn hạn.

---

## 1. Cài đặt tạm thời và kiểm thử trên Firefox

1. Mở Firefox (khuyến nghị Firefox 109 trở lên).
2. Truy cập `about:debugging#/runtime/this-firefox`.
3. Chọn **Load Temporary Add-on…** (Tải tiện ích tạm thời…).
4. Chọn tệp `extension/manifest.json`.
5. **Cách 1 (Khởi tạo từ SmartBill — khuyến nghị):** Trong tab **Cổng thuế** của Workspace, bấm **Kiểm tra trên Cổng thuế**. `bridge.js` chuyển phiên một lần (`sessionId`, `token`, `expectedIdentity`) tới `background.js`, mở tab `https://hoadondientu.gdt.gov.vn/` gắn riêng cho `tabId` đó. Ngay khi bạn tải `.xml` và nhập CAPTCHA thành công trên Cổng thuế, extension tự động gửi kết quả DOM về `POST /api/connector/submissions`, xóa token một lần và giữ nguyên cô lập giữa các tab/cửa sổ khác nhau.
6. **Cách 2 (Độc lập):** Mở `https://hoadondientu.gdt.gov.vn/`, thực hiện kiểm tra XML thủ công (tải tệp `.xml`, tự đọc và nhập CAPTCHA). Khi khung **KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN** xuất hiện trên trang, biểu tượng **SmartBill Connector** trên thanh công cụ sẽ hiện huy hiệu `OK`.
7. Nhấn vào biểu tượng **SmartBill Connector** để xem trạng thái đồng bộ SmartBill (nếu có), **Dữ liệu do Cổng thuế trả về** (`portalReturned`), **Dữ liệu từ tệp XML đã tải lên** (`xmlSupplied`), các cảnh báo phạm vi/độ tin cậy (`warnings`), và nút **Xuất JSON** / **Sao chép JSON**.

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

- **Quyền tối thiểu**: Chỉ khai báo `"storage"` trong `manifest.json` và giới hạn `content_scripts` cho `https://hoadondientu.gdt.gov.vn/*` (`parser.js`, `content.js`) và `http://localhost/*`, `http://127.0.0.1/*` (`bridge.js`). Không xin quyền `cookies`, `webRequest`, `downloads`, `history` hay `<all_urls>`.
- **Cô lập theo từng tab và cửa sổ (`tabId`)**: Kết quả (`tabResult:<tabId>`), phiên kết nối SmartBill (`tabSession:<tabId>`) và trạng thái đồng bộ (`tabTransfer:<tabId>`) luôn gắn riêng theo `tabId`. Popup chỉ đọc từ tab đang hoạt động trong cửa sổ hiện tại (`tabs.query({ active: true, currentWindow: true })`).
- **Không vượt kiểm soát truy cập**: Không giải hoặc tự điền CAPTCHA, không gọi lại hoặc phát lại API `validate-xml` bị HTTP 403, không đọc hoặc xuất cookie/token phiên của cổng thuế.
- **Chỉ đọc thụ động (Read-only DOM)**: Dùng `MutationObserver` đọc khung kết quả sau khi **chính người dùng** thao tác hợp lệ trên trình duyệt.

---

## 5. Độ tin cậy, giới hạn & kiểm thử

- **Phụ thuộc cấu trúc DOM**: Parser dựa vào các tiêu đề và nhãn tiếng Việt hiện tại của cổng thuế. Nếu cổng thuế thay đổi giao diện React/HTML, parser cần cập nhật tương ứng.
- **Tin cậy ở phía client**: Backend SmartBill ghi nhận kết quả Connector với `method: 'extension_dom'`, `provenance: 'browser_assisted_dom'`, `authenticatedApi: false` và kiểm tra khớp định danh hóa đơn + token một lần TTL 15 phút + chống replay.
- **Chạy kiểm thử extension**: `node --test extension/test/parser.test.mjs`.


## Cập nhật thông báo thất bại

Connector đọc thụ động các thông báo đang hiển thị (alert/toast/modal), gồm “Không tồn tại hóa đơn”, CAPTCHA không hợp lệ, lỗi kết nối và chưa có kết quả. Thông báo không có bảng định danh phải gửi kèm session ID và hash XML từ phiên đang gắn với tab; backend vẫn kiểm tra phiên bản XML, hạn phiên và chống replay. Kết quả lỗi hoàn tất phiên một lần; người dùng tạo phiên mới để thử lại và tự nhập CAPTCHA trên Cổng thuế. Lỗi truyền về SmartBill được giữ riêng dưới mã NETWORK_ERROR trong trạng thái đồng bộ và giữ token để thử gửi lại.

Xác minh mật mã XML được thực hiện độc lập ở máy chủ SmartBill; chữ ký hiển thị trên Cổng thuế chỉ là bằng chứng DOM. Xem [phạm vi và kiểm thử](../docs/VERIFICATION-IMPROVEMENTS.md).
