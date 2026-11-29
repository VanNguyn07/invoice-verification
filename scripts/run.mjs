import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import dotenv from 'dotenv';
const root = fileURLToPath(new URL('../', import.meta.url));
dotenv.config({ path: resolve(root, '.env'), quiet: true });
const defaultCa = existsSync(resolve(root, 'certs/tax-portal-ca-bundle.pem'))
  ? 'certs/tax-portal-ca-bundle.pem'
  : 'certs/globalsign-rsa-ov-ssl-ca-2018.pem';
const ca = resolve(root, process.env.NODE_EXTRA_CA_CERTS || defaultCa);
if (!existsSync(ca)) {
  console.error('Không tìm thấy tệp CA. Kiểm tra certs/ hoặc NODE_EXTRA_CA_CERTS.');
  process.exit(1);
}
const mode = process.argv[2];
const args =
  mode === 'dev'
    ? [
        'node_modules/concurrently/dist/bin/concurrently.js',
        '-k',
        '-n',
        'API,WEB',
        'npm run dev -w server',
        'npm run dev -w client',
      ]
    : mode === 'diagnose'
      ? ['server/src/diagnose.js']
      : ['server/src/index.js'];
const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_EXTRA_CA_CERTS: ca },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
