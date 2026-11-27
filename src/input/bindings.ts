// Bảng gán phím mặc định — MỌI phím của game khai báo ở đây, không viết cứng ở chỗ khác. TS thuần.
// Giữ đúng phím của bản xem thử Map V2 (1–9, 0, X, R, giữ E, C ngồi, G vẫy tay...).
// Mã phím theo KeyboardEvent.code (không phụ thuộc bố cục bàn phím / bộ gõ tiếng Việt).
// Chuột: Mouse0 trái, Mouse1 giữa, Mouse2 phải.
//   - Với "useTool", chuột trái tính là NHẤP (thả ra mà không kéo); kéo chuột trái = xoay camera.
// Tay cầm (chừa chỗ): Pad<n> theo bố cục "standard" (Pad0 A, Pad1 B, Pad2 X, Pad3 Y, Pad4 LB,
// Pad5 RB, Pad8 Back, Pad9 Start, Pad10 cần trái).

export type ActionGroup = "move" | "tool" | "hotbar" | "camera" | "system";

export interface ActionDef {
  readonly group: ActionGroup;
  readonly id: string;
  readonly keys: readonly string[];
  /** Khóa i18n tên hành động (trang cài đặt). Mặc định "action.<id>" */
  readonly label?: string;
}

/** 11 ô công cụ, thứ tự như thanh công cụ bản xem thử. */
const HOTBAR_KEYS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "KeyX"];

export const ACTIONS: readonly ActionDef[] = [
  { group: "move", id: "moveForward", keys: ["KeyW", "ArrowUp"] },
  { group: "move", id: "moveBack", keys: ["KeyS", "ArrowDown"] },
  { group: "move", id: "moveLeft", keys: ["KeyA", "ArrowLeft"] },
  { group: "move", id: "moveRight", keys: ["KeyD", "ArrowRight"] },
  { group: "move", id: "run", keys: ["ShiftLeft", "ShiftRight", "Pad10"] },
  { group: "move", id: "sit", keys: ["KeyC"] },
  { group: "move", id: "wave", keys: ["KeyG"] },
  { group: "move", id: "tractorToggle", keys: ["KeyT"] },
  { group: "move", id: "tractorRefuel", keys: ["KeyV"] },

  { group: "tool", id: "processingInteract", keys: ["KeyY"] },
  { group: "hotbar", id: "feed", keys: ["KeyF"] },
  { group: "move", id: "teleport", keys: ["KeyU"] },

  { group: "tool", id: "useTool", keys: ["Mouse0", "Pad2"] },
  { group: "tool", id: "useToolHold", keys: ["KeyE", "Pad7"] },
  { group: "tool", id: "toolWheel", keys: ["Tab"] },
  { group: "tool", id: "rotate", keys: ["KeyR", "Pad3"] },
  { group: "tool", id: "cycleVariant", keys: ["KeyQ", "Pad5"] },
  { group: "tool", id: "brushSize", keys: ["KeyZ"] },
  ...HOTBAR_KEYS.map((k, n) => ({ group: "hotbar" as const, id: `hotbar${n + 1}`, keys: n === 10 ? [k, "Delete"] : [k, `Numpad${(n + 1) % 10}`] })),

  { group: "camera", id: "cameraDrag", keys: ["Mouse0", "Mouse2"] },
  { group: "camera", id: "cursorToggle", keys: ["AltLeft", "AltRight"] },
  { group: "camera", id: "zoomIn", keys: ["Equal", "NumpadAdd"] },
  { group: "camera", id: "zoomOut", keys: ["Minus", "NumpadSubtract"] },
  { group: "camera", id: "buildMode", keys: ["KeyB", "Pad8"] },

  { group: "system", id: "inventory", keys: ["KeyK"] },
  { group: "system", id: "map", keys: ["KeyL"] },
  { group: "system", id: "market", keys: ["KeyM"] },
  { group: "system", id: "quests", keys: ["KeyJ"] },
  { group: "system", id: "help", keys: ["KeyH"] },
  { group: "system", id: "pause", keys: ["Escape", "Pad9"] },
  { group: "system", id: "quickSave", keys: ["F5"] },
  // T-061: M đã là Chợ → tắt/bật tiếng dùng N.
  { group: "system", id: "muteToggle", keys: ["KeyN"] },
  { group: "system", id: "debug", keys: ["F3"] },
  { group: "system", id: "testPanel", keys: ["F9"] },
];

/** Hành động vẫn chạy khi đang ở menu / tạm dừng. */
export const SYSTEM_ACTIONS: ReadonlySet<string> = new Set(["pause", "debug", "testPanel", "quickSave", "muteToggle", "market", "quests", "inventory", "help", "map",
  // Cho phép chọn/đóng bảng giống và đồ đặt; entry vẫn kiểm tra panel đang mở.
  ...HOTBAR_KEYS.slice(0, 10).map((_, n) => `hotbar${n + 1}`)]);

export type Bindings = Record<string, string[]>;

export function defaultBindings(): Bindings {
  const out: Bindings = {};
  for (const a of ACTIONS) out[a.id] = [...a.keys];
  return out;
}

/** Add help/toolWheel to old settings without taking another action's custom key.
 * No save-game migration: controls live in the separate settings store. */
export function loadBindings(saved: Bindings | null | undefined): Bindings {
  const bindings = { ...defaultBindings(), ...saved };
  delete bindings.useFront; // T-051 bỏ Space làm ô trước mặt (T-049); settings cũ có thể còn khóa này
  const usedByOtherAction = (code: string, action: string) =>
    Object.entries(bindings).some(([id, keys]) => id !== action && keys.includes(code));
  // Hành động mới (Tab vòng công cụ) chỉ nhận phím khi bindings cũ chưa dùng.
  for (const [action, code] of [['toolWheel', 'Tab'], ['inventory', 'KeyK'], ['map', 'KeyL']]) {
    if (saved && !Object.hasOwn(saved, action)) bindings[action] = usedByOtherAction(code, action) ? [] : [code];
  }
  if (saved && !Object.hasOwn(saved, 'help')) {
    if (saved.teleport?.includes('KeyH') && !usedByOtherAction('KeyU', 'teleport')) {
      bindings.teleport = [...new Set(saved.teleport.map(code => code === 'KeyH' ? 'KeyU' : code))];
    }
    bindings.help = usedByOtherAction('KeyH', 'help') ? [] : ['KeyH'];
  }
  return bindings;
}

/**
 * Gán `code` vào ô `slot` của `action`. Gỡ phím bàn phím khỏi mọi hành động khác để không kích hoạt hai lệnh.
 * Chuột/tay cầm chỉ gỡ trong cùng nhóm (chuột trái vừa dùng công cụ vừa kéo camera).
 */
export function rebind(current: Bindings, action: string, slot: number, code: string): Bindings {
  const group = ACTIONS.find((a) => a.id === action)?.group;
  const out: Bindings = {};
  for (const a of ACTIONS) {
    const list = [...(current[a.id] ?? a.keys)];
    out[a.id] = a.id !== action && (a.group === group || (!code.startsWith("Mouse") && !code.startsWith("Pad"))) ? list.filter((c) => c !== code) : list;
  }
  const list = out[action] ?? [];
  list[slot] = code;
  out[action] = list.filter((c, index) => c && (c !== code || index === slot));
  return out;
}

/** Các phím xung đột; chuột/tay cầm được dùng chung giữa các nhóm. */
export function conflicts(b: Bindings): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const a of ACTIONS) {
    for (const c of b[a.id] ?? []) {
      const k = c.startsWith("Mouse") || c.startsWith("Pad") ? `${a.group}:${c}` : c;
      if (seen.has(k) && seen.get(k) !== a.id) out.push(c);
      seen.set(k, a.id);
    }
  }
  return out;
}

const LABELS: Record<string, string> = {
  Mouse0: "Chuột trái",
  Mouse1: "Chuột giữa",
  Mouse2: "Chuột phải",
  Space: "Space",
  ShiftLeft: "Shift",
  ShiftRight: "Shift phải",
  ControlLeft: "Ctrl",
  AltLeft: "Alt",
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Equal: "=",
  Minus: "-",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  Enter: "Enter",
  Tab: "Tab",
  Backquote: "`",
};

/** Tên hiển thị của mã phím (HUD, trang cài đặt). */
export function keyLabel(code: string | undefined): string {
  if (!code) return "—";
  if (LABELS[code]) return LABELS[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  if (code.startsWith("Pad")) return `Tay cầm ${code.slice(3)}`;
  return code;
}
