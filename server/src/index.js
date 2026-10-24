import { createProductApp } from './app.js';
import { config } from './config/env.js';
import { recoverQueue } from './services/invoice.service.js';
import { pool } from './config/database.js';
const app = createProductApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`SmartBill API: http://${config.host}:${config.port} | React: http://127.0.0.1:5173`);
  recoverQueue().catch(() =>
    console.warn('Chưa sẵn sàng cơ sở dữ liệu. Chạy npm run db:check và npm run db:migrate.'),
  );
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
