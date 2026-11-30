import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig, assertTestDatabaseUrl } from '../server/config.js';
import { createApp } from '../server/app.js';
import { createDatabase } from '../server/db.js';
import { runMigrations, migrationFailureMessage } from '../server/migrate.js';
import { startApi, startupFailureMessage } from '../server/index.js';

const testUrl = 'postgresql://example:fake_password@127.0.0.1:5432/myfarm_test';
const prodUrl = 'postgresql://example:fake_password@127.0.0.1:5432/myfarm_prod';

test('server config chọn test/fallback cho dev, production chỉ dùng DATABASE_URL_PROD', () => {
  for (const NODE_ENV of [undefined, 'development', 'test']) {
    const config = readConfig({ NODE_ENV, DATABASE_URL_TEST: testUrl, DATABASE_URL_PROD: prodUrl });
    assert.equal(config.databaseUrl, testUrl);
    assert.equal(config.production, false);
    assert.equal(config.port, 8787);
  }
  assert.equal(readConfig({ DATABASE_URL: testUrl, PORT: '8788' }).port, 8788);
  assert.equal(readConfig({ DATABASE_URL: testUrl }).databaseUrl, testUrl);
  assert.equal(readConfig({ DATABASE_URL: prodUrl, DATABASE_URL_TEST: testUrl }).databaseUrl, testUrl);
  assert.equal(readConfig({ NODE_ENV: 'production', DATABASE_URL_PROD: prodUrl, PUBLIC_APP_URL: 'https://game.example', TRUST_PROXY: 'none' }).databaseUrl, prodUrl);
  assert.throws(() => readConfig({ NODE_ENV: 'production', DATABASE_URL: testUrl, DATABASE_URL_TEST: testUrl }), /Thiếu biến DATABASE_URL_PROD/);
});

test('server config báo lỗi tiếng Việt, không lộ URL/mật khẩu và không dùng cổng cấm', () => {
  assert.throws(() => readConfig({}), /Thiếu biến DATABASE_URL_TEST/);
  for (const databaseUrl of ['fake_password', 'https://example/myfarm_test', 'postgres://example']) {
    assert.throws(() => readConfig({ DATABASE_URL_TEST: databaseUrl }), error => {
      assert.match(error.message, /URL PostgreSQL/);
      assert.ok(!error.message.includes('fake_password'));
      assert.ok(!error.message.includes(databaseUrl));
      return true;
    });
  }
  for (const PORT of ['', 'abc', '0', '-1', '65536', '8787.5', '3000', '3001', '5432']) {
    assert.throws(() => readConfig({ DATABASE_URL_TEST: testUrl, PORT }), /PORT phải là/);
  }
  assert.doesNotThrow(() => assertTestDatabaseUrl(testUrl));
  for (const url of [prodUrl, 'invalid', testUrl + '?database=myfarm_prod', testUrl + '?dbname=myfarm_prod', testUrl.replace('myfarm_test', 'other_database')]) {
    assert.throws(() => assertTestDatabaseUrl(url), /myfarm_test/);
  }
});

test('health kiểm tra SELECT 1 qua query, trả JSON 200 hoặc 503 và không lộ lỗi DB', async () => {
  const calls = [];
  const healthy = createApp({ query: async (...args) => { calls.push(args); return { rows: [{ '?column?': 1 }] }; } });
  const response = await healthy.request('/api/health');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await response.json(), { ok: true, db: true });
  assert.deepEqual(calls, [['SELECT 1', []]]);
  const broken = createApp({ query: async () => { throw new Error('fake_password database failure'); } });
  const unavailable = await broken.request('/api/health');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { ok: false, db: false });
  assert.equal((await healthy.request('/api/auth/login', { method: 'POST' })).status, 415);
});

function fakePool(names = ['myfarm_test']) {
  const calls = [], releases = [];
  let connections = 0, closed = 0, created = 0;
  const clients = names.map(name => ({
    async query(sql, params) {
      calls.push([sql, params]);
      if (sql.startsWith('SELECT current_database')) return { rows: [{ name }] };
      return { rows: [] };
    },
    release(destroy) { releases.push(destroy); },
  }));
  class Pool {
    constructor() { created++; }
    on() {}
    async connect() { return clients[Math.min(connections++, clients.length - 1)]; }
    async end() { closed++; }
  }
  return { Pool, calls, releases, get connections() { return connections; },
    get closed() { return closed; }, get created() { return created; } };
}

test('database không kết nối khi tạo, kiểm mỗi kết nối mới trước query và giữ params', async () => {
  const fake = fakePool();
  const db = createDatabase({ databaseUrl: testUrl }, fake.Pool);
  try {
    assert.equal(fake.connections, 0);
    await db.query('SELECT $1::text', ['example']);
    await db.query('SELECT 1');
    assert.deepEqual(fake.calls, [['SELECT current_database() AS name', []],
      ['SELECT $1::text', ['example']], ['SELECT 1', []]]);
    assert.deepEqual(fake.releases, [undefined, undefined]);
    assert.throws(() => db.query('SELECT $1', 'example'), /mảng/);
  } finally { await db.close(); }
});

test('database URL allowlist chặn sai môi trường và query override trước tạo pool', () => {
  for (const production of [false, true]) {
    const expected = production ? 'myfarm_prod' : 'myfarm_test';
    const correctUrl = production ? prodUrl : testUrl;
    const env = production ? { NODE_ENV: 'production', PUBLIC_APP_URL: 'https://game.example' } : {};
    for (const databaseUrl of [production ? testUrl : prodUrl, testUrl.replace('myfarm_test', 'other_app'),
      correctUrl + '/', correctUrl.replace(expected, '%6dyfarm_' + (production ? 'prod' : 'test')),
      ...['database', 'dbname', 'Database', 'datab%61se'].map(key => `${correctUrl}?${key}=other_app`)]) {
      const fake = fakePool();
      for (const action of [() => readConfig({ ...env, [production ? 'DATABASE_URL_PROD' : 'DATABASE_URL_TEST']: databaseUrl }),
        () => createDatabase({ databaseUrl, production }, fake.Pool)]) {
        assert.throws(action, error => {
          assert.match(error.message, new RegExp(`chỉ được phép dùng database ${expected}`));
          assert.ok(!error.message.includes('fake_password'));
          assert.ok(!error.message.includes(databaseUrl));
          return true;
        });
      }
      assert.equal(fake.created, 0);
    }
  }
});

test('startup DB giả: sai current_database từ chối mở API, đóng pool, không lộ bí mật', async () => {
  for (const production of [false, true]) {
    for (const name of [undefined, production ? 'myfarm_test' : 'myfarm_prod', 'other_app_fake_password']) {
      const fake = fakePool([name]);
      const config = { production, databaseUrl: production ? prodUrl : testUrl };
      const db = createDatabase(config, fake.Pool);
      let served = false;
      await assert.rejects(startApi(config, { db, serveApi: () => { served = true; } }), error => {
        const message = startupFailureMessage(error);
        assert.match(message, /Database thực tế không đúng myfarm_(prod|test)/);
        assert.ok(!message.includes('fake_password'));
        assert.ok(!message.includes(config.databaseUrl));
        return true;
      });
      assert.equal(served, false);
      assert.equal(fake.closed, 1);
      assert.deepEqual(fake.releases, [true]);
      assert.deepEqual(fake.calls, [['SELECT current_database() AS name', []]]);
    }
  }
  assert.ok(!startupFailureMessage(new Error(prodUrl)).includes('fake_password'));
  let closed = false, served = false;
  const db = { verifyDatabase: async () => { throw new Error(prodUrl); }, close: async () => { closed = true; } };
  await assert.rejects(startApi({}, { db, serveApi: () => { served = true; } }), error => {
    assert.match(startupFailureMessage(error), /Không thể khởi động API ValeMaker/);
    assert.ok(!startupFailureMessage(error).includes('fake_password'));
    return true;
  });
  assert.equal(closed, true);
  assert.equal(served, false);
});

test('startup kiểm DB đúng trước mở cổng; kết nối thay thế sai DB bị chặn trước SQL', async () => {
  for (const production of [false, true]) {
    const fake = fakePool([production ? 'myfarm_prod' : 'myfarm_test', 'other_app']);
    const config = { production, databaseUrl: production ? prodUrl : testUrl, port: 8787 };
    const db = createDatabase(config, fake.Pool);
    const sigintBefore = new Set(process.listeners('SIGINT'));
    const sigtermBefore = new Set(process.listeners('SIGTERM'));
    try {
      const server = { on() {}, close() {}, closeIdleConnections() {} };
      assert.equal(await startApi(config, { db, serveApi: options => {
        assert.deepEqual(fake.calls, [['SELECT current_database() AS name', []]]);
        assert.equal(options.hostname, '127.0.0.1');
        assert.equal(options.port, 8787);
        return server;
      } }), server);
      await assert.rejects(db.query('DELETE FROM users'), /Database thực tế không đúng/);
      await assert.rejects(db.pool.connect(), /Database thực tế không đúng/);
      assert.ok(fake.calls.every(([sql]) => sql === 'SELECT current_database() AS name'));
      assert.deepEqual(fake.releases, [undefined, true, true]);
    } finally {
      for (const listener of process.listeners('SIGINT')) if (!sigintBefore.has(listener)) process.removeListener('SIGINT', listener);
      for (const listener of process.listeners('SIGTERM')) if (!sigtermBefore.has(listener)) process.removeListener('SIGTERM', listener);
      await db.close();
    }
  }
});

function fakeDatabase({ name = 'myfarm_test', failMigration = false } = {}) {
  const calls = [], applied = new Set();
  let released = 0;
  const client = {
    async query(sql, params) {
      calls.push([sql, params]);
      if (sql.startsWith('SELECT current_database')) return { rows: [{ name }] };
      if (sql.startsWith('SELECT name FROM schema_migrations')) {
        return { rows: applied.has(params[0]) ? [{ name: params[0] }] : [] };
      }
      if (sql.startsWith('CREATE TABLE users') && failMigration) throw new Error('SQL giả lập bị lỗi');
      if (sql.startsWith('INSERT INTO schema_migrations')) applied.add(params[0]);
      return { rows: [] };
    },
    release() { released++; },
  };
  return { pool: { connect: async () => client }, calls, applied, get released() { return released; } };
}

test('migration giả lập: chạy hai lần, chỉ áp dụng một lần và ghi nhận cùng transaction', async () => {
  const db = fakeDatabase();
  assert.deepEqual(await runMigrations(db), ['0001_init.sql', '0002_auth.sql', '0003_farms.sql']);
  assert.deepEqual(await runMigrations(db), []);
  assert.equal(db.released, 2);
  const sql = db.calls.map(([text]) => text);
  assert.equal(sql.filter(text => text.startsWith('CREATE TABLE users')).length, 1);
  const ddl = sql.findIndex(text => text.startsWith('CREATE TABLE users'));
  assert.match(sql[ddl - 2], /pg_advisory_xact_lock/);
  assert.equal(sql[ddl - 3], 'BEGIN');
  assert.equal(sql[ddl + 1], 'INSERT INTO schema_migrations (name) VALUES ($1)');
  assert.deepEqual(db.calls[ddl + 1][1], ['0001_init.sql']);
  assert.equal(sql[ddl + 2], 'COMMIT');
  assert.ok(db.calls.every(([, params]) => Array.isArray(params)));
});

test('migration giả lập rollback khi SQL lỗi và chặn DB khác trước DDL', async () => {
  const broken = fakeDatabase({ failMigration: true });
  await assert.rejects(runMigrations(broken), /SQL giả lập bị lỗi/);
  assert.equal(broken.calls.at(-1)[0], 'ROLLBACK');
  assert.equal(broken.applied.size, 0);
  assert.equal(broken.released, 1);
  for (const name of ['myfarm_prod', 'postgres', 'other_database']) {
    const db = fakeDatabase({ name });
    await assert.rejects(runMigrations(db), /chỉ được phép dùng database myfarm_test/);
    assert.ok(db.calls.every(([sql]) => !sql.includes('CREATE') && !sql.includes('INSERT')));
    assert.equal(db.released, 1);
  }
});

test('migration lỗi chỉ in mã và tên file an toàn', async () => {
  const db = fakeDatabase({ failMigration: true });
  await assert.rejects(runMigrations(db), error => {
    assert.equal(error.migrationFile, '0001_init.sql');
    assert.match(migrationFailureMessage(error), /UNKNOWN; file: 0001_init.sql/);
    return true;
  });
  assert.match(migrationFailureMessage({ code: '23505', migrationFile: '0002_auth.sql', message: 'fake_password' }),
    /23505; file: 0002_auth.sql/);
  assert.ok(!migrationFailureMessage({ code: 'postgres://fake_password', migrationFile: '../fake_password' }).includes('fake_password'));
});

test('config auth: TTL mặc định/giới hạn và origin công khai không lộ dữ liệu lỗi', () => {
  const base = { DATABASE_URL_TEST: testUrl };
  assert.equal(readConfig(base).sessionTtlDays, 30);
  const config = readConfig({ ...base, SESSION_TTL_DAYS: '7', PUBLIC_APP_URL: 'http://localhost:5174/game' });
  assert.equal(config.sessionTtlDays, 7);
  assert.equal(config.publicAppOrigin, 'http://localhost:5174');
  for (const value of ['', '0', '-1', '401', '1.5', 'secret']) {
    assert.throws(() => readConfig({ ...base, SESSION_TTL_DAYS: value }), /SESSION_TTL_DAYS/);
  }
  for (const value of ['secret', 'file:///repo', 'http://user:secret@example.com']) {
    assert.throws(() => readConfig({ ...base, PUBLIC_APP_URL: value }), error => {
      assert.match(error.message, /PUBLIC_APP_URL/);
      assert.ok(!error.message.includes('secret'));
      return true;
    });
  }
});

test('production bắt buộc PUBLIC_APP_URL trước khởi động', () => {
  const base = { NODE_ENV: 'production', DATABASE_URL_PROD: prodUrl, TRUST_PROXY: 'none' };
  for (const PUBLIC_APP_URL of [undefined, '']) {
    assert.throws(() => readConfig({ ...base, PUBLIC_APP_URL }), /Thiếu biến PUBLIC_APP_URL/);
  }
  for (const PUBLIC_APP_URL of ['secret', 'file:///repo', 'http://user:secret@example.com', ' ']) {
    assert.throws(() => readConfig({ ...base, PUBLIC_APP_URL }), error => {
      assert.match(error.message, /PUBLIC_APP_URL/);
      assert.ok(!error.message.includes('secret'));
      return true;
    });
  }
  assert.equal(readConfig({ ...base, PUBLIC_APP_URL: 'https://game.example' }).publicAppOrigin, 'https://game.example');
});
