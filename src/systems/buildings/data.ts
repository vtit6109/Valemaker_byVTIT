import type { Money } from '../economy/wallet.ts';

export interface BuildingDefinition {
  id: string;
  name: string;
  requiredLevel: number;
  cost: Money;
  cycleSeconds: number;
  limit: number;
  footprint: readonly [number, number];
  reward: { money: Money; xp: number; resource?: { type: string; qty: number } };
}

// Prototype balance. Removal gives no refund. Each building holds only one harvest.
export const BUILDINGS: readonly BuildingDefinition[] = [
  { id: 'bld_gieng_1x1', name: 'Giếng', requiredLevel: 1, cost: { coins: 100 },
    cycleSeconds: 120, limit: 5, footprint: [1, 1], reward: { money: { coins: 25 }, xp: 5 } },
  { id: 'bld_coi_xay_gio_2x2', name: 'Cối xay gió', requiredLevel: 10, cost: { diamonds: 30 },
    cycleSeconds: 2700, limit: 3, footprint: [2, 2], reward: { money: { diamonds: 5 }, xp: 30 } },
  { id: 'bld_silo_2x1', name: 'Silo', requiredLevel: 35, cost: { diamonds: 150 },
    cycleSeconds: 21600, limit: 2, footprint: [2, 1], reward: { money: { diamonds: 25 }, xp: 100, resource: { type: 'ngu_coc', qty: 20 } } },
];

export const getBuilding = (id: string) => BUILDINGS.find(building => building.id === id);
