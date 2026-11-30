import test from 'node:test';
import assert from 'node:assert/strict';

test('mưa tưới theo thời gian thực ở 5 FPS và giới hạn khung bị treo', async () => {
  const { rainTick } = await import('../src/systems/progression/weather.ts');
  let timer = 0, watered = 0;
  for (let i = 0; i < 20; i++) { const tick = rainTick(timer, 0.2); timer = tick.timer; watered += Number(tick.water); }
  assert.equal(watered, 1);
  assert.deepEqual(rainTick(0, 30), { timer: 1, water: false });
});
