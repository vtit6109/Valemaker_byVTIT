import { PRODUCTS } from '../processing/data.ts';
export interface StallDefinition {
  id: string;
  name: string;
  offers: readonly { resource: string; qty: number; diamonds: number }[];
  upgradeResource: string;
}

// ValeMaker balance: one shared buying budget per stall, measured in whole lots.
export const STALLS: readonly StallDefinition[] = [
  { id: 'vuon_rau', name: 'Sạp Vườn rau', upgradeResource: 'rau', offers: [
    { resource: 'rau', qty: 10, diamonds: 5 }, { resource: 'ngu_coc', qty: 10, diamonds: 6 },
    { resource: 'thao_moc', qty: 10, diamonds: 8 }, { resource: 'nam', qty: 10, diamonds: 9 },
    { resource: 'ca_chua', qty: 10, diamonds: 7 }, { resource: 'dau', qty: 10, diamonds: 8 },
    // Same stall, lot size and value as their former shared bean/vegetable stock.
    { resource: 'hat', qty: 10, diamonds: 8 }, { resource: 'mang', qty: 10, diamonds: 5 },
  ] },
  { id: 'qua_ngot', name: 'Sạp Quả ngọt', upgradeResource: 'trai_cay', offers: [
    { resource: 'trai_cay', qty: 10, diamonds: 7 }, { resource: 'qua_mong', qty: 10, diamonds: 9 },
  ] },
  { id: 'dong_co', name: 'Sạp Đồng cỏ', upgradeResource: 'long_vu', offers: [
    { resource: 'trung', qty: 10, diamonds: 7 }, { resource: 'sua', qty: 10, diamonds: 9 },
    { resource: 'len', qty: 10, diamonds: 10 }, { resource: 'long_vu', qty: 10, diamonds: 6 },
  ] },
  { id: 'che_bien', name: 'Sạp Thành phẩm', upgradeResource: 'nuoc_ep', offers: Object.entries(PRODUCTS).map(([resource, product]) => ({ resource, qty: 1, diamonds: product.diamonds })) },
  { id: 'huong_hoa', name: 'Sạp Hương hoa', upgradeResource: 'hoa', offers: [
    { resource: 'hoa', qty: 10, diamonds: 8 },
  ] },
];

export const MAX_STALL_LEVEL = 5;
export const STORAGE_PER_UPGRADE = 50;
export const getStall = (id: string) => STALLS.find(stall => stall.id === id);

export function stallStats(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > MAX_STALL_LEVEL) throw new RangeError('Cấp quầy không hợp lệ.');
  return {
    capacity: 4 + 2 * (level - 1), refillMs: (140 - 20 * level) * 1000,
    bonus: level - 1, upgradeCoins: 120 * level * level, upgradeQty: 10 * level,
  };
}
