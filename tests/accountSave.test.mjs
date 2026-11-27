import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountSave } from '../src/game/accountSave.js';
import { createSaveApi, SaveApiError } from '../src/net/saveApi.js';
import { createApp } from '../server/app.js';
import { createSaveMemoryDb } from './helpers/saveMemoryDb.mjs';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { TeleportState } from '../src/systems/teleport/teleport.ts';
import { migrateSave, SAVE_VERSION } from '../src/save/migrateSave.ts';

const epoch = 1800000000000;
const flush = () => new Promise(resolve => setImmediate(resolve));
const offline = () => new SaveApiError('offline', { code: 'network' });
const meta = revision => ({ revision, updatedAt: new Date(epoch).toISOString() });
function storage() {
  const map = new Map();
  return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) };
}
function farm(soil = 0) {
  let state = { version: SAVE_VERSION, tiles: [], objects: [], soil,
    farm: new FarmState(epoch).exportState(), tractor: new TractorState(epoch).exportState(),
    teleport: new TeleportState().exportState() };
  return {
    serialize: () => structuredClone(state),
    validate: raw => migrateSave(raw, epoch),
    // Use the real migration to reject unknown versions and malformed farm data.
    load: raw => { state = migrateSave(raw, epoch); return structuredClone(state); },
    edit: value => { state.soil = value; },
  };
}
function harness({ api, user = { id: '1', username: 'NongDan' }, store = storage(), game = farm(), choose = () => false } = {}) {
  const statuses = [], conflicts = [];
  const controller = createAccountSave({ user, save: game, api, storage: store, chooseImport: choose,
    onStatus: value => statuses.push(value), onConflict: value => conflicts.push(value), now: () => epoch });
  return { ...controller, controller, store, game, statuses, conflicts };
}

test('account save: lần đầu hỏi nhập guest Có/Không, giữ nguyên guest; không nhập save lỗi', async () => {
  for (const accept of [true, false]) {
    const store = storage(), guest = farm(42).serialize(); store.setItem('myfarm_save', JSON.stringify(guest));
    const before = store.getItem('myfarm_save'), calls = [], prompts = [];
    const h = harness({ store, choose: message => { prompts.push(message); return accept; },
      api: { load: async () => null, put: async (...args) => { calls.push(args); return meta(1); } } });
    await h.restore(); await h.flush();
    assert.equal(prompts.length, 1); assert.match(prompts[0], /NongDan/);
    assert.equal(calls[0][0].soil, accept ? 42 : 0); assert.equal(calls[0][1], null);
    assert.equal(store.getItem('myfarm_save'), before);
    assert.equal(JSON.parse(store.getItem('myfarm_save_u1')).revision, 1);
    assert.equal(JSON.parse(store.getItem('myfarm_save_u1')).pending, false);
  }
  const store = storage(); store.setItem('myfarm_save', '{bad');
  const h = harness({ store, choose: () => true, api: { load: async () => null } });
  await assert.rejects(h.restore()); assert.equal(h.persist(), false); await h.flush();
  assert.equal(store.getItem('myfarm_save'), '{bad'); assert.equal(store.getItem(h.slot), null);
});

test('account save: save server lỗi/phiên mới, 401 hoặc chưa biết revision không bao giờ auto ghi', async () => {
  for (const { load, withCache = true } of [
    { load: async () => ({ save: { version: SAVE_VERSION + 1 }, ...meta(1) }) },
    { load: async () => ({ save: { version: SAVE_VERSION, farm: {} }, ...meta(1) }) },
    { load: async () => { throw new SaveApiError('bad', { code: 'response' }); } },
    { load: async () => { throw new SaveApiError('expired', { status: 401 }); } },
    { load: async () => { throw offline(); }, withCache: false },
  ]) {
    let writes = 0;
    const api = { load, put: async () => { writes++; return meta(2); } };
    const h = harness({ api });
    const backup = JSON.stringify({ save: farm(77).serialize(), revision: 7, pending: false });
    // A bad server response/401 must not be hidden by an otherwise readable cache.
    if (withCache) h.store.setItem(h.slot, backup);
    const previous = h.store.getItem(h.slot);
    await assert.rejects(h.restore()); h.game.edit(200);
    assert.equal(h.persist(), false); await h.flush(); assert.equal(writes, 0);
    assert.equal(h.store.getItem(h.slot), previous);
  }
});

test('account save: bản dự phòng riêng, offline khôi phục revision rồi tự retry bản mới nhất', async () => {
  const store = storage(), original = farm(11).serialize();
  store.setItem('myfarm_save_u1', JSON.stringify({ save: original, revision: 7, pending: false }));
  store.setItem('myfarm_save', 'guest untouched'); store.setItem('myfarm_save_u2', 'other untouched');
  let now = epoch, available = false; const calls = [], statuses = [];
  const game = farm();
  const c = createAccountSave({ user: { id: '1' }, save: game, storage: store,
    now: () => now, onStatus: s => statuses.push(s),
    api: { load: async () => { throw offline(); }, put: async (save, base) => {
      calls.push([save.soil, base]); if (!available) throw offline(); return meta(8);
    } },
  });
  await c.restore(); assert.equal(game.serialize().soil, 11);
  assert.equal(typeof c.sync.pending.clientSyncId, 'string');
  assert.equal(JSON.parse(store.getItem(c.slot)).save.clientSyncId, c.sync.pending.clientSyncId);
  assert.equal(statuses.at(-1), 'Ngoại tuyến – đã lưu trên máy');
  game.edit(12); c.persist(); await c.flush(); assert.equal(calls.length, 0);
  now += 1000; await c.flush(); assert.equal(calls.length, 1);
  game.edit(13); c.persist(); game.edit(14); c.persist();
  available = true; now += 1000; await c.flush();
  assert.deepEqual(calls, [[12, 7], [14, 7]]);
  assert.equal(statuses.at(-1), 'Đã lưu lên máy chủ');
  assert.equal(JSON.parse(store.getItem(c.slot)).revision, 8);
  assert.equal(store.getItem('myfarm_save'), 'guest untouched'); assert.equal(store.getItem('myfarm_save_u2'), 'other untouched');
});

test('account save: keepalive nhỏ gửi; >64 KB chỉ lưu máy; lỗi quota không chặn gửi server', async () => {
  const calls = [], h = harness({ api: { load: async () => ({ save: farm().serialize(), ...meta(1) }),
    put: async (...args) => { calls.push(args); return meta(2); } } });
  await h.restore(); h.persist({ keepalive: true }); await flush();
  assert.equal(calls[0][2].keepalive, true);
  const serialize = h.game.serialize;
  h.game.serialize = () => ({ ...serialize(), text: '🌱'.repeat(17000) });
  h.persist({ keepalive: true }); await flush(); assert.equal(calls.length, 1);
  assert.ok(JSON.parse(h.store.getItem(h.slot)).save.text);
  await h.flush(); assert.equal(calls.length, 2); assert.equal(calls[1][2].keepalive, false);
  h.store.setItem = () => { throw new Error('QuotaExceeded'); };
  h.game.edit(9); assert.equal(h.persist(), false); await flush();
  assert.equal(calls.length, 3); assert.match(h.statuses.at(-1), /Không lưu được bản dự phòng/);
});

test('account save: bản cache lỗi được giữ; bản chưa đẩy được khôi phục sau reload, lệch revision báo conflict', async () => {
  const server = farm(1).serialize(), pending = farm(10).serialize();
  for (const serverRevision of [1, 2]) {
    const store = storage(); store.setItem('myfarm_save_u1', JSON.stringify({ save: pending, revision: 1, pending: true }));
    let writes = 0;
    const h = harness({ store, api: { load: async () => ({ save: server, ...meta(serverRevision) }),
      put: async () => { writes++; return meta(2); } } });
    await h.restore(); assert.equal(h.game.serialize().soil, 10);
    assert.equal(typeof h.sync.pending.clientSyncId, 'string'); await h.flush();
    assert.equal(writes, serverRevision === 1 ? 1 : 0);
    if (serverRevision === 2) { assert.equal(h.sync.status, 'conflict'); assert.equal(h.conflicts.at(-1), true); }
  }
  for (const broken of ['{bad', JSON.stringify({ save: { version: SAVE_VERSION + 1 }, revision: 1, pending: false })]) {
    const store = storage(); store.setItem('myfarm_save_u1', broken);
    const h = harness({ store, api: { load: async () => ({ save: server, ...meta(1) }) } });
    await h.restore(); assert.equal(store.getItem('myfarm_save_u1_backup'), broken);
    assert.equal(h.game.serialize().soil, 1);
  }
  const noServer = harness({ store: storage(), api: { load: async () => { throw offline(); } } });
  noServer.store.setItem(noServer.slot, '{bad');
  await assert.rejects(noServer.restore()); noServer.persist();
  assert.equal(noServer.store.getItem(noServer.slot), '{bad');
});

test('account save → fake fetch → Hono/memory: máy thứ hai, offline/retry, hai tab conflict/tải/ghi đè', async () => {
  const db = createSaveMemoryDb(), app = createApp(db);
  const registered = await app.request('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 't043client', password: 'Lua chin vang 42!' }) });
  const cookie = registered.headers.get('set-cookie').split(';')[0], user = (await registered.json()).user;
  let network = true;
  const api = createSaveApi(async (path, options) => {
    if (!network) throw new TypeError('offline');
    return app.request(path, { ...options, headers: { ...options.headers, Cookie: cookie } });
  });
  const a = harness({ api, user }); await a.restore(); await a.flush();
  a.game.edit(10); a.persist(); await flush();
  const b = harness({ api, user }); await b.restore(); assert.equal(b.game.serialize().soil, 10);
  b.game.edit(20); b.persist(); await flush();
  a.game.edit(30); a.persist(); await flush();
  assert.equal(a.sync.status, 'conflict'); assert.equal((await api.load()).save.soil, 20);
  a.game.edit(31); a.persist(); await a.flush(); assert.equal((await api.load()).save.soil, 20);
  a.overwrite(); await flush(); assert.equal((await api.load()).save.soil, 31);
  b.game.edit(40); b.persist(); await flush(); assert.equal(b.sync.status, 'conflict');
  await b.restore({ latest: true }); assert.equal(b.game.serialize().soil, 31);
  assert.equal(b.conflicts.at(-1), false);
  network = false; b.game.edit(50); b.persist(); await flush(); assert.equal(b.sync.status, 'offline');
  assert.equal(JSON.parse(b.store.getItem(b.slot)).save.soil, 50);
  network = true;
  // Advance the injected retry deadline without sleeping.
  b.sync.retryAt = epoch; await b.flush(); assert.equal((await api.load()).save.soil, 50);
  const c = harness({ api, user }); await c.restore(); assert.equal(c.game.serialize().soil, 50);
});


test('account save: request đang chạy gộp thay đổi, ack không làm mất cache mới hay revision', async () => {
  const jobs = [], api = {
    load: async () => ({ save: farm().serialize(), ...meta(1) }),
    put: (save, base) => new Promise(resolve => jobs.push({ save, base, resolve })),
  };
  const h = harness({ api }); await h.restore();
  h.game.edit(10); h.persist(); h.game.edit(11); h.persist(); h.game.edit(12); h.persist();
  assert.equal(jobs.length, 1); assert.equal(jobs[0].save.soil, 10);
  assert.equal(JSON.parse(h.store.getItem(h.slot)).save.soil, 12);
  jobs[0].resolve(meta(2)); await flush();
  assert.equal(jobs.length, 2); assert.equal(jobs[1].save.soil, 12); assert.equal(jobs[1].base, 2);
  const during = JSON.parse(h.store.getItem(h.slot));
  assert.equal(during.save.soil, 12); assert.equal(during.revision, 2); assert.equal(during.pending, true);
  jobs[1].resolve(meta(3)); await flush();
  const done = JSON.parse(h.store.getItem(h.slot));
  assert.equal(done.revision, 3); assert.equal(done.pending, false); assert.equal(h.sync.status, 'saved');
});

test('account save: reload sau keepalive thành công nhưng trang cũ chưa nhận ack không báo conflict', async () => {
  const app = createApp(createSaveMemoryDb());
  const registered = await app.request('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 't043reload', password: 'Lua chin vang 42!' }) });
  const cookie = registered.headers.get('set-cookie').split(';')[0], user = (await registered.json()).user;
  const api = createSaveApi((path, options) => app.request(path, {
    ...options, headers: { ...options.headers, Cookie: cookie },
  }));
  const a = harness({ api, user }); await a.restore(); await a.flush();
  let ack, written;
  const uploaded = new Promise(resolve => { written = resolve; });
  const unloadApi = { load: api.load, put: async (...args) => {
    const result = await api.put(...args);
    written();
    return new Promise(resolve => { ack = () => resolve(result); });
  } };
  const closing = harness({ api: unloadApi, store: a.store, user }); await closing.restore();
  closing.game.edit(45); closing.persist({ keepalive: true });
  await uploaded;
  const cached = JSON.parse(a.store.getItem(a.slot)), remote = await api.load();
  assert.equal(cached.pending, true); assert.equal(cached.revision, 1); assert.equal(remote.revision, 2);
  assert.match(cached.save.clientSyncId, /^[0-9a-f-]{36}$/);
  assert.equal(remote.save.clientSyncId, cached.save.clientSyncId);
  // A real JSONB response may reorder keys. Do not rely on JSON text equality.
  remote.save = Object.fromEntries(Object.entries(remote.save).reverse());
  assert.notEqual(JSON.stringify(remote.save), JSON.stringify(cached.save));
  const nextStore = storage(); for (const [key, value] of a.store.map) nextStore.setItem(key, value);
  let writes = 0;
  const reloaded = harness({ user, store: nextStore, api: { load: async () => remote, put: async () => { writes++; } } });
  await reloaded.restore(); await reloaded.flush();
  assert.equal(reloaded.game.serialize().soil, 45); assert.equal(reloaded.sync.status, 'saved');
  assert.equal(reloaded.sync.revision, 2); assert.equal(reloaded.conflicts.at(-1), false); assert.equal(writes, 0);
  assert.equal(JSON.parse(nextStore.getItem(a.slot)).pending, false);
  assert.equal(JSON.parse(nextStore.getItem(a.slot)).save.clientSyncId, cached.save.clientSyncId);
  // visibilitychange/pagehide can queue another snapshot before that same ack arrives.
  closing.game.edit(46); closing.persist({ keepalive: true });
  const newer = JSON.parse(a.store.getItem(a.slot));
  assert.notEqual(newer.save.clientSyncId, cached.save.clientSyncId);
  assert.equal(newer.inFlightSyncId, remote.save.clientSyncId);
  const queuedStore = storage(); queuedStore.setItem(a.slot, JSON.stringify(newer));
  const queuedReload = harness({ user, store: queuedStore, api });
  await queuedReload.restore(); assert.equal(queuedReload.game.serialize().soil, 46);
  assert.equal(queuedReload.sync.revision, 2); assert.equal(queuedReload.sync.status, 'ready');
  await queuedReload.flush(); assert.equal(queuedReload.sync.status, 'saved');
  assert.equal((await api.load()).save.soil, 46);
  // Different IDs mean a real conflict, even if the revisions have the same shape.
  nextStore.setItem(a.slot, JSON.stringify(cached));
  remote.save.clientSyncId = globalThis.crypto.randomUUID();
  const conflicted = harness({ user, store: nextStore, api: { load: async () => remote } });
  await conflicted.restore(); assert.equal(conflicted.sync.status, 'conflict');
  ack(); await flush();
});

test('account save: conflict khi tải, thiết bị khác lưu tiếp, ghi đè nhắc lại và dùng revision 409 mới nhất', async () => {
  let remoteRevision = 2;
  const bases = [], store = storage();
  store.setItem('myfarm_save_u1', JSON.stringify({ save: farm(99).serialize(), revision: 1, pending: true }));
  const h = harness({ store, api: { load: async () => ({ save: farm(2).serialize(), ...meta(remoteRevision) }),
    put: async (_save, base) => {
      bases.push(base);
      if (base !== remoteRevision) throw new SaveApiError('conflict', { status: 409, revision: remoteRevision });
      return meta(++remoteRevision);
    } } });
  await h.restore(); assert.equal(h.sync.conflictRevision, 2);
  remoteRevision = 3;
  h.overwrite(); await flush();
  assert.equal(h.sync.status, 'conflict'); assert.equal(h.sync.conflictRevision, 3);
  assert.equal(h.conflicts.at(-1), true); assert.match(h.statuses.at(-1), /xác nhận ghi đè lại/);
  await h.flush(); assert.deepEqual(bases, [2]);
  h.overwrite(); await flush();
  assert.deepEqual(bases, [2, 3]); assert.equal(h.sync.revision, 4);
  assert.equal(h.sync.status, 'saved'); assert.equal(h.conflicts.at(-1), false);
});

test('account save: lỗi upload 401/400/413 giữ thông báo đúng qua các lần autosave', async () => {
  for (const status of [401, 400, 413]) {
    let writes = 0;
    const h = harness({ api: { load: async () => ({ save: farm().serialize(), ...meta(1) }),
      put: async () => { writes++; throw new SaveApiError('upload rejected', { status }); } } });
    await h.restore(); h.game.edit(10); h.persist(); await flush();
    const message = h.statuses.at(-1);
    assert.match(message, status === 401 ? /Phiên đăng nhập hết hạn – đã lưu trên máy/ : /Chưa tải bản lưu lên máy chủ/);
    h.game.edit(11); h.persist(); await h.flush();
    assert.equal(h.statuses.at(-1), message); assert.equal(writes, 1);
    assert.equal(JSON.parse(h.store.getItem(h.slot)).save.soil, 11);
  }
});

test('account save: nhiều cache hỏng không ghi đè bản backup cũ kể cả cùng timestamp', async () => {
  const store = storage();
  store.setItem('myfarm_save_u1_backup', 'keep first');
  for (const broken of ['{bad one', '{bad two']) {
    store.setItem('myfarm_save_u1', broken);
    const h = harness({ store, api: { load: async () => ({ save: farm().serialize(), ...meta(1) }) } });
    await h.restore();
    assert.equal(store.getItem('myfarm_save_u1_backup'), 'keep first');
  }
  assert.equal(store.getItem(`myfarm_save_u1_backup_${epoch}_0`), '{bad one');
  assert.equal(store.getItem(`myfarm_save_u1_backup_${epoch}_1`), '{bad two');
});
