import { pool } from '../config/database.js';
import { randomUUID, createHash } from 'node:crypto';
export const tokenHash = (t) => createHash('sha256').update(t).digest('hex');
export const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });
export async function hasUsers() {
  return (await pool.query('SELECT EXISTS(SELECT 1 FROM users) AS yes')).rows[0].yes;
}
export async function findEmail(email) {
  return (await pool.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
}
export async function createFirst(c, { name, email, hash }) {
  await c.query('LOCK TABLE users IN EXCLUSIVE MODE');
  if ((await c.query('SELECT 1 FROM users LIMIT 1')).rowCount) return null;
  return createUser(c, { name, email, hash });
}
export async function createUser(c, { name, email, hash }) {
  return (
    await c.query(
      'INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4) RETURNING *',
      [randomUUID(), name, email, hash],
    )
  ).rows[0];
}
export async function createSession(user, token, expires) {
  await pool.query('DELETE FROM auth_sessions WHERE expires_at<now()');
  await pool.query('INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [
    tokenHash(token),
    user.id,
    expires,
  ]);
}
export async function sessionUser(token) {
  return (
    await pool.query(
      'SELECT u.* FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()',
      [tokenHash(token)],
    )
  ).rows[0];
}
export async function removeSession(token) {
  await pool.query('DELETE FROM auth_sessions WHERE token_hash=$1', [tokenHash(token)]);
}
