import { Hono } from 'hono';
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
  app.onError((_error, c) => c.json({ ok: false, error: 'Máy chủ gặp lỗi.' }, 500));
  return app;
}
