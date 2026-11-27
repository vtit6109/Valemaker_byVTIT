import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { createSaveMemoryDb } from './helpers/saveMemoryDb.mjs';
import { SAVE_VERSION } from '../src/save/saveVersion.js';
import { farmName, farmId } from '../server/farms/routes.js';

async function setup() {
  const db = createSaveMemoryDb(), app = createApp(db);
  const register = async name => {
    const r = await app.request('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: name, password: 'Lua chin vang 42!' }) });
    assert.equal(r.status, 201);
    return r.headers.get('set-cookie').split(';')[0];
  };
  const call = (cookie, method, path, body) => app.request(path, { method,
    headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { db, app, register, call };
}

test('T-060: tên và id nông trại', () => {
  assert.equal(farmName('  Vườn   ven sông '), 'Vườn ven sông');
  for (const bad of ['', '   ', 'x'.repeat(41), 7, null, 'a\u0001b']) assert.equal(farmName(bad), null);
  assert.equal(farmId('12'), 12);
  for (const bad of ['0', '01', '1e3', '-1', '1.5', 'abc', '99999999999999999']) assert.equal(farmId(bad), null);
});

test('T-060 API: nông trại đầu tiên tự tạo, tối đa 5, đổi tên, xóa cần xác nhận, không xóa cái cuối', async () => {
  const { register, call } = await setup();
  const a = await register('farm_a'), b = await register('farm_b');
  const first = await (await call(a, 'GET', '/api/farms')).json();
  assert.equal(first.limit, 5);
  assert.deepEqual(first.farms.map(f => f.name), ['Nông trại 1']);
  assert.equal((await (await call(a, 'GET', '/api/farms')).json()).farms.length, 1, 'gọi lại không tạo trùng');
  const ids = [first.farms[0].id];
  for (let n = 2; n <= 5; n++) {
    const r = await call(a, 'POST', '/api/farms', { name: `Vườn ${n}` });
    assert.equal(r.status, 201);
    ids.push((await r.json()).farm.id);
  }
  const sixth = await call(a, 'POST', '/api/farms', { name: 'Thừa' });
  assert.equal(sixth.status, 409);
  assert.match((await sixth.json()).error, /Tối đa 5/);
  assert.equal((await call(a, 'POST', '/api/farms', { name: '' })).status, 400);
  const renamed = await call(a, 'PATCH', `/api/farms/${ids[1]}`, { name: 'Đồi chè' });
  assert.equal((await renamed.json()).farm.name, 'Đồi chè');
  // Người khác không thấy/đổi/xóa/lưu được nông trại của A.
  assert.equal((await call(b, 'PATCH', `/api/farms/${ids[1]}`, { name: 'Cướp' })).status, 404);
  assert.equal((await call(b, 'DELETE', `/api/farms/${ids[1]}`, { confirmName: 'Đồi chè' })).status, 404);
  assert.equal((await call(b, 'GET', `/api/save?farm=${ids[1]}`)).status, 404);
  assert.equal((await call(b, 'PUT', `/api/save?farm=${ids[1]}`, { save: { version: SAVE_VERSION }, baseRevision: null })).status, 404);
  assert.equal((await call(a, 'GET', '/api/save?farm=abc')).status, 404);
  assert.equal((await call(a, 'DELETE', `/api/farms/${ids[1]}`, { confirmName: 'sai' })).status, 400);
  const deleted = await call(a, 'DELETE', `/api/farms/${ids[1]}`, { confirmName: 'Đồi chè' });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).farms.length, 4);
  // Xóa rồi thì tạo lại được (ô trống).
  assert.equal((await call(a, 'POST', '/api/farms', { name: 'Mới' })).status, 201);
  const only = (await (await call(b, 'GET', '/api/farms')).json()).farms[0];
  const last = await call(b, 'DELETE', `/api/farms/${only.id}`, { confirmName: only.name });
  assert.equal(last.status, 409, 'không xóa nông trại cuối cùng');
});

test('T-060 API: mỗi nông trại một bản lưu riêng; không ?farm = nông trại đầu tiên', async () => {
  const { register, call } = await setup();
  const a = await register('farm_save');
  const [main] = (await (await call(a, 'GET', '/api/farms')).json()).farms;
  const second = (await (await call(a, 'POST', '/api/farms', { name: 'Thứ hai' })).json()).farm;
  const put = (path, marker) => call(a, 'PUT', path, { save: { version: SAVE_VERSION, marker }, baseRevision: null });
  assert.equal((await put('/api/save', 'chính')).status, 200);
  assert.equal((await put(`/api/save?farm=${second.id}`, 'phụ')).status, 200);
  assert.equal((await (await call(a, 'GET', `/api/save?farm=${main.id}`)).json()).save.marker, 'chính');
  assert.equal((await (await call(a, 'GET', `/api/save?farm=${second.id}`)).json()).save.marker, 'phụ');
  const listed = (await (await call(a, 'GET', '/api/farms')).json()).farms;
  assert.ok(listed.every(f => typeof f.updatedAt === 'string'));
  await call(a, 'DELETE', `/api/farms/${second.id}`, { confirmName: 'Thứ hai' });
  assert.equal((await call(a, 'GET', `/api/save?farm=${second.id}`)).status, 404, 'xóa nông trại xóa luôn bản lưu');
});
