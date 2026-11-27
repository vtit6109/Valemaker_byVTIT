import { createFullCatalog, plantBalance, treeBalance } from './catalogFull.ts';
import type { Season } from '../progression/season.ts';

export interface CropReward {
  coins: number;
  xp: number;
  resource: { type: string; qty: number };
}

export interface CropDefinition {
  id: string;
  name: string;
  seedCost: number;
  growthSeconds: number;
  seasons: readonly Season[];
  requiredLevel: number;
  reward: CropReward;
}

// T-022: keep legacy identities/unlocks; use the shared T-017 curve.
// Real-time durations stay familiar, clamped to the early-game 5–60 minutes.
export const LEGACY_CROPS: readonly CropDefinition[] = ([
  { id: 'cai_ngot', name: 'Cải ngọt', growthSeconds: 300, seasons: [0, 1, 2, 3], requiredLevel: 1 },
  { id: 'cu_cai', name: 'Củ cải trắng', growthSeconds: 300, seasons: [0, 2, 3], requiredLevel: 1 },
  { id: 'lua_nep', name: 'Lúa nếp thơm', growthSeconds: 480, seasons: [0, 1, 2], requiredLevel: 2 },
  { id: 'ca_chua_bi', name: 'Cà chua bi', growthSeconds: 720, seasons: [0, 1], requiredLevel: 3 },
  { id: 'bap_vang', name: 'Bắp vàng mật', growthSeconds: 1200, seasons: [1, 2], requiredLevel: 4 },
  { id: 'dau_xanh', name: 'Đậu xanh mẩy', growthSeconds: 1800, seasons: [0, 1], requiredLevel: 5 },
  { id: 'dau_tay', name: 'Dâu tây sương', growthSeconds: 3600, seasons: [0, 3], requiredLevel: 6 },
  { id: 'bi_do', name: 'Bí đỏ tròn', growthSeconds: 3600, seasons: [1, 2], requiredLevel: 8 },
] satisfies Omit<CropDefinition, 'seedCost' | 'reward'>[]).map(plant => ({
  ...plant, ...plantBalance(plant.id, 'crop', plant.requiredLevel, plant.growthSeconds),
}));

export function getCrop(cropId: string): CropDefinition | undefined {
  return CROPS.find(crop => crop.id === cropId);
}

export interface PerennialDefinition {
  id: string;
  name: string;
  kind: 'tree' | 'flower';
  seedCost: number;
  /** Trees bear only at season boundaries; flowers use a real-time cycle. */
  cycleSeconds: number;
  seasons: readonly Season[];
  requiredLevel: number;
  color: string;
  reward: CropReward;
}

export type TreeEnvironment = 'lowWet' | 'mid' | 'highCold';
export interface TreeDefinition extends PerennialDefinition {
  kind: 'tree';
  preferredEnvironment: TreeEnvironment;
}

// Identity/climate only; prices and every harvest reward share treeBalance().
// Existing IDs, names, levels and seasons are unchanged. Early choices are dense;
// later temperate/nut varieties spread to level 200 without changing T-017.
export const TREES: readonly TreeDefinition[] = ([
  { id: 'oi_mat', name: 'Ổi mật xanh', seasons: [0, 1, 2], requiredLevel: 1, color: '#b6dc55', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'quyt_nang', name: 'Quýt nắng vàng', seasons: [2, 3], requiredLevel: 2, color: '#ffac32', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'man_tim', name: 'Mận tím đồi', seasons: [0, 1], requiredLevel: 3, color: '#ac64cd', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'khe_hong', name: 'Khế hồng sớm', seasons: [1, 3], requiredLevel: 4, color: '#f2778d', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'tao', name: 'Táo', seasons: [2], requiredLevel: 3, color: '#df5950', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'chuoi', name: 'Chuối', seasons: [0, 1, 2], requiredLevel: 5, color: '#e4cf54', preferredEnvironment: 'lowWet', resource: 'trai_cay' },
  { id: 'tre', name: 'Tre', seasons: [0, 1], requiredLevel: 7, color: '#92b857', preferredEnvironment: 'lowWet', resource: 'mang' },
  { id: 'cam', name: 'Cam', seasons: [2, 3], requiredLevel: 10, color: '#ed983e', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'chanh', name: 'Chanh', seasons: [0, 1, 2], requiredLevel: 14, color: '#b9d455', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'xoai', name: 'Xoài', seasons: [1], requiredLevel: 19, color: '#efb24e', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'dua_xiem', name: 'Dừa xiêm', seasons: [0, 1, 2], requiredLevel: 25, color: '#92bf5c', preferredEnvironment: 'lowWet', resource: 'trai_cay' },
  { id: 'dao', name: 'Đào', seasons: [1], requiredLevel: 35, color: '#ee9e96', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'le', name: 'Lê', seasons: [2], requiredLevel: 50, color: '#d0cc69', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'anh_dao', name: 'Anh đào', seasons: [0, 1], requiredLevel: 75, color: '#d75678', preferredEnvironment: 'mid', resource: 'trai_cay' },
  { id: 'hanh_nhan', name: 'Hạnh nhân', seasons: [2], requiredLevel: 110, color: '#c6a77b', preferredEnvironment: 'highCold', resource: 'hat' },
  { id: 'oc_cho', name: 'Óc chó', seasons: [2], requiredLevel: 150, color: '#ae8c64', preferredEnvironment: 'highCold', resource: 'hat' },
  { id: 'thong', name: 'Thông', seasons: [2, 3], requiredLevel: 200, color: '#83a667', preferredEnvironment: 'highCold', resource: 'hat' },
] satisfies (Pick<TreeDefinition, 'id' | 'name' | 'seasons' | 'requiredLevel' | 'color' | 'preferredEnvironment'> & { resource: string })[])
  .map(({ resource, ...identity }) => {
    const balance = treeBalance(identity.requiredLevel, identity.seasons.length);
    return { ...identity, kind: 'tree', cycleSeconds: 0, seedCost: balance.seedCost,
      reward: { coins: balance.coins, xp: balance.xp, resource: { type: resource, qty: balance.qty } } };
  });
export const LEGACY_FLOWERS: readonly PerennialDefinition[] = ([
  { id: 'cuc_suong', name: 'Cúc sương trắng', kind: 'flower', cycleSeconds: 300, seasons: [0, 1, 2, 3], requiredLevel: 1, color: '#fff2db' },
  { id: 'hoa_chuong', name: 'Chuông tím biếc', kind: 'flower', cycleSeconds: 300, seasons: [0, 1, 2, 3], requiredLevel: 2, color: '#ad79e2' },
  { id: 'hoa_lua', name: 'Hoa lửa cam', kind: 'flower', cycleSeconds: 420, seasons: [0, 1, 2, 3], requiredLevel: 3, color: '#ff854b' },
  { id: 'sao_hong', name: 'Sao hồng nhỏ', kind: 'flower', cycleSeconds: 600, seasons: [0, 1, 2, 3], requiredLevel: 4, color: '#ef75ae' },
] satisfies Omit<PerennialDefinition, 'seedCost' | 'reward'>[]).map(plant => ({
  ...plant, ...plantBalance(plant.id, 'flower', plant.requiredLevel, plant.cycleSeconds),
}));
const fullCatalog = createFullCatalog(LEGACY_CROPS, LEGACY_FLOWERS);
export const CROPS: readonly CropDefinition[] = [...LEGACY_CROPS, ...fullCatalog.crops];
export const FLOWERS: readonly PerennialDefinition[] = [...LEGACY_FLOWERS, ...fullCatalog.flowers];
export const PERENNIALS = [...TREES, ...FLOWERS];
export function getPerennial(id: string): PerennialDefinition | undefined {
  return PERENNIALS.find(plant => plant.id === id);
}
export function getPlant(id: string): CropDefinition | PerennialDefinition | undefined {
  return getCrop(id) ?? getPerennial(id);
}
