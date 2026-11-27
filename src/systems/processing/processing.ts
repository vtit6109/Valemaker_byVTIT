import { QUEUE_CAPACITY, getProcessingBuilding, getRecipe } from './data.ts';
import { buildingKey, validBuildingCell } from '../buildings/buildings.ts';
import type { Inventory } from '../economy/inventory.ts';

export interface ProcessingJob { recipe: string; startedAt: number; finishesAt: number }
export interface ProcessingState {
  item: string; c: number; r: number; placedAt: number; updatedAt: number; queue: ProcessingJob[];
}
const fail = (reason: string) => ({ ok: false as const, reason });
export const copyProcessing = (state: ProcessingState): ProcessingState => ({ ...state, queue: state.queue.map(job => ({ ...job })) });

/** Serial jobs continue offline. Finished, uncollected jobs still occupy a queue slot. */
export function processingStatus(state: ProcessingState, now: number) {
  if (!Number.isSafeInteger(now)) throw new RangeError('Thời gian chế biến không hợp lệ.');
  return { slots: QUEUE_CAPACITY - state.queue.length, jobs: state.queue.map(job => ({ ...job,
    ready: now >= job.finishesAt,
    progress: Math.max(0, Math.min(1, (now - job.startedAt) / (job.finishesAt - job.startedAt))),
    msLeft: Math.max(0, job.finishesAt - now),
  })) };
}

export function enqueueProcessing(state: ProcessingState, recipeId: string, count: number, now: number, inventory: Inventory) {
  const recipe = getRecipe(recipeId);
  if (!recipe || recipe.building !== state.item) return fail('Công thức không thuộc công trình này.');
  if (!Number.isSafeInteger(now) || now < state.updatedAt) return fail('Đồng hồ chế biến đang lùi hoặc không hợp lệ.');
  if (!Number.isInteger(count) || count < 1 || count > QUEUE_CAPACITY) return fail('Chọn từ 1 đến 3 mẻ.');
  if (state.queue.length + count > QUEUE_CAPACITY) return fail('Hàng chờ đã đầy; hãy lấy sản phẩm trước.');
  if (recipe.inputs.some(input => inventory.get(input.type) < input.qty * count)) return fail('Không đủ nguyên liệu cho số mẻ đã chọn.');
  let start = Math.max(now, state.queue.at(-1)?.finishesAt ?? now);
  if (!Number.isSafeInteger(start + recipe.seconds * 1000 * count)) return fail('Mốc chế biến vượt giới hạn lưu trữ.');
  for (const input of recipe.inputs) inventory.spend(input.type, input.qty * count);
  for (let i = 0; i < count; i++) {
    const finish = start + recipe.seconds * 1000;
    state.queue.push({ recipe: recipe.id, startedAt: start, finishesAt: finish }); start = finish;
  }
  state.updatedAt = now;
  return { ok: true as const, reward: { count } };
}

/** Full storage keeps all finished jobs intact; no loss or duplicate XP on retries. */
export function collectProcessing(state: ProcessingState, now: number, inventory: Inventory, currentXp: number) {
  if (!Number.isSafeInteger(now) || now < state.updatedAt) return fail('Đồng hồ chế biến đang lùi hoặc không hợp lệ.');
  const ready = state.queue.filter(job => job.finishesAt <= now);
  if (!ready.length) return fail('Chưa có sản phẩm để lấy.');
  const resources: Record<string, number> = {};
  let xp = 0;
  for (const job of ready) {
    const recipe = getRecipe(job.recipe)!;
    resources[recipe.output.type] = (resources[recipe.output.type] ?? 0) + recipe.output.qty;
    xp += recipe.xp;
  }
  if (!Number.isSafeInteger(currentXp + xp)) return fail('XP vượt giới hạn lưu trữ.');
  if (Object.entries(resources).some(([type, qty]) => qty > inventory.capacity(type) - inventory.get(type))) return fail('Kho sản phẩm đầy; bán bớt rồi lấy lại.');
  for (const [type, qty] of Object.entries(resources)) inventory.add(type, qty);
  state.queue.splice(0, ready.length); state.updatedAt = now;
  return { ok: true as const, reward: { xp, resources, count: ready.length } };
}

export function importProcessing(input: unknown, epoch: number): Map<string, ProcessingState> {
  if (!Array.isArray(input)) throw new RangeError('Danh sách chế biến không hợp lệ.');
  const states = new Map<string, ProcessingState>();
  for (const s of input) {
    if (!s || typeof s !== 'object' || Array.isArray(s) || !getProcessingBuilding(s.item) || !validBuildingCell(s.c, s.r) ||
      !Number.isSafeInteger(s.placedAt) || s.placedAt < epoch || !Number.isSafeInteger(s.updatedAt) || s.updatedAt < s.placedAt ||
      !Array.isArray(s.queue) || s.queue.length > QUEUE_CAPACITY || states.has(buildingKey(s.c, s.r))) throw new RangeError('Công trình chế biến không hợp lệ.');
    let previous = s.placedAt;
    for (const job of s.queue) {
      const recipe = job && typeof job === 'object' && !Array.isArray(job) ? getRecipe(job.recipe) : undefined;
      if (!recipe || recipe.building !== s.item || !Number.isSafeInteger(job.startedAt) || job.startedAt < previous ||
        (job.startedAt > previous && job.startedAt > s.updatedAt) ||
        !Number.isSafeInteger(job.finishesAt) || job.finishesAt !== job.startedAt + recipe.seconds * 1000) throw new RangeError('Mẻ chế biến không hợp lệ.');
      previous = job.finishesAt;
    }
    states.set(buildingKey(s.c, s.r), copyProcessing(s));
  }
  return states;
}
