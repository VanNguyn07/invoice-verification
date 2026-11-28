export class ApiError extends Error {
  constructor(message, code, status, diagnostics = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.diagnostics = diagnostics;
  }
}
export async function request(path, { method = 'GET', body, signal, timeout = 35000 } = {}) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), timeout);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: body instanceof FormData ? {} : body ? { 'Content-Type': 'application/json' } : {},
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (response.status === 401 && !path.startsWith('/auth/login'))
      window.dispatchEvent(new Event('smartbill:unauthorized'));
    if (!response.ok)
      throw new ApiError(
        data?.error?.message || data?.message || 'Không thể hoàn tất yêu cầu.',
        data?.error?.code || 'API_ERROR',
        response.status,
        data?.error?.diagnostics || null,
      );
    return data;
  } catch (e) {
    if (e.name === 'AbortError')
      throw new ApiError(
        'Hết thời gian chờ. Chưa xác nhận được kết quả thao tác; tải lại hồ sơ trước khi thử tiếp.',
        'REQUEST_TIMEOUT',
        0,
      );
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      'Không kết nối được backend. Kiểm tra máy chủ đang chạy.',
      'NETWORK_ERROR',
      0,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
