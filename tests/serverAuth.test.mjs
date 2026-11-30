import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { validateUsername, validatePassword, validateEmail, normalizeEmail } from '../server/auth/rules.js';
import { hashPassword, verifyPassword } from '../server/auth/password.js';
import { createApp } from '../server/app.js';
import { readConfig } from '../server/config.js';
import { requireUser } from '../server/auth/session.js';
import { createLoginLimiter, createRegisterLimiter } from '../server/auth/rateLimit.js';
import { createAuthMemoryDb } from './helpers/authMemoryDb.mjs';
import { assertAuthFlow } from './helpers/authFlow.mjs';

test('auth luật thuần: tên, mật khẩu và email biên hợp lệ/không hợp lệ', () => {
  for (const value of ['abc', 'Lua_9.chin', 'a'.repeat(20)]) assert.equal(validateUsername(value), null);
  for (const value of [null, 123, '', 'ab', 'a'.repeat(21), 'có_dấu', 'a b', ' name', 'name ', 'a-b', 'abc\n', 'ROOT', 'Admin', 'myfarm', 'system']) {
    assert.equal(typeof validateUsername(value), 'string');
  }
  for (const value of ['12345678', 'x'.repeat(72), '🌾'.repeat(8), ' spaced password ']) assert.equal(validatePassword(value, 'farmer'), null);
  for (const value of [null, 123, '', 'short', 'x'.repeat(73), ' '.repeat(10), '\t\n'.repeat(5), 'FARMER12']) {
    assert.equal(typeof validatePassword(value, 'farmer12'), 'string');
  }
  for (const value of [undefined, null, '', 'a@b.vn', ' A.B@EXAMPLE.COM ']) assert.equal(validateEmail(value), null);
  for (const value of [12, ' ', 'a@b', 'a b@c.vn', 'a@@b.vn', '@b.vn', 'a'.repeat(250) + '@b.vn']) assert.equal(typeof validateEmail(value), 'string');
  assert.equal(normalizeEmail(' A.B@EXAMPLE.COM '), 'a.b@example.com');
  assert.equal(normalizeEmail(undefined), null);
});

test('auth scrypt: salt ngẫu nhiên, ghi tham số, kiểm đúng/sai và hash lỗi', async () => {
  const password = '🌾Lua chin 2026!';
  const first = await hashPassword(password), second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.match(first, /^scrypt\$32768\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password + 'x', first), false);
  for (const value of [null, '', 'invalid', first.replace('32768', '999999999'), first + '$', first.slice(0, -1)]) {
    assert.equal(await verifyPassword(password, value), false);
  }
});

test('auth API bộ nhớ: vòng tài khoản/session, trùng tên/email, giới hạn sai, hết hạn', async () => {
  const db = createAuthMemoryDb();
  let now = Date.now();
  const app = createApp(db, { now: () => now });
  const query = db.query;
  const inspectDb = { query: async (sql, params) => sql.startsWith('SELECT id_hash')
    ? { rows: [...db.sessions].filter(([, s]) => s.user_id === params[0]).map(([id_hash]) => ({ id_hash })) }
    : query(sql, params) };
  await assertAuthFlow(app, inspectDb, 't041_farmer', {
    expireSession: async hash => { db.sessions.get(hash).expires_at = new Date(now - 1); },
    advanceTime: ms => { now += ms; },
  });
  assert.ok(db.calls.every(([, params]) => Array.isArray(params)));
  const user = [...db.users.values()][0];
  assert.match(user.password_hash, /^scrypt\$/);
  assert.ok(!user.password_hash.includes('Lua chin'));
});

test('auth API: CSRF, JSON/object, giới hạn byte thật và cookie production', async () => {
  const app = createApp(createAuthMemoryDb(), { production: true, sessionTtlDays: 7, publicAppOrigin: 'https://game.example' });
  const request = (body, headers = {}, path = '/api/auth/logout') => app.request(`https://api.example${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body,
  });
  for (const origin of ['', 'https://game.example.evil', 'null', 'http://game.example', 'https://other.example', 'https://api.example']) {
    assert.equal((await request('{}', { Origin: origin })).status, 403);
  }
  assert.equal((await request('{}', { Origin: 'https://game.example' })).status, 204);
  assert.equal((await request('{}', { 'Content-Type': 'text/plain' })).status, 415);
  for (const value of ['invalid', ' ', 'null', '[]', '123', '"text"']) assert.equal((await request(value)).status, 400);
  for (const body of [undefined, '']) {
    for (const origin of [undefined, 'https://game.example']) {
      assert.equal((await request(body, origin ? { Origin: origin } : {})).status, 204);
    }
    assert.equal((await request(body, { Origin: 'https://other.example' })).status, 403);
    assert.equal((await request(body, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await request(body, {}, '/api/auth/login')).status, 400);
    assert.equal((await request(body, {}, '/api/auth/register')).status, 400);
  }
  assert.equal((await app.request('https://api.example/api/auth/logout', { method: 'POST' })).status, 415);
  const exact = JSON.stringify({ padding: 'x'.repeat(16370) });
  assert.equal(Buffer.byteLength(exact), 16384);
  assert.equal((await request(exact)).status, 204);
  for (const headers of [{}, { 'Content-Length': '1' }]) {
    assert.equal((await request(JSON.stringify({ padding: '🌾'.repeat(5000) }), headers)).status, 413);
  }
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(8192)); },
    cancel() { cancelled = true; },
  });
  const streamed = await app.request('https://api.example/api/auth/logout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half',
  });
  assert.equal(streamed.status, 413);
  assert.equal(cancelled, true);
  const reg = await request(JSON.stringify({ username: 'secure_farmer', password: 'strong password' }), {}, '/api/auth/register');
  assert.equal(reg.status, 201);
  assert.match(reg.headers.get('set-cookie'), /^__Host-myfarm_session=[^;]+;/);
  assert.match(reg.headers.get('set-cookie'), /Path=\//);
  assert.match(reg.headers.get('set-cookie'), /HttpOnly/);
  assert.match(reg.headers.get('set-cookie'), /SameSite=Lax/);
  assert.doesNotMatch(reg.headers.get('set-cookie'), /Domain=/i);
  assert.match(reg.headers.get('set-cookie'), /Secure/);
  const token = reg.headers.get('set-cookie').split(';')[0].split('=')[1];
  assert.equal((await app.request('https://api.example/api/auth/me', { headers: { Cookie: 'myfarm_session=' + token } })).status, 401);
  assert.equal((await app.request('https://api.example/api/auth/me', { headers: { Cookie: '__Host-myfarm_session=' + token } })).status, 200);
  assert.match(reg.headers.get('set-cookie'), /Max-Age=604800/);
  const logout = await request('{}');
  assert.match(logout.headers.get('set-cookie'), /^__Host-myfarm_session=/);
  assert.match(logout.headers.get('set-cookie'), /HttpOnly/);
  assert.match(logout.headers.get('set-cookie'), /Secure/);
  assert.match(logout.headers.get('set-cookie'), /SameSite=Lax/);
});

test('auth Origin: alias localhost ↔ 127.0.0.1 chỉ ngoài production, giữ đúng scheme/port', async () => {
  for (const nodeEnv of [undefined, 'development', 'test', 'production']) {
    for (const scheme of ['http', 'https']) {
      for (const hostname of ['localhost', '127.0.0.1']) {
        const alias = hostname === 'localhost' ? '127.0.0.1' : 'localhost';
        const configured = `${scheme}://${hostname}:5174`;
        const config = readConfig({ NODE_ENV: nodeEnv, PUBLIC_APP_URL: configured,
          DATABASE_URL_TEST: 'postgres://test@localhost/myfarm_test',
          DATABASE_URL_PROD: 'postgres://test@localhost/myfarm_prod', TRUST_PROXY: 'none' });
        const app = createApp(createAuthMemoryDb(), config);
        const post = origin => app.request('http://127.0.0.1:8787/api/auth/logout', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
        });
        assert.equal((await post(configured)).status, 204);
        assert.equal((await post(`${scheme}://${alias}:5174`)).status, nodeEnv === 'production' ? 403 : 204);
        assert.equal((await post('http://127.0.0.1:8787')).status, nodeEnv === 'production' ? 403 : 204);
        for (const origin of [`${scheme}://${alias}:5175`, `${scheme === 'http' ? 'https' : 'http'}://${alias}:5174`,
          `${scheme}://localhost.evil:5174`, `${scheme}://127.0.0.2:5174`, `${scheme}://[::1]:5174`, 'null']) {
          assert.equal((await post(origin)).status, 403, `${nodeEnv}: ${origin}`);
        }
      }
    }
  }
  for (const publicAppOrigin of [undefined, 'http://game.example:5174']) {
    const app = createApp(createAuthMemoryDb(), { publicAppOrigin });
    for (const origin of ['http://localhost:5174', 'http://127.0.0.1:5174']) {
      assert.equal((await app.request('http://127.0.0.1:8787/api/auth/logout', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
      })).status, 403);
    }
  }
});

test('auth API: lỗi đầu vào, đăng nhập tên không tồn tại/Google, cookie giả, lỗi DB an toàn', async () => {
  const db = createAuthMemoryDb();
  const app = createApp(db);
  const post = (route, data) => app.request(`/api/auth/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  for (const body of [{}, { username: 'admin', password: 'password123' }, { username: 'farmer', password: 'short' },
    { username: 'farmer', password: 'password123', email: 'invalid' }]) {
    assert.equal((await post('register', body)).status, 400);
  }
  db.users.set('google', { id: 'google', username: 'google_user', email: null, password_hash: null });
  for (const username of ['absent_user', 'google_user', "' OR 1=1 --", null]) {
    const response = await post('login', { username, password: 'password123' });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  for (const cookie of [undefined, '', 'other_cookie=present', 'myfarm_session=', 'myfarm_session=bad', 'myfarm_session=' + 'a'.repeat(43)]) {
    const response = await app.request('/api/auth/me', { headers: cookie === undefined ? {} : { Cookie: cookie } });
    assert.equal(response.status, 401);
    if (cookie?.startsWith('myfarm_session=')) assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
    else assert.equal(response.headers.get('set-cookie'), null);
  }
  const broken = createApp({ query: async () => { throw new Error('password_hash secret connection'); } });
  const response = await broken.request('/api/auth/me', { headers: { Cookie: 'myfarm_session=' + 'a'.repeat(43) } });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { ok: false, error: 'Máy chủ gặp lỗi.' });
});

test('requireUser dùng lại ngoài auth và limiter tách IP/tên, hết 15 phút', async () => {
  const db = createAuthMemoryDb();
  const app = createApp(db);
  app.get('/api/protected', requireUser(db), c => c.json({ user: c.get('user') }));
  const registered = await app.request('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'protected_farmer', password: 'strong password' }),
  });
  const guest = await app.request('/api/protected');
  assert.equal(guest.status, 401);
  assert.equal(guest.headers.get('set-cookie'), null);
  assert.equal((await app.request('/api/protected', { headers: { Cookie: registered.headers.get('set-cookie').split(';')[0] } })).status, 200);
  let now = 1000;
  const limiter = createLoginLimiter(() => now);
  for (let i = 0; i < 5; i++) assert.equal(limiter.fail('ip1', 'user'), 0);
  assert.equal(limiter.wait('ip1', 'user'), 900);
  assert.equal(limiter.wait('ip2', 'user'), 0);
  assert.equal(limiter.wait('ip1', 'other'), 0);
  now += 899001;
  assert.equal(limiter.wait('ip1', 'user'), 1);
  now += 999;
  assert.equal(limiter.wait('ip1', 'user'), 0);
  limiter.fail('ip1', 'user');
  limiter.reset('ip1', 'user');
  assert.equal(limiter.wait('ip1', 'user'), 0);
});

test('auth limiter: đầy 10.000 khóa vẫn nhận khóa mới, loại khóa cũ nhất và giới hạn 100 khóa/IP', () => {
  const limiter = createLoginLimiter(() => 1000);
  for (let i = 0; i < 10_000; i++) {
    for (let j = 0; j < 5; j++) limiter.fail(`ip${i}`, 'user');
  }
  assert.equal(limiter.wait('ip0', 'user'), 900);
  // Thêm lỗi không đổi thứ tự chèn của khóa cũ nhất.
  limiter.fail('ip0', 'user');
  assert.equal(limiter.wait('fresh_ip', 'user'), 0);
  for (let j = 0; j < 5; j++) limiter.fail('fresh_ip', 'user');
  assert.equal(limiter.wait('ip0', 'user'), 0);
  assert.equal(limiter.wait('ip1', 'user'), 900);
  assert.equal(limiter.wait('fresh_ip', 'user'), 900);

  const perIp = createLoginLimiter(() => 1000);
  for (const ip of ['attacker', 'other']) {
    for (let j = 0; j < 5; j++) perIp.fail(ip, 'oldest');
  }
  for (let i = 1; i < 20; i++) perIp.fail('attacker', `user${i}`);
  assert.equal(perIp.wait('attacker', 'oldest'), 900);
  // IP đầy 20 khóa: chỉ IP đó phải chờ với tên mới; khóa đang bị chặn của nó KHÔNG bị đẩy ra.
  assert.equal(perIp.fail('attacker', 'fresh'), 900);
  assert.equal(perIp.wait('attacker', 'fresh'), 900);
  assert.equal(perIp.wait('attacker', 'oldest'), 900);
  assert.equal(perIp.wait('attacker', 'user1'), 0); // tên đã theo dõi, chưa đủ 5 lần
  assert.equal(perIp.wait('other', 'oldest'), 900);
  assert.equal(perIp.wait('other', 'newname'), 0);
  // Reset bỏ khóa khỏi chỉ mục IP, nhường chỗ cho đúng một tên mới.
  perIp.reset('attacker', 'user1');
  assert.equal(perIp.wait('attacker', 'replacement'), 0);
  perIp.fail('attacker', 'replacement');
  assert.equal(perIp.wait('attacker', 'another'), 900);
});

test('auth API: tên sai định dạng không bị đếm; user mới vẫn đăng nhập khi Map đầy', async () => {
  const db = createAuthMemoryDb();
  let ip = 'fresh_ip';
  const app = createApp(db, { getClientIp: () => ip });
  const post = (route, username, password) => app.request(`/api/auth/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  });
  assert.equal((await post('register', 'fresh_farmer', 'strong password')).status, 201);
  const callsBefore = db.calls.length;
  for (const username of [null, 123, 'bad name', 'x'.repeat(21), 'admin']) {
    for (let i = 0; i < 6; i++) assert.equal((await post('login', username, null)).status, 401);
  }
  assert.equal(db.calls.length, callsBefore);
  // Mật khẩu sai kiểu tránh 10.000 lần scrypt, vẫn đi qua nhánh limiter.fail thật.
  for (let i = 0; i < 10_000; i++) {
    ip = `ip${Math.floor(i / 20)}`;
    assert.equal((await post('login', `absent_${i}`, null)).status, 401);
  }
  ip = 'fresh_ip';
  const loggedIn = await post('login', 'fresh_farmer', 'strong password');
  assert.equal(loggedIn.status, 200);
  assert.equal((await loggedIn.json()).user.username, 'fresh_farmer');
  assert.match(loggedIn.headers.get('set-cookie'), /myfarm_session=/);
});

test('auth API: tạo lại dummy hash sau lỗi tạm thời, đăng nhập tiếp vẫn hoạt động', async t => {
  const app = createApp(createAuthMemoryDb());
  const post = (route, username) => app.request(`/api/auth/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'strong password' }),
  });
  assert.equal((await post('register', 'retry_farmer')).status, 201);
  // Giả lập lỗi tạo salt ở lần hash giả đầu tiên, không thêm hook vào mã production.
  const randomBytes = t.mock.method(crypto, 'randomBytes', () => { throw new Error('temporary random failure'); });
  syncBuiltinESMExports();
  try {
    assert.equal((await post('login', 'absent_user')).status, 500);
  } finally {
    randomBytes.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal((await post('login', 'retry_farmer')).status, 200);
  assert.equal((await post('login', 'absent_user')).status, 401);
});

test('auth API: limiter lấy IP adapter, gộp tên hoa thường và không tin header giả', async () => {
  let ip = '127.0.0.2';
  const app = createApp(createAuthMemoryDb(), { getClientIp: () => ip });
  const login = (username, forwarded = '203.0.113.1') => app.request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': forwarded },
    body: JSON.stringify({ username, password: 'wrong password' }),
  });
  for (let i = 0; i < 5; i++) assert.equal((await login('absent_user')).status, 401);
  assert.equal((await login('ABSENT_USER', '203.0.113.2')).status, 429);
  assert.equal((await login('other_user')).status, 401);
  ip = '127.0.0.3';
  assert.equal((await login('absent_user')).status, 401);
});

test('register limiter: 5 lần/giờ theo IP, thời gian chờ làm tròn, không kéo dài khi bị chặn', () => {
  let now = 1000;
  const limiter = createRegisterLimiter(() => now);
  for (let i = 0; i < 5; i++) assert.equal(limiter.take('ip1'), 0);
  assert.equal(limiter.take('ip1'), 3600);
  assert.equal(limiter.take('ip2'), 0);
  now += 3_599_001;
  assert.equal(limiter.take('ip1'), 1);
  now += 999;
  assert.equal(limiter.take('ip1'), 0);
  for (let i = 0; i < 4; i++) assert.equal(limiter.take('ip1'), 0);
  assert.equal(limiter.take('ip1'), 3600);
});

test('register limiter: bộ nhớ tối đa 10.000 IP, loại khóa cũ nhất và dọn hết hạn', () => {
  let now = 0;
  const limiter = createRegisterLimiter(() => now);
  for (let i = 0; i < 10_000; i++) {
    for (let j = 0; j < 5; j++) assert.equal(limiter.take(`ip${i}`), 0);
  }
  assert.equal(limiter.take('ip0'), 3600);
  assert.equal(limiter.take('new_ip'), 0);
  assert.equal(limiter.take('ip1'), 3600);
  assert.equal(limiter.take('ip0'), 0); // Khóa cũ nhất đã bị loại để nhận IP mới.
  now = 3_600_000;
  for (const ip of ['ip1', 'ip9999', 'new_ip']) {
    for (let j = 0; j < 5; j++) assert.equal(limiter.take(ip), 0);
    assert.equal(limiter.take(ip), 3600);
  }
});

test('register API: đếm thành công/lỗi, 429 trước đọc body/hash/SQL, bỏ qua header IP giả', async () => {
  let now = 0, ip = 'socket1';
  const db = createAuthMemoryDb();
  const app = createApp(db, { now: () => now, getClientIp: () => ip });
  const credentials = JSON.stringify({ username: 'register_limit', password: 'strong password' });
  let fakeHeaderId = 0;
  const post = (body, extra = {}) => app.request('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Forwarded-For': `203.0.113.${++fakeHeaderId}`, 'CF-Connecting-IP': `203.0.113.${fakeHeaderId}`, ...extra }, body,
  });
  assert.equal((await post(credentials)).status, 201);
  assert.equal((await post(credentials)).status, 409);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post('invalid')).status, 400);
  assert.equal((await post('{}', { 'Content-Type': 'text/plain' })).status, 415);
  const callsBefore = db.calls.length;
  const blocked = await post(credentials);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('Retry-After'), '3600');
  assert.equal(blocked.headers.get('Cache-Control'), 'no-store');
  assert.equal((await blocked.json()).retryAfter, 3600);
  let reads = 0;
  const stream = new ReadableStream({ pull() { reads++; } }, { highWaterMark: 0 });
  const response = await app.request('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half',
  });
  assert.equal(response.status, 429);
  assert.equal(reads, 0);
  assert.equal(db.calls.length, callsBefore);
  // Đăng nhập vẫn được; thành công không xóa giới hạn đăng ký.
  assert.equal((await app.request('/api/auth/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: credentials })).status, 200);
  assert.equal((await post('{}')).status, 429);
  ip = 'socket2';
  assert.equal((await post('{}')).status, 400);
  ip = 'socket1';
  now = 3_599_999;
  assert.equal((await post('{}')).headers.get('Retry-After'), '1');
  now++;
  assert.equal((await post('{}')).status, 400);
});

test('register API: yêu cầu đồng thời vẫn chỉ nhận 5 lượt cho cùng socket IP', async () => {
  const app = createApp(createAuthMemoryDb(), { getClientIp: () => 'one_socket' });
  const responses = await Promise.all(Array.from({ length: 10 }, () => app.request('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  })));
  assert.deepEqual(responses.map(response => response.status), [400, 400, 400, 400, 400, 429, 429, 429, 429, 429]);
});

test('production Origin: Host giả không mở rộng allowlist, thiếu cấu hình cũng không tin Host', async () => {
  for (const publicAppOrigin of ['https://game.example', undefined]) {
    const app = createApp(createAuthMemoryDb(), { production: true, publicAppOrigin });
    for (const host of ['api.example', 'evil.example']) {
      for (const origin of [`https://${host}`, 'https://game.example', 'https://game.example:444', 'https://game.example/']) {
        const response = await app.request(`https://${host}/api/auth/logout`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Host: host,
            'X-Forwarded-Host': 'evil.example' }, body: '{}',
        });
        assert.equal(response.status, publicAppOrigin && origin === publicAppOrigin ? 204 : 403);
      }
    }
    // Client nội bộ không gửi Origin vẫn theo chính sách hiện có.
    assert.equal((await app.request('https://api.example/api/auth/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).status, 204);
  }
});
