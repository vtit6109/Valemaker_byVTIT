import test from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_CROPS as CROPS, getCrop } from '../src/systems/farming/data.ts';
import { WATER_DURATION_MS, plant, water, growthAt, harvest } from '../src/systems/farming/crops.ts';
import { FarmState, FULL_STORAGE } from '../src/systems/farming/farmState.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';

const epoch = 1_800_000_000_000;
const minute = 60_000;
const cai = getCrop('cai_ngot'), bi = getCrop('bi_do');
const caiMs = cai.growthSeconds * 1000, biMinutes = bi.growthSeconds / 60;
const emptyTile = () => ({ tilled: true, crop: null });
const roundTrip = farm => FarmState.importState(JSON.parse(JSON.stringify(farm.exportState())));
function readyFarm(coins) {
  const farm = new FarmState(epoch, coins);
  farm.setTilled(0);
  return farm;
}
function farmAtLevel(level, coins) {
  const snapshot = readyFarm(coins).exportState();
  snapshot.xp = xpForLevel(level);
  return FarmState.importState(snapshot);
}

test('8 cây có tên Việt, cân bằng riêng, thời gian 5–60 phút và mùa hợp lệ', () => {
  assert.equal(CROPS.length, 8);
  assert.equal(new Set(CROPS.map(crop => crop.id)).size, 8);
  for (const crop of CROPS) {
    assert.match(crop.id, /^[a-z_]+$/);
    assert.ok(crop.name.length > 0);
    assert.ok(crop.seedCost > 0 && crop.reward.coins > crop.seedCost);
    assert.ok(crop.growthSeconds >= 300 && crop.growthSeconds <= 3600);
    assert.ok(crop.requiredLevel >= 1);
    assert.ok(crop.reward.xp > 0 && crop.reward.resource.qty > 0);
    assert.ok(crop.seasons.length && crop.seasons.every(season => [0, 1, 2, 3].includes(season)));
  }
  assert.equal(getCrop('khong_co'), undefined);
});

test('ô thuần: trồng cần đất cuốc và trống; thu sớm không thay đổi ô', () => {
  const tile = { tilled: false, crop: null };
  assert.equal(plant(tile, 'cai_ngot', epoch), false);
  tile.tilled = true;
  assert.equal(plant(tile, 'khong_co', epoch), false);
  assert.equal(water(tile, epoch), false);
  assert.equal(growthAt(tile, epoch), 0);
  assert.equal(growthAt(tile, epoch) === 1, false);
  assert.equal(harvest(tile, epoch), null);
  assert.equal(plant(tile, 'cai_ngot', epoch), true);
  const before = structuredClone(tile);
  assert.equal(plant(tile, 'cu_cai', epoch), false);
  assert.equal(harvest(tile, epoch + minute), null);
  assert.deepEqual(tile, before);
});

test('tiến độ khô đúng tại mốc gieo, trước mốc và ngay lúc chín', () => {
  const tile = emptyTile();
  plant(tile, 'cai_ngot', epoch);
  assert.equal(growthAt(tile, epoch - minute), 0);
  assert.equal(growthAt(tile, epoch), 0);
  assert.equal(growthAt(tile, epoch + caiMs / 2), 0.5);
  assert.equal(growthAt(tile, epoch + caiMs - 1) === 1, false);
  assert.equal(growthAt(tile, epoch + caiMs) === 1, true);
  assert.equal(growthAt(tile, epoch + caiMs + minute), 1);
});

test('offline nhảy 2 giờ: mọi cây chín dù đã qua các mùa', () => {
  for (const crop of CROPS) {
    const tile = emptyTile();
    plant(tile, crop.id, epoch);
    assert.equal(growthAt(tile, epoch + 2 * 60 * minute) === 1, true);
    const reward = harvest(tile, epoch + 2 * 60 * minute);
    assert.deepEqual(reward, crop.reward);
    assert.deepEqual(tile, { tilled: false, crop: null });
    assert.equal(harvest(tile, epoch + 2 * 60 * minute), null);
    reward.resource.qty = 999;
    assert.notEqual(crop.reward.resource.qty, 999);
  }
});

test('tưới đủ suốt thời gian giúp cây chín nhanh gấp đôi', () => {
  const dry = emptyTile(), wet = emptyTile();
  plant(dry, 'cai_ngot', epoch);
  plant(wet, 'cai_ngot', epoch);
  water(wet, epoch);
  assert.equal(growthAt(wet, epoch + caiMs / 4), 0.5);
  assert.equal(growthAt(wet, epoch + caiMs / 2 - 1) === 1, false);
  assert.equal(growthAt(wet, epoch + caiMs / 2) === 1, true);
  assert.equal(growthAt(dry, epoch + caiMs / 2), 0.5);
});

test('một lần tưới: sau 5 phút tự khô, tiến độ offline tính đúng phần ướt', () => {
  const tile = emptyTile();
  plant(tile, 'bi_do', epoch);
  water(tile, epoch);
  assert.equal(WATER_DURATION_MS, 5 * minute);
  assert.equal(growthAt(tile, epoch + 10 * minute), 15 / biMinutes);
  assert.equal(growthAt(tile, epoch + (biMinutes - 5) * minute - 1) === 1, false);
  assert.equal(growthAt(tile, epoch + (biMinutes - 5) * minute) === 1, true);
});

test('tưới lặp trong lúc ướt không cộng chồng thời gian; khoảng khô vẫn tính một lần', () => {
  const tile = emptyTile();
  plant(tile, 'bi_do', epoch);
  water(tile, epoch);
  water(tile, epoch + 2 * minute);
  water(tile, epoch + 2 * minute);
  // Wet [0,7], dry [7,10]: 14 + 3 = 17 effective minutes.
  assert.equal(growthAt(tile, epoch + 10 * minute), 17 / biMinutes);
  water(tile, epoch + 10 * minute);
  assert.equal(growthAt(tile, epoch + 20 * minute), 32 / biMinutes);
});

test('tưới lại mỗi 5 phút cho cây dài ngày: tổng thời gian đúng bằng một nửa', () => {
  const tile = emptyTile();
  plant(tile, 'bi_do', epoch);
  for (let m = 0; m < biMinutes / 2; m += 5) water(tile, epoch + m * minute);
  assert.equal(growthAt(tile, epoch + biMinutes / 2 * minute - 1) === 1, false);
  assert.equal(growthAt(tile, epoch + biMinutes / 2 * minute) === 1, true);
});

test('tưới từ mốc trước lần chăm sóc bị từ chối và không đổi state', () => {
  const tile = emptyTile();
  plant(tile, 'bi_do', epoch);
  water(tile, epoch + minute);
  const before = structuredClone(tile);
  assert.equal(water(tile, epoch), false);
  assert.equal(harvest(tile, epoch), null);
  assert.deepEqual(tile, before);
  assert.throws(() => growthAt(tile, NaN));
  assert.throws(() => water(tile, Infinity));
  assert.throws(() => plant(emptyTile(), 'cai_ngot', 0.5));
});

test('FarmState bắt đầu 450 xu, không tự cuốc đất; gieo thành công chỉ trừ xu', () => {
  const farm = new FarmState(epoch);
  assert.equal(farm.wallet.get('coins'), 450);
  assert.equal(farm.level, 1);
  assert.equal(farm.plantAt(0, 'cai_ngot', epoch).ok, false);
  assert.equal(farm.setTilled(0), true);
  assert.deepEqual(farm.plantAt(0, 'cai_ngot', epoch), { ok: true, reward: {} });
  assert.equal(farm.wallet.get('coins'), 450 - cai.seedCost);
  assert.equal(farm.xp, 0);
  assert.equal(farm.setTilled(0, false), false);
});

test('sai mùa, thiếu xu, thiếu cấp, cây lạ, ô có cây và thời gian lỗi không đổi state', () => {
  const cases = [
    [readyFarm(), 'cu_cai', epoch + SEASON_MS, /mùa/],
    [readyFarm(0), 'cai_ngot', epoch, /xu/],
    [readyFarm(), 'lua_nep', epoch, /cấp/],
    [readyFarm(), 'khong_co', epoch, /hạt giống/],
    [readyFarm(), 'cai_ngot', NaN, /thời gian/],
  ];
  const occupied = readyFarm();
  occupied.plantAt(0, 'cai_ngot', epoch);
  cases.push([occupied, 'cai_ngot', epoch, /đã có cây/]);
  for (const [farm, crop, now, reason] of cases) {
    const before = farm.exportState();
    const result = farm.plantAt(0, crop, now);
    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(farm.exportState(), before);
  }
});

test('đúng ranh giới mùa trồng mới theo mùa mới; cây cũ vẫn lớn và thu được', () => {
  const farm = readyFarm();
  assert.equal(farm.plantAt(0, 'cu_cai', epoch + SEASON_MS - 1).ok, true);
  assert.equal(farm.harvestAt(0, epoch + SEASON_MS + getCrop('cu_cai').growthSeconds * 1000).ok, true);
  farm.setTilled(0);
  assert.equal(farm.plantAt(0, 'cu_cai', epoch + SEASON_MS + 5 * minute).ok, false);
  assert.equal(farm.plantAt(0, 'cu_cai', epoch + 2 * SEASON_MS).ok, true);
});

test('thu hoạch trả đủ xu, XP, tài nguyên và tiến độ vật phẩm; không thể nhận hai lần', () => {
  const farm = readyFarm();
  farm.plantAt(0, 'cai_ngot', epoch);
  const before = farm.exportState();
  assert.equal(farm.harvestAt(0, epoch + minute).ok, false);
  assert.deepEqual(farm.exportState(), before);
  const result = farm.harvestAt(0, epoch + caiMs);
  assert.deepEqual(result, { ok: true, reward: {
    ...cai.reward,
    resource: { ...cai.reward.resource, lost: 0 },
    item: { cropId: 'cai_ngot', gained: 1, harvests: 1, level: 1, progress: 0.2 },
  } });
  assert.equal(farm.wallet.get('coins'), 450 - cai.seedCost + cai.reward.coins);
  assert.equal(farm.xp, cai.reward.xp);
  assert.equal(farm.inventory.get('rau'), cai.reward.resource.qty);
  assert.deepEqual(farm.itemLevels, { cai_ngot: 1 });
  assert.equal(farm.harvestAt(0, epoch + caiMs + minute).ok, false);
  assert.equal(farm.plantAt(0, 'cai_ngot', epoch + caiMs + minute).ok, false);
});

test('kho một phần: mất phần dư nhưng vẫn đủ xu, XP và cấp vật phẩm; kho đầy: chặn thu', () => {
  for (const stored of [99, 100]) {
    const farm = readyFarm();
    farm.inventory.add('rau', stored);
    farm.plantAt(0, 'cai_ngot', epoch);
    if (stored === 100) {
      // T-055: kho đầy hẳn thì không thu (cây chờ trên ô), không mất sản phẩm.
      const before = farm.exportState(), blocked = farm.harvestAt(0, epoch + caiMs);
      assert.equal(blocked.ok, false); assert.equal(blocked.reason, FULL_STORAGE);
      assert.deepEqual(farm.exportState(), before);
      continue;
    }
    const { reward } = farm.harvestAt(0, epoch + caiMs);
    assert.deepEqual(reward.resource, { type: 'rau', qty: 100 - stored, lost: cai.reward.resource.qty - (100 - stored) });
    assert.equal(reward.coins, cai.reward.coins);
    assert.equal(farm.xp, cai.reward.xp);
    assert.equal(farm.inventory.get('rau'), 100);
    assert.equal(farm.itemLevels.cai_ngot, 1);
  }
});

test('XP thu hoạch lên cấp nông trại và mở cây yêu cầu cấp 2', () => {
  const farm = readyFarm();
  let now = epoch;
  for (let i = 0; i < Math.ceil(xpForLevel(2) / cai.reward.xp); i++) {
    farm.setTilled(0);
    farm.plantAt(0, 'cai_ngot', now);
    now += caiMs;
    assert.equal(farm.harvestAt(0, now).ok, true);
  }
  assert.equal(farm.xp, Math.ceil(xpForLevel(2) / cai.reward.xp) * cai.reward.xp);
  assert.equal(farm.level, 2);
  farm.setTilled(0);
  assert.equal(farm.plantAt(0, 'lua_nep', now).ok, true);
});

test('cấp vật phẩm theo từng loại: chỉ tăng xu, không tăng XP/tài nguyên', () => {
  const snapshot = farmAtLevel(8, 1000).exportState();
  snapshot.itemLevels = { bi_do: 20 };
  const farm = FarmState.importState(snapshot);
  assert.equal(farm.plantAt(0, 'bi_do', epoch + SEASON_MS).ok, true);
  const result = farm.harvestAt(0, epoch + SEASON_MS + 120 * minute);
  assert.equal(result.reward.coins, Math.floor(bi.reward.coins * 1.04));
  assert.equal(result.reward.xp, bi.reward.xp);
  assert.equal(result.reward.resource.qty, bi.reward.resource.qty);
  assert.equal(result.reward.item.harvests, 21);
  farm.setTilled(1);
  farm.plantAt(1, 'cai_ngot', epoch + SEASON_MS + 120 * minute);
  assert.equal(farm.harvestAt(1, epoch + SEASON_MS + 120 * minute + caiMs).reward.coins, cai.reward.coins);
  assert.deepEqual(farm.itemLevels, { bi_do: 21, cai_ngot: 1 });
});

test('mưa tưới tất cả cây, bỏ qua ô trống, không trừ xu', () => {
  const farm = readyFarm();
  farm.setTilled(1);
  farm.setTilled(2);
  farm.plantAt(0, 'cai_ngot', epoch);
  farm.plantAt(1, 'cu_cai', epoch);
  const beforeCoins = farm.wallet.get('coins');
  assert.deepEqual(farm.waterAll(epoch), { ok: true, reward: { watered: 2 } });
  assert.equal(farm.wallet.get('coins'), beforeCoins);
  assert.equal(farm.growthAt(0, epoch + caiMs / 2), 1);
  assert.equal(farm.growthAt(1, epoch + caiMs / 2), caiMs / (getCrop('cu_cai').growthSeconds * 1000));
  assert.equal(farm.waterAt(2, epoch).ok, false);
});

test('mưa/tưới có thời gian lùi từ chối nguyên hành động', () => {
  const farm = readyFarm();
  farm.setTilled(1);
  farm.plantAt(0, 'cai_ngot', epoch);
  farm.plantAt(1, 'cai_ngot', epoch);
  farm.waterAt(1, epoch + minute);
  const before = farm.exportState();
  assert.equal(farm.waterAll(epoch).ok, false);
  assert.equal(farm.waterAt(1, epoch).ok, false);
  assert.equal(farm.harvestAt(1, epoch).ok, false);
  assert.deepEqual(farm.exportState(), before);
});

test('JSON round-trip giữ epoch, ví, XP, kho/giới hạn, vật phẩm và ô cây', () => {
  const farm = farmAtLevel(8, 5000);
  farm.wallet.add({ diamonds: 7, medals: 3 });
  farm.inventory.setCapacity('rau', 250);
  farm.inventory.add('rau', 123);
  farm.plantAt(0, 'cai_ngot', epoch);
  farm.harvestAt(0, epoch + caiMs);
  farm.setTilled(0);
  farm.setTilled(1);
  farm.plantAt(0, 'dau_tay', epoch + caiMs + minute);
  farm.waterAt(0, epoch + caiMs + 2 * minute);
  const restored = roundTrip(farm);
  assert.deepEqual(restored.exportState(), farm.exportState());
  assert.equal(restored.growthAt(0, epoch + caiMs + 3 * minute), 3 / 60);
  assert.equal(restored.growthAt(0, epoch + caiMs + 13 * minute), 17 / 60);
  assert.equal(restored.harvestAt(0, epoch + 2 * 60 * minute).ok, true);
  assert.equal(farm.getTile(0).crop.cropId, 'dau_tay');
});

test('xuất/nhập lúc còn ẩm và sau khi khô cho cùng kết quả nhiều lần tưới/offline', () => {
  let original = farmAtLevel(8, 5000);
  original.plantAt(0, 'bi_do', epoch + SEASON_MS);
  const start = epoch + SEASON_MS;
  original.waterAt(0, start + minute);
  let restored = roundTrip(original);
  for (const m of [3, 10, 12, 25, 40]) {
    original.waterAt(0, start + m * minute);
    restored.waterAt(0, start + m * minute);
    restored = roundTrip(restored);
    assert.equal(restored.growthAt(0, start + (m + 1) * minute), original.growthAt(0, start + (m + 1) * minute));
  }
  assert.deepEqual(restored.harvestAt(0, start + 2 * 60 * minute), original.harvestAt(0, start + 2 * 60 * minute));
  assert.deepEqual(restored.exportState(), original.exportState());
});

test('snapshot và getTile độc lập với state thật; import không giữ tham chiếu input', () => {
  const farm = readyFarm();
  farm.plantAt(0, 'cai_ngot', epoch);
  const snapshot = farm.exportState();
  const restored = FarmState.importState(snapshot);
  snapshot.tiles[0].crop.cropId = 'bi_do';
  snapshot.wallet.coins = 0;
  restored.getTile(0).crop.growthMs = 999999;
  restored.itemLevels.cai_ngot = 999;
  assert.equal(farm.getTile(0).crop.cropId, 'cai_ngot');
  assert.deepEqual(restored.exportState(), farm.exportState());
});

test('import giữ sức chứa mặc định tùy chỉnh và tài nguyên loại khác', () => {
  const farm = new FarmState(epoch, 200, 7);
  farm.inventory.add('trung', 5);
  farm.inventory.setCapacity('rau', 12);
  const restored = roundTrip(farm);
  assert.equal(restored.inventory.capacity('dau'), 7);
  assert.equal(restored.inventory.capacity('rau'), 12);
  assert.equal(restored.inventory.get('trung'), 5);
});

test('import dữ liệu hỏng hoặc version lạ báo lỗi, không reset farm', () => {
  const mutations = [
    s => { s.version = 99; },
    s => { delete s.epoch; },
    s => { s.wallet.coins = -1; },
    s => { s.xp = NaN; },
    s => { s.inventory.resources.rau = 101; },
    s => { s.itemLevels.khong_co = 1; },
    s => { s.itemLevels.cai_ngot = -1; },
    s => { s.tiles['-1'] = s.tiles[0]; },
    s => { s.tiles['00'] = s.tiles[0]; },
    s => { s.tiles[0].tilled = false; },
    s => { s.tiles[0].crop.cropId = 'khong_co'; },
    s => { s.tiles[0].crop.updatedAt = epoch - 1; },
    s => { s.tiles[0].crop.growthMs = 1; },
    s => { s.tiles[0].crop.wetUntil = epoch + WATER_DURATION_MS + 1; },
  ];
  const farm = readyFarm();
  farm.plantAt(0, 'cai_ngot', epoch);
  const before = farm.exportState();
  for (const mutate of mutations) {
    const snapshot = farm.exportState();
    mutate(snapshot);
    assert.throws(() => FarmState.importState(snapshot), RangeError);
  }
  for (const input of [null, [], {}, 'bad']) assert.throws(() => FarmState.importState(input));
  assert.deepEqual(farm.exportState(), before);
});

test('thu hoạch tràn số bị từ chối trước khi tiêu cây hoặc thưởng', () => {
  const farm = readyFarm(Number.MAX_SAFE_INTEGER);
  farm.plantAt(0, 'cai_ngot', epoch);
  const before = farm.exportState();
  assert.equal(farm.harvestAt(0, epoch + caiMs).ok, false);
  assert.deepEqual(farm.exportState(), before);
});

test('chỉ số ô không hợp lệ bị từ chối; không tạo ô ngoài ý muốn', () => {
  const farm = readyFarm();
  for (const id of [-1, 0.5, NaN, Infinity]) {
    assert.equal(farm.setTilled(id), false);
    assert.equal(farm.plantAt(id, 'cai_ngot', epoch).ok, false);
    assert.equal(farm.waterAt(id, epoch).ok, false);
    assert.equal(farm.harvestAt(id, epoch).ok, false);
    assert.throws(() => farm.getTile(id));
  }
  assert.deepEqual(Object.keys(farm.exportState().tiles), ['0']);
});

test('địa hình phá ô trồng: xóa cây không trả thưởng, ô khác còn nguyên', () => {
  const farm = readyFarm();
  farm.plantAt(0, 'cai_ngot', epoch);
  farm.setTilled(1);
  const before = farm.exportState();
  assert.equal(farm.removeTile(-1), false);
  assert.equal(farm.removeTile(0), true);
  assert.equal(farm.removeTile(0), false);
  assert.deepEqual(Array.from(farm.tileIds()), [1]);
  assert.deepEqual(farm.getTile(0), { tilled: false, crop: null });
  assert.deepEqual(farm.exportState(), { ...before, tiles: { 1: before.tiles[1] } });
});
