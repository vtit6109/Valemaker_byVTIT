import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFarm, rememberFarm, migrateLegacySlot, farmSlot, legacySlot } from '../src/systems/account/farmChoice.ts';

const store = () => { const m = new Map(); return { m, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const farms = [{ id: 4, name: 'Một' }, { id: 9, name: 'Hai' }];

test('T-060: chọn nông trại đã nhớ, mất thì về nông trại đầu tiên', () => {
  const s = store();
  assert.equal(pickFarm(farms, s, 1).id, 4);
  rememberFarm(s, 1, 9);
  assert.equal(pickFarm(farms, s, 1).id, 9);
  assert.equal(pickFarm(farms, s, 2).id, 4, 'tài khoản khác không dùng lựa chọn của người này');
  assert.equal(pickFarm([farms[0]], s, 1).id, 4, 'nông trại đã chọn bị xóa');
  assert.equal(pickFarm([], s, 1), null);
});

test('T-060: bản dự phòng cũ chuyển sang ô của nông trại đầu tiên một lần, không ghi đè', () => {
  const s = store();
  s.setItem(legacySlot(1), 'old');
  migrateLegacySlot(farms, s, 1);
  assert.equal(s.getItem(farmSlot(1, 4)), 'old');
  assert.equal(s.getItem(legacySlot(1)), null);
  s.setItem(legacySlot(1), 'stale');
  migrateLegacySlot(farms, s, 1);
  assert.equal(s.getItem(farmSlot(1, 4)), 'old', 'ô mới đã có thì giữ');
  assert.equal(s.getItem(farmSlot(1, 9)), null);
});
