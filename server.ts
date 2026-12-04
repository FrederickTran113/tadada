import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.get('/api/public-info', (req, res) => {
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'https';
    const reqHost =
      (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      req.get('host') ||
      'localhost:3000';
    const rawEnvUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.trim()
        : `${proto}://${reqHost}`;

    const toSharedPublicUrl = (urlStr: string): string => {
      try {
        const u = new URL(urlStr);
        if (u.hostname.startsWith('ais-dev-')) {
          u.hostname = u.hostname.replace(/^ais-dev-/, 'ais-pre-');
        }
        return u.origin;
      } catch {
        return urlStr.replace('ais-dev-', 'ais-pre-');
      }
    };

    const sharedEnv =
      process.env.SHARED_APP_URL && process.env.SHARED_APP_URL !== 'MY_APP_URL'
        ? process.env.SHARED_APP_URL.trim()
        : '';

    const publicUrl = sharedEnv || toSharedPublicUrl(rawEnvUrl);

    res.json({
      publicUrl,
      devUrl: rawEnvUrl,
      host: reqHost,
    });
  });

  app.get('/api/check-public-link', async (req, res) => {
    const rawTarget = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    try {
      const targetUrl = new URL(rawTarget);
      if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') {
        res.status(400).json({ reachable: false, status: 400, reason: 'Invalid URL protocol' });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const probe = await fetch(targetUrl.origin, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      res.json({
        reachable: probe.status >= 200 && probe.status < 400,
        status: probe.status,
      });
    } catch (err) {
      res.json({
        reachable: false,
        status: 0,
        reason: err instanceof Error ? err.message : 'Probe failed',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FocusChange AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
