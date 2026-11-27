import { STALLS, getStall, stallStats, MAX_STALL_LEVEL, STORAGE_PER_UPGRADE } from './data.ts';
import type { Inventory } from './inventory.ts';
import type { Wallet } from './wallet.ts';

export interface StallState {
  level: number;
  lots: number;
  /** Fraction of the next lot, in real elapsed milliseconds. No accrual while full. */
  recoveredMs: number;
  updatedAt: number;
}
export type MarketSnapshot = Record<string, StallState>;
type Result<T> = { ok: true; reward: T } | { ok: false; reason: string };
const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** Pure market state. Wallet/inventory belong to the existing FarmState. */
export class Market {
  private stalls = new Map<string, StallState>();

  constructor(epoch: number) {
    if (!Number.isSafeInteger(epoch)) throw new RangeError('Mốc chợ không hợp lệ.');
    for (const def of STALLS) this.stalls.set(def.id, { level: 1, lots: stallStats(1).capacity, recoveredMs: 0, updatedAt: epoch });
  }

  status(id: string, now: number): StallState {
    const state = this.stalls.get(id);
    if (!state || !Number.isSafeInteger(now)) throw new RangeError('Quầy hoặc thời gian không hợp lệ.');
    const result = { ...state }, stats = stallStats(state.level);
    // A backwards clock never grants recovery or rewinds the persisted checkpoint.
    if (now <= state.updatedAt) return result;
    const elapsed = Math.min(now - state.updatedAt, stats.capacity * stats.refillMs);
    const credit = state.recoveredMs + elapsed;
    result.lots = Math.min(stats.capacity, state.lots + Math.floor(credit / stats.refillMs));
    result.recoveredMs = result.lots === stats.capacity ? 0 : credit % stats.refillMs;
    result.updatedAt = now;
    return result;
  }

  sell(id: string, resource: string, all: boolean, now: number, wallet: Wallet, inventory: Inventory): Result<{ lots: number; diamonds: number; used: number }> {
    const def = getStall(id), offer = def?.offers.find(offer => offer.resource === resource);
    if (!offer || !Number.isSafeInteger(now) || typeof all !== 'boolean') return fail('Lô hàng hoặc thời gian không hợp lệ.');
    const state = this.status(id, now);
    if (now < state.updatedAt) return fail('Thời gian bán sớm hơn lần giao dịch trước.');
    const lots = Math.min(state.lots, Math.floor(inventory.get(resource) / offer.qty), all ? Number.MAX_SAFE_INTEGER : 1);
    if (!lots) return fail(state.lots ? 'Kho chưa đủ một lô hàng.' : 'Quầy hết sức mua, hãy đợi hồi thêm.');
    const diamonds = lots * (offer.diamonds + stallStats(state.level).bonus);
    if (!Number.isSafeInteger(wallet.get('diamonds') + diamonds)) return fail('Kim cương vượt giới hạn lưu trữ.');
    inventory.spend(resource, lots * offer.qty);
    wallet.add({ diamonds });
    state.lots -= lots;
    this.stalls.set(id, state);
    return { ok: true, reward: { lots, diamonds, used: lots * offer.qty } };
  }

  upgrade(id: string, now: number, wallet: Wallet, inventory: Inventory): Result<{ level: number }> {
    const def = getStall(id);
    if (!def || !Number.isSafeInteger(now)) return fail('Quầy hoặc thời gian không hợp lệ.');
    const state = this.status(id, now), stats = stallStats(state.level);
    if (now < state.updatedAt) return fail('Thời gian nâng cấp sớm hơn lần giao dịch trước.');
    if (state.level === MAX_STALL_LEVEL) return fail('Quầy đã đạt cấp tối đa.');
    if (!wallet.canAfford({ coins: stats.upgradeCoins })) return fail('Không đủ xu nâng cấp quầy.');
    if (inventory.get(def.upgradeResource) < stats.upgradeQty) return fail('Không đủ tài nguyên nâng cấp quầy.');
    if (def.offers.some(offer => !Number.isSafeInteger(inventory.capacity(offer.resource) + STORAGE_PER_UPGRADE))) return fail('Sức chứa kho vượt giới hạn lưu trữ.');
    wallet.spend({ coins: stats.upgradeCoins });
    inventory.spend(def.upgradeResource, stats.upgradeQty);
    for (const offer of def.offers) inventory.setCapacity(offer.resource, inventory.capacity(offer.resource) + STORAGE_PER_UPGRADE);
    // Preserve recovery fraction and current demand. Extra capacity fills over time.
    state.recoveredMs = Math.floor(state.recoveredMs * stallStats(state.level + 1).refillMs / stats.refillMs);
    state.level++;
    this.stalls.set(id, state);
    return { ok: true, reward: { level: state.level } };
  }

  exportState(): MarketSnapshot {
    return Object.fromEntries(Array.from(this.stalls, ([id, state]) => [id, { ...state }]));
  }

  debugFill(now: number): void {
    if (!Number.isSafeInteger(now) || [...this.stalls.values()].some(s => now < s.updatedAt)) {
      throw new RangeError('Đồng hồ chợ đang lùi hoặc không hợp lệ.');
    }
    for (const state of this.stalls.values()) {
      state.lots = stallStats(state.level).capacity;
      state.recoveredMs = 0; state.updatedAt = now;
    }
  }

  static importState(input: unknown, epoch: number, inventory: Inventory): Market {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('Dữ liệu chợ không hợp lệ.');
    const data = input as Record<string, any>, market = new Market(epoch);
    if (Object.keys(data).some(id => !getStall(id))) throw new RangeError('Danh sách quầy không hợp lệ.');
    for (const def of STALLS) {
      if (!Object.hasOwn(data, def.id)) continue; // Newly added stalls start at their defaults.
      const s = data[def.id];
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new RangeError('Dữ liệu quầy không hợp lệ.');
      const stats = stallStats(s.level);
      if (!Number.isSafeInteger(s.lots) || s.lots < 0 || s.lots > stats.capacity ||
        !Number.isSafeInteger(s.recoveredMs) || s.recoveredMs < 0 || s.recoveredMs >= stats.refillMs ||
        (s.lots === stats.capacity && s.recoveredMs !== 0) || !Number.isSafeInteger(s.updatedAt) || s.updatedAt < epoch) {
        throw new RangeError('Sức mua hoặc mốc hồi của quầy không hợp lệ.');
      }
      market.stalls.set(def.id, { level: s.level, lots: s.lots, recoveredMs: s.recoveredMs, updatedAt: s.updatedAt });
    }
    // Pre-T017 saves have no explicit limits for these resources. Match the
    // existing vegetable stall storage, which already includes past upgrades
    // (and any custom base capacity). Explicit saved limits remain authoritative.
    const capacities = inventory.exportState().capacities;
    const capacity = inventory.capacity(getStall('vuon_rau')!.upgradeResource);
    for (const resource of ['thao_moc', 'nam']) {
      if (market.stalls.get('vuon_rau')!.level > 1 && !Object.hasOwn(capacities, resource) && inventory.capacity(resource) !== capacity) inventory.setCapacity(resource, capacity);
    }
    return market;
  }
}
