import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertTestDatabaseUrl } from '../server/config.js';
import { createDatabase } from '../server/db.js';
import { runMigrations } from '../server/migrate.js';
import { createApp } from '../server/app.js';
import { assertAuthFlow } from './helpers/authFlow.mjs';
import { assertSaveFlow } from './helpers/saveFlow.mjs';

const unavailableCodes = new Set(['ECONNREFUSED', 'EACCES', 'EPERM', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT']);
function unavailable(error) {
  return unavailableCodes.has(error.code)
    || (error.errors?.length > 0 && error.errors.every(unavailable))
    || error.message === 'Connection terminated due to connection timeout';
}

test('server DB thật: chỉ myfarm_test, migrate hai lần, schema/ràng buộc và health', async t => {
  // Không tự đọc .env, không fallback DATABASE_URL hoặc DATABASE_URL_PROD.
  const databaseUrl = process.env.DATABASE_URL_TEST;
  if (!databaseUrl) {
    t.skip('Bỏ qua DB thật: chưa có DATABASE_URL_TEST. Dùng node --env-file=.env để bật.');
    return;
  }
  assertTestDatabaseUrl(databaseUrl);
  const db = createDatabase({ databaseUrl });
  try {
    try { await db.query('SELECT 1', []); } catch (error) {
      if (!unavailable(error)) throw error;
      t.skip('Bỏ qua DB thật: không kết nối được PostgreSQL myfarm_test (DB tắt hoặc sandbox chặn mạng).');
      return;
    }
    await runMigrations(db);
    assert.deepEqual(await runMigrations(db), []);
    const tables = await db.query(`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY($1::text[]) ORDER BY table_name`,
    [['schema_migrations', 'users', 'sessions', 'saves']]);
    assert.deepEqual(tables.rows.map(row => row.table_name), ['saves', 'schema_migrations', 'sessions', 'users']);
    const applied = await db.query('SELECT count(*)::int AS count FROM schema_migrations WHERE name = $1', ['0001_init.sql']);
    assert.equal(applied.rows[0].count, 1);
    const response = await createApp(db).request('/api/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, db: true });

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN', []);
      const username = `t040_${randomUUID().replaceAll('-', '')}`;
      const user = await client.query('INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id', [username, 'test_hash']);
      const userId = user.rows[0].id;
      await client.query('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1, $2, $3)',
        [randomUUID(), userId, new Date(Date.now() + 60_000)]);
      const save = await client.query('INSERT INTO saves (user_id, version, data) VALUES ($1, $2, $3::jsonb) RETURNING revision, data',
        [userId, 14, JSON.stringify({ version: 14 })]);
      assert.equal(String(save.rows[0].revision), '1');
      assert.deepEqual(save.rows[0].data, { version: 14 });
      await client.query('SAVEPOINT duplicate_username', []);
      await assert.rejects(client.query('INSERT INTO users (username, password_hash) VALUES ($1, $2)',
        [username.toUpperCase(), 'test_hash']), { code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT duplicate_username', []);
      await client.query('SAVEPOINT missing_user', []);
      await assert.rejects(client.query('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1, $2, $3)',
        [randomUUID(), -1, new Date()]), { code: '23503' });
      await client.query('ROLLBACK TO SAVEPOINT missing_user', []);
    } finally {
      await client.query('ROLLBACK', []);
      client.release();
    }
  } finally { await db.close(); }
});

test('server auth DB thật: vòng tài khoản, cookie/hash, ràng buộc và session hết hạn', async t => {
  const databaseUrl = process.env.DATABASE_URL_TEST;
  if (!databaseUrl) {
    t.skip('Bỏ qua auth DB thật: chưa có DATABASE_URL_TEST.');
    return;
  }
  assertTestDatabaseUrl(databaseUrl);
  const db = createDatabase({ databaseUrl });
  const username = `t041_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let ready = false;
  try {
    try { await db.query('SELECT 1', []); } catch (error) {
      if (!unavailable(error)) throw error;
      t.skip('Bỏ qua auth DB thật: sandbox chặn hoặc không kết nối được myfarm_test.');
      return;
    }
    // Runner kiểm current_database() trước DDL; không kết nối DB khác để thử.
    await runMigrations(db);
    ready = true;
    const app = createApp(db);
    const user = await assertAuthFlow(app, db, username, {
      expireSession: hash => db.query('UPDATE sessions SET expires_at = $2 WHERE id_hash = $1', [hash, new Date(Date.now() - 1000)]),
    });
    const stored = await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    assert.match(stored.rows[0].password_hash, /^scrypt\$32768\$8\$1\$/);
    const google = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING password_hash', [username + 'g']);
    assert.equal(google.rows[0].password_hash, null);
    assert.deepEqual(await runMigrations(db), []);
  } finally {
    try {
      // Chỉ xóa đúng các tên ngẫu nhiên của test này; session theo FK ON DELETE CASCADE.
      if (ready) await db.query('DELETE FROM users WHERE username = ANY($1::text[])', [[username, username + 'x', username + 'g', username.toUpperCase()]]);
    } finally { await db.close(); }
  }
});

test('server save DB thật: revision nguyên tử, hai người dùng, 409/401/413', async t => {
  const databaseUrl = process.env.DATABASE_URL_TEST;
  if (!databaseUrl) { t.skip('Bỏ qua save DB thật: chưa có DATABASE_URL_TEST.'); return; }
  assertTestDatabaseUrl(databaseUrl);
  const db = createDatabase({ databaseUrl });
  const prefix = `t043_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let ready = false;
  try {
    try { await db.query('SELECT 1', []); } catch (error) {
      if (!unavailable(error)) throw error;
      t.skip('Bỏ qua save DB thật: sandbox chặn hoặc không kết nối được myfarm_test.');
      return;
    }
    await runMigrations(db);
    ready = true;
    await assertSaveFlow(createApp(db), prefix);
  } finally {
    try {
      if (ready) await db.query('DELETE FROM users WHERE username = ANY($1::text[])', [[prefix + 'a', prefix + 'b']]);
    } finally { await db.close(); }
  }
});
