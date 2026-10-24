import * as model from '../models/auth.model.js';
import { authenticate } from '../services/auth.service.js';
import { readToken } from '../middleware/auth.js';
import { config } from '../config/env.js';
const options = { httpOnly: true, sameSite: 'strict', secure: config.secureCookie, path: '/' };
export async function status(req, res) {
  res.json({ setupRequired: !(await model.hasUsers()) });
}
export async function login(req, res) {
  const result = await authenticate(req.body, req.path.split('/').at(-1));
  res.cookie('sb_session', result.token, { ...options, expires: result.expires });
  res.status(req.path.endsWith('/register') ? 201 : 200).json({ user: result.user });
}
export function me(req, res) {
  res.json({ user: model.publicUser(req.user) });
}
export async function logout(req, res) {
  await model.removeSession(readToken(req));
  res.clearCookie('sb_session', options);
  res.json({ ok: true });
}
