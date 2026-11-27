import test from 'node:test';
import assert from 'node:assert/strict';
import { Gestures, TAP_PX, TAP_MS, LONG_PRESS_MS } from '../src/input/gestures.ts';

const event = (type, x = 0, y = 0, t = 0, id = 1) => ({ type, x, y, t, id });

test('tap: chỉ phát khi thả, dưới 10px và dưới 350ms', () => {
  const g = new Gestures();
  assert.equal(g.feed(event('down')), null);
  assert.equal(g.feed(event('move', 3, 4, 100)), null);
  assert.equal(g.feed(event('up', 3, 4, TAP_MS - 1)), 'tap');
  assert.equal(g.count, 0);
  assert.equal(g.feed(event('up', 3, 4, 349)), null, 'không phát tap lần hai');
});

test('ngưỡng tap dùng khoảng cách Euclid; đúng 10px là kéo', () => {
  const g = new Gestures();
  g.feed(event('down'));
  assert.equal(g.feed(event('up', 6, 8, 100)), 'drag');
  g.feed(event('down'));
  assert.equal(g.feed(event('up', TAP_PX - 0.01, 0, 100)), 'tap');
});

test('kéo rồi về tâm không biến thành tap; vị trí thả cũng được kiểm tra', () => {
  const g = new Gestures();
  g.feed(event('down'));
  assert.equal(g.feed(event('move', 20, 0, 50)), 'drag');
  assert.equal(g.feed(event('up', 0, 0, 100)), 'drag');
  g.feed(event('down'));
  assert.equal(g.feed(event('up', 20, 0, 50)), 'drag');
});

test('thời gian 350ms hết tap, 500ms là longPress; kéo lâu vẫn là drag', () => {
  for (const [t, expected] of [[TAP_MS, null], [LONG_PRESS_MS - 1, null], [LONG_PRESS_MS, 'longPress'], [2000, 'longPress']]) {
    const g = new Gestures(); g.feed(event('down'));
    assert.equal(g.feed(event('up', 0, 0, t)), expected);
  }
  const g = new Gestures(); g.feed(event('down'));
  assert.equal(g.feed(event('move', 0, 0, LONG_PRESS_MS)), 'longPress');
  assert.equal(g.feed(event('up', 15, 0, 1000)), 'drag');
});

test('hai ngón phân loại pinch; từng ngón thả không phát tap', () => {
  const g = new Gestures(); g.feed(event('down'));
  assert.equal(g.feed(event('down', 100, 0, 10, 2)), 'pinch');
  assert.equal(g.feed(event('move', 150, 0, 20, 2)), 'pinch');
  assert.equal(g.feed(event('up', 0, 0, 30)), 'pinch');
  assert.equal(g.feed(event('up', 100, 0, 40, 2)), 'pinch');
  assert.equal(g.count, 0);
});

test('ba ngón, thả khác thứ tự, hủy một ngón vẫn không có tap ở ngón còn lại', () => {
  const g = new Gestures();
  for (const id of [1, 2, 3]) g.feed(event('down', id * 30, 0, 0, id));
  assert.equal(g.feed(event('up', 60, 0, 20, 2)), 'pinch');
  assert.equal(g.feed(event('cancel', 90, 0, 30, 3)), null);
  assert.equal(g.feed(event('up', 30, 0, 40, 1)), 'pinch');
});

test('cancel, reset và sự kiện không có down không tạo thao tác; lượt sau tap bình thường', () => {
  const g = new Gestures();
  assert.equal(g.feed(event('move')), null);
  g.feed(event('down'));
  assert.equal(g.feed(event('cancel')), null);
  assert.equal(g.feed(event('up')), null);
  g.feed(event('down')); g.reset();
  assert.equal(g.count, 0);
  assert.equal(g.feed(event('up')), null);
  g.feed(event('down'));
  assert.equal(g.feed(event('up', 0, 0, 10)), 'tap');
});
