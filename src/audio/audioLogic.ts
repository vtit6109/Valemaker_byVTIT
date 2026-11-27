// T-061: logic âm thanh thuần (không Babylon/DOM) để test: chọn định dạng, âm lượng bus, chọn biến thể,
// mức âm nền theo ngày/đêm/mưa/độ cao.

export const BUSES = ["master", "ui", "sfx", "ambience", "music"] as const;
export type BusName = (typeof BUSES)[number];
/** Âm lượng từng bus 0..1 (lưu trong settings.audio). */
export type BusVolumes = Record<BusName, number> & { muted: boolean };

export type SoundDef = {
  file: string; bus: BusName; volume: number; loop: boolean; spatial: boolean; duration: number; category?: string; desc?: string;
};
export type Manifest = { basePath: string; formats: string[]; sounds: Record<string, SoundDef>; groups?: Record<string, string[]> };

/** settings.audio có sẵn từ trước dùng tên "ambient" cho bus "ambience". */
export const settingKey = (bus: BusName) => (bus === "ambience" ? "ambient" : bus);

/** Ưu tiên .ogg; trình duyệt không phát được Vorbis (Safari/iOS cũ) thì dùng .mp3. */
export function pickFormat(canPlayType: (mime: string) => string): "ogg" | "mp3" {
  try { return canPlayType('audio/ogg; codecs="vorbis"') ? "ogg" : "mp3"; } catch { return "mp3"; }
}

export function soundUrl(manifest: Manifest, def: SoundDef, format: string): string {
  return `${manifest.basePath}${def.file}.${format}`;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** Âm lượng ra của một bus (đã nhân master, tắt tiếng = 0). */
export function busGain(volumes: BusVolumes, bus: BusName): number {
  if (volumes.muted) return 0;
  return clamp01(volumes.master) * (bus === "master" ? 1 : clamp01(volumes[bus]));
}

/** Chọn ngẫu nhiên một biến thể, không lặp lại biến thể vừa phát liền trước. */
export function createGroupPicker(rand: () => number = Math.random) {
  const last = new Map<string, string>();
  return (group: string, list: readonly string[]): string | null => {
    if (!list.length) return null;
    const prev = last.get(group);
    const pool = list.length > 1 ? list.filter(k => k !== prev) : list;
    const key = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
    last.set(group, key);
    return key;
  };
}

/** Hệ số tốc độ phát ngẫu nhiên 1 ± spread (mặc định ±8%). */
export const randomRate = (rand: () => number = Math.random, spread = 0.08) => 1 + (rand() * 2 - 1) * spread;

export type AmbienceInput = {
  /** Độ cao mặt trời (env.sunElevation, ~ -1..1). */
  sunElevation: number;
  /** Lượng mưa đang rơi 0..1+ (env.rainAmt). */
  rain: number;
  /** Độ cao nhân vật so với vùng thấp của bản đồ, 0 = thấp, 1 = đỉnh. */
  height: number;
  /** Gió hiện tại (env.wind, ~1 bình thường). */
  wind: number;
};
export type AmbienceMix = { base: "amb_day_farm" | "amb_night"; rain: number; wind: number };

/** Âm nền: ngày (chim, côn trùng) / đêm (dế) đổi quanh lúc mặt trời lặn; mưa và gió là lớp chồng lên. */
export function ambienceMix(i: AmbienceInput, prevBase: AmbienceMix["base"] | null = null): AmbienceMix {
  // Trễ một chút quanh đường chân trời để không đổi qua lại liên tục lúc hoàng hôn.
  const e = i.sunElevation;
  const base = prevBase === "amb_night" ? (e > 0.06 ? "amb_day_farm" : "amb_night") : prevBase === "amb_day_farm" ? (e < -0.02 ? "amb_night" : "amb_day_farm") : (e > 0.02 ? "amb_day_farm" : "amb_night");
  const rain = clamp01(i.rain);
  const wind = clamp01(i.height) * clamp01(0.55 + 0.35 * (i.wind || 0)) + rain * 0.25;
  return { base, rain, wind: clamp01(wind) };
}

/** Lớp nền bị mưa lấn: mưa to thì chim/dế nhỏ lại. */
export const baseUnderRain = (rain: number) => 1 - 0.6 * clamp01(rain);

/** Độ cao 0..1 của y trong khoảng [low, high] (tính sẵn từ địa hình). */
export const heightLevel = (y: number, low: number, high: number) => (high > low ? clamp01((y - low) / (high - low)) : 0);

/** Phân vị (0..1) của mảng độ cao – dùng để tìm "vùng thấp/vùng cao" của bản đồ một lần lúc nạp. */
export function quantile(values: ArrayLike<number>, q: number, step = 1): number {
  const list: number[] = [];
  for (let k = 0; k < values.length; k += step) if (Number.isFinite(values[k])) list.push(values[k]);
  if (!list.length) return 0;
  list.sort((a, b) => a - b);
  return list[Math.min(list.length - 1, Math.max(0, Math.round(q * (list.length - 1))))];
}

/** Điểm gần nhất trong danh sách [x0, z0, x1, z1, …] – nguồn âm suối/ao đặt ở chỗ nước gần người chơi nhất. */
export function nearestPoint(points: ArrayLike<number>, x: number, z: number, out = { x: 0, z: 0, d: Infinity }) {
  out.d = Infinity;
  for (let k = 0; k + 1 < points.length; k += 2) {
    const d = (points[k] - x) ** 2 + (points[k + 1] - z) ** 2;
    if (d < out.d) { out.d = d; out.x = points[k]; out.z = points[k + 1]; }
  }
  out.d = Math.sqrt(out.d);
  return out;
}

/** Khoảng chờ ngẫu nhiên tới tiếng sấm kế tiếp (giây): giông thì dày hơn. */
export const thunderDelay = (storm: boolean, rand: () => number = Math.random) => (storm ? 9 : 22) + rand() * (storm ? 14 : 30);
