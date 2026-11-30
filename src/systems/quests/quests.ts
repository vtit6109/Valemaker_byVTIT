import { QUEST_ITEMS, QUEST_TIERS, QUEST_DURATION_MS, QUEST_FRUIT_HARVEST_BUFFER_MS, QUEST_CHANGE_FREE_MS, QUEST_CHANGE_COINS } from './data.ts';
import { DEFAULT_ASSET_IDS, itemsWithAssets } from '../farming/availability.ts';
import { FEATURES } from '../features.ts';
import { SEASON_MS, seasonAt } from '../progression/season.ts';

export interface QuestGoal { itemId: string; target: number; done: number }
export interface Quest { id: number; tier: number; goals: QuestGoal[]; startedAt: number; expiresAt: number }
export interface QuestSnapshot { seed: number; nextId: number; active: Quest[]; nextFreeChangeAt: number; changedAt: number }
export interface QuestContext { epoch: number; now: number; assetIds: readonly string[] }
const copyQuest = (q: Quest): Quest => ({ ...q, goals: q.goals.map(g => ({ ...g })) });
const complete = (q: Quest) => q.goals.every(g => g.done === g.target);

export function questReward(q: Quest): { medals: number; xp: number } {
  const tier = QUEST_TIERS[q.tier];
  const harvestXp = q.goals.reduce((sum, goal) =>
    sum + goal.target * QUEST_ITEMS.find(item => item.id === goal.itemId)!.reward.xp, 0);
  return { medals: tier.medals, xp: Math.round(harvestXp * tier.xpFactor) };
}

/** Conservative capacity from a fresh purchase, without watering or stored/wild trees.
 * Crops can grow beyond their sowing season; flowers grow in every season.
 * Multiple plots allow parallel crop/animal harvests. One tree must suffice.
 */
export function questCapacity(item: typeof QUEST_ITEMS[number], now: number, expiresAt: number, epoch: number): number {
  if (expiresAt <= now) return 0;
  if ('kind' in item && item.kind === 'tree') {
    let count = 0;
    const index = Math.floor(Math.max(0, now - epoch) / SEASON_MS);
    for (let n = index + 1; epoch + n * SEASON_MS <= expiresAt - QUEST_FRUIT_HARVEST_BUFFER_MS; n++) {
      if (item.seasons.includes((n % 4) as 0 | 1 | 2 | 3)) count++;
    }
    return Math.min(4, count);
  }
  const duration = ('growthSeconds' in item ? item.growthSeconds : item.cycleSeconds) * 1000;
  if ('growthSeconds' in item) {
    const current = seasonAt(now, epoch);
    let sowAt = now;
    for (let n = 0; n < 4; n++) {
      if (item.seasons.includes(((current.season + n) % 4) as 0 | 1 | 2 | 3) && sowAt + duration < expiresAt) return 16;
      sowAt = now + current.msLeft + n * SEASON_MS;
    }
    return 0;
  }
  return now + duration < expiresAt ? 16 : 0;
}

/** Seed, IDs, deadlines and the shared free-change clock are persisted. */
export class Quests {
  revision = 0;
  private seed: number;
  private nextId = 1;
  private active: Quest[] = [];
  private context: QuestContext;
  private nextFreeChangeAt: number;
  private changedAt: number;

  constructor(seed: number, level: number, context: QuestContext = { epoch: 0, now: 0, assetIds: DEFAULT_ASSET_IDS }, initialize = true) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Seed nhiệm vụ không hợp lệ.');
    if (!Number.isSafeInteger(context.epoch) || !Number.isSafeInteger(context.now) || context.now < context.epoch ||
      !Number.isSafeInteger(context.now + QUEST_DURATION_MS)) throw new RangeError('Mốc nhiệm vụ không hợp lệ.');
    this.seed = seed;
    this.context = { ...context, assetIds: [...context.assetIds] };
    this.nextFreeChangeAt = context.now; this.changedAt = context.now;
    if (initialize) for (let i = 0; i < 3; i++) {
      const quest = this.generate(level, context.now);
      if (!quest) throw new RangeError('Không có món phù hợp cho nhiệm vụ.');
      this.active.push(quest);
    }
  }

  private random(limit: number): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(this.seed / 0x100000000 * limit);
  }

  private generate(level: number, now: number, replacingId?: number): Quest | null {
    const expiresAt = now + QUEST_DURATION_MS;
    const pool = itemsWithAssets(QUEST_ITEMS, this.context.assetIds).filter(item => item.requiredLevel <= level && (FEATURES.animals || !('food' in item)) &&
      questCapacity(item, now, expiresAt, this.context.epoch) > 0 &&
      (level > 2 || ('growthSeconds' in item && item.seasons.includes(seasonAt(now, this.context.epoch).season))));
    if (!pool.length || !Number.isSafeInteger(expiresAt)) return null;
    const tierCount = level <= 2 ? 3 : QUEST_TIERS.length;
    const signature = (q: Pick<Quest, 'tier' | 'goals'>) =>
      `${q.tier}:${q.goals.map(g => `${g.itemId}:${g.target}`).sort().join(',')}`;
    const existing = new Set(this.active.filter(q => q.id !== replacingId).map(signature));
    let candidate: Pick<Quest, 'tier' | 'goals'>;
    let attempts = 0;
    do {
      const tier = this.random(tierCount), count = 1 + this.random(Math.min(3, pool.length));
      const available = [...pool], goals: QuestGoal[] = [];
      for (let i = 0; i < count; i++) {
        const item = available.splice(this.random(available.length), 1)[0];
        goals.push({ itemId: item.id, target: Math.min(QUEST_TIERS[tier].harvests,
          questCapacity(item, now, expiresAt, this.context.epoch)), done: 0 });
      }
      candidate = { tier, goals };
      attempts++;
    } while (existing.has(signature(candidate)) && attempts <= 8);
    if (pool.length === 1 && existing.has(signature(candidate))) {
      for (let tier = 0; tier < tierCount; tier++) {
        const alternative = { tier, goals: [{ ...candidate.goals[0], target: Math.min(QUEST_TIERS[tier].harvests,
          questCapacity(pool[0], now, expiresAt, this.context.epoch)) }] };
        if (!existing.has(signature(alternative))) { candidate = alternative; break; }
      }
    }
    return { id: this.nextId++, ...candidate, startedAt: now, expiresAt };
  }

  list(): Quest[] { return this.active.map(copyQuest); }
  debugComplete(): void { for (const q of this.active) for (const g of q.goals) if (g.done !== g.target) { g.done = g.target; this.revision++; } }
  recordHarvest(itemId: string, now = this.context.now): void {
    for (const q of this.active) if (now >= q.startedAt && now < q.expiresAt) for (const goal of q.goals) {
      if (goal.itemId === itemId && goal.done < goal.target) { goal.done++; this.revision++; }
    }
  }
  rewardFor(id: number) {
    const q = this.active.find(q => q.id === id);
    return q && complete(q) ? questReward(q) : null;
  }
  claim(id: number, level: number, now = this.context.now): boolean {
    const q = this.active.find(q => q.id === id);
    if (!q || !Number.isSafeInteger(now) || !Number.isSafeInteger(now + QUEST_DURATION_MS) || now < q.startedAt || now < this.changedAt || !this.rewardFor(id) || !Number.isSafeInteger(this.nextId + 1)) return false;
    const replacement = this.generate(level, now, id);
    if (!replacement) return false;
    this.active[this.active.indexOf(q)] = replacement;
    this.revision++;
    return true;
  }
  changePrice(id: number, now: number): { coins: number; freeInMs: number } | null {
    const q = this.active.find(q => q.id === id);
    if (!q || complete(q) || !Number.isSafeInteger(now) || now < this.changedAt || now < q.startedAt || !Number.isSafeInteger(this.nextId + 1) ||
      !Number.isSafeInteger(now + QUEST_DURATION_MS)) return null;
    return { coins: now >= this.nextFreeChangeAt ? 0 : QUEST_CHANGE_COINS, freeInMs: Math.max(0, this.nextFreeChangeAt - now) };
  }
  change(id: number, level: number, now: number): boolean {
    const price = this.changePrice(id, now);
    if (!price) return false;
    const index = this.active.findIndex(q => q.id === id);
    const replacement = this.generate(level, now, id);
    if (!replacement) return false;
    this.active[index] = replacement;
    if (!price.coins) this.nextFreeChangeAt = now + QUEST_CHANGE_FREE_MS;
    this.changedAt = now;
    this.revision++;
    return true;
  }
  /** Expired unfinished cards renew; earned rewards stay claimable indefinitely. */
  refresh(level: number, now: number): void {
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(now + QUEST_DURATION_MS) || now < this.changedAt) return;
    for (let i = 0; i < this.active.length; i++) if (!complete(this.active[i]) && now >= this.active[i].expiresAt && Number.isSafeInteger(this.nextId + 1)) {
      const replacement = this.generate(level, now, this.active[i].id);
      if (replacement) { this.active[i] = replacement; this.revision++; }
    }
  }
  exportState(): QuestSnapshot {
    return { seed: this.seed, nextId: this.nextId, active: this.list(), nextFreeChangeAt: this.nextFreeChangeAt, changedAt: this.changedAt };
  }

  static importState(input: unknown, level: number, context: QuestContext = { epoch: 0, now: 0, assetIds: DEFAULT_ASSET_IDS }): Quests {
    const fail = (): never => { throw new RangeError('Dữ liệu nhiệm vụ không hợp lệ.'); };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail();
    const s = input as QuestSnapshot;
    if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff ||
      !Number.isSafeInteger(s.nextId) || s.nextId < 4 || !Array.isArray(s.active) || s.active.length !== 3) return fail();
    const legacy = s.nextFreeChangeAt === undefined && s.changedAt === undefined;
    if (!legacy && (!Number.isSafeInteger(s.nextFreeChangeAt) || !Number.isSafeInteger(s.changedAt) || s.changedAt < context.epoch ||
      s.nextFreeChangeAt < context.epoch || s.nextFreeChangeAt > s.changedAt + QUEST_CHANGE_FREE_MS)) return fail();
    const ids = new Set<number>();
    for (const q of s.active) {
      if (!q || !Number.isSafeInteger(q.id) || q.id < 1 || q.id >= s.nextId || ids.has(q.id) ||
        !Number.isInteger(q.tier) || !QUEST_TIERS[q.tier] || !Array.isArray(q.goals) || q.goals.length < 1 || q.goals.length > 3) return fail();
      ids.add(q.id);
      const old = q.startedAt === undefined && q.expiresAt === undefined;
      if (!old && (!Number.isSafeInteger(q.startedAt) || !Number.isSafeInteger(q.expiresAt) || q.startedAt < context.epoch || q.expiresAt !== q.startedAt + QUEST_DURATION_MS)) return fail();
      const items = new Set<string>();
      for (const g of q.goals) {
        const def = g && QUEST_ITEMS.find(item => item.id === g.itemId);
        if (!def || def.requiredLevel > level || items.has(g.itemId) ||
          !Number.isInteger(g.target) || g.target < 1 || (old || !('kind' in def && def.kind === 'tree') ? g.target !== QUEST_TIERS[q.tier].harvests : g.target > QUEST_TIERS[q.tier].harvests) ||
          !Number.isInteger(g.done) || g.done < 0 || g.done > g.target) return fail();
        items.add(g.itemId);
      }
    }
    const quests = new Quests(s.seed, level, context, false);
    quests.seed = s.seed; quests.nextId = s.nextId;
    quests.nextFreeChangeAt = legacy ? context.now : s.nextFreeChangeAt;
    quests.changedAt = legacy ? context.now : s.changedAt;
    quests.active = s.active.map(q => ({ ...copyQuest(q), startedAt: q.startedAt ?? context.now,
      expiresAt: q.expiresAt ?? context.now + QUEST_DURATION_MS }));
    // Repair known but unobtainable goals, including legacy 16-harvest fruit jobs.
    // Never mutate the input, wallet, or any other card's progress.
    for (let i = 0; i < quests.active.length; i++) {
      const q = quests.active[i];
      const impossible = !complete(q) && q.goals.some(g => {
        const def = QUEST_ITEMS.find(item => item.id === g.itemId)!;
        return (!FEATURES.animals && 'food' in def) || !context.assetIds.includes(g.itemId) || g.target > questCapacity(def, q.startedAt, q.expiresAt, context.epoch);
      });
      if (impossible) {
        if (Number.isSafeInteger(quests.nextId + 1)) {
          const replacement = quests.generate(level, context.now, q.id);
          if (replacement) quests.active[i] = replacement;
        }
      }
    }
    return quests;
  }
}
