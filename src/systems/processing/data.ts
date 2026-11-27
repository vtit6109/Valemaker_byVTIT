import type { Money } from '../economy/wallet.ts';

export interface ProcessingDefinition {
  id: string; name: string; requiredLevel: number; cost: Money;
  footprint: readonly [number, number];
}
export interface Recipe {
  id: string; building: string; name: string;
  inputs: readonly { type: string; qty: number }[];
  output: { type: string; qty: number }; seconds: number; xp: number;
}

// Explicit prototype purchase table; no upgrades or automatic production.
export const PROCESSING_BUILDINGS: readonly ProcessingDefinition[] = [
  { id: 'bld_may_ep_2x1', name: 'Máy ép', requiredLevel: 12, cost: { coins: 600 }, footprint: [2, 1] },
  { id: 'bld_xuong_mut_3x3', name: 'Xưởng mứt', requiredLevel: 18, cost: { coins: 1000 }, footprint: [3, 3] },
  { id: 'bld_to_ong_2x2', name: 'Tổ ong', requiredLevel: 22, cost: { coins: 1200 }, footprint: [2, 2] },
  { id: 'bld_xuong_pho_mai_2x2', name: 'Xưởng phô mai', requiredLevel: 28, cost: { coins: 1600 }, footprint: [2, 2] },
  { id: 'bld_may_bo_lac_2x2', name: 'Máy bơ lạc', requiredLevel: 32, cost: { coins: 1900 }, footprint: [2, 2] },
  { id: 'bld_may_dong_hop_ca_chua_2x2', name: 'Máy đóng hộp cà chua', requiredLevel: 38, cost: { coins: 2400 }, footprint: [2, 2] },
  { id: 'bld_xuong_dau_phu_2x2', name: 'Xưởng đậu phụ', requiredLevel: 45, cost: { coins: 2800 }, footprint: [2, 2] },
  { id: 'bld_xuong_tra_2x2', name: 'Xưởng trà', requiredLevel: 55, cost: { coins: 3500 }, footprint: [2, 2] },
  { id: 'bld_xuong_ruou_2x2', name: 'Xưởng rượu', requiredLevel: 70, cost: { coins: 4500 }, footprint: [2, 2] },
  { id: 'bld_khung_cui_2x2', name: 'Khung cửi', requiredLevel: 90, cost: { coins: 6000 }, footprint: [2, 2] },
  { id: 'bld_may_chiet_mau_2x2', name: 'Máy chiết màu', requiredLevel: 110, cost: { coins: 7500 }, footprint: [2, 2] },
];

// Value comparison uses base market diamonds/unit (economy/data.ts), before stall bonuses.
// One output is sold as one lot. Each row gives ~30–60% more value than all inputs:
// juice: 5 fruit × 0.7 = 3.5 → 5 (+43%); berry juice: 4 × 0.9 = 3.6 → 5 (+39%).
// jam: 6 berry × 0.9 = 5.4 → 8 (+48%); honey: 5 flower × 0.8 = 4 → 6 (+50%).
// cheese: 6 milk × 0.9 = 5.4 → 8 (+48%); peanut butter: 5 bean × 0.8 = 4 → 6 (+50%).
// cans: 6 tomato × 0.7 = 4.2 → 6 (+43%); tofu: 4 bean × 0.8 = 3.2 → 5 (+56%).
// tea: 5 herb × 0.8 = 4 → 6 (+50%); wine: 8 berry × 0.9 = 7.2 → 10 (+39%).
// cloth: 6 wool × 1 = 6 → 9 (+50%); dye: 4 flower × 0.8 + 2 herb × 0.8 = 4.8 → 7 (+46%).
// T017 groups peanuts/soy into dau and grapes into qua_mong; recipes use that shared stock.
export const RECIPES: readonly Recipe[] = [
  { id: 'ep_trai_cay', building: 'bld_may_ep_2x1', name: 'Ép trái cây', inputs: [{ type: 'trai_cay', qty: 5 }], output: { type: 'nuoc_ep', qty: 1 }, seconds: 120, xp: 20 },
  { id: 'ep_qua_mong', building: 'bld_may_ep_2x1', name: 'Ép quả mọng', inputs: [{ type: 'qua_mong', qty: 4 }], output: { type: 'nuoc_ep', qty: 1 }, seconds: 150, xp: 22 },
  { id: 'sen_mut', building: 'bld_xuong_mut_3x3', name: 'Sên mứt', inputs: [{ type: 'qua_mong', qty: 6 }], output: { type: 'mut', qty: 1 }, seconds: 300, xp: 35 },
  { id: 'u_mat', building: 'bld_to_ong_2x2', name: 'Ủ mật hoa', inputs: [{ type: 'hoa', qty: 5 }], output: { type: 'mat_ong', qty: 1 }, seconds: 360, xp: 30 },
  { id: 'u_pho_mai', building: 'bld_xuong_pho_mai_2x2', name: 'Ủ phô mai', inputs: [{ type: 'sua', qty: 6 }], output: { type: 'pho_mai', qty: 1 }, seconds: 480, xp: 40 },
  { id: 'xay_bo_lac', building: 'bld_may_bo_lac_2x2', name: 'Xay bơ lạc', inputs: [{ type: 'dau', qty: 5 }], output: { type: 'bo_lac', qty: 1 }, seconds: 240, xp: 30 },
  { id: 'dong_hop', building: 'bld_may_dong_hop_ca_chua_2x2', name: 'Đóng hộp cà chua', inputs: [{ type: 'ca_chua', qty: 6 }], output: { type: 'ca_chua_hop', qty: 1 }, seconds: 300, xp: 32 },
  { id: 'ep_dau_phu', building: 'bld_xuong_dau_phu_2x2', name: 'Ép đậu phụ', inputs: [{ type: 'dau', qty: 4 }], output: { type: 'dau_phu', qty: 1 }, seconds: 240, xp: 28 },
  { id: 'sao_tra', building: 'bld_xuong_tra_2x2', name: 'Sao trà thảo mộc', inputs: [{ type: 'thao_moc', qty: 5 }], output: { type: 'tra', qty: 1 }, seconds: 420, xp: 38 },
  { id: 'u_ruou', building: 'bld_xuong_ruou_2x2', name: 'Ủ rượu quả mọng', inputs: [{ type: 'qua_mong', qty: 8 }], output: { type: 'ruou', qty: 1 }, seconds: 900, xp: 60 },
  { id: 'det_vai', building: 'bld_khung_cui_2x2', name: 'Dệt vải len', inputs: [{ type: 'len', qty: 6 }], output: { type: 'vai_len', qty: 1 }, seconds: 600, xp: 50 },
  { id: 'chiet_mau', building: 'bld_may_chiet_mau_2x2', name: 'Chiết màu hoa', inputs: [{ type: 'hoa', qty: 4 }, { type: 'thao_moc', qty: 2 }], output: { type: 'mau_hoa', qty: 1 }, seconds: 480, xp: 45 },
];
// Icon thành phẩm: dùng icon sản phẩm khi có; Đậu phụ/Trà/Rượu/Màu hoa chưa có ảnh riêng nên tạm
// dùng icon xưởng (PLACEHOLDER – cần xuất res_*.png từ Blender).
export const PRODUCTS: Readonly<Record<string, { name: string; diamonds: number; icon: string }>> = {
  nuoc_ep: { name: 'Nước ép vườn', diamonds: 5, icon: 'res_nuoc_ep' },
  mut: { name: 'Mứt quả mọng', diamonds: 8, icon: 'res_mut' },
  mat_ong: { name: 'Mật hoa', diamonds: 6, icon: 'res_mat_ong' },
  pho_mai: { name: 'Phô mai nắng', diamonds: 8, icon: 'res_pho_mai' },
  bo_lac: { name: 'Bơ lạc mịn', diamonds: 6, icon: 'res_gia_vi' },
  ca_chua_hop: { name: 'Cà chua đóng hộp', diamonds: 6, icon: 'res_do_hop' },
  dau_phu: { name: 'Đậu phụ mềm', diamonds: 5, icon: 'bld_xuong_dau_phu_2x2' },
  tra: { name: 'Trà thảo mộc', diamonds: 6, icon: 'bld_xuong_tra_2x2' },
  ruou: { name: 'Rượu quả mọng', diamonds: 10, icon: 'bld_xuong_ruou_2x2' },
  vai_len: { name: 'Vải len mây', diamonds: 9, icon: 'res_vai' },
  mau_hoa: { name: 'Màu hoa vườn', diamonds: 7, icon: 'bld_may_chiet_mau_2x2' },
};
export const QUEUE_CAPACITY = 3;
export const getProcessingBuilding = (id: string) => PROCESSING_BUILDINGS.find(b => b.id === id);
export const getRecipe = (id: string) => RECIPES.find(r => r.id === id);
