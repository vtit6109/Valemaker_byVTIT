// T-061: AudioManager – một bộ quản lý âm thanh dùng chung (singleton `audio`), Babylon Audio Engine V2.
// - Nạp manifest public/assets/audio/sounds.json; .ogg trước, trình duyệt không phát được thì .mp3.
// - Bus: master (âm lượng engine) → ui / sfx / ambience / music; âm lượng lưu trong settings.audio (localStorage).
// - Âm ngắn tải trước (StaticSound, tối đa 4 bản phát cùng lúc mỗi âm); âm nền dài phát streaming.
// - Mở khóa âm ở lần chạm/nhấn phím đầu tiên (luật autoplay của trình duyệt).
// Chưa nạp xong hoặc trình duyệt chặn âm: mọi hàm play… im lặng bỏ qua, game vẫn chạy bình thường.
// Babylon nạp động trong start(): module UI (panel, toast…) import file này vẫn chạy được trong test Node.
import { BUSES, busGain, createGroupPicker, pickFormat, randomRate, settingKey, soundUrl } from "./audioLogic.ts";

const MANIFEST_URL = "assets/audio/sounds.json";
/** Số bản phát cùng lúc tối đa của một âm (tránh vỡ tiếng khi giữ E làm nhiều ô). */
const MAX_INSTANCES = 4;
/** Âm dài hơn chừng này (giây) và lặp → streaming thay vì giải mã cả file vào bộ nhớ. */
const STREAM_SECONDS = 8;
const LOAD_CONCURRENCY = 3;
const SPATIAL = { spatialDistanceModel: "linear", spatialMinDistance: 2, spatialMaxDistance: 36, spatialPanningModel: "equalpower" };
/** Gán lại qua setter sau khi tạo: getter của Babylon giữ giá trị mặc định nếu chỉ truyền lúc tạo. */
function applySpatial(sound) {
  const sp = sound?.spatial;
  if (!sp) return sound;
  sp.distanceModel = SPATIAL.spatialDistanceModel; sp.minDistance = SPATIAL.spatialMinDistance;
  sp.maxDistance = SPATIAL.spatialMaxDistance; sp.panningModel = SPATIAL.spatialPanningModel;
  return sound;
}

class AudioManager {
  constructor() {
    this.engine = null; this.manifest = null; this.format = "ogg"; this.settings = null;
    this.buses = {};
    /** key → { def, sound?, pool?, next, loading? } */
    this.sounds = new Map();
    /** key → { sound, level, target, playing, stopTimer } – vòng lặp đang chạy (âm nền). */
    this.loops = new Map();
    this.ambience = null;
    this.pickVariant = createGroupPicker();
    this.lastUi = 0;
    this.ready = null;
  }

  get volumes() {
    const a = this.settings?.data.audio ?? {};
    return { master: a.master ?? 0.8, ui: a.ui ?? 0.8, sfx: a.sfx ?? 0.8, ambience: a.ambient ?? 0.6, music: a.music ?? 0.7, muted: !!a.muted };
  }

  /** Gọi một lần lúc khởi động. Không chờ tải âm – trả về promise khi manifest + engine sẵn sàng. */
  init(settings, bus) {
    if (this.ready) return this.ready;
    this.settings = settings;
    bus?.on("settings:change", ({ path }) => { if (path.startsWith("audio") || path === "*") this.applyVolumes(); });
    this.ready = this.start().catch(error => { console.warn("[âm thanh] không bật được", error); this.engine = null; });
    return this.ready;
  }

  async start() {
    const { B } = await import("../engine/babylon.ts");
    this.B = B;
    const probe = globalThis.document?.createElement?.("audio");
    this.format = pickFormat(mime => probe?.canPlayType?.(mime) ?? "");
    const [manifest, engine] = await Promise.all([
      fetch(MANIFEST_URL).then(r => { if (!r.ok) throw new Error(`${MANIFEST_URL}: ${r.status}`); return r.json(); }),
      B.CreateAudioEngineAsync({ disableDefaultUI: true, resumeOnInteraction: true, volume: 0 }),
    ]);
    this.manifest = manifest; this.engine = engine;
    for (const name of BUSES) if (name !== "master") this.buses[name] = await this.B.CreateAudioBusAsync(`bus_${name}`, {}, engine);
    for (const [key, def] of Object.entries(manifest.sounds)) this.sounds.set(key, { def, next: 0 });
    this.applyVolumes();
    // Trình duyệt chỉ cho phát sau thao tác đầu tiên của người chơi.
    const unlock = () => { void engine.unlockAsync().catch(() => {}); };
    for (const type of ["pointerdown", "keydown", "touchstart"]) globalThis.addEventListener?.(type, unlock, { once: true, capture: true });
  }

  /** Tải trước mọi âm ngắn ở nền (gọi sau khi game đã chơi được để không giành băng thông lúc tải map). */
  async preloadAll() {
    await this.ready;
    if (!this.engine) return;
    // Tiếng bước chân đã bỏ khỏi game: không tải trước (file vẫn giữ trong assets).
    const keys = [...this.sounds.keys()].filter(key => !this.isStream(this.sounds.get(key).def) && !key.startsWith("footstep_"));
    let k = 0;
    const worker = async () => { while (k < keys.length) await this.load(keys[k++]); };
    await Promise.all(Array.from({ length: LOAD_CONCURRENCY }, worker));
  }

  isStream(def) { return def.loop && def.duration >= STREAM_SECONDS; }

  url(def) { return soundUrl(this.manifest, def, this.format); }

  /** Tạo StaticSound cho một key (một lần). Âm 3D: tối đa 4 bản sao, mỗi bản một vị trí riêng. */
  load(key) {
    const entry = this.sounds.get(key);
    if (!entry || !this.engine) return Promise.resolve(null);
    entry.loading ??= (async () => {
      const { def } = entry;
      const options = { outBus: this.buses[def.bus] ?? null, volume: def.volume, loop: def.loop, maxInstances: def.spatial ? 1 : MAX_INSTANCES,
        ...(def.spatial ? { spatialEnabled: true, ...SPATIAL } : {}) };
      try {
        const sound = await this.B.CreateSoundAsync(key, this.url(def), options, this.engine);
        entry.sound = def.spatial ? applySpatial(sound) : sound;
        if (def.spatial && !def.loop) {
          entry.pool = [sound];
          // Dùng chung buffer đã giải mã; mỗi bản có nút 3D + volume riêng (cloneAsync không chép tùy chọn spatial/volume).
          for (let n = 1; n < MAX_INSTANCES; n++) entry.pool.push(applySpatial(await this.B.CreateSoundAsync(key, sound.buffer, options, this.engine)));
        }
      } catch (error) { console.warn(`[âm thanh] không tải được ${key}`, error); entry.failed = true; }
      return entry.sound ?? null;
    })();
    return entry.loading;
  }

  /**
   * Phát một âm. opts: { volume (nhân thêm), rate (tốc độ phát), position ({x,y,z} – chỉ âm "spatial") }.
   * Âm chưa tải xong: tải rồi phát một lần (gọi dồn trong lúc chờ chỉ giữ lần đầu, không phát dồn khi tải xong).
   * volume mặc định của âm đã đặt lúc tạo sound; opts.volume là hệ số cho riêng lần phát này.
   */
  play(key, opts = {}) {
    const entry = this.sounds.get(key);
    if (!entry || entry.failed || !this.engine || this.volumes.muted) return;
    if (entry.def.bus === "ui") this.lastUi = performance.now();
    if (!entry.sound) {
      if (!entry.waiting) { entry.waiting = true; void this.load(key).then(sound => { entry.waiting = false; if (sound) this.play(key, opts); }); }
      return;
    }
    let sound = entry.sound;
    if (entry.pool) { sound = entry.pool[entry.next]; entry.next = (entry.next + 1) % entry.pool.length; }
    if (entry.def.spatial && opts.position) sound.spatial.position.set(opts.position.x, opts.position.y ?? 0, opts.position.z);
    else if (entry.def.spatial && entry.pool) sound.spatial.position.copyFrom(this.engine.listener.position); // không có vị trí: phát ngay tai
    sound.playbackRate = opts.rate ?? 1;
    sound.play({ volume: opts.volume ?? 1 });
  }

  /** Âm 3D tại một vị trí hoặc mesh. */
  playAt(key, target, opts = {}) {
    const position = target?.getAbsolutePosition ? target.getAbsolutePosition() : target;
    this.play(key, { ...opts, position });
  }

  /** Phát ngẫu nhiên một biến thể trong "groups" (không lặp liền 2 lần), tốc độ phát ±8%. */
  playGroup(group, opts = {}) {
    const list = this.manifest?.groups?.[group];
    const key = list && this.pickVariant(group, list);
    if (key) this.play(key, { ...opts, rate: opts.rate ?? randomRate() });
  }

  // ---------------- vòng lặp + âm nền ----------------
  async loopSound(key) {
    const entry = this.sounds.get(key);
    if (!entry || !this.engine) return null;
    if (!this.isStream(entry.def)) return this.load(key);
    entry.loading ??= this.B.CreateStreamingSoundAsync(key, this.url(entry.def), {
      outBus: this.buses[entry.def.bus] ?? null, loop: true, volume: 0, preloadCount: 1,
      ...(entry.def.spatial ? { spatialEnabled: true, ...SPATIAL } : {}),
    }, this.engine).then(sound => (entry.sound = entry.def.spatial ? applySpatial(sound) : sound)).catch(error => { console.warn(`[âm thanh] không mở được ${key}`, error); entry.failed = true; return null; });
    return entry.loading;
  }

  /** Bật vòng lặp, tăng dần âm lượng (fade giây). level nhân với volume mặc định của âm. */
  startLoop(key, { fade = 1.5, level = 1 } = {}) {
    let loop = this.loops.get(key);
    if (!loop) { loop = { sound: null, level: 0, target: 0, playing: false, stopTimer: 0, pending: false }; this.loops.set(key, loop); }
    clearTimeout(loop.stopTimer); loop.stopTimer = 0;
    loop.target = level;
    if (loop.sound) return this.fadeLoop(key, loop, fade);
    if (loop.pending) return;
    loop.pending = true;
    void this.ready.then(() => this.loopSound(key)).then(sound => {
      loop.pending = false;
      if (!sound) return;
      loop.sound = sound;
      if (loop.target > 0) this.fadeLoop(key, loop, fade);
    });
  }

  /** Giảm dần rồi dừng vòng lặp. */
  stopLoop(key, { fade = 1.5 } = {}) {
    const loop = this.loops.get(key);
    if (!loop) return;
    loop.target = 0;
    if (!loop.sound) return;
    this.fadeLoop(key, loop, fade);
    clearTimeout(loop.stopTimer);
    loop.stopTimer = setTimeout(() => { if (loop.target === 0 && loop.playing) { loop.sound.stop(); loop.playing = false; } }, fade * 1000 + 50);
  }

  /** Đổi âm lượng một vòng lặp đang chạy (mưa to/nhỏ, gió theo độ cao) – tự bật/tắt khi qua 0. */
  setLoopLevel(key, level, fade = 1) {
    const loop = this.loops.get(key);
    if (level <= 0.01) { if (loop?.target) this.stopLoop(key, { fade }); return; }
    if (loop?.playing && loop.target > 0) {
      // Chỉ chỉnh mức (mưa/gió đổi dần, gọi mỗi 0,25 s): ramp ngắn bằng chu kỳ cập nhật, không cắt ramp dài giữa chừng.
      if (Math.abs(loop.target - level) > 0.03) this.startLoop(key, { fade: 0.25, level });
    } else if (!loop || loop.target !== level || !loop.playing) this.startLoop(key, { fade, level });
  }

  fadeLoop(key, loop, fade) {
    const def = this.sounds.get(key).def, volume = def.volume * loop.target;
    // Hai tầng âm lượng V2: bản phát (instance) để 1, fade bằng âm lượng của sound (bắt đầu từ 0).
    if (!loop.playing && loop.target > 0) { loop.sound.volume = 0; loop.sound.play({ volume: 1, loop: true }); loop.playing = true; }
    try { loop.sound.setVolume(volume, { duration: Math.max(0.05, fade) }); } catch { loop.sound.volume = volume; }
    loop.level = loop.target;
  }

  /** Âm nền chính (ngày/đêm…): crossfade sang key mới, tắt dần key cũ. */
  setAmbience(key, { fade = 3, level = 1 } = {}) {
    if (this.ambience === key) { if (key) this.setLoopLevel(key, level, 1); return; }
    if (this.ambience) this.stopLoop(this.ambience, { fade });
    this.ambience = key;
    if (key) this.startLoop(key, { fade, level });
  }

  /** Vị trí nguồn của một vòng lặp 3D (suối, ao). */
  setLoopPosition(key, x, y, z) {
    const sound = this.loops.get(key)?.sound;
    if (sound?.spatial) sound.spatial.position.set(x, y, z);
  }

  /** Tai người nghe: đặt ở nhân vật, quay theo hướng camera (yaw, radian). */
  setListener(x, y, z, yaw) {
    const listener = this.engine?.listener;
    if (!listener) return;
    listener.position.set(x, y, z);
    listener.rotation.set(0, yaw, 0);
  }

  // ---------------- âm lượng ----------------
  applyVolumes() {
    if (!this.engine) return;
    const v = this.volumes;
    this.engine.volume = busGain(v, "master");
    for (const name of BUSES) if (this.buses[name]) this.buses[name].volume = v[name];
  }

  setVolume(bus, value) { this.settings?.set(`audio.${settingKey(bus)}`, Math.max(0, Math.min(1, value))); }

  get muted() { return this.volumes.muted; }
  toggleMute() { this.settings?.set("audio.muted", !this.volumes.muted); return this.volumes.muted; }

  /** true nếu vừa phát âm UI (≤ ms) – nút mở bảng đã có "ui_open" thì không chồng thêm "ui_click". */
  uiPlayedWithin(ms) { return performance.now() - this.lastUi < ms; }
}

export const audio = new AudioManager();
