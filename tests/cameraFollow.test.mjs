import test from 'node:test';
import assert from 'node:assert/strict';
import { createCameraFollow, createCursorMode, behindAlpha, wrapAngle, CAMERA_FOLLOW } from '../src/game/cameraFollow.ts';

const on = [true, true];
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(wrapAngle(a - b)) < eps, `${a} ≉ ${b}`);
// Vị trí camera ArcRotate: target + r(cos α, ·, sin α) → phải ngược hướng đi.
const offset = alpha => [Math.cos(alpha), Math.sin(alpha)];

test('T-057: camera đứng sau lưng hướng đi', () => {
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0.6, -0.8]]) {
    const [ox, oz] = offset(behindAlpha(dx, dz));
    near(ox, -dx); near(oz, -dz);
  }
});

test('T-057: đi liên tục thì camera xoay mượt về sau lưng, không nhảy', () => {
  const follow = createCameraFollow();
  let alpha = 0, t = 0; // camera ở +X, đi theo +Z → muốn alpha = -π/2
  const first = follow.step(alpha, t, 1 / 60, 0, 3, ...on);
  assert.ok(first < alpha && Math.abs(first - alpha) < 0.1, 'một frame chỉ xoay một chút');
  alpha = first;
  for (let i = 0; i < 480; i++) { t += 1000 / 60; alpha = follow.step(alpha, t, 1 / 60, 0, 3, ...on); }
  near(alpha, -Math.PI / 2, 0.05);
});

test('T-058: xoay êm theo phần đi ngang – đi thẳng không xoay, đi ngang xoay chậm', () => {
  const straight = createCameraFollow(); // camera ở +X, đi -X = đi thẳng ra xa camera
  assert.equal(straight.step(0, 0, 1 / 60, -3, 0, ...on), 0);
  const side = createCameraFollow();
  const turned = Math.abs(side.step(0, 0, 1, 0, 3, ...on)); // 1 giây đi ngang ở tốc độ đi bộ
  assert.ok(turned > 0.5 && turned < 1, `xoay ${turned} rad/giây – không giật đuổi theo`);
});

test('T-058: Alt bật/tắt chuột, mặc định theo việc đang làm', () => {
  const mode = createCursorMode();
  assert.equal(mode.update('play'), true, 'đi lại/làm ruộng: ẩn chuột');
  mode.toggle();
  assert.equal(mode.update('play'), false, 'Alt: hiện chuột');
  assert.equal(mode.update('aim'), false, 'đổi sang đặt đồ: hiện chuột, bỏ lựa chọn Alt cũ');
  mode.toggle();
  assert.equal(mode.update('aim'), true, 'Alt trong lúc đặt đồ: ẩn chuột');
  assert.equal(mode.update('panel'), false, 'mở bảng: luôn hiện chuột');
  mode.toggle();
  assert.equal(mode.update('panel'), false, 'Alt không tác dụng khi đang mở bảng');
  assert.equal(mode.update('play'), true, 'đóng bảng: về mặc định');
  assert.equal(mode.takeDeferredLock(), true, 'chờ nhấp canvas trước khi khóa lại');
  assert.equal(mode.takeDeferredLock(), false, 'chỉ hoãn một lần');
  mode.released();
  assert.equal(mode.update('play'), false, 'trình duyệt nhả chuột (Esc) thì giữ hiện chuột');
});

test('T-095: chỉ hoãn khóa khi đóng bảng về play', () => {
  const startup = createCursorMode();
  startup.update('panel'); startup.update('play');
  assert.equal(startup.takeDeferredLock(), false, 'bảng khởi động không đổi cách khóa lần đầu');
  const mode = createCursorMode();
  assert.equal(mode.update('play'), true);
  assert.equal(mode.takeDeferredLock(), false, 'vào game giữ cách khóa cũ');
  mode.update('panel'); mode.update('aim');
  assert.equal(mode.takeDeferredLock(), false);
  mode.update('panel'); mode.update('play');
  assert.equal(mode.takeDeferredLock(), true);
  mode.toggle(); assert.equal(mode.update('play'), false);
  mode.toggle(); assert.equal(mode.update('play'), true);
  assert.equal(mode.takeDeferredLock(), false, 'phím bật lại khóa ngay');
});

test('T-057: không xoay khi tắt, đứng yên, tự đi tới ô, hoặc đi lùi về phía camera', () => {
  for (const [vx, vz, opts] of [[0, 3, [false, true]], [0.1, 0.1, on], [0, 3, [true, false]], [3, 0, on]]) {
    const follow = createCameraFollow();
    assert.equal(follow.step(0, 0, 1 / 60, vx, vz, ...opts), 0); // camera ở +X; đi +X là đi lùi về camera
  }
});

test('T-057: người chơi tự xoay camera thì chờ rồi mới bám lại; dịch chuyển reset mốc', () => {
  const follow = createCameraFollow();
  let alpha = follow.step(0, 0, 1 / 60, 0, 3, ...on);
  alpha += 0.5; // chuột kéo camera
  assert.equal(follow.step(alpha, 100, 1 / 60, 0, 3, ...on), alpha);
  assert.equal(follow.step(alpha, 100 + CAMERA_FOLLOW.manualHoldMs - 1, 1 / 60, 0, 3, ...on), alpha);
  assert.notEqual(follow.step(alpha, 100 + CAMERA_FOLLOW.manualHoldMs + 1, 1 / 60, 0, 3, ...on), alpha);
  const other = createCameraFollow();
  other.step(0, 0, 1 / 60, 0, 0, ...on); other.reset();
  assert.notEqual(other.step(0.3, 10, 1 / 60, 0, 3, ...on), 0.3, 'sau reset không coi là tự xoay');
});
