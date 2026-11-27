import { requireUser } from '../auth/session.js';
import { jsonGuard } from '../jsonGuard.js';
import { SAVE_VERSION } from '../../src/save/saveVersion.js';
import { farmSaveSql } from '../farms/queries.js';
import { resolveFarm } from '../farms/routes.js';

const metadata = row => ({ revision: Number(row.revision), updatedAt: new Date(row.updated_at).toISOString() });
export function addSaveRoutes(app, db, options = {}) {
  app.use('/api/save', requireUser(db, options));
  app.use('/api/save', jsonGuard(options, { methods: ['PUT'], maxBytes: 1024 * 1024, bodyKey: 'saveBody' }));
  // T-060: ?farm=<id> chọn nông trại; thiếu thì dùng nông trại đầu tiên (bản lưu cũ đã chuyển sang đó).
  const notFound = c => c.json({ error: 'Không tìm thấy nông trại.' }, 404);
  app.get('/api/save', async c => {
    const farm = await resolveFarm(db, c.get('user').id, c.req.query('farm'));
    if (farm === null) return notFound(c);
    const { rows } = await db.query(farmSaveSql.read, [farm]);
    return rows[0] ? c.json({ save: rows[0].data, ...metadata(rows[0]) })
      : c.json({ error: 'Chưa có bản lưu.' }, 404);
  });
  app.put('/api/save', async c => {
    const { save, baseRevision } = c.get('saveBody');
    if (!save || typeof save !== 'object' || Array.isArray(save)
        || !Number.isInteger(save.version) || save.version < 1 || save.version > SAVE_VERSION) {
      return c.json({ error: 'Bản lưu hoặc phiên bản không hợp lệ.' }, 400);
    }
    if (baseRevision !== null && (!Number.isSafeInteger(baseRevision) || baseRevision < 1)) {
      return c.json({ error: 'Revision không hợp lệ.' }, 400);
    }
    const id = await resolveFarm(db, c.get('user').id, c.req.query('farm'));
    if (id === null) return notFound(c);
    let rows;
    try { ({ rows } = await db.query(farmSaveSql.write, [id, save.version, JSON.stringify(save), baseRevision])); }
    catch (error) { if (error?.code === '23503') return notFound(c); throw error; } // nông trại vừa bị xóa
    if (rows[0]) return c.json(metadata(rows[0]));
    const current = await db.query(farmSaveSql.read, [id]);
    return c.json(current.rows[0] ? metadata(current.rows[0]) : { revision: null, updatedAt: null }, 409);
  });
}
