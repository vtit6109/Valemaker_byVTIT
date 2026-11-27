import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, ALLOWED_BUILDINGS, isBuyable } from '../src/systems/features.ts';
import { Quests } from '../src/systems/quests/quests.ts';
import { QUEST_ITEMS, QUEST_TIERS } from '../src/systems/quests/data.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';

test('T-086: chỉ sáu công trình hỗ trợ được phép mua', () => {
  assert.deepEqual(FEATURES, { animals: false, processing: false, decor: false });
  assert.equal(ALLOWED_BUILDINGS.length, 6);
  for (const id of ALLOWED_BUILDINGS) assert.equal(isBuyable('building', id), true);
  for (const [kind, id] of [['animal', 'ga_mo'], ['building', 'bld_nha_go_4x4'], ['building', 'bld_may_ep_2x1'], ['decor', 'deco_chau_hoa_1x1'], ['furniture', 'fur_bep']]) assert.equal(isBuyable(kind, id), false);
});

test('T-086: thay nhiệm vụ vật nuôi chưa hoàn thành khi nạp, giữ thưởng hoàn thành', () => {
  const epoch = 1800000000000, context = { epoch, now: epoch, assetIds: QUEST_ITEMS.map(item => item.id) };
  const snapshot = new Quests(12, 10, context).exportState();
  const animal = QUEST_ITEMS.find(item => 'food' in item && item.requiredLevel <= 10);
  const goal = { itemId: animal.id, target: QUEST_TIERS[0].harvests, done: 0 };
  snapshot.active[0] = { id: 1, tier: 0, goals: [goal], startedAt: epoch, expiresAt: epoch + 2 * SEASON_MS };
  snapshot.active[1] = { id: 2, tier: 0, goals: [{ ...goal, done: goal.target }], startedAt: epoch, expiresAt: epoch + 2 * SEASON_MS };
  const saved = structuredClone(snapshot), loaded = Quests.importState(snapshot, 10, context);
  assert.deepEqual(snapshot, saved);
  assert.notEqual(loaded.list()[0].id, 1);
  assert.deepEqual(loaded.list()[1], saved.active[1]);
  assert.ok(loaded.rewardFor(2));
  for (let i = 0; i < 200; i++) {
    const q = new Quests(i, 100, context);
    assert.ok(q.list().every(card => card.goals.every(g => !('food' in QUEST_ITEMS.find(item => item.id === g.itemId)))));
  }
});
