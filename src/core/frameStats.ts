// Real frame intervals only; no renderer, DOM, clock or settings dependency.
const WINDOW_MS = 5000;
const MAX_FRAME_MS = 1000;
// Enough for five seconds at over 1600 FPS; storage stays bounded even above that.
const CAPACITY = 8192;

export class FrameStats {
  private times = new Float64Array(CAPACITY);
  private durations = new Float64Array(CAPACITY);
  private head = 0;
  private count = 0;
  private total = 0;
  private previous: number | null = null;

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.total = 0;
    this.previous = null;
  }

  /** Call once per rendered frame with a monotonic timestamp in milliseconds. No allocations. */
  record(now: number): boolean {
    if (!Number.isFinite(now) || now < 0) { this.reset(); return false; }
    const delta = this.previous === null ? 0 : now - this.previous;
    if (this.previous === null || delta < 0 || delta > MAX_FRAME_MS) {
      this.reset();
      this.previous = now;
      return false;
    }
    if (delta === 0) return false;
    this.previous = now;
    while (this.count && (this.times[this.head] <= now - WINDOW_MS || this.count === CAPACITY)) {
      this.total -= this.durations[this.head];
      this.head = (this.head + 1) % CAPACITY;
      this.count--;
    }
    if (!this.count) this.total = 0;
    const tail = (this.head + this.count) % CAPACITY;
    this.times[tail] = now;
    this.durations[tail] = delta;
    this.total += delta;
    this.count++;
    return true;
  }

  /** Read at HUD cadence, not every frame. Slowest means a single frame, not a percentile. */
  read(): { fps: number; frameMs: number; minFps: number } {
    let slowest = 0;
    for (let i = 0; i < this.count; i++) {
      slowest = Math.max(slowest, this.durations[(this.head + i) % CAPACITY]);
    }
    const frameMs = this.count ? this.total / this.count : 0;
    return { fps: frameMs ? 1000 / frameMs : 0, frameMs, minFps: slowest ? 1000 / slowest : 0 };
  }
}

/** Pure one-way quality guard. Read real FrameStats averages at ~500 ms cadence. */
export class AutoQuality {
  private warmUntil = 0;
  private lowSince: number | null = null;
  private previous: number | null = null;

  reset(now: number): void {
    this.warmUntil = now + 10_000;
    this.lowSince = null;
    this.previous = null;
  }

  update(now: number, fps: number, level: "low" | "medium" | "high", enabled: boolean, hidden: boolean): "low" | "medium" | null {
    // Gaps (hidden tabs / suspended render) cannot count as sustained slow frames.
    if (this.previous !== null && (now - this.previous > 1500 || now < this.previous)) this.lowSince = null;
    this.previous = now;
    if (!enabled || hidden || now < this.warmUntil || !Number.isFinite(fps) || fps <= 0 || fps >= 45 || level === "low") {
      this.lowSince = null;
      return null;
    }
    if (this.lowSince === null) this.lowSince = now;
    if (now - this.lowSince < 5000) return null;
    this.reset(now);
    return level === "high" ? "medium" : "low";
  }
}

/**
 * T-054: hệ số độ phân giải động, nhân với renderScale của mức đồ họa.
 * FPS < 45 suốt 3 s → giảm 0,1 (thấp nhất `min`: 0,6, hoặc sàn của main.js nếu lớn hơn); FPS ≥ 55 suốt 8 s → tăng 0,1 (tối đa 1).
 * Cùng ngưỡng 45 với AutoQuality: main.js chỉ giảm cỏ khi độ phân giải đã thấp nhất.
 * Đọc ở nhịp ~500 ms như AutoQuality; trả về hệ số mới khi đổi, null khi giữ nguyên.
 */
export class DynamicResolution {
  static readonly MIN = 0.6;
  scale = 1;
  /** Sàn hệ số; main.js nâng sàn để renderScale × scale ≥ 0,75 trên máy tính, ≥ 0,5 trên điện thoại. */
  min = DynamicResolution.MIN;
  private upWait = 8000;
  private raisedAt = -Infinity;
  private droppedSinceRaise = false;
  private lowSince: number | null = null;
  private highSince: number | null = null;
  private previous: number | null = null;
  private waitUntil = 0;

  /** Sau khi đổi cảnh/đồ họa: chờ FPS ổn định rồi mới đo tiếp; giữ hệ số hiện tại. */
  hold(now: number, ms = 3000): void {
    this.waitUntil = now + ms; this.lowSince = null; this.highSince = null;
  }

  /** Về độ phân giải đầy đủ (khi tắt "Tự giảm đồ họa"; đổi mức đồ họa chỉ kẹp sàn và chờ). */
  reset(now: number): number | null {
    this.hold(now); this.upWait = 8000;
    if (this.scale === 1) return null;
    this.scale = 1;
    return 1;
  }

  update(now: number, fps: number, enabled: boolean, hidden: boolean): number | null {
    if (this.previous !== null && (now - this.previous > 1500 || now < this.previous)) { this.lowSince = null; this.highSince = null; }
    this.previous = now;
    if (!enabled) return this.reset(now);
    if (hidden || now < this.waitUntil || !Number.isFinite(fps) || fps <= 0) { this.lowSince = null; this.highSince = null; return null; }
    if (fps < 45) {
      this.highSince = null;
      this.lowSince ??= now;
      if (now - this.lowSince < 3000 || this.scale <= this.min) return null;
      // Vừa nâng đã phải hạ lại: lần nâng sau chờ gấp đôi (tối đa 64 s) để ảnh không mờ/nét liên tục.
      if (now - this.raisedAt < 15000) this.upWait = Math.min(this.upWait * 2, 64000);
      this.droppedSinceRaise = true;
      this.scale = Math.max(this.min, Math.round((this.scale - 0.1) * 10) / 10);
    } else if (fps >= 55) {
      this.lowSince = null;
      // Lần nâng trước giữ được 15 s không phải hạ: bỏ thời gian chờ đã nhân đôi.
      if (!this.droppedSinceRaise && now - this.raisedAt > 15000) this.upWait = 8000;
      this.highSince ??= now;
      if (now - this.highSince < this.upWait || this.scale >= 1) return null;
      this.scale = Math.min(1, Math.round((this.scale + 0.1) * 10) / 10);
      this.raisedAt = now; this.droppedSinceRaise = false;
    } else { this.lowSince = null; this.highSince = null; return null; }
    this.hold(now, 1500);
    return this.scale;
  }
}
