import { scrypt as scryptCallback, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as model from '../models/auth.model.js';
import { transaction } from '../config/database.js';
import { config } from '../config/env.js';
import { fail } from '../lib/errors.js';
const scrypt = promisify(scryptCallback);
const dummySalt = 'smartbill-login-timing';
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}
async function checkPassword(password, hash) {
  const [salt, expected] = hash?.split(':') || [dummySalt, '00'.repeat(64)];
  const actual = await scrypt(password, salt, 64);
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && timingSafeEqual(actual, target);
}
export async function authenticate(body, mode = 'login') {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    fail('Thông tin tài khoản không hợp lệ.');
  const email = String(body.email || '')
      .trim()
      .toLowerCase(),
    password = body.password;
  if (
    !/^\S+@\S+\.\S+$/.test(email) ||
    email.length > 180 ||
    typeof password !== 'string' ||
    password.length < 8 ||
    password.length > 128
  )
    fail('Nhập email hợp lệ và mật khẩu từ 8 đến 128 ký tự.');
  let user;
  if (mode === 'setup' || mode === 'register') {
    if (mode === 'register' && body.confirmPassword !== password)
      fail('Mật khẩu xác nhận chưa khớp.', 'PASSWORD_CONFIRMATION_MISMATCH');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) fail('Tên người vận hành cần từ 2 đến 100 ký tự.');
    const hash = await hashPassword(password);
    try {
      user = await transaction((c) =>
        mode === 'setup'
          ? model.createFirst(c, { name, email, hash })
          : model.createUser(c, { name, email, hash }),
      );
    } catch (error) {
      if (error.code === '23505')
        fail('Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.', 'EMAIL_IN_USE', 409);
      throw error;
    }
    if (!user) fail('Hệ thống đã có tài khoản. Hãy đăng nhập.', 'SETUP_CLOSED', 409);
  } else {
    user = await model.findEmail(email);
    if (!(await checkPassword(password, user?.password_hash)) || !user)
      fail('Email hoặc mật khẩu chưa đúng.', 'AUTH_FAILED', 401);
  }
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + config.sessionDays * 86400000);
  await model.createSession(user, token, expires);
  return { user: model.publicUser(user), token, expires };
}
