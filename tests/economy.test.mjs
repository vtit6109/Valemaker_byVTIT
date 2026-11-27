import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from '../src/systems/economy/wallet.ts';
import { Inventory } from '../src/systems/economy/inventory.ts';

test('ví cộng/trừ đủ ba loại tiền, không chi quá số dư', () => {
  const wallet = new Wallet({ coins: 100, diamonds: 5, medals: 2 });
  assert.equal(wallet.canAfford({ coins: 100, medals: 2 }), true);
  assert.equal(wallet.spend({ coins: 30, diamonds: 2, medals: 1 }), true);
  assert.deepEqual(wallet.exportState(), { coins: 70, diamonds: 3, medals: 1 });
  const before = wallet.exportState();
  assert.equal(wallet.spend({ coins: 10, diamonds: 4 }), false);
  assert.deepEqual(wallet.exportState(), before);
  wallet.add({ coins: 4, diamonds: 1, medals: 2 });
  assert.deepEqual(wallet.exportState(), { coins: 74, diamonds: 4, medals: 3 });
  assert.equal(wallet.spend({ coins: 74, diamonds: 4, medals: 3 }), true);
  assert.deepEqual(wallet.exportState(), new Wallet().exportState());
});

test('ví không nhận số âm, phân số, vô hạn, tràn số hoặc loại tiền lạ; lỗi không đổi số dư', () => {
  const wallet = new Wallet({ coins: 10, medals: Number.MAX_SAFE_INTEGER });
  for (const bad of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => new Wallet({ coins: bad }));
    for (const method of ['canAfford', 'spend', 'add']) assert.throws(() => wallet[method]({ coins: bad }));
  }
  const before = wallet.exportState();
  assert.throws(() => wallet.add({ coins: 5, medals: 1 }));
  assert.throws(() => wallet.add({ gold: 5 }));
  assert.deepEqual(wallet.exportState(), before);
});

test('snapshot ví độc lập với input và kết quả export', () => {
  const initial = { coins: 10 };
  const wallet = new Wallet(initial);
  initial.coins = 50;
  wallet.exportState().coins = 0;
  assert.equal(wallet.get('coins'), 10);
});

test('kho mặc định 100 từng loại, trả số nhận thật và bỏ phần dư', () => {
  const inventory = new Inventory();
  assert.equal(inventory.add('rau', 99), 99);
  assert.equal(inventory.add('rau', 4), 1);
  assert.equal(inventory.add('rau', 1), 0);
  assert.equal(inventory.add('ngu_coc', 4), 4);
  assert.equal(inventory.spend('rau', 101), false);
  assert.equal(inventory.get('rau'), 100);
  assert.equal(inventory.spend('rau', 10), true);
  assert.equal(inventory.get('rau'), 90);
  assert.equal(inventory.get('ngu_coc'), 4);
  inventory.setCapacity('rau', 120);
  assert.equal(inventory.get('rau'), 90); // Discarded overflow does not return.
  assert.equal(inventory.add('rau', 40), 30);
  assert.equal(inventory.capacity('ngu_coc'), 100);
});

test('sức chứa tùy chỉnh/0 và snapshot kho không làm rò state', () => {
  const inventory = new Inventory(7);
  inventory.setCapacity('rau', 0);
  assert.equal(inventory.add('rau', 10), 0);
  assert.equal(inventory.add('dau', 10), 7);
  const saved = inventory.exportState();
  saved.resources.dau = 0;
  saved.capacities.rau = 99;
  assert.equal(inventory.get('dau'), 7);
  assert.equal(inventory.capacity('rau'), 0);
});

test('kho từ chối lượng âm hoặc tràn, và giảm sức chứa dưới lượng đang có', () => {
  const inventory = new Inventory();
  inventory.add('rau', 5);
  for (const bad of [-1, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => new Inventory(bad));
    assert.throws(() => inventory.add('rau', bad));
    assert.throws(() => inventory.spend('rau', bad));
    assert.throws(() => inventory.setCapacity('rau', bad));
  }
  assert.throws(() => inventory.setCapacity('rau', 4));
  assert.equal(inventory.get('rau'), 5);
  assert.equal(inventory.capacity('rau'), 100);
});


test('thêm số lượng 0 hoặc vào kho đầy không tạo khóa tài nguyên', () => {
  const inventory = new Inventory(0);
  const before = inventory.exportState();
  assert.equal(inventory.add('rau', 0), 0);
  assert.equal(inventory.add('lua', 1), 0);
  assert.deepEqual(inventory.exportState(), before);
  assert.equal(inventory.revision, 0);
});
