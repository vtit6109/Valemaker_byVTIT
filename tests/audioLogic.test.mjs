import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  pickFormat, soundUrl, busGain, createGroupPicker, randomRate,
  ambienceMix, baseUnderRain, heightLevel, quantile, nearestPoint, thunderDelay, settingKey,
} from '../src/audio/audioLogic.ts';
import { SFX, ANIMAL_CALL } from '../src/audio/sfxKeys.ts';
import { ANIMALS } from '../src/systems/animals/data.ts';
import { defaultSettings } from '../src/core/settings.ts';

const manifest = JSON.parse(readFileSync(new URL('../public/assets/audio/sounds.json', import.meta.url)));

test('T-061: mọi tên âm trong SFX/ANIMAL_CALL có trong sounds.json và có đủ file .ogg + .mp3', () => {
  const keys = [...Object.values(SFX), ...Object.values(ANIMAL_CALL)];
  for (const group of Object.values(manifest.groups)) keys.push(...group);
  for (const key of keys) {
    const def = manifest.sounds[key];
    assert.ok(def, `thiếu ${key}`);
    for (const format of manifest.formats) {
      assert.ok(existsSync(new URL(`../public/${soundUrl(manifest, def, format)}`, import.meta.url)), `thiếu file ${key}.${format}`);
    }
  }
  for (const animal of ANIMALS) assert.ok(ANIMAL_CALL[animal.id], `vật nuôi ${animal.id} chưa có tiếng kêu`);
});

test('T-061: ưu tiên .ogg, trình duyệt không phát được Vorbis thì dùng .mp3', () => {
  assert.equal(pickFormat(() => 'probably'), 'ogg');
  assert.equal(pickFormat(() => ''), 'mp3');
  assert.equal(pickFormat(() => { throw new Error('x'); }), 'mp3');
  assert.equal(soundUrl(manifest, manifest.sounds.ui_click, 'ogg'), 'assets/audio/ui/ui_click.ogg');
});

test('T-061: âm lượng bus nhân master; tắt tiếng = 0; cài đặt cũ có sẵn khóa mới', () => {
  const v = { master: 0.5, ui: 0.8, sfx: 1, ambience: 0.4, music: 0, muted: false };
  assert.equal(busGain(v, 'sfx'), 0.5);
  assert.equal(busGain(v, 'master'), 0.5);
  assert.equal(busGain({ ...v, muted: true }, 'sfx'), 0);
  assert.equal(busGain({ ...v, master: 3 }, 'ui'), 0.8, 'kẹp 0..1');
  assert.equal(settingKey('ambience'), 'ambient');
  const audio = defaultSettings().audio;
  assert.equal(audio.muted, false); assert.ok(audio.ui > 0);
});

test('T-061: chọn biến thể ngẫu nhiên không lặp lại liền 2 lần; pitch ±8%', () => {
  const pick = createGroupPicker(Math.random), list = manifest.groups.footstep_grass;
  let prev = null;
  for (let i = 0; i < 200; i++) { const key = pick('g', list); assert.notEqual(key, prev); assert.ok(list.includes(key)); prev = key; }
  assert.equal(createGroupPicker()('one', ['a']), 'a');
  assert.equal(createGroupPicker()('none', []), null);
  for (const r of [0, 0.5, 0.999]) { const rate = randomRate(() => r); assert.ok(rate >= 0.92 && rate <= 1.08); }
});



test('T-061: âm nền ngày/đêm có trễ quanh hoàng hôn; mưa và gió là lớp chồng lên', () => {
  const at = (sunElevation, prev = null, extra = {}) => ambienceMix({ sunElevation, rain: 0, height: 0, wind: 1, ...extra }, prev);
  assert.equal(at(0.5).base, 'amb_day_farm');
  assert.equal(at(-0.3).base, 'amb_night');
  assert.equal(at(0.03, 'amb_night').base, 'amb_night', 'vừa ló chưa đổi ngay');
  assert.equal(at(0.0, 'amb_day_farm').base, 'amb_day_farm', 'vừa lặn chưa đổi ngay');
  assert.equal(at(0.5, null, { rain: 0.7 }).rain, 0.7);
  assert.equal(at(0.5).wind, 0, 'vùng thấp, không mưa: không có gió');
  assert.ok(at(0.5, null, { height: 1 }).wind > 0.8, 'trên đỉnh đồi: gió rõ');
  assert.ok(baseUnderRain(1) < baseUnderRain(0));
  assert.equal(heightLevel(5, 2, 8), 0.5);
  assert.equal(heightLevel(5, 3, 3), 0);
});

test('T-061: nguồn suối/ao ở điểm nước gần nhất; sấm ngẫu nhiên', () => {
  const p = nearestPoint([0, 0, 10, 0, 10, 10], 9, 8);
  assert.deepEqual([p.x, p.z], [10, 10]);
  assert.ok(Math.abs(p.d - Math.hypot(1, 2)) < 1e-9);
  assert.equal(nearestPoint([], 0, 0).d, Infinity);
  assert.equal(quantile([5, 1, 3, 2, 4], 0.5), 3);
  assert.ok(thunderDelay(true, () => 1) < thunderDelay(false, () => 0) + 30);
  assert.ok(thunderDelay(true, () => 0) >= 9);
});
