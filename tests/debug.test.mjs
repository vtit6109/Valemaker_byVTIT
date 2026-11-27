import test from 'node:test';
import { getPlant } from '../src/systems/farming/data.ts';
import assert from 'node:assert/strict';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { MAX_LEVEL, xpForLevel } from '../src/systems/progression/levels.ts';
import { SEASON_MS, seasonAt } from '../src/systems/progression/season.ts';
import { STALLS, stallStats } from '../src/systems/economy/data.ts';
import { TRACTOR, FUEL_STATION } from '../src/systems/tractor/data.ts';
import { gameNow, getTimeOffset } from '../src/core/gameTime.js';
import { createDebugActions } from '../src/game/debugActions.js';
import { defaultBindings, ACTIONS, SYSTEM_ACTIONS } from '../src/input/bindings.ts';
import { createSaveGame, SAVE_VERSION } from '../src/game/SaveGame.js';
const cai = getPlant('cai_ngot');
const epoch = 1_700_000_000_000;
const copy = d => JSON.parse(JSON.stringify(d));
const roundTrip = farm => assert.deepEqual(FarmState.importState(copy(farm.exportState())).exportState(), farm.exportState());

test('debug cấp đặt XP đúng ngưỡng, mở hết theo cấp; từ chối dữ liệu sai và hạ cấp làm hỏng nhiệm vụ', () => {
  const farm = new FarmState(epoch), quests = farm.questList();
  farm.debugSetLevel(16);
  assert.equal(farm.xp, xpForLevel(16)); assert.equal(farm.level, 16);
  assert.deepEqual(farm.questList(), quests);
  for (const value of [0, 1, 2.5, MAX_LEVEL + 1, NaN, Infinity]) assert.throws(() => farm.debugSetLevel(value), RangeError);
  assert.equal(farm.level, 16);
  farm.debugSetLevel(MAX_LEVEL); assert.equal(farm.level, MAX_LEVEL); roundTrip(farm);
});

test('debug đặt lại cấp hiện tại hoặc cấp tối đa giữ nguyên XP dư, tăng cấp vẫn đạt ngưỡng', () => {
  const data = new FarmState(epoch).exportState();
  for (const level of [16, MAX_LEVEL]) {
    const xp = xpForLevel(level) + 17;
    const farm = FarmState.importState({ ...data, xp });
    farm.debugSetLevel(level);
    assert.equal(farm.xp, xp);
    assert.equal(farm.level, level);
    roundTrip(farm);
    if (level < MAX_LEVEL) {
      farm.debugSetLevel(level + 1);
      assert.equal(farm.xp, xpForLevel(level + 1));
    }
  }
});

test('debug hoàn thành đúng ba nhiệm vụ đang mở, không tự cấp thưởng; nhận một lần tạo việc mới', () => {
  const farm = new FarmState(epoch), ids = farm.questList().map(q => q.id), before = farm.wallet.exportState();
  farm.debugCompleteQuests(); farm.debugCompleteQuests();
  assert.deepEqual(farm.wallet.exportState(), before); assert.equal(farm.xp, 0);
  assert.deepEqual(farm.questList().map(q => q.id), ids);
  assert.ok(farm.questList().every(q => q.goals.every(g => g.done === g.target)));
  roundTrip(farm);
  for (const id of ids) { assert.ok(farm.claimQuest(id).ok); assert.equal(farm.claimQuest(id).ok, false); }
  assert.ok(farm.questList().every(q => q.goals.every(g => g.done === 0))); roundTrip(farm);
});

test('debug đầy sức mua mọi quầy giữ cấp/tiền/kho và chặn đồng hồ lùi trước mutation', () => {
  const farm = new FarmState(epoch, 10000);
  farm.inventory.add('rau', 100); assert.ok(farm.upgradeStall('vuon_rau', epoch).ok);
  assert.ok(farm.sellAtMarket('vuon_rau', 'rau', true, epoch).ok);
  const before = farm.exportState(); farm.debugFillMarket(epoch + 1000);
  for (const def of STALLS) {
    const status = farm.marketStatus(def.id, epoch + 1000);
    assert.equal(status.lots, stallStats(status.level).capacity); assert.equal(status.recoveredMs, 0);
    assert.equal(status.level, before.market[def.id].level);
  }
  assert.deepEqual(farm.wallet.exportState(), before.wallet); assert.deepEqual(farm.inventory.exportState(), before.inventory);
  const filled = farm.exportState();
  assert.throws(() => farm.debugFillMarket(epoch), RangeError); assert.deepEqual(farm.exportState(), filled); roundTrip(farm);
});

test('debug xăng đầy bình/mọi trạm, không sinh trạm, giữ version/phần lẻ hợp lệ', () => {
  const farm = new FarmState(epoch, 1000); farm.debugSetLevel(2);
  const tractor = new TractorState(epoch);
  for (const c of [1, 2]) assert.ok(tractor.buyStation(farm, c, 1, epoch).ok);
  tractor.workArea(farm.level, 5, 5, epoch + 333, () => ({ ok: true }));
  const coins = farm.wallet.get('coins'); tractor.debugFill(epoch + 1000);
  assert.equal(tractor.fuelAt(epoch + 1000), TRACTOR.capacity);
  for (const c of [1, 2]) assert.equal(tractor.stationAt(c, 1, epoch + 1000), FUEL_STATION.capacity);
  assert.equal(tractor.exportState().stations.length, 2); assert.equal(farm.wallet.get('coins'), coins);
  const before = tractor.exportState();
  assert.throws(() => tractor.debugFill(epoch), RangeError); assert.deepEqual(tractor.exportState(), before);
  assert.deepEqual(TractorState.importState(copy(before)).exportState(), before);
});

test('debug chín cây/hoa/con/công trình qua API thường, giữ save v6 hợp lệ và không tự thu thưởng', () => {
  const farm = new FarmState(epoch, 100000, 100, 30); farm.debugSetLevel(MAX_LEVEL);
  farm.setTilled(1); assert.ok(farm.plantAt(1, 'cai_ngot', epoch).ok);
  assert.ok(farm.plantAt(2, 'cuc_suong', epoch).ok); assert.ok(farm.plantAt(3, 'oi_mat', epoch).ok);
  assert.ok(farm.buyAnimalAt(4, 'ga_mo', epoch).ok);
  farm.wallet.add({ diamonds: 150 });
  assert.ok(farm.buyBuilding('bld_silo_2x1', 12, 12, epoch).ok);
  const before = farm.exportState();
  assert.throws(() => farm.debugRipen(epoch), RangeError); assert.deepEqual(farm.exportState(), before);
  const now = epoch + 24 * SEASON_MS; // Spring, enough elapsed time for every building.
  assert.deepEqual(farm.debugRipen(now), { ready: 5, waitingTrees: 0 });
  for (const id of [1, 2, 3, 4]) assert.equal(farm.growthAt(id, now), 1);
  assert.ok(farm.buildingStatus(12, 12, now).ready);
  assert.deepEqual(farm.wallet.exportState(), before.wallet); assert.equal(farm.xp, before.xp);
  roundTrip(farm);
  for (const id of [1, 2, 3, 4]) { assert.ok(farm.harvestAt(id, now).ok); assert.equal(farm.harvestAt(id, now).ok, false); }
  assert.ok(farm.harvestBuilding(12, 12, now).ok); assert.equal(farm.harvestBuilding(12, 12, now).ok, false);
  roundTrip(farm);
});

test('debug cây ăn quả vẫn theo mùa và chặn now lùi nguyên khối', () => {
  const farm = new FarmState(epoch, 1000); farm.debugSetLevel(2);
  assert.ok(farm.plantAt(1, 'quyt_nang', epoch).ok);
  const now = epoch + SEASON_MS;
  assert.deepEqual(farm.debugRipen(now), { ready: 0, waitingTrees: 1 });
  const before = farm.exportState(); assert.throws(() => farm.debugRipen(now - 1), RangeError);
  assert.deepEqual(farm.exportState(), before); roundTrip(farm);
});

function fixture(age = 0) {
  const start = gameNow() - age, farm = new FarmState(start, 100000, 100, 20), tractor = new TractorState(start);
  const states = new Map(), blocked = new Set(), vehicleCells = new Set(); let selected = 'cai_ngot';
  const td = { NX: 20, NY: 20, ZN: new Uint8Array([0, 4, 2]), inside: (c, r) => c >= 0 && r >= 0 && c < 20 && r < 20,
    cellOf: (x, z) => [Math.floor(x), Math.floor(z)] };
  const tiles = { unlock: 0, canFarm: (c, r) => blocked.has(r * 20 + c) ? 'Bị chặn' : true,
    get: (c, r) => states.get(r * 20 + c) ?? 0, set: (c, r, v) => states.set(r * 20 + c, v),
    setUnlock(v) { this.unlock = v; }, waterAll() {} };
  const objects = [];
  const occupancy = { at: (c, r) => objects.find(o => c >= o.c && c < o.c + o.w && r === o.r),
    harvestAt: (c, r, now) => { const obj = occupancy.at(c, r); return farm.harvestBuilding(obj.c, obj.r, now); } };
  const world = { td, tiles, farm, tractor, occupancy, vehicle: { occupiesCell: (c, r) => vehicleCells.has(r * 20 + c) },
    plantAssets: { hasAsset: () => true, failed: () => false, get: () => ({}) } };
  const calls = [];
  const run = createDebugActions({ getWorld: () => world, selectedSeed: () => selected, actorPosition: () => ({ x: 10.5, z: 10.5 }),
    setHour: h => calls.push(h), saveNow: () => calls.push('save'), clearSave: () => { calls.push('delete'); return 'deleted'; } });
  return { ...world, start, run, calls, objects, blocked, vehicleCells, select: id => { selected = id; } };
}

test('debug adapter tiền/kho/cấp/vùng/nhiệm vụ/giờ trời/lưu giữ dữ liệu save', () => {
  const w = fixture();
  w.run('money', { coins: 1000, diamonds: 100, medals: 10 });
  assert.deepEqual(w.farm.wallet.exportState(), { coins: 101000, diamonds: 100, medals: 10 });
  w.run('fullMoney'); assert.equal(w.farm.wallet.get('medals'), 1_000_000_000);
  w.run('level', 'next'); assert.equal(w.farm.level, 2);
  w.run('inventory', 'fill'); assert.equal(w.farm.inventory.get('hoa'), 100); assert.equal(w.farm.inventory.get('sua'), 100);
  w.farm.inventory.add('custom', 17); w.run('inventory', 'clear');
  assert.ok(Object.values(w.farm.inventory.exportState().resources).every(n => n === 0));
  w.run('unlock'); assert.equal(w.tiles.unlock, 4);
  w.run('quests'); assert.ok(w.farm.questList().every(q => q.goals.every(g => g.done === g.target)));
  for (const h of [6, 12, 19, 0]) w.run('hour', h);
  w.run('save'); w.run('delete'); assert.deepEqual(w.calls, [6, 12, 19, 0, 'save', 'delete']);
  assert.equal(w.farm.exportState().version, 8); roundTrip(w.farm);
});

test('debug cày/gieo vùng 5×5 giữ chặn đất/xe, gieo có phí và miễn phí, lỗi không cấp tiền', () => {
  const w = fixture(); w.blocked.add(8 * 20 + 8); w.vehicleCells.add(10 * 20 + 10);
  assert.match(w.run('hoe', null, { size: 5 }), /cày 23 ô/);
  const before = w.farm.wallet.get('coins');
  assert.match(w.run('sow', null, { size: 5 }), /gieo 23 ô/);
  assert.equal(w.farm.wallet.get('coins'), before - 23 * cai.seedCost);
  assert.equal(w.farm.getTile(10 * 20 + 10).tilled, false);
  const free = fixture(); free.run('hoe', null, { size: 5 });
  const balance = free.farm.wallet.get('coins');
  assert.match(free.run('sow', null, { size: 5, free: true }), /gieo 25 ô/);
  assert.equal(free.farm.wallet.get('coins'), balance); roundTrip(free.farm);
  const locked = fixture(); locked.run('hoe', null, { size: 5 }); locked.select('dau_tay');
  const snapshot = locked.farm.exportState();
  assert.match(locked.run('sow', null, { size: 5, free: true }), /gieo 0 ô/);
  assert.deepEqual(locked.farm.exportState(), snapshot);
  assert.throws(() => locked.run('hoe', null, { size: 7 }), RangeError);
});

test('debug gieo hết tiền dừng từng ô, thiếu asset từ chối và cập nhật state sau tải', () => {
  const w = fixture(); w.farm.wallet.spend({ coins: 100000 - cai.seedCost - 1 });
  w.run('hoe', null, { size: 5 });
  assert.match(w.run('sow', null, { size: 5 }), /gieo 1 ô/); assert.equal(w.farm.wallet.get('coins'), 1);
  w.plantAssets.hasAsset = () => false;
  assert.throws(() => w.run('sow', null, { size: 5 }), /mô hình/);
});

test('debug chọn 9×9/15×15, lặp không cày lại và gieo miễn phí vẫn giữ luật mùa', () => {
  for (const size of [9, 15]) {
    const w = fixture();
    assert.match(w.run('hoe', null, { size }), new RegExp(`cày ${size * size} ô`));
    assert.match(w.run('hoe', null, { size }), /cày 0 ô/);
    roundTrip(w.farm);
  }
  const w = fixture(); w.farm.debugSetLevel(MAX_LEVEL); w.select('bap_vang');
  w.run('hoe', null, { size: 5 }); const before = w.farm.exportState();
  assert.equal(seasonAt(gameNow(), w.farm.epoch).season, 0);
  assert.match(w.run('sow', null, { size: 5, free: true }), /gieo 0 ô/);
  assert.deepEqual(w.farm.exportState(), before);
});

test('debug tua +1 giờ: cây/công trình chín, xăng/sức mua hồi; reload và thao tác tiếp không lùi giờ', async () => {
  const priorStore = globalThis.localStorage, data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  try {
    const w = fixture(); w.farm.debugSetLevel(2);
    w.farm.setTilled(1); assert.ok(w.farm.plantAt(1, 'cai_ngot', w.start).ok);
    w.farm.buyBuilding('bld_gieng_1x1', 12, 12, w.start);
    assert.ok(w.tractor.buyStation(w.farm, 3, 3, w.start).ok);
    w.tractor.workArea(2, 10, 10, w.start, () => ({ ok: true }));
    w.farm.inventory.add('rau', 40); w.farm.sellAtMarket('vuon_rau', 'rau', true, w.start);
    const offset = getTimeOffset(); w.run('time', 3_600_000);
    const now = gameNow(); assert.equal(getTimeOffset(), offset + 3_600_000);
    assert.equal(w.farm.growthAt(1, now), 1); assert.ok(w.farm.buildingStatus(12, 12, now).ready);
    assert.equal(w.tractor.fuelAt(now), TRACTOR.capacity);
    assert.equal(w.tractor.stationAt(3, 3, now), FUEL_STATION.capacity);
    assert.equal(w.farm.marketStatus('vuon_rau', now).lots, stallStats(1).capacity);
    const farm = FarmState.importState(copy(w.farm.exportState())), tractor = TractorState.importState(copy(w.tractor.exportState()));
    const reloaded = await import('../src/core/gameTime.js?debug-reload');
    assert.ok(reloaded.gameNow() >= now); assert.ok(farm.harvestAt(1, reloaded.gameNow()).ok);
    assert.ok(tractor.workArea(2, 10, 10, reloaded.gameNow(), () => ({ ok: true })).ok);
    const beforeSeason = seasonAt(gameNow(), w.farm.epoch).season;
    w.run('season'); assert.equal(seasonAt(gameNow(), w.farm.epoch).season, (beforeSeason + 1) % 4);
    const young = fixture(); young.farm.debugSetLevel(2);
    young.farm.setTilled(1); young.farm.plantAt(1, 'cai_ngot', young.start);
    young.farm.buyAnimalAt(2, 'ga_mo', young.start); young.farm.buyBuilding('bld_gieng_1x1', 3, 3, young.start);
    assert.match(young.run('ripen'), /làm chín 3/);
    assert.equal(young.farm.growthAt(2, gameNow()), 1); roundTrip(young.farm);
  } finally {
    if (priorStore === undefined) delete globalThis.localStorage; else globalThis.localStorage = priorStore;
  }
});

test('debug thu vùng 15×15 dùng thưởng thật, giữ kho đầy/phần mất, mỗi công trình nhiều ô chỉ thu một lần', () => {
  const w = fixture(21_600_000); w.farm.debugSetLevel(35);
  w.farm.setTilled(8 * 20 + 8); assert.ok(w.farm.plantAt(8 * 20 + 8, 'cai_ngot', w.start).ok);
  w.farm.wallet.add({ diamonds: 150 }); assert.ok(w.farm.buyBuilding('bld_silo_2x1', 12, 12, w.start).ok);
  w.objects.push({ c: 12, r: 12, w: 2 });
  w.farm.inventory.add('rau', 99);
  const before = w.farm.wallet.get('coins');
  const result = w.run('harvest', null, { size: 15 });
  assert.match(result, /thu 2 ô/); assert.match(result, new RegExp(`Kho đầy, mất ${cai.reward.resource.qty - 1}`));
  assert.equal(w.farm.wallet.get('coins'), before + cai.reward.coins); assert.equal(w.farm.wallet.get('diamonds'), 25);
  assert.equal(w.farm.inventory.get('rau'), 100); assert.equal(w.farm.inventory.get('ngu_coc'), 20); roundTrip(w.farm);
});

test('F9 duy nhất, vẫn mở/đóng được khi panel tắt input, không thay F3', () => {
  const bindings = defaultBindings();
  assert.deepEqual(bindings.testPanel, ['F9']); assert.deepEqual(bindings.debug, ['F3']);
  assert.deepEqual(ACTIONS.filter(a => a.keys.includes('F9')).map(a => a.id), ['testPanel']);
  assert.ok(SYSTEM_ACTIONS.has('testPanel'));
});

test('SaveGame savedAt dùng đồng hồ được tiêm, version mới', () => {
  const farm = new FarmState(epoch);
  const save = createSaveGame({ now: () => epoch, getFarm: () => farm,
    td: { exportEdits: () => ({}) }, ponds: { exportState: () => [] }, tiles: { exportState: () => [] },
    occupancy: { exportState: () => [] }, terraform: { soil: 0 }, getUnlock: () => 0, sky: { hour: 9, day: 1 }, weather: { name: 'sunny' } });
  const data = save.serialize(); assert.equal(data.version, SAVE_VERSION); assert.equal(SAVE_VERSION, 14);
  assert.equal(data.savedAt, new Date(epoch).toISOString()); assert.equal(Object.hasOwn(data, 'offsetMs'), false);
});


test('debug gieo miễn phí/có phí chặn giống tải mô hình lỗi hoặc đang tải trước khi sửa state', () => {
  const w = fixture(); w.run('hoe', null, { size: 5 });
  const before = w.farm.exportState();
  w.plantAssets.failed = () => true;
  for (const free of [false, true]) {
    assert.throws(() => w.run('sow', null, { size: 5, free }), /Chưa có mô hình cho giống này/);
    assert.deepEqual(w.farm.exportState(), before);
  }
  let requests = 0; w.plantAssets.failed = () => false; w.plantAssets.get = () => undefined;
  w.plantAssets.ensure = () => { requests++; return Promise.resolve(null); };
  assert.throws(() => w.run('sow', null, { size: 5, free: true }), /Đang tải mô hình/);
  assert.equal(requests, 1); assert.deepEqual(w.farm.exportState(), before);
});
