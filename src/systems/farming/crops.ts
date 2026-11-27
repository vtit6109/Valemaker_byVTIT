import { getCrop } from './data.ts';
import type { CropReward } from './data.ts';
import type { AnimalState } from '../animals/animals.ts';
import type { PerennialPlant } from './perennials.ts';

export const WATER_DURATION_MS = 5 * 60 * 1000;

export interface PlantedCrop {
  cropId: string;
  plantedAt: number;
  updatedAt: number;
  growthMs: number;
  wetUntil: number;
}

export interface CropTile {
  tilled: boolean;
  crop: PlantedCrop | null;
  perennial?: PerennialPlant;
  animal?: AnimalState;
  sprinkler?: { placedAt: number };
}

function checkTime(now: number) {
  if (!Number.isSafeInteger(now)) throw new RangeError('Mốc thời gian không hợp lệ.');
}

function elapsedGrowth(crop: PlantedCrop, now: number, wetSince = now): number {
  const elapsed = Math.max(0, now - crop.updatedAt);
  const wet = Math.max(0, Math.min(now, crop.wetUntil) - crop.updatedAt)
    + Math.max(0, now - Math.max(crop.updatedAt, crop.wetUntil, wetSince));
  // One unit for every dry ms, two for every wet ms. No history array needed.
  return crop.growthMs + elapsed + wet;
}

/** Low-level tile operations; FarmState additionally enforces money/season/level. */
export function plant(tile: CropTile, cropId: string, now: number): boolean {
  checkTime(now);
  if (!tile.tilled || tile.crop || tile.perennial || tile.animal || tile.sprinkler || !getCrop(cropId)) return false;
  tile.crop = { cropId, plantedAt: now, updatedAt: now, growthMs: 0, wetUntil: now };
  return true;
}

export function growthAt(tile: CropTile, now: number, wetSince = now): number {
  checkTime(now);
  if (!tile.crop) return 0;
  const definition = getCrop(tile.crop.cropId);
  if (!definition) throw new RangeError('Không tìm thấy loại cây.');
  return Math.min(1, elapsedGrowth(tile.crop, now, wetSince) / (definition.growthSeconds * 1000));
}

/** Checkpoint continuous irrigation before a sprinkler disappears. No watering pulse. */
export function advanceCrop(tile: CropTile, now: number, wetSince = now): void {
  const crop = tile.crop!;
  crop.growthMs = Math.min(elapsedGrowth(crop, now, wetSince), getCrop(crop.cropId)!.growthSeconds * 1000);
  crop.updatedAt = now;
  crop.wetUntil = Math.max(now, crop.wetUntil);
}


export function water(tile: CropTile, now: number, wetSince = now): boolean {
  checkTime(now);
  if (!tile.crop || now < tile.crop.updatedAt) return false;
  advanceCrop(tile, now, wetSince);
  // Rewatering refreshes moisture; overlapping intervals never stack the bonus.
  tile.crop.wetUntil = now + WATER_DURATION_MS;
  return true;
}

export function harvest(tile: CropTile, now: number, wetSince = now): CropReward | null {
  if (growthAt(tile, now, wetSince) !== 1 || !tile.crop || now < tile.crop.updatedAt) return null;
  const reward = getCrop(tile.crop.cropId)!.reward;
  tile.crop = null;
  tile.tilled = false; // A new short crop requires hoeing again.
  return { ...reward, resource: { ...reward.resource } };
}
