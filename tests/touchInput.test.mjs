import test from 'node:test';
import assert from 'node:assert/strict';
import { InputManager } from '../src/input/inputManager.ts';
import { EventBus } from '../src/core/eventBus.ts';
import { Settings, memoryStore } from '../src/core/settings.ts';

// Mô phỏng thứ tự capture/bubble và lostpointercapture, không giả lập WebGL/CDP.
function environment(run, coarse = false) {
  const previous = { window: globalThis.window, document: globalThis.document };
  class Node {
    listeners = new Map(); children = []; style = {}; hidden = false; captures = new Set();
    classList = { values: new Set(), toggle(c, on) { on ? this.values.add(c) : this.values.delete(c); }, add(c) { this.values.add(c); }, remove(c) { this.values.delete(c); } };
    addEventListener(type, fn, options = {}) {
      const capture = typeof options === 'boolean' ? options : !!options.capture;
      const entry = { fn, capture };
      const list = this.listeners.get(type) ?? []; list.push(entry); this.listeners.set(type, list);
      options.signal?.addEventListener('abort', () => list.splice(list.indexOf(entry), 1), { once: true });
    }
    appendChild(node) { this.children.push(node); }
    setAttribute() {}
    remove() { this.removed = true; }
    rect = { left: 0, top: 0, width: 1000, height: 800 };
    getBoundingClientRect() { return this.rect; }
    setPointerCapture(id) { this.captures.add(id); }
    hasPointerCapture(id) { return this.captures.has(id); }
    releasePointerCapture(id) { this.captures.delete(id); dispatch('lostpointercapture', { pointerId: id }); }
  }
  const win = new Node(), doc = new Node(), canvas = new Node();
  win.matchMedia = () => ({ matches: coarse }); doc.body = new Node(); doc.createElement = () => { const node = new Node(); node.rect = { left: 44, top: 544, width: 112, height: 112 }; return node; };
  globalThis.window = win; globalThis.document = doc;
  const bus = new EventBus(), modes = [], taps = [], actions = [], camera = [];
  bus.on('input:mode', e => modes.push(e.mode));
  bus.on('input:tap', e => taps.push(e));
  bus.on('input:action', e => actions.push(e.action));
  const input = new InputManager(bus, new Settings(bus, memoryStore()), canvas);
  let resets = 0;
  input.attachTouchControls(() => resets++); input.enabled = true;
  canvas.addEventListener('pointerdown', e => camera.push(['down', e.pointerId]));
  win.addEventListener('pointermove', e => camera.push(['move', e.pointerId]));
  win.addEventListener('pointerup', e => camera.push(['up', e.pointerId]));
  function dispatch(type, extra = {}, target = canvas) {
    const e = { pointerId: 1, pointerType: 'touch', clientX: 700, clientY: 400, button: 0, timeStamp: 0,
      movementX: 0, movementY: 0, target, repeat: false,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
    const route = target === canvas ? [[win, true], [canvas, true], [canvas, false], [win, false]] : [[win, true], [win, false]];
    for (const [node, capture] of route) {
      for (const entry of [...(node.listeners.get(type) ?? [])]) {
        if (e.stopped) break;
        if (entry.capture === capture) entry.fn(e);
      }
    }
    return e;
  }
  try { return run({ input, dispatch, modes, taps, actions, camera, canvas, doc, win, get resets() { return resets; } }); }
  finally {
    input.dispose();
    for (const key of ['window', 'document']) {
      if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key];
    }
  }
}

test('T-095: hoãn khóa sau bảng, nhấp canvas chỉ khóa; phím có thể khóa lại', () => environment(({ input, dispatch, canvas, doc, actions }) => {
  let requests = 0;
  canvas.requestPointerLock = () => { requests++; };
  input.setMouseLook(true, true);
  assert.equal(requests, 0);
  dispatch('pointerdown', { pointerType: 'mouse' }, {});
  assert.equal(requests, 0, 'nhấp HUD không khóa');
  dispatch('pointerdown', { pointerType: 'mouse' });
  dispatch('pointerup', { pointerType: 'mouse' });
  assert.equal(requests, 1);
  assert.equal(input.lockClick, true);
  assert.equal(actions.includes('useTool'), false);
  input.setMouseLook(false);
  input.setMouseLook(true, true);
  assert.equal(input.lockDeferredMouseLook(), true);
  assert.equal(requests, 2);
  assert.equal(input.lockDeferredMouseLook(), false);
}));

test('chế độ mặc định theo coarse, đổi touch/pen/mouse/phím cả trên UI, không phát lặp', () => environment(e => {
  assert.equal(e.input.mode, 'touch'); assert.deepEqual(e.modes, ['touch']);
  assert.ok(e.doc.body.classList.values.has('input-touch'));
  e.dispatch('pointermove', { pointerType: 'mouse' }, {});
  assert.equal(e.input.mode, 'mouse');
  e.dispatch('pointerdown', { pointerType: 'pen' }, {});
  e.dispatch('pointermove', { pointerType: 'pen' }, {});
  assert.deepEqual(e.modes, ['touch', 'mouse', 'touch']);
  e.dispatch('keydown', { code: 'KeyW', target: { tagName: 'INPUT', type: 'text' } }, {});
  assert.equal(e.input.mode, 'mouse');
  assert.ok(e.doc.body.classList.values.has('input-mouse'));
  assert.ok(!e.doc.body.classList.values.has('input-touch'));
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 });
}, true));

test('cần cố định góc trái dưới: analog, giới hạn biên độ, chạy và dừng khi thả', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  const stick = e.doc.body.children[0];
  assert.equal(stick.hidden, false); assert.ok(stick.classList.values.has('active'));
  e.dispatch('pointermove', { clientX: 128, clientY: 600 });
  assert.deepEqual(e.input.moveVector(), { x: .5, y: 0 });
  assert.equal(e.input.down('run'), false);
  e.dispatch('pointermove', { clientX: 100, clientY: 500 });
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 1 }); assert.equal(e.input.down('run'), true);
  e.dispatch('pointerup', { clientX: 100, clientY: 500, timeStamp: 100 });
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 }); assert.equal(e.input.down('run'), false);
  assert.equal(stick.hidden, false); assert.deepEqual(e.camera, []); assert.deepEqual(e.taps, []);
}));

test('ngưỡng chạy 85%; cộng cần với WASD và chuẩn hóa đường chéo', () => environment(e => {
  e.input.setTouchMove(.849, 0); assert.equal(e.input.down('run'), false);
  e.input.setTouchMove(.85, 0); assert.equal(e.input.down('run'), true);
  e.dispatch('keydown', { code: 'KeyW' });
  e.input.setTouchMove(.5, 0);
  const v = e.input.moveVector(); assert.ok(Math.abs(Math.hypot(v.x, v.y) - 1) < 1e-12);
  assert.ok(v.y > v.x && v.x > 0);
}));

test('ngón cần không tới camera/con trỏ; ngón thứ hai vẫn xoay và không tạo tap', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 150, clientY: 600 });
  assert.equal(e.input.pointer.moved, false);
  e.dispatch('pointerdown', { pointerId: 2, clientX: 700, clientY: 300 });
  e.dispatch('pointermove', { pointerId: 2, clientX: 740, clientY: 310 });
  assert.equal(e.input.pointer.x, 740);
  assert.ok(e.input.moveVector().x > 0);
  e.dispatch('pointerup', { pointerId: 2, clientX: 740, clientY: 310, timeStamp: 100 });
  e.dispatch('pointerup', { clientX: 150, clientY: 600, timeStamp: 200 });
  assert.deepEqual(e.camera, [['down', 2], ['move', 2], ['up', 2]]);
  assert.deepEqual(e.taps, []); assert.deepEqual(e.actions, []);
}));

test('tap dùng vị trí xuống/thả không cần move; kéo, kéo về tâm và giữ lâu không nhấp', () => environment(e => {
  e.dispatch('pointerdown');
  assert.equal(e.input.pointer.x, 700);
  e.dispatch('pointerup', { clientX: 705, timeStamp: 100 });
  assert.equal(e.taps.length, 1); assert.equal(e.taps[0].x, 705);
  e.dispatch('pointerdown'); e.dispatch('pointermove', { clientX: 730 });
  e.dispatch('pointerup', { timeStamp: 100 });
  e.dispatch('pointerdown'); e.dispatch('pointerup', { timeStamp: 500 });
  assert.equal(e.taps.length, 1); assert.deepEqual(e.actions, []);
}));

test('hai ngón trên canvas, thả lần lượt và lượt tap kế tiếp', () => environment(e => {
  e.dispatch('pointerdown'); e.dispatch('pointerdown', { pointerId: 2, clientX: 800 });
  e.dispatch('pointerup', { timeStamp: 100 });
  e.dispatch('pointerup', { pointerId: 2, clientX: 800, timeStamp: 110 });
  assert.deepEqual(e.taps, []);
  e.dispatch('pointerdown'); e.dispatch('pointerup', { timeStamp: 100 });
  assert.equal(e.taps.length, 1);
}));

test('pen được phân loại như touch; UI không nhận cần hoặc tap game', () => environment(e => {
  e.dispatch('pointerdown', { pointerType: 'pen' });
  e.dispatch('pointerup', { pointerType: 'pen', timeStamp: 100 });
  assert.equal(e.taps.length, 1);
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 }, {});
  e.dispatch('pointerup', { clientX: 100, clientY: 600, timeStamp: 100 }, {});
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 }); assert.equal(e.taps.length, 1);
}));

test('cancel, mất capture, blur, orientationchange, mở bảng và đổi thiết bị không kẹt cần/tap', () => environment(e => {
  const endings = [
    () => e.dispatch('pointercancel'),
    () => e.canvas.releasePointerCapture(1),
    () => e.dispatch('blur'),
    () => e.dispatch('orientationchange'),
    () => { e.input.enabled = false; e.input.enabled = true; },
    () => e.dispatch('keydown', { code: 'KeyQ' }),
  ];
  for (const end of endings) {
    e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
    e.dispatch('pointermove', { clientX: 160, clientY: 600 });
    assert.equal(e.input.down('run'), true);
    end();
    assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 });
    assert.equal(e.input.down('run'), false); assert.equal(e.doc.body.children[0].classList.values.has('active'), false);
    e.dispatch('pointerup', { timeStamp: 100 });
  }
  assert.deepEqual(e.taps, []); assert.ok(e.resets >= 5);
  e.input.enabled = false;
  e.dispatch('pointerdown'); e.input.enabled = true; e.dispatch('pointerup', { timeStamp: 100 });
  assert.deepEqual(e.taps, []);
}));

test('resetTouch hủy cần/capture/tap, giữ quyền điều khiển kể cả khi input bị khóa', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 160, clientY: 600 });
  assert.equal(e.input.down('run'), true);
  assert.equal(e.canvas.hasPointerCapture(1), true);
  e.input.resetTouch();
  assert.equal(e.input.enabled, true);
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 });
  assert.equal(e.canvas.hasPointerCapture(1), false);
  assert.equal(e.doc.body.children[0].classList.values.has('active'), false);
  e.dispatch('pointerup', { timeStamp: 100 });
  assert.deepEqual(e.taps, []);
  e.input.enabled = false; e.input.resetTouch();
  assert.equal(e.input.enabled, false);
}));

test('giữ cần + chạm ngón khác vẫn phát tap đúng một lần; chụm hai ngón camera không tap', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  // Cả cần đứng yên cũng không phát thêm một tap khi thả sau ngón chọn ô.
  e.dispatch('pointerdown', { pointerId: 2 });
  e.dispatch('pointerup', { pointerId: 2, timeStamp: 100 });
  assert.equal(e.taps.length, 1); assert.equal(e.taps[0].x, 700);
  e.dispatch('pointerup', { clientX: 100, clientY: 600, timeStamp: 120 });
  assert.equal(e.taps.length, 1);
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 150, clientY: 600 });
  e.dispatch('pointerdown', { pointerId: 2 });
  e.dispatch('pointerdown', { pointerId: 3, clientX: 800 });
  e.dispatch('pointerup', { pointerId: 2, timeStamp: 100 });
  e.dispatch('pointerup', { pointerId: 3, clientX: 800, timeStamp: 110 });
  assert.equal(e.taps.length, 1); assert.ok(e.input.moveVector().x > 0);
}));

test('resize nhỏ/thanh địa chỉ giữ cần, đổi kích thước canvas lớn mới reset', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 150, clientY: 600 });
  for (const height of [750, 700, 800]) {
    e.canvas.rect.height = height; e.dispatch('resize');
    assert.ok(e.input.moveVector().x > 0); assert.equal(e.resets, 0);
  }
  e.canvas.rect.width = 600; e.dispatch('resize');
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 }); assert.equal(e.resets, 1);
  e.dispatch('pointerup', { timeStamp: 100 }); assert.equal(e.taps.length, 0);
}));

test('chạm nhanh vùng cần không phát tap; kéo rồi về tâm không biến thành tap', () => environment(e => {
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointerup', { clientX: 100, clientY: 600, timeStamp: 100 });
  assert.equal(e.taps.length, 0);
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 150, clientY: 600 });
  e.dispatch('pointerup', { clientX: 100, clientY: 600, timeStamp: 100 });
  assert.equal(e.taps.length, 0);
}));

test('ngón kéo đồ/làm liên tục được bắt trước camera/cần; ngón thêm không tạo tap', () => environment(e => {
  const events = [];
  e.input.setTouchInteraction({ wants: () => true, start: () => events.push('start'),
    move: () => events.push(e.input.pointer.x), end: cancel => events.push(cancel ? 'cancel' : 'end') });
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 200, clientY: 600 });
  e.dispatch('pointerdown', { pointerId: 2 });
  e.dispatch('pointermove', { pointerId: 2, clientX: 800 });
  e.dispatch('pointerup', { timeStamp: 100 });
  e.dispatch('pointerup', { pointerId: 2, timeStamp: 110 });
  assert.deepEqual(events, ['start', 200, 'end']);
  assert.deepEqual(e.camera, []); assert.deepEqual(e.taps, []);
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 });
  e.dispatch('pointerdown'); e.input.enabled = false;
  assert.equal(events.at(-1), 'cancel');
  e.input.enabled = true; e.dispatch('pointerup', { timeStamp: 100 });
  assert.deepEqual(e.camera, [['up', 1]]); assert.deepEqual(e.taps, []);
}));

test('Làm liên tục chạm công trình mở bảng ngay trong start không để lại ngón bị bắt', () => environment(e => {
  let starts = 0, cancels = 0;
  e.input.setTouchInteraction({ wants: () => true,
    start() { starts++; e.input.enabled = false; }, move() {}, end() { cancels++; } });
  e.dispatch('pointerdown');
  assert.equal(starts, 1); assert.equal(cancels, 1); assert.equal(e.canvas.captures.size, 0);
  e.input.enabled = true; e.dispatch('pointerup'); e.dispatch('pointerdown');
  assert.equal(starts, 2); assert.equal(cancels, 2); assert.equal(e.canvas.captures.size, 0);
}));

test('PC giữ WASD/Shift, ngưỡng kéo 6px, nhấp Mouse0 và cuộn; không phát tap cảm ứng', () => environment(e => {
  assert.equal(e.input.mode, 'mouse');
  e.dispatch('keydown', { code: 'KeyW' }); e.dispatch('keydown', { code: 'ShiftLeft' });
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 1 }); assert.equal(e.input.down('run'), true);
  e.dispatch('keyup', { code: 'KeyW' }); e.dispatch('keyup', { code: 'ShiftLeft' });
  e.dispatch('pointerdown', { pointerType: 'mouse' });
  e.dispatch('pointermove', { pointerType: 'mouse', movementX: 5 });
  e.dispatch('pointerup', { pointerType: 'mouse' });
  assert.equal(e.actions.filter(a => a === 'useTool').length, 1);
  e.dispatch('pointerdown', { pointerType: 'mouse' });
  e.dispatch('pointermove', { pointerType: 'mouse', movementX: 6 });
  assert.equal(e.input.dragging, true); assert.equal(e.input.lookDelta().x, 6);
  e.dispatch('pointerup', { pointerType: 'mouse' });
  assert.equal(e.actions.filter(a => a === 'useTool').length, 1);
  e.dispatch('wheel', { deltaY: 100 }); assert.equal(e.input.wheel(), 1);
  assert.deepEqual(e.taps, []);
  e.input.endFrame(); assert.equal(e.input.wheel(), 0); assert.equal(e.input.lookDelta().x, 0);
}));

test('T-051: tắt cần thì chạm góc trái-dưới thành tap/camera; tắt giữa lúc giữ cần thì thả cần', () => environment(e => {
  const stick = e.doc.body.children[0];
  e.input.setTouchStick(false);
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  assert.equal(stick.hidden, true); assert.deepEqual(e.camera, [['down', 1]]);
  e.dispatch('pointerup', { clientX: 100, clientY: 600, timeStamp: 50 });
  assert.equal(e.taps.length, 1); assert.equal(e.taps[0].fromStick, undefined);
  e.input.setTouchStick(true);
  e.dispatch('pointerdown', { pointerId: 2, clientX: 100, clientY: 600, timeStamp: 100 });
  e.dispatch('pointermove', { pointerId: 2, clientX: 128, clientY: 600, timeStamp: 110 });
  assert.deepEqual(e.input.moveVector(), { x: .5, y: 0 });
  e.input.setTouchStick(false);
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 }); assert.equal(stick.hidden, true);
  e.dispatch('pointermove', { pointerId: 2, clientX: 170, clientY: 550, timeStamp: 120 });
  assert.deepEqual(e.input.moveVector(), { x: 0, y: 0 });
  e.dispatch('pointerup', { pointerId: 2, clientX: 170, clientY: 550, timeStamp: 130 });
  assert.equal(e.taps.length, 1); // ngón cần cũ không tạo tap
}));

test('T-103: cài đặt cũ mặc định bật cần, lưu được trạng thái tắt', () => {
  const store = memoryStore(), bus = new EventBus();
  assert.equal(new Settings(bus, store).data.touchStick, true);
  store.setItem('myfarm.settings', JSON.stringify({ version: 3 }));
  const settings = new Settings(bus, store);
  assert.equal(settings.data.touchStick, true);
  settings.set('touchStick', false);
  assert.equal(new Settings(bus, store).data.touchStick, false);
});

test('T-103: ngoài vòng cần vẫn là tap, trong vòng điều khiển di chuyển', () => environment(e => {
  e.input.setTouchStick(true);
  e.dispatch('pointerdown', { clientX: 250, clientY: 600 });
  e.dispatch('pointerup', { clientX: 250, clientY: 600, timeStamp: 50 });
  assert.equal(e.taps.length, 1);
  e.dispatch('pointerdown', { clientX: 100, clientY: 600 });
  e.dispatch('pointermove', { clientX: 128, clientY: 600 });
  assert.equal(e.input.moveVector().x, .5);
  e.dispatch('pointerup', { clientX: 128, clientY: 600 });
  assert.equal(e.input.moveVector().x, 0);
}));
