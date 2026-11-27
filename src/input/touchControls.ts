import type { InputManager } from "./inputManager.ts";
import type { EventBus } from "../core/eventBus.ts";
import { Gestures } from "./gestures.ts";

const RADIUS = 56;

/** Entry chọn ngón kéo bóng mờ/làm liên tục trước cần và camera. */
export interface TouchInteraction {
  wants(x: number, y: number, stickArea: boolean): boolean;
  start(): void;
  move(): void;
  end(cancelled: boolean): void;
}

/** Chỉ nhận chạm bắt đầu trên canvas, nên không che hoặc lấy chạm của UI. */
export class TouchControls {
  private events = new AbortController();
  private gestures = new Gestures();
  private stickGesture = new Gestures();
  private fingers = new Set<number>();
  private stickId: number | null = null;
  private originX = 0;
  private originY = 0;
  private actionId: number | null = null;
  private actionFingers = new Set<number>();
  interaction: TouchInteraction | null = null;
  /** T-051: đi bộ bằng chạm ô; cần di chuyển chỉ bật khi lái máy kéo. */
  private stickOn = true;
  private size: { width: number; height: number };
  private stick = document.createElement("div");
  private knob = document.createElement("div");
  private input: InputManager;
  private canvas: HTMLCanvasElement;
  private bus: EventBus;
  private resetCamera: () => void;

  constructor(input: InputManager, canvas: HTMLCanvasElement, bus: EventBus, resetCamera: () => void) {
    this.input = input; this.canvas = canvas; this.bus = bus;
    this.resetCamera = resetCamera;
    const rect = canvas.getBoundingClientRect();
    this.size = { width: rect.width, height: rect.height };
    this.stick.className = "touch-stick";
    this.knob.className = "touch-stick-knob";
    this.stick.setAttribute("aria-hidden", "true");
    this.stick.hidden = true;
    this.stick.appendChild(this.knob);
    document.body.appendChild(this.stick);
    const options = { capture: true, signal: this.events.signal };
    canvas.addEventListener("pointerdown", e => this.down(e), options);
    window.addEventListener("pointermove", e => this.move(e), options);
    window.addEventListener("pointerup", e => this.up(e), options);
    window.addEventListener("pointercancel", e => this.up(e, true), options);
    canvas.addEventListener("lostpointercapture", e => { if (this.fingers.has(e.pointerId)) this.reset(); }, options);
    window.addEventListener("blur", () => this.reset(), options);
    // Thanh địa chỉ mobile có thể làm chiều cao đổi ít liên tục khi đang giữ cần.
    window.addEventListener("resize", () => {
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - this.size.width) > Math.max(100, this.size.width * 0.25) ||
          Math.abs(r.height - this.size.height) > Math.max(160, this.size.height * 0.3)) {
        this.reset(); this.size = { width: r.width, height: r.height };
      }
    }, options);
    window.addEventListener("orientationchange", () => {
      this.reset();
      const r = canvas.getBoundingClientRect(); this.size = { width: r.width, height: r.height };
    }, options);
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.reset(); }, options);
  }

  private isTouch(e: PointerEvent): boolean { return e.pointerType === "touch" || e.pointerType === "pen"; }

  private down(e: PointerEvent): void {
    if (!this.isTouch(e)) return;
    if (!this.input.enabled) { e.stopImmediatePropagation(); return; }
    this.fingers.add(e.pointerId);
    if (this.stickId !== null) this.stickGesture.reset();
    const r = this.canvas.getBoundingClientRect();
    const stickArea = this.stickOn && this.stickId === null && e.clientX - r.left < r.width / 2 && e.clientY - r.top > r.height / 2;
    if (this.actionFingers.size || (!this.gestures.count && this.interaction?.wants(e.clientX - r.left, e.clientY - r.top, stickArea))) {
      const first = !this.actionFingers.size;
      if (first) this.actionId = e.pointerId;
      this.actionFingers.add(e.pointerId);
      this.canvas.setPointerCapture(e.pointerId);
      // Ghi capture trước callback: thao tác có thể mở bảng và reset input ngay.
      if (first) { this.input.updatePointer(e.clientX, e.clientY); this.interaction?.start(); }
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (stickArea) {
      this.stickId = e.pointerId;
      if (!this.gestures.count) this.stickGesture.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: 'down' });
      this.originX = e.clientX; this.originY = e.clientY;
      this.stick.style.left = `${e.clientX}px`; this.stick.style.top = `${e.clientY}px`;
      this.knob.style.transform = "translate(0px, 0px)";
      this.stick.hidden = false;
      this.canvas.setPointerCapture(e.pointerId);
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    this.input.updatePointer(e.clientX, e.clientY);
    this.gestures.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: "down" });
    // Camera ArcRotate nhận tiếp ngón này theo attachControl hiện có.
  }

  private move(e: PointerEvent): void {
    if (!this.fingers.has(e.pointerId)) return;
    if (this.actionFingers.has(e.pointerId)) {
      if (e.pointerId === this.actionId) {
        this.input.updatePointer(e.clientX, e.clientY); this.interaction?.move();
      }
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (e.pointerId === this.stickId) {
      this.stickGesture.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: 'move' });
      const dx = e.clientX - this.originX, dy = e.clientY - this.originY;
      const scale = Math.max(RADIUS, Math.hypot(dx, dy));
      this.input.setTouchMove(dx / scale, -dy / scale);
      this.knob.style.transform = `translate(${dx / scale * RADIUS}px, ${dy / scale * RADIUS}px)`;
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    this.input.updatePointer(e.clientX, e.clientY);
    this.gestures.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: "move" });
  }

  private up(e: PointerEvent, cancelled = false): void {
    if (!this.fingers.delete(e.pointerId)) return;
    if (this.actionFingers.delete(e.pointerId)) {
      if (e.pointerId === this.actionId) {
        this.actionId = null;
        this.input.updatePointer(e.clientX, e.clientY); this.interaction?.end(cancelled);
      }
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      e.preventDefault(); e.stopImmediatePropagation();
    } else if (e.pointerId === this.stickId) {
      const gesture = this.stickGesture.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: cancelled ? 'cancel' : 'up' });
      this.stickId = null;
      this.input.setTouchMove(0, 0);
      this.stick.hidden = true;
      // Xóa ID trước release: lostpointercapture có thể phát đồng bộ.
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      // Entry chỉ cho tap vùng cần đi khi tay không, không dùng công cụ nhầm ô.
      if (gesture === 'tap' && !this.fingers.size && this.input.enabled) {
        this.input.updatePointer(e.clientX, e.clientY); this.bus.emit('input:tap', { ...this.input.pointer, fromStick: true });
      }
      e.preventDefault(); e.stopImmediatePropagation();
    } else {
      this.input.updatePointer(e.clientX, e.clientY);
      const gesture = this.gestures.feed({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: cancelled ? "cancel" : "up" });
      // Gestures chỉ đếm ngón camera; ngón giữ cần không làm mất tap ngón khác.
      if (gesture === "tap" && this.input.enabled) this.bus.emit("input:tap", { ...this.input.pointer });
    }
  }

  setStickEnabled(on: boolean): void {
    if (this.stickOn === on) return;
    this.stickOn = on;
    if (on || this.stickId === null) return;
    // Tắt giữa lúc đang giữ cần (vừa xuống xe): thả cần, ngón đó không làm gì nữa.
    const id = this.stickId;
    this.stickId = null; this.fingers.delete(id); this.stickGesture.reset();
    this.input.setTouchMove(0, 0); this.stick.hidden = true;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }

  reset(): void {
    const ids = [...this.fingers];
    this.fingers.clear(); this.gestures.reset(); this.stickGesture.reset(); this.stickId = null;
    const acting = this.actionId !== null;
    this.actionId = null; this.actionFingers.clear();
    if (acting) this.interaction?.end(true);
    this.input.setTouchMove(0, 0); this.stick.hidden = true;
    if (ids.length) this.resetCamera();
    for (const id of ids) if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }

  dispose(): void { this.reset(); this.events.abort(); this.stick.remove(); }
}
