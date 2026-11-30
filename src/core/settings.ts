// Settings — cài đặt người chơi, lưu RIÊNG trong localStorage (không nằm trong file save).
// Đổi qua settings.set("graphics.grass", "high") → phát "settings:change". TS thuần.

import { migrateWeatherEffects } from '../systems/progression/weather.ts';
import type { WeatherEffects } from '../systems/progression/weather.ts';
import type { EventBus } from "./eventBus.ts";

const STORAGE_KEY = "myfarm.settings";
export const SETTINGS_VERSION = 3;

export type GrassQuality = "low" | "medium" | "high";
export type PostFx = "off" | "low" | "high";
export type QualityLevel = "low" | "medium" | "high";

export interface GraphicsSettings {
  preset: QualityLevel | "custom";
  grass: GrassQuality;
  /** off: tắt · low: khử răng cưa + tông màu · high: thêm ánh sáng lan, viền tối, hạt phim */
  postFx: PostFx;
  /** 0.5..1 — tỉ lệ độ phân giải render so với màn hình */
  renderScale: number;
  /** 0 = không giới hạn */
  fpsCap: number;
  grassDensity: number;
  brightness: number;
}

export interface SettingsData {
  version: number;
  graphics: GraphicsSettings;
  /** T-061: ambient = bus "ambience" trong sounds.json; ui = âm giao diện; muted = phím tắt tiếng. */
  audio: { master: number; music: number; sfx: number; ambient: number; ui: number; muted: boolean };
  controls: {
    cameraSensitivity: number;
    invertY: boolean;
    invertX: boolean;
    /** null = dùng mặc định trong input/bindings.ts */
    bindings: Record<string, string[]> | null;
  };
  language: string;
  weatherEffects: WeatherEffects;
  showFps: boolean;
  showMinimap: boolean;
  minimapRotate: boolean;
  minimapZoom: "near" | "far";
  autoReduceGraphics: boolean;
  /** T-057: camera tự xoay ra sau lưng hướng đi. */
  cameraFollow: boolean;
  touchStick: boolean;
}

export const QUALITY_PRESETS: Record<QualityLevel, Omit<GraphicsSettings, "preset" | "brightness">> = {
  low: { grass: "low", postFx: "off", renderScale: 0.75, fpsCap: 60, grassDensity: 1 },
  // T-056: Trung bình vẽ đủ độ phân giải; tự giảm động lo khi máy chậm.
  medium: { grass: "medium", postFx: "low", renderScale: 1, fpsCap: 60, grassDensity: 1 },
  high: { grass: "high", postFx: "high", renderScale: 1, fpsCap: 0, grassDensity: 1 },
};

/** Máy cảm ứng (điện thoại/tablet): GPU yếu hơn → mặc định Thấp (T-054). */
export function prefersLowGraphics(): boolean {
  try { return globalThis.matchMedia?.("(pointer: coarse)").matches === true; } catch { return false; }
}

export function defaultSettings(touch = false): SettingsData {
  const preset: QualityLevel = touch ? "low" : "medium";
  return {
    version: SETTINGS_VERSION,
    graphics: { preset, ...QUALITY_PRESETS[preset], brightness: 1 },
    audio: { master: 0.8, music: 0.7, sfx: 0.8, ambient: 0.6, ui: 0.8, muted: false },
    controls: { cameraSensitivity: 1, invertY: false, invertX: false, bindings: null },
    language: "vi",
    weatherEffects: "auto",
    showFps: false,
    showMinimap: true,
    minimapRotate: true,
    minimapZoom: "far",
    autoReduceGraphics: true,
    cameraFollow: true,
    touchStick: true,
  };
}

export function validateBrightness(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.round(Math.min(1.6, Math.max(0.6, value)) * 20) / 20;
}

/** Kho lưu tối thiểu (localStorage hoặc giả lập khi test). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStore(): KeyValueStore {
  try {
    const s = globalThis.localStorage;
    if (s) return s;
  } catch {
    /* chế độ riêng tư chặn localStorage */
  }
  return memoryStore();
}

export function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

export class Settings {
  /** true nếu chưa từng có cài đặt → main.ts tự chọn mức chất lượng. */
  firstRun = false;
  data: SettingsData;
  private bus: EventBus;
  private store: KeyValueStore;

  constructor(bus: EventBus, store: KeyValueStore = browserStore()) {
    this.bus = bus;
    this.store = store;
    this.data = this.read();
  }

  private read(): SettingsData {
    const def = defaultSettings(prefersLowGraphics());
    let raw: string | null = null;
    try {
      raw = this.store.getItem(STORAGE_KEY);
    } catch {
      /* bỏ qua */
    }
    if (!raw) {
      this.firstRun = true;
      return def;
    }
    try {
      const parsed = JSON.parse(raw);
      const data = deepMerge(def, parsed) as SettingsData;
      // Before T-037 these fields were not editable and presets were not applied in-game.
      // grassDensity marks settings saved with the new graphics controls.
      const legacyPreset = parsed.graphics?.grassDensity === undefined
        && ["low", "medium", "high"].includes(parsed.graphics?.preset);
      if (legacyPreset) {
        const { renderScale, postFx, fpsCap } = QUALITY_PRESETS[data.graphics.preset as QualityLevel];
        Object.assign(data.graphics, { renderScale, postFx, fpsCap });
      }
      // T-056: Trung bình cũ vẽ 0,85 → cây ở xa vỡ nét; nâng lên thông số preset mới.
      if (!(parsed.version >= 3) && data.graphics.preset === "medium" && data.graphics.renderScale === 0.85) {
        data.graphics.renderScale = QUALITY_PRESETS.medium.renderScale;
      }
      // Additive preference: old settings inherit true without a schema/version change.
      data.autoReduceGraphics = typeof parsed.autoReduceGraphics === 'boolean' ? parsed.autoReduceGraphics : true;
      data.touchStick = typeof parsed.touchStick === 'boolean' ? parsed.touchStick : true;
      data.cameraFollow = typeof parsed.cameraFollow === 'boolean' ? parsed.cameraFollow : true;
      data.showMinimap = typeof parsed.showMinimap === 'boolean' ? parsed.showMinimap : true;
      data.minimapRotate = typeof parsed.minimapRotate === 'boolean' ? parsed.minimapRotate : true;
      data.minimapZoom = parsed.minimapZoom === 'near' ? 'near' : 'far';
      data.showFps = typeof parsed.showFps === 'boolean' ? parsed.showFps : def.showFps;
      // v1 had no visual-only preference; a legacy manual rain selection must not persist.
      data.weatherEffects = parsed.version >= 2 ? migrateWeatherEffects(parsed.weatherEffects) : "auto";
      data.graphics.brightness = validateBrightness(data.graphics.brightness);
      data.version = SETTINGS_VERSION;
      if (legacyPreset || parsed.version !== SETTINGS_VERSION || parsed.weatherEffects !== data.weatherEffects) {
        try { this.store.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* Reading still works if storage is read-only. */ }
      }
      return data;
    } catch {
      this.firstRun = true;
      return def;
    }
  }

  get<T = unknown>(path: string): T {
    return path.split(".").reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), this.data) as T;
  }

  set(path: string, value: unknown): void {
    if (path === "graphics.brightness") value = validateBrightness(value);
    if (path === "weatherEffects") value = migrateWeatherEffects(value);
    const keys = path.split(".");
    let o = this.data as unknown as Record<string, unknown>;
    for (let k = 0; k < keys.length - 1; k++) o = (o[keys[k]] ??= {}) as Record<string, unknown>;
    const last = keys[keys.length - 1];
    if (o[last] === value) return;
    o[last] = value;
    // Post/density are overrides of the selected level; other independent changes are custom.
    if (path.startsWith("graphics.") && !["graphics.preset", "graphics.postFx", "graphics.grassDensity", "graphics.brightness"].includes(path)) this.data.graphics.preset = "custom";
    this.persist();
    this.bus.emit("settings:change", { path, value });
  }

  applyPreset(level: QualityLevel): void {
    Object.assign(this.data.graphics, QUALITY_PRESETS[level], { preset: level });
    this.persist();
    this.bus.emit("settings:change", { path: "graphics", value: this.data.graphics });
  }

  resetAll(): void {
    const lang = this.data.language;
    this.data = defaultSettings(prefersLowGraphics());
    this.data.language = lang;
    this.persist();
    this.bus.emit("settings:change", { path: "*", value: this.data });
  }

  persist(): void {
    try {
      this.store.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (err) {
      console.warn("[settings] không ghi được", err);
    }
  }
}

function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (over === null || typeof over !== "object" || Array.isArray(over)) return over;
  if (base === null || typeof base !== "object" || Array.isArray(base)) return over;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = deepMerge((base as Record<string, unknown>)[k], v);
  return out;
}
