import { requireUser } from '../auth/session.js';
import { jsonGuard } from '../jsonGuard.js';
import { farmSql, FARM_LIMIT, DEFAULT_FARM_NAME } from './queries.js';

const farmJson = row => ({ id: Number(row.id), name: row.name, createdAt: new Date(row.created_at).toISOString(),
  updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null });
/** Tên 1–40 ký tự sau khi bỏ khoảng trắng thừa; không nhận ký tự điều khiển. */
export function farmName(value) {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim();
  return name.length >= 1 && name.length <= 40 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}
/** Id trong URL/query: số nguyên dương an toàn, không nhận "01", "1e3"… */
export function farmId(value) {
  return typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

/** Nông trại để đọc/ghi: ?farm=<id> của chính tài khoản, hoặc nông trại đầu tiên (tạo nếu chưa có). */
export async function resolveFarm(db, userId, raw) {
  if (raw !== undefined) {
    const id = farmId(raw);
    if (id === null) return null;
    const { rows } = await db.query(farmSql.owned, [userId, id]);
    return rows[0] ? Number(rows[0].id) : null;
  }
  await db.query(farmSql.ensureFirst, [userId, DEFAULT_FARM_NAME]);
  const { rows } = await db.query(farmSql.first, [userId]);
  return rows[0] ? Number(rows[0].id) : null;
}

export function addFarmRoutes(app, db, options = {}) {
  // Hono: '/api/farms/*' khớp cả '/api/farms' – chỉ đăng ký một lần để không đọc body hai lần.
  app.use('/api/farms/*', requireUser(db, options));
  app.use('/api/farms/*', jsonGuard(options, { methods: ['POST', 'PATCH', 'DELETE'], maxBytes: 4096, bodyKey: 'farmBody' }));
  const list = async userId => (await db.query(farmSql.list, [userId])).rows.map(farmJson);

  app.get('/api/farms', async c => {
    const userId = c.get('user').id;
    await db.query(farmSql.ensureFirst, [userId, DEFAULT_FARM_NAME]);
    return c.json({ farms: await list(userId), limit: FARM_LIMIT });
  });
  app.post('/api/farms', async c => {
    const name = farmName(c.get('farmBody').name);
    if (!name) return c.json({ error: 'Tên nông trại cần 1–40 ký tự.' }, 400);
    const userId = c.get('user').id;
    const { rows } = await db.query(farmSql.create, [userId, name]);
    if (!rows[0]) {
      const { rows: count } = await db.query(farmSql.count, [userId]);
      return c.json({ error: count[0].count >= FARM_LIMIT ? `Tối đa ${FARM_LIMIT} nông trại.` : 'Đang tạo nông trại khác, hãy thử lại.' }, 409);
    }
    return c.json({ farm: farmJson(rows[0]) }, 201);
  });
  app.patch('/api/farms/:id', async c => {
    const id = farmId(c.req.param('id')), name = farmName(c.get('farmBody').name);
    if (id === null) return c.json({ error: 'Không tìm thấy nông trại.' }, 404);
    if (!name) return c.json({ error: 'Tên nông trại cần 1–40 ký tự.' }, 400);
    const { rows } = await db.query(farmSql.rename, [c.get('user').id, id, name]);
    return rows[0] ? c.json({ farm: farmJson(rows[0]) }) : c.json({ error: 'Không tìm thấy nông trại.' }, 404);
  });
  app.delete('/api/farms/:id', async c => {
    const id = farmId(c.req.param('id')), userId = c.get('user').id;
    if (id === null) return c.json({ error: 'Không tìm thấy nông trại.' }, 404);
    const { rows: owned } = await db.query(farmSql.owned, [userId, id]);
    if (!owned[0]) return c.json({ error: 'Không tìm thấy nông trại.' }, 404);
    // Xác nhận bằng đúng tên để không xóa nhầm.
    if (c.get('farmBody').confirmName !== owned[0].name) return c.json({ error: 'Tên xác nhận không khớp.' }, 400);
    const { rows } = await db.query(farmSql.remove, [userId, id]);
    if (!rows[0]) return c.json({ error: 'Không xóa được nông trại cuối cùng.' }, 409);
    return c.json({ farms: await list(userId), limit: FARM_LIMIT });
  });
}
