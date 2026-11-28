import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute, extname } from 'node:path';
import { addAuthRoutes } from './auth/routes.js';
import { addSaveRoutes } from './saves/routes.js';
import { addFarmRoutes } from './farms/routes.js';

// Không mở port hay kết nối DB khi import; test truyền query giả lập.
export function createApp(db, options = {}) {
  const app = new Hono();
  app.get('/api/health', async c => {
    try {
      await db.query('SELECT 1', []);
      return c.json({ ok: true, db: true });
    } catch {
      return c.json({ ok: false, db: false }, 503);
    }
  });
  addAuthRoutes(app, db, options);
  addFarmRoutes(app, db, options);
  addSaveRoutes(app, db, options);
  if (options.staticDir) {
    const root = resolve(options.staticDir);
    const serveFile = serveStatic({ root });
    app.use('*', async (c, next) => {
      const path = c.req.path;
      if (path === '/api' || path.startsWith('/api/')) return next();
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Referrer-Policy', 'same-origin');
      let decoded;
      try { decoded = decodeURIComponent(path); } catch { return c.notFound(); }
      if (decoded.includes('\\') || decoded.includes('%') || decoded.startsWith('//')
          || decoded.split('/').some(part => part.startsWith('.'))) return c.notFound();
      const name = decoded === '/' ? '/index.html' : decoded;
      try {
        const actualRoot = realpathSync(root);
        const actual = realpathSync(resolve(root, '.' + name));
        const rel = relative(actualRoot, actual);
        if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(/[\\/]/).some(part => part.startsWith('.')) || !statSync(actual).isFile()) return c.notFound();
      } catch { return c.notFound(); }
      const mime = { '.glb': 'model/gltf-binary', '.json': 'application/json', '.wasm': 'application/wasm',
        '.png': 'image/png', '.ktx2': 'image/ktx2' }[extname(name).toLowerCase()];
      c.header('Cache-Control', name === '/index.html' ? 'no-cache'
        : /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[^/]+$/.test(name)
          ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
      const result = await serveFile(c, next);
      if (mime && result) result.headers.set('Content-Type', mime);
      return result;
    });
  }
  app.notFound(c => c.req.path === '/api' || c.req.path.startsWith('/api/')
    ? c.json({ ok: false, error: 'Không tìm thấy API.' }, 404) : c.text('Not Found', 404));
  app.onError((_error, c) => c.json({ ok: false, error: 'Máy chủ gặp lỗi.' }, 500));
  return app;
}
