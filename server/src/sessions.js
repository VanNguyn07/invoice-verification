import { randomUUID } from 'node:crypto';
import { AppError } from './validation.js';
export class SessionStore {
  constructor({ ttlMs = 5 * 60_000, limit = 30, now = Date.now } = {}) {
    this.ttlMs = ttlMs;
    this.limit = limit;
    this.now = now;
    this.entries = new Map();
  }

  // 	Dọn các phiên hết hạn
  prune() {
    for (const [id, s] of this.entries) if (s.expiresAt <= this.now()) this.entries.delete(id);
  }

  // 	Tạo phiên mới
  create(kind, client) {
    this.prune();
    if (this.entries.size >= this.limit)
      throw new AppError('Quá nhiều phiên thử. Chờ phiên cũ hết hạn.', 'SESSION_LIMIT', 429);
    const id = randomUUID();
    const entry = {
      kind,
      client,
      expiresAt: this.now() + this.ttlMs,
      ready: false,
    };
    this.entries.set(id, entry);
    return { id, entry };
  }

  // 	Lấy phiên hiện tại
  get(id, kind) {
    this.prune();
    const s = this.entries.get(id);
    if (!s || s.kind !== kind)
      throw new AppError(
        'Phiên không có hoặc đã hết hạn. Lấy CAPTCHA mới.',
        'SESSION_EXPIRED',
        410,
      );
    return s;
  }
  // 	Sử dụng phiên và loại khỏi bộ nhớ
  consume(id, kind) {
    const s = this.get(id, kind);
    if (!s.ready) throw new AppError('CAPTCHA chưa sẵn sàng.', 'CAPTCHA_NOT_READY');
    this.entries.delete(id);
    return s;
  }
}
