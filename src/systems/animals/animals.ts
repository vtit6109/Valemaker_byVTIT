import { getAnimal } from './data.ts';

export interface AnimalState {
  animalId: string;
  boughtAt: number;
  updatedAt: number;
  feedMs: number;
  productionMs: number;
}

/** Derive offline production without ticking or mutating the saved state.
 * A ready batch pauses production AND consumption until collected; no stacked batches.
 */
export function animalStatus(animal: AnimalState, now: number) {
  if (!Number.isSafeInteger(now)) throw new RangeError('Mốc thời gian không hợp lệ.');
  const def = getAnimal(animal.animalId)!;
  const cycleMs = def.cycleSeconds * 1000;
  const consumed = Math.min(Math.max(0, now - animal.updatedAt), animal.feedMs, cycleMs - animal.productionMs);
  const feedMs = animal.feedMs - consumed;
  const productionMs = animal.productionMs + consumed;
  return { feedMs, productionMs, progress: productionMs / cycleMs,
    feedRatio: feedMs / (def.feedSeconds * 1000 * def.feedCapacity), ready: productionMs === cycleMs, hungry: feedMs === 0 };
}

/** Materialize elapsed fed time only when an action changes the animal. */
export function advanceAnimal(animal: AnimalState, now: number): void {
  const status = animalStatus(animal, now);
  animal.feedMs = status.feedMs;
  animal.productionMs = status.productionMs;
  animal.updatedAt = now;
}
