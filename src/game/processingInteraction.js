import { getProcessingBuilding } from '../systems/processing/data.ts';

/** Distance to the occupied rectangle lets players interact from any side of a large workshop. */
export function processingDistance(obj, position) {
  if (!obj.mesh) return Infinity; // Saved footprints stay reserved while a missing model cannot be shown.
  const [width, height] = obj.rot % 2 ? [obj.item.footprint[1], obj.item.footprint[0]] : obj.item.footprint;
  const dx = Math.max(0, Math.abs(position.x - obj.mesh.position.x) - width / 2);
  const dz = Math.max(0, Math.abs(position.z - obj.mesh.position.z) - height / 2);
  return Math.hypot(dx, dz);
}
export function nearbyProcessing(occupancy, position, preferred = null) {
  const candidates = occupancy.objects.filter(obj => getProcessingBuilding(obj.item.id) && processingDistance(obj, position) <= 2);
  if (preferred && candidates.includes(preferred)) return preferred;
  return candidates.reduce((best, obj) => !best || processingDistance(obj, position) < processingDistance(best, position) ? obj : best, null);
}
