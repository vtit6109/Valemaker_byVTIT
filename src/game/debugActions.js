import { gameNow, advanceGameTime } from '../core/gameTime.js';
import { MAX_LEVEL } from '../systems/progression/levels.ts';
import { SEASON_MS, seasonAt } from '../systems/progression/season.ts';
import { CROPS, TREES, FLOWERS, getPlant } from '../systems/farming/data.ts';
import { ANIMALS, getAnimal } from '../systems/animals/data.ts';
import { getBuilding } from '../systems/buildings/data.ts';
import { STALLS } from '../systems/economy/data.ts';

const resources = [...new Set([
  ...[...CROPS, ...TREES, ...FLOWERS, ...ANIMALS].map(d => d.reward.resource.type),
  ...ANIMALS.map(d => d.food), ...STALLS.flatMap(d => d.offers.map(o => o.resource)),
])];

// Development adapter. Uses public state APIs and the world's normal terrain checks.
// It is loaded by main only in DEV or with ?debug=1.
export function createDebugActions({ getWorld, selectedSeed, actorPosition, setHour, saveNow, clearSave, onWorldChange = () => {} }) {
  function area(action, size, free, now) {
    if (![5, 9, 15].includes(size)) throw new RangeError('Chọn vùng 5, 9 hoặc 15 ô.');
    const { td, tiles, farm, occupancy, plantAssets, vehicle, regrowth } = getWorld();
    const p = actorPosition(), [cc, rr] = td.cellOf(p.x, p.z), half = (size - 1) / 2;
    const seed = action === 'sow' ? selectedSeed() : '', definition = getAnimal(seed) ?? getPlant(seed);
    if (action === 'sow' && (!definition || !plantAssets.hasAsset(seed))) throw new Error('Chọn giống có mô hình trước khi gieo.');
    if (action === 'sow' && plantAssets.failed(seed)) throw new Error('Chưa có mô hình cho giống này');
    if (action === 'sow' && !plantAssets.get(seed)) {
      void plantAssets.ensure(seed); throw new Error('Đang tải mô hình giống…');
    }
    let count = 0, skipped = 0, reason = '', coins = 0, diamonds = 0, xp = 0, qty = 0, lost = 0;
    const buildings = new Set();
    for (let r = rr - half; r <= rr + half; r++) for (let c = cc - half; c <= cc + half; c++) {
      if (!td.inside(c, r)) { skipped++; continue; }
      const obj = occupancy.at(c, r);
      let result;
      if (action === 'harvest' && obj && farm.buildingStatus(obj.c, obj.r, now)) {
        const key = `${obj.c},${obj.r}`;
        if (buildings.has(key)) continue;
        buildings.add(key);
        result = occupancy.harvestAt(c, r, now);
      } else {
        const allowed = tiles.canFarm(c, r);
        if (allowed !== true || vehicle.occupiesCell(c, r)) { skipped++; reason = allowed === true ? 'Ô có máy kéo.' : allowed; continue; }
        const id = r * td.NX + c, tile = farm.getTile(id);
        if (action === 'hoe') {
          if (tile.tilled || tile.crop || tile.perennial || tile.animal || tile.sprinkler || tiles.get(c, r)) { skipped++; continue; }
          if (farm.setTilled(id)) { tiles.set(c, r, 1); result = { ok: true }; }
        } else if (action === 'sow') {
          if (!tile.tilled || tile.crop || tile.perennial || tile.animal || tile.sprinkler) { skipped++; continue; }
          // Temporary credit is removed after the normal API validates season/level/occupancy.
          // Failed free sowing restores the exact balance; successful sowing costs zero.
          const cost = definition.seedCost ?? definition.cost;
          if (free) farm.wallet.add({ coins: cost });
          try {
            result = getAnimal(seed) ? farm.buyAnimalAt(id, seed, now) : farm.plantAt(id, seed, now);
          } finally {
            if (free && !result?.ok) farm.wallet.spend({ coins: cost });
          }
        } else if (action === 'harvest') {
          if (!tile.crop && !tile.perennial && !tile.animal) { skipped++; continue; }
          result = farm.harvestAt(id, now);
          if (result.ok && !tile.perennial && !tile.animal) {
            tiles.set(c, r, 0); // Clear soil without per-cell particle systems.
            regrowth?.bare(c, r, c, r);
          }
        }
      }
      if (result?.ok) {
        count++;
        const reward = result.reward;
        coins += reward?.coins ?? reward?.money?.coins ?? 0;
        diamonds += reward?.money?.diamonds ?? 0; xp += reward?.xp ?? 0;
        qty += reward?.resource?.qty ?? 0; lost += reward?.resource?.lost ?? 0;
      } else { skipped++; reason = result?.reason ?? reason; }
    }
    return `Đã ${action === 'hoe' ? 'cày' : action === 'sow' ? 'gieo' : 'thu'} ${count} ô · Bỏ qua ${skipped}${reason ? ` (${reason})` : ''}` +
      (action === 'harvest' ? ` · +${coins} xu · +${diamonds} kim cương · +${xp} XP · +${qty} vào kho${lost ? ` · Kho đầy, mất ${lost}` : ''}` : '');
  }

  return function run(action, value, options = {}) {
    const { farm, tractor, tiles, td } = getWorld(), now = gameNow();
    if (action === 'time' || action === 'season') {
      advanceGameTime(action === 'season' ? seasonAt(now, farm.epoch).msLeft : value);
      return action === 'season' ? 'Đã sang mùa kế tiếp' : 'Đã tua thời gian';
    }
    if (action === 'hour') { setHour(value); return `Giờ trời: ${value}h`; }
    if (action === 'money') { farm.wallet.add(value); return 'Đã cộng tiền'; }
    if (action === 'fullMoney') {
      farm.wallet.add(Object.fromEntries(['coins', 'diamonds', 'medals'].map(k => [k, Math.max(0, 1_000_000_000 - farm.wallet.get(k))])));
      return 'Tiền đạt ít nhất 1 tỷ mỗi loại';
    }
    if (action === 'level') { farm.debugSetLevel(value === 'next' ? Math.min(MAX_LEVEL, farm.level + 1) : value); return `Đã đặt cấp ${farm.level}`; }
    if (action === 'inventory') {
      const snapshot = farm.inventory.exportState();
      const types = new Set([...resources, ...Object.keys(snapshot.resources), ...Object.keys(snapshot.capacities)]);
      for (const type of types) {
        if (value === 'fill') farm.inventory.add(type, farm.inventory.capacity(type) - farm.inventory.get(type));
        else farm.inventory.spend(type, farm.inventory.get(type));
      }
      return value === 'fill' ? 'Đã đầy kho mọi tài nguyên' : 'Đã xóa kho';
    }
    if (action === 'unlock') {
      tiles.setUnlock(td.ZN.reduce((max, zone) => Math.max(max, zone), 0));
      onWorldChange(); return 'Đã mở hết vùng';
    }
    if (['hoe', 'sow', 'harvest'].includes(action)) return area(action, options.size, options.free, now);
    if (action === 'water') {
      const result = farm.waterAll(now);
      if (!result.ok) throw new Error(result.reason);
      tiles.waterAll(); return `Đã tưới ${result.reward.watered} cây/hoa`;
    }
    if (action === 'ripen') {
      // Backdated cycle checkpoints must remain readable by the unchanged save validator.
      let duration = 0;
      for (const id of farm.tileIds()) {
        const tile = farm.getTile(id);
        if (tile.crop) duration = Math.max(duration, getPlant(tile.crop.cropId).growthSeconds * 1000);
        if (tile.perennial) {
          const def = getPlant(tile.perennial.plantId);
          duration = Math.max(duration, def.kind === 'tree' ? SEASON_MS : def.cycleSeconds * 1000);
        }
        if (tile.animal) duration = Math.max(duration, getAnimal(tile.animal.animalId).cycleSeconds * 1000);
      }
      for (const state of farm.buildingList()) duration = Math.max(duration, getBuilding(state.item).cycleSeconds * 1000);
      const lead = Math.max(0, farm.epoch + duration - now);
      const result = farm.debugRipen(lead ? advanceGameTime(lead) : now);
      return `Đã làm chín ${result.ready} cây/con/công trình${result.waitingTrees ? ` · ${result.waitingTrees} cây ăn quả chờ đúng mùa` : ''}`;
    }
    if (action === 'fuel') { tractor.debugFill(now); return 'Đã đầy xăng máy kéo và mọi trạm'; }
    if (action === 'market') { farm.debugFillMarket(now); return 'Đã đầy sức mua mọi quầy'; }
    if (action === 'quests') { farm.debugCompleteQuests(); return 'Nhiệm vụ đang mở đã hoàn thành; nhận thưởng ở bảng J'; }
    if (action === 'save') { saveNow(); return 'Đã lưu nông trại'; }
    if (action === 'delete') return clearSave();
    throw new Error('Thao tác thử nghiệm không hợp lệ.');
  };
}
