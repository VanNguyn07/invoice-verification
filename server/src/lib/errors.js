import { AppError } from '../validation.js';
export { AppError };
export const fail = (message, code = 'INVALID_INPUT', status = 400) => {
  throw new AppError(message, code, status);
};
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500,
    code = error.code || 'INTERNAL_ERROR',
    message = error.message;
  if (error.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Tệp vượt quá dung lượng cho phép.';
    code = 'FILE_TOO_LARGE';
  } else if (error.code === '23505') {
    status = 409;
    message = 'Dữ liệu đã tồn tại.';
    code = 'CONFLICT';
  } else if (
    ['ECONNREFUSED', '28P01', '3D000', '42P01', 'ETIMEDOUT', 'ENOTFOUND'].includes(error.code) ||
    /connection timeout|connect ECONN|password authentication/i.test(message || '')
  ) {
    status = 503;
    code = 'DATABASE_UNAVAILABLE';
    message =
      'Chưa kết nối được cơ sở dữ liệu. Kiểm tra .env, PostgreSQL và chạy npm run db:migrate.';
  } else if (!(error instanceof AppError) && status === 500) {
    message = 'Không thể hoàn tất thao tác. Vui lòng thử lại sau.';
    console.error('Lỗi xử lý:', error.code || error.name);
  }
  res.status(status).json({
    error: { code, message, ...(error.diagnostics ? { diagnostics: error.diagnostics } : {}) },
  });
}
