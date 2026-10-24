import { sessionUser } from '../models/auth.model.js';
import { fail } from '../lib/errors.js';
export const readToken = (req) =>
  String(req.headers.cookie || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith('sb_session='))
    ?.slice(11) || '';
export async function requireAuth(req, res, next) {
  try {
    const token = readToken(req);
    if (!/^[a-f0-9]{64}$/.test(token))
      fail('Vui lòng đăng nhập để tiếp tục.', 'UNAUTHENTICATED', 401);
    req.user = await sessionUser(token);
    if (!req.user) fail('Phiên đăng nhập đã hết hạn.', 'UNAUTHENTICATED', 401);
    next();
  } catch (e) {
    next(e);
  }
}
