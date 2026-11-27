import test from 'node:test';
import { getPlant } from '../src/systems/farming/data.ts';
import assert from 'node:assert/strict';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { TRACTOR, FUEL_STATION } from '../src/systems/tractor/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';
import { migrateSave, SAVE_VERSION } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { workTractorCell } from '../src/game/tractorWork.js';
import { ACTIONS, defaultBindings } from '../src/input/bindings.ts';

const cai = getPlant('cai_ngot'), wetMaturity = cai.growthSeconds * 500;
const epoch = 1_800_000_000_000;
const copy = v => JSON.parse(JSON.stringify(v));
const position = (x = 0, y = 0, z = 0) => ({ x, y, z });
function farmAt(level = 2, coins = 10000) {
  const data = new FarmState(epoch, coins, 100, 20).exportState();
  data.xp = xpForLevel(level); return FarmState.importState(data);
}
function tractorWith(fuel) {
  const snapshot = new TractorState(epoch).exportState(); snapshot.tank.fuel = fuel;
  return TractorState.importState(snapshot);
}

test('T/V được khai báo trong bindings, không trùng bất kỳ phím cũ nào', () => {
  const bindings = defaultBindings();
  assert.deepEqual(bindings.tractorToggle, ['KeyT']); assert.deepEqual(bindings.tractorRefuel, ['KeyV']);
  for (const action of ACTIONS.filter(a => !a.id.startsWith('tractor'))) {
    assert.ok(action.keys.every(k => k !== 'KeyT' && k !== 'KeyV'));
  }
});

test('máy kéo khóa cấp 1; 3×3 theo thứ tự giữa trước, mỗi ô thành công mất 1 xăng', () => {
  const tractor = new TractorState(epoch), visited = [];
  assert.equal(tractor.workArea(1, 5, 5, epoch, () => assert.fail()).ok, false);
  const result = tractor.workArea(2, 5, 5, epoch, (c, r) => { visited.push([c, r]); return { ok: true }; });
  assert.equal(result.count, 9); assert.equal(result.fuel, TRACTOR.capacity - 9);
  assert.deepEqual(visited, [[5, 5], [4, 4], [5, 4], [6, 4], [4, 5], [6, 5], [4, 6], [5, 6], [6, 6]]);
});

test('3×3 bỏ ô không hợp lệ, hết xăng dừng giữa chừng trước mọi callback tiếp theo', () => {
  const tractor = tractorWith(2), visited = [];
  const result = tractor.workArea(2, 5, 5, epoch, (c, r) => {
    visited.push([c, r]); return { ok: c !== 5, reason: 'Ô bị chặn' };
  });
  assert.equal(result.count, 2); assert.equal(result.fuel, 0);
  assert.deepEqual(visited, [[5, 5], [4, 4], [5, 4], [6, 4]]);
  assert.equal(tractor.workArea(2, 5, 5, epoch, () => assert.fail()).count, 0);
  const empty = tractorWith(4);
  assert.equal(empty.workArea(2, 5, 5, epoch, () => ({ ok: false })).count, 0);
  assert.equal(empty.fuelAt(epoch), 4);
});

test('xăng hồi offline, giữ phần giây lẻ qua thao tác/save, chạm trần không tích xăng ẩn', () => {
  let tractor = tractorWith(0);
  assert.equal(tractor.fuelAt(epoch + 29999), 0);
  assert.equal(tractor.fuelAt(epoch + 30000), 1);
  tractor.workArea(2, 5, 5, epoch + 15000, () => ({ ok: false }));
  tractor = TractorState.importState(copy(tractor.exportState()));
  assert.equal(tractor.fuelAt(epoch + 30000), 1);
  tractor.workArea(2, 5, 5, epoch + 3600000, () => ({ ok: true }));
  assert.equal(tractor.fuelAt(epoch + 3600000), 41);
  assert.equal(tractor.fuelAt(epoch + 3600001), 41);
  const before = tractor.exportState();
  assert.throws(() => tractor.workArea(2, 5, 5, epoch, () => assert.fail()), /Đồng hồ/);
  assert.deepEqual(tractor.exportState(), before);
});

test('trạm xăng kiểm tra cấp/xu/tọa độ/mốc trước mua, trừ đúng 150 xu một lần, dỡ không hoàn tiền', () => {
  const tractor = new TractorState(epoch), poor = farmAt(2, 149), low = farmAt(1);
  assert.equal(tractor.buyStation(low, 2, 2, epoch).ok, false);
  assert.equal(tractor.buyStation(poor, 2, 2, epoch).ok, false);
  assert.equal(poor.wallet.get('coins'), 149);
  const farm = farmAt();
  assert.equal(tractor.buyStation(farm, -1, 2, epoch).ok, false);
  assert.equal(tractor.buyStation(farm, 2, 2, epoch - 1).ok, false);
  assert.equal(tractor.buyStation(farm, 2, 2, epoch).ok, true);
  assert.equal(tractor.buyStation(farm, 2, 2, epoch).ok, false);
  assert.equal(farm.wallet.get('coins'), 9850);
  assert.equal(tractor.stationAt(2, 2, epoch), 0);
  assert.equal(tractor.removeStation(2, 2), true);
  assert.equal(tractor.stationAt(2, 2, epoch), null);
  assert.equal(farm.wallet.get('coins'), 9850);
});

test('trạm tích offline tới trần; nạp đúng biên 3 m, chuyển bảo toàn xăng và không vượt bình', () => {
  const tractor = tractorWith(0); tractor.buyStation(farmAt(), 2, 2, epoch);
  assert.equal(tractor.stationAt(2, 2, epoch + 4999), 0);
  assert.equal(tractor.stationAt(2, 2, epoch + 5000), 1);
  const now = epoch + 300000; // tank 10, station 60
  assert.equal(tractor.refuel(2, 2, position(3.001), position(), now).ok, false);
  assert.equal(tractor.refuel(2, 2, position(0, 3.001), position(), now).ok, false);
  assert.equal(tractor.refuel(2, 2, position(3), position(), now).transferred, 40);
  assert.equal(tractor.fuelAt(now), 50); assert.equal(tractor.stationAt(2, 2, now), 20);
  const before = tractor.exportState();
  assert.equal(tractor.refuel(2, 2, position(), position(), now).ok, false);
  assert.deepEqual(tractor.exportState(), before);
  assert.equal(tractor.refuel(2, 2, position(NaN), position(), now).ok, false);
});

test('trạm chưa tích xăng, đồng hồ lùi và save hỏng không chuyển xăng hoặc reset state', () => {
  const tractor = tractorWith(0); tractor.buyStation(farmAt(), 2, 2, epoch + 1000);
  assert.equal(tractor.refuel(2, 2, position(), position(), epoch + 1000).ok, false);
  const before = tractor.exportState();
  assert.throws(() => tractor.refuel(2, 2, position(), position(), epoch), /Đồng hồ/);
  assert.deepEqual(tractor.exportState(), before);
  for (const change of [
    s => { s.version = 2; }, s => { s.tank.fuel = -1; }, s => { s.tank.fuel = 51; },
    s => { s.tank.fuel = 0.5; }, s => { s.tank.updatedAt = NaN; }, s => { s.tank.remainderMs = 30000; },
    s => { s.stations.push({ ...s.stations[0] }); }, s => { s.stations[0].fuel = 61; },
    s => { s.stations[0].c = -1; }, s => { s.stations = {}; },
  ]) { const bad = copy(before); change(bad); assert.throws(() => TractorState.importState(bad)); }
  const restored = TractorState.importState(copy(before)); before.tank.fuel = 49;
  assert.equal(restored.fuelAt(epoch + 1000), 0);
});

function workWorld() {
  const farm = farmAt(), texture = new Map(), blocked = new Set();
  const td = { NX: 20, inside: (c, r) => c >= 1 && c < 19 && r >= 1 && r < 19, cellCenter: (c, r) => [c + .5, r + .5] };
  const tiles = {
    get: (c, r) => texture.get(r * 20 + c) ?? 0,
    canFarm: (c, r) => td.inside(c, r) && !blocked.has(r * 20 + c) ? true : 'Ô bị chặn',
    useTool(tool, c, r) {
      const id = r * 20 + c, state = this.get(c, r);
      if (tool === 1 && state) return 'Đã cuốc';
      if (tool === 2 && !state) return 'Chưa cuốc';
      if (tool === 4) { farm.removeTile(id, epoch + 120000); texture.delete(id); }
      else texture.set(id, tool === 1 ? 1 : 2);
      return null;
    },
  };
  return { td, farm, tiles, blocked, plantAssets: { hasAsset: id => id === 'cai_ngot', failed: () => false, get: () => ({}) }, occupancy: { at: () => null }, near: () => true };
}

test('tích hợp FarmState: cuốc/gieo/tưới/thu 3×3; ô đã cuốc/ướt, cây non, thiếu xu không tốn xăng', () => {
  const w = workWorld(), tractor = new TractorState(epoch);
  const work = (tool, now = epoch) => tractor.workArea(w.farm.level, 5, 5, now, (c, r) => workTractorCell(w, c, r, tool, 'cai_ngot', now));
  w.blocked.add(4 * 20 + 4);
  assert.equal(work(1).count, 8); assert.equal(work(1).count, 0);
  const before = w.farm.wallet.get('coins');
  assert.equal(work(3).count, 8); assert.ok(w.farm.wallet.get('coins') < before);
  assert.equal(work(4).count, 0);
  assert.equal(work(2).count, 8); assert.equal(work(2).count, 0);
  assert.equal(work(4, epoch + wetMaturity).count, 8); // Water halves the current growth duration.
  assert.equal(work(4, epoch + wetMaturity).count, 0);
  assert.equal(w.farm.inventory.get('rau'), 8 * cai.reward.resource.qty);
  assert.equal(w.farm.getTile(5 * 20 + 5).tilled, false);
  assert.equal(tractor.fuelAt(epoch + wetMaturity), 18 + Math.floor(wetMaturity / 30000)); // 50 - 32 successful cells + regenerated fuel.
  const poor = workWorld(); poor.farm = farmAt(2, 0);
  for (let c = 4; c <= 6; c++) for (let r = 4; r <= 6; r++) poor.farm.setTilled(r * 20 + c);
  const emptyWallet = new TractorState(epoch);
  assert.equal(emptyWallet.workArea(2, 5, 5, epoch, (c, r) => workTractorCell(poor, c, r, 3, 'cai_ngot', epoch)).count, 0);
  assert.equal(emptyWallet.fuelAt(epoch), 50);
});

test('ô ngoài map, ngoài tầm với, mất asset/giống, công trình bị chặn không sửa farm', () => {
  const w = workWorld(), before = w.farm.exportState();
  assert.equal(workTractorCell(w, -1, 2, 1, '', epoch).ok, false);
  w.near = () => false; assert.equal(workTractorCell(w, 5, 5, 1, '', epoch).ok, false);
  w.near = () => true;
  assert.equal(workTractorCell(w, 5, 5, 3, '', epoch).ok, false);
  assert.equal(workTractorCell(w, 5, 5, 3, 'missing', epoch).ok, false);
  w.blocked.add(5 * 20 + 5); assert.equal(workTractorCell(w, 5, 5, 1, '', epoch).ok, false);
  assert.deepEqual(w.farm.exportState(), before);
});

function snapshot(farm, tractor, objects) {
  return { version: SAVE_VERSION, teleport: { version: 1, posts: [] }, farm: farm.exportState(), tractor: tractor.exportState(), objects, tiles: [], terrain: {}, ponds: [], unlock: 0 };
}

test('migration v8 → v12 giữ nguyên chu kỳ T-010 và mọi dữ liệu farm; trạm cũ tích theo savedAt', () => {
  const farm = farmAt(); farm.buyBuilding('bld_gieng_1x1', 8, 8, epoch);
  const objects = [{ item: 'bld_gieng_1x1', c: 8, r: 8, rot: 0 }, { item: FUEL_STATION.id, c: 2, r: 2, rot: 0 }];
  const raw = { ...snapshot(farm, new TractorState(epoch), objects), version: 8, savedAt: new Date(epoch + 1000).toISOString() };
  raw.farm.version = 6; delete raw.farm.processing;
  delete raw.tractor;
  const before = copy(raw), migrated = migrateSave(raw, epoch + 86400000);
  assert.equal(migrated.version, SAVE_VERSION); assert.deepEqual(migrated.farm, { ...raw.farm, version: 8, processing: [], wildTrees: null, treeStorage: [] }); assert.deepEqual(raw, before);
  assert.deepEqual(migrated.objects, objects);
  assert.equal(TractorState.importState(migrated.tractor).stationAt(2, 2, epoch + 301000), 60);
  assert.deepEqual(migrateSave(copy(migrated), epoch + 999999999), migrated);
});

test('SaveGame v11 JSON round-trip giữ xăng bình/trạm/phần lẻ; lỗi xăng/object từ chối trước mutation', () => {
  const farm = farmAt(), tractor = tractorWith(0);
  tractor.buyStation(farm, 2, 2, epoch);
  tractor.refuel(2, 2, position(), position(), epoch + 11000);
  const objects = [{ item: FUEL_STATION.id, c: 2, r: 2, rot: 0 }];
  const raw = snapshot(farm, tractor, objects), writes = [];
  let currentTractor = new TractorState(epoch), currentFarm = farmAt(), currentObjects = [];
  const w = {
    now: () => epoch + 61000, getTractor: () => currentTractor, setTractor: t => { currentTractor = t; },
    getFarm: () => currentFarm, setFarm: f => { currentFarm = f; },
    td: { NX: 20, NY: 20, exportEdits: () => ({}), importEdits: () => writes.push('terrain') },
    tiles: { exportState: () => [], importState() {}, refreshG() {} },
    occupancy: { exportState: () => currentObjects, importState: list => { currentObjects = list; } },
    ponds: { exportState: () => [], importState() {} }, terraform: { soil: 0 }, sky: {}, weather: {}, getUnlock: () => 0, setUnlock() {},
  };
  const save = createSaveGame(w);
  for (const change of [s => { delete s.tractor; }, s => { s.tractor.tank.fuel = -1; }, s => { s.objects = []; },
    s => { s.objects[0].rot = 4; }, s => { s.objects[0].c = 20; s.tractor.stations[0].c = 20; }]) {
    const bad = copy(raw); change(bad); assert.throws(() => save.load(bad)); assert.deepEqual(writes, []);
  }
  save.load(copy(raw));
  assert.deepEqual(currentTractor.exportState(), tractor.exportState());
  assert.deepEqual(copy(save.serialize()).tractor, raw.tractor);
  assert.equal(currentTractor.fuelAt(epoch + 61000), 4);
  assert.equal(currentTractor.stationAt(2, 2, epoch + 61000), 10);
});


test('máy kéo chặn mô hình thất bại/đang tải, không gieo, trừ tiền hoặc tốn xăng', () => {
  const w = workWorld(), tractor = new TractorState(epoch);
  for (let c = 4; c <= 6; c++) for (let r = 4; r <= 6; r++) w.farm.setTilled(r * 20 + c);
  const before = w.farm.exportState(), fuel = tractor.fuelAt(epoch);
  w.plantAssets.failed = () => true;
  assert.deepEqual(workTractorCell(w, 5, 5, 3, 'cai_ngot', epoch), { ok: false, reason: 'Chưa có mô hình cho giống này' });
  assert.equal(tractor.workArea(2, 5, 5, epoch, (c, r) => workTractorCell(w, c, r, 3, 'cai_ngot', epoch)).count, 0);
  assert.equal(tractor.fuelAt(epoch), fuel); assert.deepEqual(w.farm.exportState(), before);
  let requests = 0; w.plantAssets.failed = () => false; w.plantAssets.get = () => undefined;
  w.plantAssets.ensure = () => { requests++; return Promise.resolve(null); };
  assert.equal(workTractorCell(w, 5, 5, 3, 'cai_ngot', epoch).ok, false);
  assert.equal(requests, 1); assert.deepEqual(w.farm.exportState(), before);
});

test('T-071: máy kéo tưới ô chưa cuốc trả lý do rõ ràng', () => {
  const w = workWorld();
  assert.deepEqual(workTractorCell(w, 5, 5, 2, '', epoch), { ok: false, reason: 'Chỉ tưới được ô đã cuốc' });
  assert.equal(w.tiles.get(5, 5), 0);
});
