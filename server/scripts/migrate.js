import { readFile } from 'node:fs/promises';
import { pool } from '../src/config/database.js';
try {
  for (const name of [
    '001_initial.sql',
    '002_purchase_bills_reconciliation.sql',
    '003_xml_reconciliation_and_connector.sql',
  ]) {
    await pool.query(await readFile(new URL(`../db/${name}`, import.meta.url), 'utf8'));
  }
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
