import test from 'node:test';
import assert from 'node:assert/strict';
import { cursorHint } from '../src/game/cursorHint.ts';

const base = { touch: false, panel: false, locked: false, pending: false, aimTool: false, driving: false, key: 'Alt' };
test('T-097: chỉ báo sáu trạng thái và ưu tiên khóa, bảng, cảm ứng', () => {
  for (const [changes, id, icon] of [
    [{ locked: true }, 'locked', '🎯'], [{ locked: true, driving: true }, 'driving', '🚜'],
    [{}, 'free', '🖱️'], [{ aimTool: true }, 'aim', '🖱️'],
    [{ pending: true, aimTool: true }, 'pending', '👆'], [{ panel: true, locked: true }, 'hidden', ''],
    [{ touch: true, pending: true }, 'hidden', ''],
  ]) {
    const result = cursorHint({ ...base, ...changes });
    assert.equal(result.id, id); assert.equal(result.icon, icon);
    if (id !== 'hidden') assert.match(result.text, /\[Alt\]/);
  }
  assert.match(cursorHint({ ...base, key: 'Q' }).text, /\[Q\]/);
});
