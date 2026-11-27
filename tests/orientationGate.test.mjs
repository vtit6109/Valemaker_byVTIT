import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { shouldBlockPortrait } from '../src/input/orientationGate.ts';

test('chỉ chặn màn hình dọc của thiết bị cảm ứng', () => {
  assert.equal(shouldBlockPortrait(true, 390, 844), true);
  assert.equal(shouldBlockPortrait(true, 844, 390), false);
  assert.equal(shouldBlockPortrait(false, 390, 844), false);
  assert.equal(shouldBlockPortrait(false, 1280, 800), false);
  assert.equal(shouldBlockPortrait(true, 500, 500), false);
});
