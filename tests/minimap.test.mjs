import test from 'node:test';
import assert from 'node:assert/strict';
import { mapOffset, farmColor, needsRedraw } from '../src/ui/minimapView.ts';
import { defaultSettings, Settings, memoryStore, SETTINGS_VERSION } from '../src/core/settings.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { getCrop } from '../src/systems/farming/data.ts';
import { EventBus } from '../src/core/eventBus.ts';

test('hướng camera chiếu Bắc và Đông lên bản đồ', () => {
  assert.deepEqual(mapOffset(0, 5, 0, 2.4), { x: 0, y: -12 });
  assert.equal(mapOffset(5, 0, 0).x, 5);
  assert.ok(Math.abs(mapOffset(5, 0, 90).y + 5) < 1e-9);
});
test('màu ruộng và ngưỡng vẽ lại', () => {
  const now = 1_800_000_000_000, farm = new FarmState(now, 100000, 100, 10);
  farm.setTilled(0);
  assert.equal(farmColor(farm.getTile(0), 0), '#895331');
  assert.equal(farm.plantAt(0, 'cai_ngot', now).ok, true);
  assert.equal(farmColor(farm.getTile(0), farm.growthAt(0, now)), '#5eae48');
  const ripe = now + getCrop('cai_ngot').growthSeconds * 1000;
  assert.equal(farmColor(farm.getTile(0), farm.growthAt(0, ripe)), '#f4d44c');
  farm.wallet.add({ medals: 2 });
  assert.equal(farm.placeSprinklerAt(20, now).ok, true);
  assert.equal(farmColor(farm.getTile(20), 0), '#3999e3');
  farm.initializeWildTrees([{ id: 40, plantId: 'oi_mat', dug: false }], now);
  assert.equal(farmColor(farm.getTile(40), 0), '#21612c');
  const prev = { x: 0, z: 0, heading: 359, time: 100 };
  assert.equal(needsRedraw(prev, .3, 0, 0, 199), false);
  assert.equal(needsRedraw(prev, .31, 0, 0, 199), true);
  assert.equal(needsRedraw(prev, 0, 0, 1, 199), true);
  assert.equal(needsRedraw(prev, 0, 0, 359, 200), true);
});
test('cài đặt cũ nhận mặc định bản đồ mà không tăng version', () => {
  const store = memoryStore(); store.setItem('myfarm.settings', JSON.stringify({ version: SETTINGS_VERSION }));
  const data = new Settings(new EventBus(), store).data;
  assert.equal(data.showMinimap, true); assert.equal(data.minimapRotate, true); assert.equal(data.minimapZoom, 'far');
  assert.equal(defaultSettings().version, SETTINGS_VERSION);
});
