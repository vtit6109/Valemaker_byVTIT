import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assertTestDatabaseUrl, readConfig } from '../server/config.js';
import { runMigrations, migrationFailureMessage } from '../server/migrate.js';
import { getClientIp } from '../server/index.js';
import { createApp } from '../server/app.js';
import { createAuthMemoryDb } from './helpers/authMemoryDb.mjs';

const prod = 'postgres://u:secret@localhost/myfarm_prod';
const dev = 'postgres://u:secret@localhost/myfarm_test';
test('migration production cần cả hai điều kiện và kiểm DB thật trước DDL', async () => {
  assert.throws(() => assertTestDatabaseUrl(prod, true, false));
  assert.throws(() => assertTestDatabaseUrl(prod, false, true));
  assert.throws(() => assertTestDatabaseUrl(prod));
  assert.doesNotThrow(() => assertTestDatabaseUrl(prod, true, true));
  assert.throws(() => assertTestDatabaseUrl(prod + '?Database=other', true, true));
  for (const name of ['myfarm_test', 'myfarm_prod']) {
    const calls = [];
    const client = { query: async sql => { calls.push(sql); return { rows: sql.startsWith('SELECT current_database') ? [{ name }] : [] }; }, release() {} };
    const db = { pool: { connect: async () => client } };
    if (name === 'myfarm_test') {
      await assert.rejects(runMigrations(db, { production: true, prodFlag: true }));
      assert.ok(!calls.some(sql => sql.includes('CREATE')));
    } else assert.equal((await runMigrations(db, { production: true, prodFlag: true })).length, 3);
  }
  assert.match(migrationFailureMessage({}, true), /myfarm_prod/);
});

test('Cloudflare chỉ được tin từ socket loopback và IP hợp lệ', () => {
  const headers = new Headers({ 'CF-Connecting-IP': '2001:db8::1', 'X-Forwarded-For': '203.0.113.9' });
  for (const socket of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(getClientIp(socket, headers, 'cloudflare'), '2001:db8::1');
  assert.equal(getClientIp('192.0.2.1', headers, 'cloudflare'), '192.0.2.1');
  assert.equal(getClientIp('127.0.0.1', headers), '127.0.0.1');
  headers.set('CF-Connecting-IP', 'garbage');
  assert.equal(getClientIp('127.0.0.1', headers, 'cloudflare'), '127.0.0.1');
  assert.throws(() => readConfig({ DATABASE_URL_TEST: dev, TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
});

test('đăng ký và đăng nhập giới hạn theo IP Cloudflare', async () => {
  const app = createApp(createAuthMemoryDb(), { getClientIp: c => getClientIp('127.0.0.1', c.req.raw.headers, 'cloudflare') });
  const post = (route, ip, username, password = 'strong password') => app.request('/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ username, password }),
  });
  for (let i = 0; i < 5; i++) assert.equal((await post('register', '192.0.2.1', 'farmer_' + i)).status, 201);
  assert.equal((await post('register', '192.0.2.1', 'farmer_six')).status, 429);
  assert.equal((await post('register', '192.0.2.2', 'farmer_other')).status, 201);
  for (let i = 0; i < 5; i++) assert.equal((await post('login', '192.0.2.1', 'farmer_0', 'wrong password')).status, 401);
  assert.equal((await post('login', '192.0.2.1', 'farmer_0', 'wrong password')).status, 429);
  assert.equal((await post('login', '192.0.2.2', 'farmer_0')).status, 200);
});

test('static cache, MIME, API và đường dẫn an toàn', async () => {
  const root = await mkdtemp(resolve('server/.static-test-'));
  try {
    await mkdir(root + '/assets');
    await writeFile(root + '/index.html', 'game');
    await writeFile(root + '/assets/main-AbCd1234.js', 'js');
    for (const ext of ['glb', 'json', 'wasm', 'png', 'ktx2']) await writeFile(root + '/assets/a.' + ext, 'data');
    await writeFile(root + '/.env', 'secret');
    await symlink(resolve('server/config.js'), root + '/assets/escape.js');
    const app = createApp({ query: async () => ({ rows: [] }) }, { staticDir: root });
    let response = await app.request('/');
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'same-origin');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    response = await app.request('/assets/main-AbCd1234.js');
    assert.match(response.headers.get('cache-control'), /immutable/);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    const report = createApp({ query: async () => ({ rows: [] }) }, { staticDir: root, cspReportOnly: readConfig({ DATABASE_URL_TEST: dev, CSP_REPORT_ONLY: '1' }).cspReportOnly });
    const reportResponse = await report.request('/');
    assert.equal(reportResponse.headers.get('content-security-policy'), null);
    assert.match(reportResponse.headers.get('content-security-policy-report-only'), /frame-ancestors 'none'/);
    const health = await app.request('/api/health');
    assert.equal(health.headers.get('content-security-policy'), null);
    assert.equal(health.headers.get('content-security-policy-report-only'), null);
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    for (const [ext, mime] of Object.entries({ glb: 'model/gltf-binary', json: 'application/json', wasm: 'application/wasm', png: 'image/png', ktx2: 'image/ktx2' })) {
      response = await app.request('/assets/a.' + ext);
      assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), new RegExp(mime));
      assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
    }
    for (const path of ['/.env', '/../package.json', '/%2e%2e/server/config.js', '/assets/%2e%2e%2f.env', '/assets/escape.js']) assert.equal((await app.request(path)).status, 404, path);
    response = await app.request('/api/khong-co'); assert.equal(response.status, 404); assert.match(response.headers.get('content-type'), /json/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
