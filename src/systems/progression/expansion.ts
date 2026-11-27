import type { Wallet } from '../economy/wallet.ts';

/** n counts actual map zones, including the starting zone (n=1). */
export function expansionCost(n: number) {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('Số thứ tự vùng không hợp lệ.');
  const diamonds = 35 * (n - 1) ** 2, requiredLevel = 1 + 4 * (n - 1);
  if (!Number.isSafeInteger(diamonds) || !Number.isSafeInteger(requiredLevel)) throw new RangeError('Giá vùng vượt giới hạn.');
  return { diamonds, requiredLevel };
}

/** Build once from td.ZN, never from the old debug selector or hardcoded ring count. */
export function mapZones(values: Iterable<number>): number[] {
  const zones = [...new Set(values)].sort((a, b) => a - b);
  if (!zones.length || zones[0] !== 0 || zones.some(zone => !Number.isSafeInteger(zone) || zone < 0)) throw new RangeError('Danh sách vùng không hợp lệ.');
  return zones;
}

export function nextExpansion(unlock: number, zones: readonly number[]) {
  if (!Number.isSafeInteger(unlock) || unlock < 0) throw new RangeError('Mức mở vùng không hợp lệ.');
  const index = zones.findIndex(zone => zone > unlock);
  return index < 0 ? null : { unlock: zones[index], number: index + 1, ...expansionCost(index + 1) };
}

export function buyExpansion(unlock: number, zones: readonly number[], level: number, wallet: Wallet) {
  const next = nextExpansion(unlock, zones);
  if (!next) return { ok: false as const, reason: 'Đã mở toàn bộ vùng trên bản đồ.' };
  if (level < next.requiredLevel) return { ok: false as const, reason: `Cần cấp nông trại ${next.requiredLevel}.` };
  if (!wallet.spend({ diamonds: next.diamonds })) return { ok: false as const, reason: 'Không đủ kim cương mở vùng.' };
  return { ok: true as const, reward: next };
}
