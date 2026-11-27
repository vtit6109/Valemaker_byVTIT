import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountState, transitionAccount } from '../src/systems/account/accountState.ts';
import { AuthApiError, createAuthApi } from '../src/net/authApi.js';

const user = { id: 'user-1', username: 'NongDan', email: null };
const json = (status, data, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});

test('accountState: guest → login → đổi tài khoản → guest/logout, không sửa state hay user đầu vào', () => {
  const guest = createAccountState();
  assert.deepEqual(guest, { mode: 'guest', user: null });
  const source = { ...user, password_hash: 'must not enter state' };
  const account = transitionAccount(guest, { type: 'login', user: source });
  assert.deepEqual(account, { mode: 'account', user });
  assert.deepEqual(guest, createAccountState());
  source.username = 'Changed';
  assert.equal(account.user.username, 'NongDan');
  const second = { id: 'user-2', username: 'Khac', email: 'a@b.test' };
  assert.deepEqual(transitionAccount(account, { type: 'login', user: second }), { mode: 'account', user: second });
  assert.deepEqual(transitionAccount(account, { type: 'guest' }), guest);
  assert.deepEqual(transitionAccount(account, { type: 'logout' }), guest);
  assert.deepEqual(account, { mode: 'account', user });
});

test('authApi: GET me, login 200, register 201, logout 204 dùng JSON/same-origin và lọc trường', async () => {
  const calls = [];
  const api = createAuthApi(async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('logout') ? new Response(null, { status: 204 })
      : json(url.endsWith('register') ? 201 : 200, { user: { ...user, password_hash: 'private' } });
  });
  assert.deepEqual(await api.me(), user);
  assert.deepEqual(await api.login({ username: user.username, password: 'password1', extra: 'ignored' }), user);
  assert.deepEqual(await api.register({ username: user.username, password: 'password1', email: 'a@b.test' }), user);
  assert.equal(await api.logout(), null);
  assert.deepEqual(calls.map(call => call.url), ['/api/auth/me', '/api/auth/login', '/api/auth/register', '/api/auth/logout']);
  assert.deepEqual(calls.map(call => call.options.method), ['GET', 'POST', 'POST', 'POST']);
  assert.equal(calls[0].options.body, undefined);
  assert.equal(new Headers(calls[0].options.headers).has('Content-Type'), false);
  assert.deepEqual(JSON.parse(calls[1].options.body), { username: user.username, password: 'password1' });
  assert.deepEqual(JSON.parse(calls[2].options.body), { username: user.username, password: 'password1', email: 'a@b.test' });
  assert.equal(calls[3].options.body, '{}');
  for (const { options } of calls) {
    assert.equal(options.credentials, 'same-origin');
    if (options.body !== undefined) assert.equal(new Headers(options.headers).get('Content-Type'), 'application/json');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted, false);
  }
});

test('authApi: me 401 là khách; login 401, register 409, 429 giữ thông báo và số giây chờ', async () => {
  assert.equal(await createAuthApi(async () => json(401, { error: 'Bạn chưa đăng nhập.' })).me(), null);
  for (const [method, status, error, retryAfter, headers] of [
    ['login', 401, 'Sai tên đăng nhập hoặc mật khẩu', 0, {}],
    ['register', 409, 'Tên đăng nhập đã được sử dụng.', 0, {}],
    ['login', 429, 'Thử đăng nhập quá nhiều lần. Vui lòng chờ.', 90, {}],
    ['login', 429, 'Thử lại sau.', undefined, { 'Retry-After': '45' }],
  ]) {
    const api = createAuthApi(async () => json(status, { error, retryAfter }, headers));
    await assert.rejects(api[method]({ username: 'test', password: 'password1' }), failure => {
      assert.ok(failure instanceof AuthApiError);
      assert.equal(failure.status, status);
      assert.equal(failure.message, error);
      assert.equal(failure.retryAfter, retryAfter ?? 45);
      return true;
    });
  }
});

test('authApi: lỗi mạng, proxy HTML, JSON hỏng và user thiếu không thành đăng nhập', async () => {
  await assert.rejects(createAuthApi(async () => { throw new TypeError('fetch failed'); }).me(), { code: 'network', status: 0 });
  await assert.rejects(createAuthApi(async () => new Response('<html>Bad Gateway</html>', { status: 502 })).me(), { status: 502 });
  for (const body of ['invalid', '{}', '{"user":null}', '{"user":{"id":"1"}}']) {
    await assert.rejects(createAuthApi(async () => new Response(body)).me(), { code: 'response' });
  }
  const api = createAuthApi(async () => json(429, { error: 'Chờ', retryAfter: 'invalid' }));
  await assert.rejects(api.login({}), { retryAfter: 0 });
});

test('authApi: timeout me/POST và body treo đều abort; thành công không bị abort sau đó', async () => {
  for (const action of ['me', 'login', 'register', 'logout']) {
    let signal;
    const api = createAuthApi(async (_, options) => {
      signal = options.signal;
      return new Promise(() => {}); // fetch giả cố ý bỏ qua abort.
    }, { meTimeoutMs: 5, timeoutMs: 5 });
    await assert.rejects(api[action]({ username: 'test', password: 'password1' }), { code: 'timeout' });
    assert.equal(signal.aborted, true);
  }
  const api = createAuthApi(async () => ({ status: 200, ok: true, json: () => new Promise(() => {}) }), { meTimeoutMs: 5 });
  await assert.rejects(api.me(), { code: 'timeout' });
  let signal;
  const fast = createAuthApi(async (_, options) => { signal = options.signal; return json(200, { user }); }, { meTimeoutMs: 5 });
  await fast.me();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(signal.aborted, false);
});
