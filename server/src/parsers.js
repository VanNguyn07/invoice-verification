import * as cheerio from 'cheerio'; // cheerio to parse HTML
import { AppError } from './validation.js';
const normalize = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// phân tích thông tin MST
export function parseCompany(html, taxCode) {
  const $ = cheerio.load(html);
  $('script,style,noscript').remove();
  const pageText = normalize($('body').text());
  if (
    pageText.includes('vui long nhap dung ma xac nhan') ||
    pageText.includes('ma xac nhan khong dung')
  ) {
    return {
      outcome: 'CAPTCHA_REJECTED',
      message:
        'Cổng thuế báo không chấp nhận mã xác nhận. Chưa xác định được do mã nhập không khớp, CAPTCHA hết hiệu lực hay phiên phía cổng thay đổi. Chưa có kết quả tra cứu MST. Hãy lấy CAPTCHA mới, nhập đúng chữ hoa/chữ thường theo ảnh rồi gửi lại một lần.',
    };
  }
  let recognizedTable = false;
  for (const table of $('table').toArray()) {
    const rows = $(table).find('tr').toArray();
    const headerIndex = rows.findIndex((row) => {
      const texts = $(row)
        .children('th,td')
        .toArray()
        .map((cell) => normalize($(cell).text()));
      return (
        texts.some((t) => t === 'mst' || t === 'ma so thue') &&
        texts.some((t) => t.includes('ten nguoi nop thue'))
      );
    });
    if (headerIndex < 0) continue;
    recognizedTable = true;
    const headers = $(rows[headerIndex])
      .children('th,td')
      .toArray()
      .map((c) => normalize($(c).text()));
    const col = (key) => headers.findIndex((h) => h.includes(key));
    const mstIndex = headers.findIndex((h) => h === 'mst' || h === 'ma so thue');
    for (const row of rows.slice(headerIndex + 1)) {
      const cells = $(row)
        .children('td')
        .toArray()
        .map((c) => $(c).text().replace(/\s+/g, ' ').trim());
      // Chỉ khớp chính xác, không lấy dòng đầu hoặc chi nhánh có cùng tiền tố.
      if (cells[mstIndex] !== taxCode) continue;
      return {
        outcome: 'FOUND',
        message: 'Tìm thấy dòng có MST khớp chính xác.',
        company: {
          taxCode: cells[mstIndex],
          name: cells[col('ten nguoi nop thue')] || null,
          address: cells[col('dia chi')] || null,
          taxAuthority: cells[col('co quan thue')] || null,
          taxStatus: cells[col('trang thai')] || null,
        },
      };
    }
  }
  if (
    recognizedTable ||
    /khong (tim thay|co) (thong tin|ket qua)|khong tim thay nguoi nop thue/.test(pageText)
  ) {
    return {
      outcome: 'NOT_FOUND',
      message: 'Không tìm thấy dòng MST khớp chính xác trong phản hồi.',
    };
  }
  return {
    outcome: 'UNRECOGNIZED_RESPONSE',
    message:
      'HTML chưa nhận diện được (có thể trang chặn, trang lỗi hoặc cổng đổi cấu trúc). Không kết luận MST không tồn tại.',
    excerpt: $('body').text().replace(/\s+/g, ' ').trim().slice(0, 900),
  };
}
// logic diễn giải phản hồi của cổng thuế về hóa đơn điện tử
export function interpretInvoice(data) {
  if (
    data === null ||
    (typeof data === 'string' && !data.trim()) ||
    (Array.isArray(data) && !data.length)
  ) {
    return {
      outcome: 'EMPTY_RESPONSE',
      message:
        'Cổng trả dữ liệu trống. Cần đối chiếu với giao diện cổng; chưa kết luận hóa đơn giả.',
      raw: data,
    };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new AppError(
      'Cổng trả dữ liệu không đúng cấu trúc JSON đã quan sát.',
      'UNRECOGNIZED_RESPONSE',
      502,
    );
  const observed = Number(data.tthai) === 1 && Number(data.ttxly) === 5;
  return {
    outcome: observed ? 'OBSERVED_STATUS_MATCH' : 'REVIEW_RESPONSE',
    message: observed
      ? 'Mã tthai=1 và ttxly=5 giống mẫu tra cứu thành công bạn đã quan sát. Trong mẫu đó, giao diện cổng báo tồn tại hóa đơn khớp và đã cấp mã. Đây là ánh xạ thực nghiệm, chưa phải hợp đồng API được tài liệu hóa.'
      : 'Đã nhận JSON. Mã trạng thái chưa được xác nhận trong bản thử, cần đối chiếu với giao diện cổng.',
    detailsAvailable: ['nbmst', 'nbten', 'shdon', 'tgtttbso'].some(
      (k) => data[k] !== null && data[k] !== undefined,
    ),
    statusCodes: {
      tthai: data.tthai ?? null,
      ttxly: data.ttxly ?? null,
      bhphap: data.bhphap ?? null,
    },
    raw: data,
  };
}
