import { readFile } from 'node:fs/promises';
import { pool } from '../src/config/database.js';
try {
  await pool.query(await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8'));
  console.log('Đã tạo schema SmartBill.');
} catch (e) {
  console.error(
    'Không thể tạo schema. Chạy npm run db:check để kiểm tra kết nối. Mã:',
    e.code || 'DB_ERROR',
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
