import { pool } from '../src/config/database.js';
try {
  const { rows } = await pool.query(
    "SELECT current_database() AS db, EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='invoices') AS migrated",
  );
  console.log({ connected: true, ...rows[0] });
} catch (e) {
  console.error(
    'Không kết nối được PostgreSQL. Kiểm tra DB_HOST, DB_PORT, DB_NAME, DB_USER và DB_PASSWORD trong .env. Mã:',
    e.code || 'DB_ERROR',
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
