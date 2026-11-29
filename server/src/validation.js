// Kiểm tra đầu vào của bộ kết nối nguồn
export class AppError extends Error {
  constructor(message, code = 'INVALID_INPUT', status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const string = (value) => (typeof value === 'string' ? value.trim() : '');
export function validateInput(kind, body) {
  // check MST / CCCD
  const taxCode = string(body.taxCode);
  if (!/^(?:\d{10}(?:-?\d{3})?|\d{12})$/.test(taxCode))
    throw new AppError(
      'MST/CCCD phải có 10, 12 hoặc 13 chữ số (có thể có dấu - với chi nhánh).',
    );
  // check CAPTCHA
  const captcha = string(body.captcha);
  if (!/^[a-zA-Z0-9]{1,20}$/.test(captcha))
    throw new AppError(
      'Mã xác nhận cần 1–20 chữ cái không dấu hoặc chữ số, không có khoảng trắng ở giữa. Nếu đang bật bộ gõ tiếng Việt, hãy chuyển sang chế độ tiếng Anh và nhập lại theo ảnh. Yêu cầu chưa được gửi tới cổng thuế.',
      'CAPTCHA_INVALID_FORMAT',
    );
  const result = { taxCode, captcha };
  if (kind === 'invoice') {
    const symbol = string(body.symbol)
      .toUpperCase()
      .replace(/^[1-6](?=[CK])/, '');
    if (!/^[CK][A-Z0-9]{5}$/.test(symbol))
      throw new AppError(
        'Ký hiệu cần 6 ký tự, ví dụ C26THH. Bản thử hỗ trợ hóa đơn GTGT mẫu số 1.',
      );
    const number = string(body.number);
    if (!/^\d{1,8}$/.test(number) || BigInt(number) < 1n)
      throw new AppError('Số hóa đơn phải là số nguyên dương, tối đa 8 chữ số.');
    // Bản thử VND: chỉ nhận số nguyên, không âm; không đoán dấu phân cách.
    const total = string(body.total);
    if (!/^\d{1,18}$/.test(total))
      throw new AppError(
        'Tổng thanh toán: nhập số nguyên VND không dấu phân cách, ví dụ 4248986000.',
      );
    const tax = string(body.tax);
    if (tax)
      throw new AppError(
        'Bản thử chưa hỗ trợ tham số tiền thuế vì chưa xác minh tên tham số. Hãy để trống.',
      );
    Object.assign(result, { symbol, number, total, tax });
  }
  return result;
}
