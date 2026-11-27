import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { groupGrass, chunkInRange, wrappedRange, fineMaskAt, GRASS_DETAIL } from '../src/world/grassChunks.js';
import { AutoQuality, FrameStats, DynamicResolution } from '../src/core/frameStats.ts';
import { Settings, defaultSettings, memoryStore, QUALITY_PRESETS } from '../src/core/settings.ts';
import { EventBus } from '../src/core/eventBus.ts';
import { createFpsHud } from '../src/ui/fpsHud.js';

test('T-037: chunk 32 m giữ đủ mọi cụm cỏ, cả tọa độ âm và biên chính xác', () => {
  const items = [{ x: -32.01, z: 0 }, { x: -32, z: -32 }, { x: -.01, z: -.01 }, { x: 0, z: 0 }, { x: 31.99, z: 0 }, { x: 32, z: 32 }];
  const chunks = groupGrass(items);
  assert.deepEqual([...chunks.keys()], ['-2,0', '-1,-1', '0,0', '1,1']);
  assert.deepEqual(chunks.get('0,0'), items.slice(3, 5));
  assert.equal([...chunks.values()].flat().length, items.length);
  assert.equal(groupGrass([]).size, 0);
  for (const [level, distance] of [['low', 45], ['medium', 60], ['high', 110]]) {
    assert.equal(GRASS_DETAIL[level].distance, distance);
    assert.equal(chunkInRange(-32, -32, 0, 0, distance, 0, distance), true);
    assert.equal(chunkInRange(-32, -32, 0, 0, distance + .01, 0, distance), false);
    assert.equal(chunkInRange(-32, -32, 0, 0, -16, -16, distance), true);
    assert.equal(chunkInRange(0, 0, 32, 32, -distance, -distance, distance), false, 'tính khoảng cách Euclid tới góc');
  }
});

test('T-037: bounds cỏ mịn bao trọn mọi cụm sau wrap, kể cả qua đường nối và teleport', () => {
  const out = [0, 0], radius = 22;
  for (const center of [-2000, -45, -22, -.1, 0, 22, 45, 2000]) {
    for (const [min, max] of [[-22, -.1], [0, 21.9], [-10, 10], [0, 0]]) {
      assert.equal(wrappedRange(min, max, center, radius, out), out);
      for (let i = 0; i <= 100; i++) {
        const x = min + (max - min) * i / 100;
        const wrapped = x + Math.floor((center - x) / 44 + .5) * 44;
        assert.ok(wrapped >= out[0] - 1e-9 && wrapped <= out[1] + 1e-9);
      }
    }
  }
});

test('T-037: mask cỏ mịn nội suy đúng tâm texel/biên và không làm mất cụm đã hiện gần người', () => {
  const mask = new Uint8Array(16); mask[4] = 255; mask[8] = 128; mask[12] = 64;
  assert.equal(fineMaskAt(mask, 2, 2, .5, .5), 0);
  assert.equal(fineMaskAt(mask, 2, 2, 1.5, .5), 1);
  assert.equal(fineMaskAt(mask, 2, 2, 1, 1), (0 + 255 + 128 + 64) / 4 / 255);
  assert.equal(fineMaskAt(mask, 2, 2, -100, -100), 0);
  assert.equal(fineMaskAt(mask, 2, 2, 100, 100), 64 / 255);
});

test('T-037: tự hạ đúng một mức sau 10 giây chờ + 5 giây FPS trung bình <45 liên tục', () => {
  const guard = new AutoQuality(), stats = new FrameStats();
  guard.reset(0); stats.record(0);
  for (let now = 25; now <= 15000; now += 25) {
    stats.record(now);
    if (now % 500) continue;
    const result = guard.update(now, stats.read().fps, 'high', true, false);
    assert.equal(result, now === 15000 ? 'medium' : null);
  }
  for (let now = 15500; now <= 30000; now += 500) {
    assert.equal(guard.update(now, 40, 'medium', true, false), now === 30000 ? 'low' : null);
  }
  for (let now = 30500; now <= 60000; now += 500) assert.equal(guard.update(now, 20, 'low', true, false), null);
});

test('T-037: hồi FPS, ẩn tab, tắt tự giảm, khoảng nghỉ và đổi preset xóa chuỗi giật', () => {
  for (const interruption of ['recovered', 'hidden', 'disabled', 'gap', 'preset', 'invalid']) {
    const guard = new AutoQuality(); guard.reset(0);
    for (let now = 10000; now <= 14000; now += 500) assert.equal(guard.update(now, 40, 'high', true, false), null);
    let resume = 15000;
    if (interruption === 'preset') { guard.reset(14500); resume = 24500; }
    else if (interruption === 'gap') resume = 30000;
    else assert.equal(guard.update(14500, interruption === 'recovered' ? 45 : interruption === 'invalid' ? NaN : 40,
      'high', interruption !== 'disabled', interruption === 'hidden'), null);
    for (let now = resume; now <= resume + 5000; now += 500) {
      assert.equal(guard.update(now, 44.99, 'high', true, false), now === resume + 5000 ? 'medium' : null, interruption);
    }
  }
});

test('T-037: presets mới, lưu lựa chọn cũ và chỉnh hậu kỳ/mật độ không làm mất mức đã chọn', () => {
  assert.equal(defaultSettings().graphics.renderScale, 1);
  assert.equal(defaultSettings().autoReduceGraphics, true);
  assert.deepEqual(Object.values(QUALITY_PRESETS).map(q => q.renderScale), [.75, 1, 1]);
  assert.ok(Object.values(QUALITY_PRESETS).every(q => q.fpsCap === 0 || q.fpsCap >= 60));
  const store = memoryStore();
  for (const version of [1, 2]) {
    const old = { version, graphics: { preset: 'custom', grass: 'high', postFx: 'off', renderScale: .9, fpsCap: 30 },
      showFps: false, audio: { music: .2 }, controls: { bindings: { wave: ['KeyL'] } } };
    store.setItem('myfarm.settings', JSON.stringify(old));
    const settings = new Settings(new EventBus(), store);
    for (const [key, value] of Object.entries(old.graphics)) assert.equal(settings.data.graphics[key], value);
    assert.equal(settings.data.graphics.grassDensity, 1);
    assert.equal(settings.data.audio.music, .2);
    assert.equal(settings.data.showFps, false);
    assert.deepEqual(settings.data.controls.bindings, old.controls.bindings);
    settings.applyPreset('low');
    settings.set('graphics.postFx', 'low'); settings.set('graphics.grassDensity', 1.3);
    assert.equal(settings.data.graphics.preset, 'low');
    settings.set('autoReduceGraphics', false);
    const loaded = new Settings(new EventBus(), store);
    assert.equal(loaded.data.autoReduceGraphics, false);
    assert.equal(loaded.data.graphics.grassDensity, 1.3);
    assert.equal(loaded.data.graphics.postFx, 'low');
    assert.equal(loaded.data.graphics.renderScale, .75);
    loaded.applyPreset('medium');
    assert.deepEqual(loaded.data.graphics, { preset: 'medium', ...QUALITY_PRESETS.medium, brightness: 1 });
    assert.equal(loaded.data.autoReduceGraphics, false);
  }
});

test('T-037: settings trước T-037 áp dụng thông số preset mới, giữ custom và override đã lưu sau T-037', () => {
  const store = memoryStore();
  for (const version of [1, 2]) {
    for (const preset of ['low', 'medium', 'high']) {
      const old = { version, weatherEffects: 'auto', graphics: { preset, renderScale: 1, postFx: 'off', fpsCap: 30 },
        audio: { music: .2 }, showFps: false };
      store.setItem('myfarm.settings', JSON.stringify(old));
      const settings = new Settings(new EventBus(), store);
      for (const key of ['renderScale', 'postFx', 'fpsCap']) {
        assert.equal(settings.data.graphics[key], QUALITY_PRESETS[preset][key], `${version}/${preset}/${key}`);
      }
      assert.equal(settings.data.graphics.preset, preset);
      assert.equal(settings.data.audio.music, .2);
      assert.equal(settings.data.showFps, false);
      const saved = JSON.parse(store.getItem('myfarm.settings'));
      assert.deepEqual(saved.graphics, settings.data.graphics, 'ghi migration cả với settings v2');
      assert.deepEqual(new Settings(new EventBus(), store).data.graphics, settings.data.graphics);
    }
  }
  // Minimal v2 record: medium loads at the current preset scale.
  store.setItem('myfarm.settings', JSON.stringify({ version: 2, graphics: { preset: 'medium', renderScale: 1 } }));
  assert.equal(new Settings(new EventBus(), store).data.graphics.renderScale, QUALITY_PRESETS.medium.renderScale);
  for (const graphics of [
    { preset: 'custom', renderScale: .9, postFx: 'off', fpsCap: 30 },
    { preset: 'medium', grassDensity: 1.3, renderScale: 1, postFx: 'off', fpsCap: 120 },
  ]) {
    store.setItem('myfarm.settings', JSON.stringify({ version: 2, graphics }));
    const settings = new Settings(new EventBus(), store);
    for (const [key, value] of Object.entries(graphics)) assert.equal(settings.data.graphics[key], value);
  }
});

test('T-037: FrameStats vẫn cấp số đo tự giảm khi người chơi ẩn ô FPS', () => {
  const previous = globalThis.document, label = { dataset: {} }, checkbox = {};
  globalThis.document = { getElementById: id => id === 'fpsHud' ? label : checkbox };
  const bus = new EventBus(), settings = new Settings(bus, memoryStore()); settings.set('showFps', false);
  const samples = [], hud = createFpsHud(settings, bus, (now, fps) => samples.push([now, fps]));
  try {
    for (let now = 0; now <= 1000; now += 25) hud.update(now, false);
    assert.deepEqual(samples, [[500, 40], [1000, 40]]);
    assert.equal(label.hidden, true); assert.equal(label.textContent, 'Đang đo FPS…');
    hud.reset(); hud.update(5000, true); assert.equal(samples.length, 2);
  } finally { hud.dispose(); globalThis.document = previous; }
});

// Run the real entry's graphics function with lightweight renderer/DOM boundaries.
const source = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const ast = ts.createSourceFile('main.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
function namedFunction(name) {
  let found;
  function visit(n) { if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n.getText(ast); ts.forEachChild(n, visit); }
  visit(ast); assert.ok(found); return found;
}

test('T-037 entry: đổi preset cập nhật scale, hiệu ứng, khoảng cách, mật độ ngay và chỉ rebuild khi cần', () => {
  const calls = [], fields = new Map();
  const bus = new EventBus(), settings = new Settings(bus, memoryStore());
  const pipe = {}, ip = {}, window = {}, qualityGuard = new AutoQuality();
  const apply = Function('s', `const {settings, pipe, ip, window, GRASS_DETAIL, autoQuality, dynamicResolution, DynamicResolution, engine, grass, fineGrass, $, lowGpu} = s;
    let quality, appliedGrass='medium', appliedDensity=1; ${namedFunction('applyGraphics')}; return applyGraphics;`)({
    settings, pipe, ip, window, GRASS_DETAIL, autoQuality: qualityGuard, dynamicResolution: new DynamicResolution(), DynamicResolution,
    engine: { setHardwareScalingLevel: scale => calls.push(['scale', scale]) },
    grass: { build: n => calls.push(['grass', n]), setDistance: n => calls.push(['distance', n]) },
    fineGrass: { build: n => calls.push(['fine', n]) },
    $: id => { if (!fields.has(id)) fields.set(id, {}); return fields.get(id); }, lowGpu: false,
  });
  apply();
  assert.deepEqual(calls, [['scale', 1], ['distance', 60]]);
  assert.equal(pipe.fxaaEnabled, true); assert.equal(pipe.bloomEnabled, false); assert.equal(pipe.grainEnabled, false);
  for (const [level, scale, distance] of [['high', 1, 110], ['low', 1 / .75, 45], ['medium', 1, 60]]) {
    calls.length = 0; settings.applyPreset(level); apply();
    assert.deepEqual(calls, [['scale', scale], ['grass', GRASS_DETAIL[level].bush], ['fine', GRASS_DETAIL[level].fine], ['distance', distance]]);
    assert.equal(fields.get('quality').value, level);
    assert.equal(pipe.bloomEnabled, level === 'high'); assert.equal(ip.vignetteEnabled, level === 'high');
    assert.equal(pipe.fxaaEnabled, level !== 'low'); assert.equal(pipe.imageProcessingEnabled, level !== 'low');
  }
  calls.length = 0; settings.set('graphics.postFx', 'off'); apply();
  assert.deepEqual(calls, [['scale', 1], ['distance', 60]]);
  assert.equal(pipe.fxaaEnabled, false);
  calls.length = 0; settings.set('graphics.grassDensity', .5); apply();
  assert.deepEqual(calls, [['scale', 1], ['grass', .45], ['distance', 60]]);
});

test('T-037/T-054 entry: hạ độ phân giải trước rồi mới giảm cỏ; cỏ lưu từng mức, toast một lần, không tự nâng cỏ', () => {
  let callback;
  function visit(n) {
    if (ts.isVariableDeclaration(n) && n.name.getText(ast) === 'fpsHud') callback = n.initializer.arguments[2].getText(ast);
    ts.forEachChild(n, visit);
  }
  visit(ast); assert.ok(callback);
  const store = memoryStore(), settings = new Settings(new EventBus(), store);
  settings.applyPreset('high');
  const autoQuality = new AutoQuality(); autoQuality.reset(0);
  const dynamicResolution = new DynamicResolution(), scales = [];
  const engine = { setHardwareScalingLevel: level => scales.push(+(1 / level).toFixed(3)) };
  const messages = [], document = { hidden: false }, fpsHud = { reset() {} };
  const sample = Function('settings', 'autoQuality', 'dynamicResolution', 'DynamicResolution', 'engine', 'document', 'fpsHud', 'toast',
    `let autoQualityNotified=false; return ${callback};`)(
    settings, autoQuality, dynamicResolution, DynamicResolution, engine, document, fpsHud, text => messages.push(text));
  for (let now = 500; now <= 16000; now += 500) sample(now, 40);
  assert.equal(settings.data.graphics.grass, 'high'); // còn hạ được độ phân giải thì chưa đụng cỏ
  assert.deepEqual(scales, [.9, .8, .7]);
  for (let now = 16500; now <= 60000; now += 500) sample(now, 40);
  assert.equal(dynamicResolution.scale, .6);
  assert.equal(settings.data.graphics.grass, 'low');
  assert.equal(new Settings(new EventBus(), store).data.graphics.grass, 'low');
  assert.deepEqual(messages, ['Đã giảm đồ họa để mượt hơn']);
  for (let now = 60500; now <= 120000; now += 500) sample(now, 100);
  assert.equal(dynamicResolution.scale, 1); // độ phân giải tự nâng lại khi ổn
  assert.equal(settings.data.graphics.grass, 'low'); // cỏ thì không
  settings.applyPreset('high'); autoQuality.reset(120000); document.hidden = true;
  for (let now = 120500; now <= 140000; now += 500) sample(now, 20);
  assert.equal(settings.data.graphics.grass, 'high'); assert.equal(dynamicResolution.scale, 1);
  document.hidden = false; settings.set('autoReduceGraphics', false);
  for (let now = 140500; now <= 160000; now += 500) sample(now, 20);
  assert.equal(dynamicResolution.scale, 1); assert.equal(settings.data.graphics.grass, 'high'); // tắt tự giảm: không đổi gì
});

test('T-054: DynamicResolution hạ 0,1 sau 3 s < 45 FPS, tối thiểu 0,6; nâng lại sau 8 s ≥ 55; bỏ khoảng ẩn tab', () => {
  const d = new DynamicResolution(), changes = [];
  const run = (from, to, fps, hidden = false) => { for (let t = from; t <= to; t += 500) { const v = d.update(t, fps, true, hidden); if (v !== null) changes.push([t, v]); } };
  run(500, 2500, 30); assert.deepEqual(changes, []); // chưa đủ 3 s
  run(3000, 3500, 30); assert.deepEqual(changes, [[3500, .9]]);
  run(4000, 30000, 20); assert.equal(d.scale, .6); assert.equal(changes.at(-1)[1], .6);
  const count = changes.length; run(30500, 40000, 50); assert.equal(changes.length, count); // 45–55: giữ nguyên
  run(40500, 48000, 60); assert.equal(changes.length, count); // chưa đủ 8 s
  run(48500, 49000, 60); assert.equal(changes.at(-1)[1], .7);
  run(49500, 60000, 20, true); assert.equal(d.scale, .7); // tab ẩn không tính
  assert.equal(d.update(62000, 20, false, false), 1); assert.equal(d.scale, 1); // tắt tự giảm: về 1
  assert.equal(d.update(62500, 20, false, false), null);
});

test('T-054: máy cảm ứng (pointer coarse) lần đầu mặc định Thấp; PC Vừa; settings đã lưu giữ nguyên', () => {
  assert.equal(defaultSettings(true).graphics.preset, 'low');
  assert.equal(defaultSettings(true).graphics.renderScale, QUALITY_PRESETS.low.renderScale);
  assert.equal(defaultSettings().graphics.preset, 'medium');
  const previous = globalThis.matchMedia;
  globalThis.matchMedia = query => ({ matches: query === '(pointer: coarse)' });
  try {
    assert.equal(new Settings(new EventBus(), memoryStore()).data.graphics.preset, 'low');
    const store = memoryStore(); const saved = new Settings(new EventBus(), store); saved.applyPreset('high');
    assert.equal(new Settings(new EventBus(), store).data.graphics.preset, 'high');
  } finally { if (previous === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = previous; }
});

test('T-054 sửa 1: tắt Tự giảm (không bật Hiện FPS) thì applyGraphics về độ phân giải đầy đủ; sàn renderScale × hệ số ≥ 0,5 điện thoại / 0,75 máy tính', () => {
  const settings = new Settings(new EventBus(), memoryStore()), scales = [], dynamicResolution = new DynamicResolution();
  const make = lowGpu => Function('s', `const {settings, pipe, ip, window, GRASS_DETAIL, autoQuality, dynamicResolution, DynamicResolution, engine, grass, fineGrass, $, lowGpu} = s;
    let quality, appliedGrass='medium', appliedDensity=1; ${namedFunction('applyGraphics')}; return applyGraphics;`)({
    settings, pipe: {}, ip: {}, window: {}, GRASS_DETAIL, autoQuality: new AutoQuality(), dynamicResolution, DynamicResolution,
    engine: { setHardwareScalingLevel: level => scales.push(+(1 / level).toFixed(3)) },
    grass: { build() {}, setDistance() {} }, fineGrass: { build() {} }, $: () => ({}), lowGpu,
  });
  let apply = make(true);
  settings.applyPreset('low'); dynamicResolution.scale = .6; apply();
  assert.ok(Math.abs(scales.at(-1) - .5) < .001); // 0,75 × 0,667: không xuống dưới 0,5
  assert.ok(Math.abs(dynamicResolution.min - .5 / .75) < 1e-9);
  settings.set('autoReduceGraphics', false); apply();
  assert.equal(dynamicResolution.scale, 1); assert.equal(scales.at(-1), .75);
  // T-056: máy tính giữ ảnh thực ≥ 0,75 (Trung bình 1 × 0,75; Thấp 0,75 × 1).
  apply = make(false); settings.set('autoReduceGraphics', true); settings.applyPreset('medium'); dynamicResolution.scale = .6; apply();
  assert.equal(dynamicResolution.min, .75); assert.equal(scales.at(-1), .75);
  settings.applyPreset('low'); apply(); assert.equal(dynamicResolution.min, 1); assert.equal(scales.at(-1), .75);
});

test('T-054 sửa 2: vừa nâng đã phải hạ lại thì lần nâng sau chờ gấp đôi (không mờ/nét liên tục)', () => {
  const d = new DynamicResolution(); d.scale = .9;
  let t = 0; const run = (ms, fps) => { const end = t + ms; for (; t < end; t += 500) d.update(t, fps, true, false); };
  run(10000, 60); assert.equal(d.scale, 1);          // nâng sau 8 s
  run(5000, 40); assert.equal(d.scale, .9);          // hạ lại ngay → lần nâng sau chờ 16 s
  run(12000, 60); assert.equal(d.scale, .9);
  run(8000, 60); assert.equal(d.scale, 1);
  d.scale = .9; run(40000, 60); assert.equal(d.scale, 1); // giữ được 15 s → lần nâng sau chỉ chờ 8 s
  run(5000, 40); assert.equal(d.scale, .9); run(10000, 60); assert.equal(d.scale, 1);
});


test('T-056: Trung bình 0,85 đã lưu (v2) nâng lên đủ độ phân giải; custom và v3 giữ nguyên', () => {
  const store = memoryStore();
  const medium = { preset: 'medium', grass: 'medium', postFx: 'low', renderScale: .85, fpsCap: 60, grassDensity: 1.3 };
  store.setItem('myfarm.settings', JSON.stringify({ version: 2, weatherEffects: 'auto', graphics: medium }));
  const settings = new Settings(new EventBus(), store);
  assert.equal(settings.data.graphics.renderScale, 1);
  assert.equal(settings.data.graphics.grassDensity, 1.3);
  assert.equal(JSON.parse(store.getItem('myfarm.settings')).graphics.renderScale, 1, 'ghi lại bản đã nâng');
  for (const saved of [{ version: 2, graphics: { ...medium, preset: 'custom' } }, { version: 3, graphics: medium }]) {
    store.setItem('myfarm.settings', JSON.stringify({ weatherEffects: 'auto', ...saved }));
    assert.equal(new Settings(new EventBus(), store).data.graphics.renderScale, .85);
  }
});


test('T-087: độ sáng được kiểm tra, lưu và giữ khi đổi chất lượng', () => {
  const store = memoryStore(), bus = new EventBus();
  store.setItem('myfarm.settings', JSON.stringify({ version: 3, graphics: { preset: 'low' } }));
  const settings = new Settings(bus, store);
  assert.equal(settings.data.graphics.brightness, 1);
  const events = []; bus.on('settings:change', event => events.push(event));
  settings.set('graphics.brightness', 1.57);
  assert.equal(settings.data.graphics.brightness, 1.55);
  assert.equal(events.at(-1).value, 1.55);
  settings.applyPreset('high');
  assert.equal(new Settings(bus, store).data.graphics.brightness, 1.55);
  for (const [input, expected] of [[-2, .6], [8, 1.6], [NaN, 1], ['1.4', 1], [Infinity, 1]]) {
    settings.set('graphics.brightness', input);
    assert.equal(settings.data.graphics.brightness, expected);
  }
  store.setItem('myfarm.settings', JSON.stringify({ version: 3, graphics: { brightness: null } }));
  assert.equal(new Settings(bus, store).data.graphics.brightness, 1);
});
