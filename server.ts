import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, DB_PATH, EVIDENCE_DIR } from './src/server/db.ts';
import { apiRouter } from './src/server/routes.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const distDir = path.resolve(process.cwd(), 'dist');
const hasDist = fs.existsSync(path.join(distDir, 'index.html'));
const isProduction =
  process.env.NODE_ENV === 'production' ||
  (process.env.npm_lifecycle_event === 'start' && hasDist);

async function startServer() {
  // Initialize SQLite & run versioned migrations on boot
  getDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Lightweight health check for Cloud Run
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Mount REST API
  app.use('/api', apiRouter);

  if (isProduction) {
    if (hasDist) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gestor de Taller running on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
    console.log(`SQLite DB: ${DB_PATH}`);
    console.log(`Evidencias: ${EVIDENCE_DIR}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
