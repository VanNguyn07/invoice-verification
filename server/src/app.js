import express from 'express';
import { fileURLToPath } from 'node:url';
import { pool } from './config/database.js';
import { config } from './config/env.js';
import { router } from './routes/index.js';
import { errorHandler, AppError } from './lib/errors.js';
export function createProductApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('Origin');
      if (origin && !config.origins.has(origin))
        return next(new AppError('Nguồn yêu cầu không được phép.', 'ORIGIN_REJECTED', 403));
    }
    next();
  });
  app.get('/api/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, database: 'connected' });
    } catch {
      res
        .status(503)
        .json({
          ok: false,
          database: 'unavailable',
          message: 'Kiểm tra .env và dịch vụ PostgreSQL.',
        });
    }
  });
  app.use('/api', router);
  app.use('/api', (req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API không tồn tại.' } }),
  );
  const dist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
  app.use(express.static(dist));
  app.get('/{*path}', (req, res, next) => res.sendFile(dist + '/index.html', (e) => e && next(e)));
  app.use(errorHandler);
  return app;
}
