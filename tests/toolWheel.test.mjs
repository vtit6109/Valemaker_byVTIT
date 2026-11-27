import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelSlot, createToolWheel } from '../src/ui/toolWheel.js';
import { defaultBindings, loadBindings, conflicts } from '../src/input/bindings.ts';

test('T-050: hướng → ô; ô 0 ở đỉnh, theo chiều kim đồng hồ, vùng chết ở tâm', () => {
  assert.equal(wheelSlot(0, -100, 4), 0);   // lên
  assert.equal(wheelSlot(100, 0, 4), 1);    // phải
  assert.equal(wheelSlot(0, 100, 4), 2);    // xuống
  assert.equal(wheelSlot(-100, 0, 4), 3);   // trái
  assert.equal(wheelSlot(-10, -100, 4), 0); // gần đỉnh vẫn ô 0 (không ra -1)
  assert.equal(wheelSlot(10, 10, 4), -1);
  assert.equal(wheelSlot(100, 0, 0), -1);
  for (let i = 0; i < 13; i++) {
    const a = i / 13 * Math.PI * 2;
    assert.equal(wheelSlot(Math.sin(a) * 150, -Math.cos(a) * 150, 13), i);
  }
});

function environment(run) {
  const previous = { document: globalThis.document, window: globalThis.window };
  const win = new EventTarget(); win.innerWidth = 1280; win.innerHeight = 720;
  const classes = new Set();
  const body = { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
  class Button extends EventTarget {
    constructor(t) { super(); this.dataset = { t: String(t) }; this.title = `Công cụ ${t}`; this.hidden = false; this.style = {};
      this.cls = new Set(); this.classList = { add: c => this.cls.add(c), remove: c => this.cls.delete(c) }; }
    closest() { return this; }
  }
  const center = new Button(0), slots = [1, 2, 3, 4].map(t => new Button(t));
  const root = new EventTarget();
  root.querySelectorAll = () => [center, ...slots];
  root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600 });
  let under = null;
  globalThis.window = win;
  globalThis.document = { body, elementFromPoint: () => under };
  const label = { textContent: '' }, calls = [];
  const wheel = createToolWheel({ root, center, label, keysOf: () => ['Tab'],
    onOpen: () => calls.push('open'), onClose: () => calls.push('close'), onSelect: t => calls.push(['select', t]) });
  const fire = (target, type, props = {}) => { const e = new Event(type, { cancelable: true }); Object.assign(e, props); target.dispatchEvent(e); return e; };
  try { run({ wheel, win, root, slots, classes, label, calls, fire, setUnder: b => { under = b; } }); }
  finally {
    wheel.dispose();
    for (const key of ['document', 'window']) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
  }
}

test('T-050 PC: giữ Tab mở vòng, rê chuột tô ô, thả Tab chọn; thả ở tâm giữ nguyên; Esc đóng', () => environment(e => {
  e.wheel.openFromKey(); assert.equal(e.wheel.open, true); assert.ok(e.classes.has('wheel-open'));
  assert.ok(e.slots[0].style.transform.includes('translate('));
  e.fire(e.win, 'pointermove', { pointerType: 'mouse', clientX: 700, clientY: 300 }); // phải tâm (500,300)
  assert.ok(e.slots[1].cls.has('hot')); assert.equal(e.label.textContent, 'Công cụ 2');
  e.fire(e.win, 'keyup', { code: 'KeyW' }); assert.equal(e.wheel.open, true);
  e.fire(e.win, 'keyup', { code: 'Tab' });
  assert.deepEqual(e.calls, ['open', 'close', ['select', 2]]); assert.ok(!e.classes.has('wheel-open'));
  e.calls.length = 0; e.wheel.openFromKey();
  e.fire(e.win, 'pointermove', { pointerType: 'mouse', clientX: 505, clientY: 302 });
  e.fire(e.win, 'keyup', { code: 'Tab' }); assert.deepEqual(e.calls, ['open', 'close']);
  e.calls.length = 0; e.wheel.openFromKey();
  const esc = e.fire(e.win, 'keydown', { code: 'Escape' });
  assert.equal(esc.defaultPrevented, true); assert.deepEqual(e.calls, ['open', 'close']);
  e.calls.length = 0; e.wheel.openFromKey(); e.fire(e.win, 'blur'); assert.deepEqual(e.calls, ['open', 'close']);
}));

test('T-050 cảm ứng: chạm nhanh để mở rồi chạm ô; giữ-kéo tới ô rồi thả thì chọn; chạm nền tối đóng', () => environment(e => {
  const down = { pointerId: 7, clientX: 900, clientY: 500 };
  e.wheel.openFromTouch(down); e.fire(e.win, 'pointerup', { pointerId: 7, clientX: 901, clientY: 500 });
  assert.equal(e.wheel.open, true); // tap: vòng vẫn mở để chạm chọn
  e.wheel.close(); e.calls.length = 0;
  e.wheel.openFromTouch(down); e.setUnder(e.slots[3]);
  e.fire(e.win, 'pointermove', { pointerId: 7, clientX: 400, clientY: 300 });
  e.fire(e.win, 'pointerup', { pointerId: 7, clientX: 400, clientY: 300 });
  assert.deepEqual(e.calls, ['open', 'close', ['select', 4]]);
  e.calls.length = 0; e.wheel.openFromTouch(down); e.setUnder(null);
  e.fire(e.win, 'pointermove', { pointerId: 7, clientX: 100, clientY: 100 });
  e.fire(e.win, 'pointerup', { pointerId: 7, clientX: 100, clientY: 100 });
  assert.deepEqual(e.calls, ['open', 'close']); // kéo rồi thả ngoài ô: đóng, không đổi
  e.calls.length = 0; e.wheel.openFromKey();
  const bg = new Event('pointerdown'); Object.defineProperty(bg, 'target', { value: e.root }); e.root.dispatchEvent(bg);
  assert.deepEqual(e.calls, ['open', 'close']);
}));

test('T-050: Tab mặc định cho vòng công cụ, settings cũ chỉ nhận Tab khi chưa ai dùng', () => {
  assert.deepEqual(defaultBindings().toolWheel, ['Tab']); assert.deepEqual(conflicts(defaultBindings()), []);
  assert.deepEqual(loadBindings({ help: ['KeyH'] }).toolWheel, ['Tab']);
  const loaded = loadBindings({ help: ['KeyH'], market: ['Tab'] });
  assert.deepEqual(loaded.toolWheel, []); assert.deepEqual(loaded.market, ['Tab']);
  assert.deepEqual(loadBindings({ toolWheel: ['KeyQ'] }).toolWheel, ['KeyQ']);
});
