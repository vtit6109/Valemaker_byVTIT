import test from 'node:test';
import assert from 'node:assert/strict';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { ANIMALS } from '../src/systems/animals/data.ts';
import { animalStatus } from '../src/systems/animals/animals.ts';
import { itemCoins } from '../src/systems/progression/levels.ts';

const epoch = 1_800_000_000_000;
const copy = value => JSON.parse(JSON.stringify(value));
function farm(coins = 10000) {
  const snapshot = new FarmState(epoch, coins).exportState();
  snapshot.xp = 1000;
  return FarmState.importState(snapshot);
}
const state = (f, time, id = 0) => animalStatus(f.getTile(id).animal, time);

test('4 loài: mua 1 ô chưa cuốc, giá/cấp, từ chối chồng cây/hoa/vật nuôi', () => {
  assert.equal(ANIMALS.length, 4);
  assert.equal(new Set(ANIMALS.map(a => a.id)).size, 4);
  for (const a of ANIMALS) {
    const f = farm(), before = f.wallet.get('coins');
    assert.equal(f.buyAnimalAt(0, a.id, epoch).ok, true);
    assert.equal(f.wallet.get('coins'), before - a.cost);
    assert.equal(f.getTile(0).tilled, false);
    assert.equal(f.getTile(0).animal.animalId, a.id);
    assert.equal(f.setTilled(0), false);
    const snapshot = f.exportState();
    assert.equal(f.buyAnimalAt(0, a.id, epoch).ok, false);
    assert.equal(f.plantAt(0, 'oi_mat', epoch).ok, false);
    assert.equal(f.waterAt(0, epoch).ok, false);
    assert.deepEqual(f.exportState(), snapshot);
    f.setTilled(1);
    assert.equal(f.buyAnimalAt(1, a.id, epoch).ok, true);
  }
  const f = farm();
  for (const [id, plant] of [[0, 'cai_ngot'], [1, 'oi_mat'], [2, 'cuc_suong']]) {
    f.setTilled(id); f.plantAt(id, plant, epoch);
    const before = f.exportState();
    assert.equal(f.buyAnimalAt(id, 'ga_mo', epoch).ok, false);
    assert.deepEqual(f.exportState(), before);
  }
});

test('thiếu xu/cấp, ID và giờ sai không thay đổi nông trại', () => {
  for (const [f, id, type, now] of [
    [farm(0), 0, 'ga_mo', epoch], [new FarmState(epoch), 0, 'bo_vang', epoch],
    [farm(), -1, 'ga_mo', epoch], [farm(), 0.5, 'ga_mo', epoch],
    [farm(), 0, 'sai', epoch], [farm(), 0, 'ga_mo', NaN],
  ]) {
    const before = f.exportState();
    assert.equal(f.buyAnimalAt(id, type, now).ok, false);
    assert.deepEqual(f.exportState(), before);
  }
});

test('vật nuôi mới đói, offline không tự sản xuất; cho ăn đúng tài nguyên, đầy thì không trừ', () => {
  for (const a of ANIMALS) {
    const f = farm(); f.buyAnimalAt(0, a.id, epoch);
    const later = epoch + 1000000;
    assert.equal(state(f, later).progress, 0);
    assert.equal(state(f, later).hungry, true);
    f.inventory.add('sai_thuc_an', 99);
    const before = f.exportState();
    assert.equal(f.feedAt(0, later).ok, false);
    assert.deepEqual(f.exportState(), before);
    f.inventory.add(a.food, 10);
    assert.deepEqual(f.feedAt(0, later), { ok: true, reward: { used: 3, food: a.food } });
    assert.equal(f.inventory.get(a.food), 7);
    assert.equal(state(f, later).feedRatio, 1);
    const full = f.exportState();
    assert.equal(f.feedAt(0, later).ok, false);
    assert.equal(f.feedAt(0, later + 1).ok, false); // Do not waste an entire portion on 1 ms.
    assert.deepEqual(f.exportState(), full);
  }
});

test('offline hết thức ăn giữa chu kỳ: dừng chính xác, nạp tiếp không tính khoảng đói', () => {
  for (const a of ANIMALS) {
    const f = farm(); f.buyAnimalAt(0, a.id, epoch);
    f.inventory.add(a.food, 1); f.feedAt(0, epoch);
    const foodMs = a.feedSeconds * 1000, cycleMs = a.cycleSeconds * 1000;
    assert.equal(state(f, epoch + foodMs - 1).productionMs, foodMs - 1);
    const later = epoch + 86400000;
    assert.equal(state(f, later).productionMs, foodMs);
    assert.equal(state(f, later).hungry, true);
    const before = f.exportState();
    assert.equal(f.harvestAt(0, later).ok, false);
    assert.deepEqual(f.exportState(), before);
    f.inventory.add(a.food, 1); f.feedAt(0, later);
    assert.equal(state(f, later).productionMs, foodMs);
    assert.equal(f.harvestAt(0, later + cycleMs - foodMs - 1).ok, false);
    assert.equal(f.harvestAt(0, later + cycleMs - foodMs).ok, true);
    assert.equal(f.getTile(0).animal.productionMs, 0);
    assert.equal(state(f, later + 2 * cycleMs).progress, 0);
  }
});

test('offline giữ tối đa 1 sản phẩm, không tiêu phần ăn dự trữ lúc chờ thu', () => {
  const a = ANIMALS[0], f = farm();
  f.buyAnimalAt(0, a.id, epoch); f.inventory.add(a.food, 3); f.feedAt(0, epoch);
  const cycle = a.cycleSeconds * 1000, later = epoch + 365 * 86400000;
  assert.equal(state(f, later).ready, true);
  assert.equal(state(f, later).feedMs, a.feedSeconds * 1000);
  assert.equal(f.harvestAt(0, later).ok, true);
  assert.equal(f.harvestAt(0, later).ok, false);
  assert.equal(state(f, later + cycle).progress, 0.5);
  assert.equal(state(f, later + cycle).hungry, true);
});

test('cho ăn chồng: tính thời gian đúng 1 lần, không vượt sức chứa hoặc mất phần ăn', () => {
  const f = farm(), a = ANIMALS[0];
  f.buyAnimalAt(0, a.id, epoch); f.inventory.add(a.food, 10); f.feedAt(0, epoch);
  assert.equal(f.feedAt(0, epoch + 30000).ok, false);
  assert.equal(f.feedAt(0, epoch + 60000).reward.used, 1);
  assert.equal(state(f, epoch + 60000).productionMs, 60000);
  assert.equal(state(f, epoch + 60000).feedRatio, 1);
  assert.equal(f.inventory.get(a.food), 6);
  assert.equal(f.harvestAt(0, epoch + 120000).ok, true);
});

test('canFeedAt chỉ đọc và khớp feedAt ở biên đủ một phần ăn, kho rỗng và thời gian sai', () => {
  for (const a of ANIMALS) {
    const f = farm(); f.buyAnimalAt(0, a.id, epoch);
    const check = (id, now, expected) => {
      const before = f.exportState();
      assert.equal(f.canFeedAt(id, now), expected);
      assert.deepEqual(f.exportState(), before);
      const copy = FarmState.importState(before);
      assert.equal(copy.feedAt(id, now).ok, expected);
    };
    check(0, epoch, false);
    f.inventory.add(a.food, 10);
    check(0, epoch, true);
    f.feedAt(0, epoch);
    const unitMs = a.feedSeconds * 1000;
    check(0, epoch, false);
    check(0, epoch + unitMs - 1, false);
    check(0, epoch + unitMs, true);
    check(0, epoch - 1, false);
    check(0, NaN, false);
    check(-1, epoch, false);
    check(1, epoch, false);
  }
});

test('thu đủ xu/XP/tài nguyên/cấp vật phẩm, kho đầy và cấp nhân xu; giữ nguyên con vật', () => {
  for (const a of ANIMALS) {
    let f = farm(); f.buyAnimalAt(0, a.id, epoch);
    const snapshot = f.exportState(); snapshot.itemLevels[a.id] = 20;
    f = FarmState.importState(snapshot);
    f.inventory.setCapacity(a.reward.resource.type, 1);
    f.inventory.add(a.food, 2); f.feedAt(0, epoch);
    const beforeCoins = f.wallet.get('coins'), beforeXp = f.xp;
    const result = f.harvestAt(0, epoch + a.cycleSeconds * 1000);
    assert.equal(result.ok, true);
    assert.equal(result.reward.coins, itemCoins(a.reward.coins, 20));
    assert.equal(f.wallet.get('coins'), beforeCoins + result.reward.coins);
    assert.equal(f.xp, beforeXp + a.reward.xp);
    assert.deepEqual(result.reward.resource, { type: a.reward.resource.type, qty: 1, lost: a.reward.resource.qty - 1 });
    assert.equal(f.itemLevels[a.id], 21);
    assert.equal(f.getTile(0).animal.animalId, a.id);
  }
});

test('thời gian lùi, feed vào cây, overflow thưởng: từ chối nguyên hành động', () => {
  const f = farm(); f.buyAnimalAt(0, 'ga_mo', epoch);
  f.inventory.add('ngu_coc', 10); f.feedAt(0, epoch + 1000);
  const before = f.exportState();
  for (const now of [epoch, NaN, 1.1]) {
    assert.equal(f.feedAt(0, now).ok, false);
    assert.equal(f.harvestAt(0, now).ok, false);
  }
  assert.equal(f.feedAt(-1, epoch).ok, false);
  assert.equal(f.feedAt(7, epoch).ok, false);
  assert.deepEqual(f.exportState(), before);
  before.wallet.coins = Number.MAX_SAFE_INTEGER;
  const g = FarmState.importState(before);
  const full = g.exportState();
  assert.equal(g.harvestAt(0, epoch + 200000).ok, false);
  assert.deepEqual(g.exportState(), full);
});

test('snapshot/getTile độc lập, round-trip qua nhiều lần đói/cho ăn/thu offline', () => {
  let f = farm(); f.buyAnimalAt(0, 'ga_mo', epoch);
  f.inventory.add('ngu_coc', 10); f.feedAt(0, epoch);
  f.getTile(0).animal.feedMs = 0;
  const detached = f.exportState(); detached.tiles[0].animal.animalId = 'sai';
  assert.equal(state(f, epoch).feedRatio, 1);
  const g = FarmState.importState(copy(f.exportState()));
  for (const now of [epoch + 86400000, epoch + 2 * 86400000, epoch + 3 * 86400000]) {
    assert.deepEqual(state(f, now), state(g, now));
    assert.deepEqual(f.harvestAt(0, now), g.harvestAt(0, now));
    assert.deepEqual(f.feedAt(0, now), g.feedAt(0, now));
    f = FarmState.importState(copy(f.exportState()));
    assert.deepEqual(f.exportState(), g.exportState());
  }
});

test('snapshot vật nuôi hỏng/version sai/chồng cây: báo lỗi thay vì reset', () => {
  const f = farm(); f.buyAnimalAt(0, 'ga_mo', epoch);
  for (const mutate of [
    s => { s.version = 2; }, s => { s.tiles[0].tilled = true; },
    s => { s.tiles[0].perennial = {}; }, s => { s.tiles[0].crop = {}; },
    s => { s.tiles[0].animal.animalId = 'sai'; }, s => { delete s.tiles[0].animal.boughtAt; },
    s => { s.tiles[0].animal.updatedAt = epoch - 1; },
    s => { s.tiles[0].animal.feedMs = 180001; }, s => { s.tiles[0].animal.feedMs = -1; },
    s => { s.tiles[0].animal.productionMs = 1; }, s => { s.tiles[0].animal.productionMs = 120001; },
    s => { s.itemLevels.sai = 1; }, s => { s.tiles[0].animal.feedMs = 1.5; },
  ]) {
    const snapshot = f.exportState(); mutate(snapshot);
    assert.throws(() => FarmState.importState(snapshot), RangeError);
  }
});

test('dỡ/phá ô vật nuôi không thưởng hoặc hoàn xu/thức ăn', () => {
  const f = farm(); f.buyAnimalAt(0, 'ga_mo', epoch);
  f.inventory.add('ngu_coc', 3); f.feedAt(0, epoch);
  const before = f.exportState();
  assert.equal(f.removeTile(0), true);
  assert.deepEqual(f.getTile(0), { tilled: false, crop: null });
  const after = f.exportState(); delete before.tiles[0];
  assert.deepEqual(after, before);
});
