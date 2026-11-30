import test from 'node:test';
import assert from 'node:assert/strict';
import { questCapacity, questReward, Quests } from '../src/systems/quests/quests.ts';
import { QUEST_ITEMS, QUEST_TIERS } from '../src/systems/quests/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';
import { getPlant } from '../src/systems/farming/data.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';

const epoch = 1_800_000_000_000;
const cai = getPlant('cai_ngot'), cuc = getPlant('cuc_suong'), sao = getPlant('sao_hong'), bi = getPlant('bi_do');
const caiMs = cai.growthSeconds * 1000, cucMs = cuc.cycleSeconds * 1000;
const clone = value => JSON.parse(JSON.stringify(value));
function farm() { return new FarmState(epoch, 10000, 100, 20); }
const allAssets = QUEST_ITEMS.map(item => item.id);
function withQuest(f, goals, tier = 0) {
  const s = f.exportState();
  s.quests.active[0] = { id: 1, tier, startedAt: epoch, expiresAt: epoch + 2 * SEASON_MS, goals: goals.map(itemId => ({ itemId, target: Math.min(QUEST_TIERS[tier].harvests, questCapacity(QUEST_ITEMS.find(item => item.id === itemId), epoch, epoch + 2 * SEASON_MS, epoch)), done: 0 })) };
  return FarmState.importState(s, { assetIds: allAssets });
}

test('seed lặp được, luôn 3 nhiệm vụ, 1–3 món khác nhau đã mở khóa; đủ bốn nhóm và bậc', () => {
  const seen = new Set(), tiers = new Set(), counts = new Set();
  for (const level of [1, 2, 4, 8]) for (let seed = 0; seed < 250; seed++) {
    const a = new Quests(seed, level), b = new Quests(seed, level);
    assert.deepEqual(a.exportState(), b.exportState());
    assert.equal(a.list().length, 3);
    for (const quest of a.list()) {
      if (level <= 2) { assert.ok(quest.tier < 3); assert.ok(quest.goals.every(g => g.target <= 10)); }
      tiers.add(quest.tier); counts.add(quest.goals.length);
      assert.equal(new Set(quest.goals.map(g => g.itemId)).size, quest.goals.length);
      for (const g of quest.goals) {
        const def = QUEST_ITEMS.find(item => item.id === g.itemId);
        assert.ok(def.requiredLevel <= level); seen.add(def.id);
        assert.equal(g.target, Math.min(QUEST_TIERS[quest.tier].harvests, questCapacity(def, 0, 2 * SEASON_MS, 0)));
        assert.equal(g.done, 0);
      }
    }
  }
  assert.deepEqual([...tiers].sort(), [0, 1, 2, 3]);
  assert.deepEqual([...counts].sort(), [1, 2, 3]);
  assert.deepEqual([...seen].sort(), QUEST_ITEMS.filter(item => !('food' in item) && item.requiredLevel <= 8 && questCapacity(item, 0, 2 * SEASON_MS, 0)).map(item => item.id).sort());
  assert.deepEqual(QUEST_TIERS.map(t => t.medals), [4, 8, 12, 20]);
});

test('thu cây/hoa/quả/con vật tăng đúng một lần, mọi nhiệm vụ cần món đó cùng tăng', () => {
  let f = withQuest(farm(), ['cai_ngot', 'oi_mat']);
  const s = f.exportState();
  s.quests.active[1].goals = [{ itemId: 'cai_ngot', target: QUEST_TIERS[s.quests.active[1].tier].harvests, done: 0 }];
  s.quests.active[2] = { id: 3, tier: 0, goals: [{ itemId: 'cuc_suong', target: 3, done: 0 }] };
  f = FarmState.importState(s, { assetIds: allAssets });
  f.inventory.setCapacity('rau', 0); // Full storage does not cancel a real harvest.
  f.setTilled(2); f.plantAt(2, 'cai_ngot', epoch);
  f.plantAt(3, 'oi_mat', epoch); f.plantAt(4, 'cuc_suong', epoch);
  f.buyAnimalAt(5, 'vit_co', epoch);
  f.inventory.setCapacity('rau', 3); f.inventory.add('rau', 3); f.feedAt(5, epoch);
  const initial = f.questList();
  assert.equal(f.harvestAt(2, epoch).ok, false);
  assert.deepEqual(f.questList(), initial);
  f.inventory.setCapacity('rau', f.inventory.get('rau') + 1); // T-055: còn 1 chỗ mới thu được
  assert.equal(f.harvestAt(2, epoch + caiMs).reward.resource.lost, cai.reward.resource.qty - 1);
  assert.equal(f.questList()[0].goals[0].done, 1);
  assert.equal(f.questList()[1].goals[0].done, 1);
  assert.equal(f.harvestAt(3, epoch + SEASON_MS).ok, true);
  assert.equal(f.harvestAt(5, epoch + SEASON_MS).ok, true);
  assert.deepEqual(f.questList()[0].goals.map(g => g.done), [1, 1]);
  assert.equal(f.harvestAt(4, epoch + SEASON_MS).ok, true);
  assert.equal(f.questList()[2].goals[0].done, 1);
  const after = f.questList();
  for (const id of [2, 3, 4, 5]) assert.equal(f.harvestAt(id, epoch + SEASON_MS).ok, false);
  assert.deepEqual(f.questList(), after);
  f.removeTile(3); f.removeTile(4); f.removeTile(5);
  assert.deepEqual(f.questList(), after);
});

test('nhận thưởng đủ bốn bậc đúng một lần, thay đúng một nhiệm vụ và giữ hai nhiệm vụ kia', () => {
  for (let tier = 0; tier < 4; tier++) {
    const base = farm(), s = base.exportState(), target = QUEST_TIERS[tier].harvests;
    s.quests.active[0] = { id: 1, tier, startedAt: epoch, expiresAt: epoch + 2 * SEASON_MS, goals: [{ itemId: 'cai_ngot', target, done: target }] };
    const reward = questReward(s.quests.active[0]);
    s.xp = xpForLevel(2) - reward.xp;
    if (s.xp < 0) s.xp = 0;
    const f = FarmState.importState(s), before = f.exportState();
    assert.deepEqual(f.claimQuest(1), { ok: true, reward: { medals: reward.medals, xp: reward.xp } });
    assert.equal(f.wallet.get('medals'), reward.medals);
    assert.equal(f.xp, before.xp + reward.xp);
    assert.equal(f.questList().length, 3);
    assert.equal(f.questList()[0].id, 4);
    assert.deepEqual(f.questList().slice(1), before.quests.active.slice(1));
    assert.ok(f.questList()[0].goals.every(g => g.done === 0));
    const after = f.exportState();
    assert.equal(f.claimQuest(1).ok, false);
    assert.equal(f.claimQuest(-1).ok, false);
    assert.deepEqual(f.exportState(), after);
  }
});

test('T-090: XP theo mục tiêu đã lưu và công sức thu hoạch', () => {
  for (const level of [1, 10, 20, 30]) {
    let xp = 0, harvestXp = 0;
    for (let seed = 0; seed < 200; seed++) for (const card of new Quests(seed, level).list()) {
      xp += questReward(card).xp;
      harvestXp += card.goals.reduce((sum, g) => sum + g.target * QUEST_ITEMS.find(item => item.id === g.itemId).reward.xp, 0);
    }
    assert.ok(xp / harvestXp >= 0.25 && xp / harvestXp <= 0.40);
  }
  const card = itemId => ({ id: 1, tier: 2, goals: [{ itemId, target: 10, done: 0 }], startedAt: epoch, expiresAt: epoch + 2 * SEASON_MS });
  assert.ok(questReward(card('dau_tay')).xp >= 5 * questReward(card('cai_ngot')).xp);
  const state = farm().exportState();
  state.quests.active[0] = card('cai_ngot');
  state.quests.active[0].tier = 3;
  state.quests.active[0].goals[0].target = 16;
  const loaded = FarmState.importState(state);
  assert.equal(loaded.questList()[0].goals[0].target, 16);
  assert.equal(questReward(loaded.questList()[0]).xp, Math.round(16 * cai.reward.xp * 0.4));
});

test('đạt đích thì chờ nhận, không tích lũy tiến độ cho nhiệm vụ chưa sinh; seed tiếp tục sau JSON', () => {
  const q = new Quests(912, 8), id = q.list()[0].id;
  for (const goal of q.list()[0].goals) for (let n = 0; n < goal.target + 10; n++) q.recordHarvest(goal.itemId);
  assert.ok(q.rewardFor(id));
  const snap = q.exportState(), a = Quests.importState(clone(snap), 8);
  assert.ok(q.claim(id, 8)); assert.ok(a.claim(id, 8));
  assert.deepEqual(a.exportState(), q.exportState());
  assert.ok(a.list()[0].goals.every(g => g.done === 0));
  const detached = q.list(); detached[0].goals[0].done = 99;
  assert.notDeepEqual(detached, q.list());
});

test('nhận sớm hoặc thưởng tràn số không đổi seed, nhiệm vụ, ví hay XP', () => {
  const f = farm(), before = f.exportState();
  assert.equal(f.claimQuest(1).ok, false); assert.deepEqual(f.exportState(), before);
  for (const field of ['medals', 'xp', 'nextId']) {
    const s = f.exportState();
    const q = s.quests.active[0]; q.goals.forEach(g => { g.done = g.target; });
    if (field === 'medals') s.wallet.medals = Number.MAX_SAFE_INTEGER;
    if (field === 'xp') s.xp = Number.MAX_SAFE_INTEGER;
    if (field === 'nextId') s.quests.nextId = Number.MAX_SAFE_INTEGER;
    const full = FarmState.importState(s), original = full.exportState();
    assert.equal(full.claimQuest(q.id).ok, false); assert.deepEqual(full.exportState(), original);
  }
});

test('từ chối snapshot nhiệm vụ hỏng, món chưa mở khóa, trùng ID/món, bậc và đích giả', () => {
  const original = farm().exportState();
  for (const mutate of [
    s => { delete s.quests; }, s => { s.quests.seed = -1; }, s => { s.quests.seed = 2 ** 32; },
    s => { s.quests.nextId = 3; }, s => { s.quests.active.pop(); },
    s => { s.quests.active[1].id = 1; }, s => { s.quests.active[0].tier = 4; },
    s => { s.quests.active[0].goals = []; }, s => { s.quests.active[0].goals[0].itemId = 'sai'; },
    s => { s.quests.active[0].goals[0].itemId = 'bo_vang'; },
    s => { s.quests.active[0].goals[0].target++; }, s => { s.quests.active[0].goals[0].done = -1; },
    s => { const g = s.quests.active[0].goals[0]; g.done = g.target + 1; },
    s => { const g = s.quests.active[0].goals[0]; s.quests.active[0].goals = [g, { ...g }]; },
  ]) { const s = clone(original); mutate(s); assert.throws(() => FarmState.importState(s), RangeError); }
});

test('vòi giá 2 huy chương chiếm ô, chặn cuốc/trồng/con vật/chồng vòi; lỗi nguyên tử', () => {
  const f = farm(), before = f.exportState();
  assert.equal(f.placeSprinklerAt(42, epoch).ok, false);
  assert.deepEqual(f.exportState(), before);
  f.wallet.add({ medals: 4 });
  f.setTilled(42);
  assert.equal(f.placeSprinklerAt(42, epoch).ok, true);
  assert.equal(f.wallet.get('medals'), 2);
  assert.equal(f.getTile(42).tilled, false);
  const placed = f.exportState();
  assert.equal(f.setTilled(42), false); assert.equal(f.setTilled(42, false), false);
  assert.equal(f.plantAt(42, 'cai_ngot', epoch).ok, false);
  assert.equal(f.plantAt(42, 'oi_mat', epoch).ok, false);
  assert.equal(f.buyAnimalAt(42, 'vit_co', epoch).ok, false);
  assert.equal(f.placeSprinklerAt(42, epoch).ok, false);
  assert.deepEqual(f.exportState(), placed);
  f.plantAt(43, 'cuc_suong', epoch);
  f.buyAnimalAt(44, 'vit_co', epoch);
  for (const id of [43, 44, -1, NaN]) {
    const snapshot = f.exportState();
    assert.equal(f.placeSprinklerAt(id, epoch).ok, false);
    assert.deepEqual(f.exportState(), snapshot);
  }
  const unconfigured = new FarmState(epoch); unconfigured.wallet.add({ medals: 2 });
  assert.equal(unconfigured.placeSprinklerAt(42, epoch).ok, false);
});

test('vùng 3×3 đủ 9 ô, không quấn sang hàng bên kia ở mép lưới', () => {
  const f = farm(); f.wallet.add({ medals: 10 });
  f.placeSprinklerAt(42, epoch);
  for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
    assert.equal(f.isWetAt(row * 20 + col, epoch), Math.abs(row - 2) <= 1 && Math.abs(col - 2) <= 1);
  }
  f.placeSprinklerAt(99, epoch);
  assert.equal(f.isWetAt(80, epoch), false);
  assert.equal(f.isWetAt(100, epoch), false);
  assert.equal(f.isWetAt(98, epoch), true);
  f.placeSprinklerAt(0, epoch);
  assert.equal(f.isWetAt(19, epoch), false);
  assert.equal(f.isWetAt(21, epoch), true);
  assert.equal(f.isWetAt(42, epoch - 1), false);
});

test('cây ngắn ngày chín gấp đôi cả offline, vòng đọc không sửa state hay cộng tưới hai lần', () => {
  const f = farm(); f.wallet.add({ medals: 2 }); f.placeSprinklerAt(42, epoch);
  for (const id of [41, 45]) { f.setTilled(id); f.plantAt(id, 'cai_ngot', epoch); }
  const before = f.exportState();
  assert.equal(f.growthAt(41, epoch + (caiMs / 4)), 0.5);
  assert.equal(f.growthAt(45, epoch + (caiMs / 4)), 0.25);
  assert.equal(f.growthAt(41, epoch + (caiMs / 2)), 1);
  assert.equal(f.growthAt(45, epoch + (caiMs / 2)), 0.5);
  assert.deepEqual(f.exportState(), before);
  f.waterAt(41, epoch + (caiMs / 4)); f.waterAll(epoch + (caiMs / 3));
  assert.equal(f.growthAt(41, epoch + (caiMs / 2 - 1)) < 1, true);
  assert.equal(f.growthAt(41, epoch + (caiMs / 2)), 1);
  const restored = FarmState.importState(clone(f.exportState()));
  assert.equal(restored.harvestAt(41, epoch + 365 * 86400000).ok, true);
  assert.equal(restored.harvestAt(41, epoch + 365 * 86400000).ok, false);
  restored.setTilled(41); restored.plantAt(41, 'cai_ngot', epoch + 365 * 86400000);
  assert.equal(restored.growthAt(41, epoch + 365 * 86400000 + (caiMs / 2)), 1);
});

test('đặt rồi dỡ giữa chu kỳ giữ đúng thời gian ướt quá khứ, không tưới ngược hay tặng xung nước', () => {
  const f = farm(); f.wallet.add({ medals: 2 });
  f.setTilled(41); f.plantAt(41, 'cai_ngot', epoch);
  f.placeSprinklerAt(42, epoch + 30000);
  assert.equal(f.growthAt(41, epoch + 40000), 50000 / caiMs);
  assert.equal(f.removeTile(42, epoch + 40000), true);
  assert.equal(f.wallet.get('medals'), 0);
  assert.equal(f.isWetAt(41, epoch + 40000), false);
  assert.equal(f.growthAt(41, epoch + 60000), 70000 / caiMs);
  const restored = FarmState.importState(clone(f.exportState()));
  assert.equal(restored.growthAt(41, epoch + caiMs - 10000), 1);
  assert.equal(restored.setTilled(42), true);
});

test('hai vòi chồng vùng chỉ ×2, dỡ một vẫn ướt, dỡ hết giữ lịch sử qua JSON', () => {
  const f = farm(); f.wallet.add({ medals: 4 });
  f.setTilled(42); f.plantAt(42, 'cai_ngot', epoch);
  f.placeSprinklerAt(41, epoch); f.placeSprinklerAt(43, epoch + 10000);
  assert.equal(f.growthAt(42, epoch + 20000), 40000 / caiMs);
  f.removeTile(41, epoch + 20000);
  assert.equal(f.isWetAt(42, epoch + 30000), true);
  assert.equal(f.growthAt(42, epoch + 30000), 60000 / caiMs);
  f.removeTile(43, epoch + 30000);
  const restored = FarmState.importState(clone(f.exportState()));
  assert.equal(restored.growthAt(42, epoch + caiMs - 30000), 1);
});

test('hoa luôn ướt tăng đủ xu qua nhiều lứa/offline; không đổi mùa cây quả hay sản xuất vật nuôi', () => {
  const f = farm(), s = f.exportState(); s.xp = xpForLevel(4);
  const g = FarmState.importState(s); g.wallet.add({ medals: 2 }); g.placeSprinklerAt(42, epoch);
  g.plantAt(41, 'sao_hong', epoch); // 10 minutes: longer than a manual water pulse.
  g.plantAt(43, 'oi_mat', epoch); g.buyAnimalAt(22, 'vit_co', epoch);
  assert.equal(g.growthAt(41, epoch + 300000), 0.5);
  assert.equal(g.growthAt(43, epoch + 300000), 0);
  assert.equal(g.growthAt(22, epoch + SEASON_MS), 0);
  assert.equal(g.harvestAt(41, epoch + 86400000).reward.coins, 2 * sao.reward.coins);
  assert.equal(g.harvestAt(41, epoch + 86400000 + 600000).reward.coins, 2 * sao.reward.coins);
  assert.equal(g.growthAt(43, epoch + SEASON_MS), 1);
  const restored = FarmState.importState(clone(g.exportState()));
  assert.equal(restored.harvestAt(41, epoch + 86400000 + 1200000).reward.coins, 2 * sao.reward.coins);
});

test('hoa đặt/dỡ giữa lứa giữ thưởng ướt chính xác; tưới tay trong vùng không nhân chồng', () => {
  const f = farm(); f.wallet.add({ medals: 4 }); f.plantAt(41, 'cuc_suong', epoch);
  f.placeSprinklerAt(42, epoch + 60000);
  f.removeTile(42, epoch + 120000);
  assert.equal(f.harvestAt(41, epoch + cucMs).reward.coins, Math.floor(cuc.reward.coins * (1 + 60000 / cucMs)));
  f.placeSprinklerAt(42, epoch + cucMs);
  f.waterAt(41, epoch + cucMs + 60000);
  f.waterAll(epoch + cucMs + 120000);
  assert.equal(f.harvestAt(41, epoch + 2 * cucMs).reward.coins, 2 * cuc.reward.coins);
});

test('vòi từ chối thời gian lùi và snapshot hỏng/chồng ô/lưới sai, không sửa state', () => {
  const f = farm(); f.wallet.add({ medals: 4 }); f.placeSprinklerAt(42, epoch + 1000);
  f.setTilled(41); f.plantAt(41, 'cai_ngot', epoch + 2000);
  const before = f.exportState();
  assert.equal(f.removeTile(42), false);
  assert.equal(f.removeTile(42, epoch), false);
  assert.equal(f.removeTile(42, epoch + 1000), false);
  assert.equal(f.placeSprinklerAt(40, epoch).ok, false);
  assert.deepEqual(f.exportState(), before);
  for (const mutate of [
    s => { s.gridWidth = 0; }, s => { s.gridWidth = -1; }, s => { s.gridWidth = 1.5; },
    s => { s.tiles[42].sprinkler.placedAt = epoch - 1; },
    s => { s.tiles[42].sprinkler = null; }, s => { s.tiles[42].tilled = true; },
    s => { s.tiles[42].crop = s.tiles[41].crop; },
    s => { s.version = 4; },
  ]) { const s = clone(before); mutate(s); assert.throws(() => FarmState.importState(s)); }
  assert.throws(() => f.setGridWidth(21));
  const detached = f.getTile(42); detached.sprinkler.placedAt = 0;
  assert.deepEqual(f.exportState(), before);
});

test('tưới liên tục vượt cửa sổ 5 phút: Bí đỏ đủ 30 phút thay vì 60 phút; không mất ẩm tưới tay khi dỡ', () => {
  const s = farm().exportState(); s.xp = xpForLevel(8);
  const f = FarmState.importState(s), planted = epoch + SEASON_MS;
  f.wallet.add({ medals: 4 }); f.placeSprinklerAt(42, planted);
  for (const id of [41, 45]) { f.setTilled(id); f.plantAt(id, 'bi_do', planted); }
  const saved = FarmState.importState(clone(f.exportState()));
  assert.equal(saved.growthAt(41, planted + bi.growthSeconds * 500), 1);
  assert.equal(saved.growthAt(45, planted + bi.growthSeconds * 500), 0.5);
  f.waterAt(41, planted + 60000);
  f.removeTile(42, planted + 120000);
  assert.equal(f.isWetAt(41, planted + 359999), true);
  assert.equal(f.isWetAt(41, planted + 360000), false);
  assert.equal(f.growthAt(41, planted + 400000), 760000 / (bi.growthSeconds * 1000));
});

test('ID lớn nhất vẫn giới hạn đúng 9 ô, không treo khi tính hàng lân cận', () => {
  const f = new FarmState(epoch, 200, 100, 1); f.wallet.add({ medals: 2 });
  assert.equal(f.placeSprinklerAt(Number.MAX_SAFE_INTEGER, epoch).ok, true);
  assert.equal(f.isWetAt(Number.MAX_SAFE_INTEGER - 1, epoch), true);
  assert.equal(f.removeTile(Number.MAX_SAFE_INTEGER, epoch), true);
});


test('nạp nhiệm vụ khi không có món phù hợp giữ thẻ và không đổi trạng thái', () => {
  const context = { epoch: 0, now: 0, assetIds: [] };
  const saved = new Quests(12, 1).exportState();
  const quests = Quests.importState(clone(saved), 1, context);
  assert.deepEqual(quests.exportState(), saved);
  assert.equal(quests.change(saved.active[0].id, 1, 0), false);
  quests.refresh(1, 2 * SEASON_MS);
  assert.deepEqual(quests.exportState(), saved);
  quests.debugComplete();
  const complete = quests.exportState();
  assert.equal(quests.claim(complete.active[0].id, 1, 0), false);
  assert.deepEqual(quests.exportState(), complete);
});

test('thẻ mới tránh trùng chữ ký qua seed, nhận thưởng và đổi nhiệm vụ', () => {
  const signature = q => `${q.tier}:${q.goals.map(g => `${g.itemId}:${g.target}`).sort().join(',')}`;
  for (const mode of ['claim', 'change']) for (const level of [1, 3, 10]) for (let seed = 0; seed < 200; seed++) {
    const q = new Quests(seed, level);
    const check = () => assert.equal(new Set(q.list().map(signature)).size, 3, `level=${level} seed=${seed}`);
    check();
    for (let i = 0; i < 20; i++) {
      const id = q.list()[i % 3].id;
      if (mode === 'claim') { q.debugComplete(); assert.equal(q.claim(id, level, 0), true); }
      else assert.equal(q.change(id, level, 0), true);
      check();
    }
  }
});

test('pool một món đổi tier và save cũ có thẻ trùng được giữ nguyên', () => {
  const context = { epoch: 0, now: 0, assetIds: ['cai_ngot'] };
  const q = new Quests(4, 1, context);
  assert.equal(new Set(q.list().map(card => card.tier)).size, 3);
  const state = q.exportState();
  state.active[1] = { ...clone(state.active[0]), id: state.active[1].id };
  const loaded = Quests.importState(state, 1, context);
  assert.deepEqual(loaded.list(), state.active);
  assert.equal(loaded.change(state.active[0].id, 1, 0), true);
  assert.notEqual(loaded.list()[0].tier, loaded.list()[1].tier);
});
