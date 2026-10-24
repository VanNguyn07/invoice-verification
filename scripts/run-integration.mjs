import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';
const path = process.argv[2];
if (!path) {
  console.error('Cần đường dẫn env PostgreSQL tạm. Chỉ dùng DB smartbill_test.');
  process.exit(1);
}
const e = dotenv.parse(readFileSync(path));
if (e.POSTGRES_DB !== 'smartbill_test')
  throw new Error('Chỉ kiểm thử với database smartbill_test.');
const result = spawnSync(process.execPath, ['--test', 'server/test/product.test.js'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    DB_HOST: '127.0.0.1',
    DB_PORT: '55439',
    DB_NAME: e.POSTGRES_DB,
    DB_USER: e.POSTGRES_USER,
    DB_PASSWORD: e.POSTGRES_PASSWORD,
    SMARTBILL_TEST_DATABASE: '1',
    STORAGE_DIR: '/tmp/smartbill-integration-storage',
  },
});
process.exit(result.status ?? 1);
