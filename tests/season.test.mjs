import test from 'node:test';
import assert from 'node:assert/strict';
import { SEASON_MS, SEASON_NAMES, seasonAt } from '../src/systems/progression/season.ts';

const epoch = 1_800_000_000_000;

test('mùa dài 17 phút, bắt đầu từ Xuân và lặp Xuân → Hạ → Thu → Đông', () => {
  assert.equal(SEASON_MS, 17 * 60_000);
  assert.deepEqual(SEASON_NAMES, ['Xuân', 'Hạ', 'Thu', 'Đông']);
  for (let i = 0; i < 12; i++) {
    assert.deepEqual(seasonAt(epoch + i * SEASON_MS, epoch), { season: i % 4, progress: 0, msLeft: SEASON_MS });
  }
});

test('tiến độ và thời gian còn lại đúng tại giữa và ngay trước ranh giới mùa', () => {
  assert.deepEqual(seasonAt(epoch + SEASON_MS / 2, epoch), { season: 0, progress: 0.5, msLeft: SEASON_MS / 2 });
  const end = seasonAt(epoch + SEASON_MS - 1, epoch);
  assert.equal(end.season, 0);
  assert.equal(end.msLeft, 1);
  assert.ok(end.progress < 1 && end.progress > 0.99);
});

test('nhảy thời gian offline nhiều năm vẫn trả mùa từ mốc epoch', () => {
  assert.deepEqual(seasonAt(epoch + SEASON_MS * 4003 + 1234, epoch), { season: 3, progress: 1234 / SEASON_MS, msLeft: SEASON_MS - 1234 });
});

test('thời gian trước epoch giữ đầu Xuân; mốc không hợp lệ bị từ chối', () => {
  assert.deepEqual(seasonAt(epoch - 1000, epoch), seasonAt(epoch, epoch));
  for (const invalid of [NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => seasonAt(invalid, epoch), RangeError);
    assert.throws(() => seasonAt(epoch, invalid), RangeError);
  }
});
