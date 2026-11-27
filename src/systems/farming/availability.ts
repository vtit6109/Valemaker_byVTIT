import { CROPS, PERENNIALS } from './data.ts';
import { ANIMALS } from '../animals/data.ts';
import { RECIPES } from '../processing/data.ts';

// Offline logic callers use the current plant catalog; the world supplies the
// actual manifest IDs so newly supplied animal models become available too.
// Tasks adding animals must merge their asset IDs into assetIds in both
// src/game/main.js and src/game/SaveGame.js, including separately loaded models.
export const DEFAULT_ASSET_IDS = [...CROPS, ...PERENNIALS].map(item => item.id);
export function itemsWithAssets<T extends { id: string }>(items: readonly T[], assetIds: readonly string[]): T[] {
  const available = new Set(assetIds);
  return items.filter(item => available.has(item.id));
}
export function hasAnimalAssets(assetIds: readonly string[]): boolean {
  return itemsWithAssets(ANIMALS, assetIds).length > 0;
}
export function resourceAvailable(resource: string, assetIds: readonly string[]): boolean {
  const producers = ANIMALS.filter(animal => animal.reward.resource.type === resource);
  return !producers.length || itemsWithAssets(producers, assetIds).length > 0;
}
export function animalFeatureReason(id: string, assetIds: readonly string[]): string | null {
  const recipes = RECIPES.filter(recipe => recipe.id === id || recipe.building === id);
  if (recipes.length && !recipes.some(recipe => recipe.inputs.every(input => resourceAvailable(input.type, assetIds)))) {
    return 'Sắp có · chờ mô hình vật nuôi cung cấp nguyên liệu';
  }
  if (id === 'dong_co' && !hasAnimalAssets(assetIds)) return 'Sắp có · chờ mô hình vật nuôi';
  return null;
}
