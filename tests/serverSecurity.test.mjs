import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { readConfig } from '../server/config.js';
import { hashPassword, verifyPassword, activeScryptCount, ScryptBusyError } from '../server/auth/password.js';
import { createLoginLimiter, createRegisterLimiter, ipKey } from '../server/auth/rateLimit.js';
import { jsonGuard } from '../server/jsonGuard.js';
import { createApp } from '../server/app.js';
import { createAuthMemoryDb } from './helpers/authMemoryDb.mjs';

test('production yêu cầu lựa chọn proxy tường minh', () => {
  const base = { NODE_ENV: 'production', DATABASE_URL_PROD: 'postgres://u:p@localhost/myfarm_prod', PUBLIC_APP_URL: 'https://game.example' };
  assert.throws(() => readConfig(base), /Production cần TRUST_PROXY/);
  for (const value of ['none', 'cloudflare']) assert.equal(readConfig({ ...base, TRUST_PROXY: value }).trustProxy, value);
  assert.equal(readConfig({ DATABASE_URL_TEST: 'postgres://u:p@localhost/myfarm_test' }).trustProxy, '');
});

test('scrypt giới hạn toàn tiến trình và giải phóng cả khi lỗi', async () => {
  const hash = await hashPassword('strong password');
  const app = createApp(createAuthMemoryDb());
  const operations = Array.from({ length: 6 }, () => verifyPassword('strong password', hash));
  assert.equal(activeScryptCount(), 6);
  const response = await app.request('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'farmer_busy', password: 'strong password' }) });
  assert.equal(response.status, 503); assert.equal(response.headers.get('Retry-After'), '2');
  assert.equal((await response.json()).error, 'Máy chủ đang bận, thử lại sau ít giây.');
  assert.deepEqual(await Promise.all(operations), Array(6).fill(true));
  assert.equal(activeScryptCount(), 0);
  const checks = await Promise.allSettled(Array.from({ length: 7 }, () => verifyPassword('strong password', hash)));
  assert.equal(checks.filter(result => result.status === 'rejected' && result.reason instanceof ScryptBusyError).length, 1);
  assert.equal(activeScryptCount(), 0);
  await assert.rejects(hashPassword(null), error => !(error instanceof ScryptBusyError));
  assert.equal(activeScryptCount(), 0);
});

test('giới hạn IP gom IPv6 /64 và IPv4 mapped', () => {
  assert.equal(ipKey('2001:db8:1:2:3:4:5:6'), ipKey('2001:db8:1:2::9'));
  assert.equal(ipKey('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(ipKey('::ffff:102:304'), '1.2.3.4');
  const login = createLoginLimiter(() => 0);
  for (let i = 0; i < 20; i++) assert.equal(login.fail('2001:db8:1:2::1', `user${i}`), 0);
  assert.ok(login.wait('2001:db8:1:2::9', 'user20') > 0);
  assert.equal(login.wait('2001:db8:1:3::1', 'user20'), 0);
  const register = createRegisterLimiter(() => 0);
  for (let i = 0; i < 5; i++) assert.equal(register.take('2001:db8:1:2::1'), 0);
  assert.ok(register.take('2001:db8:1:2::9') > 0);
});

test('guard quét độ sâu không đệ quy và bỏ qua ký tự trong chuỗi', async () => {
  const app = new Hono();
  app.use('*', jsonGuard({}, { methods: ['POST'], maxBytes: 1024 * 1024, bodyKey: 'body' }));
  app.post('/', c => c.json({ ok: true }));
  const send = body => app.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const nested = n => '{"x":' + '['.repeat(n - 1) + '0' + ']'.repeat(n - 1) + '}';
  assert.equal((await send(nested(64))).status, 200);
  for (const n of [65, 200000]) {
    const response = await send(nested(n));
    assert.equal(response.status, 400); assert.equal((await response.json()).error, 'Dữ liệu lồng quá sâu.');
  }
  assert.equal((await send(JSON.stringify({ text: '\\"' + '['.repeat(100) }))).status, 200);
});

test('log lỗi chỉ chứa metadata an toàn và bỏ query', async () => {
  const error = new Error('postgresql://password secret'); error.code = '23505';
  const app = createApp({ query: async () => { throw error; } });
  const lines = [], original = console.error;
  console.error = (...args) => lines.push(args.join(' '));
  try {
    const response = await app.request('/api/auth/login?password=secret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'farmer', password: 'strong password' }) });
    assert.equal(response.status, 500);
  } finally { console.error = original; }
  assert.deepEqual(lines, ['POST /api/auth/login Error 23505']);
});
