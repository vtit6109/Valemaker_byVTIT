import { getPlant } from './data.ts';
import { SEASON_MS } from '../progression/season.ts';

export function ripenessMarker(progress: number, secondsLeft: number): 'unripe' | 'soon' | 'ripe' {
  return progress >= 1 ? 'ripe' : progress >= 0.85 || secondsLeft <= 30 ? 'soon' : 'unripe';
}

export function showRipenessMarker(isWildTree: boolean, level: number, requiredLevel: number, zone: number, unlock: number): boolean {
  return !isWildTree || (level >= requiredLevel && zone <= unlock);
}

export function ripenessStatus(progress: number, seconds: number): string {
  if (progress >= 1) return 'Đã chín – thu hoạch được';
  if (!Number.isFinite(seconds)) return 'Chờ mùa ra quả';
  return `Chín sau ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Remaining time assuming current irrigation continues and no further watering occurs. */
export function ripenessSeconds(farm: any, id: number, now: number): number {
  const tile = farm.getTile(id), plant = tile.crop ?? tile.perennial;
  if (!plant) return Infinity;
  const def = getPlant(plant.cropId ?? plant.plantId)!;
  if (farm.growthAt(id, now) >= 1) return 0;
  if ('kind' in def && def.kind === 'tree') {
    const index = Math.floor(Math.max(0, now - farm.epoch) / SEASON_MS);
    for (let i = 1; i <= 5; i++) {
      const at = farm.epoch + (index + i) * SEASON_MS;
      if (farm.growthAt(id, at) >= 1) return Math.ceil((at - now) / 1000);
    }
    return Infinity;
  }
  const duration = ('growthSeconds' in def ? def.growthSeconds : def.cycleSeconds) * 1000;
  let low = 0, high = Math.ceil(duration / 1000);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (farm.growthAt(id, now + middle * 1000) >= 1) high = middle;
    else low = middle + 1;
  }
  return low;
}
