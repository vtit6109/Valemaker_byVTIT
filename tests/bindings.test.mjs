import './helpers/audioStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync } from 'node:fs';
import { InputManager } from '../src/input/inputManager.ts';
import { setupBindingsUI } from '../src/input/bindingsUI.js';
import { EventBus } from '../src/core/eventBus.ts';
import { Settings, memoryStore } from '../src/core/settings.ts';
import { createPanelManager } from '../src/ui/panel.js';
import { createGameUI } from '../src/ui/gameUI.js';
import { conflicts, defaultBindings, loadBindings, ACTIONS, SYSTEM_ACTIONS } from '../src/input/bindings.ts';

const main = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const handler = main.slice(marker(main, '  function handleInputAction('), marker(main, '  const ambience'));
const rotateHandler = main.slice(marker(main, '  function rotatePlacement()'), marker(main, '  rotateButton.onclick'));

// Real Settings UI, InputManager and entry handler; only DOM/world boundaries are simulated.
function environment(run, { ready = true } = {}) {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  const listeners = new Map(), nodes = new Map(), calls = [];
  class Node {
    constructor(tag = 'button') { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attributes = {}; }
    appendChild(n) { this.children.push(n); return n; }
    setAttribute(k, v) { this.attributes[k] = v; }
    getAttribute(k) { return this.attributes[k] ?? null; }
    click() { this.onclick?.(); }
    addEventListener() {}
    querySelector(tag) { return this.children.find(n => n.tagName === tag.toUpperCase()) ?? null; }
    querySelectorAll() { return []; }
    focus() {}
    blur() {}
  }
  const toolButtons = [...html.matchAll(/<button\b[^>]*data-t="(\d+)"[^>]*title="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map(([, tool, title, content]) => {
    const button = new Node(); button.dataset.t = tool; button.title = title;
    const label = new Node('small'); label.textContent = content.match(/<small>(.*?)<\/small>/)?.[1]; button.appendChild(label);
    const action = content.match(/data-key-action="([^"]+)"/);
    if (action) { const kbd = new Node('kbd'); kbd.dataset.keyAction = action[1]; button.appendChild(kbd); }
    return button;
  });
  const hints = [...html.matchAll(/<kbd data-key-action="([^"]+)">/g)].map(([, action]) => {
    const node = new Node('kbd'); node.dataset.keyAction = action; return node;
  });
  globalThis.window = {
    addEventListener(name, fn, options) { const capture = typeof options === 'boolean' ? options : !!options?.capture; const list = listeners.get(name) ?? []; list.push({ fn, capture }); listeners.set(name, list); },
    removeEventListener(name, fn) { listeners.set(name, (listeners.get(name) ?? []).filter(e => e.fn !== fn)); },
  };
  globalThis.document = {
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); },
    createElement: tag => new Node(tag), activeElement: new Node(),
    querySelectorAll: selector => selector === '#tools button[data-t]' ? toolButtons
      : selector === '[data-key-action]' ? [...hints, ...toolButtons.flatMap(b => b.children.filter(n => n.dataset.keyAction))] : [],
    querySelector: selector => toolButtons.find(b => selector === `#tools button[data-t="${b.dataset.t}"]`) ?? null,
  };
  const bus = new EventBus(), store = memoryStore(), settings = new Settings(bus, store);
  const input = new InputManager(bus, settings, new Node()); input.enabled = true;
  const state = {
    $: id => document.getElementById(id), input, debugPanel: null, teleport: { active: false }, toggleDebugPanel: () => calls.push('testPanel'),
    FEATURES: { animals: false, processing: false }, panels: { current: null, toggle: panel => calls.push(panel), open: panel => calls.push(panel) }, questPanel: { toggle: () => calls.push('quests') },
    persist: manual => calls.push(['save', manual]), cancelWork: () => calls.push('cancelWork'),
    movingObject: null, tool: 1, T: { MOVE: 14, PLACE: 13, REMOVE: 11, FEED: 12 }, rot: 0, placement: {preview:null},
    chooseTool: tool => calls.push(['choose', tool]), setTool: tool => calls.push(['set', tool]),
    updateHover: () => calls.push('hover'), cancelItemMove: () => calls.push('cancelMove'),
    player: { controllable: true, toggleSit: () => calls.push('sit'), wave: () => calls.push('wave') },
    openProcessing: () => calls.push('processing'), openTeleport: () => calls.push('teleport'),
    toggleTractor: () => calls.push('tractor'), refuelTractor: () => calls.push('fuel'),
    toolWheel: { open: false, openFromKey() { this.open = true; calls.push('wheel'); }, close() { if (this.open) { this.open = false; calls.push('wheelClose'); } } },
  };
  const onAction = new Function('state', `with (state) { ${rotateHandler} ${handler}; return handleInputAction; }`)(state);
  function registerHandler() {
    bus.on('input:action', onAction);
    input.quickSaveReady = true;
  }
  if (ready) registerHandler();
  const ui = createGameUI(state.panels, input);
  ui.updateItems({ canFeed: false }); // Initial farm refresh runs before bindings UI in the entry.
  const cancel = setupBindingsUI(input, bus);
  function key(code, extra = {}) {
    const e = { code, key: code === 'Escape' ? 'Escape' : code, target: { tagName: 'BODY' }, repeat: false,
      preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
    for (const { fn } of [...(listeners.get('keydown') ?? [])].sort((a, b) => Number(!!b.capture) - Number(!!a.capture))) {
      fn(e); if (e.stopped) break;
    }
    for (const { fn } of listeners.get('keyup') ?? []) fn(e);
    return e;
  }
  const rebindButton = (action, slot = 0) => nodes.get('bindingControls').children
    .flatMap(row => row.children[1].children).find(b => b.dataset.binding === action && b.dataset.slot === String(slot));
  try { return run({ input, bus, settings, store, calls, state, key, rebindButton, nodes, cancel, ui, toolButtons, hints, registerHandler, onAction }); }
  finally {
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  }
}

test('Cài đặt đổi M/J/X/Delete/F/R/0–9/Y/T/V/U/H: phím mới tới handler thật, phím cũ hết tác dụng', () => environment(e => {
  const cases = [
    ['inventory', 'KeyK', 'inventoryPanel'], ['map', 'KeyL', 'mapPanel'], ['market', 'KeyM', 'marketPanel'], ['quests', 'KeyJ', 'quests'],
    ['hotbar11', 'KeyX', ['set', 11]], ['tractorToggle', 'KeyT', 'tractor'],
    ['tractorRefuel', 'KeyV', 'fuel'], ['teleport', 'KeyU', 'teleport'], ['help', 'KeyH', 'helpPanel'],
    ...Array.from({ length: 10 }, (_, n) => [`hotbar${n + 1}`, `Digit${(n + 1) % 10}`, ['choose', n + 1]]),
  ];
  for (const [action, oldCode, expected] of cases) {
    e.key(oldCode); assert.deepEqual(e.calls.at(-1), expected, `${action} default`);
    const button = e.rebindButton(action); button.onclick();
    const before = e.calls.length; e.key('KeyP'); assert.equal(e.calls.length, before, 'capture never runs gameplay');
    assert.equal(button.textContent, 'P');
    e.key(oldCode); assert.equal(e.calls.length, before, `${action} old code`);
    e.key('KeyP'); assert.deepEqual(e.calls.at(-1), expected, `${action} rebound`);
    const persisted = new Settings(new EventBus(), e.store);
    assert.deepEqual(persisted.data.controls.bindings[action], e.input.keysOf(action));
    e.input.resetBindings();
  }
  e.key('Delete'); assert.deepEqual(e.calls.at(-1), ['set', 11]);
  e.rebindButton('hotbar11', 1).onclick(); e.key('KeyP'); const before = e.calls.length;
  e.key('Delete'); assert.equal(e.calls.length, before); e.key('KeyP'); assert.deepEqual(e.calls.at(-1), ['set', 11]);
  e.rebindButton('rotate').onclick(); e.key('KeyO');
  const rot = e.state.rot; e.key('KeyR'); assert.equal(e.state.rot, rot);
  e.key('KeyO'); assert.equal(e.state.rot, (rot + 1) % 4);
}));

test('đổi phím không trùng chéo nhóm, Esc hủy capture, reset, phím giữ và picker vẫn dùng bindings', () => environment(e => {
  e.rebindButton('market').onclick(); e.key('KeyR');
  assert.deepEqual(e.input.keysOf('rotate'), ['Pad3']);
  const rot = e.state.rot; e.key('KeyR'); assert.equal(e.state.rot, rot); assert.equal(e.calls.at(-1), 'marketPanel');
  e.rebindButton('quests').onclick(); e.key('Escape'); assert.deepEqual(e.input.keysOf('quests'), ['KeyJ']);
  e.nodes.get('resetBindings').onclick(); assert.deepEqual(e.input.keysOf('rotate'), ['KeyR', 'Pad3']);
  e.rebindButton('market', 1).onclick(); e.key('KeyM');
  const duplicates = e.calls.length; e.key('KeyM'); assert.equal(e.calls.length, duplicates + 1);
  assert.deepEqual(e.input.keysOf('market'), ['KeyM']);
  e.rebindButton('useToolHold').onclick(); e.key('KeyP');
  e.input.onKey({ code: 'KeyP', target: { tagName: 'BODY' }, preventDefault() {} }, true);
  assert.equal(e.input.down('useToolHold'), true);
  e.input.onKey({ code: 'KeyP' }, false); assert.equal(e.input.down('useToolHold'), false);
  e.input.enabled = false; e.state.panels.current = 'seedPanel';
  e.key('Digit3'); assert.deepEqual(e.calls.at(-1), ['choose', 3]);
  e.state.panels.current = 'settingsPanel'; const before = e.calls.length;
  e.key('Digit3'); assert.equal(e.calls.length, before);
  e.key('KeyM'); assert.equal(e.calls.at(-1), 'marketPanel');
}));

test('F5 lưu một lần, chặn reload; Ctrl+R/F3 và nhập chữ không chạy gameplay', () => environment(e => {
  const event = e.key('F5'); assert.equal(event.defaultPrevented, true); assert.deepEqual(e.calls, [['save', true]]);
  e.key('F5', { repeat: true }); assert.equal(e.calls.length, 1);
  e.input.enabled = false; e.key('F5'); assert.equal(e.calls.length, 2);
  const typing = e.key('F5', { target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(typing.defaultPrevented, true); assert.equal(e.calls.length, 2);
  for (const code of ['KeyM', 'KeyJ', 'KeyX', 'KeyF', 'KeyR', 'Digit1', 'KeyY']) {
    e.key(code, { target: { tagName: 'TEXTAREA' } });
    e.key(code, { ctrlKey: true });
  }
  assert.equal(e.calls.length, 2);
  assert.equal(e.key('KeyR', { ctrlKey: true }).defaultPrevented, undefined);
  assert.equal(e.key('F3').defaultPrevented, undefined);
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
    assert.equal(e.key('F5', { [modifier]: true }).defaultPrevented, undefined);
  }
  assert.equal(e.calls.length, 2);
  e.rebindButton('quickSave').onclick(); e.key('F6');
  const before = e.calls.length;
  assert.equal(e.key('F5').defaultPrevented, undefined); assert.equal(e.calls.length, before);
  assert.equal(e.key('F6').defaultPrevented, true); assert.deepEqual(e.calls.at(-1), ['save', true]);
}));

test('F5 vẫn reload lúc tải, chỉ chặn sau khi đăng ký handler quickSave', () => environment(e => {
  e.input.enabled = false;
  for (const target of [{ tagName: 'BODY' }, { tagName: 'INPUT', type: 'text' }]) {
    assert.equal(e.key('F5', { target }).defaultPrevented, undefined);
  }
  assert.deepEqual(e.calls, []); assert.equal(e.input.pressed('quickSave'), false);
  e.registerHandler();
  assert.equal(e.key('F5').defaultPrevented, true); assert.deepEqual(e.calls, [['save', true]]);
  assert.equal(e.key('F5', { target: { tagName: 'TEXTAREA' } }).defaultPrevented, true);
  assert.equal(e.calls.length, 1);
  assert.match(main, /bus\.on\('input:action', handleInputAction\);\s*input\.quickSaveReady = true;/);
}, { ready: false }));

test('Numpad0–9 chọn đúng công cụ; ô phím thứ hai đổi được, settings cũ giữ nguyên', () => environment(e => {
  assert.deepEqual(conflicts(defaultBindings()), []);
  for (let slot = 1; slot <= 10; slot++) {
    const code = `Numpad${slot % 10}`;
    assert.deepEqual(e.input.keysOf(`hotbar${slot}`), [`Digit${slot % 10}`, code]);
    assert.equal(e.rebindButton(`hotbar${slot}`, 1).textContent, `Num ${slot % 10}`);
    assert.equal(e.key(code).defaultPrevented, true); assert.deepEqual(e.calls.at(-1), ['choose', slot]);
  }
  e.rebindButton('hotbar2', 1).onclick(); e.key('KeyP'); const before = e.calls.length;
  e.key('Numpad2'); assert.equal(e.calls.length, before);
  e.key('KeyP'); assert.deepEqual(e.calls.at(-1), ['choose', 2]);
  e.key('Digit2'); assert.deepEqual(e.calls.at(-1), ['choose', 2]);
  e.input.resetBindings(); e.input.enabled = false; e.state.panels.current = 'seedPanel';
  e.key('Numpad3'); assert.deepEqual(e.calls.at(-1), ['choose', 3]);
  e.settings.set('controls.bindings', { hotbar1: ['Digit1', 'KeyO'] });
  assert.deepEqual(e.input.keysOf('hotbar1'), ['Digit1', 'KeyO']);
  const saved = e.calls.length; e.key('Numpad1'); assert.equal(e.calls.length, saved);
  e.key('KeyO'); assert.deepEqual(e.calls.at(-1), ['choose', 1]);
}));

test('tooltip giữ mô tả đầy đủ, phím xoay cập nhật và không ghi đè nút Cho ăn', () => environment(e => {
  const button = tool => e.toolButtons.find(b => b.dataset.t === String(tool));
  for (const tool of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    const description = html.match(new RegExp(`data-t="${tool}"[^>]*title="([^·]+) ·`))[1];
    assert.ok(button(tool).title.startsWith(`${description} · `));
  }
  const feed = button(12);
  assert.equal(feed.disabled, true); assert.equal(feed.title, 'Sắp có · chờ mô hình vật nuôi');
  assert.equal(feed.querySelector('small').textContent, 'Sắp có');
  assert.equal(button(4).title, 'Thu hoạch / trả ô trống về cỏ · 4 / Num 4');
  assert.equal(button(10).title, 'Đặt đồ · 0 / Num 0, R xoay');
  e.rebindButton('hotbar4').onclick(); e.key('KeyP');
  e.rebindButton('hotbar10').onclick(); e.key('KeyO');
  e.rebindButton('rotate').onclick(); e.key('KeyL');
  assert.equal(button(4).title, 'Thu hoạch / trả ô trống về cỏ · P / Num 4');
  assert.equal(button(10).title, 'Đặt đồ · O / Num 0, L xoay');
  assert.equal(feed.title, 'Sắp có · chờ mô hình vật nuôi');
  e.ui.updateItems({ canFeed: true });
  assert.equal(feed.disabled, false); assert.equal(feed.title, 'Cho vật nuôi ăn · F');
  e.cancel(); assert.equal(feed.title, 'Cho vật nuôi ăn · F');
  e.nodes.get('resetBindings').onclick();
  assert.equal(button(4).title, 'Thu hoạch / trả ô trống về cỏ · 4 / Num 4');
  assert.equal(button(10).title, 'Đặt đồ · 0 / Num 0, R xoay');
}));

test('panel dùng phím đóng đã đổi, capture Esc khi đổi phím không bị panel nuốt', () => environment(e => {
  const panel = createPanelManager(() => {}, () => true, {
    isRebinding: () => e.input.isRebinding,
    isCloseEvent: event => e.input.keysOf('pause').includes(event.code),
  });
  panel.open('settingsPanel');
  e.rebindButton('pause').onclick(); e.key('Escape');
  assert.equal(panel.current, 'settingsPanel'); assert.equal(e.input.isRebinding, false);
  e.rebindButton('pause').onclick(); e.key('KeyP');
  e.key('Escape'); assert.equal(panel.current, 'settingsPanel');
  e.key('KeyP'); assert.equal(panel.current, null);
  panel.dispose();
}));

test('hướng dẫn Cải ngọt lấy dữ liệu thật, có Y và không còn keydown cứng trong entry', () => environment(e => {
  assert.equal(e.nodes.get('cropTimingHelp').textContent, 'Cải ngọt: 5 phút, tưới liên tục còn khoảng 2,5 phút.');
  assert.doesNotMatch(html, /data-key-action="processingInteract">Y</);
  assert.doesNotMatch(main, /addEventListener\(["']keydown|e\.(?:key|code)\b/);
}));

test('T-048: H là hành động hệ thống, thay bảng đang mở; H/Esc đóng, nhập chữ không mở', () => environment(e => {
  assert.equal(ACTIONS.find(action => action.id === 'help').group, 'system');
  assert.equal(SYSTEM_ACTIONS.has('help'), true);
  const panels = createPanelManager(open => { e.input.enabled = !open; }, () => true, {
    isRebinding: () => e.input.isRebinding, isCloseEvent: event => e.input.keysOf('pause').includes(event.code),
  });
  e.state.panels = panels;
  try {
    panels.open('settingsPanel'); assert.equal(e.input.enabled, false);
    e.key('KeyH'); assert.equal(panels.current, 'helpPanel');
    e.key('KeyH', { repeat: true }); assert.equal(panels.current, 'helpPanel');
    e.key('KeyH'); assert.equal(panels.current, null); assert.equal(e.input.enabled, true);
    e.key('KeyH', { target: { tagName: 'INPUT', type: 'text' } }); assert.equal(panels.current, null);
    e.key('KeyH', { ctrlKey: true }); assert.equal(panels.current, null);
    e.key('KeyH'); e.key('Escape'); assert.equal(panels.current, null);
    e.rebindButton('help').onclick(); e.key('KeyL');
    assert.ok(e.hints.filter(node => node.dataset.keyAction === 'help').every(node => node.textContent === 'L'));
    e.rebindButton('teleport').onclick(); e.key('KeyO');
    assert.ok(e.hints.filter(node => node.dataset.keyAction === 'teleport').every(node => node.textContent === 'O'));
    assert.equal(e.nodes.get('teleportToggle').dataset.tooltip, 'Dịch chuyển gần trụ trong 2 m · O');
    assert.equal(e.nodes.get('teleportToggle').attributes['aria-label'], 'Dịch chuyển gần trụ trong 2 m · O');
    e.key('KeyH'); assert.equal(panels.current, null);
    e.key('KeyL'); assert.equal(panels.current, 'helpPanel');
  } finally { panels.dispose(); }
}));

test('T-048: bindings cũ H dịch chuyển → U, không trùng phím, không sửa dữ liệu gốc và giữ lựa chọn mới', () => environment(e => {
  const saved = defaultBindings(); delete saved.help;
  saved.teleport = ['KeyP', 'KeyH'];
  const before = structuredClone(saved), loaded = loadBindings(saved);
  assert.deepEqual(saved, before);
  assert.deepEqual(loaded.teleport, ['KeyP', 'KeyU']);
  assert.deepEqual(loaded.help, ['KeyH']);
  for (const action of ACTIONS.filter(action => !['teleport', 'help'].includes(action.id))) {
    assert.deepEqual(loaded[action.id], saved[action.id], `${action.id} giữ nguyên phím`);
  }
  assert.deepEqual(conflicts(loaded), []); assert.deepEqual(loadBindings(loaded), loaded);
  e.settings.set('controls.bindings', saved);
  e.key('KeyH'); assert.equal(e.calls.at(-1), 'helpPanel');
  e.key('KeyU'); assert.equal(e.calls.at(-1), 'teleport');
  e.rebindButton('help').onclick(); e.key('KeyL');
  const restored = new Settings(new EventBus(), e.store);
  assert.deepEqual(loadBindings(restored.data.controls.bindings).teleport, ['KeyP', 'KeyU']);
  const intentional = { ...defaultBindings(), help: [], teleport: ['KeyH'] };
  assert.deepEqual(loadBindings(intentional), intentional);
}));

test('T-048: settings chưa có help, H đã dùng để ngồi và teleport trống → giữ nguyên H và các hành động khác', () => {
  const saved = defaultBindings(); delete saved.help;
  saved.sit = ['KeyH']; saved.teleport = [];
  const before = structuredClone(saved), loaded = loadBindings(saved);
  assert.deepEqual(loaded.help, [], 'Hướng dẫn để trống khi H thuộc hành động khác');
  for (const [action, keys] of Object.entries(saved)) {
    assert.deepEqual(loaded[action], keys, `${action} không mất phím đã lưu`);
  }
  assert.deepEqual(conflicts(loaded), []);
  assert.deepEqual(saved, before);
  assert.deepEqual(loadBindings(loaded), loaded);
});

test('T-048: U đã thuộc hành động khác → giữ H dịch chuyển, không lấy U hay làm rỗng hành động tùy chỉnh', () => environment(e => {
  const saved = defaultBindings(); delete saved.help;
  saved.teleport = ['KeyP', 'KeyH']; saved.market = ['KeyU'];
  const before = structuredClone(saved), loaded = loadBindings(saved);
  assert.deepEqual(loaded.help, []);
  for (const [action, keys] of Object.entries(saved)) {
    assert.deepEqual(loaded[action], keys, `${action} giữ nguyên toàn bộ phím`);
    assert.ok(loaded[action].length > 0, `${action} không bị rỗng`);
  }
  assert.deepEqual(conflicts(loaded), []);
  assert.deepEqual(saved, before);
  assert.deepEqual(loadBindings(loaded), loaded);
  e.settings.set('controls.bindings', saved);
  e.key('KeyU'); assert.equal(e.calls.at(-1), 'marketPanel');
  e.key('KeyH'); assert.equal(e.calls.at(-1), 'teleport');
  e.key('KeyP'); assert.equal(e.calls.at(-1), 'teleport');
}));

test('T-048: nút Hướng dẫn mở/đóng panel qua cùng handler trên menu cảm ứng', () => environment(e => {
  const panels = createPanelManager(() => {}, () => true);
  try {
    createGameUI(panels, e.input);
    e.nodes.get('helpToggle').onclick(); assert.equal(panels.current, 'helpPanel');
    assert.equal(e.nodes.get('helpPanel').hidden, false);
    e.nodes.get('helpToggle').onclick(); assert.equal(panels.current, null);
  } finally { panels.dispose(); }
}));

test('T-051: bỏ Space làm ô trước mặt; settings cũ còn useFront thì bỏ, không xung đột', () => {
  assert.equal(defaultBindings().useFront, undefined);
  assert.deepEqual(conflicts(defaultBindings()), []);
  const loaded = loadBindings({ help: ['KeyH'], useFront: ['Space'] });
  assert.equal(Object.hasOwn(loaded, 'useFront'), false);
  assert.deepEqual(conflicts(loaded), []);
});

test('T-050: phím khác khi vòng công cụ mở thì đóng vòng trước (không khóa input sau khi đóng bảng)', () => environment(e => {
  e.onAction({ action: 'toolWheel' }); assert.equal(e.state.toolWheel.open, true);
  e.calls.length = 0; e.onAction({ action: 'market' });
  assert.deepEqual(e.calls, ['wheelClose', 'marketPanel']);
  e.onAction({ action: 'toolWheel' }); e.calls.length = 0; e.onAction({ action: 'toolWheel' });
  assert.equal(e.state.toolWheel.open, true); assert.ok(!e.calls.includes('wheelClose'));
}));


test('T-073: Esc mở menu, đóng bảng trước và giữ ưu tiên hủy đặt hoặc di chuyển', () => environment(e => {
  const panels = createPanelManager(open => { e.input.enabled = !open; });
  e.state.panels = panels;
  const menu = document.getElementById('farmMenuToggle');
  menu.setAttribute('aria-expanded', 'false');
  menu.onclick = () => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true'));
  e.key('Escape'); assert.equal(menu.getAttribute('aria-expanded'), 'true'); assert.equal(panels.current, null);
  e.key('Escape'); assert.equal(menu.getAttribute('aria-expanded'), 'false'); assert.equal(panels.current, null);
  panels.open('helpPanel'); e.key('Escape'); assert.equal(panels.current, null);
  e.state.tool = e.state.T.MOVE; e.key('Escape'); assert.equal(e.calls.at(-1), 'hover');
  assert.equal(panels.current, null);
  e.state.tool = e.state.T.PLACE; e.state.toast = () => {}; e.key('Escape');
  assert.ok(e.calls.some(call => Array.isArray(call) && call[0] === 'set' && call[1] === 0));
  assert.equal(panels.current, null);
  e.state.tool = 1; e.state.toolWheel.open = true; e.key('Escape');
  assert.equal(panels.current, null); assert.equal(e.state.toolWheel.open, false);
  panels.dispose();
}));

test('T-077: lưu quyền input gốc khi bảng mở lúc đang chặn dọc', () => environment(({ input }) => {
  input.setOrientationBlocked(true);
  assert.equal(input.enabled, false);
  assert.equal(input.requested, true);
  const saved = input.requested;
  input.enabled = false;
  input.enabled = saved;
  assert.equal(input.enabled, false);
  input.setOrientationBlocked(false);
  assert.equal(input.enabled, true);
  input.enabled = false;
  input.setOrientationBlocked(true);
  const disabled = input.requested;
  input.enabled = disabled;
  input.setOrientationBlocked(false);
  assert.equal(input.enabled, false);
  assert.match(main, /inputBeforePanel = input\.requested/);
  assert.match(main, /wheelInputBefore = input\.requested/);
  const teleport = readFileSync(new URL('../src/game/Teleport.js', import.meta.url), 'utf8');
  assert.match(teleport, /previous = \{ input: input\.requested/);
}));

 test('Kho cũ chỉ nhận K nếu phím chưa được hành động khác dùng', () => {
  const old = defaultBindings(); delete old.inventory;
  assert.deepEqual(loadBindings(old).inventory, ['KeyK']);
  old.help = ['KeyK'];
  assert.deepEqual(loadBindings(old).inventory, []);
});


test('T-094: bindings cũ chỉ nhận L nếu chưa dùng và giữ phím bản đồ đã lưu', () => {
  const old = defaultBindings(); delete old.map;
  assert.deepEqual(loadBindings(old).map, ['KeyL']);
  old.help = ['KeyL'];
  assert.deepEqual(loadBindings(old).map, []);
  old.map = ['KeyP'];
  assert.deepEqual(loadBindings(old).map, ['KeyP']);
});
