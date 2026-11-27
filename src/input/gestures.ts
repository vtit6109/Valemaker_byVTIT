// Phân loại một lượt chạm; không phụ thuộc DOM, đồng hồ hệ thống hay Babylon.
export type Gesture = "tap" | "drag" | "pinch" | "longPress";
export interface GestureEvent {
  id: number;
  x: number;
  y: number;
  t: number;
  type: "down" | "move" | "up" | "cancel";
}
export const TAP_PX = 10;
export const TAP_MS = 350;
export const LONG_PRESS_MS = 500;

export class Gestures {
  private points = new Map<number, { x: number; y: number; t: number; distance: number; multi: boolean }>();

  get count(): number { return this.points.size; }

  reset(): void { this.points.clear(); }

  feed(e: GestureEvent): Gesture | null {
    if (e.type === "down") {
      this.points.set(e.id, { x: e.x, y: e.y, t: e.t, distance: 0, multi: false });
      if (this.points.size > 1) {
        for (const p of this.points.values()) p.multi = true;
        return "pinch";
      }
      return null;
    }
    const p = this.points.get(e.id);
    if (!p) return null;
    if (e.type === "cancel") { this.points.delete(e.id); return null; }
    // Ghi độ lệch lớn nhất: kéo ra rồi trở lại tâm vẫn không phải tap.
    p.distance = Math.max(p.distance, Math.hypot(e.x - p.x, e.y - p.y));
    if (e.type === "up") this.points.delete(e.id);
    // Mọi ngón từng tham gia đa chạm đều không được phát tap lúc thả.
    if (p.multi) return "pinch";
    if (p.distance >= TAP_PX) return "drag";
    const duration = e.t - p.t;
    if (duration >= LONG_PRESS_MS) return "longPress";
    return e.type === "up" && duration >= 0 && duration < TAP_MS ? "tap" : null;
  }
}
