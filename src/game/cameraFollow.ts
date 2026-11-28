// T-057/T-058: camera góc nhìn thứ 3 – tự xoay nhẹ ra sau lưng hướng đi, chuột ẩn để xoay camera.
// Thuần (không Babylon/DOM) để test; main.js đưa alpha của ArcRotateCamera và vận tốc thật vào.

export const CAMERA_FOLLOW = {
  /** Tốc độ xoay tối đa (rad/giây) khi đi ngang camera ở tốc độ đi bộ – xoay êm, không giật đuổi theo. */
  rate: 0.75,
  /** Tốc độ đi bộ (m/s): chạy nhanh hơn thì xoay nhanh hơn tương ứng (tối đa ×1,6). */
  refSpeed: 3,
  /** Chỉ xoay khi đi thật nhanh hơn ngưỡng này (m/s) – bị chặn/đứng yên thì giữ góc. */
  minSpeed: 0.6,
  /** Người chơi vừa tự xoay camera (chuột/chạm) → chờ chừng này mới tự xoay lại. */
  manualHoldMs: 1200,
  /** Đi về phía camera (lệch > ~137°, ví dụ giữ S) thì không quay ngược 180°. */
  backAngle: 2.4,
};

const TAU = Math.PI * 2;
export const wrapAngle = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/** Alpha của ArcRotateCamera để camera đứng sau lưng hướng đi (dx, dz). */
export function behindAlpha(dx: number, dz: number): number {
  return Math.atan2(-dz, -dx);
}

export function createCameraFollow(config = CAMERA_FOLLOW) {
  let last = NaN, manualUntil = -Infinity;
  return {
    /** Trả về alpha mới. `steering`: người chơi đang tự điều khiển đi (phím/cần), không phải tự đi tới ô. */
    step(alpha: number, now: number, dt: number, vx: number, vz: number, enabled: boolean, steering: boolean): number {
      if (!Number.isNaN(last) && Math.abs(wrapAngle(alpha - last)) > 1e-4) manualUntil = now + config.manualHoldMs;
      let next = alpha;
      const speed = Math.hypot(vx, vz);
      if (enabled && steering && now >= manualUntil && speed > config.minSpeed && dt > 0) {
        const diff = wrapAngle(behindAlpha(vx, vz) - alpha);
        // Xoay theo phần đi NGANG (sin): đi thẳng không xoay, đi chéo/ngang xoay êm như game góc nhìn thứ 3.
        if (Math.abs(diff) < config.backAngle) {
          const turn = config.rate * Math.sin(diff) * Math.min(1.6, speed / config.refSpeed) * dt;
          next = alpha + (Math.abs(turn) > Math.abs(diff) ? diff : turn);
        }
      }
      last = next;
      return next;
    },
    /** Sau dịch chuyển/đổi cảnh: quên mốc cũ để không tưởng là người chơi tự xoay. */
    reset() { last = NaN; },
  };
}

/** Ngữ cảnh quyết định chuột ẩn (xoay camera) hay hiện (bấm ô/menu). */
export type CursorContext = "panel" | "aim" | "play";

/**
 * T-058: Alt bật/tắt chuột; mặc định theo việc đang làm.
 * - "panel": đang mở bảng/menu → luôn hiện chuột.
 * - "aim": công cụ cần chọn ô bằng chuột (đặt đồ, sơn, đào đắp, dỡ…) → mặc định hiện chuột.
 * - "play": đi lại, cuốc/tưới/gieo/thu, lái máy kéo → mặc định ẩn chuột, rê để xoay camera.
 * Alt đảo lựa chọn cho tới khi ngữ cảnh đổi.
 */
export function createCursorMode() {
  let context: CursorContext = "play", flipped = false, deferLock = false, seenPlay = false;
  return {
    /** true = nên khóa/ẩn chuột (xoay camera bằng rê chuột). */
    update(next: CursorContext): boolean {
      if (next !== context) { deferLock = seenPlay && context === "panel" && next === "play"; context = next; flipped = false; }
      if (next === "play") seenPlay = true;
      if (context === "panel") return false;
      return (context === "play") !== flipped;
    },
    takeDeferredLock() { const deferred = deferLock; deferLock = false; return deferred; },
    toggle() { if (context !== "panel") flipped = !flipped; },
    /** Trình duyệt tự nhả chuột (Esc…): coi như người chơi chọn hiện chuột. */
    released() { if (context !== "panel" && (context === "play") !== flipped) flipped = !flipped; },
  };
}
