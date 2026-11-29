/**
 * Zero-dependency synthetic PDF 1.4 fixture builder with Vietnamese Unicode ToUnicode CMap support
 * and optional JPEG image XObject embedding. Uses sanitized test data only (no real PII).
 */
const SAFE_BYTE_POOL = [
  ...Array.from({ length: 126 - 33 + 1 }, (_, i) => 33 + i),
  ...Array.from({ length: 172 - 161 + 1 }, (_, i) => 161 + i),
  ...Array.from({ length: 255 - 174 + 1 }, (_, i) => 174 + i),
];

export function buildSyntheticPdf({
  items = [],
  jpegImage = null, // { buffer, width, height, x, y, drawWidth, drawHeight }
  pageWidth = 595,
  pageHeight = 842,
}) {
  const uniqueChars = [...new Set(items.map((it) => it.text || '').join(''))].filter((c) => c !== ' ');
  if (uniqueChars.length > SAFE_BYTE_POOL.length) {
    throw new Error('Too many unique characters for single-byte synthetic font.');
  }
  const charToByte = new Map([
    [' ', 32],
    ...uniqueChars.map((ch, idx) => [ch, SAFE_BYTE_POOL[idx]]),
  ]);

  const bfchar = [...charToByte.entries()]
    .map(
      ([ch, code]) =>
        `<${code.toString(16).padStart(2, '0')}> <${ch.charCodeAt(0).toString(16).padStart(4, '0')}>`,
    )
    .join('\n');

  const cmap =
    `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n` +
    `/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n` +
    `/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n` +
    `${charToByte.size} beginbfchar\n${bfchar}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;

  const encodeHex = (s) =>
    `<${[...String(s || '')].map((ch) => (charToByte.get(ch) ?? 32).toString(16).padStart(2, '0')).join('')}>`;

  const textOps = items
    .map((it) => {
      const size = it.size || 10;
      return `BT /F1 ${size} Tf 1 0 0 1 ${it.x} ${it.y} Tm ${encodeHex(it.text)} Tj ET`;
    })
    .join('\n');

  const imgOps = jpegImage
    ? `\nq ${jpegImage.drawWidth} 0 0 ${jpegImage.drawHeight} ${jpegImage.x} ${jpegImage.y} cm /Im1 Do Q\n`
    : '';
  const contentStream = `${textOps}${imgOps}\n`;

  const widths = `[${Array.from({ length: 256 }, () => 500).join(' ')}]`;
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  // Reserve IDs: 1=Catalog, 2=Pages, 3=Page, 4=Font, 5=ToUnicode, 6=Content, (optional 7=Image)
  const catalogId = addObj(''); // 1
  const pagesId = addObj(''); // 2
  const pageId = addObj(''); // 3
  const fontId = addObj(
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 0 /LastChar 255 /Widths ${widths} /ToUnicode 5 0 R >>`,
  ); // 4
  addObj(`<< /Length ${Buffer.byteLength(cmap, 'ascii')} >>\nstream\n${cmap}endstream`); // 5
  const contentId = addObj(
    `<< /Length ${Buffer.byteLength(contentStream, 'ascii')} >>\nstream\n${contentStream}endstream`,
  ); // 6

  let xObjectRef = '';
  if (jpegImage) {
    const imgHeader = `<< /Type /XObject /Subtype /Image /Width ${jpegImage.width} /Height ${jpegImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegImage.buffer.length} >>\nstream\n`;
    const imgBuf = Buffer.concat([
      Buffer.from(imgHeader, 'ascii'),
      jpegImage.buffer,
      Buffer.from('\nendstream', 'ascii'),
    ]);
    const imgId = addObj(imgBuf);
    xObjectRef = `/XObject << /Im1 ${imgId} 0 R >>`;
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`;
  objects[pageId - 1] =
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontId} 0 R >> ${xObjectRef} >> /Contents ${contentId} 0 R >>`;

  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let cursor = chunks[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(cursor);
    const prefix = Buffer.from(`${i + 1} 0 obj\n`, 'ascii');
    const body = Buffer.isBuffer(objects[i]) ? objects[i] : Buffer.from(objects[i], 'ascii');
    const suffix = Buffer.from('\nendobj\n', 'ascii');
    chunks.push(prefix, body, suffix);
    cursor += prefix.length + body.length + suffix.length;
  }
  const xrefPos = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'ascii'));
  return Buffer.concat(chunks);
}

/**
 * Sanitized VAT invoice fixture (KKKNT, 6-column table, e-invoice provider MST in footer).
 */
export function createViettelKkkntPdfAndXml() {
  const pdf = buildSyntheticPdf({
    items: [
      { text: 'CÔNG TY TNHH NÔNG SẢN MẪU A', x: 35, y: 780 },
      { text: 'Mã số thuế: 0109990001', x: 35, y: 764 },
      { text: 'Địa chỉ: Khu công nghiệp Mẫu, TP Hà Nội', x: 35, y: 748 },
      { text: 'Ký hiệu: 1C26TMA', x: 430, y: 764 },
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 190, y: 724 },
      { text: 'Số: 28', x: 430, y: 724 },
      { text: 'Ngày 06 tháng 08 năm 2026', x: 205, y: 704 },
      { text: 'Họ tên người mua hàng:', x: 35, y: 678 },
      { text: 'Tên đơn vị: CÔNG TY TNHH THƯƠNG MẠI MẪU B', x: 35, y: 662 },
      { text: 'Mã số thuế: 0109990002', x: 35, y: 646 },
      { text: 'Địa chỉ: Quận Cầu Giấy, TP Hà Nội', x: 35, y: 630 },
      { text: 'Hình thức thanh toán: TM/CK', x: 35, y: 614 },
      { text: 'Số tài khoản:', x: 240, y: 614 },
      { text: 'STT', x: 38, y: 584 },
      { text: 'Tên hàng hóa, dịch vụ', x: 75, y: 584 },
      { text: 'Đơn vị tính', x: 240, y: 584 },
      { text: 'Số lượng', x: 320, y: 584 },
      { text: 'Đơn giá', x: 395, y: 584 },
      { text: 'Thành tiền', x: 475, y: 584 },
      { text: '1  2  3  4  5  6 = 4 x 5', x: 40, y: 568 },
      { text: '1', x: 42, y: 546 },
      { text: 'Hàng hóa nông sản mẫu', x: 75, y: 546 },
      { text: 'KG', x: 255, y: 546 },
      { text: '43.357', x: 325, y: 546 },
      { text: '98.000', x: 398, y: 546 },
      { text: '4.248.986.000', x: 475, y: 546 },
      { text: 'Cộng tiền hàng: 4.248.986.000', x: 35, y: 506 },
      { text: 'Thuế suất GTGT: KKKNT', x: 35, y: 488 },
      { text: 'Tiền thuế GTGT: .....\\....', x: 250, y: 488 },
      { text: 'Tổng cộng tiền thanh toán: 4.248.986.000', x: 35, y: 470 },
      { text: 'Đơn vị cung cấp dịch vụ Hóa đơn điện tử: Nhà cung cấp Mẫu, MST: 0100109106', x: 35, y: 80 },
    ],
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <THDon>HÓA ĐƠN GIÁ TRỊ GIA TĂNG</THDon>
      <KHMSHDon>1</KHMSHDon>
      <KHHDon>C26TMA</KHHDon>
      <SHDon>00000028</SHDon>
      <NLap>2026-08-06</NLap>
      <DVTTe>VND</DVTTe>
      <HTTToan>TM/CK</HTTToan>
    </TTChung>
    <NDHDon>
      <NBan>
        <MST>0109990001</MST>
        <Ten>CÔNG TY TNHH NÔNG SẢN MẪU A</Ten>
        <DChi>Khu công nghiệp Mẫu, TP Hà Nội</DChi>
      </NBan>
      <NMua>
        <MST>0109990002</MST>
        <Ten>CÔNG TY TNHH THƯƠNG MẠI MẪU B</Ten>
        <DChi>Quận Cầu Giấy, TP Hà Nội</DChi>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <THHDVu>Hàng hóa nông sản mẫu</THHDVu>
          <DVTinh>KG</DVTinh>
          <SLuong>43357</SLuong>
          <DGia>98000</DGia>
          <ThTien>4248986000</ThTien>
          <TSuat>KKKNT</TSuat>
          <TThue>0</TThue>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>4248986000</TgTCThue>
        <TgTThue>0</TgTThue>
        <TgTTTBSo>4248986000</TgTTTBSo>
        <TgTTTBChu>Bốn tỷ hai trăm bốn mươi tám triệu chín trăm tám mươi sáu nghìn đồng</TgTTTBChu>
      </TToan>
    </NDHDon>
  </DLHDon>
  <DSCKS><NBan><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></NBan></DSCKS>
</HDon>`;

  return { pdf, xml };
}

/**
 * Sanitized Bkav bilingual PDF fixture with spaced seller tax code,
 * bare "Đơn vị (Company name):" buyer row, and staggered 5-Y header rows.
 */
export function createBkavBilingualPdf() {
  return buildSyntheticPdf({
    items: [
      { text: 'Mẫu số - Ký hiệu (Serial No.): 1C26TMK', x: 360, y: 795 },
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 156, y: 788 },
      { text: 'Số (Invoice No.): 00017092', x: 360, y: 782 },
      { text: 'Ngày (day) 29 tháng (month) 11 năm (year) 2026', x: 156, y: 753 },
      { text: 'Đơn vị bán (Seller): CÔNG TY TNHH MẪU F', x: 35, y: 700 },
      { text: 'Mã số thuế (Tax Code): 0 1 0 9 9 9 0 0 0 6', x: 35, y: 685 },
      { text: 'Địa chỉ (Address): Cụm công nghiệp Mẫu, Tỉnh Đắk Lắk', x: 35, y: 670 },
      { text: 'Người mua (Buyer):   CCCD (Citizen ID No.):', x: 35, y: 627 },
      { text: 'Đơn vị (Company name): CÔNG TY TNHH KHÁCH MẪU G', x: 35, y: 612 },
      { text: 'Mã số thuế (Tax Code): 0109990007', x: 35, y: 597 },
      { text: 'Địa chỉ (Address): Xã Mẫu B, Tỉnh Đắk Lắk', x: 35, y: 582 },
      { text: 'Hình thức thanh toán (Payment method): Chuyển khoản/Cấn trừ', x: 35, y: 567 },
      { text: 'Đơn vị', x: 290, y: 531 },
      { text: 'STT', x: 37, y: 525 },
      { text: 'Tên hàng hóa, dịch vụ', x: 119, y: 525 },
      { text: 'Số lượng', x: 338, y: 525 },
      { text: 'Đơn giá', x: 414, y: 525 },
      { text: 'Thành tiền', x: 495, y: 525 },
      { text: 'tính', x: 297, y: 519 },
      { text: '(Unit)', x: 295, y: 507 },
      { text: '1  2  3  4  5  6 = 4 x 5', x: 44, y: 487 },
      { text: '1', x: 44, y: 468 },
      { text: 'Nông sản mẫu loại I', x: 68, y: 468 },
      { text: 'Kg', x: 300, y: 468 },
      { text: '32.485', x: 346, y: 468 },
      { text: '74.500', x: 443, y: 468 },
      { text: '2.420.132.500', x: 502, y: 468 },
      { text: 'Cộng tiền hàng (Sub total): 2.420.132.500', x: 356, y: 270 },
      { text: 'Thuế suất GTGT (Tax rate): KKKNT   Tiền thuế GTGT (VAT amount): \\', x: 35, y: 248 },
      { text: 'Tổng cộng tiền thanh toán (Total payment): 2.420.132.500', x: 286, y: 226 },
    ],
  });
}

/**
 * Sanitized Viettel bilingual PDF fixture with multi-label payment row,
 * "a b c (1) (2) (3) = (1) x (2)" annotation row, and left-aligned description.
 */
export function createViettelBilingualAnnotationPdf() {
  return buildSyntheticPdf({
    items: [
      { text: 'Ký hiệu (Serial): 1C26TAV', x: 414, y: 786 },
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 184, y: 776 },
      { text: 'Số (No.): 100', x: 414, y: 770 },
      { text: 'Ngày (date) 25 tháng (month) 11 năm (year) 2026', x: 193, y: 715 },
      { text: 'Đơn vị bán hàng (Seller): CÔNG TY TNHH MẪU H', x: 26, y: 698 },
      { text: 'Mã số thuế (Tax code): 0109990008', x: 26, y: 681 },
      { text: 'Địa chỉ (Address): Huyện Mẫu, Tỉnh Đắk Lắk', x: 26, y: 665 },
      { text: "Họ tên người mua hàng (Customer's name):", x: 26, y: 614 },
      { text: "Tên đơn vị (Company's name): CÔNG TY TNHH KHÁCH MẪU G", x: 26, y: 598 },
      { text: 'Mã số thuế (Tax code): 0109990007', x: 26, y: 581 },
      { text: 'Mã đơn vị quan hệ ngân sách (Budget Unit Code):   Hình thức thanh toán (Payment method): TM/CK', x: 26, y: 565 },
      { text: 'Địa chỉ (Address): Xã Mẫu B, Tỉnh Đắk Lắk', x: 26, y: 548 },
      { text: 'STT', x: 22, y: 498 },
      { text: 'Tên hàng hóa, dịch vụ', x: 126, y: 498 },
      { text: 'Đơn vị tính', x: 299, y: 498 },
      { text: 'Số lượng', x: 354, y: 498 },
      { text: 'Đơn giá', x: 417, y: 498 },
      { text: 'Thành tiền', x: 489, y: 498 },
      { text: '(No.)', x: 21, y: 485 },
      { text: '(Description)', x: 145, y: 485 },
      { text: '(Unit)', x: 310, y: 485 },
      { text: 'a', x: 28, y: 467 },
      { text: 'b', x: 166, y: 467 },
      { text: 'c', x: 319, y: 467 },
      { text: '(1)', x: 366, y: 467 },
      { text: '(2)', x: 427, y: 467 },
      { text: '(3) = (1) x (2)', x: 485, y: 467 },
      { text: '1', x: 28, y: 450 },
      { text: 'Cà phê sơ chế mẫu', x: 47, y: 450 },
      { text: 'Kg', x: 315, y: 450 },
      { text: '5.312,5', x: 365, y: 450 },
      { text: '80.000', x: 442, y: 450 },
      { text: '425.000.000', x: 501, y: 450 },
      { text: 'Cộng tiền hàng (Total amount): 425.000.000', x: 349, y: 328 },
      { text: 'Thuế suất GTGT (VAT rate): KKKNT   Tiền thuế GTGT (VAT amount): 0', x: 84, y: 310 },
      { text: 'TỔNG CỘNG TIỀN THANH TOÁN (Total payment): 425.000.000', x: 261, y: 293 },
    ],
  });
}

/**
 * Sanitized bilingual 5% VAT invoice fixture with decimal quantity.
 */
export function createBilingualVatPdf() {
  return buildSyntheticPdf({
    items: [
      { text: 'Ký hiệu (Serial): 1C25TMB', x: 400, y: 780 },
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 190, y: 760 },
      { text: 'Số (No.): 6', x: 400, y: 760 },
      { text: 'Ngày (date) 20 tháng (month) 09 năm (year) 2025', x: 160, y: 740 },
      { text: 'Đơn vị bán hàng (Issued): CÔNG TY TNHH NÔNG SẢN MẪU C', x: 35, y: 712 },
      { text: 'Mã số thuế (Tax code): 0109990003', x: 35, y: 696 },
      { text: 'Địa chỉ (Address): Số 24 Đường Mẫu, TP Đà Nẵng', x: 35, y: 680 },
      { text: 'Họ tên người mua hàng (Buyer name):', x: 35, y: 652 },
      { text: 'Tên đơn vị (Company name): CÔNG TY TNHH THƯƠNG MẠI MẪU B', x: 35, y: 636 },
      { text: 'Mã số thuế (Tax code): 0109990002', x: 35, y: 620 },
      { text: 'Địa chỉ (Address): Quận Cầu Giấy, TP Hà Nội', x: 35, y: 604 },
      { text: 'Hình thức thanh toán (Payment method): CK', x: 35, y: 588 },
      { text: 'STT', x: 38, y: 560 },
      { text: 'Tên hàng hóa, dịch vụ', x: 75, y: 560 },
      { text: 'ĐVT', x: 245, y: 560 },
      { text: 'Số lượng', x: 315, y: 560 },
      { text: 'Đơn giá', x: 395, y: 560 },
      { text: 'Thành tiền', x: 475, y: 560 },
      { text: '1', x: 42, y: 534 },
      { text: 'Nông sản sơ chế mẫu', x: 75, y: 534 },
      { text: 'KG', x: 248, y: 534 },
      { text: '10.046,61', x: 318, y: 534 },
      { text: '118.000', x: 398, y: 534 },
      { text: '1.185.499.980', x: 475, y: 534 },
      { text: 'Cộng tiền hàng (Total amount): 1.185.499.980', x: 35, y: 494 },
      { text: 'Thuế suất GTGT (VAT rate): 5%', x: 35, y: 476 },
      { text: 'Tiền thuế GTGT (VAT Amount): 59.274.999', x: 250, y: 476 },
      { text: 'Tổng cộng tiền thanh toán (Total payment): 1.244.774.979', x: 35, y: 458 },
    ],
  });
}

/**
 * Sanitized VAT invoice fixture with combined single-span column header ("Đơn vị tính Số lượng").
 */
export function createMisaCombinedHeaderVatPdf() {
  return buildSyntheticPdf({
    items: [
      { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 160, y: 780 },
      { text: 'Ký hiệu: 1C26TMC', x: 430, y: 780 },
      { text: 'Số: 00002924', x: 430, y: 762 },
      { text: 'Ngày 17 tháng 10 năm 2026', x: 200, y: 744 },
      { text: 'Mã CQT: 00142E86968AE749FE8414B2F8E08637A7', x: 200, y: 728 },
      { text: 'Đơn vị bán hàng: CÔNG TY TNHH DỊCH VỤ MẪU D', x: 35, y: 702 },
      { text: 'Mã số thuế: 0109990004', x: 35, y: 686 },
      { text: 'Địa chỉ: Phường Mẫu, Tỉnh Lâm Đồng', x: 35, y: 670 },
      { text: 'Tên đơn vị: CÔNG TY TNHH THƯƠNG MẠI MẪU B', x: 35, y: 644 },
      { text: 'Mã số thuế: 0109990002', x: 35, y: 628 },
      { text: 'Địa chỉ: Quận Cầu Giấy, TP Hà Nội', x: 35, y: 612 },
      { text: 'Hình thức thanh toán: TM/CK', x: 35, y: 596 },
      { text: 'STT', x: 59, y: 498 },
      { text: 'Tên hàng hóa, dịch vụ', x: 138, y: 498 },
      { text: 'Đơn vị tính Số lượng', x: 297, y: 498 },
      { text: 'Đơn giá', x: 416, y: 498 },
      { text: 'Thành tiền', x: 481, y: 498 },
      { text: 'A   B   C   1   2   3=1x2', x: 65, y: 481 },
      { text: '1', x: 67, y: 464 },
      { text: 'Vật tư nông nghiệp mẫu', x: 87, y: 464 },
      { text: 'kg', x: 296, y: 464 },
      { text: '10.000,00', x: 358, y: 464 },
      { text: '6.971,43', x: 431, y: 464 },
      { text: '69.714.286', x: 498, y: 464 },
      { text: 'Cộng tiền hàng: 69.714.286', x: 35, y: 424 },
      { text: 'Thuế suất GTGT: 5 %', x: 35, y: 406 },
      { text: 'Tiền thuế GTGT: 3.485.714', x: 220, y: 406 },
      { text: 'Tổng tiền thanh toán: 73.200.000', x: 35, y: 388 },
    ],
  });
}

/**
 * Sanitized POS Sales invoice fixture (2C26MYY, 12-digit CCCD, wrapped multi-line header, 7-col discount table)
 * paired with matching synthetic XML.
 */
export function createMisaPosSalesPdfAndXml() {
  const pdf = buildSyntheticPdf({
    items: [
      { text: 'HỘ KINH DOANH MẪU E', x: 33, y: 801 },
      { text: 'Căn cước công dân : 001099000123', x: 33, y: 786 },
      { text: 'Địa chỉ : Khu đô thị Mẫu, TP Hà Nội', x: 33, y: 768 },
      { text: 'HÓA ĐƠN BÁN HÀNG', x: 200, y: 714 },
      { text: 'Ký hiệu : 2C26MYY', x: 33, y: 714 },
      { text: 'Ngày 01 tháng 11 năm 2026  Số : 00069670', x: 180, y: 697 },
      { text: 'Mã CQT : M2-26-TEST1-00000069702', x: 180, y: 680 },
      { text: 'Tên đơn vị :', x: 33, y: 661 },
      { text: 'MST/CCCD chủ hộ :', x: 33, y: 644 },
      { text: 'Địa chỉ :', x: 33, y: 627 },
      { text: 'Họ và tên người mua hàng : Bán cho người tiêu dùng', x: 33, y: 610 },
      { text: 'Hình thức thanh toán : TM/CK', x: 33, y: 575 },
      { text: 'Đơn giá trước', x: 300, y: 557 },
      { text: 'STT', x: 35, y: 550 },
      { text: 'Tên hàng hóa, dịch vụ', x: 66, y: 550 },
      { text: 'Đơn vị tính', x: 186, y: 550 },
      { text: 'Số lượng', x: 252, y: 550 },
      { text: 'Tiền chiết khấu', x: 355, y: 550 },
      { text: 'Thành tiền đã trừ chiết khấu', x: 455, y: 550 },
      { text: 'chiết khấu', x: 305, y: 544 },
      { text: '1', x: 40, y: 526 },
      { text: 'Sản phẩm tiêu dùng mẫu', x: 66, y: 526 },
      { text: 'Cái', x: 192, y: 526 },
      { text: '10', x: 266, y: 526 },
      { text: '7.000,00', x: 315, y: 526 },
      { text: '0,00', x: 402, y: 526 },
      { text: '70.000,00', x: 515, y: 526 },
      { text: 'Cộng tiền bán hàng hóa, dịch vụ : 70.000,00', x: 33, y: 354 },
      { text: 'Phát hành bởi phần mềm Hóa đơn Mẫu - MST 0101243150', x: 33, y: 32 },
    ],
  });

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <PBan>2.1.0</PBan>
      <THDon>Hóa đơn bán hàng</THDon>
      <KHMSHDon>2</KHMSHDon>
      <KHHDon>C26MYY</KHHDon>
      <SHDon>00069670</SHDon>
      <NLap>2026-11-01</NLap>
      <DVTTe>VND</DVTTe>
      <HTTToan>TM/CK</HTTToan>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>HỘ KINH DOANH MẪU E</Ten>
        <MST>001099000123</MST>
        <DChi>Khu đô thị Mẫu, TP Hà Nội</DChi>
      </NBan>
      <NMua>
        <HVTNMHang>Bán cho người tiêu dùng</HVTNMHang>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <STT>1</STT>
          <THHDVu>Sản phẩm tiêu dùng mẫu</THHDVu>
          <DVTinh>Cái</DVTinh>
          <SLuong>10.000000</SLuong>
          <DGia>7000.000000</DGia>
          <STCKhau>0.000000</STCKhau>
          <ThTien>70000.000000</ThTien>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TTCKTMai>0.000000</TTCKTMai>
        <TgTTTBSo>70000.000000</TgTTTBSo>
        <TgTTTBChu>Bảy mươi nghìn đồng chẵn.</TgTTTBChu>
      </TToan>
    </NDHDon>
  </DLHDon>
  <MCCQT>M2-26-TEST1-00000069702</MCCQT>
</HDon>`;

  return { pdf, xml };
}
