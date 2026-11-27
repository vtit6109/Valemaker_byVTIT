import { DEFAULT_ASSET_IDS, animalFeatureReason, hasAnimalAssets, resourceAvailable } from './availability.ts';
import type { WildTreeRecord } from './wildTrees.ts';
import { WILD_TREE_LAYOUT_VERSION } from './wildTrees.ts';
import type { PerennialPlant } from './perennials.ts';
import { getAnimal } from '../animals/data.ts';
import { animalStatus, advanceAnimal } from '../animals/animals.ts';
import { Inventory } from '../economy/inventory.ts';
import type { InventoryState } from '../economy/inventory.ts';
import { Market } from '../economy/market.ts';
import type { MarketSnapshot } from '../economy/market.ts';
import { Guide } from '../quests/guide.ts';
import type { GuideSnapshot } from '../quests/guide.ts';
import { Quests } from '../quests/quests.ts';
import type { QuestSnapshot } from '../quests/quests.ts';
import { SPRINKLER_COST } from '../quests/data.ts';
import { buyExpansion } from '../progression/expansion.ts';
import { Wallet, assertAmount, CURRENCIES } from '../economy/wallet.ts';
import type { WalletState } from '../economy/wallet.ts';
import { itemCoins, itemProgress, levelFromXp, xpForLevel } from '../progression/levels.ts';
import { seasonAt } from '../progression/season.ts';
import { getCrop, getPerennial, getPlant } from './data.ts';
import { perennialGrowth, flowerWetMs, advanceFlower, waterFlower, harvestPerennial, seasonIndex } from './perennials.ts';
import { WATER_DURATION_MS, plant, water, advanceCrop, growthAt, harvest } from './crops.ts';
import type { CropTile } from './crops.ts';
import { getBuilding } from '../buildings/data.ts';
import { buildingKey, buildingStatus, importBuildings, validBuildingCell } from '../buildings/buildings.ts';
import type { BuildingState } from '../buildings/buildings.ts';
import { getProcessingBuilding } from '../processing/data.ts';
import { processingStatus, enqueueProcessing, collectProcessing, importProcessing, copyProcessing } from '../processing/processing.ts';
import type { ProcessingState } from '../processing/processing.ts';

/** Thu hoạch khi kho loại đó đầy bị chặn; còn chỗ một phần thì vẫn thu, phần dư mất (báo trong toast). */
export const FULL_STORAGE = 'Kho loại này đã đầy · bán bớt ở Chợ rồi thu (sản phẩm vẫn chờ tại chỗ).';

export type ActionResult<T> = { ok: true; reward: T } | { ok: false; reason: string };

// Vốn cho nông trại mới để vài phút đầu bớt chậm; import dùng số xu trong save.
const INITIAL_COINS = 450;

export interface HarvestReward {
  coins: number;
  xp: number;
  resource: { type: string; qty: number; lost: number };
  item: { cropId: string; gained: number; harvests: number; level: number; progress: number };
}

/** Snapshot v8 adds one-time wild tree layout and mature tree storage; v1–v7 remain readable. */
export interface FarmSnapshot {
  version: 8;
  wildTrees: WildTreeRecord[] | null;
  wildTreeLayoutVersion?: number;
  treeStorage: PerennialPlant[];
  epoch: number;
  wallet: WalletState;
  inventory: InventoryState;
  xp: number;
  /** Harvest count per crop type; levels are derived, never stored separately. */
  itemLevels: Record<string, number>;
  tiles: Record<string, CropTile>;
  market: MarketSnapshot;
  quests: QuestSnapshot;
  guide?: GuideSnapshot;
  gridWidth: number;
  buildings: BuildingState[];
  processing: ProcessingState[];
}

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const validTime = (now: number) => Number.isSafeInteger(now);
const validTile = (id: number) => Number.isSafeInteger(id) && id >= 0;
const copyTile = (tile: CropTile): CropTile => ({
  tilled: tile.tilled, crop: tile.crop ? { ...tile.crop } : null,
  ...(tile.animal ? { animal: { ...tile.animal } } : {}),
  ...(tile.perennial ? { perennial: { ...tile.perennial } } : {}),
  ...(tile.sprinkler ? { sprinkler: { ...tile.sprinkler } } : {}),
});

export class FarmState {
  private stateRevision = 0;
  treeStorageRevision = 0;
  /** Runtime invalidation only; never persisted. Includes public wallet/inventory mutations. */
  get revision(): number { return this.stateRevision + this.wallet.revision + this.inventory.revision + this.quests.revision + this.guide.revision; }
  readonly epoch: number;
  readonly wallet: Wallet;
  readonly inventory: Inventory;
  private market: Market;
  private quests: Quests;
  private guide = new Guide();
  private assetIds: readonly string[];
  private gridWidth = 0;
  private irrigation = new Map<number, number>();
  private totalXp = 0;
  private harvestCounts = new Map<string, number>();
  private tileStates = new Map<number, CropTile>();
  private buildingStates = new Map<string, BuildingState>();
  private wildTrees: WildTreeRecord[] | null = null;
  private wildTreeLayoutVersion = 0;
  private storedTrees: PerennialPlant[] = [];
  private processingStates = new Map<string, ProcessingState>();

  constructor(epoch: number, initialCoins = INITIAL_COINS, inventoryCapacity = 100, gridWidth = 0, assetIds: readonly string[] = DEFAULT_ASSET_IDS) {
    seasonAt(epoch, epoch); // Validate the caller-supplied epoch; never read a clock here.
    this.epoch = epoch;
    this.wallet = new Wallet({ coins: initialCoins });
    this.inventory = new Inventory(inventoryCapacity);
    this.market = new Market(epoch);
    this.assetIds = [...assetIds];
    this.quests = new Quests(epoch >>> 0, 1, { epoch, now: epoch, assetIds });
    this.setGridWidth(gridWidth);
  }

  get needsWildTrees(): boolean {
    return this.wildTrees === null || (this.wildTreeLayoutVersion < WILD_TREE_LAYOUT_VERSION &&
      this.wildTrees.every(t => !t.dug && this.tileStates.get(t.id)?.perennial?.lastHarvestedSeason === -1));
  }
  /** Only these untouched legacy occupants may be ignored while sampling a replacement. */
  wildTreeReplacementIds(): number[] { return this.needsWildTrees ? (this.wildTrees ?? []).map(t => t.id) : []; }
  wildTreeList(): WildTreeRecord[] | null { return this.wildTrees?.map(t => ({ ...t })) ?? null; }
  treeStorage(): PerennialPlant[] { return this.storedTrees.map(t => ({ ...t })); }
  treeBlocksAt(id: number): boolean { return !!this.tileStates.get(id)?.perennial?.mature; }
  isWildTree(id: number): boolean { return !!this.wildTrees?.some(t => t.id === id && !t.dug); }

  initializeWildTrees(layout: readonly WildTreeRecord[], now: number): void {
    if (!this.needsWildTrees) return;
    if (!validTime(now) || now < this.epoch) throw new RangeError('Mốc sinh cây không hợp lệ.');
    const ids = new Set<number>();
    for (const t of layout) {
      if (!validTile(t.id) || ids.has(t.id) || t.dug !== false || getPerennial(t.plantId)?.kind !== 'tree') throw new RangeError('Bố cục cây hoang không hợp lệ.');
      ids.add(t.id);
      validateWildTreeSite(t);
    }
    for (const id of this.wildTreeReplacementIds()) this.tileStates.delete(id);
    this.stateRevision++;
    this.wildTreeLayoutVersion = WILD_TREE_LAYOUT_VERSION;
    this.wildTrees = [];
    for (const t of layout) {
      if (this.tileStates.has(t.id)) continue;
      this.wildTrees.push({ ...t });
      this.tileStates.set(t.id, { tilled: false, crop: null, perennial: {
        plantId: t.plantId, mature: true, plantedAt: now, updatedAt: now,
        cycleStartedAt: now, wetUntil: now, wetMs: 0, lastHarvestedSeason: -1,
      } });
    }
  }

  digWildTree(id: number, now: number): ActionResult<{ plantId: string }> {
    const record = this.wildTrees?.find(t => t.id === id && !t.dug), plant = this.tileStates.get(id)?.perennial;
    if (!record || !plant) return fail('Ô này không có cây hoang.');
    const def = getPerennial(plant.plantId)!;
    if (this.level < def.requiredLevel) return fail(`Cần cấp ${def.requiredLevel}.`);
    if (!validTime(now) || now < plant.updatedAt) return fail('Thời gian đào không hợp lệ.');
    this.treeStorageRevision++;
    this.storedTrees.push({ ...plant });
    record.dug = true; this.tileStates.delete(id);
    this.stateRevision++;
    return { ok: true, reward: { plantId: plant.plantId } };
  }

  placeStoredTree(id: number, index: number, now: number): ActionResult<Record<string, never>> {
    const plant = this.storedTrees[index];
    if (!validTile(id) || !Number.isSafeInteger(index) || !plant || !validTime(now) || now < plant.updatedAt) return fail('Cây trong kho, ô hoặc thời gian không hợp lệ.');
    if (this.tileStates.has(id)) return fail('Cần một ô đất tự nhiên trống.');
    if (this.level < getPerennial(plant.plantId)!.requiredLevel) return fail('Chưa đủ cấp đặt cây.');
    this.tileStates.set(id, { tilled: false, crop: null, perennial: { ...plant } });
    this.treeStorageRevision++;
    this.storedTrees.splice(index, 1);
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  get xp(): number { return this.totalXp; }
  get level(): number { return levelFromXp(this.totalXp); }
  get itemLevels(): Record<string, number> { return Object.fromEntries(this.harvestCounts); }

  /** Explicit development operations; the UI adapter gates access to these methods. */
  debugSetLevel(level: number): void {
    const xp = xpForLevel(level);
    if (level < this.level) throw new RangeError('Chỉ tăng cấp để giữ nhiệm vụ đang mở hợp lệ.');
    if (xp > this.totalXp) { this.totalXp = xp; this.stateRevision++; }
  }

  debugCompleteQuests(): void { this.quests.debugComplete(); }
  debugFillMarket(now: number): void { this.market.debugFill(now); this.stateRevision++; }

  /** Caller first advances the shared clock enough to keep all timestamps >= epoch.
   * Trees mature for the current season; out-of-season fruit still waits for its season.
   * Reuse existing fields so the regular save validator/harvest path remains authoritative.
   */
  debugRipen(now: number): { ready: number; waitingTrees: number } {
    if (!validTime(now) || now < this.epoch) throw new RangeError('Mốc làm chín không hợp lệ.');
    let needed = this.epoch;
    for (const tile of this.tileStates.values()) {
      const state = tile.crop ?? tile.perennial ?? tile.animal;
      if (state && now < state.updatedAt) throw new RangeError('Đồng hồ chăm sóc đang lùi.');
      if (tile.crop) needed = Math.max(needed, this.epoch + getCrop(tile.crop.cropId)!.growthSeconds * 1000);
      if (tile.perennial) needed = Math.max(needed, this.epoch + getPerennial(tile.perennial.plantId)!.cycleSeconds * 1000);
      if (tile.animal) needed = Math.max(needed, this.epoch + getAnimal(tile.animal.animalId)!.cycleSeconds * 1000);
    }
    for (const state of this.buildingStates.values()) {
      needed = Math.max(needed, state.cycleStartedAt, this.epoch + getBuilding(state.item)!.cycleSeconds * 1000);
    }
    if (now < needed) throw new RangeError('Hãy tua thời gian đủ một chu kỳ trước khi làm chín.');
    let ready = 0, waitingTrees = 0;
    for (const [id, tile] of this.tileStates) {
      if (tile.crop) {
        const duration = getCrop(tile.crop.cropId)!.growthSeconds * 1000;
        tile.crop.plantedAt = Math.min(tile.crop.plantedAt, now - duration);
        tile.crop.updatedAt = now; tile.crop.growthMs = duration;
        tile.crop.wetUntil = Math.max(now, tile.crop.wetUntil);
        ready++;
      } else if (tile.animal) {
        advanceAnimal(tile.animal, now);
        const duration = getAnimal(tile.animal.animalId)!.cycleSeconds * 1000;
        tile.animal.boughtAt = Math.min(tile.animal.boughtAt, now - duration);
        tile.animal.productionMs = duration;
        ready++;
      } else if (tile.perennial) {
        const p = tile.perennial, def = getPerennial(p.plantId)!;
        if (def.kind === 'flower') {
          advanceFlower(p, now, this.wetSince(id, now));
          p.cycleStartedAt = now - def.cycleSeconds * 1000;
          p.plantedAt = Math.min(p.plantedAt, p.cycleStartedAt);
        } else {
          p.plantedAt = this.epoch; p.cycleStartedAt = p.plantedAt;
          p.updatedAt = now; p.wetUntil = now; p.lastHarvestedSeason = -1;
        }
        if (this.growthAt(id, now) >= 1) ready++; else waitingTrees++;
      }
    }
    for (const state of this.buildingStates.values()) {
      state.cycleStartedAt = now - getBuilding(state.item)!.cycleSeconds * 1000;
      ready++;
    }
    if (ready || waitingTrees) this.stateRevision++;
    return { ready, waitingTrees };
  }

  buildingList(): BuildingState[] { return Array.from(this.buildingStates.values(), state => ({ ...state })); }

  buildingStatus(c: number, r: number, now: number) {
    const state = this.buildingStates.get(buildingKey(c, r));
    return state ? buildingStatus(state, now) : null;
  }

  processingList(): ProcessingState[] { return Array.from(this.processingStates.values(), copyProcessing); }

  processingStatus(c: number, r: number, now: number) {
    const state = this.processingStates.get(buildingKey(c, r));
    return state ? processingStatus(state, now) : null;
  }

  enqueueProcessing(c: number, r: number, recipe: string, count: number, now: number) {
    const reason = this.featureReason(recipe);
    if (reason) return fail(reason);
    const state = this.processingStates.get(buildingKey(c, r));
    const result = state ? enqueueProcessing(state, recipe, count, now, this.inventory) : fail('Không có công trình chế biến.');
    if (result.ok) this.stateRevision++;
    return result;
  }

  collectProcessing(c: number, r: number, now: number) {
    const state = this.processingStates.get(buildingKey(c, r));
    if (!state) return fail('Không có công trình chế biến.');
    const result = collectProcessing(state, now, this.inventory, this.totalXp);
    if (result.ok) { this.totalXp += result.reward.xp; this.stateRevision++; }
    return result;
  }

  /** Geometry/footprint validation belongs to Occupancy, before committing this purchase. */
  canBuyBuilding(item: string, c: number, r: number, now: number): true | string {
    const def = getBuilding(item) ?? getProcessingBuilding(item);
    if (!def) return 'Không tìm thấy công trình.';
    const reason = this.featureReason(item);
    if (reason) return reason;
    if (!validBuildingCell(c, r) || !validTime(now) || now < this.epoch) return 'Ô hoặc thời gian đặt không hợp lệ.';
    if (this.buildingStates.has(buildingKey(c, r)) || this.processingStates.has(buildingKey(c, r))) return 'Chỗ này đã có công trình.';
    if (this.level < def.requiredLevel) return `Cần cấp nông trại ${def.requiredLevel}.`;
    let count = 0;
    for (const state of this.buildingStates.values()) if (state.item === item) count++;
    const limit = getBuilding(item)?.limit;
    if (limit !== undefined && count >= limit) return `Tối đa ${limit} ${def.name}.`;
    if (!this.wallet.canAfford(def.cost)) return 'Không đủ tiền mua công trình.';
    return true;
  }

  buyBuilding(item: string, c: number, r: number, now: number): ActionResult<Record<string, never>> {
    const allowed = this.canBuyBuilding(item, c, r, now);
    if (allowed !== true) return fail(allowed);
    this.wallet.spend((getBuilding(item) ?? getProcessingBuilding(item))!.cost);
    if (getProcessingBuilding(item)) this.processingStates.set(buildingKey(c, r), { item, c, r, placedAt: now, updatedAt: now, queue: [] });
    else this.buildingStates.set(buildingKey(c, r), { item, c, r, cycleStartedAt: now });
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  /** No refund or harvest reward when dismantling. */
  removeBuilding(c: number, r: number): boolean {
    const removed = this.buildingStates.delete(buildingKey(c, r)) || this.processingStates.delete(buildingKey(c, r));
    if (removed) this.stateRevision++;
    return removed;
  }

  harvestBuilding(c: number, r: number, now: number) {
    const state = this.buildingStates.get(buildingKey(c, r));
    if (!validBuildingCell(c, r) || !validTime(now) || !state) return fail('Ô này không có công trình để thu.');
    if (now < state.cycleStartedAt) return fail('Thời gian thu sớm hơn chu kỳ hiện tại.');
    if (!buildingStatus(state, now).ready) return fail('Công trình chưa có sản phẩm.');
    const { money, xp, resource } = getBuilding(state.item)!.reward;
    if (resource && resource.qty > 0 && this.inventory.get(resource.type) >= this.inventory.capacity(resource.type)) return fail(FULL_STORAGE);
    if (![this.totalXp + xp, ...CURRENCIES.map(key => this.wallet.get(key) + (money[key] ?? 0))].every(Number.isSafeInteger)) {
      return fail('Phần thưởng vượt giới hạn lưu trữ.');
    }
    this.wallet.add(money);
    this.totalXp += xp;
    const received = resource ? this.inventory.add(resource.type, resource.qty) : 0;
    state.cycleStartedAt = now;
    this.stateRevision++;
    return { ok: true as const, reward: { money: { ...money }, xp,
      resource: resource ? { type: resource.type, qty: received, lost: resource.qty - received } : null } };
  }

  guideCurrent() { return this.guide.current(); }
  recordGuide(event: { type: string; id?: number; item?: string }) { this.guide.record(event); }
  claimGuide() {
    const current = this.guide.current();
    if (!current?.complete) return fail('Bước này chưa hoàn thành.');
    const reward: { coins?: number; medals?: number; diamonds?: number; xp?: number } = current.reward;
    if (![this.totalXp + (reward.xp ?? 0), ...CURRENCIES.map(key => this.wallet.get(key) + (reward[key] ?? 0))].every(Number.isSafeInteger)) return fail('Phần thưởng vượt giới hạn lưu trữ.');
    this.guide.claim(); this.wallet.add({ coins: reward.coins ?? 0, medals: reward.medals ?? 0, diamonds: reward.diamonds ?? 0 });
    this.totalXp += reward.xp ?? 0; this.stateRevision++;
    return { ok: true as const, reward };
  }
  questList() { return this.quests.list(); }
  refreshQuests(now: number): void { this.quests.refresh(this.level, now); }
  featureReason(id: string): string | null { return animalFeatureReason(id, this.assetIds); }
  animalResourceAvailable(resource: string): boolean { return resourceAvailable(resource, this.assetIds); }
  get canFeed(): boolean { return hasAnimalAssets(this.assetIds); }
  questChangePrice(id: number, now: number) { return this.quests.changePrice(id, now); }
  changeQuest(id: number, now: number): ActionResult<{ coins: number }> {
    const price = this.questChangePrice(id, now);
    if (!price) return fail('Nhiệm vụ đã thay hoặc thời gian đổi không hợp lệ.');
    if (!this.wallet.canAfford({ coins: price.coins })) return fail('Không đủ xu đổi nhiệm vụ.');
    if (!this.quests.change(id, this.level, now)) return fail('Không thể đổi nhiệm vụ.');
    this.wallet.spend({ coins: price.coins });
    this.stateRevision++;
    return { ok: true, reward: { coins: price.coins } };
  }

  claimQuest(id: number, now = this.epoch): ActionResult<{ medals: number; xp: number }> {
    const reward = this.quests.rewardFor(id);
    if (!reward) return fail('Nhiệm vụ chưa hoàn thành hoặc đã nhận thưởng.');
    if (![this.wallet.get('medals') + reward.medals, this.totalXp + reward.xp].every(Number.isSafeInteger)) return fail('Phần thưởng vượt giới hạn lưu trữ.');
    if (!this.quests.claim(id, levelFromXp(this.totalXp + reward.xp), now)) return fail('Mã nhiệm vụ vượt giới hạn lưu trữ.');
    this.wallet.add({ medals: reward.medals });
    this.totalXp += reward.xp;
    this.stateRevision++;
    return { ok: true, reward: { medals: reward.medals, xp: reward.xp } };
  }

  /** Width belongs to the world adapter; 0 supports old pure snapshots without a grid. */
  setGridWidth(width: number): void {
    if (!Number.isSafeInteger(width) || width < 0 ||
      (width !== this.gridWidth && this.irrigation.size)) throw new RangeError('Chiều rộng lưới tưới không hợp lệ.');
    if (this.gridWidth !== width) this.stateRevision++;
    this.gridWidth = width;
  }

  private sprinklerCells(id: number): number[] {
    const cells: number[] = [], col = id % this.gridWidth, row = Math.floor(id / this.gridWidth);
    for (let dr = -1; dr <= 1; dr++) {
      const r = row + dr;
      if (!Number.isSafeInteger(r) || r < 0) continue;
      for (let dc = -1; dc <= 1; dc++) {
        const c = col + dc;
        if (!Number.isSafeInteger(c) || c < 0 || c >= this.gridWidth) continue;
        const cell = r * this.gridWidth + c;
        if (validTile(cell)) cells.push(cell);
      }
    }
    return cells;
  }

  private rebuildIrrigation(): void {
    this.irrigation.clear();
    for (const [id, tile] of this.tileStates) if (tile.sprinkler) {
      for (const cell of this.sprinklerCells(id)) {
        this.irrigation.set(cell, Math.min(this.irrigation.get(cell) ?? Infinity, tile.sprinkler.placedAt));
      }
    }
  }

  private wetSince(id: number, now: number): number { return this.irrigation.get(id) ?? now; }

  isWetAt(id: number, now: number): boolean {
    if (!validTile(id) || !validTime(now)) return false;
    const since = this.irrigation.get(id);
    if (since !== undefined && since <= now) return true;
    const plant = this.tileStates.get(id)?.crop ?? this.tileStates.get(id)?.perennial;
    return !!plant && now >= plant.updatedAt && now < plant.wetUntil;
  }

  placeSprinklerAt(id: number, now: number): ActionResult<Record<string, never>> {
    if (!validTile(id) || !validTime(now) || now < this.epoch || !this.gridWidth) return fail('Ô đất, lưới tưới hoặc thời gian không hợp lệ.');
    const tile = this.tileStates.get(id);
    if (tile?.crop || tile?.perennial || tile?.animal || tile?.sprinkler) return fail('Vòi tưới cần một ô trống.');
    for (const cell of this.sprinklerCells(id)) {
      const nearby = this.tileStates.get(cell), plant = nearby?.crop ?? nearby?.perennial;
      if (plant && now < plant.updatedAt) return fail('Thời gian đặt vòi sớm hơn lần chăm sóc trước.');
    }
    if (!this.wallet.canAfford({ medals: SPRINKLER_COST })) return fail('Cần 2 huy chương để đặt vòi tưới.');
    this.wallet.spend({ medals: SPRINKLER_COST });
    this.tileStates.set(id, { tilled: false, crop: null, sprinkler: { placedAt: now } });
    this.rebuildIrrigation();
    this.recordGuide({ type: 'sprinkler', id });
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  marketStatus(id: string, now: number) { return this.market.status(id, now); }

  sellAtMarket(id: string, resource: string, all: boolean, now: number) {
    const reason = this.featureReason(id);
    if (reason) return fail(reason);
    const result = this.market.sell(id, resource, all, now, this.wallet, this.inventory);
    if (result.ok && id === 'vuon_rau' && resource === 'rau') this.recordGuide({ type: 'sell' });
    return result;
  }

  upgradeStall(id: string, now: number) {
    const reason = this.featureReason(id);
    if (reason) return fail(reason);
    // Đồng cỏ also needs feathers for upgrades, even if only cows get models.
    if (id === 'dong_co' && !resourceAvailable('long_vu', this.assetIds)) return fail('Sắp có · chờ vật nuôi cung cấp lông vũ');
    return this.market.upgrade(id, now, this.wallet, this.inventory);
  }

  /** World adapter applies the returned threshold through tiles.setUnlock. */
  buyExpansion(unlock: number, zones: readonly number[]) {
    const result = buyExpansion(unlock, zones, this.level, this.wallet);
    if (result.ok && result.reward.number >= 2) this.recordGuide({ type: 'expansion' });
    return result;
  }

  /** IDs only; rendering reads copies with getTile(), never mutable logic state. */
  tileIds(): IterableIterator<number> { return this.tileStates.keys(); }

  /** Terrain destruction removes the tile without granting harvest rewards. */
  removeTile(id: number, now?: number): boolean {
    if (!validTile(id) || this.isWildTree(id)) return false;
    const sprinkler = this.tileStates.get(id)?.sprinkler;
    if (sprinkler) {
      if (now === undefined || !validTime(now) || now < sprinkler.placedAt) return false;
      const cells = this.sprinklerCells(id);
      for (const cell of cells) {
        const tile = this.tileStates.get(cell), plant = tile?.crop ?? tile?.perennial;
        if (plant && now < plant.updatedAt) return false;
      }
      for (const cell of cells) {
        const tile = this.tileStates.get(cell), wetSince = this.wetSince(cell, now);
        if (tile?.crop) advanceCrop(tile, now, wetSince);
        else if (tile?.perennial && getPerennial(tile.perennial.plantId)!.kind === 'flower') advanceFlower(tile.perennial, now, wetSince);
      }
      this.tileStates.delete(id);
      this.stateRevision++;
      this.rebuildIrrigation();
      return true;
    }
    const removed = this.tileStates.delete(id);
    if (removed) this.stateRevision++;
    return removed;
  }

  getTile(id: number): CropTile {
    if (!validTile(id)) throw new RangeError('Chỉ số ô không hợp lệ.');
    return copyTile(this.tileStates.get(id) ?? { tilled: false, crop: null });
  }

  /** Adapter for hoeing by the future game integration. Occupied tiles cannot be changed. */
  setTilled(id: number, tilled = true): boolean {
    if (!validTile(id) || typeof tilled !== 'boolean' || (this.tileStates.get(id)?.crop || this.tileStates.get(id)?.perennial || this.tileStates.get(id)?.animal || this.tileStates.get(id)?.sprinkler)) return false;
    if (tilled === !!this.tileStates.get(id)?.tilled) return true;
    this.stateRevision++;
    if (tilled) this.tileStates.set(id, { tilled: true, crop: null });
    else this.tileStates.delete(id);
    return true;
  }

  plantAt(id: number, cropId: string, now: number): ActionResult<Record<string, never>> {
    if (!validTile(id) || !validTime(now)) return fail('Ô đất hoặc thời gian không hợp lệ.');
    const definition = getPlant(cropId);
    if (!definition) return fail('Không tìm thấy loại hạt giống.');
    const tile = this.tileStates.get(id);
    if (tile?.crop || tile?.perennial || tile?.animal || tile?.sprinkler) return fail('Ô đất đã có cây, vật nuôi hoặc vòi tưới.');
    if (!('kind' in definition) && !tile?.tilled) return fail('Cần cuốc đất trước khi gieo hạt.');
    if (this.level < definition.requiredLevel) return fail(`Cần cấp nông trại ${definition.requiredLevel}.`);
    if (!('kind' in definition) && !definition.seasons.includes(seasonAt(now, this.epoch).season)) return fail('Không thể gieo loại cây này trong mùa hiện tại.');
    if (!this.wallet.canAfford({ coins: definition.seedCost })) return fail('Không đủ xu mua hạt giống.');
    if ('kind' in definition) {
      this.tileStates.set(id, { tilled: false, crop: null, perennial: {
        plantId: cropId, plantedAt: now, updatedAt: now, cycleStartedAt: now,
        wetUntil: now, wetMs: 0, lastHarvestedSeason: -1,
      } });
    } else plant(tile!, cropId, now);
    this.wallet.spend({ coins: definition.seedCost });
    this.recordGuide({ type: 'plant', id, item: cropId });
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  buyAnimalAt(id: number, animalId: string, now: number): ActionResult<Record<string, never>> {
    if (!validTile(id) || !validTime(now)) return fail('Ô đất hoặc thời gian không hợp lệ.');
    const def = getAnimal(animalId);
    if (!def) return fail('Không tìm thấy loài vật nuôi.');
    const tile = this.tileStates.get(id);
    if (tile?.crop || tile?.perennial || tile?.animal || tile?.sprinkler) return fail('Ô đã có cây, vật nuôi hoặc vòi tưới.');
    if (this.level < def.requiredLevel) return fail(`Cần cấp nông trại ${def.requiredLevel}.`);
    if (!this.wallet.canAfford({ coins: def.cost })) return fail('Không đủ xu mua vật nuôi.');
    this.tileStates.set(id, { tilled: false, crop: null, animal: {
      animalId, boughtAt: now, updatedAt: now, feedMs: 0, productionMs: 0,
    } });
    this.wallet.spend({ coins: def.cost });
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  /** Chỉ đọc, dùng cùng kiểm tra với feedAt cho nút hành động theo ngữ cảnh. */
  canFeedAt(id: number, now: number): boolean {
    return this.feedPlan(id, now).ok;
  }

  private feedPlan(id: number, now: number): ActionResult<{ used: number; food: string; unitMs: number }> {
    if (!validTile(id) || !validTime(now)) return fail('Ô đất hoặc thời gian không hợp lệ.');
    const animal = this.tileStates.get(id)?.animal;
    if (!animal) return fail('Ô này không có vật nuôi.');
    if (now < animal.updatedAt) return fail('Thời gian cho ăn sớm hơn lần chăm sóc trước.');
    const def = getAnimal(animal.animalId)!;
    const status = animalStatus(animal, now), unitMs = def.feedSeconds * 1000;
    const room = Math.floor((unitMs * def.feedCapacity - status.feedMs) / unitMs);
    if (!room) return fail('Thanh thức ăn chưa đủ chỗ cho một phần nữa.');
    const used = Math.min(room, this.inventory.get(def.food));
    if (!used) return fail('Kho không có thức ăn phù hợp cho vật nuôi này.');
    return { ok: true, reward: { used, food: def.food, unitMs } };
  }

  feedAt(id: number, now: number): ActionResult<{ used: number; food: string }> {
    const plan = this.feedPlan(id, now);
    if (!plan.ok) return plan;
    const { used, food, unitMs } = plan.reward;
    const animal = this.tileStates.get(id)!.animal!;
    advanceAnimal(animal, now);
    this.inventory.spend(food, used);
    animal.feedMs += used * unitMs;
    this.stateRevision++;
    return { ok: true, reward: { used, food } };
  }

  waterAt(id: number, now: number): ActionResult<Record<string, never>> {
    if (!validTile(id) || !validTime(now)) return fail('Ô đất hoặc thời gian không hợp lệ.');
    const tile = this.tileStates.get(id);
    if (tile?.perennial) {
      if (getPerennial(tile.perennial.plantId)!.kind === 'tree') return fail('Cây ăn quả ra vụ theo mùa, không cần tưới.');
      if (!waterFlower(tile.perennial, now, this.wetSince(id, now))) return fail('Thời gian tưới sớm hơn lần chăm sóc trước.');
      this.stateRevision++;
      return { ok: true, reward: {} };
    }
    if (!tile?.crop) return fail('Ô đất chưa có cây để tưới.');
    if (!water(tile, now, this.wetSince(id, now))) return fail('Thời gian tưới sớm hơn lần chăm sóc trước.');
    this.recordGuide({ type: 'water', id });
    this.stateRevision++;
    return { ok: true, reward: {} };
  }

  /** Rain is a watering pulse for all current crops; call again while rain continues. */
  waterAll(now: number): ActionResult<{ watered: number }> {
    if (!validTime(now)) return fail('Thời gian không hợp lệ.');
    for (const tile of this.tileStates.values()) {
      if ((tile.crop && now < tile.crop.updatedAt) ||
        (tile.perennial && getPerennial(tile.perennial.plantId)!.kind === 'flower' && now < tile.perennial.updatedAt)) return fail('Thời gian tưới sớm hơn lần chăm sóc trước.');
    }
    let watered = 0;
    for (const [id, tile] of this.tileStates) {
      if (tile.perennial ? waterFlower(tile.perennial, now, this.wetSince(id, now)) : water(tile, now, this.wetSince(id, now))) watered++;
    }
    if (watered) this.stateRevision++;
    return { ok: true, reward: { watered } };
  }

  growthAt(id: number, now: number): number {
    if (!validTime(now)) throw new RangeError('Mốc thời gian không hợp lệ.');
    if (!validTile(id)) throw new RangeError('Chỉ số ô không hợp lệ.');
    const tile = this.tileStates.get(id);
    if (!tile) return 0;
    return tile.animal ? animalStatus(tile.animal, now).progress : tile.perennial ? perennialGrowth(tile.perennial, now, this.epoch) : growthAt(tile, now, this.wetSince(id, now));
  }

  harvestAt(id: number, now: number): ActionResult<HarvestReward> {
    if (!validTile(id) || !validTime(now)) return fail('Ô đất hoặc thời gian không hợp lệ.');
    const tile = this.tileStates.get(id);
    const plantState = tile?.crop ?? tile?.perennial ?? tile?.animal;
    if (!tile || !plantState) return fail('Ô này chưa có cây hoặc vật nuôi để thu hoạch.');
    if (now < plantState.updatedAt) return fail('Thời gian thu hoạch sớm hơn lần chăm sóc trước.');
    if (this.growthAt(id, now) < 1) return fail(tile.animal ? 'Vật nuôi chưa có sản phẩm; cần đủ thời gian có thức ăn.' : 'Cây chưa chín hoặc chưa đến mùa có quả.');
    const cropId = tile.animal?.animalId ?? tile.perennial?.plantId ?? tile.crop!.cropId;
    const definition = (tile.animal ? getAnimal(cropId) : getPlant(cropId))!;
    if (tile.perennial?.mature && this.level < definition.requiredLevel) return fail(`Cần cấp ${definition.requiredLevel}.`);
    const base = definition.reward;
    // Kho loại này đã đầy: giữ cây/vật nuôi chờ trên ô, không thu rồi bỏ mất sản phẩm (như máy chế biến).
    if (base.resource.qty > 0 && this.inventory.get(base.resource.type) >= this.inventory.capacity(base.resource.type)) return fail(FULL_STORAGE);
    const count = this.harvestCounts.get(cropId) ?? 0;
    // Use the item level BEFORE this harvest; a newly reached level benefits the next one.
    // Flowers: +0..100% coins from the wet fraction of this cycle, after item-level coins; round down.
    const wetRatio = tile.perennial && 'kind' in definition && definition.kind === 'flower'
      ? flowerWetMs(tile.perennial, now, this.wetSince(id, now)) / (definition.cycleSeconds * 1000) : 0;
    const coins = Math.floor(itemCoins(base.coins, count) * (1 + wetRatio));
    if (![this.wallet.get('coins') + coins, this.totalXp + base.xp, count + 1].every(Number.isSafeInteger)) {
      return fail('Phần thưởng vượt giới hạn lưu trữ.');
    }
    if (tile.animal) {
      advanceAnimal(tile.animal, now);
      tile.animal.productionMs = 0;
    } else if (tile.perennial) harvestPerennial(tile.perennial, now, this.epoch);
    else {
      harvest(tile, now, this.wetSince(id, now));
      this.tileStates.delete(id);
    }
    this.wallet.add({ coins });
    this.totalXp += base.xp;
    this.harvestCounts.set(cropId, count + 1);
    this.quests.recordHarvest(cropId, now);
    this.recordGuide({ type: 'harvest', id, item: cropId });
    const received = this.inventory.add(base.resource.type, base.resource.qty);
    this.stateRevision++;
    return {
      ok: true,
      reward: {
        coins, xp: base.xp,
        resource: { type: base.resource.type, qty: received, lost: base.resource.qty - received },
        item: { cropId, gained: 1, ...itemProgress(count + 1) },
      },
    };
  }

  exportState(): FarmSnapshot {
    return {
      version: 8, wildTrees: this.wildTreeList(), treeStorage: this.treeStorage(), epoch: this.epoch, wallet: this.wallet.exportState(),
      ...(this.wildTreeLayoutVersion ? { wildTreeLayoutVersion: this.wildTreeLayoutVersion } : {}),
      inventory: this.inventory.exportState(), xp: this.totalXp,
      itemLevels: this.itemLevels,
      tiles: Object.fromEntries(Array.from(this.tileStates, ([id, tile]) => [id, copyTile(tile)])),
      market: this.market.exportState(),
      quests: this.quests.exportState(), guide: this.guide.exportState(), gridWidth: this.gridWidth,
      buildings: this.buildingList(), processing: this.processingList(),
    };
  }

  /** Reject invalid/unknown snapshots explicitly; never silently reset a player's farm. */
  static importState(input: unknown, options: { now?: number; assetIds?: readonly string[] } = {}): FarmState {
    const data = record(input);
    if (data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== 4 && data.version !== 5 && data.version !== 6 && data.version !== 7 && data.version !== 8) throw new RangeError('Phiên bản dữ liệu nông trại không được hỗ trợ.');
    const inventory = record(data.inventory);
    const farm = new FarmState(timestamp(data.epoch), 0, amount(inventory.defaultCapacity), 0, options.assetIds);
    const wallet = record(data.wallet);
    farm.wallet.add({ coins: amount(wallet.coins), diamonds: amount(wallet.diamonds), medals: amount(wallet.medals) });
    farm.totalXp = amount(data.xp);
    if (data.guide !== undefined) farm.guide = Guide.importState(data.guide);
    const context = { epoch: farm.epoch, now: Math.max(options.now ?? farm.epoch, farm.epoch), assetIds: farm.assetIds };
    if (!validTime(context.now)) throw new RangeError('Mốc nhiệm vụ không hợp lệ.');
    if (data.version >= 5) {
      farm.setGridWidth(amount(data.gridWidth));
      farm.quests = Quests.importState(data.quests, farm.level, context);
    } else farm.quests = new Quests(farm.epoch >>> 0, farm.level, context);
    if (data.version >= 6) farm.buildingStates = importBuildings(data.buildings, farm.epoch);
    if (data.version >= 7) farm.processingStates = importProcessing(data.processing, farm.epoch);
    for (const key of farm.processingStates.keys()) if (farm.buildingStates.has(key)) throw new RangeError('Công trình trùng ô.');
    // Populate through validated APIs, preserving custom limits.
    for (const [type, capacity] of Object.entries(record(inventory.capacities))) farm.inventory.setCapacity(type, amount(capacity));
    if (data.version >= 4) farm.market = Market.importState(data.market, farm.epoch, farm.inventory);
    for (const [type, qty] of Object.entries(record(inventory.resources))) {
      const wanted = amount(qty);
      if (farm.inventory.add(type, wanted) !== wanted) throw new RangeError('Tài nguyên vượt sức chứa kho.');
      // Preserve explicit zero entries from older saves on round-trip.
      if (wanted === 0) farm.inventory.spend(type, 0);
    }
    for (const [cropId, count] of Object.entries(record(data.itemLevels))) {
      if (!(getPlant(cropId) || (data.version >= 3 && getAnimal(cropId))) || (data.version === 1 && !getCrop(cropId))) throw new RangeError('Loại cây trong tiến độ vật phẩm không hợp lệ.');
      farm.harvestCounts.set(cropId, amount(count));
    }
    for (const [key, value] of Object.entries(record(data.tiles))) {
      const id = Number(key);
      if (!validTile(id) || String(id) !== key) throw new RangeError('Chỉ số ô không hợp lệ.');
      const tile = record(value);
      if (typeof tile.tilled !== 'boolean') throw new RangeError('Trạng thái đất không hợp lệ.');
      const restored: CropTile = { tilled: tile.tilled, crop: null };
      if (tile.sprinkler !== undefined) {
        if (data.version < 5 || !farm.gridWidth || tile.tilled || tile.crop !== null || tile.perennial !== undefined || tile.animal !== undefined) throw new RangeError('Ô vòi tưới không hợp lệ.');
        const placedAt = timestamp(record(tile.sprinkler).placedAt);
        if (placedAt < farm.epoch) throw new RangeError('Mốc đặt vòi tưới không hợp lệ.');
        restored.sprinkler = { placedAt };
      }
      if (tile.crop !== null) {
        const crop = record(tile.crop);
        const definition = typeof crop.cropId === 'string' ? getCrop(crop.cropId) : undefined;
        if (!definition || !tile.tilled) throw new RangeError('Cây trên ô đất không hợp lệ.');
        const plantedAt = timestamp(crop.plantedAt), updatedAt = timestamp(crop.updatedAt);
        const wetUntil = timestamp(crop.wetUntil), growthMs = amount(crop.growthMs);
        // Pre-T-022 Bí đỏ could checkpoint up to its old 120-minute duration.
        // Preserve that valid progress verbatim; growthAt caps the new ratio at 1.
        const maxGrowthMs = Math.max(definition.growthSeconds * 1000, definition.id === 'bi_do' ? 120 * 60_000 : 0);
        if (updatedAt < plantedAt || wetUntil < updatedAt || wetUntil > updatedAt + WATER_DURATION_MS ||
          growthMs > maxGrowthMs || growthMs > 2 * (updatedAt - plantedAt)) {
          throw new RangeError('Tiến độ cây hoặc mốc tưới không hợp lệ.');
        }
        restored.crop = { cropId: definition.id, plantedAt, updatedAt, wetUntil, growthMs };
      }
      if (tile.perennial !== undefined) {
        if (data.version === 1 || tile.crop !== null || tile.tilled || tile.animal !== undefined) throw new RangeError('Ô cây lâu năm không hợp lệ.');
        restored.perennial = importPerennial(tile.perennial, farm.epoch, Number(data.version));
      }
      if (tile.animal !== undefined) {
        if (data.version < 3 || tile.crop !== null || tile.tilled || tile.perennial !== undefined) throw new RangeError('Ô vật nuôi không hợp lệ.');
        const a = record(tile.animal);
        const def = typeof a.animalId === 'string' ? getAnimal(a.animalId) : undefined;
        if (!def) throw new RangeError('Loài vật nuôi không hợp lệ.');
        const boughtAt = timestamp(a.boughtAt), updatedAt = timestamp(a.updatedAt);
        const feedMs = amount(a.feedMs), productionMs = amount(a.productionMs);
        const cycleMs = def.cycleSeconds * 1000;
        if (updatedAt < boughtAt || productionMs > cycleMs || productionMs > updatedAt - boughtAt || feedMs > def.feedSeconds * 1000 * def.feedCapacity) {
          throw new RangeError('Thức ăn hoặc chu kỳ vật nuôi không hợp lệ.');
        }
        restored.animal = { animalId: def.id, boughtAt, updatedAt, feedMs, productionMs };
      }
      farm.tileStates.set(id, restored);
    }
    if (data.version >= 8) {
      if (data.wildTreeLayoutVersion !== undefined) {
        const version = amount(data.wildTreeLayoutVersion);
        if (version < 1 || version > WILD_TREE_LAYOUT_VERSION || !Array.isArray(data.wildTrees)) throw new RangeError('Phiên bản bố cục cây hoang không hợp lệ.');
        farm.wildTreeLayoutVersion = version;
      }
      if (data.wildTrees !== null && !Array.isArray(data.wildTrees)) throw new RangeError('Danh sách cây hoang không hợp lệ.');
      if (!Array.isArray(data.treeStorage)) throw new RangeError('Kho cây không hợp lệ.');
      farm.storedTrees = data.treeStorage.map(value => {
        const p = importPerennial(value, farm.epoch, 8);
        if (!p.mature) throw new RangeError('Kho chỉ nhận cây hoang trưởng thành.');
        return p;
      });
      if (Array.isArray(data.wildTrees)) {
        const seen = new Set<number>();
        farm.wildTrees = data.wildTrees.map(value => {
          const t = record(value), id = amount(t.id), plantId = String(t.plantId);
          if (seen.has(id) || typeof t.dug !== 'boolean' || getPerennial(plantId)?.kind !== 'tree') throw new RangeError('Cây hoang không hợp lệ.');
          seen.add(id);
          const p = farm.tileStates.get(id)?.perennial;
          if (!t.dug && (!p?.mature || p.plantId !== plantId)) throw new RangeError('Cây hoang thiếu trạng thái.');
          return { id, plantId, dug: t.dug, ...validateWildTreeSite(t) };
        });
      }
    }
    farm.rebuildIrrigation();
    return farm;
  }
}

function validateWildTreeSite(t: { cluster?: unknown; waterYaw?: unknown }): { cluster?: number; waterYaw?: number } {
  if (t.cluster !== undefined && (typeof t.cluster !== 'number' || !validTile(t.cluster))) throw new RangeError('Cụm cây hoang không hợp lệ.');
  if (t.waterYaw !== undefined && (typeof t.waterYaw !== 'number' || !Number.isFinite(t.waterYaw) || Math.abs(t.waterYaw) > Math.PI)) throw new RangeError('Hướng bờ nước không hợp lệ.');
  return { ...(t.cluster !== undefined ? { cluster: t.cluster as number } : {}), ...(t.waterYaw !== undefined ? { waterYaw: t.waterYaw as number } : {}) };
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('Dữ liệu nông trại không hợp lệ.');
  return value as Record<string, unknown>;
}
function amount(value: unknown): number {
  if (typeof value !== 'number') throw new RangeError('Số lượng không hợp lệ.');
  assertAmount(value);
  return value;
}
function timestamp(value: unknown): number {
  if (typeof value !== 'number' || !validTime(value)) throw new RangeError('Mốc thời gian không hợp lệ.');
  return value;
}

function importPerennial(input: unknown, epoch: number, version: number): PerennialPlant {
  const p = record(input);
  const def = typeof p.plantId === 'string' ? getPerennial(p.plantId) : undefined;
  if (!def) throw new RangeError('Loại cây lâu năm không hợp lệ.');
  const plantedAt = timestamp(p.plantedAt), updatedAt = timestamp(p.updatedAt);
  const cycleStartedAt = timestamp(p.cycleStartedAt), wetUntil = timestamp(p.wetUntil);
  const wetMs = amount(p.wetMs), lastHarvestedSeason = timestamp(p.lastHarvestedSeason);
  if (updatedAt < cycleStartedAt || cycleStartedAt < plantedAt || wetUntil < updatedAt ||
    wetUntil > updatedAt + WATER_DURATION_MS || lastHarvestedSeason < -1 ||
    (def.kind === 'tree' && (wetMs !== 0 || cycleStartedAt !== plantedAt || wetUntil !== updatedAt ||
      (lastHarvestedSeason !== -1 && (lastHarvestedSeason !== seasonIndex(updatedAt, epoch) ||
        (!p.mature && lastHarvestedSeason <= seasonIndex(plantedAt, epoch)) ||
        !def.seasons.includes(seasonAt(updatedAt, epoch).season))))) ||
    (def.kind === 'flower' && (lastHarvestedSeason !== -1 ||
      wetMs > Math.min(def.cycleSeconds * 1000, updatedAt - cycleStartedAt)))) {
    throw new RangeError('Chu kỳ hoặc độ ẩm cây lâu năm không hợp lệ.');
  }
  if (p.mature !== undefined && (version < 8 || p.mature !== true || def.kind !== 'tree')) throw new RangeError('Độ trưởng thành cây không hợp lệ.');
  return { plantId: def.id, plantedAt, updatedAt, cycleStartedAt, wetUntil, wetMs, lastHarvestedSeason, ...(p.mature ? { mature: true as const } : {}) };
}
