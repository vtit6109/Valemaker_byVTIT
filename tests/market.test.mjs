import { QUEST_ITEMS } from '../src/systems/quests/data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { STALLS, stallStats, MAX_STALL_LEVEL } from '../src/systems/economy/data.ts';
import { expansionCost, mapZones, nextExpansion } from '../src/systems/progression/expansion.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';
import { TerrainData } from '../src/world/terrain/TerrainData.js';

const epoch = 1_800_000_000_000;
const clone = value => JSON.parse(JSON.stringify(value));
const makeFarm = (coins = 10000) => FarmState.importState(new FarmState(epoch, coins).exportState(), { assetIds: QUEST_ITEMS.map(item => item.id) });

test('năm quầy nhận đủ mọi tài nguyên, bán 1 lô đúng giá, chỉ đổi kho và kim cương', () => {
  assert.equal(STALLS.length, 5);
  const resources = STALLS.flatMap(s => s.offers.map(o => o.resource));
  assert.equal(new Set(resources).size, 26);
  for (const stall of STALLS) for (const offer of stall.offers) {
    const farm = makeFarm(); farm.inventory.add(offer.resource, offer.qty + 3);
    const before = farm.exportState();
    assert.deepEqual(farm.sellAtMarket(stall.id, offer.resource, false, epoch), {
      ok: true, reward: { lots: 1, diamonds: offer.diamonds, used: offer.qty },
    });
    assert.equal(farm.inventory.get(offer.resource), 3);
    assert.equal(farm.wallet.get('diamonds'), offer.diamonds);
    assert.equal(farm.wallet.get('coins'), before.wallet.coins);
    assert.equal(farm.xp, before.xp);
    assert.deepEqual(farm.itemLevels, before.itemLevels);
    assert.equal(farm.marketStatus(stall.id, epoch).lots, 3);
  }
});

test('bán hết: chỉ lô nguyên, giới hạn theo kho và sức mua chung, quầy khác độc lập', () => {
  const f = makeFarm(); f.inventory.add('rau', 25); f.inventory.add('ngu_coc', 100);
  assert.equal(f.sellAtMarket('vuon_rau', 'rau', true, epoch).reward.lots, 2);
  assert.equal(f.inventory.get('rau'), 5);
  assert.equal(f.sellAtMarket('vuon_rau', 'ngu_coc', true, epoch).reward.lots, 2);
  assert.equal(f.inventory.get('ngu_coc'), 80);
  assert.equal(f.wallet.get('diamonds'), 22);
  assert.equal(f.marketStatus('qua_ngot', epoch).lots, 4);
  const before = f.exportState();
  assert.equal(f.sellAtMarket('vuon_rau', 'ngu_coc', false, epoch).ok, false);
  assert.deepEqual(f.exportState(), before);
});

test('hồi sức mua offline: giữ ms lẻ, không hồi hai lần, không tích khi đầy', () => {
  const f = makeFarm(), id = 'vuon_rau', interval = stallStats(1).refillMs;
  f.inventory.add('rau', 100);
  f.sellAtMarket(id, 'rau', true, epoch);
  assert.equal(f.marketStatus(id, epoch + interval - 1).lots, 0);
  assert.equal(f.marketStatus(id, epoch + interval).lots, 1);
  assert.equal(f.marketStatus(id, epoch + interval * 1.5).recoveredMs, interval / 2);
  assert.equal(f.sellAtMarket(id, 'rau', false, epoch + interval * 1.5).ok, true);
  assert.equal(f.marketStatus(id, epoch + interval * 2 - 1).lots, 0);
  assert.equal(f.marketStatus(id, epoch + interval * 2).lots, 1);
  const g = FarmState.importState(clone(f.exportState())), later = epoch + 365 * 86400000;
  assert.deepEqual(g.marketStatus(id, later), f.marketStatus(id, later));
  assert.equal(g.marketStatus(id, later).lots, 4);
  assert.equal(g.marketStatus(id, later).recoveredMs, 0);
  g.sellAtMarket(id, 'rau', true, later);
  assert.equal(g.marketStatus(id, later + interval - 1).lots, 0);
  assert.equal(g.marketStatus(id, later + interval).lots, 1);
});

test('nâng cấp mọi quầy: trừ đúng xu/tài nguyên, tăng sức mua/tốc hồi/giá/kho qua API cũ', () => {
  for (const def of STALLS) {
    const f = makeFarm();
    f.inventory.setCapacity(def.offers[0].resource, 250);
    f.inventory.add(def.upgradeResource, 100);
    const before = f.exportState();
    assert.deepEqual(f.upgradeStall(def.id, epoch), { ok: true, reward: { level: 2 } });
    assert.equal(f.wallet.get('coins'), before.wallet.coins - 120);
    assert.equal(f.inventory.get(def.upgradeResource), 90);
    for (const offer of def.offers) assert.equal(f.inventory.capacity(offer.resource), (before.inventory.capacities[offer.resource] ?? 100) + 50);
    const other = STALLS.find(s => s !== def).offers[0].resource;
    assert.equal(f.inventory.capacity(other), 100);
    assert.equal(f.marketStatus(def.id, epoch).lots, 4); // Extra space fills over time.
    assert.equal(f.marketStatus(def.id, epoch + 200000).lots, 6);
    const offer = def.offers[0]; f.inventory.add(offer.resource, 10);
    assert.equal(f.sellAtMarket(def.id, offer.resource, false, epoch).reward.diamonds, offer.diamonds + 1);
    assert.equal(stallStats(2).refillMs < stallStats(1).refillMs, true);
    assert.deepEqual(FarmState.importState(clone(f.exportState())).exportState(), f.exportState());
  }
});

test('nâng cấp giữ tỷ lệ hồi dở, đạt trần cấp 5, kho có sẵn không mất hay bị hạ giới hạn', () => {
  const f = makeFarm(), id = 'vuon_rau';
  f.inventory.add('rau', 100); f.sellAtMarket(id, 'rau', true, epoch);
  f.upgradeStall(id, epoch + 60000);
  assert.equal(f.marketStatus(id, epoch + 60000).recoveredMs, 50000);
  assert.equal(f.marketStatus(id, epoch + 109999).lots, 0);
  assert.equal(f.marketStatus(id, epoch + 110000).lots, 1);
  for (let level = 2; level < MAX_STALL_LEVEL; level++) {
    f.inventory.add('rau', 100);
    assert.equal(f.upgradeStall(id, epoch + 60000).ok, true);
  }
  assert.equal(f.marketStatus(id, epoch + 60000).level, 5);
  assert.equal(f.inventory.capacity('rau'), 300);
  const before = f.exportState();
  assert.equal(f.upgradeStall(id, epoch + 60000).ok, false);
  assert.deepEqual(f.exportState(), before);
});

test('giao dịch lỗi thiếu kho/xu, ID/giờ sai, thời gian lùi và overflow đều nguyên tử', () => {
  const f = makeFarm(); f.inventory.add('rau', 100);
  f.sellAtMarket('vuon_rau', 'rau', false, epoch + 1000);
  for (const act of [
    () => f.sellAtMarket('sai', 'rau', true, epoch),
    () => f.sellAtMarket('vuon_rau', 'hoa', true, epoch),
    () => f.sellAtMarket('huong_hoa', 'hoa', true, epoch),
    () => f.sellAtMarket('vuon_rau', 'rau', true, NaN),
    () => f.sellAtMarket('vuon_rau', 'rau', true, epoch),
    () => f.sellAtMarket('vuon_rau', 'rau', 'all', epoch + 1000),
    () => f.upgradeStall('vuon_rau', epoch), () => f.upgradeStall('sai', epoch),
    () => f.upgradeStall('vuon_rau', Infinity), () => f.upgradeStall('huong_hoa', epoch),
  ]) { const before = f.exportState(); assert.equal(act().ok, false); assert.deepEqual(f.exportState(), before); }
  const poor = makeFarm(119); poor.inventory.add('rau', 10);
  const before = poor.exportState();
  assert.equal(poor.upgradeStall('vuon_rau', epoch).ok, false);
  assert.deepEqual(poor.exportState(), before);
  f.wallet.add({ diamonds: Number.MAX_SAFE_INTEGER - f.wallet.get('diamonds') });
  const full = f.exportState();
  assert.equal(f.sellAtMarket('vuon_rau', 'rau', false, epoch + 2000).ok, false);
  assert.deepEqual(f.exportState(), full);
  f.inventory.setCapacity('rau', Number.MAX_SAFE_INTEGER);
  const overflow = f.exportState();
  assert.equal(f.upgradeStall('vuon_rau', epoch + 2000).ok, false);
  assert.deepEqual(f.exportState(), overflow);
});

test('snapshot chợ độc lập, bổ sung quầy thiếu, từ chối ID/cấp/sức mua/mốc thời gian hỏng', () => {
  const f = makeFarm(), before = f.exportState();
  const status = f.marketStatus('vuon_rau', epoch); status.lots = 0;
  const detached = f.exportState(); detached.market.vuon_rau.level = 5;
  assert.deepEqual(f.exportState(), before);
  const missing = f.exportState();
  delete missing.market.vuon_rau;
  assert.deepEqual(FarmState.importState(missing).exportState(), before);
  for (const mutate of [
    s => { delete s.market; }, s => { s.market.sai = {}; },
    s => { s.market.vuon_rau = []; }, s => { s.market.vuon_rau.level = 0; },
    s => { s.market.vuon_rau.level = 6; }, s => { s.market.vuon_rau.lots = 5; },
    s => { s.market.vuon_rau.lots = -1; }, s => { s.market.vuon_rau.lots = 1.1; },
    s => { s.market.vuon_rau.recoveredMs = 1; },
    s => { s.market.vuon_rau.lots = 0; s.market.vuon_rau.recoveredMs = 120000; },
    s => { s.market.vuon_rau.updatedAt = epoch - 1; },
    s => { s.market.vuon_rau.updatedAt = NaN; },
  ]) { const s = f.exportState(); mutate(s); assert.throws(() => FarmState.importState(s), RangeError); }
});

test('giá/cấp mở rộng theo số vùng thật, map có đúng 4 vùng; hỗ trợ ID không liên tục', () => {
  const td = new TerrainData(JSON.parse(readFileSync(new URL('../public/assets/data/map_v2_data.json', import.meta.url))));
  const zones = mapZones(td.ZN);
  assert.deepEqual(zones, [0, 1, 2, 3]);
  assert.deepEqual(zones.map((_, i) => expansionCost(i + 1)), [
    { diamonds: 0, requiredLevel: 1 }, { diamonds: 35, requiredLevel: 5 },
    { diamonds: 140, requiredLevel: 9 }, { diamonds: 315, requiredLevel: 13 },
  ]);
  assert.deepEqual(nextExpansion(0, mapZones([0, 8, 20, 8])), { unlock: 8, number: 2, diamonds: 35, requiredLevel: 5 });
  assert.equal(nextExpansion(3, zones), null);
  assert.equal(nextExpansion(99, zones), null); // Preserve old saves with a higher threshold.
  for (const n of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER]) assert.throws(() => expansionCost(n));
  for (const values of [[], [1], [0, -1], [0, 1.5]]) assert.throws(() => mapZones(values));
});

test('chỉ mua vùng kế tiếp: kiểm tra cấp/xu kim cương, trừ đúng một lần qua threshold mới', () => {
  const zones = mapZones([0, 1, 2, 3]);
  const f = makeFarm(); f.wallet.add({ diamonds: 1000 });
  const before = f.exportState();
  assert.equal(f.buyExpansion(0, zones).ok, false);
  assert.deepEqual(f.exportState(), before);
  let data = f.exportState(); data.xp = xpForLevel(13);
  const g = FarmState.importState(data);
  let unlock = 0;
  for (const price of [35, 140, 315]) {
    const balance = g.wallet.get('diamonds'), result = g.buyExpansion(unlock, zones);
    assert.equal(result.ok, true);
    assert.equal(result.reward.unlock, unlock + 1);
    assert.equal(g.wallet.get('diamonds'), balance - price);
    unlock = result.reward.unlock;
  }
  const full = g.exportState();
  assert.equal(g.buyExpansion(unlock, zones).ok, false);
  assert.deepEqual(g.exportState(), full);
  data = new FarmState(epoch).exportState(); data.xp = xpForLevel(5);
  const poor = FarmState.importState(data), original = poor.exportState();
  assert.equal(poor.buyExpansion(0, zones).ok, false);
  assert.deepEqual(poor.exportState(), original);
});


test('save trước T017 bù sức chứa thảo mộc/nấm theo các lần nâng sạp, không cộng lại khi tải tiếp', () => {
  for (const baseCapacity of [100, 175]) for (let level = 1; level <= MAX_STALL_LEVEL; level++) {
    const farm = new FarmState(epoch, 1_000_000, baseCapacity);
    for (let l = 1; l < level; l++) {
      farm.inventory.add('rau', stallStats(l).upgradeQty);
      assert.equal(farm.upgradeStall('vuon_rau', epoch).ok, true);
    }
    const old = farm.exportState();
    delete old.inventory.capacities.thao_moc; delete old.inventory.capacities.nam;
    const before = clone(old), loaded = FarmState.importState(old);
    const expected = baseCapacity + 50 * (level - 1);
    for (const type of ['thao_moc', 'nam']) {
      assert.equal(loaded.inventory.capacity(type), expected);
      assert.equal(loaded.inventory.add(type, expected + 1), expected);
    }
    assert.deepEqual(old, before, 'không sửa snapshot nguồn');
    const saved = loaded.exportState();
    assert.deepEqual(FarmState.importState(clone(saved)).exportState(), saved);
    assert.deepEqual(saved.market, old.market);
    assert.deepEqual(saved.wallet, old.wallet);
    assert.equal(loaded.inventory.capacity('hoa'), baseCapacity);
  }
  const custom = new FarmState(epoch, 1000, 175).exportState();
  custom.market.vuon_rau.level = 4;
  custom.inventory.capacities = { rau: 325, thao_moc: 420 };
  const loaded = FarmState.importState(custom);
  assert.equal(loaded.inventory.capacity('thao_moc'), 420, 'giữ giới hạn đã lưu tường minh');
  assert.equal(loaded.inventory.capacity('nam'), 325, 'loại thiếu khớp sạp cũ');
});

test('Sạp Thành phẩm nâng cấp bằng thành phẩm (nước ép), không bằng ngũ cốc', () => {
  const def = STALLS.find(s => s.id === 'che_bien');
  assert.equal(def.upgradeResource, 'nuoc_ep');
  assert.ok(def.offers.some(o => o.resource === 'nuoc_ep'), 'nước ép phải là thành phẩm của chính sạp này');
});
