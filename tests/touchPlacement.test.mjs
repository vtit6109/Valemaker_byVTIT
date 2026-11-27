import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchPlacement } from '../src/game/touchPlacement.ts';

test('đặt đồ: idle → preview, kéo, xoay bốn hướng, confirm trả snapshot đúng một lần', () => {
  const state = new TouchPlacement();
  assert.equal(state.preview, null); assert.equal(state.confirm(), null);
  state.move(1, 2); state.rotate(); assert.equal(state.preview, null);
  state.selectTool(10); state.begin(4, 6);
  assert.deepEqual(state.preview, { c: 4, r: 6, rot: 0 });
  state.move(8, 9);
  for (const rot of [1, 2, 3, 0, 1]) { state.rotate(); assert.equal(state.preview.rot, rot); }
  assert.deepEqual(state.confirm(), { c: 8, r: 9, rot: 1 });
  assert.equal(state.preview, null); assert.equal(state.confirm(), null);
});

test('hủy hoặc đổi công cụ bỏ preview; xem trước lần sau và di chuyển đồ giữ hướng ban đầu', () => {
  const state = new TouchPlacement(); state.selectTool(10);
  state.begin(1, 2, 3); state.cancel(); assert.equal(state.confirm(), null);
  state.begin(3, 4, 3); state.move(5, 6);
  assert.deepEqual(state.preview, { c: 5, r: 6, rot: 3 });
  state.selectTool(1); assert.equal(state.preview, null); assert.equal(state.confirm(), null);
  state.selectTool(10); state.begin(7, 8); assert.equal(state.preview.rot, 0);
});
