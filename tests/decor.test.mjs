import test from 'node:test';
import assert from 'node:assert/strict';
const marker = (source, text, from = 0) => { const index = source.indexOf(text, from); assert.ok(index >= 0, `Không tìm thấy mốc: ${text}`); return index; };
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DECOR, getDecor, decorRefund } from '../src/systems/decor/data.ts';
import { canBuyDecor, buyDecor, refundDecor } from '../src/systems/decor/decor.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { Wallet } from '../src/systems/economy/wallet.ts';
import { createSaveGame, SAVE_VERSION } from '../src/game/SaveGame.js';
import { migrateSave } from '../src/save/migrateSave.ts';
import { PROCESSING_BUILDINGS, RECIPES } from '../src/systems/processing/data.ts';
import { createAccountSave } from '../src/game/accountSave.js';

const epoch = 1_800_000_000_000;
const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8'));
const catalog = [...read('decor.json').items, ...read('furniture.json').items];
const bench = 'deco_ghe_dai_2x1', gate = 'deco_cong_go_1x1';
const rich = () => { const farm = new FarmState(epoch, 100000); farm.debugSetLevel(40); return farm; };

const occupancyUrl = new URL('../src/world/Occupancy.js?decor-test', import.meta.url).href;
const farmAssetsUrl = new URL('../src/core/farmAssets.js?decor-test', import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  let source;
  if (context.parentURL === occupancyUrl) source = specifier === '../core/props.js' ? 'export const propVCMaterial = () => ({});'
    : specifier === '../engine/babylon.ts' ? 'export const B = { RawTexture: class { update() {} }, Engine: {}, Texture: {} };' : null;
  if (context.parentURL === farmAssetsUrl && specifier === './assets.js') source =
    'export const fixGlbRoot = root => { root.fixed = true; }; export const loadGlb = (scene, file) => scene.load(file);';
  return source ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true } : next(specifier, context);
} });
let createOccupancy, loadFarmProps;
try {
  ({ createOccupancy } = await import(occupancyUrl));
  ({ loadFarmProps } = await import(farmAssetsUrl));
} finally { hooks.deregister(); }

function world() {
  let farm = rich(); const writes = [];
  const td = { NX: 30, NY: 30, N: 900, X0: 0, Y0: 0,
    H: new Float32Array(900), DIRT: new Uint8Array(900), ZN: new Uint8Array(900), HOLE: new Uint8Array(900),
    idx: (c, r) => r * 30 + c, inside: (c, r) => c >= 0 && r >= 0 && c < 30 && r < 30,
    cellOf: (x, z) => [Math.floor(x), Math.floor(z)], cellCenter: (c, r) => [c + .5, r + .5],
    cellHeights: (c, r) => [td.H[td.idx(c, r)], 0, 0, 0],
    notify() {}, exportEdits: () => ({}), importEdits: () => writes.push('terrain') };
  const source = { setEnabled() {}, clone() {
    const vector = () => ({ set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
    return { setEnabled() {}, scaling: vector(), rotation: vector(), position: vector(), dispose() { this.disposed = true; } };
  } };
  const items = [...catalog, ...read('items.json').items, read('farm_buildings.json').items.find(item => item.id === PROCESSING_BUILDINGS[0].id)];
  const meshes = Object.fromEntries(items.map(item => [item.mesh, source]));
  const cropCells = new Set();
  const tiles = { unlock: 0, get: (c, r) => cropCells.has(td.idx(c, r)) ? 1 : 0,
    refreshG() {}, syncFarm() {}, importState() {}, exportState: () => [] };
  const deps = { tiles, water: { surfaceAt: () => null } };
  const occupancy = createOccupancy({}, {}, td, deps, { items }, meshes);
  const save = createSaveGame({ td, tiles, occupancy, now: () => epoch, getFarm: () => farm, setFarm: f => { farm = f; },
    ponds: { exportState: () => [], importState() {} }, terraform: { soil: 0 }, sky: {}, weather: {},
    getUnlock: () => 0, setUnlock() {} });
  return { get farm() { return farm; }, set farm(f) { farm = f; }, occupancy, td, deps, cropCells, meshes, source, save, writes };
}

test('15 món đúng JSON/GLB/icon thật, giá rẻ/cấp 2–40 và footprint/blocking tường minh', () => {
  assert.equal(DECOR.length, 15); assert.equal(new Set(DECOR.map(d => d.id)).size, 15);
  assert.deepEqual(DECOR.map(d => d.id).sort(), catalog.map(d => d.id).sort());
  assert.equal(DECOR.filter(d => d.kind === 'decor').length, 10);
  assert.equal(DECOR.filter(d => d.kind === 'furniture').length, 5);
  for (const def of DECOR) {
    const asset = catalog.find(a => a.id === def.id);
    assert.deepEqual(def.footprint, asset.footprint); assert.equal(def.blocking, asset.blocking); assert.equal(def.kind, asset.kind);
    assert.ok(def.requiredLevel >= 2 && def.requiredLevel <= 40 && Number.isInteger(def.requiredLevel));
    assert.ok(def.cost.coins >= 20 && def.cost.coins <= 300 && def.cost.coins % 2 === 0);
    assert.equal(decorRefund(def.id), def.cost.coins / 2);
    const glb = readFileSync(new URL(`../public/assets/models/${asset.model}`, import.meta.url));
    const model = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
    assert.ok(model.nodes.some(n => n.name === asset.mesh));
    assert.ok(existsSync(new URL(`../public/assets/${asset.icon}`, import.meta.url)));
  }
  assert.equal(getDecor('bld_gieng_1x1'), undefined); assert.equal(decorRefund('prop_thung_go_1x1'), 0);
});

test('luật thuần: từng món khóa đúng cấp, đủ/thiếu xu, mua/bán 50%, không thưởng XP', () => {
  for (const def of DECOR) {
    const farm = new FarmState(epoch, def.cost.coins); farm.debugSetLevel(def.requiredLevel - 1);
    const before = farm.exportState();
    assert.equal(buyDecor(farm, def.id).ok, false); assert.deepEqual(farm.exportState(), before);
    farm.debugSetLevel(def.requiredLevel); const xp = farm.xp;
    assert.equal(canBuyDecor(farm, def.id), true); assert.equal(buyDecor(farm, def.id).ok, true);
    assert.equal(farm.wallet.get('coins'), 0); assert.equal(farm.xp, xp);
    assert.equal(buyDecor(farm, def.id).ok, false); assert.equal(farm.wallet.get('coins'), 0);
    assert.equal(refundDecor(farm.wallet, def.id).coins, def.cost.coins / 2);
  }
  const farm = rich(), before = farm.exportState();
  assert.equal(buyDecor(farm, 'bld_gieng_1x1').ok, false);
  assert.equal(refundDecor(farm.wallet, 'bld_gieng_1x1').ok, false); assert.deepEqual(farm.exportState(), before);
});

test('Occupancy: mua/xoay/di chuyển/bán đủ 15 món, ô chặn đúng metadata và chỉ hoàn một lần', () => {
  const w = world(), occ = w.occupancy;
  for (const def of DECOR) {
    const before = w.farm.exportState();
    const placed = occ.place(def.id, 2, 2, 1); assert.equal(placed.ok, true);
    assert.equal(w.farm.wallet.get('coins'), before.wallet.coins - def.cost.coins);
    assert.equal(occ.blocks(2.5, 2.5), def.blocking);
    const obj = occ.at(2, 2), mesh = obj.mesh;
    assert.equal(occ.move(placed.id, 8, 8, 3).ok, true);
    assert.equal(occ.at(2, 2), null); assert.equal(occ.at(8, 8).id, placed.id); assert.equal(occ.at(8, 8).mesh, mesh);
    assert.equal(mesh.rotation.y, -3 * Math.PI / 2);
    assert.equal(w.farm.wallet.get('coins'), before.wallet.coins - def.cost.coins);
    const [width, height] = occ.footprint(obj.item, 3);
    assert.equal(mesh.position.x, 8 + width / 2); assert.equal(mesh.position.z, 8 + height / 2);
    assert.equal(occ.removeAt(8, 8), true); assert.equal(occ.remove(placed.id), false);
    assert.equal(occ.at(8, 8), null); assert.deepEqual(occ.exportState(), []);
    assert.equal(w.farm.wallet.get('coins'), before.wallet.coins - def.cost.coins / 2);
    assert.equal(w.farm.xp, before.xp); assert.deepEqual(w.farm.inventory.exportState(), before.inventory);
  }
});

test('đặt lỗi cấp/tiền/clone/nước/cây/ô khóa/dốc/biên không thu xu hoặc sửa ô', () => {
  const w = world(), occ = w.occupancy;
  const failed = () => {
    const before = w.farm.exportState(); assert.equal(occ.place(bench, 3, 3).ok, false);
    assert.deepEqual(w.farm.exportState(), before); assert.deepEqual(occ.exportState(), []);
  };
  w.farm = new FarmState(epoch, 100); failed();
  w.farm.debugSetLevel(6); w.farm.wallet.spend({ coins: 100 }); failed(); w.farm = rich();
  w.meshes[bench] = { clone() { throw new Error('clone failed'); } }; failed(); w.meshes[bench] = w.source;
  delete w.meshes[bench]; failed(); w.meshes[bench] = w.source;
  w.deps.water.surfaceAt = () => 1; failed(); w.deps.water.surfaceAt = () => null;
  w.cropCells.add(w.td.idx(4, 3)); failed(); w.cropCells.clear();
  w.td.ZN[w.td.idx(4, 3)] = 1; failed(); w.td.ZN.fill(0);
  w.td.H[w.td.idx(4, 3)] = 1; failed(); w.td.H.fill(0);
  w.td.HOLE[w.td.idx(3, 3)] = 1; failed(); w.td.HOLE.fill(0);
  for (const [c, r, rot] of [[-1, 3, 0], [28, 3, 0], [3, 3, 4], [3.5, 3, 0]]) {
    assert.equal(occ.place(bench, c, r, rot).ok, false); assert.deepEqual(occ.exportState(), []);
  }
});

test('di chuyển giữ nguyên đồ gốc khi xem trước/hủy/lỗi, cho xoay chồng chính mình; không kiểm cấp/thu lại tiền', () => {
  const w = world(), occ = w.occupancy;
  const id = occ.place(bench, 2, 2).id; occ.place(gate, 8, 8);
  w.farm = new FarmState(epoch, 0); // A legacy save may own objects above its current level.
  const objects = occ.exportState(), farm = w.farm.exportState();
  // Preview/cancel only queries; the original footprint and save never disappear.
  assert.equal(occ.canPlace(bench, 4, 4, 1, { movingId: id }), true);
  assert.deepEqual(occ.exportState(), objects);
  assert.equal(occ.move(id, 8, 8).ok, false);
  assert.equal(occ.move(id, 2, 2, 4).ok, false);
  w.cropCells.add(w.td.idx(5, 5)); assert.equal(occ.move(id, 5, 5).ok, false);
  w.deps.water.surfaceAt = () => 1; assert.equal(occ.move(id, 6, 6).ok, false); w.deps.water.surfaceAt = () => null;
  assert.deepEqual(occ.exportState(), objects); assert.deepEqual(w.farm.exportState(), farm);
  assert.equal(occ.move(id, 2, 2, 1).ok, true);
  assert.equal(occ.at(3, 2), null); assert.equal(occ.at(2, 3).id, id);
  assert.deepEqual(w.farm.exportState(), farm);
  const free = occ.place('prop_thung_go_1x1', 12, 12).id;
  assert.equal(occ.move(free, 14, 14).ok, false); assert.equal(occ.remove(free), true);
  assert.deepEqual(w.farm.exportState(), farm); // Free legacy objects give no refund.
});

test('bán khi ví tràn không mất đồ; import/restore không hoàn xu hay mua lại', () => {
  const w = world(), occ = w.occupancy; const id = occ.place(bench, 2, 2, 1).id;
  w.farm.wallet.add({ coins: Number.MAX_SAFE_INTEGER - w.farm.wallet.get('coins') });
  const saved = occ.exportState(), before = w.farm.exportState();
  assert.equal(occ.remove(id), false); assert.deepEqual(occ.exportState(), saved);
  assert.deepEqual(w.farm.exportState(), before);
  occ.importState(saved); assert.deepEqual(w.farm.exportState(), before); assert.deepEqual(occ.exportState(), saved);
  w.farm.wallet.spend({ coins: 100 }); assert.equal(occ.removeAt(2, 3), true);
  assert.equal(w.farm.wallet.get('coins'), Number.MAX_SAFE_INTEGER - 100 + decorRefund(bench));
  assert.equal(refundDecor(new Wallet({ coins: Number.MAX_SAFE_INTEGER }), bench).ok, false);
});

test('thiếu model/clone lúc restore vẫn giữ footprint/hướng/save; bán đúng một lần, tải lại có model không thu tiền', t => {
  t.mock.method(console, 'warn', () => {});
  for (const failure of ['missing', 'clone']) {
    const w = world(), occ = w.occupancy;
    occ.place(bench, 2, 2, 1); const before = w.farm.exportState(), saved = occ.exportState();
    if (failure === 'missing') delete w.meshes[bench]; else w.meshes[bench] = { clone() { throw Error('bad model'); } };
    occ.importState(saved); assert.deepEqual(occ.exportState(), saved); assert.equal(occ.objects.length, 0);
    assert.equal(occ.at(2, 3).item.id, bench); assert.equal(occ.blocks(2.5, 3.5), true);
    assert.equal(occ.place(gate, 2, 3).ok, false); assert.deepEqual(w.farm.exportState(), before);
    w.meshes[bench] = w.source; occ.importState(saved); assert.equal(occ.objects.length, 1);
    assert.deepEqual(w.farm.exportState(), before);
    delete w.meshes[bench]; occ.importState(saved); assert.equal(occ.removeAt(2, 3), true);
    assert.equal(occ.removeAt(2, 3), false); assert.deepEqual(occ.exportState(), []);
    assert.equal(w.farm.wallet.get('coins'), before.wallet.coins + decorRefund(bench));
  }
});

test('entry tài khoản: chờ model còn thiếu rồi dựng lại công trình/decor/furniture trước refresh và autosave', async t => {
  t.mock.method(console, 'warn', () => {});
  const main = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
  // Exercise the actual entry restore path with real SaveGame/Occupancy and a deferred asset loader.
  const restoreSource = main.slice(marker(main, '  async function restore(latest = false)'), marker(main, '  function restoreError('));
  const createRestore = new Function('accountSave', 'save', 'occupancy', 'props', 'terraform', '$', 'refreshFarm', 'gameNow',
    `let canAutoSave = false, farmWorldRevision = 0; ${restoreSource}; return restore;`);
  for (const mode of ['server', 'latest', 'offline']) {
    const w = world(), objects = [PROCESSING_BUILDINGS[0].id, bench, DECOR.find(d => d.kind === 'furniture').id]
      .map((item, i) => ({ item, c: 2 + i * 7, r: 2, rot: i % 4 }));
    for (const obj of objects) assert.equal(w.occupancy.place(obj.item, obj.c, obj.r, obj.rot).ok, true);
    const raw = w.save.serialize(), before = w.farm.exportState();
    for (const obj of objects) delete w.meshes[w.occupancy.items[obj.item].mesh];
    const cache = new Map();
    if (mode === 'offline') cache.set('myfarm_save_u1', JSON.stringify({ save: raw, revision: 1, pending: false }));
    const accountSave = createAccountSave({ user: { id: 1 }, save: w.save, storage: {
      getItem: key => cache.get(key) ?? null, setItem: (key, value) => cache.set(key, value),
    }, now: () => epoch, api: { load: async () => {
      if (mode === 'offline') throw Object.assign(new Error('offline'), { code: 'network' });
      return { save: raw, revision: 1 };
    } } });
    let finishModels, refreshes = 0, flushes = 0;
    accountSave.flush = () => { flushes++; };
    const props = { loadRemaining: () => new Promise(resolve => { finishModels = () => {
      for (const obj of objects) w.meshes[w.occupancy.items[obj.item].mesh] = w.source;
      resolve();
    }; }) };
    const restore = createRestore(accountSave, w.save, w.occupancy, props, { soil: 0 }, () => ({}), () => { refreshes++; }, () => epoch);
    const pending = restore(mode === 'latest');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(w.occupancy.objects.length, 0); assert.equal(refreshes, 0); assert.equal(flushes, 0);
    assert.equal(typeof finishModels, 'function');
    finishModels(); await pending;
    assert.equal(w.occupancy.objects.length, 3); assert.equal(refreshes, 1); assert.equal(flushes, 1);
    assert.deepEqual(w.occupancy.exportState(), objects); assert.deepEqual(w.farm.exportState(), before);
    assert.deepEqual(w.save.serialize().objects, objects);
    for (const obj of objects) assert.ok(w.occupancy.at(obj.c, obj.r).mesh);
  }
});

test('save v12 giữ dữ liệu cũ: 15 món giữ vị trí/hướng sau di chuyển và nhiều lần tải; save hỏng bị chặn trước mutation', () => {
  const w = world();
  DECOR.forEach((def, i) => assert.equal(w.occupancy.place(def.id, 2 + i % 5 * 4, 2 + Math.floor(i / 5) * 4, i % 4).ok, true));
  assert.equal(w.occupancy.move(w.occupancy.at(2, 6).id, 24, 24, 3).ok, true);
  const raw = JSON.parse(JSON.stringify(w.save.serialize())), before = structuredClone(raw), farm = w.farm.exportState();
  assert.equal(SAVE_VERSION, 15); assert.deepEqual(migrateSave(raw, epoch), raw); assert.deepEqual(raw, before);
  for (let i = 0; i < 3; i++) { w.save.load(raw); assert.deepEqual(w.occupancy.exportState(), raw.objects); assert.deepEqual(w.farm.exportState(), farm); }
  for (const mutate of [
    s => { s.objects[0].rot = 4; }, s => { s.objects[0].rot = NaN; }, s => { s.objects[0].c = 30; },
    s => { s.objects.push({ ...s.objects[0] }); },
    s => { s.tiles = [62, 1]; s.farm.tiles[62] = { tilled: true, crop: null }; },
  ]) {
    const bad = structuredClone(raw); mutate(bad); w.writes.length = 0;
    assert.throws(() => w.save.load(bad)); assert.deepEqual(w.writes, []);
    assert.deepEqual(w.farm.exportState(), farm); assert.deepEqual(w.occupancy.exportState(), raw.objects);
  }
  // Validation uses the pure definition even in callers with no loaded asset catalog.
  assert.throws(() => createSaveGame({ ...{ td: w.td, occupancy: {}, tiles: {} }, now: () => epoch }).load({ ...raw, objects: [{ item: bench, c: 28, r: 2, rot: 0 }] }));
});

test('save v11 trước T-019 giữ cả đồ miễn phí cũ, ví, kho, cấp và dữ liệu T-018 khi migration lặp', () => {
  const w = world(); w.occupancy.place('prop_thung_go_1x1', 2, 2);
  assert.equal(w.occupancy.place(PROCESSING_BUILDINGS[0].id, 6, 6, 1).ok, true);
  w.farm.inventory.add('trai_cay', 10);
  assert.equal(w.farm.enqueueProcessing(6, 6, RECIPES[0].id, 2, epoch).ok, true);
  const raw = JSON.parse(JSON.stringify(w.save.serialize())), before = structuredClone(raw);
  assert.deepEqual(migrateSave(raw, epoch + 999999), before);
  w.save.load(raw); assert.deepEqual(w.farm.exportState(), before.farm); assert.deepEqual(w.occupancy.exportState(), before.objects);
  assert.deepEqual(raw, before);
});

test('loader gộp đúng 15 món vào danh mục hiện có, tắt mesh nguồn; thiếu GLB vẫn giữ bản ghi để restore', async t => {
  const previous = globalThis.fetch; t.mock.method(console, 'warn', () => {});
  const loaded = [], requests = [];
  globalThis.fetch = async url => { requests.push(url); return { ok: true, json: () => read(url.split('/').at(-1)) }; };
  const scene = { fail: null, load(file) {
    loaded.push(file); if (this.fail === file) throw Error('missing');
    const data = read(file.replace('.glb', '.json') === 'buildings.json' ? 'items.json' : file.replace('.glb', '.json'));
    return { root: {}, meshes: Object.fromEntries(data.items.map(item => [item.mesh, { enabled: true, setEnabled(v) { this.enabled = v; } }])) };
  } };
  try {
    const props = await loadFarmProps(scene);
    assert.ok(loaded.includes('decor.glb') && loaded.includes('furniture.glb'));
    assert.ok(requests.every(path => path.startsWith('assets/data/') && !path.includes('town')));
    for (const def of DECOR) {
      const item = props.catalog.items.find(item => item.id === def.id);
      assert.equal(item.placementEnabled, true); assert.equal(item.modelAvailable, true);
      assert.equal(props.meshes[item.mesh].enabled, false); assert.equal(item.cost.coins, def.cost.coins);
    }
    scene.fail = 'decor.glb'; const missing = await loadFarmProps(scene);
    assert.equal(missing.catalog.items.filter(item => getDecor(item.id) && item.modelAvailable === false).length, 10);
    assert.equal(missing.catalog.items.filter(item => getDecor(item.id) && item.modelAvailable === true).length, 5);
    assert.ok(!missing.catalog.items.some(item => item.id === 'bld_may_dong_hop_ca_2x2' && item.placementEnabled !== false));
  } finally { globalThis.fetch = previous; }
});


test('T-029: chỉ chặn model chính và đồ trong save, nạp nền gộp một lượt và giữ danh mục/mesh chung', async t => {
  const loaded = [];
  t.mock.method(globalThis, 'fetch', async url => ({ ok: true, json: () => read(url.split('/').at(-1)) }));
  const scene = { load(file) {
    loaded.push(file);
    const data = read(file === 'buildings.glb' ? 'items.json' : file.replace('.glb', '.json'));
    return { root: {}, meshes: Object.fromEntries(data.items.map(item => [item.mesh, { enabled: true, setEnabled(v) { this.enabled = v; } }])) };
  } };
  const furniture = read('furniture.json').items[0], building = PROCESSING_BUILDINGS[0];
  const fresh = await loadFarmProps(scene, undefined, []);
  assert.deepEqual(loaded.sort(), ['buildings.glb', 'farm_props.glb']);
  assert.ok(fresh.catalog.items.some(item => item.id === furniture.id));
  assert.equal(fresh.meshes[furniture.mesh], undefined);
  const sources = fresh.meshes;
  await Promise.all([fresh.loadRemaining(), fresh.loadRemaining()]);
  assert.equal(loaded.length, 5); assert.equal(fresh.meshes, sources);
  assert.equal(sources[furniture.mesh].enabled, false);
  loaded.length = 0;
  const saved = await loadFarmProps(scene, undefined, [furniture.id, building.id]);
  assert.deepEqual(loaded.sort(), ['buildings.glb', 'farm_buildings.glb', 'farm_props.glb', 'furniture.glb']);
  assert.ok(saved.meshes[furniture.mesh]);
  assert.ok(saved.meshes[building.id], 'đồ có trong save có nguồn mesh trước occupancy.importState');
  const before = saved.catalog.items.map(item => item.id);
  await saved.loadRemaining();
  assert.deepEqual(saved.catalog.items.map(item => item.id), before);
});
