import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createProcessingPanel } from '../src/ui/processingPanel.js';
import { createPanelManager } from '../src/ui/panel.js';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { PROCESSING_BUILDINGS } from '../src/systems/processing/data.ts';
import { clearDebugTime, advanceGameTime, gameNow } from '../src/core/gameTime.js';
import { DEFAULT_ASSET_IDS } from '../src/systems/farming/availability.ts';

function dom() {
  const nodes = new Map(), listeners = new Map(); let writes = 0;
  const doc = { activeElement: null };
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.value = ''; this.hidden = true; this.disabled = false; this.tabIndex = 0; }
    appendChild(node) { this.children.push(node); if (this.tag === 'select' && this.children.length === 1) this.value = node.value; writes++; return node; }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = nodes; this.value = ''; writes++; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(type, cb) { this[type] = cb; }
    querySelector(selector) { return selector === '[data-panel-close]' ? this.close : null; }
    querySelectorAll() { return this.children; }
    getClientRects() { return this.hidden ? [] : [{}]; }
    focus() { doc.activeElement = this; }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
  }
  doc.getElementById = id => id == null ? null : nodes.get(id) ?? (() => { const node = new Element(id === 'processingRecipe' ? 'select' : 'div'); nodes.set(id, node); return node; })();
  doc.createElement = tag => new Element(tag);
  const win = { localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  return { doc, win, listeners, Element, reset() { writes = 0; }, get writes() { return writes; } };
}

test('bảng chế biến dùng panel chung: nạp/chờ/thu, kho đầy, giữ node, Esc/nền/đóng khôi phục điều khiển', () => {
  const prevDoc = globalThis.document, prevWindow = globalThis.window, prevStorage = globalThis.localStorage, env = dom();
  globalThis.document = env.doc; globalThis.window = env.win; globalThis.localStorage = env.win.localStorage;
  clearDebugTime(); const epoch = gameNow();
  const $ = id => env.doc.getElementById(id), farm = new FarmState(epoch, 10000); farm.debugSetLevel(12);
  farm.buyBuilding(PROCESSING_BUILDINGS[0].id, 2, 2, epoch); farm.inventory.add('trai_cay', 20);
  const obj = { c: 2, r: 2, item: { id: PROCESSING_BUILDINGS[0].id } };
  let control = true, notifications = [];
  $('processingPanel').close = new env.Element('button');
  const panels = createPanelManager(open => { control = !open; });
  let panel;
  try {
    panel = createProcessingPanel({ getFarm: () => farm, panels, onChange: now => panel.update(farm, now), toast: msg => notifications.push(msg) });
    panel.open(obj);
    assert.equal(panels.current, 'processingPanel'); assert.equal(control, false); assert.equal($('panelShade').hidden, false);
    assert.equal($('processingRecipe').children.length, 2); assert.match($('processingInputs').textContent, /Trái cây: 5/);
    assert.equal($('processingEnqueue').disabled, false); assert.equal($('processingCollect').disabled, true);
    $('processingCount').value = '0'; $('processingCount').oninput(); assert.equal($('processingEnqueue').disabled, true);
    $('processingCount').value = '3'; $('processingCount').oninput(); $('processingEnqueue').onclick();
    assert.equal(farm.inventory.get('trai_cay'), 5); assert.equal($('processingEnqueue').disabled, true);
    const rows = $('processingQueue').children.slice();
    assert.match(rows[1].children[0].textContent, /Đang chờ mẻ trước/);
    advanceGameTime(60000); panel.update(farm, gameNow());
    assert.ok(rows[0].children[1].value >= .5 && rows[0].children[1].value < .6);
    advanceGameTime(300000); panel.update(farm, gameNow());
    assert.equal($('processingCollect').disabled, false); assert.match(rows[0].children[0].textContent, /Chờ lấy/);
    farm.inventory.add('nuoc_ep', 100); $('processingCollect').onclick();
    assert.match(notifications.at(-1), /Kho sản phẩm đầy/); assert.equal(farm.processingList()[0].queue.length, 3);
    farm.inventory.spend('nuoc_ep', 3); $('processingCollect').onclick();
    assert.match(notifications.at(-1), /Đã lấy 3 mẻ/); assert.equal(farm.inventory.get('nuoc_ep'), 100);
    assert.deepEqual($('processingQueue').children, rows); assert.ok(rows.every(row => row.hidden));
    const now = gameNow(); panel.update(farm, now); env.reset(); panel.update(farm, now); assert.equal(env.writes, 0);
    let prevented = false;
    env.listeners.get('keydown')({ key: 'Escape', preventDefault() { prevented = true; }, stopImmediatePropagation() {} });
    assert.equal(prevented, true); assert.equal(control, true); assert.equal($('processingPanel').hidden, true);
    panel.open(obj); $('panelShade').onclick(); assert.equal(control, true);
    panel.open(obj); $('processingPanel').close.click(); assert.equal(control, true);
    panel.open(obj); panels.open('inventoryPanel'); assert.equal($('processingPanel').hidden, true);
    panels.close(); panel.open(obj); farm.removeBuilding(2, 2); panel.update(farm, gameNow()); assert.equal(panels.current, null);
  } finally {
    panels.dispose(); clearDebugTime();
    if (prevStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevStorage;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  }
});

test('T-031 chế biến cũ: công thức thiếu vật nuôi ghi Sắp có, khóa nạp và vẫn lấy được mẻ cũ', () => {
  const previousDoc = globalThis.document, previousWindow = globalThis.window, env = dom();
  const realNow = Date.now; let clock = 1_800_000_000_000; Date.now = () => clock;
  globalThis.document = env.doc; globalThis.window = env.win;
  const $ = id => env.doc.getElementById(id);
  $('processingPanel').close = new env.Element('button');
  const panels = createPanelManager(() => {});
  try {
    for (const [building, recipe, resource, seconds] of [
      ['bld_xuong_pho_mai_2x2', 'u_pho_mai', 'sua', 480],
      ['bld_khung_cui_2x2', 'det_vai', 'len', 600],
    ]) {
      const epoch = gameNow();
      const old = new FarmState(epoch, 100000, 100, 20, [...DEFAULT_ASSET_IDS, 'bo_vang', 'cuu_bong']); old.debugSetLevel(250);
      assert.equal(old.buyBuilding(building, 2, 2, epoch).ok, true);
      old.inventory.add(resource, 20);
      assert.equal(old.enqueueProcessing(2, 2, recipe, 1, epoch).ok, true);
      const farm = FarmState.importState(old.exportState(), { now: epoch, assetIds: DEFAULT_ASSET_IDS });
      let panel;
      panel = createProcessingPanel({ getFarm: () => farm, panels, onChange: now => panel.update(farm, now), toast() {} });
      panel.open({ c: 2, r: 2, item: { id: building } });
      assert.match($('processingRecipe').children[0].textContent, /Sắp có/);
      assert.equal($('processingRecipe').children[0].disabled, true);
      assert.match($('processingInputs').textContent, /Sắp có/);
      assert.equal($('processingEnqueue').disabled, true);
      const before = farm.exportState(); $('processingEnqueue').onclick();
      assert.deepEqual(farm.exportState(), before);
      clock += seconds * 1000; panel.update(farm, gameNow());
      assert.equal($('processingCollect').disabled, false);
      $('processingCollect').onclick(); assert.equal(farm.processingList()[0].queue.length, 0);
      assert.equal($('processingEnqueue').disabled, true);
      panels.close();
    }
  } finally {
    panels.dispose(); Date.now = realNow;
    globalThis.document = previousDoc; globalThis.window = previousWindow;
  }
});

// Verify catalog/model loading through the actual integration function, replacing the GPU loader only.
const farmAssetsUrl = new URL('../src/core/farmAssets.js?processing-test', import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === farmAssetsUrl && specifier === './assets.js') return { url: 'data:text/javascript,' + encodeURIComponent(
    'export const fixGlbRoot = root => { root.fixed = true; }; export const loadGlb = (scene, file) => scene.load(file);'), shortCircuit: true };
  return next(specifier, context);
} });
let loadFarmProps;
try { ({ loadFarmProps } = await import(farmAssetsUrl)); } finally { hooks.deregister(); }

test('nạp farm_buildings cục bộ, chỉ bật 11 công trình đúng phạm vi; mesh nguồn đều tắt', async () => {
  const previous = globalThis.fetch, requests = [], loaded = [], roots = [];
  const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8'));
  globalThis.fetch = async url => { requests.push(url); return { ok: true, json: () => read(url.split('/').at(-1)) }; };
  const scene = { load(file) {
    loaded.push(file); const root = {}; roots.push(root);
    const meshes = Object.fromEntries((file === 'farm_buildings.glb' ? read('farm_buildings.json').items : []).map(item => [item.mesh, { enabled: true, setEnabled(v) { this.enabled = v; } }]));
    return { meshes, root };
  } };
  try {
    const result = await loadFarmProps(scene);
    assert.ok(loaded.includes('farm_buildings.glb')); assert.ok(requests.includes('assets/data/farm_buildings.json'));
    assert.ok(roots.every(r => r.fixed));
    for (const def of PROCESSING_BUILDINGS) {
      assert.equal(result.catalog.items.find(item => item.id === def.id).placementEnabled, true);
      assert.equal(result.meshes[def.id].enabled, false);
    }
    for (const id of ['bld_may_dong_hop_ca_2x2', 'bld_ham_mo_3x3', 'bld_nha_trang_trai_5x5', 'bld_que_sang_1x1']) assert.ok(!result.catalog.items.some(item => item.id === id && item.placementEnabled !== false));
    assert.ok(requests.every(path => path.startsWith('assets/')));
  } finally { globalThis.fetch = previous; }
});
