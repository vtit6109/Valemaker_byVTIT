// T-064: khách cũng có tới 5 nông trại, lưu ngay trên máy này. Thuần (chỉ nhận storage), có test.
// Nông trại số 1 dùng ô lưu khách cũ "myfarm_save" → bản lưu khách có từ trước không mất.
import type { FarmInfo } from "./farmChoice.ts";

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

export const GUEST_LIST_KEY = "myfarm_guest_farms";
export const GUEST_CHOICE_KEY = "myfarm_farm_guest";
const GUEST_LIMIT = 5;
export const guestSlot = (farmId: number) => (farmId === 1 ? "myfarm_save" : `myfarm_save_g${farmId}`);

const firstFarm = (): FarmInfo => ({ id: 1, name: "Nông trại 1", createdAt: "", updatedAt: null });

function cleanName(name: unknown): string {
  const value = typeof name === "string" ? name.trim() : "";
  if (!value || value.length > 40) throw new Error("Tên nông trại cần 1–40 ký tự.");
  return value;
}

function read(storage: Store): FarmInfo[] {
  let raw: unknown = null;
  try { raw = JSON.parse(storage.getItem(GUEST_LIST_KEY) ?? "null"); } catch { /* hỏng: dựng lại */ }
  const list = Array.isArray(raw) ? raw.filter((f): f is FarmInfo =>
    !!f && Number.isSafeInteger(f.id) && f.id > 0 && typeof f.name === "string" && f.name.trim() !== "") : [];
  const seen = new Set<number>(), farms: FarmInfo[] = [];
  for (const f of list) if (!seen.has(f.id)) { seen.add(f.id); farms.push({ id: f.id, name: f.name, createdAt: f.createdAt ?? "", updatedAt: f.updatedAt ?? null }); }
  return farms.length ? farms.slice(0, GUEST_LIMIT) : [firstFarm()];
}
const write = (storage: Store, farms: FarmInfo[]) => storage.setItem(GUEST_LIST_KEY, JSON.stringify(farms));

export const listGuestFarms = (storage: Store): FarmInfo[] => read(storage);

/** Nông trại khách đang chọn: lựa chọn đã nhớ nếu còn, không thì nông trại đầu tiên. */
export function pickGuestFarm(storage: Store): FarmInfo {
  const farms = read(storage);
  let saved = NaN;
  try { saved = Number(storage.getItem(GUEST_CHOICE_KEY)); } catch { /* bị chặn */ }
  return farms.find(f => f.id === saved) ?? farms[0];
}

/** Nông trại khách chọn lần trước (null khi chưa nhớ lựa chọn nào). */
export function lastGuestFarm(storage: Store): FarmInfo | null {
  let saved: string | null = null;
  try { saved = storage.getItem(GUEST_CHOICE_KEY); } catch { /* bị chặn */ }
  return saved === null ? null : read(storage).find(f => f.id === Number(saved)) ?? null;
}

export const rememberGuestFarm = (storage: Store, farmId: number) => storage.setItem(GUEST_CHOICE_KEY, String(farmId));

export function createGuestFarm(storage: Store, name: unknown, now = () => new Date().toISOString()): FarmInfo {
  const farms = read(storage);
  if (farms.length >= GUEST_LIMIT) throw new Error(`Đã đủ ${GUEST_LIMIT} nông trại trên máy này.`);
  const farm: FarmInfo = { id: Math.max(...farms.map(f => f.id)) + 1, name: cleanName(name), createdAt: now(), updatedAt: null };
  // Ô lưu của id mới có thể còn sót từ nông trại đã xóa trước đó → dọn để nông trại mới bắt đầu trống.
  const slot = guestSlot(farm.id);
  for (const key of [slot, `${slot}_backup`, `${slot}_reset_backup`]) storage.removeItem(key);
  write(storage, [...farms, farm]);
  return farm;
}

export function renameGuestFarm(storage: Store, farmId: number, name: unknown): FarmInfo {
  const value = cleanName(name), farms = read(storage), farm = farms.find(f => f.id === farmId);
  if (!farm) throw new Error("Không tìm thấy nông trại.");
  farm.name = value;
  write(storage, farms);
  return farm;
}

/** Xóa vĩnh viễn một nông trại khách (phải gõ đúng tên; luôn giữ lại ít nhất 1). */
export function removeGuestFarm(storage: Store, farmId: number, confirmName: unknown): FarmInfo[] {
  const farms = read(storage), farm = farms.find(f => f.id === farmId);
  if (!farm) throw new Error("Không tìm thấy nông trại.");
  if (farms.length <= 1) throw new Error("Cần giữ lại ít nhất 1 nông trại.");
  if (confirmName !== farm.name) throw new Error("Tên xác nhận không khớp – chưa xóa.");
  const slot = guestSlot(farmId);
  for (const key of [slot, `${slot}_backup`, `${slot}_reset_backup`]) storage.removeItem(key);
  const rest = farms.filter(f => f.id !== farmId);
  write(storage, rest);
  if (storage.getItem(GUEST_CHOICE_KEY) === String(farmId)) storage.removeItem(GUEST_CHOICE_KEY);
  return rest;
}

/** Ghi giờ lưu gần nhất để menu hiện "Lưu lúc …". */
export function touchGuestFarm(storage: Store, farmId: number, now = () => new Date().toISOString()): void {
  const farms = read(storage), farm = farms.find(f => f.id === farmId);
  if (!farm) return;
  farm.updatedAt = now();
  write(storage, farms);
}

/** Cùng dạng với net/farmsApi.js để menu bắt đầu và Cài đặt › Nông trại dùng chung cho khách lẫn tài khoản. */
export function createGuestFarmsApi(storage: Store) {
  const run = <T>(fn: () => T) => new Promise<T>(resolve => resolve(fn()));
  return {
    list: () => run(() => ({ farms: read(storage), limit: GUEST_LIMIT })),
    create: (name: unknown) => run(() => ({ farm: createGuestFarm(storage, name) })),
    rename: (id: number, name: unknown) => run(() => ({ farm: renameGuestFarm(storage, id, name) })),
    remove: (id: number, confirmName: unknown) => run(() => ({ farms: removeGuestFarm(storage, id, confirmName) })),
  };
}
