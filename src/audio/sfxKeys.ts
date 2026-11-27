// T-061: tên âm trong public/assets/audio/sounds.json. Gọi audio.play(SFX.xxx) thay vì gõ chuỗi tay.
// Âm đánh dấu TODO: hệ thống tương ứng chưa có trong game – chỉ để sẵn tên, chưa nối.

export const SFX = {
  // UI
  click: "ui_click", hover: "ui_hover", open: "ui_open", close: "ui_close", confirm: "ui_confirm", error: "ui_error",
  tab: "ui_tab", notification: "ui_notification", place: "ui_place", rotate: "ui_rotate", pickup: "ui_pickup_item",
  // Phần thưởng
  coinSingle: "coin_single", coinMulti: "coin_multi", purchase: "purchase", xpGain: "xp_gain", levelUp: "level_up",
  unlock: "unlock", questComplete: "quest_complete",
  // Làm nông
  hoe: "hoe_till", seed: "seed_plant", water: "water_pour", splashSmall: "water_splash_small", harvest: "harvest_pop",
  fruitPick: "fruit_pick", shovel: "shovel_dig",
  /** TODO(crop-ready): chưa có thông báo "cây chín" – gọi audio.playAt(SFX.cropReady, vị trí ô) khi FarmState báo cây vừa chín. */
  cropReady: "crop_ready",
  /** TODO(fertilize): game chưa có phân bón. */
  fertilize: "fertilize",
  /** TODO(scythe): chưa có công cụ liềm/cắt cỏ. */
  scythe: "scythe_cut",
  /** TODO(axe): chưa có rìu chặt cây (cây hoang hiện đào bằng xẻng → dùng SFX.shovel). */
  axeChop: "axe_chop", treeFall: "tree_fall",
  /** TODO(mining): chưa có đá/quặng để đập. */
  pickaxe: "pickaxe_rock", rockBreak: "rock_break",
  // Nhân vật
  jump: "jump", land: "land", splashBig: "splash_big", toolSwing: "tool_swing", toolEquip: "tool_equip",
  // TODO(fishing): game chưa có câu cá – các âm dưới đây để dành.
  fishingCast: "fishing_cast", fishingBite: "fishing_bite", fishingReel: "fishing_reel", fishSplash: "fish_splash", fishCatch: "fish_catch",
  // Xây dựng
  buildComplete: "build_complete", demolish: "demolish",
  /** TODO(build-progress): công trình đặt xong ngay, chưa có thời gian thi công để phát búa/cưa. */
  buildHammer: "build_hammer", buildSaw: "build_saw",
  /** TODO(doors): chưa có cửa mở/đóng được. */
  doorOpen: "door_open", doorClose: "door_close",
  // Vật nuôi (tiếng kêu theo loài: ANIMAL_CALL)
  animalHappy: "animal_happy", animalEat: "animal_eat",
  /** TODO(eggs): thu hoạch vật nuôi đang ra tài nguyên chung; khi có "nhặt trứng" riêng thì dùng âm này. */
  eggCollect: "egg_collect",
  // Âm nền / nhạc
  ambDay: "amb_day_farm", ambNight: "amb_night", ambWind: "amb_wind", ambRain: "amb_rain", ambStream: "amb_stream", ambPond: "amb_pond",
  thunder: "thunder", stingerMorning: "stinger_morning", stingerNight: "stinger_night",
} as const;

/** Tiếng kêu theo loài vật nuôi (id trong systems/animals/data.ts); loài không có ở đây thì im. */
export const ANIMAL_CALL: Record<string, string> = {
  ga_mo: "chicken_cluck", vit_co: "duck_quack", bo_vang: "cow_moo", cuu_bong: "sheep_baa",
  // TODO(animals): heo/gà con chưa có trong game – "pig_oink", "chick_peep" để dành.
};
