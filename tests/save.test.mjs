import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlant } from '../src/systems/farming/data.ts';
import { itemCoins } from '../src/systems/progression/levels.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { SAVE_VERSION, migrateSave } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { treeStage } from '../src/systems/farming/perennials.ts';
import { DEFAULT_ASSET_IDS } from '../src/systems/farming/availability.ts';
import { QUEST_DURATION_MS } from '../src/systems/quests/data.ts';

const epoch = 1_800_000_000_000;
const cai = getPlant('cai_ngot'), cuc = getPlant('cuc_suong');
const caiMs = cai.growthSeconds * 1000, cucMs = cuc.cycleSeconds * 1000;
const copy = value => JSON.parse(JSON.stringify(value));
// T-028 adds empty fields; T-031 upgrades/repairs quests in legacy snapshots.
const upgradedFarm = (farm, now) => ({ ...farm, version: 8, wildTrees: null, treeStorage: [],
  quests: FarmState.importState(farm, { now }).exportState().quests, guide: { step: FarmState.importState(farm, { now }).level >= 3 ? 8 : 0, progress: [] } });
const upgradedSave = (save, now) => ({ ...save, version: 15, farm: upgradedFarm(save.farm, now) });
const v2 = () => ({
  version: 2, terrain: { heights: [1, 2] }, ponds: [{ cells: [8] }], tiles: [11, 4, 12, 2],
  objects: [{ id: 'test' }], soil: 42, unlock: 2, hour: 21, day: 7, weather: 'rain',
  farmName: 'Vườn nhà', systems: { player: { x: 9 } },
});

function world() {
  let farm = new FarmState(epoch), tileList = [], now = epoch;
  const writes = [];
  const w = {
    td: { NX: 20, NY: 20, exportEdits: () => ({}), importEdits: d => writes.push(['terrain', d]) },
    ponds: { exportState: () => [], importState: d => writes.push(['ponds', d]) },
    tiles: {
      exportState: () => tileList.slice(), importState: d => { tileList = d.slice(); },
      syncFarm: (f, time) => {
        tileList = [];
        for (const id of f.tileIds()) {
          const crop = f.getTile(id).crop ?? f.getTile(id).perennial ?? f.getTile(id).animal;
          tileList.push(id, crop ? (crop.wetUntil > time ? 4 : 3) : 1);
        }
      },
      refreshG: () => {},
    },
    occupancy: { exportState: () => [], importState: d => writes.push(['objects', d]) },
    terraform: { soil: 0 },
    sky: { hour: 9, day: 1, state: {}, setHour: value => writes.push(['hour', value]) },
    weather: { name: 'sunny', set: value => writes.push(['weather', value]) },
    getUnlock: () => 0, setUnlock: value => writes.push(['unlock', value]),
    getFarm: () => farm, setFarm: value => { farm = value; }, now: () => now,
  };
  return { w, writes, get farm() { return farm; }, setNow: value => { now = value; } };
}

const beforeT022 = JSON.parse(readFileSync(new URL('fixtures/save_v11_before_T022.json', import.meta.url), 'utf8'));
const oldPlants = JSON.parse(readFileSync(new URL('fixtures/plants_before_T017.json', import.meta.url), 'utf8'));

test('T-031: tải save khi đồng hồ lùi trước epoch, giữ farm và kẹp mốc nhiệm vụ cũ về epoch', () => {
  const source = world();
  source.farm.wallet.add({ diamonds: 17, medals: 9 }); source.farm.inventory.add('rau', 23);
  source.farm.setTilled(11); source.farm.plantAt(11, 'cai_ngot', epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize()), original = copy(raw);
  const now = epoch - 60_000;
  assert.deepEqual(FarmState.importState(raw.farm, { now }).exportState(), raw.farm);
  const target = world(); target.setNow(now);
  assert.deepEqual(createSaveGame(target.w).load(raw).farm, raw.farm);
  assert.deepEqual(target.farm.exportState(), raw.farm);
  assert.deepEqual(raw, original);
  const legacy = copy(raw); legacy.version = 12;
  delete legacy.farm.quests.nextFreeChangeAt; delete legacy.farm.quests.changedAt;
  for (const card of legacy.farm.quests.active) { delete card.startedAt; delete card.expiresAt; }
  const migrated = migrateSave(legacy, now);
  assert.deepEqual(migrated.farm, { ...raw.farm, guide: { step: 0, progress: [] } });
  assert.equal(migrated.farm.quests.changedAt, epoch);
  assert.ok(migrated.farm.quests.active.every(card => card.startedAt === epoch));
});

test('T-031: save v12 thay nhiệm vụ con vật/quả bất khả, giữ tiến độ khác, tài sản và migration lặp', () => {
  const source = world();
  source.farm.wallet.add({ diamonds: 17, medals: 9 }); source.farm.inventory.add('rau', 23);
  source.farm.setTilled(11); source.farm.plantAt(11, 'cai_ngot', epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize()); raw.version = 12;
  raw.farm.quests = { seed: 123, nextId: 4, active: [
    { id: 1, tier: 0, goals: [{ itemId: 'cai_ngot', target: 3, done: 2 }] },
    { id: 2, tier: 0, goals: [{ itemId: 'vit_co', target: 3, done: 1 }] },
    { id: 3, tier: 3, goals: [{ itemId: 'oi_mat', target: 16, done: 2 }] },
  ] };
  const original = copy(raw), target = world(); target.setNow(epoch + 60000);
  // A deliberately restricted manifest proves SaveGame forwards actual IDs,
  // instead of using the default catalog behind the migration's back.
  target.w.plantAssets = { assetIds: () => ['cai_ngot'] };
  const save = createSaveGame(target.w), loaded = save.load(raw);
  assert.equal(loaded.version, SAVE_VERSION); assert.equal(SAVE_VERSION, 15);
  const quests = target.farm.exportState().quests;
  assert.deepEqual(quests.active[0], { ...original.farm.quests.active[0],
    startedAt: target.w.now(), expiresAt: target.w.now() + QUEST_DURATION_MS });
  assert.deepEqual(quests.active.slice(1).map(q => q.id), [4, 5]);
  for (const q of quests.active.slice(1)) {
    assert.deepEqual(q.goals.map(g => g.itemId), ['cai_ngot']);
    assert.ok(q.goals.every(g => g.done === 0));
  }
  const { quests: ignoredOld, ...oldFarm } = original.farm;
  const { quests: ignoredNew, ...newFarm } = target.farm.exportState();
  assert.deepEqual(newFarm, { ...oldFarm, guide: { step: 0, progress: [] } });
  assert.deepEqual(raw, original, 'migration không sửa input');
  assert.deepEqual(migrateSave(copy(loaded), target.w.now(), ['cai_ngot']), loaded);
  const second = world(); second.setNow(target.w.now()); second.w.plantAssets = target.w.plantAssets;
  createSaveGame(second.w).load(copy(save.serialize()));
  assert.deepEqual(second.farm.exportState(), target.farm.exportState());
  // With the real full manifest, known animal goals are still excluded.
  const full = migrateSave(raw, epoch + 60000, DEFAULT_ASSET_IDS);
  assert.ok(full.farm.quests.active.every(q => q.goals.every(g => DEFAULT_ASSET_IDS.includes(g.itemId))));
  const broken = copy(raw); broken.farm.quests.active[1].goals[0].itemId = 'unknown';
  const untouched = world();
  assert.throws(() => createSaveGame(untouched.w).load(broken));
  assert.deepEqual(untouched.writes, []);
});

test('T-027 fixture save trước task: 4 cây cũ giữ mốc/vụ, không tự thưởng; thu thưởng mới đúng một lần', () => {
  // This committed pre-T-026 fixture also predates T-027; its four trees used
  // the original prices/rewards. Reuse the real snapshot without rewriting it.
  const raw = JSON.parse(readFileSync(new URL('fixtures/save_v11_before_T026.json', import.meta.url), 'utf8'));
  const original = copy(raw), target = world();
  target.setNow(Date.parse(raw.savedAt));
  const save = createSaveGame(target.w);
  assert.equal(SAVE_VERSION, 15);
  assert.deepEqual(save.load(raw), upgradedSave(original, target.w.now()));
  assert.deepEqual(target.farm.exportState(), upgradedFarm(raw.farm, target.w.now()));
  const second = world(); second.setNow(Date.parse(raw.savedAt));
  createSaveGame(second.w).load(copy(save.serialize()));
  assert.deepEqual(second.farm.exportState(), upgradedFarm(raw.farm, target.w.now()));
  const harvestedAt = new Map();
  for (const [id, tile] of Object.entries(raw.farm.tiles)) {
    if (!tile.perennial || getPlant(tile.perennial.plantId).kind !== 'tree') continue;
    const p = tile.perennial, def = getPlant(p.plantId);
    let season = Math.floor((p.updatedAt - raw.farm.epoch) / SEASON_MS);
    while (season <= Math.floor((p.plantedAt - raw.farm.epoch) / SEASON_MS)
      || season <= p.lastHarvestedSeason || !def.seasons.includes(season % 4)) season++;
    const now = raw.farm.epoch + season * SEASON_MS;
    harvestedAt.set(+id, now);
    const before = second.farm.exportState();
    assert.equal(second.farm.harvestAt(+id, now - 1).ok, false);
    assert.deepEqual(second.farm.exportState(), before);
    assert.equal(treeStage(second.farm.getTile(+id).perennial, now, raw.farm.epoch), 3);
    const result = second.farm.harvestAt(+id, now);
    assert.equal(result.ok, true);
    assert.equal(result.reward.coins, itemCoins(def.reward.coins, raw.farm.itemLevels[def.id] ?? 0));
    assert.equal(result.reward.xp, def.reward.xp);
    assert.equal(result.reward.resource.qty + result.reward.resource.lost, def.reward.resource.qty);
    assert.equal(second.farm.harvestAt(+id, now).ok, false);
    assert.equal(second.farm.getTile(+id).perennial.plantedAt, p.plantedAt);
    assert.equal(treeStage(second.farm.getTile(+id).perennial, now, raw.farm.epoch), 2);
  }
  assert.equal(harvestedAt.size, 4);
  const third = world();
  second.setNow(Math.max(Date.parse(raw.savedAt), ...harvestedAt.values()));
  third.setNow(second.w.now());
  createSaveGame(third.w).load(copy(createSaveGame(second.w).serialize()));
  assert.deepEqual(third.farm.exportState(), second.farm.exportState());
  for (const [id, now] of harvestedAt) assert.equal(third.farm.harvestAt(id, now).ok, false);
  assert.deepEqual(raw, original);
});

test('T-026: save trước task có đủ 186 cây/hoa và 4 cây quả tải/round-trip nguyên vẹn, không tự cộng thưởng', () => {
  const raw = JSON.parse(readFileSync(new URL('fixtures/save_v11_before_T026.json', import.meta.url), 'utf8'));
  const original = copy(raw), target = world();
  target.setNow(Date.parse(raw.savedAt));
  const save = createSaveGame(target.w);
  assert.equal(SAVE_VERSION, 15);
  assert.deepEqual(save.load(raw), upgradedSave(original, target.w.now()));
  assert.deepEqual(raw, original);
  assert.equal(Object.keys(target.farm.exportState().tiles).length, 190);
  assert.deepEqual(target.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
  const next = save.serialize(), second = world();
  assert.equal(next.version, 15); assert.equal(next.farm.version, 8);
  createSaveGame(second.w).load(copy(next));
  assert.deepEqual(second.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
  let checked = 0;
  for (const [id, tile] of Object.entries(raw.farm.tiles)) {
    const state = tile.crop ?? tile.perennial, def = getPlant(state.cropId ?? state.plantId);
    if (def.kind === 'tree') continue;
    checked++;
    const duration = (def.growthSeconds ?? def.cycleSeconds) * 1000;
    assert.equal(second.farm.growthAt(+id, state.updatedAt), 0.25, def.id);
    let ripeAt, wetMs = 0;
    if (tile.crop) {
      const remaining = duration - state.growthMs, budget = state.wetUntil - state.updatedAt;
      ripeAt = state.updatedAt + (remaining <= budget * 2 ? Math.ceil(remaining / 2) : remaining - budget);
    } else {
      ripeAt = state.cycleStartedAt + duration;
      wetMs = Math.max(0, Math.min(ripeAt, state.wetUntil) - state.updatedAt);
    }
    assert.equal(second.farm.harvestAt(+id, ripeAt - 1).ok, false, def.id);
    // T-055: kho đầy thì chặn thu; test này chỉ xét round-trip nên dọn chỗ trước mỗi lần thu.
    second.farm.inventory.spend(def.reward.resource.type, second.farm.inventory.get(def.reward.resource.type));
    const result = second.farm.harvestAt(+id, ripeAt);
    assert.equal(result.ok, true, def.id);
    assert.equal(result.reward.coins, Math.floor(def.reward.coins * (1 + wetMs / duration)), def.id);
    assert.equal(result.reward.xp, def.reward.xp, def.id);
    assert.equal(result.reward.resource.qty + result.reward.resource.lost, def.reward.resource.qty, def.id);
    assert.equal(second.farm.harvestAt(+id, ripeAt).ok, false, def.id);
    if (tile.perennial) assert.equal(second.farm.getTile(+id).perennial.plantId, def.id);
  }
  assert.equal(checked, 186);
});

test('fixture v11 trước T-022 tải qua SaveGame không đổi schema/cây/ví/kho/tiến độ/nhiệm vụ', () => {
  const raw = copy(beforeT022), original = copy(raw), target = world();
  target.setNow(Date.parse(raw.savedAt));
  const save = createSaveGame(target.w), loaded = save.load(raw);
  assert.equal(SAVE_VERSION, 15);
  assert.deepEqual(loaded, upgradedSave(original, target.w.now()));
  assert.deepEqual(raw, original);
  assert.deepEqual(target.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
  assert.equal(Object.keys(target.farm.exportState().tiles).length, 16);
  assert.deepEqual(save.serialize().farm, upgradedFarm(original.farm, target.w.now()));
  const second = world();
  createSaveGame(second.w).load(copy(save.serialize()));
  assert.deepEqual(second.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
});

test('fixture trước T-022: cả 12 cây/hoa dùng thời gian và thưởng mới, thu một lần, hoa còn gốc', () => {
  let checked = 0;
  for (const [id, tile] of Object.entries(beforeT022.farm.tiles)) {
    const state = tile.crop ?? tile.perennial, def = getPlant(state.cropId ?? state.plantId);
    if (def.kind === 'tree') continue;
    checked++;
    const target = world();
    createSaveGame(target.w).load(copy(beforeT022));
    const duration = (def.growthSeconds ?? def.cycleSeconds) * 1000;
    let ripeAt, wetMs = 0;
    if (tile.crop) {
      assert.equal(target.farm.growthAt(+id, state.updatedAt), state.growthMs / duration);
      const remaining = duration - state.growthMs, wetBudget = state.wetUntil - state.updatedAt;
      ripeAt = state.updatedAt + (remaining <= wetBudget * 2 ? Math.ceil(remaining / 2) : remaining - wetBudget);
    } else {
      assert.equal(target.farm.growthAt(+id, state.updatedAt), (state.updatedAt - state.cycleStartedAt) / duration);
      ripeAt = state.cycleStartedAt + duration;
      wetMs = Math.max(0, Math.min(ripeAt, state.wetUntil) - state.updatedAt);
    }
    const unchanged = target.farm.exportState();
    assert.equal(target.farm.harvestAt(+id, ripeAt - 1).ok, false, def.id);
    assert.deepEqual(target.farm.exportState(), unchanged);
    const result = target.farm.harvestAt(+id, ripeAt);
    assert.equal(result.ok, true, def.id);
    const base = itemCoins(def.reward.coins, beforeT022.farm.itemLevels[def.id]);
    assert.equal(result.reward.coins, Math.floor(base * (1 + wetMs / duration)), def.id);
    assert.equal(result.reward.xp, def.reward.xp, def.id);
    assert.deepEqual(result.reward.resource, { ...def.reward.resource, lost: 0 });
    assert.equal(target.farm.harvestAt(+id, ripeAt).ok, false);
    if (tile.crop) assert.equal(target.farm.getTile(+id).crop, null);
    else assert.equal(target.farm.getTile(+id).perennial.plantId, def.id);
  }
  assert.equal(checked, 12);
});

test('Bí đỏ save cũ có checkpoint vượt thời gian mới vẫn tải, giữ tiến độ, nhận thưởng mới đúng một lần', () => {
  const old = oldPlants.find(p => p.id === 'bi_do'), current = getPlant(old.id);
  for (const growthMs of [current.growthSeconds * 1000 + 1, old.growthSeconds * 1000 - 1, old.growthSeconds * 1000]) {
    const raw = copy(beforeT022), crop = raw.farm.tiles[7].crop;
    // Valid dry checkpoints under the pre-T-022 120-minute definition.
    crop.growthMs = growthMs;
    crop.updatedAt = crop.plantedAt + growthMs;
    crop.wetUntil = crop.updatedAt;
    const original = copy(raw), target = world();
    target.setNow(crop.updatedAt);
    const save = createSaveGame(target.w);
    assert.deepEqual(save.load(raw), upgradedSave(original, target.w.now()));
    assert.deepEqual(target.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
    assert.deepEqual(raw, original);
    const second = world();
    createSaveGame(second.w).load(copy(save.serialize()));
    assert.deepEqual(second.farm.exportState(), upgradedFarm(original.farm, target.w.now()));
    assert.equal(second.farm.growthAt(7, crop.updatedAt), 1);
    const result = second.farm.harvestAt(7, crop.updatedAt);
    assert.equal(result.reward.coins, itemCoins(current.reward.coins, original.farm.itemLevels.bi_do));
    assert.equal(result.reward.xp, current.reward.xp);
    assert.equal(result.reward.resource.qty, current.reward.resource.qty);
    assert.equal(second.farm.harvestAt(7, crop.updatedAt).ok, false);
  }
});

test('tương thích checkpoint Bí đỏ vẫn từ chối vượt trần cũ, vượt thời gian thực hoặc cây khác vượt trần', () => {
  for (const [id, growthMs, elapsedMs] of [[7, 7_200_001, 7_200_001], [7, 4_000_000, 1], [0, caiMs + 1, caiMs + 1]]) {
    const raw = copy(beforeT022), crop = raw.farm.tiles[id].crop;
    crop.growthMs = growthMs;
    crop.updatedAt = crop.plantedAt + elapsedMs;
    crop.wetUntil = crop.updatedAt;
    const target = world(), original = target.farm.exportState();
    assert.throws(() => createSaveGame(target.w).load(raw));
    assert.deepEqual(target.writes, []);
    assert.deepEqual(target.farm.exportState(), original);
  }
});

test('T-024: save có ví giữ nguyên xu khi tải và lưu lại, kể cả 0 hoặc dưới vốn mới', () => {
  for (const [version, farmVersion] of [[3, 1], [11, 7]]) {
    for (const coins of [0, 137, 200, 450, 12345]) {
      const raw = copy(createSaveGame(world().w).serialize());
      raw.version = version;
      raw.farm.version = farmVersion;
      raw.farm.wallet = { coins, diamonds: 8, medals: 4 };
      if (farmVersion === 1) {
        for (const key of ['market', 'quests', 'gridWidth', 'buildings', 'processing']) delete raw.farm[key];
      }
      const before = copy(raw), target = world();
      assert.equal(target.farm.wallet.get('coins'), 450);
      const save = createSaveGame(target.w);
      save.load(raw);
      assert.deepEqual(target.farm.wallet.exportState(), before.farm.wallet);
      const serialized = copy(save.serialize());
      assert.equal(serialized.version, 15);
      assert.equal(serialized.farm.version, 8);
      assert.deepEqual(serialized.farm.wallet, before.farm.wallet);
      const second = world();
      createSaveGame(second.w).load(serialized);
      assert.deepEqual(second.farm.wallet.exportState(), before.farm.wallet);
      assert.deepEqual(raw, before);
    }
  }
});

test('migration v2 → bản hiện tại giữ bản đồ, vật, mở vùng, đất cuốc và mức chuyển đổi cũ 200 xu', () => {
  const raw = v2(), before = copy(raw);
  const data = migrateSave(raw, epoch);
  assert.equal(SAVE_VERSION, 15);
  assert.equal(data.version, SAVE_VERSION);
  assert.equal(data.farm.version, 8);
  assert.equal(data.farm.epoch, epoch);
  assert.deepEqual(data.tiles, [11, 1, 12, 1]);
  const farm = FarmState.importState(data.farm);
  assert.equal(farm.wallet.get('coins'), 200);
  assert.deepEqual(farm.getTile(11), { tilled: true, crop: null });
  for (const field of ['terrain', 'ponds', 'objects', 'soil', 'unlock', 'hour', 'day', 'weather', 'farmName', 'systems']) {
    assert.deepEqual(data[field], raw[field]);
  }
  assert.deepEqual(raw, before);
});

test('bản preview không version và v1 vẫn nạp, migration lặp không đổi epoch hay xu', () => {
  for (const version of [undefined, 1]) {
    const raw = { version, terrain: { heights: [7] }, soil: 3 };
    const migrated = migrateSave(raw, epoch);
    assert.equal(migrated.version, SAVE_VERSION);
    assert.deepEqual(migrated.terrain, raw.terrain);
    assert.equal(migrated.soil, 3);
    assert.deepEqual(migrated.tiles, []);
    assert.deepEqual(migrateSave(copy(migrated), epoch + 99_000), migrated);
  }
  assert.deepEqual(migrateSave({ version: 2, terrain: {} }, epoch).tiles, []);
});

test('SaveGame v12 round-trip giữ ví/kho/XP/mùa/ẩm, cây lớn offline rồi thu đúng một lần', () => {
  const source = world();
  source.farm.wallet.add({ diamonds: 8, medals: 4 });
  source.farm.inventory.add('rau', 7);
  source.farm.setTilled(11);
  source.farm.plantAt(11, 'cai_ngot', epoch);
  source.farm.waterAt(11, epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const serialized = copy(createSaveGame(source.w).serialize({ farmName: 'Nhà mình' }));
  assert.equal(serialized.version, SAVE_VERSION);
  assert.equal(serialized.farm.version, 8);
  const target = world();
  target.setNow(epoch + (caiMs / 2));
  const save = createSaveGame(target.w);
  const loaded = save.load(serialized);
  assert.equal(loaded.farmName, 'Nhà mình');
  assert.deepEqual(target.farm.exportState(), source.farm.exportState());
  assert.deepEqual(target.w.tiles.exportState(), [11, 4]);
  assert.equal(target.farm.growthAt(11, epoch + (caiMs / 2)), 1);
  const result = target.farm.harvestAt(11, epoch + (caiMs / 2));
  assert.equal(result.ok, true);
  assert.equal(result.reward.coins, cai.reward.coins);
  assert.equal(target.farm.wallet.get('coins'), 450 - cai.seedCost + cai.reward.coins);
  assert.equal(target.farm.inventory.get('rau'), 7 + cai.reward.resource.qty);
  assert.equal(target.farm.xp, cai.reward.xp);
  assert.equal(target.farm.harvestAt(11, epoch + (caiMs / 2)).ok, false);
});

test('SaveGame nạp v2 giữ đủ thứ tự địa hình/nước/đồ và tiếp tục gieo được', () => {
  const target = world();
  createSaveGame(target.w).load(v2());
  assert.deepEqual(target.writes.slice(0, 4).map(([kind]) => kind), ['terrain', 'ponds', 'unlock', 'objects']);
  assert.equal(target.w.terraform.soil, 42);
  assert.equal(target.w.sky.state.day, undefined); // Giờ cũ được bỏ qua.
  assert.deepEqual(target.w.tiles.exportState(), [11, 1, 12, 1]);
  assert.equal(target.farm.plantAt(11, 'cai_ngot', epoch).ok, true);
});

test('save hỏng/version lạ/ô ngoài map bị từ chối trước khi sửa world hay reset farm', () => {
  const valid = migrateSave(v2(), epoch);
  const invalid = [
    { ...valid, version: 4, farm: { ...valid.farm, version: 1 } },
    { ...valid, version: 5, farm: { ...valid.farm, version: 2 } },
    null, [], { ...valid, version: SAVE_VERSION + 1 }, { ...valid, version: -1 },
    { ...valid, farm: { ...valid.farm, version: 9 } }, { ...valid, farm: undefined },
    { ...valid, tiles: [11] }, { ...valid, tiles: [11, 5] }, { ...valid, tiles: [] },
    { ...valid, tiles: [11, 1, 11, 1] },
    { ...v2(), tiles: [400, 1] },
  ];
  const target = world(), before = target.farm.exportState();
  const save = createSaveGame(target.w);
  for (const raw of invalid) {
    assert.throws(() => save.load(raw));
    assert.deepEqual(target.farm.exportState(), before);
    assert.deepEqual(target.writes, []);
  }
});

test('cùng khóa localStorage cũ: lưu và nạp được qua hai phiên, JSON lỗi không bị ghi đè', () => {
  const store = new Map();
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = {
    setItem: (key, value) => store.set(key, value), getItem: key => store.get(key) ?? null,
  };
  try {
    store.set('myfarm_save', JSON.stringify(v2()));
    const first = world(), a = createSaveGame(first.w);
    assert.equal(a.fromLocal().version, SAVE_VERSION);
    first.farm.plantAt(11, 'cai_ngot', epoch);
    first.w.tiles.syncFarm(first.farm, epoch);
    a.toLocal();
    const second = world();
    second.setNow(epoch + caiMs);
    assert.equal(createSaveGame(second.w).fromLocal().version, SAVE_VERSION);
    assert.equal(second.farm.growthAt(11, epoch + caiMs), 1);
    store.set('myfarm_save', '{bad');
    assert.throws(() => a.fromLocal());
    assert.equal(store.get('myfarm_save'), '{bad');
  } finally { globalThis.localStorage = oldStorage; }
});


test('v3/FarmState v1 → bản hiện tại/v8 giữ nguyên toàn bộ tiến độ, ví và mốc mùa cũ', () => {
  const source = world();
  source.farm.setTilled(11);
  source.farm.plantAt(11, 'cai_ngot', epoch);
  source.farm.waterAt(11, epoch + 1000);
  source.farm.wallet.add({ diamonds: 17, medals: 5 });
  source.farm.inventory.setCapacity('rau', 250);
  source.farm.inventory.add('rau', 140);
  source.w.tiles.syncFarm(source.farm, epoch + 1000);
  const legacy = copy(createSaveGame(source.w).serialize({ farmName: 'Vườn cũ' }));
  legacy.version = 3;
  legacy.farm.version = 1; delete legacy.farm.market; delete legacy.farm.quests; delete legacy.farm.gridWidth;
  const before = copy(legacy);
  const target = world();
  target.setNow(epoch + caiMs);
  const data = createSaveGame(target.w).load(legacy);
  assert.equal(data.version, SAVE_VERSION);
  assert.equal(data.farm.version, 8);
  assert.equal(data.farmName, 'Vườn cũ');
  const expected = FarmState.importState(legacy.farm, { now: target.w.now() }).exportState();
  expected.inventory.capacities.mang = 250; expected.guide = { step: target.farm.level >= 3 ? 8 : 0, progress: [] };
  assert.deepEqual(target.farm.exportState(), expected);
  assert.equal(target.farm.growthAt(11, epoch + caiMs), 1);
  assert.deepEqual(legacy, before);
  assert.deepEqual(migrateSave(copy(data), epoch + 999_000), data);
});

test('save v11 cây/hoa không cuốc: round-trip, offline, thu lặp, không mất cây', () => {
  const source = world();
  source.farm.plantAt(11, 'oi_mat', epoch);
  source.farm.plantAt(12, 'cuc_suong', epoch);
  source.farm.waterAt(12, epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize());
  const target = world();
  target.setNow(epoch + 17 * 60_000);
  const save = createSaveGame(target.w);
  save.load(raw);
  assert.deepEqual(target.farm.exportState(), raw.farm);
  assert.equal(target.farm.harvestAt(11, epoch + 17 * 60_000).ok, true);
  assert.equal(target.farm.harvestAt(12, epoch + 17 * 60_000).reward.coins, 2 * cuc.reward.coins);
  assert.equal(target.farm.harvestAt(11, epoch + 17 * 60_000).ok, false);
  assert.equal(target.farm.harvestAt(12, epoch + 17 * 60_000).ok, false);
  target.w.tiles.syncFarm(target.farm, epoch + 17 * 60_000);
  const next = copy(save.serialize());
  const third = world();
  third.setNow(epoch + 17 * 60_000 + cucMs);
  createSaveGame(third.w).load(next);
  assert.equal(third.farm.harvestAt(12, epoch + 17 * 60_000 + cucMs).ok, true);
  assert.equal(third.farm.getTile(11).perennial.plantId, 'oi_mat');
  assert.throws(() => migrateSave({ ...raw, tiles: [11, 3] }, epoch));
  const outOfMap = copy(raw);
  outOfMap.tiles = [400, 3, 12, 4];
  outOfMap.farm.tiles[400] = outOfMap.farm.tiles[11];
  delete outOfMap.farm.tiles[11];
  const untouched = world();
  assert.throws(() => createSaveGame(untouched.w).load(outOfMap));
  assert.deepEqual(untouched.writes, []);
});

test('v4/FarmState v2 thật → bản hiện tại/v8 giữ cây/hoa/tiến độ/world; v4+ từ chối snapshot v1', () => {
  const source = world();
  source.farm.plantAt(11, 'oi_mat', epoch);
  source.farm.plantAt(12, 'cuc_suong', epoch);
  source.farm.waterAt(12, epoch);
  source.farm.wallet.add({ diamonds: 9, medals: 3 });
  source.farm.inventory.add('rau', 12);
  source.w.tiles.syncFarm(source.farm, epoch);
  const legacy = copy(createSaveGame(source.w).serialize());
  legacy.version = 4; legacy.farm.version = 2; delete legacy.farm.market; delete legacy.farm.quests; delete legacy.farm.gridWidth;
  const before = copy(legacy), target = world();
  target.setNow(epoch + 17 * 60_000);
  const loaded = createSaveGame(target.w).load(legacy);
  assert.equal(loaded.version, SAVE_VERSION);
  assert.equal(loaded.farm.version, 8);
  const expected = FarmState.importState(legacy.farm, { now: target.w.now() }).exportState();
  assert.deepEqual(target.farm.exportState(), expected);
  assert.deepEqual(legacy, before);
  assert.equal(target.farm.harvestAt(11, epoch + 17 * 60_000).ok, true);
  for (const version of [4, 5]) {
    const bad = copy(legacy); bad.version = version; bad.farm.version = 1;
    const untouched = world();
    assert.throws(() => createSaveGame(untouched.w).load(bad));
    assert.deepEqual(untouched.writes, []);
  }
  const bad = copy(legacy); bad.version = 5;
  assert.throws(() => migrateSave(bad, epoch)); // v5 requires the animal-capable snapshot.
});

test('v12 lưu vật nuôi cùng cây/hoa, offline hết ăn, tiếp tục chu kỳ qua SaveGame', () => {
  const source = world();
  source.farm.wallet.add({ coins: 300 });
  const unlocked = source.farm.exportState(); unlocked.xp = 100;
  source.w.setFarm(FarmState.importState(unlocked));
  assert.equal(source.farm.buyAnimalAt(11, 'ga_mo', epoch).ok, true);
  source.farm.plantAt(12, 'oi_mat', epoch);
  source.farm.plantAt(13, 'cuc_suong', epoch);
  source.farm.inventory.add('ngu_coc', 1);
  source.farm.feedAt(11, epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize());
  assert.equal(raw.version, SAVE_VERSION);
  assert.equal(raw.farm.version, 8);
  const target = world(), later = epoch + 86400000;
  target.setNow(later);
  createSaveGame(target.w).load(raw);
  assert.deepEqual(target.farm.exportState(), raw.farm);
  assert.equal(target.farm.growthAt(11, later), 0.5);
  assert.equal(target.farm.harvestAt(11, later).ok, false);
  target.farm.inventory.add('ngu_coc', 1);
  target.farm.feedAt(11, later);
  assert.equal(target.farm.harvestAt(11, later + 60000).ok, true);
  assert.equal(target.farm.getTile(11).animal.animalId, 'ga_mo');
  const broken = copy(raw); broken.farm.tiles[11].animal.feedMs = -1;
  const untouched = world();
  assert.throws(() => createSaveGame(untouched.w).load(broken));
  assert.deepEqual(untouched.writes, []);
});

test('v5/FarmState v3 thật → bản hiện tại/v8: giữ toàn bộ tiến độ và vùng cũ, thêm chợ đầy sức mua', () => {
  const source = world();
  source.farm.inventory.setCapacity('rau', 250);
  source.farm.inventory.add('rau', 140);
  source.farm.wallet.add({ diamonds: 27, medals: 4, coins: 100 });
  source.farm.plantAt(11, 'oi_mat', epoch);
  source.farm.plantAt(12, 'cuc_suong', epoch);
  source.farm.buyAnimalAt(13, 'vit_co', epoch);
  source.farm.feedAt(13, epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const legacy = copy(createSaveGame(source.w).serialize());
  legacy.version = 5; legacy.farm.version = 3; delete legacy.farm.market; delete legacy.farm.quests; delete legacy.farm.gridWidth;
  legacy.unlock = 2;
  const before = copy(legacy), target = world();
  const data = createSaveGame(target.w).load(legacy);
  assert.equal(data.version, SAVE_VERSION);
  assert.equal(data.farm.version, 8);
  assert.equal(data.unlock, 2);
  assert.deepEqual(target.writes.find(([key]) => key === 'unlock'), ['unlock', 2]);
  const expected = source.farm.exportState();
  expected.inventory.capacities.mang = 250;
  assert.deepEqual(target.farm.exportState(), expected);
  assert.equal(target.farm.marketStatus('vuon_rau', epoch).lots, 4);
  assert.deepEqual(legacy, before);
  assert.deepEqual(migrateSave(copy(data), epoch + 86400000), data);
});

test('v11 chợ nâng cấp: lưu giá/kho/sức mua dở, hồi offline và vùng mở không bị reset', () => {
  const source = world();
  source.farm.inventory.add('rau', 100);
  source.farm.upgradeStall('vuon_rau', epoch);
  source.farm.sellAtMarket('vuon_rau', 'rau', true, epoch + 50000);
  let unlock = 2;
  source.w.getUnlock = () => unlock;
  const raw = copy(createSaveGame(source.w).serialize());
  assert.equal(raw.farm.market.vuon_rau.level, 2);
  assert.equal(raw.farm.market.vuon_rau.recoveredMs, 50000);
  const target = world();
  target.w.getUnlock = () => unlock;
  target.w.setUnlock = value => { unlock = value; };
  target.setNow(epoch + 100000);
  const save = createSaveGame(target.w);
  save.load(raw);
  const expected = source.farm.exportState();
  assert.deepEqual(target.farm.exportState(), expected);
  assert.equal(target.farm.marketStatus('vuon_rau', epoch + 100000).lots, 1);
  assert.equal(target.farm.inventory.capacity('rau'), 150);
  assert.equal(target.farm.sellAtMarket('vuon_rau', 'rau', false, epoch + 100000).reward.diamonds, 6);
  const next = copy(save.serialize()), third = world();
  createSaveGame(third.w).load(next);
  assert.equal(next.unlock, 2);
  assert.deepEqual(third.farm.exportState(), target.farm.exportState());
});

test('v11 từ chối chợ hỏng/snapshot cũ và mức mở vùng hỏng trước khi sửa world', () => {
  const source = world(), valid = copy(createSaveGame(source.w).serialize());
  for (const mutate of [
    s => { s.farm.version = 3; }, s => { delete s.farm.market; },
    s => { s.farm.market.vuon_rau.lots = 99; }, s => { s.unlock = -1; },
    s => { s.unlock = 1.5; }, s => { s.unlock = '2'; },
  ]) {
    const bad = copy(valid), target = world(), before = target.farm.exportState();
    mutate(bad);
    assert.throws(() => createSaveGame(target.w).load(bad));
    assert.deepEqual(target.writes, []);
    assert.deepEqual(target.farm.exportState(), before);
  }
  // Earlier debug saves may have a threshold larger than this map; keep it verbatim.
  const legacy = v2(); legacy.unlock = 99;
  assert.equal(migrateSave(legacy, epoch).unlock, 99);
});

test('v6/FarmState v4 thật → bản hiện tại/v8 giữ chợ nâng cấp, kho, tiền, XP, cây/con/vùng; thêm nhiệm vụ', () => {
  const source = world();
  source.farm.wallet.add({ coins: 500, diamonds: 80, medals: 9 });
  source.farm.inventory.add('rau', 100);
  source.farm.upgradeStall('vuon_rau', epoch);
  source.farm.sellAtMarket('vuon_rau', 'rau', true, epoch + 50000);
  source.farm.plantAt(11, 'oi_mat', epoch);
  source.farm.plantAt(12, 'cuc_suong', epoch);
  source.farm.buyAnimalAt(13, 'vit_co', epoch);
  source.farm.feedAt(13, epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  const legacy = copy(createSaveGame(source.w).serialize());
  legacy.version = 6; legacy.farm.version = 4;
  delete legacy.farm.quests; delete legacy.farm.gridWidth;
  legacy.unlock = 3;
  delete legacy.farm.market.huong_hoa; // A missing known stall gets its default state.
  const before = copy(legacy), target = world();
  const migrated = createSaveGame(target.w).load(legacy);
  assert.equal(migrated.version, SAVE_VERSION); assert.equal(migrated.farm.version, 8);
  assert.equal(migrated.unlock, 3);
  assert.deepEqual(target.farm.exportState(), source.farm.exportState());
  assert.equal(target.farm.questList().length, 3);
  assert.equal(target.farm.marketStatus('vuon_rau', epoch + 100000).lots, 1);
  assert.deepEqual(migrateSave(migrated, epoch + 99999999), migrated);
  assert.deepEqual(legacy, before);
});

test('v11 giữ tiến độ/seed nhiệm vụ, vòi tưới, vùng 3×3 offline và dỡ vòi sau tải', () => {
  const source = world(); source.farm.setGridWidth(20);
  source.farm.wallet.add({ medals: 4 });
  source.farm.placeSprinklerAt(42, epoch);
  source.farm.setTilled(41); source.farm.plantAt(41, 'cai_ngot', epoch);
  source.farm.plantAt(43, 'cuc_suong', epoch);
  const s = source.farm.exportState();
  s.quests.active[0] = { id: 1, tier: 0, goals: [{ itemId: 'cai_ngot', target: 3, done: 2 }] };
  source.w.setFarm(FarmState.importState(s));
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize()), target = world();
  target.setNow(epoch + 600000);
  const save = createSaveGame(target.w);
  save.load(raw);
  assert.deepEqual(target.farm.exportState(), source.farm.exportState());
  assert.equal(target.farm.growthAt(41, epoch + caiMs / 2), 1);
  assert.equal(target.farm.harvestAt(41, epoch + 600000).ok, true);
  assert.equal(target.farm.questList()[0].goals[0].done, 3);
  assert.equal(target.farm.claimQuest(1).reward.medals, 4);
  assert.equal(target.farm.harvestAt(43, epoch + 600000).reward.coins, 2 * cuc.reward.coins);
  target.w.tiles.syncFarm(target.farm, epoch + 600000);
  const next = copy(save.serialize()), third = world();
  third.setNow(epoch + 600000 + cucMs);
  createSaveGame(third.w).load(next);
  assert.deepEqual(third.farm.exportState(), target.farm.exportState());
  assert.equal(third.farm.harvestAt(43, epoch + 600000 + cucMs).reward.coins, 2 * cuc.reward.coins);
  assert.equal(third.farm.removeTile(42, epoch + 600000 + cucMs), true);
  assert.equal(third.farm.isWetAt(43, epoch + 600000 + cucMs + 1), false);
});

test('v11 từ chối nhiệm vụ/vòi/lưới hỏng trước mọi thay đổi world; v6 vẫn cần snapshot chợ', () => {
  const source = world(); source.farm.setGridWidth(20); source.farm.wallet.add({ medals: 2 });
  source.farm.placeSprinklerAt(42, epoch); source.w.tiles.syncFarm(source.farm, epoch);
  const valid = copy(createSaveGame(source.w).serialize());
  for (const mutate of [
    s => { s.farm.version = 4; }, s => { delete s.farm.quests; },
    s => { s.farm.quests.active = []; }, s => { s.farm.gridWidth = 0; },
    s => { s.farm.gridWidth = 21; }, s => { s.farm.tiles[42].sprinkler.placedAt = -1; },
    s => { s.tiles = []; }, s => { s.farm.market.sai = {}; },
    s => { s.version = 6; s.farm.version = 3; },
  ]) {
    const bad = copy(valid), target = world(), before = target.farm.exportState(); mutate(bad);
    assert.throws(() => createSaveGame(target.w).load(bad));
    assert.deepEqual(target.writes, []); assert.deepEqual(target.farm.exportState(), before);
  }
});

test('T-033 save cũ chọn Mưa không khôi phục ép mưa, giữ nguyên nông trại và dữ liệu thế giới', () => {
  const source = world();
  source.farm.setTilled(11); source.farm.plantAt(11, 'cai_ngot', epoch);
  source.farm.inventory.add('rau', 17); source.farm.wallet.add({ diamonds: 3 });
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = createSaveGame(source.w).serialize(); raw.weather = 'rain';
  const original = copy(raw), target = world(), save = createSaveGame(target.w);
  save.load(raw);
  assert.ok(!target.writes.some(([name]) => name === 'weather'));
  assert.deepEqual(target.farm.exportState(), raw.farm);
  assert.deepEqual(raw, original);
  assert.equal(save.serialize().weather, 'auto');
  assert.deepEqual(target.writes.find(([name]) => name === 'terrain')[1], raw.terrain);
});

test('T-034 v13 → v14: kho Đậu/Rau hỗn hợp giữ nguyên, Hạt/Măng kế thừa sức chứa, không đụng tiến độ', () => {
  const source = world(); source.farm.debugSetLevel(250); source.farm.wallet.add({ coins: 100000 });
  for (const [id, plant] of [[11, 'tre'], [12, 'thong'], [13, 'oc_cho'], [14, 'hanh_nhan']]) {
    assert.equal(source.farm.plantAt(id, plant, epoch).ok, true);
  }
  source.farm.inventory.setCapacity('dau', 320); source.farm.inventory.add('dau', 301);
  source.farm.inventory.setCapacity('rau', 250); source.farm.inventory.add('rau', 230);
  source.w.tiles.syncFarm(source.farm, epoch);
  const raw = copy(createSaveGame(source.w).serialize()); raw.version = 13;
  const before = copy(raw), expected = copy(raw); expected.version = 15; expected.farm.guide = { step: source.farm.level >= 3 ? 8 : 0, progress: [] };
  expected.farm.inventory.capacities.hat = 320; expected.farm.inventory.capacities.mang = 250;
  const target = world(), loaded = createSaveGame(target.w).load(raw);
  assert.equal(SAVE_VERSION, 15); assert.deepEqual(loaded, expected); assert.deepEqual(raw, before);
  assert.equal(target.farm.inventory.get('dau'), 301); assert.equal(target.farm.inventory.get('rau'), 230);
  assert.equal(target.farm.inventory.get('hat'), 0); assert.equal(target.farm.inventory.get('mang'), 0);
  assert.deepEqual(migrateSave(copy(loaded), epoch), loaded);
  const saved = copy(createSaveGame(target.w).serialize()), second = world(); createSaveGame(second.w).load(saved);
  assert.deepEqual(second.farm.exportState(), target.farm.exportState());
  const explicit = copy(raw); explicit.farm.inventory.capacities.hat = 170;
  explicit.farm.inventory.capacities.mang = 180; explicit.farm.inventory.resources.hat = 99;
  const migrated = migrateSave(explicit, epoch);
  assert.equal(migrated.farm.inventory.capacities.hat, 170);
  assert.equal(migrated.farm.inventory.capacities.mang, 180);
  assert.equal(migrated.farm.inventory.resources.hat, 99);
});


test('T-043: validate kiểm toàn bộ save trước render, không đổi world; version mới/hỏng bị từ chối', () => {
  const source = world(), target = world();
  source.farm.setTilled(11); source.w.tiles.syncFarm(source.farm, epoch);
  const raw = createSaveGame(source.w).serialize(), save = createSaveGame(target.w);
  const initial = target.farm.exportState();
  const prepared = save.validate(raw);
  assert.equal(prepared.d.version, SAVE_VERSION);
  assert.deepEqual(target.writes, []); assert.deepEqual(target.farm.exportState(), initial);
  assert.throws(() => save.validate({ ...raw, version: SAVE_VERSION + 1 }));
  assert.throws(() => save.validate({ ...raw, tiles: [999999, 1] }));
  assert.deepEqual(target.writes, []); assert.deepEqual(target.farm.exportState(), initial);
});

test('T-088 nạp sau một giờ bù cỏ, giữ cây và bỏ giờ cũ', async () => {
  const { skyClockAt, regrowthDays } = await import('../src/sky/skyClock.js');
  const source = world();
  source.farm.setTilled(11); source.farm.plantAt(11, 'cai_ngot', epoch);
  source.w.tiles.syncFarm(source.farm, epoch);
  source.w.syncRegrowth = () => epoch;
  const raw = createSaveGame(source.w).serialize();
  assert.equal(Object.hasOwn(raw, 'hour'), false);
  assert.equal(Object.hasOwn(raw, 'day'), false);
  raw.hour = 21; raw.day = 7;
  const target = world(); target.setNow(epoch + 3600000);
  let days;
  target.w.restoreRegrowth = (last, now) => { days = regrowthDays(now, last); };
  createSaveGame(target.w).load(raw);
  assert.equal(days, 4);
  assert.deepEqual(skyClockAt(epoch + 3600000, target.farm.epoch), { day: 5, hour: 9 });
  assert.equal(target.farm.growthAt(11, epoch + 3600000), source.farm.growthAt(11, epoch + 3600000));
  assert.equal(target.writes.some(([kind]) => kind === 'hour'), false);
});
