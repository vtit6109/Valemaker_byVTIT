import { getPerennial } from './data.ts';
import { WATER_DURATION_MS } from './crops.ts';
import { SEASON_MS, seasonAt } from '../progression/season.ts';

export interface PerennialPlant {
  plantId: string;
  /** Mature wild tree, including one moved back from storage. */
  mature?: true;
  plantedAt: number;
  updatedAt: number;
  cycleStartedAt: number;
  wetUntil: number;
  wetMs: number;
  lastHarvestedSeason: number;
}

export function seasonIndex(now: number, epoch: number): number {
  return Math.floor(Math.max(0, now - epoch) / SEASON_MS);
}

export function perennialGrowth(plant: PerennialPlant, now: number, epoch: number): number {
  const definition = getPerennial(plant.plantId)!;
  if (now < plant.updatedAt) return 0;
  if (definition.kind === 'flower') {
    return Math.min(1, (now - plant.cycleStartedAt) / (definition.cycleSeconds * 1000));
  }
  const index = seasonIndex(now, epoch);
  // No immediate fruit on purchase, no banked harvests from past seasons.
  return (plant.mature || index > seasonIndex(plant.plantedAt, epoch)) && index > plant.lastHarvestedSeason &&
    definition.seasons.includes(seasonAt(now, epoch).season) ? 1 : 0;
}

/** Visual age only: never changes readiness or the one-harvest-per-season rule.
 * Divide the remaining purchase season into thirds: seedling, young, mature.
 * After that first boundary a tree keeps its mature model even after picking
 * or outside its fruiting season; only an available harvest shows stage 3.
 */
export function treeStage(plant: PerennialPlant, now: number, epoch: number): number {
  if (perennialGrowth(plant, now, epoch) >= 1) return 3;
  if (plant.mature) return 2;
  const firstBoundary = epoch + (seasonIndex(plant.plantedAt, epoch) + 1) * SEASON_MS;
  const age = Math.max(0, now - plant.plantedAt);
  const firstSeason = firstBoundary - plant.plantedAt;
  return age * 3 >= firstSeason * 2 ? 2 : age * 3 >= firstSeason ? 1 : 0;
}

/** Wetness ends at maturity: watering a ready flower never improves that harvest. */
export function flowerWetMs(plant: PerennialPlant, now: number, wetSince = now): number {
  const duration = getPerennial(plant.plantId)!.cycleSeconds * 1000;
  const end = Math.min(now, plant.cycleStartedAt + duration);
  return plant.wetMs + Math.max(0, Math.min(end, plant.wetUntil) - plant.updatedAt)
    + Math.max(0, end - Math.max(plant.updatedAt, plant.wetUntil, wetSince));
}

export function advanceFlower(plant: PerennialPlant, now: number, wetSince = now): void {
  plant.wetMs = flowerWetMs(plant, now, wetSince);
  plant.updatedAt = now;
  plant.wetUntil = Math.max(now, plant.wetUntil);
}

export function waterFlower(plant: PerennialPlant, now: number, wetSince = now): boolean {
  if (getPerennial(plant.plantId)!.kind !== 'flower' || now < plant.updatedAt) return false;
  advanceFlower(plant, now, wetSince);
  plant.wetUntil = now + WATER_DURATION_MS;
  return true;
}

export function harvestPerennial(plant: PerennialPlant, now: number, epoch: number) {
  const definition = getPerennial(plant.plantId)!;
  if (definition.kind === 'tree') plant.lastHarvestedSeason = seasonIndex(now, epoch);
  else {
    // One ready batch, next cycle starts on picking; moisture carries over naturally.
    plant.cycleStartedAt = now;
    plant.wetMs = 0;
  }
  plant.updatedAt = now;
  plant.wetUntil = Math.max(now, plant.wetUntil);
}
