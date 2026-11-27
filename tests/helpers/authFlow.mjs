import assert from 'node:assert/strict';
import { hashToken } from '../../server/auth/session.js';

export async function assertAuthFlow(app, db, username, { expireSession, advanceTime }) {
  const post = (route, body, headers = {}) => app.request(`/api/auth/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const credentials = { username, password: 'Lua chin vang 42!' };
  const registered = await post('register', { ...credentials, email: `${username}@Example.COM` });
  assert.equal(registered.status, 201);
  const payload = await registered.json();
  assert.deepEqual(Object.keys(payload), ['user']);
  assert.deepEqual(Object.keys(payload.user).sort(), ['email', 'id', 'username']);
  assert.equal(payload.user.email, `${username}@example.com`);
  const cookieHeader = registered.headers.get('set-cookie');
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /SameSite=Lax/);
  assert.match(cookieHeader, /Path=\//);
  assert.match(cookieHeader, /Max-Age=2592000/);
  const cookie = cookieHeader.split(';')[0];
  const token = cookie.split('=')[1];
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const me = await app.request('/api/auth/me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), payload);
  assert.equal(me.headers.get('cache-control'), 'no-store');
  const stored = await db.query('SELECT id_hash FROM sessions WHERE user_id = $1', [payload.user.id]);
  assert.deepEqual(stored.rows.map(row => row.id_hash), [hashToken(token)]);
  assert.ok(!JSON.stringify(stored.rows).includes(token));
  assert.equal((await post('register', { ...credentials, username: username.toUpperCase() })).status, 409);
  assert.equal((await post('register', { ...credentials, username: username + 'x', email: `${username}@EXAMPLE.com` })).status, 409);
  // Không gửi body: trường hợp curl chỉ có Content-Type, phải xóa phiên thật.
  const logout = await post('logout', undefined, { Cookie: cookie });
  assert.equal(logout.status, 204);
  assert.equal(await logout.text(), '');
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await app.request('/api/auth/me', { headers: { Cookie: cookie } })).status, 401);
  const loggedIn = await post('login', { ...credentials, username: username.toUpperCase() });
  assert.equal(loggedIn.status, 200);
  assert.deepEqual(await loggedIn.json(), payload);
  const loginCookie = loggedIn.headers.get('set-cookie').split(';')[0];
  assert.notEqual(loginCookie, cookie);
  for (let i = 0; i < 5; i++) {
    const wrong = await post('login', { ...credentials, password: 'wrong password' });
    assert.equal(wrong.status, 401);
    assert.deepEqual(await wrong.json(), { error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  const limited = await post('login', { ...credentials, username: username.toUpperCase(), password: 'wrong password' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await limited.json()).retryAfter, Number(limited.headers.get('retry-after')));
  assert.equal((await post('login', credentials)).status, 429);
  await expireSession(hashToken(loginCookie.split('=')[1]));
  const expired = await app.request('/api/auth/me', { headers: { Cookie: loginCookie } });
  assert.equal(expired.status, 401);
  assert.match(expired.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual((await db.query('SELECT id_hash FROM sessions WHERE user_id = $1', [payload.user.id])).rows, []);
  if (advanceTime) {
    advanceTime(15 * 60 * 1000);
    assert.equal((await post('login', credentials)).status, 200);
  }
  return payload.user;
}
