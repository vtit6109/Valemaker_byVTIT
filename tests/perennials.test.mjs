import test from 'node:test';
import assert from 'node:assert/strict';
import { FarmState, FULL_STORAGE } from '../src/systems/farming/farmState.ts';
import { LEGACY_CROPS as CROPS, TREES, LEGACY_FLOWERS as FLOWERS, getPlant } from '../src/systems/farming/data.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { xpForLevel, itemCoins } from '../src/systems/progression/levels.ts';

const epoch = 1_800_000_000_000, minute = 60_000;
const cuc = getPlant('cuc_suong'), sao = getPlant('sao_hong');
const cucMs = cuc.cycleSeconds * 1000;
const copy = x => JSON.parse(JSON.stringify(x));
const roundTrip = f => FarmState.importState(copy(f.exportState()));
function ready(coins = 5000, level = 8) {
  const snapshot = new FarmState(epoch, coins).exportState();
  snapshot.xp = xpForLevel(level);
  return FarmState.importState(snapshot);
}

test('17 cây lâu năm + 4 hoa cũ, tên riêng, dữ liệu cân bằng và ID không trùng cây ngắn ngày', () => {
  assert.equal(TREES.length, 17);
  assert.equal(FLOWERS.length, 4);
  const all = [...CROPS, ...TREES, ...FLOWERS];
  assert.equal(new Set(all.map(p => p.id)).size, all.length);
  for (const p of [...TREES, ...FLOWERS]) {
    assert.ok(p.name && p.seedCost > 0 && p.reward.coins > 0 && p.reward.xp > 0);
    assert.ok(p.requiredLevel >= 1 && p.seasons.every(s => [0, 1, 2, 3].includes(s)));
    assert.equal(p.kind, TREES.includes(p) ? 'tree' : 'flower');
    if (p.kind === 'flower') assert.ok(p.cycleSeconds >= 300 && p.cycleSeconds <= 3600);
  }
});

test('mua trên 1 ô chưa cuốc, trừ xu 1 lần, không ghi đè cây hoặc cuốc lại cây lâu năm', () => {
  for (const p of [...TREES, ...FLOWERS]) {
    const f = ready(5000, Math.max(8, p.requiredLevel));
    assert.equal(f.plantAt(7, p.id, epoch).ok, true);
    assert.equal(f.wallet.get('coins'), 5000 - p.seedCost);
    assert.equal(f.getTile(7).tilled, false);
    assert.equal(f.getTile(7).perennial.plantId, p.id);
    assert.deepEqual(Array.from(f.tileIds()), [7]);
    const before = f.exportState();
    assert.equal(f.plantAt(7, 'cai_ngot', epoch).ok, false);
    assert.equal(f.plantAt(7, p.id, epoch).ok, false);
    assert.equal(f.setTilled(7), false);
    assert.deepEqual(f.exportState(), before);
  }
  const f = ready();
  f.setTilled(1);
  assert.equal(f.plantAt(1, 'cuc_suong', epoch).ok, true);
  assert.equal(f.getTile(1).tilled, false);
  f.setTilled(2);
  f.plantAt(2, 'cai_ngot', epoch);
  assert.equal(f.plantAt(2, 'oi_mat', epoch).ok, false);
});

test('thiếu xu/cấp, chỉ số sai, thời gian sai: không mua hoặc đổi state', () => {
  for (const [f, id, plant, time, reason] of [
    [ready(0), 0, 'oi_mat', epoch, /xu/],
    [ready(5000, 1), 0, 'quyt_nang', epoch, /cấp/],
    [ready(5000, 1), 0, 'hoa_chuong', epoch, /cấp/],
    [ready(), -1, 'cuc_suong', epoch, /Ô đất/],
    [ready(), 0, 'oi_mat', NaN, /thời gian/],
  ]) {
    const before = f.exportState(), result = f.plantAt(id, plant, time);
    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(f.exportState(), before);
  }
});

test('cây ăn quả mua được mọi mùa, chờ ranh giới mùa hợp lệ kế tiếp, hái 1 lần mỗi mùa', () => {
  for (const p of TREES) for (let plantedSeason = 0; plantedSeason < 4; plantedSeason++) {
    const f = ready(5000, Math.max(8, p.requiredLevel)), start = epoch + plantedSeason * SEASON_MS;
    f.plantAt(0, p.id, start);
    assert.equal(f.growthAt(0, start), 0);
    assert.equal(f.harvestAt(0, start + SEASON_MS - 1).ok, false);
    let next = plantedSeason + 1;
    while (!p.seasons.includes(next % 4)) next++;
    const time = epoch + next * SEASON_MS;
    assert.equal(f.growthAt(0, time - 1), 0);
    assert.equal(f.growthAt(0, time), 1);
    const result = f.harvestAt(0, time);
    assert.equal(result.ok, true);
    assert.equal(result.reward.coins, p.reward.coins);
    assert.equal(result.reward.resource.type, p.reward.resource.type);
    assert.equal(f.harvestAt(0, time).ok, false);
    assert.equal(f.harvestAt(0, time + SEASON_MS - 1).ok, false);
    assert.equal(f.getTile(0).perennial.plantedAt, start);
    assert.deepEqual(roundTrip(f).exportState(), f.exportState());
  }
});

test('hết mùa chưa hái mất vụ; offline qua nhiều năm không tích lũy vụ cũ', () => {
  let f = ready();
  f.plantAt(0, 'oi_mat', epoch);
  assert.equal(f.growthAt(0, epoch + 2 * SEASON_MS), 1);
  // Winter has no guava crop; the missed autumn cannot be picked.
  f = roundTrip(f);
  assert.equal(f.harvestAt(0, epoch + 3 * SEASON_MS).ok, false);
  const later = epoch + 4000 * SEASON_MS;
  assert.equal(f.harvestAt(0, later).reward.coins, getPlant('oi_mat').reward.coins);
  assert.equal(f.harvestAt(0, later + 1).ok, false);
  assert.equal(f.itemLevels.oi_mat, 1);
  assert.equal(f.harvestAt(0, later + SEASON_MS).ok, true);
  assert.equal(f.itemLevels.oi_mat, 2);
});

test('hoa khô/ướt có cùng chu kỳ, thu lặp không phải mua, không thu hai lần', () => {
  for (const p of FLOWERS) {
    const dry = ready(), end = epoch + p.cycleSeconds * 1000;
    dry.plantAt(0, p.id, epoch);
    const hydrated = ready();
    hydrated.plantAt(0, p.id, epoch);
    hydrated.waterAt(0, epoch);
    for (const f of [dry, hydrated]) assert.equal(f.growthAt(0, epoch + p.cycleSeconds * 500), 0.5);
    for (let t = epoch + 5 * minute; t < end; t += 5 * minute) hydrated.waterAt(0, t);
    for (const f of [dry, hydrated]) assert.equal(f.harvestAt(0, end - 1).ok, false);
    assert.equal(dry.harvestAt(0, end).reward.coins, p.reward.coins);
    const result = hydrated.harvestAt(0, end);
    assert.equal(result.reward.coins, 2 * p.reward.coins);
    assert.equal(result.reward.xp, p.reward.xp);
    assert.equal(result.reward.resource.qty, p.reward.resource.qty);
    assert.equal(hydrated.harvestAt(0, end).ok, false);
    assert.equal(hydrated.getTile(0).perennial.plantedAt, epoch);
    assert.equal(hydrated.harvestAt(0, end + p.cycleSeconds * 1000).ok, true);
    assert.equal(hydrated.itemLevels[p.id], 2);
  }
});

test('hoa ướt nửa chu kỳ nhận ×1.5 xu; tưới chồng không vượt ×2', () => {
  for (const repeated of [false, true]) {
    const f = ready();
    f.plantAt(0, 'cuc_suong', epoch);
    f.waterAt(0, epoch + cucMs / 2);
    if (repeated) for (let t = cucMs / 2; t < cucMs; t += 10_000) f.waterAt(0, epoch + t);
    assert.equal(f.harvestAt(0, epoch + cucMs).reward.coins, Math.floor(cuc.reward.coins * 1.5));
  }
});

test('hoa offline: hết ẩm ở phút 5, bỏ thời gian sau lúc chín, không tích lũy nhiều lứa', () => {
  const f = ready();
  f.plantAt(0, 'sao_hong', epoch);
  f.waterAt(0, epoch);
  const g = roundTrip(f), later = epoch + 120 * minute;
  assert.equal(g.growthAt(0, later), 1);
  assert.equal(g.harvestAt(0, later).reward.coins, Math.floor(sao.reward.coins * 1.5)); // 5/10 minutes wet.
  assert.equal(g.harvestAt(0, later).ok, false);
  assert.equal(g.harvestAt(0, later + 10 * minute).reward.coins, sao.reward.coins);
  const lateWater = ready();
  lateWater.plantAt(0, 'cuc_suong', epoch);
  lateWater.waterAt(0, epoch + cucMs + minute);
  assert.equal(lateWater.harvestAt(0, epoch + cucMs + 2 * minute).reward.coins, cuc.reward.coins);
  assert.equal(lateWater.harvestAt(0, epoch + 2 * cucMs + 2 * minute).reward.coins, Math.floor(cuc.reward.coins * 1.8)); // Four wet minutes carry into the five-minute cycle.
});

test('tưới/ngắt quãng và JSON nhiều lần giữ chính xác tổng thời gian ướt', () => {
  const original = ready();
  original.plantAt(0, 'sao_hong', epoch);
  original.waterAt(0, epoch);
  let restored = roundTrip(original);
  for (const m of [2, 8, 9, 12]) {
    original.waterAt(0, epoch + m * minute);
    restored.waterAt(0, epoch + m * minute);
    restored = roundTrip(restored);
  }
  // Wet [0,7] and [8,10] = 9 of the 10 growing minutes.
  const a = original.harvestAt(0, epoch + 13 * minute);
  assert.deepEqual(restored.harvestAt(0, epoch + 13 * minute), a);
  assert.equal(a.reward.coins, Math.floor(sao.reward.coins * 1.9));
  assert.deepEqual(roundTrip(restored).exportState(), original.exportState());
});

test('mưa tưới cây ngắn ngày và hoa, không tưới cây ăn quả; thời gian lùi từ chối nguyên lượt', () => {
  const f = ready();
  f.setTilled(0);
  f.plantAt(0, 'cai_ngot', epoch);
  f.plantAt(1, 'cuc_suong', epoch);
  f.plantAt(2, 'oi_mat', epoch);
  assert.equal(f.waterAt(2, epoch).ok, false);
  assert.deepEqual(f.waterAll(epoch), { ok: true, reward: { watered: 2 } });
  f.waterAt(1, epoch + minute);
  const before = f.exportState();
  for (const action of [() => f.waterAll(epoch), () => f.waterAt(1, epoch), () => f.harvestAt(1, epoch)]) {
    assert.equal(action().ok, false);
    assert.deepEqual(f.exportState(), before);
  }
  assert.equal(f.growthAt(1, epoch - 1), 0);
  assert.throws(() => f.growthAt(1, NaN));
});

test('cây/hoa cho đủ xu, XP, kho/cấp vật phẩm; kho đầy chặn thu, còn chỗ thì thưởng đủ, dỡ không thưởng', () => {
  for (const p of [TREES[0], FLOWERS[0]]) {
    const s = ready().exportState();
    s.itemLevels[p.id] = 320;
    const f = FarmState.importState(s);
    f.inventory.add(p.reward.resource.type, 100);
    f.plantAt(0, p.id, epoch);
    const end = p.kind === 'tree' ? epoch + SEASON_MS : epoch + p.cycleSeconds * 1000;
    if (p.kind === 'flower') f.waterAt(0, epoch);
    // T-055: kho đầy hẳn thì chặn thu, cây vẫn chờ; còn 1 chỗ thì thu, phần dư mất.
    const blocked = f.harvestAt(0, end);
    assert.equal(blocked.ok, false); assert.equal(blocked.reason, FULL_STORAGE);
    f.inventory.spend(p.reward.resource.type, 1);
    const result = f.harvestAt(0, end);
    assert.equal(result.reward.coins, itemCoins(p.reward.coins, 320) * (p.kind === 'flower' ? 2 : 1));
    assert.equal(result.reward.xp, p.reward.xp);
    assert.deepEqual(result.reward.resource, { type: p.reward.resource.type, qty: 1, lost: p.reward.resource.qty - 1 });
    assert.equal(result.reward.item.harvests, 321);
    const before = f.exportState();
    assert.equal(f.removeTile(0), true);
    assert.deepEqual(f.exportState(), { ...before, tiles: {} });
    assert.equal(f.plantAt(0, p.id, end).ok, true);
  }
});

test('snapshot cây/hoa độc lập; từ chối dữ liệu hỏng/2 cây cùng ô/version lạ', () => {
  for (const p of [TREES[0], FLOWERS[0]]) {
    const f = ready();
    f.plantAt(0, p.id, epoch);
    const g = roundTrip(f);
    g.getTile(0).perennial.plantId = 'sai';
    const detached = g.exportState();
    detached.tiles[0].perennial.wetMs = 123;
    assert.deepEqual(f.exportState(), g.exportState());
    for (const mutate of [
      s => { s.version = 1; },
      s => { s.tiles[0].tilled = true; },
      s => { s.tiles[0].crop = {}; },
      s => { s.tiles[0].perennial.plantId = 'sai'; },
      s => { s.tiles[0].perennial.updatedAt = epoch - 1; },
      s => { s.tiles[0].perennial.cycleStartedAt = epoch + 1; },
      s => { s.tiles[0].perennial.wetMs = 1; },
      s => { s.tiles[0].perennial.wetUntil = epoch + 300_001; },
      s => { s.tiles[0].perennial.lastHarvestedSeason = 0; },
      s => { delete s.tiles[0].perennial.plantedAt; },
    ]) {
      const snapshot = f.exportState();
      mutate(snapshot);
      assert.throws(() => FarmState.importState(snapshot), RangeError);
    }
  }
});

test('phần thưởng tràn số: không mất vụ cây/chu kỳ hoa và không đổi state', () => {
  for (const p of [TREES[0], FLOWERS[0]]) {
    const f = ready();
    f.plantAt(0, p.id, epoch);
    f.wallet.add({ coins: Number.MAX_SAFE_INTEGER - f.wallet.get('coins') });
    const before = f.exportState();
    assert.equal(f.harvestAt(0, epoch + SEASON_MS).ok, false);
    assert.deepEqual(f.exportState(), before);
  }
});
