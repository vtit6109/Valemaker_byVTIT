import test from 'node:test';
import assert from 'node:assert/strict';
import { skyClockAt, regrowthDays } from '../src/sky/skyClock.js';

test('đồng hồ trời tất định và liên tục qua nửa đêm', () => {
  const epoch = 100000;
  assert.deepEqual(skyClockAt(epoch, epoch), { day: 1, hour: 9 });
  assert.deepEqual(skyClockAt(epoch + 3600000, epoch), { day: 5, hour: 9 });
  const before = skyClockAt(epoch + 562499, epoch), after = skyClockAt(epoch + 562500, epoch);
  assert.equal(before.day, 1); assert.ok(before.hour > 23.99);
  assert.deepEqual(after, { day: 2, hour: 0 });
  assert.deepEqual(skyClockAt(epoch + 1234, epoch), skyClockAt(epoch + 1234, epoch));
});
test('bù cỏ giới hạn 30 ngày và không chạy ngược', () => {
  assert.equal(regrowthDays  (3600000, 0), 4);
  assert.equal(regrowthDays(900000 * 50, 0), 30);
  assert.equal(regrowthDays(0, 1), 0);
  assert.equal(regrowthDays(100, NaN), 0);
});

test('cỏ đất trống mọc sau bốn ngày vắng mặt', async () => {
  const { createRegrowth } = await import('../src/world/Regrowth.js');
  const td = {
    NX: 2, NY: 2, DIRT: new Uint8Array([255, 0, 0, 0]), H: new Float32Array(4), HOLE: new Uint8Array(4),
    idx: (c, r) => r * 2 + c, inside: (c, r) => c >= 0 && r >= 0 && c < 2 && r < 2,
    onChange() {}, notify() {},
  };
  const grass = createRegrowth(td, {});
  grass.grow(regrowthDays(3600000, 0));
  assert.equal(td.DIRT[0], 0);
});
