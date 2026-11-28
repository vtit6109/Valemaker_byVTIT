import test from 'node:test';
import assert from 'node:assert/strict';
import { Guide, GUIDE_STEPS } from '../src/systems/quests/guide.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { migrateSave } from '../src/save/migrateSave.ts';
import { TractorState } from '../src/systems/tractor/tractor.ts';

const epoch = 1800000000000;
test('hint PC chỉ rõ cách nhấp và giới hạn độ dài', () => {
  for (const { hint } of GUIDE_STEPS) {
    if (hint.includes('nhấp')) assert.match(hint, /Alt|trước mặt|đứng cạnh/);
    assert.ok(hint.length <= 90, `Hint dài ${hint.length} ký tự: ${hint}`);
  }
});
test('sổ tay chỉ tính đúng thứ tự, ô khác nhau, nhận thưởng một lần và lưu tiếp', () => {
  let guide = new Guide();
  guide.record({ type: 'water', id: 1 });
  assert.equal(guide.current().progress, 0);
  for (let step = 0; step < 8; step++) {
    const def = GUIDE_STEPS[step];
    guide.record({ type: 'wrong', id: 50 });
    for (let id = 0; id < def.target; id++) {
      guide.record({ type: def.event, id, item: def.item });
      guide.record({ type: def.event, id, item: def.item });
    }
    assert.equal(guide.current().progress, def.target);
    guide = Guide.importState(guide.exportState());
    assert.deepEqual(guide.claim(), def.reward);
    assert.equal(guide.claim(), null);
  }
  assert.equal(guide.current(), null);
});
test('migration v14 giữ save và bỏ qua sổ tay cho cấp 3 trở lên', () => {
  for (const level of [1, 3]) {
    const farm = new FarmState(epoch); farm.debugSetLevel(level);
    const snapshot = farm.exportState(); delete snapshot.guide;
    const raw = { version: 14, farm: snapshot, unlock: 0, tiles: [], objects: [], tractor: new TractorState(epoch).exportState(), teleport: { version: 1, posts: [] } };
    const migrated = migrateSave(raw, epoch);
    assert.equal(migrated.version, 15);
    assert.deepEqual(migrated.farm.guide, { step: level >= 3 ? 8 : 0, progress: [] });
    assert.equal(raw.version, 14);
  }
});
test('thao tác thật ghi tiến độ và thưởng sổ tay', () => {
  const farm = new FarmState(epoch, 10000, 100, 20);
  for (let id = 0; id < 4; id++) { farm.setTilled(id); assert.equal(farm.plantAt(id, 'cai_ngot', epoch).ok, true); }
  assert.equal(farm.guideCurrent().complete, true);
  assert.equal(farm.claimGuide().reward.coins, 20);
  for (let id = 0; id < 4; id++) assert.equal(farm.waterAt(id, epoch).ok, true);
  assert.equal(farm.claimGuide().reward.xp, 10);
  for (let id = 0; id < 4; id++) assert.equal(farm.harvestAt(id, epoch + 300000).ok, true);
  assert.equal(farm.claimGuide().reward.xp, 20);
  farm.inventory.add('rau', 100);
  assert.equal(farm.sellAtMarket('vuon_rau', 'rau', false, epoch + 300000).ok, true);
  assert.equal(farm.claimGuide().reward.medals, 2);
  assert.equal(farm.placeSprinklerAt(10, epoch + 300000).ok, true);
  assert.equal(farm.claimGuide().reward.xp, 30);
  for (let id = 0; id < 9; id++) farm.recordGuide({ type: 'tractor', id });
  assert.equal(farm.claimGuide().reward.coins, 50);
  assert.equal(farm.plantAt(11, 'oi_mat', epoch + 300000).ok, true);
  assert.equal(farm.claimGuide().reward.xp, 40);
  farm.debugSetLevel(5); farm.wallet.add({ diamonds: 35 });
  assert.equal(farm.buyExpansion(0, [0, 1]).ok, true);
  assert.equal(farm.claimGuide().reward.diamonds, 10);
  assert.equal(farm.guideCurrent(), null);
});

test('FarmState hoàn tất tám bước với 12 ô và bán rau lấy kim cương', t => {
  const farm = new FarmState(epoch, undefined, 100, 20);
  let now = epoch;
  const claim = () => assert.equal(farm.claimGuide().ok, true);
  const plant = ids => { for (const id of ids) { assert.equal(farm.setTilled(id), true); assert.equal(farm.plantAt(id, 'cai_ngot', now).ok, true); } };
  const ids = Array.from({ length: 12 }, (_, id) => id);
  plant(ids); claim();
  for (const id of ids) assert.equal(farm.waterAt(id, now).ok, true);
  claim(); now += 300000;
  for (const id of ids) assert.equal(farm.harvestAt(id, now).ok, true);
  claim();
  assert.equal(farm.sellAtMarket('vuon_rau', 'rau', false, now).ok, true); claim();
  assert.equal(farm.placeSprinklerAt(10, now).ok, true); claim();
  for (const id of ids.slice(0, 9)) farm.recordGuide({ type: 'tractor', id });
  claim();
  assert.equal(farm.plantAt(11, 'oi_mat', now).ok, true); claim();
  while (farm.wallet.get('diamonds') < 35 || farm.level < 5) {
    const cropIds = ids.slice(0, 10);
    plant(cropIds); now += 300000;
    for (const id of cropIds) assert.equal(farm.harvestAt(id, now).ok, true);
    while (farm.inventory.get('rau') >= 10 && farm.marketStatus('vuon_rau', now).lots > 0)
      assert.equal(farm.sellAtMarket('vuon_rau', 'rau', false, now).ok, true);
  }
  assert.equal(farm.buyExpansion(0, [0, 1]).ok, true); claim();
  assert.equal(farm.guideCurrent(), null);
  t.diagnostic(`Thời gian mô phỏng: ${(now - epoch) / 60000} phút`);
  assert.ok(now - epoch <= 30 * 60000, `thời gian mô phỏng: ${(now - epoch) / 60000} phút`);
});
