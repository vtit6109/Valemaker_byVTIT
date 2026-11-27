export const MAX_LEVEL = 1000;

function nonNegative(value: number) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError('Tiến độ không được âm hoặc vô hạn.');
}

export function xpForLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    throw new RangeError('Cấp phải từ 1 đến 1000.');
  }
  if (level === 1) return 0;
  if (level === 2) return 100;
  if (level === 3) return 200;
  // Round upward to hundreds; keep the early milestones strictly increasing.
  return Math.max(100 * (level - 1), Math.ceil(3 * level ** 3 / 100) * 100);
}

export function levelFromXp(xp: number): number {
  nonNegative(xp);
  let low = 1, high = MAX_LEVEL;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (xpForLevel(middle) <= xp) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function progressInLevel(xp: number): number {
  const level = levelFromXp(xp);
  if (level === MAX_LEVEL) return 1;
  return (xp - xpForLevel(level)) / (xpForLevel(level + 1) - xpForLevel(level));
}

/** Item level L starts at 5 * (L - 1)^2 harvests, capped at 1000. */
export function itemLevelFromHarvests(harvests: number): number {
  nonNegative(harvests);
  return Math.min(MAX_LEVEL, 1 + Math.floor(Math.sqrt(harvests / 5)));
}

export function itemProgress(harvests: number) {
  const level = itemLevelFromHarvests(harvests);
  const start = 5 * (level - 1) ** 2;
  const next = 5 * level ** 2;
  return { harvests, level, progress: level === MAX_LEVEL ? 1 : (harvests - start) / (next - start) };
}

/** Only coins grow: multiplier = 1 + 0.02 * (item level - 1). */
export function itemCoinMultiplier(harvests: number): number {
  return (49 + itemLevelFromHarvests(harvests)) / 50;
}

/** Multiply integers before dividing: base 50 at level 9 must yield 58, not 57. */
export function itemCoins(base: number, harvests: number): number {
  return Math.floor(base * (49 + itemLevelFromHarvests(harvests)) / 50);
}
