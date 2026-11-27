// T-060: "Reset nông trại" – dọn sạch bản đồ để chơi lại, hoàn 50% những gì đã bỏ ra để đặt/trồng.
// Thuần (không Babylon/DOM). Làm trên bản lưu đã migration (save.serialize()), trả về bản lưu mới + biên lai.
// Giữ: cấp/XP, tiền đang có, kho đồ, khu đất đã mở, máy kéo (bình xăng), cây hoang của bản đồ, cây trong kho,
// nhiệm vụ, quầy chợ, giờ/ngày, đất đào được (soil).
// Dọn: công trình, máy chế biến (+ hàng chờ), đồ trang trí/nội thất/hàng rào, trạm xăng, trụ dịch chuyển,
// cây trồng, cây lâu năm đã trồng, vật nuôi, vòi tưới, đất đã cuốc, địa hình đã đào/đắp/sơn, ao.
import { getBuilding } from '../systems/buildings/data.ts';
import { getProcessingBuilding, getRecipe } from '../systems/processing/data.ts';
import { getDecor } from '../systems/decor/data.ts';
import { FUEL_STATION } from '../systems/tractor/data.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { getPlant } from '../systems/farming/data.ts';
import { getAnimal } from '../systems/animals/data.ts';
import { SPRINKLER_COST } from '../systems/quests/data.ts';

export const RESET_REFUND = 0.5;

type Money = { coins: number; diamonds: number; medals: number };
export type ResetReceipt = { money: Money; resources: Record<string, number>; lostResources: Record<string, number>; removed: number; storedTrees: number };
type Json = Record<string, any>;

const half = (value: number | undefined) => Math.floor((value ?? 0) * RESET_REFUND);

function objectCost(item: string): Partial<Money> | null {
  const building = getBuilding(item) ?? getProcessingBuilding(item);
  if (building) return building.cost;
  const decor = getDecor(item);
  if (decor) return decor.cost;
  if (item === FUEL_STATION.id) return FUEL_STATION.cost;
  if (item === TELEPORT_POST.id) return TELEPORT_POST.cost;
  return null; // đồ cũ không có giá (hàng rào/thùng gỗ bản xem thử)
}

export function resetFarmSave(save: Json): { save: Json; receipt: ResetReceipt } {
  const out = structuredClone(save), farm = out.farm;
  const money: Money = { coins: 0, diamonds: 0, medals: 0 }, resources: Record<string, number> = {};
  const addMoney = (cost: Partial<Money> | null) => {
    if (!cost) return;
    for (const key of ['coins', 'diamonds', 'medals'] as const) money[key] += half(cost[key]);
  };
  let removed = 0, stored = 0;

  for (const obj of out.objects ?? []) { addMoney(objectCost(obj.item)); removed++; }
  out.objects = [];

  const wild = new Set<number>((farm.wildTrees ?? []).filter((t: Json) => !t.dug).map((t: Json) => t.id));
  const tiles: Json = {};
  for (const [key, tile] of Object.entries<Json>(farm.tiles ?? {})) {
    const id = Number(key);
    if (wild.has(id)) { tiles[key] = tile; continue; } // cây hoang thuộc bản đồ, giữ nguyên
    if (tile.crop) addMoney({ coins: getPlant(tile.crop.cropId)?.seedCost });
    // Cây hoang đã đào rồi đặt lại (không tốn xu, cờ mature): trả về kho cây, không hoàn tiền.
    if (tile.perennial?.mature) { (farm.treeStorage ??= []).push({ ...tile.perennial }); stored++; }
    else if (tile.perennial) addMoney({ coins: getPlant(tile.perennial.plantId)?.seedCost });
    if (tile.animal) addMoney({ coins: getAnimal(tile.animal.animalId)?.cost });
    if (tile.sprinkler) addMoney({ medals: SPRINKLER_COST });
    if (tile.crop || tile.perennial || tile.animal || tile.sprinkler) removed++;
  }
  farm.tiles = tiles;

  // Máy chế biến đã tính trong objects; hàng đang chờ hoàn 50% nguyên liệu vào kho.
  for (const state of farm.processing ?? []) {
    for (const job of state.queue ?? []) {
      for (const input of getRecipe(job.recipe)?.inputs ?? []) resources[input.type] = (resources[input.type] ?? 0) + input.qty;
    }
  }
  farm.buildings = [];
  farm.processing = [];

  const wallet = farm.wallet;
  for (const key of ['coins', 'diamonds', 'medals'] as const) wallet[key] = (wallet[key] ?? 0) + money[key];
  const inventory = farm.inventory, refunded: Record<string, number> = {}, lost: Record<string, number> = {};
  for (const [type, qty] of Object.entries(resources)) {
    const want = half(qty);
    if (!want) continue;
    const have = inventory.resources[type] ?? 0, cap = inventory.capacities?.[type] ?? inventory.defaultCapacity;
    const got = Math.max(0, Math.min(want, cap - have));
    if (got) { inventory.resources[type] = have + got; refunded[type] = got; }
    if (want > got) lost[type] = want - got;
  }

  // Ô đất: chỉ giữ ô của cây hoang (Tiles tự đồng bộ lại theo FarmState khi nạp).
  const tileList: number[] = out.tiles ?? [], keep: number[] = [];
  for (let k = 0; k < tileList.length; k += 2) if (wild.has(tileList[k])) keep.push(tileList[k], tileList[k + 1]);
  out.tiles = keep;
  out.terrain = { v: 2, h: [], dirt: [], holes: [], surf: [] };
  out.ponds = [];
  if (out.tractor) out.tractor = { ...out.tractor, stations: [] };
  if (out.teleport) out.teleport = { ...out.teleport, posts: [] };
  return { save: out, receipt: { money, resources: refunded, lostResources: lost, removed, storedTrees: stored } };
}
