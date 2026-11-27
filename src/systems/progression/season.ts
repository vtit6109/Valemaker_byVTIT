export type Season = 0 | 1 | 2 | 3;
export const SEASON_MS = 17 * 60 * 1000;
export const SEASON_NAMES = ['Xuân', 'Hạ', 'Thu', 'Đông'] as const;

/** Before the saved epoch, the first spring has not started advancing. */
export function seasonAt(now: number, epoch: number) {
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(epoch)) {
    throw new RangeError('Mốc thời gian phải là số nguyên mili giây hợp lệ.');
  }
  const elapsed = Math.max(0, now - epoch);
  const within = elapsed % SEASON_MS;
  return {
    season: (Math.floor(elapsed / SEASON_MS) % 4) as Season,
    progress: within / SEASON_MS,
    msLeft: SEASON_MS - within,
  };
}
