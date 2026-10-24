import { spawnSync } from 'node:child_process';
const env = process.argv[2] || '/tmp/smartbill-db-test.env';
for (const args of [
  ['--test', 'server/test/core.test.js', 'server/test/invoice-data.test.js'],
  ['scripts/run-integration.mjs', env],
  ['scripts/check-browser.mjs', env],
  ['scripts/check-samples.mjs'],
]) {
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
