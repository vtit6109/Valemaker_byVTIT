import test from 'node:test';
import assert from 'node:assert/strict';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { resetFarmSave } from '../src/save/resetFarm.ts';
import { getPlant } from '../src/systems/farming/data.ts';
import { getRecipe } from '../src/systems/processing/data.ts';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { TeleportState } from '../src/systems/teleport/teleport.ts';

const epoch = 1_800_000_000_000;

function farmSave() {
  const farm = new FarmState(epoch, 1000, 100, 20);
  farm.wallet.add({ diamonds: 50, medals: 5 });
  assert.equal(farm.buyBuilding('bld_gieng_1x1', 2, 2, epoch).ok, true);        // 100 xu
  farm.setTilled(45); assert.equal(farm.plantAt(45, 'cai_ngot', epoch).ok, true);
  farm.setTilled(46);                                                            // chỉ cuốc
  assert.equal(farm.placeSprinklerAt(60, epoch).ok, true);                        // 2 huy chương
  farm.initializeWildTrees([{ id: 150, plantId: 'oi_mat', dug: false }], epoch);
  const snapshot = farm.exportState();
  assert.ok(snapshot.tiles[150]?.perennial, 'cây hoang mẫu');
  snapshot.processing = [{ item: 'bld_may_ep_2x1', c: 8, r: 8, placedAt: epoch, updatedAt: epoch, queue: [{ recipe: 'ep_trai_cay', startedAt: epoch, finishesAt: epoch + 1 }] }];
  return {
    version: 99, farm: snapshot, soil: 12, unlock: 2, hour: 9, day: 3,
    objects: [{ item: 'bld_gieng_1x1', c: 2, r: 2, rot: 0 }, { item: 'deco_chau_hoa_1x1', c: 5, r: 5, rot: 0 },
      { item: 'bld_tru_dich_chuyen_1x1', c: 9, r: 1, rot: 0 }, { item: 'bld_may_ep_2x1', c: 8, r: 8, rot: 0 }, { item: 'prop_hang_rao_1x1', c: 1, r: 9, rot: 0 }],
    tiles: [45, 3, 46, 1, 150, 3], terrain: { v: 2, h: [3, 1.5], dirt: [], holes: [7], surf: [4, 2] }, ponds: [{ level: 1, cells: [7] }],
    tractor: { ...new TractorState(epoch).exportState(), stations: [{ c: 3, r: 3 }] }, teleport: { version: 1, posts: [{ c: 9, r: 1, name: 'A' }] },
  };
}

test('T-060: reset dọn sạch đồ đặt/cây trồng/địa hình, hoàn 50% chi phí', () => {
  const before = farmSave(), coins = before.farm.wallet.coins, medals = before.farm.wallet.medals, diamonds = before.farm.wallet.diamonds;
  const { save, receipt } = resetFarmSave(before);
  const seed = getPlant('cai_ngot').seedCost;
  // giếng 100 xu → 50; máy ép 600 → 300; chậu hoa 30 → 15; hạt cải → 50%; vòi tưới 2 huy chương → 1; trụ 20 kim cương → 10
  assert.equal(receipt.money.coins, 50 + 300 + 15 + Math.floor(seed / 2));
  assert.equal(receipt.money.medals, 1);
  assert.equal(receipt.money.diamonds, 10);
  assert.equal(save.farm.wallet.coins, coins + receipt.money.coins);
  assert.equal(save.farm.wallet.medals, medals + 1);
  assert.equal(save.farm.wallet.diamonds, diamonds + 10);
  const inputs = getRecipe('ep_trai_cay').inputs[0];
  assert.equal(save.farm.inventory.resources[inputs.type], Math.floor(inputs.qty / 2), 'hàng chờ máy chế biến hoàn 50% nguyên liệu');
  assert.deepEqual(save.objects, []);
  assert.deepEqual(save.farm.buildings, []); assert.deepEqual(save.farm.processing, []);
  assert.deepEqual(Object.keys(save.farm.tiles), ['150'], 'chỉ còn cây hoang của bản đồ');
  assert.deepEqual(save.tiles, [150, 3]);
  assert.deepEqual(save.terrain, { v: 2, h: [], dirt: [], holes: [], surf: [] });
  assert.deepEqual(save.ponds, []);
  assert.deepEqual(save.tractor.stations, []); assert.deepEqual(save.tractor.tank, before.tractor.tank);
  assert.deepEqual(save.teleport.posts, []);
  assert.equal(save.soil, 12); assert.equal(save.unlock, 2); assert.equal(save.day, 3);
  assert.equal(save.farm.xp, before.farm.xp);
  assert.deepEqual(before, farmSave(), 'không sửa bản lưu gốc');
  // Bản lưu mới vẫn nạp được.
  assert.doesNotThrow(() => FarmState.importState(save.farm, { now: epoch }));
  assert.doesNotThrow(() => TractorState.importState(save.tractor));
  assert.doesNotThrow(() => TeleportState.importState(save.teleport));
});

test('T-060: cây hoang đào rồi đặt lại → reset trả về kho cây, không hoàn xu', () => {
  const farm = new FarmState(epoch, 1000, 100, 20);
  farm.initializeWildTrees([{ id: 150, plantId: 'oi_mat', dug: false }], epoch);
  farm.debugSetLevel(40);
  assert.equal(farm.digWildTree(150, epoch).ok, true);
  assert.equal(farm.placeStoredTree(77, 0, epoch).ok, true);
  const before = { version: 99, farm: farm.exportState(), objects: [], tiles: [77, 3], terrain: {}, ponds: [] };
  assert.equal(before.farm.treeStorage.length, 0);
  const { save, receipt } = resetFarmSave(before);
  assert.deepEqual(receipt.money, { coins: 0, diamonds: 0, medals: 0 });
  assert.equal(receipt.storedTrees, 1);
  assert.equal(save.farm.treeStorage.length, 1);
  assert.equal(save.farm.treeStorage[0].plantId, 'oi_mat');
  assert.deepEqual(save.farm.tiles, {});
  const loaded = FarmState.importState(save.farm, { now: epoch });
  assert.equal(loaded.exportState().treeStorage.length, 1);
});

test('T-060: hoàn nguyên liệu không vượt sức chứa kho; reset lần hai không hoàn thêm', () => {
  const before = farmSave(), type = getRecipe('ep_trai_cay').inputs[0].type;
  before.farm.inventory.resources[type] = before.farm.inventory.defaultCapacity;
  const { save, receipt } = resetFarmSave(before);
  assert.equal(save.farm.inventory.resources[type], before.farm.inventory.defaultCapacity);
  assert.ok(receipt.lostResources[type] > 0);
  const again = resetFarmSave(save).receipt;
  assert.deepEqual(again.money, { coins: 0, diamonds: 0, medals: 0 });
  assert.equal(again.removed, 0);
});
