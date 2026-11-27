import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { BUILDINGS } from '../src/systems/buildings/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';
import { SAVE_VERSION, migrateSave } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { checkPlacement } from '../src/world/placementRules.js';

const epoch = 1_800_000_000_000;
const clone = value => JSON.parse(JSON.stringify(value));
const rich = () => {
  const data = new FarmState(epoch, 10000).exportState();
  data.xp = xpForLevel(35); data.wallet.diamonds = 10000;
  return FarmState.importState(data);
};
const well = BUILDINGS[0], windmill = BUILDINGS[1], silo = BUILDINGS[2];

// Replace GPU-only dependencies; exercise the real Occupancy and SaveGame code in Node.
const occupancyUrl = new URL('../src/world/Occupancy.js?save-round-trip-test', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === occupancyUrl) {
      const source = specifier === '../core/props.js'
        ? 'export const propVCMaterial = () => ({});'
        : specifier === '../engine/babylon.ts'
          ? 'export const B = { RawTexture: class { update() {} }, Engine: {}, Texture: {} };'
          : null;
      if (source) return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let createOccupancy;
try { ({ createOccupancy } = await import(occupancyUrl)); }
finally { hooks.deregister(); }

for (const failure of ['missing', 'clone']) test(`khôi phục model ${failure}: serialize/migrate giữ công trình và chặn đặt chồng`, t => {
  const farm = rich();
  farm.buyBuilding(silo.id, 4, 5, epoch); farm.buyBuilding(well.id, 8, 5, epoch);
  const raw = saved(farm, [
    { item: silo.id, c: 4, r: 5, rot: 1, legacyNote: 'giữ nguyên' },
    { item: well.id, c: 8, r: 5, rot: 0 },
  ]);
  const warnings = [];
  t.mock.method(console, 'warn', message => warnings.push(message));
  const td = {
    NX: 20, NY: 20, N: 400, X0: 0, Y0: 0,
    H: new Float32Array(400), ZN: new Uint8Array(400), HOLE: new Uint8Array(400),
    idx: (c, r) => r * 20 + c, inside: (c, r) => c >= 0 && r >= 0 && c < 20 && r < 20,
    cellOf: (x, z) => [Math.floor(x), Math.floor(z)],
    cellCenter: (c, r) => [c + 0.5, r + 0.5], cellHeights: () => [0, 0, 0, 0],
    exportEdits: () => ({}), importEdits() {},
  };
  const source = { setEnabled() {}, clone: () => ({
    setEnabled() {}, scaling: { set() {} }, rotation: { set() {} },
    position: { set() {} }, dispose() {},
  }) };
  const meshes = { [well.id]: source };
  if (failure === 'clone') meshes[silo.id] = { setEnabled() {}, clone() { throw new Error('model lỗi'); } };
  const tiles = { unlock: 3, get: () => 0, refreshG() {}, syncFarm() {}, importState() {}, exportState: () => [] };
  const occupancy = createOccupancy({}, {}, td, { tiles, water: { surfaceAt: () => null } },
    { items: BUILDINGS.map(b => ({ ...b, mesh: b.id, kind: 'building', blocking: true })) }, meshes);
  let current = rich();
  const save = createSaveGame({
    now: () => epoch + 86400000, getFarm: () => current, setFarm: f => { current = f; }, td, tiles, occupancy,
    ponds: { exportState: () => [], importState() {} }, terraform: { soil: 0 },
    sky: {}, weather: {}, getUnlock: () => 3, setUnlock() {},
  });
  save.load(clone(raw));
  assert.equal(warnings.length, 1);
  assert.equal(occupancy.objects.length, 1); // Missing models must not reach labels/render code.
  for (const [c, r] of [[4, 5], [4, 6]]) {
    assert.equal(occupancy.at(c, r).item.id, silo.id);
    assert.equal(occupancy.blocks(c + 0.5, r + 0.5), true);
    assert.match(occupancy.canPlace(well.id, c, r), /đã có đồ/);
    assert.equal(occupancy.place(well.id, c, r).ok, false);
  }
  assert.match(current.canBuyBuilding(well.id, 4, 5, epoch + 86400000), /công trình/);
  const serialized = clone(save.serialize());
  let migrated;
  assert.doesNotThrow(() => { migrated = migrateSave(serialized, epoch + 86400000); });
  assert.deepEqual(migrated.farm, raw.farm);
  assert.equal(migrated.objects.length, 2);
  assert.deepEqual(migrated.objects.find(o => o.item === silo.id), raw.objects[0]);
  assert.ok(occupancy.at(8, 5)); // Later records still restore.
  save.load(serialized);
  assert.equal(warnings.length, 2);
  assert.equal(save.serialize().objects.length, 2); // Repeated failures never accumulate skipped records.

  // A new import drops old reservations, and retries the model without duplicates or charges.
  occupancy.importState([]);
  assert.deepEqual(occupancy.exportState(), []);
  assert.equal(occupancy.at(4, 6), null);
  meshes[silo.id] = source;
  save.load(serialized);
  assert.equal(occupancy.objects.length, 2);
  assert.equal(save.serialize().objects.length, 2);
  assert.deepEqual(current.exportState(), raw.farm);
  assert.doesNotThrow(() => migrateSave(clone(save.serialize()), epoch + 86400000));
});

test('khôi phục footprint từ save bỏ qua đất đã đào dốc/lỗ/nước/vùng khóa; vẫn chặn biên và ô trùng', () => {
  const item = { ...silo, kind: 'building' };
  const farm = rich(); farm.buyBuilding(silo.id, 4, 5, epoch);
  const raw = saved(farm, [{ item: silo.id, c: 4, r: 5, rot: 1 }]);
  raw.terrain = { heights: [0, 10, -10, 0] };
  const restored = migrateSave(clone(raw), epoch + 86400000);
  const td = {
    NX: 20, NY: 20, idx: (c, r) => r * 20 + c,
    inside: (c, r) => c >= 0 && r >= 0 && c < 20 && r < 20,
    ZN: new Uint8Array(400), HOLE: new Uint8Array(400),
    cellCenter: (c, r) => [c + 0.5, r + 0.5], cellHeights: () => restored.terrain.heights,
  };
  const occupied = new Int32Array(400);
  const deps = { tiles: { unlock: 0, get: () => 0 }, water: { surfaceAt: () => null } };
  const obj = restored.objects[0];
  const check = (restoring = false) => checkPlacement(td, deps, occupied, item, obj.c, obj.r, obj.rot, restoring);
  assert.match(check(), /dốc/);
  assert.equal(check(true), true);
  td.HOLE.fill(1);
  assert.match(check(), /không có đất/); assert.equal(check(true), true);
  td.HOLE.fill(0); deps.water.surfaceAt = () => 0;
  assert.match(check(), /nước/); assert.equal(check(true), true);
  td.ZN.fill(9);
  assert.match(check(), /chưa mở khóa/); assert.equal(check(true), true);
  // Restoration needs no terrain, water or tile reads beyond footprint bounds/occupancy.
  assert.equal(checkPlacement(td, {}, occupied, item, obj.c, obj.r, obj.rot, true), true);
  occupied[6 * 20 + 4] = 7; // Last cell of the rotated silo.
  assert.match(check(true), /đã có đồ/);
  occupied.fill(0);
  assert.match(checkPlacement(td, {}, occupied, item, 4, 18, 1, true), /ngoài bản đồ/);
  assert.match(checkPlacement(td, {}, occupied, item, -1, 5, 1, true), /ngoài bản đồ/);
  assert.match(checkPlacement(td, {}, occupied, item, 4, 5, 4, true), /không hợp lệ/);
  assert.deepEqual(FarmState.importState(restored.farm).exportState(), farm.exportState());
});

test('3 công trình có đúng mesh ID, cấp, tiền mua và giới hạn bản thử', () => {
  assert.deepEqual(BUILDINGS.map(b => b.id), ['bld_gieng_1x1', 'bld_coi_xay_gio_2x2', 'bld_silo_2x1']);
  assert.deepEqual(BUILDINGS.map(b => b.requiredLevel), [1, 10, 35]);
  assert.deepEqual(BUILDINGS.map(b => b.cycleSeconds), [120, 2700, 21600]);
  assert.deepEqual(BUILDINGS.map(b => b.limit), [5, 3, 2]);
  for (const def of BUILDINGS) assert.ok(def.reward.xp > 0);
});

test('mua kiểm tra cấp, ví, tọa độ, giờ, ô trùng và giới hạn; lỗi không trừ tiền', () => {
  const f = new FarmState(epoch);
  for (const act of [
    () => f.buyBuilding(windmill.id, 0, 0, epoch), () => f.buyBuilding(silo.id, 0, 0, epoch),
    () => f.buyBuilding('sai', 0, 0, epoch), () => f.buyBuilding(well.id, -1, 0, epoch),
    () => f.buyBuilding(well.id, 0, 0.5, epoch), () => f.buyBuilding(well.id, 0, 0, NaN),
    () => f.buyBuilding(well.id, 0, 0, epoch - 1),
  ]) { const before = f.exportState(); assert.equal(act().ok, false); assert.deepEqual(f.exportState(), before); }
  const poor = new FarmState(epoch, 99), before = poor.exportState();
  assert.equal(poor.buyBuilding(well.id, 0, 0, epoch).ok, false);
  assert.deepEqual(poor.exportState(), before);
  for (const def of BUILDINGS) {
    const farm = rich();
    for (let i = 0; i < def.limit; i++) {
      const wallet = farm.wallet.exportState();
      assert.equal(farm.buyBuilding(def.id, i * 3, 0, epoch).ok, true);
      for (const currency of ['coins', 'diamonds', 'medals']) assert.equal(farm.wallet.get(currency), wallet[currency] - (def.cost[currency] ?? 0));
    }
    const full = farm.exportState();
    assert.equal(farm.buyBuilding(def.id, 99, 0, epoch).ok, false);
    assert.equal(farm.buyBuilding(well.id, 0, 0, epoch).ok, false);
    assert.deepEqual(farm.exportState(), full);
  }
});

test('mọi loại: đúng ranh giới chín, offline nhiều năm chỉ giữ 1 lượt; thu bắt đầu chu kỳ mới', () => {
  for (const def of BUILDINGS) {
    const farm = rich(), duration = def.cycleSeconds * 1000;
    farm.buyBuilding(def.id, 3, 4, epoch);
    const before = farm.exportState();
    assert.equal(farm.buildingStatus(3, 4, epoch).progress, 0);
    assert.equal(farm.buildingStatus(3, 4, epoch + duration - 1).ready, false);
    assert.equal(farm.harvestBuilding(3, 4, epoch + duration - 1).ok, false);
    assert.deepEqual(farm.exportState(), before);
    assert.equal(farm.buildingStatus(3, 4, epoch + duration).ready, true);
    const later = epoch + 10 * 365 * 86400000;
    const restored = FarmState.importState(clone(before));
    assert.equal(restored.buildingStatus(3, 4, later).progress, 1);
    const result = restored.harvestBuilding(3, 4, later);
    assert.equal(result.ok, true);
    assert.deepEqual(result.reward.money, def.reward.money);
    assert.equal(restored.xp, before.xp + def.reward.xp);
    for (const currency of ['coins', 'diamonds']) assert.equal(restored.wallet.get(currency), before.wallet[currency] + (def.reward.money[currency] ?? 0));
    assert.equal(restored.harvestBuilding(3, 4, later).ok, false);
    assert.equal(restored.harvestBuilding(3, 4, later + duration - 1).ok, false);
    assert.equal(restored.harvestBuilding(3, 4, later + duration).ok, true);
    assert.deepEqual(restored.itemLevels, before.itemLevels);
    assert.deepEqual(restored.questList(), farm.questList());
  }
});

test('chu kỳ độc lập, dỡ không thưởng/hoàn tiền; đặt lại phải chờ đủ thời gian', () => {
  const f = rich();
  f.buyBuilding(well.id, 0, 0, epoch); f.buyBuilding(well.id, 1, 0, epoch + 1000);
  f.harvestBuilding(0, 0, epoch + 120000);
  assert.equal(f.buildingStatus(1, 0, epoch + 121000).ready, true);
  const before = f.exportState();
  assert.equal(f.removeBuilding(1, 0), true);
  assert.equal(f.removeBuilding(1, 0), false);
  assert.equal(f.buildingStatus(1, 0, epoch + 999999), null);
  assert.deepEqual(f.wallet.exportState(), before.wallet); assert.equal(f.xp, before.xp);
  assert.equal(f.harvestBuilding(1, 0, epoch + 999999).ok, false);
  f.buyBuilding(well.id, 1, 0, epoch + 999999);
  assert.equal(f.buildingStatus(1, 0, epoch + 999999).ready, false);
});

test('thu sai ô/giờ, đồng hồ lùi, tràn ví/XP đều giữ nguyên công trình và thưởng', () => {
  for (const def of BUILDINGS) {
    const farm = rich(); farm.buyBuilding(def.id, 0, 0, epoch);
    const readyAt = epoch + def.cycleSeconds * 1000;
    farm.harvestBuilding(0, 0, readyAt);
    for (const [c, r, time] of [[9, 9, readyAt], [0, 0, readyAt - 1], [0, 0, NaN], [-1, 0, readyAt]]) {
      const before = farm.exportState(); assert.equal(farm.harvestBuilding(c, r, time).ok, false); assert.deepEqual(farm.exportState(), before);
    }
    for (const field of ['wallet', 'xp']) {
      const data = farm.exportState();
      if (field === 'xp') data.xp = Number.MAX_SAFE_INTEGER;
      else data.wallet[def.reward.money.coins ? 'coins' : 'diamonds'] = Number.MAX_SAFE_INTEGER;
      const full = FarmState.importState(data), before = full.exportState();
      assert.equal(full.harvestBuilding(0, 0, readyAt + def.cycleSeconds * 1000).ok, false);
      assert.deepEqual(full.exportState(), before);
    }
  }
});

test('silo: kho đầy mất phần dư, vẫn nhận tiền/XP và reset chu kỳ đúng 1 lần', () => {
  const farm = rich(); farm.inventory.add('ngu_coc', 95); farm.buyBuilding(silo.id, 4, 5, epoch);
  const result = farm.harvestBuilding(4, 5, epoch + silo.cycleSeconds * 1000);
  assert.deepEqual(result.reward.resource, { type: 'ngu_coc', qty: 5, lost: 15 });
  assert.equal(farm.inventory.get('ngu_coc'), 100);
  assert.deepEqual(result.reward.money, { diamonds: 25 });
  assert.equal(farm.harvestBuilding(4, 5, epoch + silo.cycleSeconds * 1000).ok, false);
});

test('snapshot công trình độc lập; từ chối loại/ô/chu kỳ sai và tọa độ trùng', () => {
  const farm = rich(); farm.buyBuilding(well.id, 4, 5, epoch);
  const before = farm.exportState(), detached = farm.buildingList(); detached[0].cycleStartedAt++;
  assert.deepEqual(farm.exportState(), before);
  const loaded = FarmState.importState(before); before.buildings[0].c++;
  assert.equal(loaded.buildingList()[0].c, 4);
  for (const mutate of [
    s => { delete s.buildings; }, s => { s.buildings = {}; }, s => { s.buildings[0] = []; },
    s => { s.buildings[0].item = 'sai'; }, s => { s.buildings[0].c = -1; },
    s => { s.buildings[0].r = 0.1; }, s => { s.buildings[0].cycleStartedAt = epoch - 1; },
    s => { s.buildings[0].cycleStartedAt = Infinity; }, s => { s.buildings.push({ ...s.buildings[0] }); },
  ]) { const bad = farm.exportState(); mutate(bad); assert.throws(() => FarmState.importState(bad)); }
});

function saved(farm, objects, version = SAVE_VERSION) {
  return { version, teleport: { version: 1, posts: [] }, tractor: new TractorState(epoch).exportState(), savedAt: new Date(epoch + 1000).toISOString(), terrain: {}, ponds: [], tiles: [],
    objects, soil: 0, unlock: 3, farm: farm.exportState() };
}

test('v7/Farm v5 thật → v12/v8 gắn chu kỳ cho cả 3 mesh, giữ save cũ và không trừ tiền', () => {
  const farm = rich(); farm.inventory.add('rau', 12);
  const objects = BUILDINGS.map((def, i) => ({ item: def.id, c: i * 4, r: 2, rot: i }));
  const raw = saved(farm, objects, 7); raw.farm.version = 5; delete raw.farm.buildings;
  const before = clone(raw), migrated = migrateSave(raw, epoch + 86400000);
  assert.equal(migrated.version, SAVE_VERSION); assert.equal(migrated.farm.version, 8);
  assert.deepEqual(raw, before); assert.deepEqual(migrated.objects, objects);
  assert.deepEqual(migrated.farm.wallet, farm.wallet.exportState());
  assert.deepEqual(migrated.farm.quests, farm.exportState().quests);
  const restored = FarmState.importState(migrated.farm);
  assert.equal(restored.buildingList().length, 3);
  assert.ok(restored.buildingList().every(b => b.cycleStartedAt === epoch + 1000));
  assert.equal(restored.buildingStatus(0, 2, epoch + 121000).ready, true);
  assert.deepEqual(migrateSave(clone(migrated), epoch + 999999999), migrated);
});

test('giếng v2 vượt giới hạn vẫn giữ đủ; không có savedAt thì bắt đầu tại lần migration', () => {
  const objects = Array.from({ length: 7 }, (_, c) => ({ item: well.id, c, r: 0, rot: 0 }));
  const raw = { version: 2, tiles: [], objects };
  const migrated = migrateSave(raw, epoch);
  const farm = FarmState.importState(migrated.farm);
  assert.equal(farm.buildingList().length, 7);
  assert.equal(farm.wallet.get('coins'), 200);
  assert.equal(farm.buyBuilding(well.id, 20, 0, epoch).ok, false);
  assert.equal(farm.harvestBuilding(6, 0, epoch + 120000).ok, true);
});

test('v11 round-trip giữ chu kỳ; lỗi đối chiếu object, footprint hoặc cây chồng bị chặn trước khi sửa world', () => {
  const farm = rich(); farm.buyBuilding(silo.id, 4, 5, epoch);
  const raw = saved(farm, [{ item: silo.id, c: 4, r: 5, rot: 1 }]);
  const writes = [];
  let current = rich();
  const w = {
    now: () => epoch + silo.cycleSeconds * 1000,
    getFarm: () => current, setFarm: value => { current = value; },
    td: { NX: 20, NY: 20, importEdits: () => writes.push('terrain') },
    ponds: { importState() {} }, tiles: { importState() {}, refreshG() {}, syncFarm() {} },
    occupancy: { importState() {} }, terraform: {}, sky: {}, weather: {}, setUnlock() {},
  };
  const save = createSaveGame(w), before = current.exportState();
  for (const mutate of [
    s => { s.objects = []; }, s => { s.farm.buildings = []; }, s => { s.objects[0].item = well.id; },
    s => { s.objects.push({ ...s.objects[0] }); }, s => { s.objects[0].rot = 4; },
    s => { s.objects[0].r = 19; s.farm.buildings[0].r = 19; },
    s => { s.objects[0].c = 20; s.farm.buildings[0].c = 20; },
    s => { s.tiles = [6 * 20 + 4, 1]; s.farm.tiles[6 * 20 + 4] = { tilled: true, crop: null }; },
  ]) {
    const bad = clone(raw); mutate(bad);
    assert.throws(() => save.load(bad)); assert.deepEqual(writes, []); assert.deepEqual(current.exportState(), before);
  }
  const loaded = save.load(clone(raw));
  assert.deepEqual(loaded, raw); assert.deepEqual(current.exportState(), farm.exportState());
  assert.equal(current.harvestBuilding(4, 5, epoch + silo.cycleSeconds * 1000).ok, true);
  assert.equal(current.harvestBuilding(4, 5, epoch + silo.cycleSeconds * 1000).ok, false);
});
