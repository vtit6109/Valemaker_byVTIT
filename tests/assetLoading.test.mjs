import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleAsset, readAssetJSON, observeAssetLoading, prioritizeAsset } from '../src/core/assetLoading.js';
import { createPanelManager, createStartupProgress } from '../src/ui/panel.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('JSON/GLB dùng tối đa hai slot, nhả slot sau lỗi và không làm kẹt hàng tải nền', async () => {
  let active = 0, peak = 0;
  const order = [], gate = deferred();
  const requests = Array.from({ length: 7 }, (_, id) => scheduleAsset(async () => {
    order.push(id); active++; peak = Math.max(peak, active);
    await gate.promise; active--;
    if (id === 1) throw new Error('missing');
    return id;
  }));
  const results = Promise.allSettled(requests);
  await Promise.resolve();
  assert.deepEqual(order, [0, 1]);
  gate.resolve();
  const done = await results;
  assert.equal(peak, 2); assert.equal(active, 0);
  assert.equal(done[1].status, 'rejected');
  assert.deepEqual(done.filter(x => x.status === 'fulfilled').map(x => x.value), [0, 2, 3, 4, 5, 6]);
});

test('tiến độ đọc byte JSON thật: UTF-8 chia giữa ký tự, gzip không nhầm Content-Length, HTTP lỗi', async t => {
  const data = new TextEncoder().encode('{"tên":"Nông trại 🌱"}');
  const events = [];
  observeAssetLoading((...event) => events.push(event));
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({ start(c) {
    for (let i = 0; i < data.length; i += 3) c.enqueue(data.slice(i, i + 3));
    c.close();
  } }), { headers: { 'content-length': String(data.length) } }));
  try {
    assert.deepEqual(await readAssetJSON('assets/data/test.json'), { tên: 'Nông trại 🌱' });
    assert.ok(events.length > 3);
    assert.equal(events.at(-1)[1], data.length); assert.equal(events.at(-1)[2], data.length); assert.equal(events.at(-1)[3], true);
    globalThis.fetch = async () => new Response(data, { headers: { 'content-encoding': 'gzip', 'content-length': '7' } });
    await readAssetJSON('assets/data/gzip.json');
    assert.equal(events.at(-1)[1], data.length); assert.equal(events.at(-1)[2], 0);
    globalThis.fetch = async () => new Response('', { status: 404 });
    await assert.rejects(readAssetJSON('assets/data/missing.json'), /HTTP 404/);
    assert.equal(await scheduleAsset(() => 42), 42);
  } finally { observeAssetLoading(null); }
});

test('model được chọn và đồ đặt ưu tiên hơn cây xa đang xếp hàng, vẫn tối đa hai lượt', async () => {
  const gate = deferred(), calls = [];
  const hold = [scheduleAsset(() => gate.promise), scheduleAsset(() => gate.promise)];
  const tasks = ['far', 'selected', 'props', 'later'].map(id => scheduleAsset(() => { calls.push(id); }, id, id === 'props' ? 0 : -1));
  prioritizeAsset('selected');
  gate.resolve(); await Promise.all([...hold, ...tasks]);
  assert.deepEqual(calls, ['selected', 'props', 'far', 'later']);
});

function fakeDOM(t) {
  const nodes = new Map(), listeners = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: true, value: 0, textContent: '',
      querySelector() { return null; }, querySelectorAll() { return []; }, setAttribute() {}, focus() {}, blur() {},
    });
    return nodes.get(id);
  };
  for (const [key, value] of Object.entries({
    document: { getElementById: node, activeElement: null },
    window: { addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener() {} },
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
    t.after(() => { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; });
  }
  return { node, listeners };
}

test('bảng lazy chỉ nạp một lần, Esc/đổi bảng/dispose trong lúc chờ không mở lại bảng cũ', async t => {
  const env = fakeDOM(t);
  let enabled = true, permitted = true, calls = 0, opens = 0;
  const panels = createPanelManager(open => { enabled = !open; }, () => permitted);
  const gate = deferred();
  panels.prepare('marketPanel', () => { calls++; return gate.promise; }, () => opens++);
  const loading = panels.open('marketPanel');
  panels.open('marketPanel'); await Promise.resolve(); assert.equal(calls, 1); assert.equal(enabled, true);
  env.listeners.get('keydown')({ key: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });
  gate.resolve(); await loading;
  assert.equal(panels.current, null); assert.equal(opens, 0);
  panels.open('marketPanel'); assert.equal(panels.current, 'marketPanel'); assert.equal(opens, 1); assert.equal(enabled, false);
  panels.close(); assert.equal(enabled, true);
  const second = deferred(); panels.prepare('itemPanel', () => second.promise);
  const pending = panels.open('itemPanel'); panels.open('inventoryPanel'); second.resolve(); await pending;
  assert.equal(panels.current, 'inventoryPanel');
  const blocked = deferred(); panels.prepare('processingPanel', () => blocked.promise);
  const waiting = panels.open('processingPanel'); permitted = false; blocked.resolve(); await waiting;
  assert.equal(panels.current, null);
  permitted = true; panels.toggle('processingPanel'); assert.equal(panels.current, 'processingPanel');
  const last = deferred(); panels.prepare('questPanel', () => last.promise);
  const disposed = panels.open('questPanel'); panels.dispose(); last.resolve(); await disposed;
  assert.equal(panels.current, null); assert.equal(enabled, true);
});

test('thanh tải phản ánh byte và bước đã xong, không lùi khi thêm tệp/chuyển pha', t => {
  const { node } = fakeDOM(t), progress = createStartupProgress();
  progress.phase(5, 55, 'Đang tải bản đồ…');
  progress.transfer('map', 100, 1000, false);
  const first = node('loadingProgress').value;
  progress.transfer('bridge', 0, 0, false); assert.ok(node('loadingProgress').value >= first);
  progress.transfer('map', 1000, 1000, true); progress.transfer('bridge', 2000, 2000, true);
  assert.equal(node('loadingProgress').value, 55); assert.match(node('loadingStatus').textContent, /2\/2 tệp/);
  progress.phase(55, 70, 'Đang dựng địa hình…'); assert.equal(node('loadingProgress').value, 55);
});
