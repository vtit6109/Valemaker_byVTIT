import test from 'node:test';
import assert from 'node:assert/strict';

let instance = 0;
const fresh = () => import(`../src/core/gameTime.js?test=${instance++}`);
function storage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
}
function withClock(run) {
  const priorStore = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), priorNow = Date.now;
  const priorListen = globalThis.addEventListener, priorWarn = console.warn;
  const listeners = [], warnings = [];
  const store = storage(); globalThis.localStorage = store; Date.now = () => 1_700_000_000_000;
  globalThis.addEventListener = (type, listener) => { if (type === 'storage') listeners.push(listener); };
  console.warn = (...args) => warnings.push(args);
  const dispatch = (key, newValue, storageArea = store) => {
    for (const listener of listeners) listener({ key, newValue, storageArea });
  };
  return Promise.resolve().then(() => run(store, dispatch, warnings)).finally(() => {
    Date.now = priorNow;
    console.warn = priorWarn;
    if (priorListen === undefined) delete globalThis.addEventListener; else globalThis.addEventListener = priorListen;
    if (priorStore === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', priorStore);
  });
}

test('gameNow tua chỉ tăng, giữ offset qua reload/module mới và qua phiên production', () => withClock(async store => {
  const clock = await fresh(), start = clock.gameNow();
  assert.equal(clock.advanceGameTime(60_000), start + 60_000);
  assert.equal(clock.advanceGameTime(3_600_000), start + 3_660_000);
  assert.equal(store.getItem(clock.DEBUG_TIME_KEY), '3660000');
  const reloaded = await fresh();
  assert.equal(reloaded.gameNow(), clock.gameNow());
  assert.equal(reloaded.getTimeOffset(), 3_660_000);
}));

test('tua từ chối đồng hồ lùi, số lẻ, tràn và lỗi storage trước khi đổi mốc', () => withClock(async store => {
  const clock = await fresh(), before = clock.gameNow();
  for (const ms of [-1, 0, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => clock.advanceGameTime(ms), RangeError);
    assert.equal(clock.gameNow(), before);
  }
  store.setItem = () => { throw new Error('quota'); };
  assert.throws(() => clock.advanceGameTime(60_000), /quota/);
  assert.equal(clock.gameNow(), before);
}));

test('đọc storage một lần; sự kiện tab khác chỉ tăng, xóa offset chỉ phiên mới về 0', () => withClock(async (store, dispatch) => {
  let reads = 0;
  const getItem = store.getItem;
  store.getItem = key => { reads++; return getItem(key); };
  const clock = await fresh(), start = clock.gameNow();
  assert.equal(reads, 1);
  store.setItem(clock.DEBUG_TIME_KEY, '100000');
  assert.equal(clock.gameNow(), start);
  dispatch(clock.DEBUG_TIME_KEY, '100000');
  assert.equal(clock.gameNow(), start + 100_000);
  store.setItem(clock.DEBUG_TIME_KEY, '1');
  dispatch(clock.DEBUG_TIME_KEY, '1');
  dispatch('unrelated_key', '999999');
  dispatch(clock.DEBUG_TIME_KEY, '999999', storage());
  assert.equal(clock.gameNow(), start + 100_000);
  clock.advanceGameTime(60_000);
  assert.equal(getItem(clock.DEBUG_TIME_KEY), '160000');
  clock.clearDebugTime();
  dispatch(clock.DEBUG_TIME_KEY, null);
  dispatch(null, null);
  assert.equal(clock.gameNow(), start + 160_000);
  assert.equal(reads, 1);
  assert.equal((await fresh()).gameNow(), start);
}));

test('offset hỏng lúc nạp dùng 0 trong RAM, cảnh báo và xóa khóa; gameNow không ném', () => withClock(async (store, dispatch, warnings) => {
  for (const value of ['-1', '1.5', 'NaN', 'Infinity', '9007199254740992', 'rác', '', ' ']) {
    store.setItem('myfarm_debug_time_offset', value);
    const beforeWarnings = warnings.length, clock = await fresh();
    assert.equal(clock.gameNow(), Date.now());
    assert.equal(clock.getTimeOffset(), 0);
    assert.equal(store.getItem(clock.DEBUG_TIME_KEY), null);
    assert.equal(warnings.length, beforeWarnings + 1);
  }
}));

test('storage bị chặn hoặc không có vẫn nạp được và gameNow không ném; tua vẫn báo lỗi', () => withClock(async (store, dispatch, warnings) => {
  for (const mode of ['getItem', 'getter', 'missing']) {
    if (mode === 'getItem') {
      for (const method of ['getItem', 'setItem', 'removeItem']) store[method] = () => { throw new Error('blocked'); };
    } else if (mode === 'getter') {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
    } else delete globalThis.localStorage;
    const beforeWarnings = warnings.length, clock = await fresh();
    assert.equal(clock.gameNow(), Date.now());
    assert.equal(clock.getTimeOffset(), 0);
    assert.equal(warnings.length, beforeWarnings + 1);
    assert.throws(() => clock.advanceGameTime(1), /blocked|bộ nhớ/);
    assert.equal(clock.gameNow(), Date.now());
  }
}));

test('storage bị chặn sau khi nạp không ảnh hưởng đọc giờ và không tua RAM khi ghi lỗi', () => withClock(async store => {
  store.setItem('myfarm_debug_time_offset', '60000');
  const clock = await fresh(), before = clock.gameNow();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.equal(clock.gameNow(), before);
  assert.equal(clock.getTimeOffset(), 60_000);
  assert.throws(() => clock.advanceGameTime(1), /blocked/);
  assert.equal(clock.gameNow(), before);
}));

test('sự kiện offset hỏng giữ nguyên giờ, cảnh báo và không xóa khóa', () => withClock(async (store, dispatch, warnings) => {
  const clock = await fresh();
  clock.advanceGameTime(60_000);
  store.setItem(clock.DEBUG_TIME_KEY, 'rác');
  dispatch(clock.DEBUG_TIME_KEY, 'rác');
  assert.equal(clock.gameNow(), Date.now() + 60_000);
  assert.equal(clock.getTimeOffset(), 60_000);
  assert.equal(store.getItem(clock.DEBUG_TIME_KEY), 'rác');
  assert.equal(warnings.length, 1);
}));
