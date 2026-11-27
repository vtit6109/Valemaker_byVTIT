// T-060: chọn nông trại của tài khoản và ô lưu dự phòng trên máy theo từng nông trại. Thuần, có test.
export type FarmInfo = { id: number; name: string; createdAt: string; updatedAt: string | null };
type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

export const choiceKey = (userId: number) => `myfarm_farm_u${userId}`;
/** Ô dự phòng cũ (trước T-060) – một ô cho cả tài khoản. */
export const legacySlot = (userId: number) => `myfarm_save_u${userId}`;
export const farmSlot = (userId: number, farmId: number) => `myfarm_save_u${userId}_f${farmId}`;

/** Nông trại đang chơi: lựa chọn đã nhớ nếu còn tồn tại, không thì nông trại đầu tiên. */
export function pickFarm(farms: readonly FarmInfo[], storage: Store, userId: number): FarmInfo | null {
  if (!farms.length) return null;
  const saved = Number(storage.getItem(choiceKey(userId)));
  return farms.find(f => f.id === saved) ?? farms[0];
}

export function rememberFarm(storage: Store, userId: number, farmId: number): void {
  storage.setItem(choiceKey(userId), String(farmId));
}

/**
 * Bản dự phòng cũ thuộc nông trại đầu tiên (máy chủ chuyển bản lưu cũ sang đó).
 * Chuyển sang ô riêng một lần; không ghi đè nếu ô mới đã có.
 */
export function migrateLegacySlot(farms: readonly FarmInfo[], storage: Store, userId: number): void {
  const old = storage.getItem(legacySlot(userId));
  if (old === null || !farms.length) return;
  const target = farmSlot(userId, farms[0].id);
  if (storage.getItem(target) === null) storage.setItem(target, old);
  storage.removeItem(legacySlot(userId));
}
