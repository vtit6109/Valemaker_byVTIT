// InputManager — lớp nhập liệu trung tâm: bàn phím + chuột + cảm ứng + tay cầm.
// Các hệ KHÔNG nghe keydown trực tiếp mà hỏi theo "hành động":
//   input.down("run")      — đang giữ
//   input.pressed("jump")  — vừa nhấn trong khung hình này
//   input.moveVector()     — {x, y} gộp WASD + cần ảo / cần trái tay cầm
//   input.lookDelta()      — {x, y} kéo chuột (khi giữ cameraDrag) + cần phải
//   input.mouseLook        — T-058: chuột đang bị khóa (ẩn), rê chuột = xoay camera
//   input.wheel()          — cuộn chuột trong khung
// Hành động vừa nhấn cũng phát lên bus: "input:action" {action}.
// Chuột: "pressed" của nút chuột = NHẤP (thả ra khi chưa kéo quá DRAG_PX điểm ảnh);
// "down" = đang giữ. Kéo chuột (trái/phải) khi giữ cameraDrag → lookDelta.

import type { EventBus } from "../core/eventBus.ts";
import type { Settings } from "../core/settings.ts";
import { defaultBindings, loadBindings, rebind, SYSTEM_ACTIONS, type Bindings } from "./bindings.ts";
import { TouchControls, type TouchInteraction } from "./touchControls.ts";

const PAD_DEADZONE = 0.18;
const DRAG_PX = 6;
const TEXT_INPUT_TYPES = new Set(["text", "number", "search", "email", "password", "url", "tel"]);

export class InputManager {
  /** false khi ở menu / tạm dừng: chỉ còn hành động hệ thống (pause, debug). */
  private active = false;
  private orientationBlocked = false;
  get requested(): boolean { return this.active; }
  get enabled(): boolean { return this.active && !this.orientationBlocked; }
  set enabled(value: boolean) {
    this.active = value;
    if (!value) this.resetTouch();
  }
  setOrientationBlocked(blocked: boolean): void {
    this.orientationBlocked = blocked;
    if (blocked) {
      this.codesDown.clear(); this.codesPressed.clear(); this.altAlone = false;
      this.resetTouch();
    }
  }
  private inputMode: "touch" | "mouse" = "mouse";
  get mode(): "touch" | "mouse" { return this.inputMode; }
  private touchControls: TouchControls | null = null;
  private touchMove = { x: 0, y: 0 };
  private events = new AbortController();
  private offSettings: () => void;
  /** Entry bật sau khi đăng ký handler quickSave, để F5 vẫn reload trong lúc tải. */
  quickSaveReady = false;
  readonly pointer = { x: 0, y: 0, overCanvas: false, moved: false };
  bindings: Bindings = defaultBindings();

  private codesDown = new Set<string>();
  private codesPressed = new Set<string>();
  private dragDist = 0;
  private codeToActions = new Map<string, string[]>();
  private wheelAcc = 0;
  private look = { x: 0, y: 0 };
  private rebindCb: ((code: string) => void) | null = null;
  private pad: Gamepad | null = null;
  private padPrev: boolean[] = [];
  private bus: EventBus;
  private settings: Settings;
  private canvas: HTMLCanvasElement;
  /** T-058: game muốn ẩn chuột; khóa thật cần một cú nhấp/phím (trình duyệt bắt buộc). */
  private wantLock = false;
  /** Alt được nhấn một mình (không Alt+Tab, Alt+phím khác) → bật/tắt chuột lúc thả. */
  private altAlone = false;
  /** Cú nhấp gần nhất chỉ dùng để khóa chuột: entry bỏ qua tap Babylon của nó. */
  lockClick = false;
  private deferredLock = false;
  private exitingLock = false;
  /** Lần nhả khóa không do game gọi (Esc của trình duyệt…). */
  onLockLost: (() => void) | null = null;
  get lockPending(): boolean { return this.wantLock && !this.mouseLook; }
  get mouseLook(): boolean { return globalThis.document?.pointerLockElement === this.canvas; }

  constructor(bus: EventBus, settings: Settings, canvas: HTMLCanvasElement) {
    this.bus = bus;
    this.settings = settings;
    this.canvas = canvas;
    this.reloadBindings();
    this.setMode(window.matchMedia?.("(pointer: coarse)").matches ? "touch" : "mouse", true);

    const options = { signal: this.events.signal };
    const pointerMode = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.pointerType === "pen") this.setMode("touch");
      else if (e.pointerType === "mouse") this.setMode("mouse");
    };
    window.addEventListener("pointerdown", pointerMode, { ...options, capture: true });
    window.addEventListener("pointermove", pointerMode, { ...options, capture: true });
    window.addEventListener("pointerup", pointerMode, { ...options, capture: true });
    window.addEventListener("pointercancel", pointerMode, { ...options, capture: true });
    window.addEventListener("keydown", () => this.setMode("mouse"), { ...options, capture: true });
    window.addEventListener("keydown", (e) => this.onKey(e, true), options);
    window.addEventListener("keyup", (e) => this.onKey(e, false), options);
    window.addEventListener("blur", () => { this.codesDown.clear(); this.altAlone = false; }, options);
    window.addEventListener("focusin", (e) => {
      if (this.isTyping(e)) this.codesDown.clear();
    }, options);
    canvas.addEventListener("pointerdown", (e) => this.onMouse(e, true), options);
    window.addEventListener("pointerup", (e) => this.onMouse(e, false), options);
    canvas.addEventListener("pointermove", (e) => this.onMove(e), options);
    canvas.addEventListener("pointerleave", () => (this.pointer.overCanvas = false), options);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.wheelAcc += Math.sign(e.deltaY);
      },
      { ...options, passive: false },
    );
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), options);
    globalThis.document?.addEventListener?.("pointerlockchange", () => {
      // Khóa tới trễ sau khi game đã thôi muốn khóa (vừa mở bảng): nhả ngay.
      if (this.mouseLook) { if (!this.wantLock) globalThis.document?.exitPointerLock?.(); return; }
      this.codesDown.forEach((c) => c.startsWith("Mouse") && this.codesDown.delete(c));
      if (this.exitingLock) { this.exitingLock = false; return; }
      if (this.wantLock) { this.wantLock = false; this.onLockLost?.(); }
    }, options);
    this.offSettings = bus.on("settings:change", ({ path }) => {
      if (path.startsWith("controls") || path === "*") this.reloadBindings();
    });
  }

  private setMode(mode: "touch" | "mouse", initial = false): void {
    if (!initial && mode === this.inputMode) return;
    this.inputMode = mode;
    if (mode === "mouse") this.touchControls?.reset();
    globalThis.document?.body?.classList?.toggle("input-touch", mode === "touch");
    globalThis.document?.body?.classList?.toggle("input-mouse", mode === "mouse");
    this.bus.emit("input:mode", { mode });
  }

  /** DOM cần ảo được gắn riêng, sau khi entry tạo InputManager. */
  attachTouchControls(resetCamera: () => void): void {
    this.touchControls ??= new TouchControls(this, this.canvas, this.bus, resetCamera);
  }

  setTouchInteraction(interaction: TouchInteraction): void {
    if (this.touchControls) this.touchControls.interaction = interaction;
  }

  /** Bật hoặc tắt cần di chuyển cảm ứng theo trạng thái game. */
  setTouchStick(on: boolean): void { this.touchControls?.setStickEnabled(on); }

  /** Hủy cử chỉ/capture đang giữ mà không thay đổi quyền điều khiển. */
  resetTouch(): void {
    this.touchMove.x = 0; this.touchMove.y = 0;
    this.touchControls?.reset();
  }

  setTouchMove(x: number, y: number): void {
    this.touchMove.x = this.enabled ? x : 0;
    this.touchMove.y = this.enabled ? y : 0;
  }

  dispose(): void {
    this.touchControls?.dispose(); this.events.abort(); this.offSettings();
  }

  reloadBindings(): void {
    this.bindings = loadBindings(this.settings.data.controls.bindings);
    this.codesDown.clear();
    this.codesPressed.clear();
    this.codeToActions.clear();
    for (const [action, codes] of Object.entries(this.bindings)) {
      for (const c of codes) {
        const list = this.codeToActions.get(c) ?? [];
        list.push(action);
        this.codeToActions.set(c, list);
      }
    }
  }

  /** Chờ lần nhấn phím/chuột kế tiếp để gán cho action (Esc = hủy). */
  startRebind(action: string, slot: number, onDone: (code: string | null) => void): void {
    this.codesDown.clear();
    this.codesPressed.clear();
    this.rebindCb = (code) => {
      this.rebindCb = null;
      if (code === "Escape") return onDone(null);
      this.settings.set("controls.bindings", rebind(this.bindings, action, slot, code));
      onDone(code);
    };
  }

  cancelRebind(): void {
    this.rebindCb = null;
  }

  get isRebinding(): boolean {
    return this.rebindCb !== null;
  }

  resetBindings(): void {
    this.settings.set("controls.bindings", null);
  }

  /** Tên các phím đang gán cho action (HUD hiển thị gợi ý). */
  keysOf(action: string): string[] {
    return this.bindings[action] ?? [];
  }

  private isTyping(e: Event): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable ||
      (t.tagName === "INPUT" && TEXT_INPUT_TYPES.has((t as HTMLInputElement).type)));
  }

  private onKey(e: KeyboardEvent, isDown: boolean): void {
    // Luôn nhận keyup, kể cả khi focus đã chuyển vào ô nhập, để không kẹt phím.
    if (!isDown) {
      if (e.code === "AltLeft" || e.code === "AltRight") {
        e.preventDefault(); // Windows: không nhảy vào menu
        if (this.altAlone && !this.isTyping(e)) this.fire(e.code);
        this.altAlone = false;
      }
      this.setCode(e.code, false, e.repeat);
      return;
    }
    if (e.code === 'F5' && !this.quickSaveReady) return;
    if (this.isTyping(e)) {
      // F5 thuộc game khi đã gán, kể cả lúc gõ; không kích hoạt lệnh khi đang nhập.
      if (e.code === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey && this.codeToActions.has(e.code)) e.preventDefault();
      return;
    }
    // T-058: Alt (đứng một mình) bật/tắt chuột như game góc nhìn thứ 3; chặn menu trình duyệt.
    if ((e.code === "AltLeft" || e.code === "AltRight") && !e.ctrlKey && !e.metaKey && !e.shiftKey && !this.rebindCb) {
      e.preventDefault();
      if (!e.repeat) this.altAlone = true;
      return;
    }
    this.altAlone = false;
    const browserShortcut = e.ctrlKey || e.metaKey || e.altKey || e.code === "F3";
    if (this.rebindCb) {
      if (browserShortcut) return;
      e.preventDefault();
      this.rebindCb(e.code);
      return;
    }
    // Ctrl/Meta/Alt shortcuts and F3 remain browser controls; never dispatch gameplay.
    if (browserShortcut) return;
    if (this.codeToActions.has(e.code)) e.preventDefault();
    this.setCode(e.code, isDown, e.repeat);
  }

  private onMouse(e: PointerEvent, isDown: boolean): void {
    if (e.pointerType === "touch" || e.pointerType === "pen") return;
    const code = `Mouse${e.button}`;
    if (this.rebindCb && isDown) {
      e.preventDefault();
      this.rebindCb(code);
      return;
    }
    if (isDown && e.target !== this.canvas) return; // bấm lên UI không tính
    // Game muốn ẩn chuột mà chưa khóa: cú nhấp này chỉ để khóa chuột, không dùng công cụ.
    if (isDown && this.wantLock && !this.mouseLook && this.enabled && e.button === 0) {
      this.lockClick = true;
      this.deferredLock = false;
      this.requestLock();
      return;
    }
    if (isDown) {
      this.lockClick = false;
      if (!this.mouseLook) {
        try { this.canvas.setPointerCapture?.(e.pointerId); } catch { /* pointer đã hết hiệu lực */ }
      }
      this.dragDist = 0;
      this.codesDown.add(code);
      return;
    }
    if (!this.codesDown.has(code)) return;
    this.codesDown.delete(code);
    // Thả chuột khi chưa kéo = một cú nhấp (chuột khóa: rê chuột là xoay camera, nhấp luôn tính)
    if (this.dragDist < DRAG_PX || this.mouseLook) this.fire(code);
  }

  /** Coi như vừa nhấn code: ghi "vừa nhấn" + phát input:action. */
  private fire(code: string): void {
    this.codesPressed.add(code);
    for (const a of this.codeToActions.get(code) ?? []) {
      if (this.enabled || SYSTEM_ACTIONS.has(a)) this.bus.emit("input:action", { action: a });
    }
  }

  /** Đang kéo chuột (đã quá ngưỡng) — để không dùng công cụ khi xoay camera. */
  get dragging(): boolean {
    return !this.mouseLook && this.dragDist >= DRAG_PX && [...this.codesDown].some((c) => c.startsWith("Mouse"));
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerType === "touch" || e.pointerType === "pen") return;
    if (this.mouseLook) {
      // Chuột khóa: con trỏ đứng yên, mọi chuyển động là xoay camera.
      this.look.x += e.movementX;
      this.look.y += e.movementY;
      return;
    }
    this.updatePointer(e.clientX, e.clientY);
    this.pointer.overCanvas = true; // giữ cách xử lý chuột khi capture ngoài canvas
    if ([...this.codesDown].some((c) => c.startsWith("Mouse"))) {
      this.dragDist += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.dragDist >= DRAG_PX && this.down("cameraDrag")) {
        this.look.x += e.movementX;
        this.look.y += e.movementY;
      }
    }
  }

  /** T-058: game đặt chuột ẩn/hiện. Khóa có thể thất bại khi chưa có thao tác người dùng – cú nhấp kế tiếp sẽ khóa. */
  setMouseLook(want: boolean, deferLock = false): void {
    if (this.inputMode === "touch") want = false;
    if (want === this.wantLock) return;
    this.wantLock = want;
    this.deferredLock = want && deferLock;
    if (want && !deferLock) this.requestLock();
    else if (!want && this.mouseLook) { this.exitingLock = true; globalThis.document?.exitPointerLock?.(); }
  }

  lockDeferredMouseLook(): boolean {
    if (!this.deferredLock || !this.wantLock) return false;
    this.deferredLock = false;
    this.requestLock();
    return true;
  }

  private requestLock(): void {
    try {
      const result = this.canvas.requestPointerLock?.() as unknown;
      (result as Promise<void> | undefined)?.catch?.(() => {});
    } catch { /* chưa có thao tác người dùng: chờ cú nhấp */ }
  }

  updatePointer(clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.x = clientX - r.left;
    this.pointer.y = clientY - r.top;
    this.pointer.overCanvas = this.pointer.x >= 0 && this.pointer.y >= 0 && this.pointer.x <= r.width && this.pointer.y <= r.height;
    this.pointer.moved = true;
  }

  private setCode(code: string, isDown: boolean, repeat: boolean): void {
    if (isDown) {
      if (!this.codesDown.has(code) && !repeat) this.fire(code);
      this.codesDown.add(code);
    } else {
      this.codesDown.delete(code);
    }
  }

  down(action: string): boolean {
    if (!this.enabled && !SYSTEM_ACTIONS.has(action)) return false;
    if (action === "run" && Math.hypot(this.touchMove.x, this.touchMove.y) >= 0.85) return true;
    return (this.bindings[action] ?? []).some((c) => this.codesDown.has(c));
  }

  pressed(action: string): boolean {
    if (!this.enabled && !SYSTEM_ACTIONS.has(action)) return false;
    return (this.bindings[action] ?? []).some((c) => this.codesPressed.has(c));
  }

  moveVector(out = { x: 0, y: 0 }): { x: number; y: number } {
    if (!this.enabled) { out.x = 0; out.y = 0; return out; }
    let x = (this.down("moveRight") ? 1 : 0) - (this.down("moveLeft") ? 1 : 0) + this.touchMove.x;
    let y = (this.down("moveForward") ? 1 : 0) - (this.down("moveBack") ? 1 : 0) + this.touchMove.y;
    if (this.pad) {
      const ax = dz(this.pad.axes[0] ?? 0);
      const ay = dz(this.pad.axes[1] ?? 0);
      if (ax || ay) {
        x = ax;
        y = -ay;
      }
    }
    const len = Math.hypot(x, y);
    out.x = len > 1 ? x / len : x;
    out.y = len > 1 ? y / len : y;
    return out;
  }

  lookDelta(out = { x: 0, y: 0 }): { x: number; y: number } {
    out.x = 0; out.y = 0;
    if (!this.enabled) return out;
    // Chặn cú nhảy bất thường của movementX/Y (lỗi Chrome trên vài máy).
    out.x = Math.max(-400, Math.min(400, this.look.x));
    out.y = Math.max(-400, Math.min(400, this.look.y));
    if (this.pad) {
      out.x += dz(this.pad.axes[2] ?? 0) * 12;
      out.y += dz(this.pad.axes[3] ?? 0) * 12;
    }
    return out;
  }

  wheel(): number {
    return this.enabled ? this.wheelAcc : 0;
  }

  /** Đọc tay cầm — gọi đầu mỗi khung. Nút n được coi như phím "Pad<n>". */
  pollGamepad(): void {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    this.pad = null;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (pad?.connected) { this.pad = pad; break; }
    }
    if (!this.pad) return;
    this.pad.buttons.forEach((b, k) => {
      if (b.pressed !== (this.padPrev[k] ?? false)) this.setCode(`Pad${k}`, b.pressed, false);
      this.padPrev[k] = b.pressed;
    });
  }

  /** Gọi cuối mỗi khung để xóa trạng thái "vừa nhấn". */
  endFrame(): void {
    this.codesPressed.clear();
    this.wheelAcc = 0;
    this.look.x = 0;
    this.look.y = 0;
    this.pointer.moved = false;
  }
}

function dz(v: number): number {
  return Math.abs(v) < PAD_DEADZONE ? 0 : v;
}
