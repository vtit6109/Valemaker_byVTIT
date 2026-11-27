import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveSync } from '../src/systems/account/saveSync.ts';
import { createSaveApi, SaveApiError } from '../src/net/saveApi.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const meta = { revision: 1, updatedAt: '2026-11-21T00:00:00.000Z' };

test('saveSync thuần: unknown chặn ghi; một request, chỉ giữ bản mới nhất; dùng revision mới', () => {
  const sync = new SaveSync();
  sync.enqueue({ v: 1 }); assert.equal(sync.begin(0), null);
  sync.reset(null); sync.enqueue({ v: 1 });
  const first = sync.begin(0);
  assert.equal(first.baseRevision, null);
  sync.enqueue({ v: 2 }); sync.enqueue({ v: 3 });
  assert.equal(sync.begin(0), null);
  sync.succeed(first, 1);
  const next = sync.begin(0);
  assert.deepEqual(next.save, { v: 3 }); assert.equal(next.baseRevision, 1);
  sync.succeed(next, 2); assert.equal(sync.status, 'saved'); assert.equal(sync.pending, null);
  sync.enqueue({ v: 4 }); const stale = sync.begin(0); sync.block();
  assert.equal(sync.succeed(stale, 3), false); assert.equal(sync.status, 'blocked');
});

test('saveSync: backoff 1/2/4…30 giây, không bị enqueue vượt qua; 409 dừng đến lựa chọn rõ ràng', () => {
  const sync = new SaveSync(); sync.reset(1); let time = 0;
  for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
    sync.enqueue({ time }); const job = sync.begin(time);
    sync.fail(job, { code: 'network' }, time);
    assert.equal(sync.retryAt, time + delay);
    sync.enqueue({ latest: time }); assert.equal(sync.begin(time + delay - 1), null);
    time += delay;
  }
  const job = sync.begin(time); sync.fail(job, { status: 409, revision: 3 }, time);
  sync.enqueue({ latest: true }); assert.equal(sync.begin(time + 100000), null);
  assert.equal(sync.overwrite(), true);
  const overwrite = sync.begin(time); assert.equal(overwrite.baseRevision, 3);
  assert.deepEqual(overwrite.save, { latest: true });
  sync.fail(overwrite, { status: 409, revision: 4 }, time);
  assert.equal(sync.status, 'conflict');
});

test('saveSync: 401/400/413/response khóa gửi, lỗi 500/timeout được thử lại', () => {
  for (const error of [{ status: 401 }, { status: 400 }, { status: 413 }, { code: 'response' }]) {
    const sync = new SaveSync(); sync.reset(1); sync.enqueue({});
    sync.fail(sync.begin(0), error, 0);
    assert.equal(sync.status, 'blocked'); assert.equal(sync.begin(100000), null);
  }
  for (const error of [{ status: 503 }, { code: 'timeout' }]) {
    const sync = new SaveSync(); sync.reset(1); sync.enqueue({});
    sync.fail(sync.begin(0), error, 0); assert.equal(sync.status, 'offline');
    assert.ok(sync.begin(1000));
  }
});

test('saveApi fake fetch: GET/PUT/keepalive, 404/200/409 và không mất revision', async () => {
  const calls = [];
  const api = createSaveApi(async (url, options) => {
    calls.push({ url, options });
    return options.method === 'GET' ? json({ save: { version: 14 }, ...meta }) : json({ ...meta, revision: 2 });
  });
  assert.deepEqual(await api.load(), { save: { version: 14 }, ...meta });
  assert.deepEqual(await api.put({ version: 14 }, 1, { keepalive: true }), { ...meta, revision: 2 });
  assert.equal(calls[0].url, '/api/save'); assert.equal(calls[0].options.headers, undefined);
  assert.equal(calls[0].options.credentials, 'same-origin'); assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[1].options.headers['Content-Type'], 'application/json');
  assert.equal(calls[1].options.keepalive, true);
  assert.deepEqual(JSON.parse(calls[1].options.body), { save: { version: 14 }, baseRevision: 1 });
  assert.equal(await createSaveApi(async () => json({}, 404)).load(), null);
  await assert.rejects(createSaveApi(async () => json({ ...meta, revision: 4 }, 409)).put({}, 1), error => error.status === 409 && error.revision === 4);
  await assert.rejects(createSaveApi(async () => json({ revision: null, updatedAt: null }, 409)).put({}, 1), error => error.status === 409 && error.revision === null);
});

test('saveApi fake fetch: 401/413/500/proxy, phản hồi sai, lỗi mạng và timeout cả body', async () => {
  for (const status of [401, 413, 500]) {
    await assert.rejects(createSaveApi(async () => json({ error: 'Lỗi từ máy chủ' }, status)).load(), error => error.status === status && error.message === 'Lỗi từ máy chủ');
  }
  await assert.rejects(createSaveApi(async () => new Response('bad', { status: 502 })).load(), error => error.status === 502);
  for (const response of [{}, { save: null, ...meta }, { save: {}, ...meta, revision: '1' }, { save: {}, ...meta, updatedAt: 'bad' }]) {
    await assert.rejects(createSaveApi(async () => json(response)).load(), error => error.code === 'response');
  }
  await assert.rejects(createSaveApi(async () => json({}, 409)).put({}, 1), error => error.code === 'response');
  await assert.rejects(createSaveApi(async () => { throw new TypeError('offline'); }).load(), error => error.code === 'network');
  for (const bodyTimeout of [false, true]) {
    let signal;
    const api = createSaveApi(async (_url, options) => {
      signal = options.signal;
      return bodyTimeout ? { ok: true, status: 200, json: () => new Promise(() => {}) } : new Promise(() => {});
    }, { timeoutMs: 5 });
    await assert.rejects(api.load(), error => error instanceof SaveApiError && error.code === 'timeout');
    assert.equal(signal.aborted, true);
  }
});
