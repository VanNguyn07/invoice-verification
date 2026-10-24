import pg from 'pg';
import './env.js';
export const pool = new pg.Pool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5433),
  database: process.env.DB_NAME || 'smart_bill',
  user: process.env.DB_USER || 'smart_bill',
  password: process.env.DB_PASSWORD,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
  connectionTimeoutMillis: 4000,
  max: 10,
});
pool.on('error', () => console.error('PostgreSQL mất kết nối. Kiểm tra dịch vụ cơ sở dữ liệu.'));
export async function transaction(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const value = await fn(c);
    await c.query('COMMIT');
    return value;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
