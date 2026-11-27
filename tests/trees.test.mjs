import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CROPS, FLOWERS, TREES, getPlant } from '../src/systems/farming/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { treeStage } from '../src/systems/farming/perennials.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';

const epoch = 1_800_000_000_000;
const seasonSeconds = SEASON_MS / 1000, yearSeconds = seasonSeconds * 4;
const rich = () => { const farm = new FarmState(epoch, 100000); farm.debugSetLevel(250); return farm; };
const inBand = (ratio, id) => assert.ok(ratio >= 0.70 && ratio <= 0.85, `${id}: ${ratio}`);

test('T-027 giữ nguyên cả 186 định nghĩa sau T-026 và định danh/mùa/cấp của 4 cây cũ', () => {
  // Captured from runtime before T-027, including every accepted T-026 trait.
  assert.equal(createHash('sha256').update(JSON.stringify([...CROPS, ...FLOWERS])).digest('hex'),
    '33f82834018ddd61c7c91c87bdbc0b9514b98f40fce84e19956006e6086190cc');
  const original = JSON.parse(readFileSync(new URL('fixtures/plants_before_T017.json', import.meta.url), 'utf8'));
  const identity = ({ id, name, requiredLevel, seasons, color }) => ({ id, name, requiredLevel, seasons, color });
  for (const old of original.filter(p => p.kind === 'tree')) assert.deepEqual(identity(getPlant(old.id)), identity(old));
  const added = TREES.filter(p => !original.some(old => old.id === p.id));
  assert.equal(added.length, 13);
  assert.equal(Math.min(...added.map(p => p.requiredLevel)), 3);
  assert.equal(Math.max(...added.map(p => p.requiredLevel)), 200);
  assert.ok(added.filter(p => p.requiredLevel <= 30).length >= 7);
  const expected = {
    lowWet: ['dua_xiem', 'chuoi', 'tre'],
    mid: ['tao', 'le', 'dao', 'anh_dao', 'man_tim', 'khe_hong', 'oi_mat', 'cam', 'quyt_nang', 'chanh', 'xoai'],
    highCold: ['thong', 'oc_cho', 'hanh_nhan'],
  };
  assert.equal(TREES.length, 17);
  for (const [environment, ids] of Object.entries(expected)) {
    assert.deepEqual(TREES.filter(p => p.preferredEnvironment === environment).map(p => p.id).sort(), ids.sort());
  }
});

test('T-027 đủ 17 cây: xu/năm trừ gốc 3 năm và XP/năm trong 70–85% đường cong lẫn cây ngắn ngày gần cấp', () => {
  for (const p of TREES) {
    for (const value of [p.seedCost, p.reward.coins, p.reward.xp, p.reward.resource.qty]) {
      assert.ok(Number.isSafeInteger(value) && value > 0, p.id);
    }
    const netRate = (p.reward.coins * p.seasons.length - p.seedCost / 3) / yearSeconds;
    const xpRate = p.reward.xp * p.seasons.length / yearSeconds;
    // Independent T-017 anchors; do not call the generator being verified.
    const scale = 1 + 0.6 * (p.requiredLevel - 1) / 249;
    inBand(netRate / (9 / 120 * 1.08 * scale), `${p.id} curve coins`);
    inBand(xpRate / (12 / 120 * scale), `${p.id} curve XP`);
    const gap = Math.min(...CROPS.map(other => Math.abs(other.requiredLevel - p.requiredLevel)));
    for (const other of CROPS.filter(other => Math.abs(other.requiredLevel - p.requiredLevel) === gap)) {
      inBand(netRate / ((other.reward.coins - other.seedCost) / other.growthSeconds), `${p.id}/${other.id} coins`);
      inBand(xpRate / (other.reward.xp / other.growthSeconds), `${p.id}/${other.id} XP`);
    }
    // A full mature year (four boundaries) pays exactly the stated seasons;
    // no second purchase, no watering, no stored harvest from a missed season.
    const farm = rich();
    assert.equal(farm.plantAt(0, p.id, epoch).ok, true);
    const before = farm.exportState();
    let coins = 0, xp = 0, harvests = 0;
    for (let season = 1; season <= 4; season++) {
      const now = epoch + season * SEASON_MS;
      const result = farm.harvestAt(0, now);
      assert.equal(result.ok, p.seasons.includes(season % 4), `${p.id}/${season}`);
      if (result.ok) {
        harvests++; coins += result.reward.coins; xp += result.reward.xp;
        assert.deepEqual(result.reward.resource, { ...p.reward.resource, lost: 0 });
      }
      assert.equal(farm.harvestAt(0, now).ok, false);
    }
    assert.equal(harvests, p.seasons.length);
    assert.equal(coins, p.reward.coins * harvests);
    assert.equal(xp, p.reward.xp * harvests);
    assert.equal(farm.wallet.get('coins'), before.wallet.coins + coins);
    assert.equal(farm.getTile(0).perennial.plantedAt, epoch);
    assert.deepEqual(FarmState.importState(farm.exportState()).exportState(), farm.exportState());
  }
});

test('T-027 từng cây khóa đúng cấp, mua mọi mùa; thiếu xu/cấp không đổi state', () => {
  for (const p of TREES) {
    for (const insufficient of ['coins', 'level']) {
      if (insufficient === 'level' && p.requiredLevel === 1) continue;
      const farm = new FarmState(epoch, insufficient === 'coins' ? p.seedCost - 1 : 10000);
      farm.debugSetLevel(insufficient === 'level' ? p.requiredLevel - 1 : 250);
      const before = farm.exportState();
      assert.equal(farm.plantAt(0, p.id, epoch).ok, false, p.id);
      assert.deepEqual(farm.exportState(), before);
    }
    for (let season = 0; season < 4; season++) {
      const farm = new FarmState(epoch, 100000); farm.debugSetLevel(p.requiredLevel);
      assert.equal(farm.plantAt(0, p.id, epoch + season * SEASON_MS).ok, true, p.id);
      assert.equal(farm.waterAt(0, epoch + season * SEASON_MS).ok, false, p.id);
    }
  }
});

test('T-027 cả 17 cây đủ stage 0→1→2→3, không hái sớm, không co lại sau hái/trái mùa/offline', () => {
  for (const p of TREES) for (const offset of [0, SEASON_MS / 2, SEASON_MS - 3]) {
    const farm = rich(), start = epoch + offset, remaining = SEASON_MS - offset;
    farm.plantAt(0, p.id, start);
    const before = farm.exportState();
    for (const [age, expected] of [[0, 0], [remaining / 3 - 1, 0], [remaining / 3, 1],
      [remaining * 2 / 3 - 1, 1], [remaining * 2 / 3, 2], [remaining - 1, 2]]) {
      const now = start + age;
      assert.equal(treeStage(farm.getTile(0).perennial, now, epoch), expected, p.id);
      assert.equal(farm.growthAt(0, now), 0);
      assert.equal(farm.harvestAt(0, now).ok, false);
    }
    assert.deepEqual(farm.exportState(), before, 'đọc stage không đổi save');
    for (let season = 1; season <= 8; season++) {
      const now = epoch + season * SEASON_MS, plant = farm.getTile(0).perennial;
      assert.equal(treeStage(plant, now, epoch), p.seasons.includes(season % 4) ? 3 : 2, p.id);
      farm.harvestAt(0, now);
      assert.equal(treeStage(farm.getTile(0).perennial, now, epoch), 2, p.id);
      assert.equal(treeStage(FarmState.importState(farm.exportState()).getTile(0).perennial, now, epoch), 2, p.id);
    }
    const later = epoch + 4000 * SEASON_MS;
    assert.equal(treeStage(farm.getTile(0).perennial, later, epoch), p.seasons.includes(0) ? 3 : 2, p.id);
  }
});

test('T-034: Thông/Óc chó/Hạnh nhân cho Hạt, Tre cho Măng; giữ giá mua/thưởng, bán cùng quầy và tỷ giá', async () => {
  const { STALLS } = await import('../src/systems/economy/data.ts');
  const { RESOURCES } = await import('../src/ui/farmHud.js');
  const { resourceIcon } = await import('../src/ui/assetIcons.js');
  assert.deepEqual(resourceIcon('hat', 'Hạt'), { src: 'assets/icons/res_hat.png', alt: 'Hạt' });
  // T-055: Măng dùng icon cây Tre, Rau củ dùng res_rau_cu – không còn trùng nhau.
  assert.deepEqual(resourceIcon('mang', 'Măng'), { src: 'assets/icons/seed_tre.png', alt: 'Măng' });
  assert.deepEqual(resourceIcon('rau', 'Rau củ'), { src: 'assets/icons/res_rau_cu.png', alt: 'Rau củ' });
  for (const id of ['mang', 'rau']) assert.ok(existsSync(new URL(`../public/${resourceIcon(id, '').src}`, import.meta.url)));
  for (const [id, resource, oldResource] of [['thong', 'hat', 'dau'], ['oc_cho', 'hat', 'dau'], ['hanh_nhan', 'hat', 'dau'], ['tre', 'mang', 'rau']]) {
    const plant = getPlant(id), farm = rich();
    assert.equal(plant.reward.resource.type, resource); assert.ok(RESOURCES[resource]);
    const stall = STALLS.find(s => s.offers.some(o => o.resource === oldResource));
    const old = stall.offers.find(o => o.resource === oldResource), offer = stall.offers.find(o => o.resource === resource);
    assert.deepEqual({ ...offer, resource: oldResource }, old);
    const before = farm.wallet.get('coins'); assert.equal(farm.plantAt(0, id, epoch).ok, true);
    assert.equal(farm.wallet.get('coins'), before - plant.seedCost);
    const now = epoch + (plant.seasons.find(s => s > 0) ?? 4) * SEASON_MS;
    const harvested = farm.harvestAt(0, now); assert.equal(harvested.ok, true);
    assert.deepEqual(harvested.reward.resource, { type: resource, qty: plant.reward.resource.qty, lost: 0 });
    assert.equal(harvested.reward.coins, plant.reward.coins); assert.equal(harvested.reward.xp, plant.reward.xp);
    assert.equal(farm.inventory.get(oldResource), 0);
    farm.inventory.add(resource, offer.qty);
    const diamonds = farm.wallet.get('diamonds');
    assert.equal(farm.sellAtMarket(stall.id, resource, false, now).ok, true);
    assert.equal(farm.wallet.get('diamonds') - diamonds, old.diamonds);
    assert.equal(readFileSync(new URL(`../public/${resourceIcon(resource, RESOURCES[resource]).src}`, import.meta.url)).toString('ascii', 1, 4), 'PNG');
  }
});
