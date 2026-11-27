import { getBuilding } from './data.ts';

export interface BuildingState {
  item: string;
  c: number;
  r: number;
  cycleStartedAt: number;
}

export const buildingKey = (c: number, r: number) => `${c},${r}`;
export const validBuildingCell = (c: number, r: number) =>
  Number.isSafeInteger(c) && c >= 0 && Number.isSafeInteger(r) && r >= 0;

export function buildingStatus(state: BuildingState, now: number) {
  if (!Number.isSafeInteger(now)) throw new RangeError('Mốc thời gian không hợp lệ.');
  const duration = getBuilding(state.item)!.cycleSeconds * 1000;
  const elapsed = Math.max(0, now - state.cycleStartedAt);
  return { ready: elapsed >= duration, progress: Math.min(1, elapsed / duration),
    msLeft: Math.max(0, duration - elapsed) };
}

/** Counts above today's purchase limit remain valid for old farms. */
export function importBuildings(input: unknown, epoch: number): Map<string, BuildingState> {
  if (!Array.isArray(input)) throw new RangeError('Dữ liệu công trình không hợp lệ.');
  const states = new Map<string, BuildingState>();
  for (const value of input) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('Công trình không hợp lệ.');
    const { item, c, r, cycleStartedAt } = value;
    if (typeof item !== 'string' || !getBuilding(item) || !validBuildingCell(c, r) ||
      !Number.isSafeInteger(cycleStartedAt) || cycleStartedAt < epoch || states.has(buildingKey(c, r))) {
      throw new RangeError('Loại, ô hoặc chu kỳ công trình không hợp lệ.');
    }
    states.set(buildingKey(c, r), { item, c, r, cycleStartedAt });
  }
  return states;
}
