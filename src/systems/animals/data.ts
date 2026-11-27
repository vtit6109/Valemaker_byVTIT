import type { CropReward } from '../farming/data.ts';

export interface AnimalDefinition {
  id: string;
  name: string;
  cost: number;
  requiredLevel: number;
  food: string;
  cycleSeconds: number;
  /** One resource feeds half a cycle; the tank stores three portions. */
  feedSeconds: number;
  feedCapacity: number;
  color: string;
  size: number;
  reward: CropReward;
}

export const ANIMALS: readonly AnimalDefinition[] = [
  { id: 'ga_mo', name: 'Gà mơ đồi', cost: 65, requiredLevel: 2, food: 'ngu_coc', cycleSeconds: 120, feedSeconds: 60, feedCapacity: 3, color: '#e8bb79', size: 0.6, reward: { coins: 18, xp: 10, resource: { type: 'trung', qty: 2 } } },
  { id: 'vit_co', name: 'Vịt cổ xanh', cost: 85, requiredLevel: 1, food: 'rau', cycleSeconds: 180, feedSeconds: 90, feedCapacity: 3, color: '#68a89a', size: 0.65, reward: { coins: 24, xp: 14, resource: { type: 'long_vu', qty: 2 } } },
  { id: 'bo_vang', name: 'Bò vàng nắng', cost: 130, requiredLevel: 3, food: 'ngu_coc', cycleSeconds: 300, feedSeconds: 150, feedCapacity: 3, color: '#c58c55', size: 1, reward: { coins: 38, xp: 22, resource: { type: 'sua', qty: 2 } } },
  { id: 'cuu_bong', name: 'Cừu bông mây', cost: 150, requiredLevel: 4, food: 'rau', cycleSeconds: 420, feedSeconds: 210, feedCapacity: 3, color: '#eee6d7', size: 0.85, reward: { coins: 48, xp: 28, resource: { type: 'len', qty: 2 } } },
];

export function getAnimal(id: string): AnimalDefinition | undefined {
  return ANIMALS.find(animal => animal.id === id);
}
