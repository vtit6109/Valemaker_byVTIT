import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { createSaveMemoryDb } from './helpers/saveMemoryDb.mjs';
import { assertSaveFlow } from './helpers/saveFlow.mjs';
import { SAVE_VERSION } from '../src/save/saveVersion.js';
import { SAVE_VERSION as migrationVersion } from '../src/save/migrateSave.ts';

test('save API memory: tạo/đọc/update nguyên tử, 409, cách ly tài khoản, 401, 413', async () => {
  await assertSaveFlow(createApp(createSaveMemoryDb()), 't043memory');
});

test('save API: luật version dùng chung; body/revision/Origin/JSON và byte thực', async () => {
  assert.equal(SAVE_VERSION, migrationVersion);
  const db = createSaveMemoryDb(), app = createApp(db, { publicAppOrigin: 'http://localhost:5174' });
  const { a, put } = await assertSaveFlow(app, 't043guards');
  for (const value of [null, [], 'abc', {}, { version: 0 }, { version: 1.1 }, { version: '1' }, { version: SAVE_VERSION + 1 }]) {
    assert.equal((await put(a, value, 2)).status, 400);
  }
  for (const revision of [undefined, 0, -1, '2', 1.5, Number.MAX_SAFE_INTEGER + 1, {}, []]) {
    assert.equal((await put(a, { version: 1 }, revision)).status, 400);
  }
  const request = (body, headers = {}) => app.request('/api/save', { method: 'PUT',
    headers: { Cookie: a, 'Content-Type': 'application/json', ...headers }, body,
  });
  for (const body of ['', '{bad', 'null', '[]', '2']) assert.equal((await request(body)).status, 400);
  assert.equal((await request('{}', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await request('{}', { Origin: 'https://attacker.test' })).status, 403);
  assert.equal((await request('{}', { Origin: 'http://127.0.0.1:5174' })).status, 400); // dev alias passed guard
  // UTF-8 byte count, no reliance on Content-Length.
  const before = structuredClone(db.saves);
  assert.equal((await request(JSON.stringify({ save: { version: 1, text: '🌱'.repeat(262144) }, baseRevision: 2 }), { 'Content-Length': '1' })).status, 413);
  assert.deepEqual(db.saves, before);
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(1024 * 1024)); c.enqueue(new Uint8Array(1)); c.close(); } });
  assert.equal((await app.request('/api/save', { method: 'PUT', headers: { Cookie: a, 'Content-Type': 'application/json' }, body: stream, duplex: 'half' })).status, 413);
  assert.equal((await app.request('/api/save', { headers: { Cookie: a } })).headers.get('cache-control'), 'no-store');
});

test('save API: từ chối chưa đăng nhập trước khi đọc/kiểm JSON 1 MB', async () => {
  const app = createApp(createSaveMemoryDb());
  let reads = 0;
  const body = new ReadableStream({ pull(c) { reads++; c.enqueue(new Uint8Array(1024 * 1024 + 1)); c.close(); } }, { highWaterMark: 0 });
  const response = await app.request('/api/save', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, duplex: 'half' });
  assert.equal(response.status, 401); assert.equal(reads, 0);
  for (const raw of ['{bad', 'x'.repeat(1024 * 1024 + 1)]) {
    assert.equal((await app.request('/api/save', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: raw })).status, 401);
  }
});

test('save production: chỉ Origin công khai được ghi, không tin origin từ Host', async () => {
  const db = createSaveMemoryDb();
  const app = createApp(db, { production: true, publicAppOrigin: 'https://game.example' });
  const registered = await app.request('https://api.example/api/auth/register', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://game.example' },
    body: JSON.stringify({ username: 'origin_farmer', password: 'strong password' }),
  });
  assert.equal(registered.status, 201);
  const cookie = registered.headers.get('set-cookie').split(';')[0];
  for (const host of ['api.example', 'evil.example']) {
    for (const origin of [`https://${host}`, 'https://game.example:444', 'https://game.example']) {
      const response = await app.request(`https://${host}/api/save`, { method: 'PUT',
        headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: origin, Host: host },
        body: JSON.stringify({ save: { version: SAVE_VERSION }, baseRevision: null }),
      });
      assert.equal(response.status, origin === 'https://game.example' ? (host === 'api.example' ? 200 : 409) : 403);
    }
  }
  assert.equal(db.saves.size, 1);
});
