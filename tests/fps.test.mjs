import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameStats } from '../src/core/frameStats.ts';
import { Settings, defaultSettings, memoryStore, SETTINGS_VERSION } from '../src/core/settings.ts';
import { EventBus } from '../src/core/eventBus.ts';
import { createFpsHud } from '../src/ui/fpsHud.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≈ ${expected}`);

test('T-036: FPS = số khung / tổng thời gian, ms trung bình, thấp nhất từ một khung chậm nhất', () => {
  const stats = new FrameStats();
  assert.deepEqual(stats.read(), { fps: 0, frameMs: 0, minFps: 0 });
  assert.equal(stats.record(0), false, 'khung đầu chỉ đặt mốc');
  stats.record(10); stats.record(40); stats.record(60);
  assert.deepEqual(stats.read(), { fps: 50, frameMs: 20, minFps: 1000 / 30 });
  stats.reset(); stats.record(100);
  for (let i = 1; i <= 300; i++) stats.record(100 + i * 1000 / 60);
  near(stats.read().fps, 60); near(stats.read().frameMs, 1000 / 60); near(stats.read().minFps, 60);
});

test('T-036: cửa sổ 5 giây loại khung chậm khi hết hạn và cập nhật lại trung bình', () => {
  const stats = new FrameStats(); stats.record(0); stats.record(200);
  for (let now = 220; now <= 5180; now += 20) stats.record(now);
  assert.equal(stats.read().minFps, 5);
  assert.ok(stats.read().fps < 50);
  stats.record(5200);
  assert.deepEqual(stats.read(), { fps: 50, frameMs: 20, minFps: 50 });
});

test('T-036: giữ khung giật thật ≤1 giây, bỏ khung >1 giây và bắt đầu đo lại', () => {
  const stats = new FrameStats(); stats.record(0); stats.record(1000);
  assert.deepEqual(stats.read(), { fps: 1, frameMs: 1000, minFps: 1 });
  assert.equal(stats.record(2001), false);
  assert.deepEqual(stats.read(), { fps: 0, frameMs: 0, minFps: 0 });
  stats.record(2021);
  assert.deepEqual(stats.read(), { fps: 50, frameMs: 20, minFps: 50 });
  stats.reset(); stats.record(100_000); stats.record(100_020);
  assert.equal(stats.read().fps, 50, 'mốc sau tab ẩn không bao gồm thời gian ẩn');
});

test('T-036: timestamp lỗi/trùng/lùi không tạo Infinity hoặc số âm', () => {
  const stats = new FrameStats(); stats.record(0); stats.record(20);
  assert.equal(stats.record(20), false); assert.equal(stats.read().fps, 50);
  for (const bad of [NaN, Infinity, -1, 10]) {
    stats.record(bad);
    assert.deepEqual(stats.read(), { fps: 0, frameMs: 0, minFps: 0 });
    stats.record(0); stats.record(20);
  }
});

test('T-036: bộ đệm vòng hoạt động qua nhiều vòng và giữ dung lượng cố định ở FPS cực cao', () => {
  const stats = new FrameStats(); stats.record(0);
  for (let i = 1; i <= 30_000; i++) stats.record(i * 2);
  near(stats.read().fps, 500); near(stats.read().minFps, 500);
  stats.reset(); stats.record(0);
  for (let i = 1; i <= 30_000; i++) stats.record(i / 2);
  near(stats.read().fps, 2000); near(stats.read().minFps, 2000);
  stats.record(15_100);
  assert.equal(stats.read().minFps, 10, 'khung chậm mới vẫn được giữ khi bộ đệm đầy');
});

test('T-050: mặc định tắt (đỡ rối), settings v1/v2 kế thừa mà không mất các lựa chọn cũ', () => {
  assert.equal(defaultSettings().showFps, false);
  const store = memoryStore();
  assert.equal(new Settings(new EventBus(), store).data.showFps, false);
  for (const version of [1, 2]) {
    store.setItem('myfarm.settings', JSON.stringify({ version, graphics: { fpsCap: 30, grass: 'low' },
      audio: { master: .3 }, controls: { bindings: { wave: ['KeyV'] } }, language: 'vi', weatherEffects: 'sunny' }));
    const settings = new Settings(new EventBus(), store);
    assert.equal(settings.data.showFps, false);
    settings.set('showFps', true);
    assert.equal(settings.firstRun, false);
    assert.equal(settings.data.version, SETTINGS_VERSION);
    assert.equal(settings.data.graphics.fpsCap, 30);
    assert.equal(settings.data.graphics.grass, 'low');
    assert.equal(settings.data.audio.master, .3);
    assert.deepEqual(settings.data.controls.bindings, { wave: ['KeyV'] });
    assert.equal(settings.data.weatherEffects, version === 1 ? 'auto' : 'sunny');
    const graphics = { ...settings.data.graphics };
    settings.set('showFps', false);
    assert.deepEqual(settings.data.graphics, graphics, 'ẩn FPS không đổi preset/chất lượng');
    assert.equal(new Settings(new EventBus(), store).data.showFps, false);
    settings.applyPreset('high');
    assert.equal(settings.data.showFps, false, 'đổi chất lượng không bật lại FPS');
    settings.resetAll();
    assert.equal(settings.data.showFps, false);
    assert.equal(new Settings(new EventBus(), store).data.showFps, false);
  }
});

// Minimal DOM boundary; the HUD, Settings and EventBus below are the actual modules.
function hudEnvironment(run) {
  const previous = globalThis.document;
  let text = '', writes = 0;
  const label = { hidden: true, dataset: {}, get textContent() { return text; },
    set textContent(value) { text = value; writes++; } };
  const checkbox = { checked: true, onchange: null };
  globalThis.document = { getElementById: id => ({ fpsHud: label, showFps: checkbox })[id] };
  const bus = new EventBus(), store = memoryStore(), settings = new Settings(bus, store);
  settings.set('showFps', true); // các test HUD dưới đây kiểm lúc đang bật
  const hud = createFpsHud(settings, bus);
  try { run({ hud, label, checkbox, settings, store, getWrites: () => writes }); }
  finally { hud.dispose(); globalThis.document = previous; }
}

test('T-036: HUD dùng thời gian khung thật, cập nhật mỗi 500 ms và không ghi lại chuỗi giống nhau', () => {
  hudEnvironment(({ hud, label, getWrites }) => {
    assert.equal(label.hidden, false);
    hud.update(0, false);
    for (let now = 20; now < 500; now += 20) hud.update(now, false);
    assert.equal(getWrites(), 1);
    hud.update(500, false);
    assert.equal(label.textContent, '50 FPS · 20,0 ms · thấp nhất 50');
    assert.equal(label.dataset.level, 'good');
    assert.equal(getWrites(), 2);
    for (let now = 520; now <= 1500; now += 20) hud.update(now, false);
    assert.equal(getWrites(), 2);
  });
});

test('T-036: màu xanh ≥50, vàng ≥30, đỏ <30; thời gian thập phân tiếng Việt', () => {
  hudEnvironment(({ hud, label }) => {
    for (const [fps, level] of [[60, 'good'], [50, 'good'], [49, 'fair'], [30, 'fair'], [29, 'poor']]) {
      hud.reset(); hud.update(0, false);
      for (let i = 1; i <= fps; i++) hud.update(i * 1000 / fps, false);
      assert.ok(label.textContent.startsWith(`${fps} FPS · `), label.textContent);
      assert.equal(label.dataset.level, level);
      assert.ok(label.textContent.includes((1000 / fps).toFixed(1).replace('.', ',') + ' ms'));
    }
  });
});

test('T-036: checkbox ẩn ngay, tải lại giữ lựa chọn, bật lại/tab ẩn/khung dài không giữ mẫu cũ', () => {
  hudEnvironment(({ hud, label, checkbox, settings, store, getWrites }) => {
    hud.update(0, false); hud.update(500, false);
    assert.equal(label.textContent, '2 FPS · 500,0 ms · thấp nhất 2');
    checkbox.checked = false; checkbox.onchange();
    assert.equal(label.hidden, true);
    assert.equal(new Settings(new EventBus(), store).data.showFps, false);
    const writes = getWrites();
    hud.update(600, false); hud.update(1200, false);
    assert.equal(getWrites(), writes);
    settings.set('showFps', true);
    assert.equal(checkbox.checked, true); assert.equal(label.hidden, false);
    hud.update(1500, false);
    for (let now = 1520; now <= 2000; now += 20) hud.update(now, false);
    assert.equal(label.textContent, '50 FPS · 20,0 ms · thấp nhất 50');
    hud.reset(); // main's visibilitychange handler resets on both hide and return.
    hud.update(2500, true); hud.update(3000, true);
    hud.reset(); hud.update(100_000, false);
    for (let now = 100_020; now <= 100_500; now += 20) hud.update(now, false);
    assert.equal(label.textContent, '50 FPS · 20,0 ms · thấp nhất 50');
    hud.update(105_000, false);
    for (let now = 105_020; now <= 105_500; now += 20) hud.update(now, false);
    assert.equal(label.textContent, '50 FPS · 20,0 ms · thấp nhất 50');
    hud.dispose(); settings.set('showFps', false);
    assert.equal(label.hidden, false, 'dispose hủy listener settings');
    assert.equal(checkbox.onchange, null);
  });
});
