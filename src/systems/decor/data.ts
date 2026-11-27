export interface DecorDefinition {
  id: string;
  kind: 'decor' | 'furniture';
  requiredLevel: number;
  cost: { coins: number };
  footprint: readonly [number, number];
  blocking: boolean;
}

// Prototype: đồ làm đẹp rẻ (20–300 xu), mở sớm ở cấp 2–40, không tạo thu nhập/XP.
// Giá/cấp tường minh để cân bằng riêng từng món; footprint/blocking khớp JSON asset.
// Bán trả đúng 50% giá mua. Đồ miễn phí cũ trong items.json không có tiền hoàn.
export const DECOR: readonly DecorDefinition[] = [
  { id: 'deco_bien_chi_duong_1x1', kind: 'decor', requiredLevel: 2, cost: { coins: 20 }, footprint: [1, 1], blocking: true },
  { id: 'deco_bu_nhin_1x1', kind: 'decor', requiredLevel: 4, cost: { coins: 40 }, footprint: [1, 1], blocking: true },
  { id: 'deco_chau_hoa_1x1', kind: 'decor', requiredLevel: 2, cost: { coins: 30 }, footprint: [1, 1], blocking: true },
  { id: 'deco_cong_go_1x1', kind: 'decor', requiredLevel: 8, cost: { coins: 60 }, footprint: [1, 1], blocking: false },
  { id: 'deco_den_duong_1x1', kind: 'decor', requiredLevel: 12, cost: { coins: 100 }, footprint: [1, 1], blocking: true },
  { id: 'deco_dong_rom_1x1', kind: 'decor', requiredLevel: 3, cost: { coins: 20 }, footprint: [1, 1], blocking: true },
  { id: 'deco_ghe_dai_2x1', kind: 'decor', requiredLevel: 6, cost: { coins: 50 }, footprint: [2, 1], blocking: true },
  { id: 'deco_hang_rao_da_1x1', kind: 'decor', requiredLevel: 5, cost: { coins: 20 }, footprint: [1, 1], blocking: true },
  { id: 'deco_hop_thu_1x1', kind: 'decor', requiredLevel: 10, cost: { coins: 60 }, footprint: [1, 1], blocking: true },
  { id: 'deco_thung_tron_1x1', kind: 'decor', requiredLevel: 3, cost: { coins: 30 }, footprint: [1, 1], blocking: true },
  { id: 'fur_ban_dieu_khac', kind: 'furniture', requiredLevel: 30, cost: { coins: 200 }, footprint: [1, 1], blocking: true },
  { id: 'fur_ban_do_khoang', kind: 'furniture', requiredLevel: 35, cost: { coins: 240 }, footprint: [1, 1], blocking: true },
  { id: 'fur_bep', kind: 'furniture', requiredLevel: 15, cost: { coins: 120 }, footprint: [1, 1], blocking: true },
  { id: 'fur_dan_piano', kind: 'furniture', requiredLevel: 40, cost: { coins: 300 }, footprint: [1, 1], blocking: true },
  { id: 'fur_gia_ve', kind: 'furniture', requiredLevel: 20, cost: { coins: 140 }, footprint: [1, 1], blocking: true },
];

export const getDecor = (id: string) => DECOR.find(item => item.id === id);
export const decorRefund = (id: string) => Math.floor((getDecor(id)?.cost.coins ?? 0) / 2);
