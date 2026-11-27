// EventBus — kênh sự kiện chung để các hệ nói chuyện với nhau mà không import lẫn nhau.
// Quy ước tên: "<miền>:<hành động>", ví dụ settings:change, input:action.
// Danh sách sự kiện chuẩn và payload: kiểu GameEvents bên dưới (cũng có trong docs/KIEN_TRUC.md).
// TS thuần, không import Babylon.

export interface GameEvents {
  "settings:change": { path: string; value: unknown };
  "input:action": { action: string };
  "input:mode": { mode: "touch" | "mouse" };
  "input:tap": { x: number; y: number; fromStick?: boolean };
}

export type EventName = keyof GameEvents;
type Handler<K extends EventName> = (payload: GameEvents[K]) => void;

export class EventBus {
  private handlers = new Map<string, Set<(p: unknown) => void>>();
  debug = false;

  /** Đăng ký nghe. Trả về hàm hủy đăng ký. */
  on<K extends EventName>(name: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(fn as (p: unknown) => void);
    return () => this.off(name, fn);
  }

  /** Nghe đúng một lần. */
  once<K extends EventName>(name: K, fn: Handler<K>): () => void {
    const off = this.on(name, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  off<K extends EventName>(name: K, fn: Handler<K>): void {
    this.handlers.get(name)?.delete(fn as (p: unknown) => void);
  }

  /** Phát sự kiện. Lỗi trong một handler không làm hỏng các handler khác. */
  emit<K extends EventName>(name: K, payload: GameEvents[K]): void {
    if (this.debug) console.debug("[bus]", name, payload);
    const set = this.handlers.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[bus] lỗi khi xử lý "${name}":`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
