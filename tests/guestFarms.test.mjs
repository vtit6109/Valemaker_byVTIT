import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listGuestFarms, pickGuestFarm, lastGuestFarm, rememberGuestFarm, createGuestFarm, renameGuestFarm, removeGuestFarm,
  touchGuestFarm, guestSlot, createGuestFarmsApi, GUEST_LIST_KEY, GUEST_CHOICE_KEY,
} from '../src/systems/account/guestFarms.ts';

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};

test('T-064: khách chưa có danh sách → Nông trại 1 dùng ô lưu cũ myfarm_save (không mất bản lưu)', () => {
  const s = memory({ myfarm_save: '{"v":1}' });
  assert.deepEqual(listGuestFarms(s).map(f => [f.id, f.name]), [[1, 'Nông trại 1']]);
  assert.equal(guestSlot(1), 'myfarm_save');
  assert.equal(guestSlot(3), 'myfarm_save_g3');
  assert.equal(pickGuestFarm(s).id, 1);
  assert.equal(lastGuestFarm(s), null);
  assert.equal(s.m.get('myfarm_save'), '{"v":1}');
});

test('T-064: tạo / đổi tên / chọn / xóa nông trại khách, tối đa 5, tên 1–40 ký tự', () => {
  const s = memory({ myfarm_save_g2: 'sót lại' });
  assert.throws(() => createGuestFarm(s, '   '), /1–40/);
  assert.throws(() => createGuestFarm(s, 'x'.repeat(41)), /1–40/);
  const farm = createGuestFarm(s, '  Vườn rau ', () => 'T');
  assert.deepEqual(farm, { id: 2, name: 'Vườn rau', createdAt: 'T', updatedAt: null });
  assert.equal(s.m.has('myfarm_save_g2'), false, 'ô lưu sót của id cũ được dọn');
  for (let i = 0; i < 3; i++) createGuestFarm(s, `Trại ${i}`);
  assert.equal(listGuestFarms(s).length, 5);
  assert.throws(() => createGuestFarm(s, 'Thừa'), /Đã đủ 5/);
  assert.equal(renameGuestFarm(s, 2, 'Đồi chè').name, 'Đồi chè');
  rememberGuestFarm(s, 2);
  assert.equal(pickGuestFarm(s).name, 'Đồi chè'); assert.equal(lastGuestFarm(s).id, 2);
  s.setItem('myfarm_save_g2', 'save'); s.setItem('myfarm_save_g2_backup', 'b');
  assert.throws(() => removeGuestFarm(s, 2, 'sai tên'), /không khớp/);
  const rest = removeGuestFarm(s, 2, 'Đồi chè');
  assert.equal(rest.length, 4);
  assert.equal(s.m.has('myfarm_save_g2'), false); assert.equal(s.m.has('myfarm_save_g2_backup'), false);
  assert.equal(s.m.has(GUEST_CHOICE_KEY), false, 'xóa nông trại đang nhớ → về nông trại đầu');
  assert.equal(pickGuestFarm(s).id, 1);
  touchGuestFarm(s, 1, () => 'U');
  assert.equal(listGuestFarms(s)[0].updatedAt, 'U');
});

test('T-064: không xóa được nông trại cuối cùng; danh sách hỏng thì dựng lại', async () => {
  const s = memory();
  assert.throws(() => removeGuestFarm(s, 1, 'Nông trại 1'), /ít nhất 1/);
  s.setItem(GUEST_LIST_KEY, '{hỏng');
  assert.equal(listGuestFarms(s).length, 1);
  s.setItem(GUEST_LIST_KEY, JSON.stringify([{ id: 4, name: 'A' }, { id: 4, name: 'B' }, { id: -1, name: 'C' }, { id: 6, name: '' }]));
  assert.deepEqual(listGuestFarms(s).map(f => f.id), [4]);
  const api = createGuestFarmsApi(memory());
  assert.equal((await api.list()).limit, 5);
  assert.equal((await api.create('Mới')).farm.id, 2);
  await assert.rejects(api.remove(2, 'sai'), /không khớp/);
  assert.equal((await api.remove(2, 'Mới')).farms.length, 1);
});
