import test from 'node:test';
import assert from 'node:assert/strict';
import { createDebugPanel } from '../src/ui/debugPanel.js';
import { InputManager } from '../src/input/inputManager.ts';
import { EventBus } from '../src/core/eventBus.ts';

function dom() {
  const doc = { activeElement: null };
  class Node {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.events = {}; this.attributes = {}; this.open = false; this.checked = false; this._value = ''; }
    appendChild(node) { this.children.push(node); node.parent = this; return node; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, fn) { this.events[name] = fn; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() { doc.activeElement = this; }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
    remove() { this.parent.children = this.parent.children.filter(c => c !== this); }
    get value() { return this._value || (this.tagName === 'SELECT' ? this.children[0]?.value : ''); }
    set value(v) { this._value = v; }
    get textContent() { return this._text ?? ''; }
    set textContent(v) { this._text = v; }
  }
  doc.createElement = tag => new Node(tag); doc.createTextNode = text => ({ textContent: text, children: [] }); doc.body = new Node('body');
  const all = node => [node, ...node.children.flatMap(all)];
  const findText = text => all(doc.body).find(n => n.textContent === text);
  const findId = id => all(doc.body).find(n => n.id === id);
  return { doc, Node, findText, findId };
}

test('DOM Test mở/đóng, giữ khóa điều khiển, nút dùng đúng lựa chọn và xóa phải confirm', () => {
  const priorDoc = globalThis.document, priorConfirm = globalThis.confirm;
  const { doc, findText, findId } = dom(); globalThis.document = doc;
  const calls = []; let allowed = false, locked = false, refreshed = 0;
  try {
    const panel = createDebugPanel({
      run: (action, value, options) => { calls.push({ action, value, options }); return 'Đã thử'; },
      refresh: () => refreshed++, toast: () => {}, canOpen: () => allowed,
      onOpen: () => { locked = true; }, onClose: () => { locked = false; },
    });
    panel.toggle(); assert.equal(panel.open, false); assert.equal(locked, false);
    allowed = true; findId('debugToggle').onclick();
    assert.equal(panel.open, true); assert.equal(locked, true); assert.equal(findId('debugToggle').attributes['aria-expanded'], 'true');
    findText('+1 giờ').onclick(); assert.deepEqual(calls[0], { action: 'time', value: 3_600_000, options: { size: 5, free: false } });
    assert.equal(refreshed, 1);
    const controls = node => [node, ...node.children.flatMap(controls)];
    controls(findId('debugPanel')).find(n => n.tagName === 'SELECT').value = '15';
    controls(findId('debugPanel')).find(n => n.type === 'checkbox').checked = true;
    findText('Tự gieo giống đang chọn').onclick(); assert.deepEqual(calls.at(-1).options, { size: 15, free: true });
    const before = calls.length;
    globalThis.confirm = () => false; findText('Xóa save và offset…').onclick(); assert.equal(calls.length, before);
    globalThis.confirm = () => true; findText('Xóa save và offset…').onclick(); assert.equal(calls.at(-1).action, 'delete');
    let prevented = false; findId('debugPanel').events.cancel({ preventDefault() { prevented = true; } });
    assert.ok(prevented); assert.equal(panel.open, false); assert.equal(locked, false);
    assert.equal(findId('debugToggle').attributes['aria-expanded'], 'false');
    panel.toggle(); panel.toggle(); assert.equal(panel.open, false);
    panel.dispose(); assert.equal(doc.body.children.length, 0);
  } finally {
    if (priorDoc === undefined) delete globalThis.document; else globalThis.document = priorDoc;
    if (priorConfirm === undefined) delete globalThis.confirm; else globalThis.confirm = priorConfirm;
  }
});

test('InputManager nhận F9 một lần, chạy khi input tắt, bỏ qua ô nhập/select/contenteditable', () => {
  const priorWindow = globalThis.window, listeners = {};
  globalThis.window = { addEventListener: (name, fn) => { (listeners[name] ??= []).push(fn); } };
  try {
    const bus = new EventBus(), calls = [], canvas = { addEventListener() {} };
    const input = new InputManager(bus, { data: { controls: { bindings: null } } }, canvas);
    bus.on('input:action', data => calls.push(data.action));
    const key = (name, target = { tagName: 'BODY' }, repeat = false) => {
      const event = { code: 'F9', repeat, target, preventDefault() {} };
      for (const listener of listeners[name]) listener(event);
    };
    input.enabled = true; key('keydown'); key('keydown', undefined, true);
    assert.deepEqual(calls, ['testPanel']); key('keyup');
    input.enabled = false; key('keydown'); key('keyup'); assert.equal(calls.length, 2);
    for (const target of [{ tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT', type: 'number' },
      { tagName: 'SELECT' }, { tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }]) {
      key('keydown', target); key('keyup', target);
    }
    assert.equal(calls.length, 2); key('keydown'); key('keyup'); assert.equal(calls.length, 3);
  } finally {
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
  }
});

test('moveVector tái sử dụng đầu ra, giữ chuẩn hóa bàn phím/tay cầm và trả 0 khi khóa input', () => {
  const priorWindow = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const input = new InputManager(new EventBus(), { data: { controls: { bindings: null } } }, { addEventListener() {} });
    const out = { x: 99, y: 99 };
    assert.equal(input.moveVector(out), out); assert.deepEqual(out, { x: 0, y: 0 });
    input.enabled = true;
    input.codesDown.add('KeyW'); input.codesDown.add('KeyD');
    input.moveVector(out);
    assert.ok(Math.abs(out.x - Math.SQRT1_2) < 1e-12); assert.equal(out.x, out.y);
    const snapshot = input.moveVector();
    assert.notEqual(snapshot, out);
    input.pad = { axes: [-1, 0.5] };
    input.moveVector(out); assert.ok(out.x < 0 && out.y < 0); assert.ok(Math.hypot(out.x, out.y) <= 1);
    input.enabled = false; input.moveVector(out);
    assert.deepEqual(out, { x: 0, y: 0 }); assert.ok(snapshot.x > 0 && snapshot.y > 0);
  } finally {
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
  }
});

test('bảng Test dùng lại nút tải chậm, không tạo nút thứ hai và vẫn mở/đóng được', () => {
  const priorDoc = globalThis.document;
  const { doc, findId } = dom(); globalThis.document = doc;
  try {
    const launcher = doc.createElement('button'); launcher.id = 'debugToggle'; doc.body.appendChild(launcher);
    let locked = false;
    const panel = createDebugPanel({ toggleButton: launcher, run() {}, refresh() {}, toast() {},
      canOpen: () => true, onOpen: () => { locked = true; }, onClose: () => { locked = false; } });
    assert.equal(doc.body.children.filter(node => node.id === 'debugToggle').length, 1);
    assert.equal(findId('debugToggle'), launcher);
    launcher.onclick(); assert.equal(panel.open, true); assert.equal(locked, true);
    launcher.onclick(); assert.equal(panel.open, false); assert.equal(locked, false);
    panel.dispose(); assert.equal(doc.body.children.length, 0);
  } finally {
    if (priorDoc === undefined) delete globalThis.document; else globalThis.document = priorDoc;
  }
});
