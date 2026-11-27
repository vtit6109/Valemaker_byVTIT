import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LEVEL, xpForLevel, levelFromXp, progressInLevel, itemLevelFromHarvests, itemProgress, itemCoinMultiplier, itemCoins } from '../src/systems/progression/levels.ts';

test('mốc cấp đầu đẹp và tổng XP tăng nghiêm ngặt tới cấp 1000', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(xpForLevel), [0, 100, 200, 300, 400]);
  for (let level = 2; level <= MAX_LEVEL; level++) {
    const xp = xpForLevel(level);
    assert.ok(xp > xpForLevel(level - 1));
    assert.equal(xp % 100, 0);
    assert.equal(levelFromXp(xp), level);
    assert.equal(levelFromXp(xp - 1), level - 1);
  }
  assert.equal(xpForLevel(1000), 3_000_000_000);
});

test('tiến độ cấp từ 0 đến 1, mốc mới về 0, đạt trần bằng 1', () => {
  assert.equal(levelFromXp(0), 1);
  assert.equal(progressInLevel(50), 0.5);
  assert.equal(progressInLevel(100), 0);
  assert.equal(progressInLevel(150), 0.5);
  assert.equal(levelFromXp(Number.MAX_SAFE_INTEGER), 1000);
  assert.equal(progressInLevel(Number.MAX_SAFE_INTEGER), 1);
});

test('công thức cấp vật phẩm và hệ số xu tăng chậm', () => {
  assert.deepEqual(itemProgress(0), { harvests: 0, level: 1, progress: 0 });
  assert.equal(itemLevelFromHarvests(4), 1);
  assert.deepEqual(itemProgress(5), { harvests: 5, level: 2, progress: 0 });
  assert.equal(itemProgress(10).progress, 1 / 3);
  assert.equal(itemLevelFromHarvests(20), 3);
  assert.equal(itemCoinMultiplier(0), 1);
  assert.equal(itemCoinMultiplier(5), 1.02);
  assert.equal(itemLevelFromHarvests(Number.MAX_SAFE_INTEGER), 1000);
  assert.equal(itemProgress(Number.MAX_SAFE_INTEGER).progress, 1);
});

test('XP, cấp và số lần thu hoạch không hợp lệ bị từ chối', () => {
  for (const bad of [-1, NaN, Infinity]) {
    assert.throws(() => levelFromXp(bad), RangeError);
    assert.throws(() => progressInLevel(bad), RangeError);
    assert.throws(() => itemProgress(bad), RangeError);
  }
  for (const bad of [0, -1, 2.5, 1001, NaN, Infinity]) assert.throws(() => xpForLevel(bad), RangeError);
});

test('xu cấp vật phẩm dùng phép nhân nguyên trước khi chia: cấp 9 base 50 = 58', () => {
  const count = 5 * (9 - 1) ** 2;
  assert.equal(itemLevelFromHarvests(count), 9);
  assert.equal(itemCoins(50, count), 58);
  for (let level = 1; level <= MAX_LEVEL; level++) {
    assert.equal(itemCoins(50, 5 * (level - 1) ** 2), 49 + level);
  }
});
