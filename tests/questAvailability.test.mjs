import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPlantAssets } from '../src/core/plantAssets.js';
import { DEFAULT_ASSET_IDS, itemsWithAssets, animalFeatureReason } from '../src/systems/farming/availability.ts';
import { QUEST_ITEMS, QUEST_DURATION_MS, QUEST_FRUIT_HARVEST_BUFFER_MS, QUEST_CHANGE_FREE_MS, QUEST_CHANGE_COINS } from '../src/systems/quests/data.ts';
import { Quests, questCapacity } from '../src/systems/quests/quests.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { RECIPES } from '../src/systems/processing/data.ts';

const epoch = 1_800_000_000_000;
const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8'));
const assets = createPlantAssets(read('plant_models.json'), read('plant_models_full.json'), assert.fail, assert.fail);
const assetIds = assets.assetIds(), available = new Set(assetIds);
const definitions = new Map(QUEST_ITEMS.map(item => [item.id, item]));
const clone = value => structuredClone(value);

// Independent calendar check: enumerate planting windows/fruiting boundaries,
// rather than accepting the generator's capacity as its own expected result.
function opportunities(def, start, end) {
  const first = Math.floor((start - epoch) / SEASON_MS);
  let fruit = 0;
  for (let season = first; epoch + season * SEASON_MS < end; season++) {
    const boundary = epoch + season * SEASON_MS;
    if (def.kind === 'tree') {
      if (season > first && boundary <= end - 3 * 60_000 && def.seasons.includes(season % 4)) fruit++;
    } else if ((!def.seasons || def.kind === 'flower' || def.seasons.includes(season % 4)) &&
      Math.max(start, boundary) + (def.growthSeconds ?? def.cycleSeconds) * 1000 < end) return 16;
  }
  return fruit;
}

test('T-031: 2000 seed × 6 cấp × 8 mốc mùa → không nhiệm vụ thiếu asset/cấp/mùa/thời gian', () => {
  assert.deepEqual(assetIds.slice().sort(), DEFAULT_ASSET_IDS.slice().sort());
  for (const level of [1, 2, 4, 8, 50, 250]) for (let seed = 0; seed < 2000; seed++) {
    for (let season = 0; season < 4; season++) for (const offset of [0, SEASON_MS - 1]) {
      const now = epoch + season * SEASON_MS + offset;
      const quests = new Quests(seed, level, { epoch, now, assetIds });
      for (const q of quests.list()) for (const goal of q.goals) {
        const def = definitions.get(goal.itemId);
        assert.ok(available.has(def.id)); assert.ok(def.requiredLevel <= level);
        assert.ok(!('food' in def), 'manifest hiện tại chưa có vật nuôi');
        assert.ok(goal.target > 0 && goal.target <= opportunities(def, now, q.expiresAt), def.id);
        if (def.kind === 'tree') assert.ok(goal.target <= 4);
      }
    }
  }
});

test('T-031: năng lực nhiệm vụ khớp thao tác trồng/thu thật, kể cả sát ranh giới mùa', () => {
  for (const def of QUEST_ITEMS.filter(item => available.has(item.id))) {
    for (let season = 0; season < 4; season++) for (const offset of [0, SEASON_MS - 1]) {
      const start = epoch + season * SEASON_MS + offset, end = start + QUEST_DURATION_MS;
      const capacity = questCapacity(def, start, end, epoch);
      const possible = opportunities(def, start, end);
      assert.equal(capacity, def.kind === 'tree' ? Math.min(4, possible) : possible, def.id);
      if (!capacity) continue;
      const farm = new FarmState(epoch, 1e12, 100, 20, assetIds); farm.debugSetLevel(250);
      let plantedAt = start;
      if (def.growthSeconds) {
        while (!def.seasons.includes(Math.floor((plantedAt - epoch) / SEASON_MS) % 4)) {
          plantedAt = epoch + (Math.floor((plantedAt - epoch) / SEASON_MS) + 1) * SEASON_MS;
        }
        farm.setTilled(0);
      }
      assert.equal(farm.plantAt(0, def.id, plantedAt).ok, true, def.id);
      if (def.kind === 'tree') {
        let harvests = 0;
        for (let t = epoch + (season + 1) * SEASON_MS; t <= end - 3 * 60_000; t += SEASON_MS) {
          if (farm.harvestAt(0, t).ok) harvests++;
        }
        assert.equal(harvests, capacity, def.id);
      } else {
        const ripeAt = plantedAt + (def.growthSeconds ?? def.cycleSeconds) * 1000;
        assert.ok(ripeAt < end, def.id);
        assert.equal(farm.harvestAt(0, ripeAt - 1).ok, false, def.id);
        assert.equal(farm.harvestAt(0, ripeAt).ok, true, def.id);
      }
    }
  }
});

test('T-031: lượt quả chỉ được tính khi còn ít nhất 3 phút để thu trước hạn', () => {
  assert.equal(QUEST_FRUIT_HARVEST_BUFFER_MS, 3 * 60_000);
  const tree = definitions.get('oi_mat'), boundary = epoch + SEASON_MS;
  assert.ok(tree.seasons.includes(1));
  for (const offset of [-1, 0, 1]) {
    const end = boundary + 3 * 60_000 + offset;
    assert.equal(questCapacity(tree, epoch, end, epoch), offset < 0 ? 0 : 1);
  }
  assert.equal(questCapacity(tree, epoch, boundary + 1, epoch), 0,
    'không giao lượt quả chín chỉ một mili giây trước hạn');
});

test('T-031: nhiệm vụ đã xong phải nhận thưởng trước khi đổi, miễn phí hay trả xu đều giữ nguyên state', () => {
  for (const paid of [false, true]) {
    const farm = new FarmState(epoch, 1000, 100, 20, assetIds);
    if (paid) assert.equal(farm.changeQuest(2, epoch).ok, true);
    const quests = Quests.importState(farm.exportState().quests, farm.level, { epoch, now: epoch, assetIds });
    const card = quests.list()[0];
    assert.equal(quests.changePrice(card.id, epoch).coins, paid ? QUEST_CHANGE_COINS : 0);
    for (const goal of card.goals) for (let i = 0; i < goal.target; i++) quests.recordHarvest(goal.itemId, epoch);
    const before = quests.exportState();
    for (const now of [epoch, card.expiresAt]) {
      assert.equal(quests.changePrice(card.id, now), null);
      assert.equal(quests.change(card.id, farm.level, now), false);
      assert.deepEqual(quests.exportState(), before);
      assert.ok(quests.rewardFor(card.id));
    }
    const snapshot = farm.exportState(); snapshot.quests = before;
    const loaded = FarmState.importState(snapshot, { now: epoch, assetIds });
    assert.equal(loaded.questChangePrice(card.id, epoch), null);
    assert.equal(loaded.changeQuest(card.id, epoch).ok, false);
    assert.deepEqual(loaded.exportState(), snapshot, 'không đổi ví, seed, ID hoặc thời gian miễn phí');
    assert.equal(loaded.claimQuest(card.id, epoch).ok, true);
  }
});

test('T-031: bộ lọc asset và tính năng phụ tự mở đúng loài được bổ sung vào manifest', () => {
  const original = read('plant_models.json'), full = read('plant_models_full.json');
  const cowModel = { model: 'cow.glb', mesh: 'Cow', icon: 'icons/cow.png' };
  const future = createPlantAssets({ ...original, animals: { bo_vang: cowModel } }, full, assert.fail, assert.fail);
  const ids = future.assetIds();
  assert.deepEqual(itemsWithAssets(QUEST_ITEMS, ids).filter(item => 'food' in item).map(item => item.id), ['bo_vang']);
  assert.equal(animalFeatureReason('u_pho_mai', ids), null);
  assert.equal(animalFeatureReason('bld_xuong_pho_mai_2x2', ids), null);
  assert.match(animalFeatureReason('det_vai', ids), /Sắp có/);
  assert.match(animalFeatureReason('bld_khung_cui_2x2', ids), /Sắp có/);
  const f = new FarmState(epoch, 10000, 100, 20, ids);
  assert.equal(f.canFeed, true);
  f.inventory.add('long_vu', 100);
  const before = f.exportState();
  assert.equal(f.upgradeStall('dong_co', epoch).ok, false, 'chỉ có bò chưa thể kiếm lông vũ nâng sạp');
  assert.deepEqual(f.exportState(), before);
  const seen = new Set();
  for (let seed = 0; seed < 2000; seed++) for (const q of new Quests(seed, 4, { epoch, now: epoch, assetIds: ids }).list()) {
    for (const g of q.goals) seen.add(g.itemId);
  }
  assert.ok(!seen.has('bo_vang'));
  assert.ok(!['ga_mo', 'vit_co', 'cuu_bong'].some(id => seen.has(id)));
});

test('T-031: Đổi miễn phí chung 10 phút, sau đó 25 xu; lưu/nạp và lỗi giữ nguyên ví/tiến độ', () => {
  let farm = new FarmState(epoch, 1000, 100, 20, assetIds);
  const original = farm.exportState();
  assert.deepEqual(farm.changeQuest(1, epoch), { ok: true, reward: { coins: 0 } });
  assert.deepEqual(farm.questList().slice(1), original.quests.active.slice(1));
  assert.equal(farm.wallet.get('coins'), 1000);
  const freeAt = epoch + QUEST_CHANGE_FREE_MS;
  assert.deepEqual(farm.questChangePrice(2, epoch), { coins: QUEST_CHANGE_COINS, freeInMs: QUEST_CHANGE_FREE_MS });
  assert.equal(farm.changeQuest(2, epoch + 1).ok, true);
  assert.equal(farm.wallet.get('coins'), 1000 - QUEST_CHANGE_COINS);
  assert.equal(farm.exportState().quests.nextFreeChangeAt, freeAt, 'đổi mất xu không đẩy lùi lượt miễn phí');
  farm = FarmState.importState(clone(farm.exportState()), { now: epoch + 2, assetIds });
  for (const [id, now] of [[1, epoch + 2], [999, epoch + 2], [3, epoch], [3, NaN], [3, Number.MAX_SAFE_INTEGER]]) {
    const before = farm.exportState();
    assert.equal(farm.changeQuest(id, now).ok, false);
    assert.deepEqual(farm.exportState(), before);
  }
  farm.wallet.spend({ coins: farm.wallet.get('coins') });
  const poor = farm.exportState();
  assert.equal(farm.changeQuest(3, freeAt - 1).ok, false);
  assert.deepEqual(farm.exportState(), poor);
  assert.equal(farm.changeQuest(3, freeAt).ok, true);
  assert.equal(farm.wallet.get('coins'), 0);
  assert.equal(farm.questChangePrice(farm.questList()[2].id, freeAt).coins, QUEST_CHANGE_COINS);
  farm.debugCompleteQuests();
  const earned = farm.questList()[0].id;
  assert.equal(farm.claimQuest(earned, freeAt).ok, true);
  const claimed = farm.exportState();
  assert.equal(farm.changeQuest(earned, freeAt).ok, false);
  assert.equal(farm.claimQuest(earned, freeAt).ok, false);
  assert.deepEqual(farm.exportState(), claimed);
});

test('T-031: hết hạn tự đổi nhiệm vụ dở, giữ thưởng đã kiếm và không thay đổi giá Đổi', () => {
  let quests = new Quests(17, 1, { epoch, now: epoch, assetIds });
  const first = quests.list()[0];
  for (const g of first.goals) for (let i = 0; i < g.target; i++) quests.recordHarvest(g.itemId, epoch);
  const fixture = quests.exportState();
  for (const q of fixture.active.slice(1)) q.goals[0].done = 0;
  quests = Quests.importState(fixture, 1, { epoch, now: epoch, assetIds });
  const before = quests.exportState();
  quests.refresh(1, epoch + QUEST_DURATION_MS - 1);
  assert.deepEqual(quests.exportState(), before);
  const now = epoch + QUEST_DURATION_MS;
  quests.refresh(1, now);
  assert.deepEqual(quests.list()[0], before.active[0]);
  assert.ok(quests.rewardFor(first.id));
  for (const q of quests.list().slice(1)) {
    assert.ok(q.id >= before.nextId); assert.equal(q.startedAt, now);
    assert.ok(q.goals.every(g => g.done === 0));
  }
  const after = quests.exportState();
  quests.refresh(1, now); assert.deepEqual(quests.exportState(), after);
  assert.equal(after.nextFreeChangeAt, before.nextFreeChangeAt);
  assert.equal(quests.claim(first.id, 1, now), true);
  const latest = quests.list()[0];
  const unchanged = quests.exportState();
  quests.recordHarvest(latest.goals[0].itemId, latest.expiresAt);
  quests.recordHarvest(latest.goals[0].itemId, latest.startedAt - 1);
  assert.deepEqual(quests.exportState(), unchanged);
});

test('T-031: không thể tốn tài nguyên cho sạp/công trình/công thức chưa có vật nuôi', () => {
  const farm = new FarmState(epoch, 100000, 100, 20, assetIds); farm.debugSetLevel(250);
  farm.inventory.add('sua', 100); farm.inventory.add('len', 100); farm.inventory.add('long_vu', 100);
  assert.equal(farm.canFeed, false);
  for (const id of ['dong_co', 'u_pho_mai', 'det_vai', 'bld_xuong_pho_mai_2x2', 'bld_khung_cui_2x2']) {
    assert.match(farm.featureReason(id), /Sắp có/);
  }
  const before = farm.exportState();
  for (const action of [
    () => farm.buyBuilding('bld_xuong_pho_mai_2x2', 2, 2, epoch),
    () => farm.buyBuilding('bld_khung_cui_2x2', 6, 2, epoch),
    () => farm.upgradeStall('dong_co', epoch),
    () => farm.sellAtMarket('dong_co', 'sua', true, epoch),
  ]) { assert.equal(action().ok, false); assert.deepEqual(farm.exportState(), before); }
  // Existing buildings and queues remain loadable, but cannot accept new inputs.
  const legacy = clone(before);
  legacy.processing = RECIPES.filter(r => ['u_pho_mai', 'det_vai'].includes(r.id)).map((r, i) =>
    ({ item: r.building, c: i * 4, r: 0, placedAt: epoch, updatedAt: epoch, queue: [] }));
  const restored = FarmState.importState(legacy, { now: epoch, assetIds });
  for (const [i, recipe] of ['u_pho_mai', 'det_vai'].entries()) {
    const old = restored.exportState();
    const result = restored.enqueueProcessing(i * 4, 0, recipe, 1, epoch);
    assert.equal(result.ok, false); assert.match(result.reason, /Sắp có/);
    assert.deepEqual(restored.exportState(), old);
  }
});

test('T-073: cấp 1–2 chỉ giao cây ngắn ngày gieo được ngay, kể cả khi đổi hoặc hết hạn', () => {
  for (const level of [1, 2]) for (let season = 0; season < 4; season++) for (let seed = 0; seed < 100; seed++) {
    const now = epoch + season * SEASON_MS;
    const quests = new Quests(seed, level, { epoch, now, assetIds });
    const check = () => { for (const q of quests.list()) for (const goal of q.goals) {
      const def = definitions.get(goal.itemId);
      assert.ok('growthSeconds' in def && def.seasons.includes(season), goal.itemId);
    } };
    check();
    quests.change(quests.list()[0].id, level, now); check();
  }
  const q = new Quests(7, 1, { epoch, now: epoch, assetIds });
  const later = epoch + QUEST_DURATION_MS;
  q.refresh(1, later);
  for (const card of q.list()) for (const goal of card.goals) {
    const def = definitions.get(goal.itemId);
    assert.ok('growthSeconds' in def && def.seasons.includes(2));
  }
});

test('T-073: nhiệm vụ Ổi hợp lệ trong save cũ giữ nguyên khi tải ở cấp 1', () => {
  const farm = new FarmState(epoch), snapshot = farm.exportState();
  snapshot.quests.active[0] = { ...snapshot.quests.active[0], tier: 0,
    goals: [{ itemId: 'oi_mat', target: 1, done: 0 }] };
  const loaded = FarmState.importState(snapshot, { now: epoch, assetIds });
  assert.deepEqual(loaded.exportState().quests, snapshot.quests);
});

test('T-073: từ cấp 3 vẫn có thể giao cây ăn quả', () => {
  let found = false;
  for (let seed = 0; seed < 200 && !found; seed++)
    found = new Quests(seed, 3, { epoch, now: epoch, assetIds }).list().some(q => q.goals.some(g => definitions.get(g.itemId).kind === 'tree'));
  assert.ok(found);
});
