import { getProcessingBuilding } from './processing/data.ts';

/** Switches for temporarily unavailable gameplay; saved state remains intact. */
export const FEATURES = { animals: false, processing: false, decor: false } as const;
export const ALLOWED_BUILDINGS: readonly string[] = [
  'bld_voi_tuoi_1x1', 'bld_gieng_1x1', 'bld_tram_xang_1x1',
  'bld_coi_xay_gio_2x2', 'bld_silo_2x1', 'bld_tru_dich_chuyen_1x1',
];
export function isBuyable(kind: string, id: string): boolean {
  if (kind === 'animal') return FEATURES.animals;
  if (kind === 'processing') return FEATURES.processing;
  if (kind === 'decor' || kind === 'fence' || kind === 'furniture') return FEATURES.decor;
  if (kind === 'building') return ALLOWED_BUILDINGS.includes(id) || (FEATURES.processing && !!getProcessingBuilding(id));
  return true;
}
