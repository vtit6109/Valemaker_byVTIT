import type { CropDefinition, PerennialDefinition } from './data.ts';
import type { Season } from '../progression/season.ts';
import { SEASON_MS } from '../progression/season.ts';

export type PlantGroup = 'crop' | 'flower' | 'herb' | 'mushroom';
// Identity table copied from plant_models_full.json (186 plants; trees/minerals excluded).
// Only IDs/names live here; every new balance value is derived below. The test
// compares this table with the source JSON so future asset changes cannot drift.
export const PLANT_NAMES: Record<PlantGroup, readonly (readonly [string, string])[]> = {
  crop: [
    ["bap_cai_do", "Bắp cải đỏ"],
    ["bap_cai_savoy", "Bắp cải Savoy"],
    ["bap_cai_xanh", "Bắp cải xanh"],
    ["bap_vang", "bap_vang"],
    ["bi_acorn", "Bí acorn"],
    ["bi_do", "bi_do"],
    ["bi_ma_trang", "Bí ma trắng"],
    ["bi_ngo", "Bí ngô"],
    ["bi_ngoi", "Bí ngòi"],
    ["bi_ngoi_lodge", "Bí ngòi vàng Lodge"],
    ["ca_chua", "Cà chua"],
    ["ca_chua_beefsteak", "Cà chua Beefsteak"],
    ["ca_chua_beefsteak_den", "Cà chua Beefsteak đen"],
    ["ca_chua_beefsteak_vang", "Cà chua Beefsteak vàng"],
    ["ca_chua_bi", "ca_chua_bi"],
    ["ca_chua_cherokee", "Cà chua Cherokee"],
    ["ca_chua_cherry", "Cà chua cherry"],
    ["ca_chua_cherry_den", "Cà chua cherry đen"],
    ["ca_chua_cherry_vang", "Cà chua cherry vàng"],
    ["ca_chua_to_ong", "Cà chua tổ ong"],
    ["ca_rot", "Cà rốt"],
    ["ca_rot_kyoto", "Cà rốt Kyoto"],
    ["ca_rot_lobbericher", "Cà rốt vàng Lobbericher"],
    ["ca_rot_tim", "Cà rốt tím"],
    ["ca_rot_trang", "Cà rốt trắng"],
    ["ca_tim", "Cà tím"],
    ["ca_tim_dai", "Cà tím dài"],
    ["ca_tim_trang", "Cà tím trắng"],
    ["cai_brussels", "Cải Brussels"],
    ["cai_lombardy", "Cải Lombardy"],
    ["cai_ngot", "cai_ngot"],
    ["cai_thao", "Cải thảo"],
    ["can_tay", "Cần tây"],
    ["can_tay_do", "Cần tây đỏ"],
    ["can_tay_hong", "Cần tây hồng"],
    ["can_tay_vang", "Cần tây vàng"],
    ["cu_cai", "cu_cai"],
    ["cu_cai_tron", "Củ cải tròn"],
    ["cu_den", "Củ dền"],
    ["cu_den_vang", "Củ dền vàng"],
    ["dai_mach", "Đại mạch"],
    ["dau_ga", "Đậu gà"],
    ["dau_lang", "Đậu lăng"],
    ["dau_nanh", "Đậu nành"],
    ["dau_que", "Đậu que"],
    ["dau_tam", "Đậu tằm"],
    ["dau_tay", "dau_tay"],
    ["dau_tay_trang", "Dâu tây trắng"],
    ["dau_van", "Đậu ván"],
    ["dau_xanh", "dau_xanh"],
    ["dua_canary", "Dưa Canary"],
    ["dua_cantaloupe", "Dưa vàng Cantaloupe"],
    ["dua_hau", "Dưa hấu"],
    ["dua_leo", "Dưa leo"],
    ["dua_luoi", "Dưa lưới"],
    ["dua_thom_do", "Dứa đỏ"],
    ["dua_thom_mauritius", "Dứa Mauritius"],
    ["dua_thom_vang", "Dứa vàng"],
    ["hanh_ngot", "Hành ngọt"],
    ["hanh_tim", "Hành tím"],
    ["hanh_trang", "Hành trắng"],
    ["hanh_vang", "Hành vàng"],
    ["he_tay", "Hẹ tây"],
    ["khoai_carolina", "Khoai tây Carolina"],
    ["khoai_tay", "Khoai tây"],
    ["khoai_vitelotte", "Khoai tây tím Vitelotte"],
    ["lac", "Lạc Tây Ban Nha"],
    ["lac_virginia", "Lạc Virginia"],
    ["lua_arborio", "Lúa Arborio"],
    ["lua_basmati", "Lúa Basmati"],
    ["lua_gao_do", "Lúa gạo đỏ thơm"],
    ["lua_japonica_den", "Lúa Japonica đen"],
    ["lua_mach_den", "Lúa mạch đen"],
    ["lua_mi", "Lúa mì"],
    ["lua_nep", "lua_nep"],
    ["mang_tay", "Măng tây"],
    ["mang_tay_tim", "Măng tây tím"],
    ["mang_tay_washington", "Măng tây Washington"],
    ["mui_tay_det", "Mùi tây lá dẹt"],
    ["mui_tay_xoan", "Mùi tây xoăn"],
    ["ngo_do_dau", "Ngô đỏ dâu"],
    ["ngo_junin", "Ngô Junin tím"],
    ["ngo_vang", "Ngô"],
    ["nho_cabernet", "Nho Cabernet"],
    ["nho_concord", "Nho Concord"],
    ["nho_crimson", "Nho Crimson"],
    ["nho_thompson", "Nho Thompson"],
    ["ot_do", "Ớt chuông đỏ"],
    ["ot_vang", "Ớt chuông vàng"],
    ["ot_xanh", "Ớt chuông xanh"],
    ["radicchio", "Radicchio"],
    ["rau_chan_vit", "Rau chân vịt"],
    ["rau_chan_vit_do", "Rau chân vịt đỏ"],
    ["rau_mui", "Rau mùi"],
    ["tieu_den", "Tiêu đen"],
    ["tieu_hong", "Tiêu hồng"],
    ["tieu_trang", "Tiêu trắng"],
    ["tieu_xanh", "Tiêu xanh"],
    ["toi_den", "Tỏi đen"],
    ["toi_do", "Tỏi đỏ"],
    ["toi_tim", "Tỏi tím"],
    ["toi_trang", "Tỏi trắng"],
    ["xa_lach", "Xà lách"],
  ],
  flower: [
    ["anh_tuc", "Anh túc"],
    ["at_a_rap", "Anh túc Ả Rập"],
    ["at_bang_dao", "Anh túc Băng Đảo"],
    ["at_california", "Anh túc California"],
    ["at_flanders", "Anh túc Flanders"],
    ["at_nho", "Anh túc tím nho"],
    ["bb_celestial", "Bìm bìm Thiên thanh"],
    ["bb_lam", "Bìm bìm lam trời"],
    ["bb_lua", "Bìm bìm lụa"],
    ["bb_ngoc", "Bìm bìm ngọc trai"],
    ["bb_noah", "Bìm bìm Noah"],
    ["cc_bizet", "Cẩm chướng Bizet"],
    ["cc_domingo", "Cẩm chướng Domingo"],
    ["cc_lam", "Cẩm chướng lam"],
    ["cc_salamanca", "Cẩm chướng Salamanca"],
    ["cc_trang", "Cẩm chướng trắng"],
    ["ctc_chanh", "Cẩm tú cầu chanh"],
    ["ctc_do", "Cẩm tú cầu đỏ"],
    ["ctc_hong", "Cẩm tú cầu hồng"],
    ["ctc_lam", "Cẩm tú cầu lam"],
    ["ctc_tim", "Cẩm tú cầu tím"],
    ["cuc", "Cúc"],
    ["cuc_cape", "Cúc Cape"],
    ["cuc_chau_phi", "Cúc châu Phi"],
    ["cuc_shasta", "Cúc Shasta"],
    ["cuc_suong", "cuc_suong"],
    ["cuc_swan", "Cúc Swan River"],
    ["hd_dat", "Hướng dương đất"],
    ["hd_hong", "Hướng dương hồng"],
    ["hd_ruc", "Hướng dương rực"],
    ["hd_rung", "Hướng dương rừng"],
    ["hd_trang", "Hướng dương trắng"],
    ["hoa_chuong", "hoa_chuong"],
    ["hoa_lua", "hoa_lua"],
    ["hong", "Hồng"],
    ["hong_damask", "Hồng Damask"],
    ["hong_grandiflora", "Hồng Grandiflora"],
    ["hong_provence", "Hồng Provence"],
    ["hong_ramanas", "Hồng Ramanas"],
    ["pl_binh_minh", "Phong lữ bình minh"],
    ["pl_do", "Phong lữ đỏ"],
    ["pl_hac", "Phong lữ hạc"],
    ["pl_lam", "Phong lữ lam"],
    ["pl_trang", "Phong lữ trắng"],
    ["px_hong", "Phlox hồng"],
    ["px_lam", "Phlox lam"],
    ["px_tim", "Phlox tím"],
    ["px_trang", "Phlox trắng"],
    ["sao_hong", "sao_hong"],
    ["tn_do", "Trạng nguyên đỏ"],
    ["tn_hong", "Trạng nguyên hồng"],
    ["tn_lam", "Trạng nguyên lam"],
    ["tn_trang", "Trạng nguyên trắng"],
    ["tn_vang", "Trạng nguyên vàng"],
    ["tulip_cam", "Tulip cam"],
    ["tulip_hong", "Tulip hồng"],
    ["tulip_lam", "Tulip lam"],
    ["tulip_sevilla", "Tulip Sevilla"],
    ["tulip_tim", "Tulip tím"],
  ],
  herb: [
    ["bac_ha", "Bạc hà"],
    ["bac_ha_cam", "Bạc hà cam"],
    ["bac_ha_dua", "Bạc hà dứa"],
    ["bac_ha_socola", "Bạc hà sô-cô-la"],
    ["cam_thao", "Cam thảo"],
    ["cuc_la_ma", "Cúc La Mã"],
    ["cuc_nhuom", "Cúc nhuộm"],
    ["hung_que", "Húng quế"],
    ["hung_que_chanh", "Húng chanh"],
    ["hung_que_tim", "Húng quế tím"],
    ["tra_den", "Trà đen"],
    ["tra_matcha", "Trà matcha"],
    ["tra_pho_nhi", "Trà phổ nhĩ"],
    ["tra_xanh", "Trà xanh"],
    ["xa_huong", "Cỏ xạ hương"],
    ["xa_huong_phap", "Cỏ xạ hương Pháp"],
  ],
  mushroom: [
    ["nam_cay_duong", "Nấm cây dương"],
    ["nam_du", "Nấm dù"],
    ["nam_huong", "Nấm hương"],
    ["nam_mo_trang", "Nấm mỡ trắng"],
    ["nam_nau", "Nấm nâu"],
    ["nam_porcini", "Nấm porcini"],
    ["nam_portobello", "Nấm portobello"],
    ["nam_thong_do", "Nấm thông đỏ"],
  ],
};

const groups = new Map(Object.entries(PLANT_NAMES).flatMap(([kind, plants]) =>
  plants.map(([id]) => [id, kind as PlantGroup] as const)));
export const plantGroup = (id: string): PlantGroup | undefined => groups.get(id);

function resourceFor(id: string, kind: PlantGroup): string {
  if (kind === 'flower') return 'hoa';
  if (kind === 'herb') return 'thao_moc';
  if (kind === 'mushroom') return 'nam';
  if (/^ca_chua/.test(id)) return 'ca_chua';
  if (/^(lua_|ngo_|dai_mach|bap_vang)/.test(id)) return 'ngu_coc';
  if (/^(dau_(?!tay)|lac)/.test(id)) return 'dau';
  if (/^(dau_tay|nho_)/.test(id)) return 'qua_mong';
  if (/^dua_thom/.test(id)) return 'trai_cay';
  return 'rau';
}

function seasonsFor(id: string, kind: PlantGroup): readonly Season[] {
  // Flowers keep the existing all-year recurring cycle. Mushrooms prefer cool
  // seasons; tea/herbs spring–autumn; warm fruiting crops summer–autumn.
  if (kind === 'flower' || /^bac_ha/.test(id)) return [0, 1, 2, 3];
  if (kind === 'mushroom' || /^(bap_cai|cai_|cu_|ca_rot|rau_chan_vit|toi_|hanh_|xa_lach|radicchio)/.test(id)) return [0, 2, 3];
  if (/^(bi_|ca_chua|ca_tim|dua_|ot_|ngo_|nho_|tieu_)/.test(id)) return [1, 2];
  return [0, 1, 2];
}

// Explicit familiarity order, independent of JSON/alphabetical order. Familiar
// vegetables lead; imported cultivars and colour variants come later. Each list
// alternates families so related variants are separated by other choices.
export const PLANT_PRIORITY: Record<PlantGroup, readonly string[]> = {
  crop: [
    'khoai_tay', 'ca_rot', 'xa_lach', 'hanh_tim', 'toi_trang', 'dua_leo', 'ot_xanh',
    'lua_mi', 'ca_tim', 'dau_que', 'cai_thao', 'ngo_vang', 'dua_hau', 'rau_mui',
    'bap_cai_xanh', 'can_tay', 'bi_ngoi', 'dau_nanh', 'rau_chan_vit', 'hanh_trang',
    'lac', 'cu_den', 'mang_tay', 'dau_van', 'dua_luoi', 'tieu_den', 'lua_arborio',
    'he_tay', 'ca_chua',
    'dai_mach', 'bap_cai_do', 'dua_thom_vang', 'cu_cai_tron', 'ot_do', 'mui_tay_det',
    'dau_tam', 'bi_ngo', 'toi_tim', 'nho_thompson', 'hanh_vang', 'ca_tim_dai',
    'lua_basmati', 'cai_brussels', 'dua_cantaloupe', 'can_tay_vang', 'ca_chua_cherry',
    'khoai_carolina', 'dau_lang', 'tieu_trang', 'bi_acorn', 'rau_chan_vit_do',
    'mang_tay_washington', 'ngo_do_dau', 'hanh_ngot', 'ca_rot_tim', 'dau_ga',
    'dua_thom_mauritius', 'ca_chua_beefsteak', 'bap_cai_savoy', 'nho_concord',
    'toi_do', 'lua_gao_do', 'ot_vang', 'mui_tay_xoan', 'bi_ngoi_lodge', 'lac_virginia',
    'ca_chua_cherry_vang', 'can_tay_hong', 'tieu_xanh', 'dua_canary', 'ca_rot_kyoto',
    'radicchio', 'nho_crimson', 'ca_tim_trang', 'ngo_junin', 'ca_chua_cherokee',
    'cu_den_vang', 'lua_mach_den', 'mang_tay_tim', 'dau_tay_trang', 'toi_den',
    'ca_chua_beefsteak_vang', 'can_tay_do', 'bi_ma_trang', 'ca_rot_lobbericher',
    'nho_cabernet', 'cai_lombardy', 'dua_thom_do', 'khoai_vitelotte',
    'ca_chua_cherry_den', 'lua_japonica_den', 'tieu_hong', 'ca_chua_to_ong',
    'ca_rot_trang', 'ca_chua_beefsteak_den',
  ],
  flower: [
    'cuc', 'hong', 'hd_ruc', 'cc_trang', 'tn_do', 'anh_tuc', 'tulip_hong', 'ctc_hong',
    'pl_do', 'bb_lam', 'px_hong', 'hd_dat', 'cuc_shasta', 'hong_damask', 'cc_bizet',
    'tn_trang', 'at_flanders', 'tulip_cam', 'ctc_lam', 'pl_trang', 'bb_celestial',
    'px_trang', 'hd_rung', 'cuc_cape', 'hong_grandiflora', 'cc_domingo', 'tn_hong',
    'at_california', 'tulip_tim', 'ctc_tim', 'pl_hac', 'bb_ngoc', 'px_tim', 'hd_hong',
    'cuc_chau_phi', 'hong_provence', 'cc_salamanca', 'tn_vang', 'at_bang_dao',
    'tulip_sevilla', 'ctc_do', 'pl_binh_minh', 'bb_lua', 'px_lam', 'hd_trang',
    'cuc_swan', 'hong_ramanas', 'cc_lam', 'tn_lam', 'at_a_rap', 'tulip_lam',
    'ctc_chanh', 'pl_lam', 'bb_noah', 'at_nho',
  ],
  herb: [
    'bac_ha', 'hung_que', 'tra_xanh', 'cuc_la_ma', 'hung_que_chanh', 'cam_thao',
    'xa_huong', 'bac_ha_cam', 'tra_den', 'cuc_nhuom', 'hung_que_tim', 'bac_ha_dua',
    'tra_matcha', 'xa_huong_phap', 'bac_ha_socola', 'tra_pho_nhi',
  ],
  mushroom: [
    'nam_huong', 'nam_mo_trang', 'nam_cay_duong', 'nam_nau', 'nam_du',
    'nam_portobello', 'nam_thong_do', 'nam_porcini',
  ],
};

// One new vegetable at every level 2–30, with flowers at eight of those levels
// and the first herb at 25. Later unlocks follow t^1.55: gaps grow towards 250.
const EARLY_FLOWER_LEVELS = [3, 7, 11, 15, 19, 23, 27, 30];
const CATALOG_MAX_LEVEL = 250;
const EARLY_MINUTES = [5, 30, 10, 60, 15, 45, 20];
const LATER_MINUTES = [15, 120, 30, 360, 60, 720, 45, 240];

// Fixed T-017 anchors (original Cải ngọt / Sao hồng). Do not read the live
// legacy definitions here: rebalancing them must not compound every new plant.
const BALANCE_ANCHORS = {
  crop: { seconds: 120, seedCost: 12, coins: 21, xp: 12, qty: 2 },
  flower: { seconds: 600, seedCost: 100, coins: 28, xp: 20, qty: 3 },
};

// T-026: only the four overlapping-season / nearby-level duplicate groups.
// Keep durations unchanged so old growth checkpoints remain valid. Apply small
// multipliers BEFORE rounding; coins adjust net income (seeds are repaid for
// crops only). Each tradeoff stays within 15% of the original T-017 curve.
const PLANT_TRAITS = {
  frugal: { label: 'Tiết kiệm', seedCost: 0.90, netCoins: 0.94, xp: 1 },
  profit: { label: 'Lời', seedCost: 1.05, netCoins: 1.06, xp: 0.98 },
  xp: { label: 'Nhiều XP', seedCost: 1, netCoins: 0.97, xp: 1.10 },
} as const;
const PLANT_ROLES: Partial<Record<string, keyof typeof PLANT_TRAITS>> = {
  cai_ngot: 'frugal', cu_cai: 'profit', khoai_tay: 'xp',
  dau_xanh: 'profit', ca_rot: 'frugal',
  dau_tay: 'profit', hanh_tim: 'frugal',
  cuc_suong: 'frugal', hoa_chuong: 'profit', cuc: 'xp',
};
export function plantTrait(id: string) {
  const role = PLANT_ROLES[id];
  return role ? PLANT_TRAITS[role] : undefined;
}

/** Shared T-017 curve for new and legacy plants; flowers pay for seeds once. */
export function plantBalance(id: string, kind: PlantGroup, requiredLevel: number, seconds: number) {
  const anchor = BALANCE_ANCHORS[kind === 'flower' ? 'flower' : 'crop'];
  const trait = plantTrait(id);
  const rateScale = 1 + 0.6 * (requiredLevel - 1) / (CATALOG_MAX_LEVEL - 1);
  const seedCost = Math.round(seconds * anchor.seedCost / anchor.seconds * rateScale * (trait?.seedCost ?? 1));
  const netRate = (anchor.coins - (kind === 'flower' ? 0 : anchor.seedCost)) / anchor.seconds;
  // Short cycles earn 8% extra coins/s for repeated player effort.
  const netCoins = Math.round(seconds * netRate * rateScale * (seconds <= 3600 ? 1.08 : 1) * (trait?.netCoins ?? 1));
  const shortCrop = kind === 'crop' && seconds <= 600;
  const longCrop = kind === 'crop' && seconds >= 1800;
  return {
    seedCost,
    reward: {
      coins: Math.round(netCoins * (shortCrop ? 0.85 : longCrop ? 1.30 : 1)) + (kind === 'flower' ? 0 : seedCost),
      xp: Math.round(seconds * anchor.xp / anchor.seconds * rateScale * (trait?.xp ?? 1) * (kind === 'flower' ? 1.5 : shortCrop ? 1.2 : longCrop ? 0.85 : 1)),
      resource: { type: resourceFor(id, kind),
        qty: Math.ceil(Math.ceil(anchor.qty * Math.sqrt(seconds / anchor.seconds) * rateScale ** 0.25) * (longCrop ? 1.25 : 1)) },
    },
  };
}

/** T-027: mature-year income, dry plants at item level 1, no market sales.
 * Compare with a trait-free short-cycle crop at the same level (T-017 curve).
 * Buy once for two crop seed batches; amortize that cost over three 4-season
 * years. Each allowed season pays once: (coins * seasons - cost / 3) / year
 * and xp * seasons / year both target 78% of the crop's net coins/s and XP/s.
 * The existing first-season wait and missed/offline harvest rules still apply.
 */
export function treeBalance(requiredLevel: number, fruitingSeasons: number) {
  const reference = plantBalance('', 'crop', requiredLevel, SEASON_MS / 1000);
  const seedCost = reference.seedCost * 2;
  return {
    seedCost,
    coins: Math.round(((reference.reward.coins - reference.seedCost) * 4 * 0.78 + seedCost / 3) / fruitingSeasons),
    xp: Math.round(reference.reward.xp * 4 * 0.78 / fruitingSeasons),
    qty: Math.ceil(2 * Math.sqrt(4 / fruitingSeasons) * (1 + 0.6 * (requiredLevel - 1) / 249) ** 0.25),
  };
}

export function createFullCatalog(oldCrops: readonly CropDefinition[], oldFlowers: readonly PerennialDefinition[]) {
  const existing = new Set([...oldCrops, ...oldFlowers].map(plant => plant.id));
  const crops: CropDefinition[] = [], flowers: PerennialDefinition[] = [];
  for (const kind of ['crop', 'flower', 'herb', 'mushroom'] as const) {
    const names = new Map(PLANT_NAMES[kind]);
    const ids = PLANT_PRIORITY[kind].filter(id => !existing.has(id));
    const earlyCount = kind === 'crop' ? 29 : kind === 'flower' ? 8 : kind === 'herb' ? 1 : 0;
    ids.forEach((id, index) => {
      const first = kind === 'mushroom' ? 40 : 31;
      const lateProgress = Math.max(0, index - earlyCount) / Math.max(1, ids.length - earlyCount - 1);
      const requiredLevel = index < earlyCount
        ? kind === 'crop' ? index + 2 : kind === 'flower' ? EARLY_FLOWER_LEVELS[index] : 25
        : first + Math.round((CATALOG_MAX_LEVEL - first) * lateProgress ** 1.55);
      // Duration comes from the variety's priority position, NOT just its level.
      // Every stage offers active/idle choices: 5–60 min through level 30, then
      // repeating 15 min–12 h choices. No old definition is modified.
      const minutes = requiredLevel <= 30 ? EARLY_MINUTES[index % EARLY_MINUTES.length]
        : LATER_MINUTES[(index - earlyCount) % LATER_MINUTES.length];
      const seconds = minutes * 60;
      const common = {
        id, name: names.get(id)!, requiredLevel, seasons: seasonsFor(id, kind),
        ...plantBalance(id, kind, requiredLevel, seconds),
      };
      if (kind === 'flower') flowers.push({ ...common, kind: 'flower', color: '#ef75ae', cycleSeconds: seconds });
      else crops.push({ ...common, growthSeconds: seconds });
    });
  }
  return { crops, flowers };
}
