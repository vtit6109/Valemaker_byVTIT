import test from 'node:test';
import assert from 'node:assert/strict';
import { stickyCell, stickySector, createAim, rayGroundT } from '../src/game/aimCell.ts';

test('T-066: ô đứng dính – sát mép không nhảy qua lại, đi hẳn sang ô mới mới đổi', () => {
  assert.deepEqual(stickyCell(5.5, 5.5, 0, 0, null), { c: 5, r: 5 });
  assert.deepEqual(stickyCell(6.1, 5.5, 0, 0, { c: 5, r: 5 }), { c: 5, r: 5 }, 'mới qua mép 0,1 m: giữ ô cũ');
  assert.deepEqual(stickyCell(6.3, 5.5, 0, 0, { c: 5, r: 5 }), { c: 6, r: 5 });
  assert.deepEqual(stickyCell(-0.5, 2.5, -10, 0, null), { c: 9, r: 2 }, 'tính theo gốc lưới X0');
});

test('T-066: hướng 8 ngả có trễ – xoay ít không đổi ô đích, xoay hẳn mới đổi', () => {
  const deg = d => d * Math.PI / 180;
  assert.equal(stickySector(deg(0), null), 0);
  assert.equal(stickySector(deg(30), null), 1);
  assert.equal(stickySector(deg(30), 0), 0, '30° vẫn giữ hướng thẳng (biên 22,5° + trễ)');
  assert.equal(stickySector(deg(40), 0), 1);
  assert.equal(stickySector(deg(-90), null), 6);
  assert.equal(stickySector(deg(179), 4), 4);
  assert.equal(stickySector(deg(-179), 4), 4, 'quanh ±180° không nhảy');
});

test('T-066: ô đích = ô đứng + 1 bước (đi bộ) hoặc 2 bước (máy kéo, vùng 3×3 ngay trước mũi xe)', () => {
  const aim = createAim();
  assert.deepEqual(aim.update(5.5, 5.5, 0, 0, 0), { c: 5, r: 6 });
  assert.deepEqual(aim.update(5.9, 5.8, 0.2, 0, 0), { c: 5, r: 6 }, 'nhích + xoay nhẹ: giữ ô');
  assert.deepEqual(aim.update(5.5, 5.5, Math.PI / 2, 0, 0), { c: 6, r: 5 });
  assert.deepEqual(aim.update(5.5, 5.5, Math.PI / 4, 0, 0, 2), { c: 7, r: 7 });
  aim.reset();
  assert.deepEqual(aim.update(5.5, 5.5, Math.PI, 0, 0, 2), { c: 5, r: 3 });
});

test('T-066: tia chuột – điểm chạm chính xác tới vài mm, không vượt qua mép', () => {
  // Đất phẳng y = 0, tia từ y = 10 đi xuống chéo rất thoải: y(t) = 10 - 0.05 t → chạm ở t = 200.
  const t = rayGroundT(s => 10 - 0.05 * s < 0);
  assert.ok(Math.abs(t - 200) < 0.01, `t = ${t}`);
  assert.ok(Number.isNaN(rayGroundT(() => false, 100)));
  assert.equal(rayGroundT(() => true), 0);
  const near = rayGroundT(s => 2 - 0.3 * s < 0);
  assert.ok(Math.abs(near - 2 / 0.3) < 0.001);
});

test('T-066 sửa 1: đang làm việc (khóa hướng) – nhân vật tự quay về tâm ô việc không kéo ô đích sang ô chéo', () => {
  const aim = createAim();
  assert.deepEqual(aim.update(0.05, 0.85, 0, 0, 0), { c: 0, r: 1 });
  const turned = Math.atan2(0.5 - 0.05, 1.5 - 0.85); // ~35°: quay về tâm ô (0,1)
  assert.deepEqual(aim.update(0.05, 0.85, turned, 0, 0, 1, true), { c: 0, r: 1 }, 'khóa: giữ ô thẳng');
  assert.deepEqual(aim.update(0.05, 0.85, turned, 0, 0, 1, false), { c: 0, r: 1 }, 'việc xong, chưa tự quay: vẫn ô thẳng');
  assert.deepEqual(aim.update(0.05, 0.85, turned + 0.2, 0, 0, 1, false), { c: 1, r: 1 }, 'không khóa: đổi sang chéo');
  assert.deepEqual(aim.update(0.05, 0.85, Math.PI / 2, 0, 0, 1, false), { c: 1, r: 0 }, 'quay hẳn 90°: đổi hướng');
});

test('T-070: máy kéo dùng trễ nhỏ – xe chạy gần thẳng (lệch 13°) thì vùng 3×3 về thẳng trước mũi xe', () => {
  const aim = createAim(), deg = Math.PI / 180;
  // Đang chéo (45°) rồi xe nắn lại gần thẳng 13°.
  aim.update(0.5, 0.5, 45 * deg, 0, 0, 2, false, 0.04);
  assert.deepEqual(aim.update(0.5, 0.5, 13 * deg, 0, 0, 2, false, 0.04), { c: 0, r: 2 });
  // Đi bộ giữ trễ cũ: 13° vẫn còn hướng chéo.
  const walk = createAim();
  walk.update(0.5, 0.5, 45 * deg, 0, 0, 1);
  assert.deepEqual(walk.update(0.5, 0.5, 13 * deg, 0, 0, 1), { c: 1, r: 1 });
});
