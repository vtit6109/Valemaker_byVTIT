import test from 'node:test';
import assert from 'node:assert/strict';
import { arcDir, moonPhase, moonIllumination, moonDir, nightLight, moonLitDir, headingDeg, weatherLightLevel, LUNAR_DAYS } from '../src/sky/celestial.ts';

test('T-059: mặt trời mọc Đông, trưa cao phía Bắc, lặn Tây', () => {
  assert.ok(arcDir(6).x > 0.9 && Math.abs(arcDir(6).y) < 0.01);
  assert.ok(arcDir(12).y > 0.7 && arcDir(12).z > 0);
  assert.ok(arcDir(18).x < -0.9);
  assert.ok(arcDir(0).y < 0, 'nửa đêm mặt trời dưới chân trời');
});

test('T-059: pha trăng xoay vòng – có đêm trăng tròn và đêm không trăng', () => {
  assert.ok(Math.abs(moonPhase(1, 0) - 0.5) < 1e-9, 'ngày 1 trăng tròn');
  assert.ok(Math.abs(moonPhase(1 + LUNAR_DAYS, 0) - 0.5) < 1e-9, 'lặp lại sau một chu kỳ');
  assert.ok(Math.abs(moonPhase(1 + LUNAR_DAYS / 2, 0)) < 1e-9 || Math.abs(moonPhase(1 + LUNAR_DAYS / 2, 0) - 1) < 1e-9, 'nửa chu kỳ sau là không trăng');
  assert.equal(moonIllumination(0.5), 1);
  assert.ok(moonIllumination(0) < 1e-9);
  assert.ok(Math.abs(moonIllumination(0.25) - 0.5) < 1e-9);
});

test('T-059: trăng tròn ở trên trời lúc nửa đêm, không trăng thì nửa đêm không có trăng', () => {
  assert.ok(moonDir(0, 0.5).y > 0.5, 'trăng tròn lên cao lúc nửa đêm');
  assert.ok(moonDir(0, 0).y < 0, 'không trăng: trăng đi cùng mặt trời, đêm không thấy');
  assert.ok(moonDir(14, 0.25).y > 0 && moonDir(21, 0.25).y > 0 && moonDir(1, 0.25).y < 0, 'thượng huyền: chiều đã lên, lặn lúc nửa đêm');
});

test('T-059: ánh sáng đêm theo trăng – tròn sáng, không trăng chỉ ánh sao mờ', () => {
  const full = nightLight(0.8, 1), none = nightLight(-0.5, 1), dark = nightLight(0.8, 0);
  assert.ok(full.moonWeight === 1 && full.light > 0.9 && full.moonVis === 1);
  assert.ok(none.moonWeight === 0 && none.moonVis === 0 && none.light === 0.66, 'trăng dưới chân trời');
  assert.ok(dark.moonWeight === 0 && dark.light === 0.66, 'đêm không trăng');
  assert.ok(nightLight(0.8, 0.15).moonWeight > 0 && nightLight(0.8, 0.15).moonWeight < 1, 'hướng sáng đổi dần, không bật/tắt');
  assert.ok(nightLight(0.8, 0.5).light < full.light, 'trăng khuyết mờ hơn');
});

test('T-082: sàn sáng đêm và hạt thời tiết, chuyển sáng liên tục', () => {
  for (let y = -1; y <= 1; y += 0.05) {
    for (const illumination of [0, 0.25, 0.5, 1]) {
      const light = nightLight(y, illumination).light;
      assert.ok(light >= 0.66 && light <= 1.2 + 1e-9);
    }
    assert.ok(weatherLightLevel(y) >= 0.35 && weatherLightLevel(y) <= 1);
  }
  assert.equal(weatherLightLevel(-0.8), 0.35);
  assert.equal(weatherLightLevel(0.8), 1);
  assert.ok(Math.abs(weatherLightLevel(-0.01) - weatherLightLevel(-0.010001)) < 0.00001);
});

test('T-059: phần sáng của trăng theo pha – tròn sáng hết, không trăng tối hết, bán nguyệt quay về mặt trời', () => {
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  for (const hour of [18, 21, 0, 3]) {
    const sun = arcDir(hour), full = moonDir(hour, 0.5), L = moonLitDir(full, sun, 0.5);
    assert.ok(dot(L, { x: -full.x, y: -full.y, z: -full.z }) > 0.999, `trăng tròn lúc ${hour}h sáng trọn`);
  }
  const sun = arcDir(1), m = moonDir(1, 0), dark = moonLitDir(m, sun, 0);
  assert.ok(dot(dark, m) > 0.999, 'không trăng: phần sáng quay ra sau');
  const half = moonDir(20, 0.25), sun20 = arcDir(20), Lh = moonLitDir(half, sun20, 0.25);
  assert.ok(Math.abs(dot(Lh, half)) < 1e-6 && dot(Lh, sun20) > 0, 'bán nguyệt: nửa quay về phía mặt trời');
});

test('T-059: la bàn – hướng nhìn của camera ArcRotate', () => {
  // camera ở phía Nam (−z) của nhân vật → nhìn về Bắc
  assert.ok(Math.abs(headingDeg(-Math.PI / 2)) < 1e-6 || Math.abs(headingDeg(-Math.PI / 2) - 360) < 1e-6);
  assert.ok(Math.abs(headingDeg(Math.PI) - 90) < 1e-6, 'camera ở phía Tây → nhìn Đông');
  assert.ok(Math.abs(headingDeg(Math.PI / 2) - 180) < 1e-6, 'nhìn Nam');
  assert.ok(Math.abs(headingDeg(0) - 270) < 1e-6, 'nhìn Tây');
});
