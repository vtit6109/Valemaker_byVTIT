import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { PROCESSING_BUILDINGS, RECIPES, PRODUCTS, QUEUE_CAPACITY } from '../src/systems/processing/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { CROPS, PERENNIALS } from '../src/systems/farming/data.ts';
import { ANIMALS } from '../src/systems/animals/data.ts';
import { STALLS } from '../src/systems/economy/data.ts';
import { SAVE_VERSION, migrateSave } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { nearbyProcessing, processingDistance } from '../src/game/processingInteraction.js';

const epoch = 1_800_000_000_000, juice = PROCESSING_BUILDINGS[0], recipe = RECIPES[0];
const copy = value => structuredClone(value);
const read = path => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
function rich() { const farm = FarmState.importState(new FarmState(epoch, 100000).exportState(), { assetIds: [...CROPS, ...PERENNIALS, ...ANIMALS].map(item => item.id) }); farm.debugSetLevel(250); return farm; }
function stocked(def = juice) {
  const farm = rich(); assert.equal(farm.buyBuilding(def.id, 2, 2, epoch).ok, true);
  for (const r of RECIPES.filter(r => r.building === def.id)) for (const input of r.inputs) farm.inventory.add(input.type, 50);
  return farm;
}
const unchangedFailure = (farm, action) => {
  const before = farm.exportState(); assert.equal(action().ok, false); assert.deepEqual(farm.exportState(), before);
};
function saved(farm, objects = farm.processingList().map(s => ({ item: s.item, c: s.c, r: s.r, rot: 0 }))) {
  return { version: SAVE_VERSION, farm: farm.exportState(), objects, tiles: [], terrain: {}, ponds: [], soil: 0, unlock: 0,
    tractor: new TractorState(epoch).exportState(), teleport: { version: 1, posts: [] }, savedAt: new Date(epoch).toISOString() };
}

test('11 công trình/12 công thức: đúng footprint, GLB/icon cục bộ; đầu vào có thật, đầu ra bán lời 30–60%', () => {
  const catalog = read('../public/assets/data/farm_buildings.json').items;
  const glb = fs.readFileSync(new URL('../public/assets/models/farm_buildings.glb', import.meta.url));
  const model = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const meshes = new Set(model.nodes.map(n => n.name));
  const resources = new Set([...CROPS, ...PERENNIALS, ...ANIMALS].map(d => d.reward.resource.type));
  const offers = STALLS.flatMap(s => s.offers), price = type => { const o = offers.find(o => o.resource === type); return o.diamonds / o.qty; };
  assert.equal(PROCESSING_BUILDINGS.length, 11); assert.equal(RECIPES.length, 12); assert.equal(QUEUE_CAPACITY, 3);
  assert.equal(new Set(RECIPES.map(r => r.id)).size, 12);
  assert.equal(new Set(PROCESSING_BUILDINGS.map(d => d.id)).size, 11);
  assert.ok(juice.requiredLevel >= 10 && juice.requiredLevel <= 15);
  for (const def of PROCESSING_BUILDINGS) {
    const asset = catalog.find(item => item.id === def.id);
    assert.deepEqual(def.footprint, asset.footprint); assert.ok(meshes.has(asset.mesh));
    assert.ok(fs.existsSync(new URL(`../public/assets/${asset.icon}`, import.meta.url)));
    assert.ok(def.cost.coins > 0 && def.requiredLevel >= 1 && def.requiredLevel <= 250);
    assert.ok(RECIPES.some(r => r.building === def.id));
  }
  for (const r of RECIPES) {
    assert.ok(r.inputs.every(i => resources.has(i.type) && Number.isInteger(i.qty) && i.qty > 0));
    assert.ok(Number.isInteger(r.seconds) && r.seconds > 0 && r.xp > 0);
    const cost = r.inputs.reduce((sum, i) => sum + i.qty * price(i.type), 0), ratio = price(r.output.type) * r.output.qty / cost;
    assert.ok(ratio >= 1.3 && ratio <= 1.6, `${r.id}: ${ratio}`);
    assert.ok(fs.existsSync(new URL(`../public/assets/icons/${PRODUCTS[r.output.type].icon}.png`, import.meta.url)));
  }
});

test('mua kiểm tra cấp/tiền/ô/giờ và công trình cũ, dỡ mất hàng chờ không hoàn tiền', () => {
  const poor = new FarmState(epoch), farm = rich();
  unchangedFailure(poor, () => poor.buyBuilding(juice.id, 2, 2, epoch));
  poor.debugSetLevel(12); unchangedFailure(poor, () => poor.buyBuilding(juice.id, 2, 2, epoch));
  for (const [c, r, now] of [[-1, 2, epoch], [2.2, 2, epoch], [2, 2, epoch - 1], [2, 2, NaN]]) unchangedFailure(farm, () => farm.buyBuilding(juice.id, c, r, now));
  const before = farm.wallet.get('coins'); farm.buyBuilding(juice.id, 2, 2, epoch);
  assert.equal(farm.wallet.get('coins'), before - juice.cost.coins);
  unchangedFailure(farm, () => farm.buyBuilding('bld_gieng_1x1', 2, 2, epoch));
  unchangedFailure(farm, () => farm.buyBuilding(juice.id, 2, 2, epoch));
  farm.inventory.add('trai_cay', 5); farm.enqueueProcessing(2, 2, recipe.id, 1, epoch);
  const wallet = farm.wallet.exportState(), xp = farm.xp;
  assert.equal(farm.removeBuilding(2, 2), true); assert.equal(farm.processingStatus(2, 2, epoch), null);
  assert.deepEqual(farm.wallet.exportState(), wallet); assert.equal(farm.xp, xp); assert.equal(farm.inventory.get('trai_cay'), 0);
});

test('mọi công thức: nạp đủ nguyên liệu, chỉ thu sau đúng thời gian, nhận kho/XP đúng 1 lần rồi bán', () => {
  for (const r of RECIPES) {
    const farm = stocked(PROCESSING_BUILDINGS.find(d => d.id === r.building)), before = farm.exportState();
    assert.equal(farm.enqueueProcessing(2, 2, r.id, 1, epoch).ok, true);
    for (const input of r.inputs) assert.equal(farm.inventory.get(input.type), before.inventory.resources[input.type] - input.qty);
    const finish = epoch + r.seconds * 1000;
    assert.equal(farm.processingStatus(2, 2, finish - 1).jobs[0].ready, false);
    unchangedFailure(farm, () => farm.collectProcessing(2, 2, finish - 1));
    const result = farm.collectProcessing(2, 2, finish);
    assert.equal(result.ok, true); assert.equal(farm.xp, before.xp + r.xp);
    assert.equal(farm.inventory.get(r.output.type), r.output.qty);
    unchangedFailure(farm, () => farm.collectProcessing(2, 2, finish));
    const sold = farm.sellAtMarket('che_bien', r.output.type, true, finish);
    assert.equal(sold.reward.diamonds, PRODUCTS[r.output.type].diamonds * r.output.qty);
  }
});

test('thiếu một trong nhiều đầu vào, công thức sai, số mẻ sai và đồng hồ lùi đều không mất nguyên liệu', () => {
  const farm = stocked(PROCESSING_BUILDINGS.at(-1)); farm.inventory.spend('thao_moc', 50);
  unchangedFailure(farm, () => farm.enqueueProcessing(2, 2, 'chiet_mau', 1, epoch));
  const juiceFarm = stocked();
  for (const qty of [0, -1, 1.5, 4, NaN]) unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(2, 2, recipe.id, qty, epoch));
  for (const id of ['chiet_mau', 'khong_co']) unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(2, 2, id, 1, epoch));
  unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(99, 2, recipe.id, 1, epoch));
  unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(2, 2, recipe.id, 1, epoch - 1));
  juiceFarm.enqueueProcessing(2, 2, recipe.id, 1, epoch + 1000);
  unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(2, 2, recipe.id, 1, epoch));
  unchangedFailure(juiceFarm, () => juiceFarm.collectProcessing(2, 2, epoch));
  unchangedFailure(juiceFarm, () => juiceFarm.enqueueProcessing(2, 2, recipe.id, 1, Number.MAX_SAFE_INTEGER));
});

test('hàng chờ nối tiếp nhiều công thức, mẻ chín chiếm chỗ; offline không sinh mẻ ngoài hàng chờ', () => {
  const farm = stocked();
  farm.enqueueProcessing(2, 2, recipe.id, 1, epoch);
  farm.enqueueProcessing(2, 2, 'ep_qua_mong', 2, epoch + 30000);
  const end1 = epoch + 120000, end2 = end1 + 150000, end3 = end2 + 150000;
  assert.deepEqual(farm.processingList()[0].queue.map(j => j.finishesAt), [end1, end2, end3]);
  const status = farm.processingStatus(2, 2, epoch + 60000);
  assert.deepEqual(status.jobs.map(j => j.progress), [0.5, 0, 0]);
  unchangedFailure(farm, () => farm.enqueueProcessing(2, 2, recipe.id, 1, end1));
  assert.equal(farm.collectProcessing(2, 2, end1).reward.count, 1);
  assert.equal(farm.processingStatus(2, 2, end1).jobs[0].startedAt, end1);
  const restored = FarmState.importState(copy(farm.exportState())), years = epoch + 10 * 365 * 86400000;
  assert.equal(restored.processingStatus(2, 2, years).jobs.filter(j => j.ready).length, 2);
  assert.equal(restored.collectProcessing(2, 2, years).reward.count, 2);
  assert.equal(restored.inventory.get('nuoc_ep'), 3);
  unchangedFailure(restored, () => restored.collectProcessing(2, 2, years));
  restored.enqueueProcessing(2, 2, recipe.id, 1, years);
  assert.equal(restored.processingList()[0].queue[0].startedAt, years);
});

test('kho đầy hoặc XP tràn giữ nguyên hàng chờ và thưởng; lấy lại sau khi bán', () => {
  const farm = stocked(); farm.enqueueProcessing(2, 2, recipe.id, 3, epoch);
  farm.inventory.add('nuoc_ep', 99);
  unchangedFailure(farm, () => farm.collectProcessing(2, 2, epoch + 360000));
  farm.inventory.spend('nuoc_ep', 2);
  const data = farm.exportState(); data.xp = Number.MAX_SAFE_INTEGER;
  const fullXp = FarmState.importState(data);
  unchangedFailure(fullXp, () => fullXp.collectProcessing(2, 2, epoch + 360000));
  assert.equal(farm.collectProcessing(2, 2, epoch + 360000).reward.count, 3);
  assert.equal(farm.inventory.get('nuoc_ep'), 100);
});

test('snapshot tách biệt và validator chặn ID/giờ/chuỗi/hàng chờ hỏng', () => {
  const farm = stocked(); farm.enqueueProcessing(2, 2, recipe.id, 2, epoch);
  const detached = farm.processingList(); detached[0].queue[0].recipe = 'x';
  assert.equal(farm.processingList()[0].queue[0].recipe, recipe.id);
  for (const mutate of [
    s => { delete s.processing; }, s => { s.processing = {}; }, s => { s.processing.push(copy(s.processing[0])); },
    s => { s.processing[0].item = 'bld_gieng_1x1'; }, s => { s.processing[0].c = -1; },
    s => { s.processing[0].placedAt = epoch - 1; }, s => { s.processing[0].updatedAt = NaN; },
    s => { s.processing[0].queue = [null]; }, s => { s.processing[0].queue[0].recipe = 'chiet_mau'; },
    s => { s.processing[0].queue[0].finishesAt++; },
    s => { s.processing[0].queue[0].startedAt++; s.processing[0].queue[0].finishesAt++; }, s => { s.processing[0].queue[1].startedAt--; },
    s => { s.processing[0].queue.push(...copy(s.processing[0].queue)); },
  ]) { const bad = farm.exportState(); mutate(bad); assert.throws(() => FarmState.importState(bad)); }
});

test('fixture save v10/Farm6 → v12/Farm8 giữ toàn bộ dữ liệu cũ, thêm hàng chờ rỗng; migration không sửa input', () => {
  const old = read('fixtures/save_v10_before_T017.json'), before = copy(old);
  const migrated = migrateSave(old, epoch + 86400000), expected = copy(old);
  expected.version = 15; expected.farm.guide = { step: 8, progress: [] }; expected.farm.version = 8; expected.farm.processing = []; expected.farm.wildTrees = null; expected.farm.treeStorage = [];
  expected.farm.market.che_bien = new FarmState(old.farm.epoch).exportState().market.che_bien;
  expected.farm.quests = FarmState.importState(old.farm, { now: epoch + 86400000 }).exportState().quests;
  assert.deepEqual(migrated, expected); assert.deepEqual(old, before);
  assert.deepEqual(migrateSave(copy(migrated), epoch + 999999999), migrated);
  assert.deepEqual(FarmState.importState(migrated.farm).exportState(), migrated.farm);
});

test('SaveGame lưu/nạp hàng chờ offline; object/rotation/footprint/cây chồng hoặc queue hỏng không sửa world', () => {
  const farm = stocked(); farm.enqueueProcessing(2, 2, recipe.id, 3, epoch);
  const raw = saved(farm); raw.objects[0].rot = 1;
  let current = rich(); const writes = [];
  const world = { now: () => epoch + 86400000, getFarm: () => current, setFarm: f => { current = f; },
    td: { NX: 20, NY: 20, importEdits: () => writes.push('terrain'), exportEdits: () => ({}) },
    occupancy: { importState() {}, exportState: () => raw.objects }, tiles: { importState() {}, exportState: () => [], refreshG() {}, syncFarm() {} },
    ponds: { importState() {}, exportState: () => [] }, terraform: { soil: 0 }, sky: {}, weather: {}, getUnlock: () => 0, setUnlock() {} };
  const save = createSaveGame(world), before = current.exportState();
  for (const mutate of [
    s => { s.objects = []; }, s => { s.farm.processing = []; }, s => { s.objects.push(copy(s.objects[0])); },
    s => { s.objects[0].rot = 4; }, s => { s.objects[0].c = 20; s.farm.processing[0].c = 20; },
    s => { s.farm.processing[0].queue[0].finishesAt++; },
    s => { s.tiles = [62, 1]; s.farm.tiles[62] = { tilled: true, crop: null }; },
  ]) {
    const bad = copy(raw); mutate(bad); assert.throws(() => save.load(bad));
    assert.deepEqual(writes, []); assert.deepEqual(current.exportState(), before);
  }
  save.load(copy(raw)); assert.deepEqual(current.exportState(), farm.exportState());
  assert.equal(current.processingStatus(2, 2, epoch + 86400000).jobs.filter(j => j.ready).length, 3);
  assert.deepEqual(save.serialize().farm, raw.farm);
  assert.equal(current.collectProcessing(2, 2, epoch + 86400000).reward.count, 3);
});

test('tương tác trong 2 m tính từ mọi cạnh footprint, ưu tiên công trình trỏ chuột rồi gần nhất', () => {
  const obj = { item: juice, rot: 0, mesh: { position: { x: 0, z: 0 } } };
  const other = { item: PROCESSING_BUILDINGS[1], rot: 1, mesh: { position: { x: 5, z: 0 } } };
  assert.equal(processingDistance({ ...obj, mesh: undefined }, { x: 3, z: 0 }), Infinity);
  assert.equal(processingDistance(obj, { x: 3, z: 0 }), 2);
  assert.equal(nearbyProcessing({ objects: [obj, other] }, { x: 3, z: 0 }), other);
  assert.equal(nearbyProcessing({ objects: [obj, other] }, { x: 3, z: 0 }, obj), obj);
  assert.equal(nearbyProcessing({ objects: [obj] }, { x: 3.01, z: 0 }), null);
});

// Real placement adapter with only GPU materials/texture replaced.
const occupancyUrl = new URL('../src/world/Occupancy.js?processing-test', import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === occupancyUrl) {
    const source = specifier === '../core/props.js' ? 'export const propVCMaterial = () => ({});'
      : specifier === '../engine/babylon.ts' ? 'export const B = { RawTexture: class { update() {} }, Engine: {}, Texture: {} };' : null;
    if (source) return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  }
  return next(specifier, context);
} });
let createOccupancy;
try { ({ createOccupancy } = await import(occupancyUrl)); } finally { hooks.deregister(); }

test('Occupancy mua đúng giá, xoay footprint, chặn đặt chồng, dỡ hàng chờ và giữ save khi thiếu model', () => {
  let farm = rich();
  const td = { NX: 20, NY: 20, N: 400, X0: 0, Y0: 0, H: new Float32Array(400), DIRT: new Uint8Array(400), ZN: new Uint8Array(400), HOLE: new Uint8Array(400),
    idx: (c, r) => r * 20 + c, inside: (c, r) => c >= 0 && r >= 0 && c < 20 && r < 20,
    cellCenter: (c, r) => [c + .5, r + .5], cellHeights: () => [0, 0, 0, 0], notify() {} };
  const source = { setEnabled() {}, clone: () => ({ setEnabled() {}, scaling: { set() {} }, rotation: { set() {} }, position: { set() {} }, dispose() {} }) };
  const item = { ...juice, kind: 'building', mesh: juice.id, blocking: true }, meshes = { [juice.id]: source };
  const occ = createOccupancy({}, {}, td, { tiles: { unlock: 0, get: () => 0, refreshG() {} }, water: { surfaceAt: () => null } }, { items: [item] }, meshes);
  occ.linkFarm({ getFarm: () => farm, now: () => epoch });
  const coins = farm.wallet.get('coins'); assert.equal(occ.place(juice.id, 2, 2, 1).ok, true);
  assert.equal(farm.wallet.get('coins'), coins - juice.cost.coins);
  assert.equal(occ.at(2, 3).item.id, juice.id); assert.equal(occ.at(3, 2), null);
  assert.equal(occ.place(juice.id, 2, 3).ok, false);
  const beforeModelFailure = farm.exportState();
  meshes[juice.id] = { setEnabled() {}, clone() { throw new Error('model lỗi'); } };
  assert.equal(occ.place(juice.id, 8, 8).ok, false); assert.deepEqual(farm.exportState(), beforeModelFailure);
  meshes[juice.id] = source;
  farm.inventory.add('trai_cay', 5); farm.enqueueProcessing(2, 2, recipe.id, 1, epoch);
  const snapshot = farm.exportState(), objects = occ.exportState();
  delete meshes[juice.id]; occ.importState(objects); // reserve saved footprint, retain the job in FarmState
  assert.deepEqual(occ.exportState(), objects); assert.equal(occ.objects.length, 0); assert.equal(occ.at(2, 3).item.id, juice.id);
  assert.deepEqual(farm.exportState(), snapshot);
  assert.equal(occ.removeAt(2, 3), true); assert.equal(farm.processingList().length, 0);
  meshes[juice.id] = source; farm = FarmState.importState(snapshot); occ.importState(objects);
  assert.equal(occ.objects.length, 1); assert.deepEqual(farm.exportState(), snapshot);
});


test('hai công trình cùng loại giữ hàng chờ độc lập; nạp sau lúc rảnh bắt đầu từ hiện tại', () => {
  const farm = stocked(); farm.buyBuilding(juice.id, 8, 8, epoch);
  farm.enqueueProcessing(2, 2, recipe.id, 2, epoch);
  const later = epoch + 500000;
  farm.enqueueProcessing(2, 2, 'ep_qua_mong', 1, later);
  farm.enqueueProcessing(8, 8, recipe.id, 1, later + 1000);
  assert.deepEqual(farm.processingList()[0].queue.map(j => j.startedAt), [epoch, epoch + 120000, later]);
  assert.equal(farm.collectProcessing(2, 2, later).reward.count, 2);
  assert.equal(farm.processingStatus(8, 8, later + 1000).jobs[0].progress, 0);
  assert.deepEqual(FarmState.importState(copy(farm.exportState())).exportState(), farm.exportState());
});
