import { getBuilding } from '../systems/buildings/data.ts';
import { getAnimal } from '../systems/animals/data.ts';
import { TOOL_DEFS } from './toolDefs.ts';
const TOOLS = Object.fromEntries(TOOL_DEFS.map(t => [t.id.toUpperCase(), t.code]));

// One successful cell = one unit of fuel. Invalid/no-op cells never consume fuel.
export function workTractorCell(w, c, r, tool, seed, now) {
  const { td, tiles, farm, occupancy, plantAssets } = w;
  const fail = reason => ({ ok: false, reason });
  if (!td.inside(c, r)) return fail('Ngoài bản đồ.');
  const [x, z] = td.cellCenter(c, r);
  if (!w.near(x, z)) return fail('Lại gần hơn.');
  const obj = occupancy.at(c, r);
  if (tool === TOOLS.CLEAR && getBuilding(obj?.item.id)) return occupancy.harvestAt(c, r, now);
  const allowed = tiles.canFarm(c, r);
  if (allowed !== true) return fail(allowed);
  const id = r * td.NX + c, tile = farm.getTile(id);
  if (tile.sprinkler) return fail('Ô này có vòi tưới.');
  if (tool === TOOLS.HOE) {
    const reason = tiles.useTool(tool, c, r);
    if (reason) return fail(reason);
    farm.setTilled(id); return { ok: true };
  }
  if (tool === TOOLS.SEED) {
    if (!seed) return fail('Chưa chọn giống.');
    if (!plantAssets.hasAsset(seed) || plantAssets.failed(seed)) return fail('Chưa có mô hình cho giống này');
    if (!plantAssets.get(seed)) { void plantAssets.ensure(seed); return fail('Đang tải mô hình giống…'); }
    return getAnimal(seed) ? farm.buyAnimalAt(id, seed, now) : farm.plantAt(id, seed, now);
  }
  if (tool === TOOLS.WATER) {
    if (!tile.tilled && !tile.perennial && !tile.animal) return fail('Chỉ tưới được ô đã cuốc');
    if (tile.animal || farm.isWetAt(id, now) || tiles.get(c, r) === 2) return fail('Ô này chưa cần tưới.');
    if (tile.crop || tile.perennial) {
      const result = farm.waterAt(id, now);
      if (!result.ok) return result;
    }
    const reason = tiles.useTool(tool, c, r);
    return reason ? fail(reason) : { ok: true };
  }
  if (tool === TOOLS.CLEAR) {
    if (tile.crop || tile.perennial || tile.animal) {
      const result = farm.harvestAt(id, now);
      if (!result.ok) return result;
      if (!tile.perennial && !tile.animal) tiles.useTool(tool, c, r);
      return result;
    }
    if (!tile.tilled) return fail('Không có gì để thu.');
    const reason = tiles.useTool(tool, c, r);
    return reason ? fail(reason) : { ok: true };
  }
  return fail('Công cụ này không làm vùng 3×3.');
}
