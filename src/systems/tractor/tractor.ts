import { TRACTOR, FUEL_STATION } from './data.ts';

type Fuel = { fuel: number; updatedAt: number; remainderMs: number };
type Station = Fuel & { c: number; r: number };
type Result = { ok: boolean; reason?: string };
type Buyer = { level: number; wallet: { canAfford(cost: { coins: number }): boolean; spend(cost: { coins: number }): boolean } };
type Point = { x: number; y: number; z: number };
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validCell = (c: number, r: number) => Number.isSafeInteger(c) && c >= 0 && Number.isSafeInteger(r) && r >= 0;
const key = (c: number, r: number) => `${c},${r}`;

function accrue(source: Fuel, now: number, capacity: number, seconds: number): Fuel {
  if (!validTime(now) || now < source.updatedAt) throw new RangeError('Đồng hồ xăng đang lùi hoặc không hợp lệ.');
  const elapsed = now - source.updatedAt + source.remainderMs, interval = seconds * 1000;
  const fuel = Math.min(capacity, source.fuel + Math.floor(elapsed / interval));
  return { fuel, updatedAt: now, remainderMs: fuel === capacity ? 0 : elapsed % interval };
}

export class TractorState {
  private tank: Fuel;
  private stations = new Map<string, Station>();
  constructor(now: number) {
    if (!validTime(now)) throw new RangeError('Mốc xăng không hợp lệ.');
    this.tank = { fuel: TRACTOR.capacity, updatedAt: now, remainderMs: 0 };
  }
  fuelAt(now: number) { return accrue(this.tank, now, TRACTOR.capacity, TRACTOR.refillSeconds).fuel; }
  stationAt(c: number, r: number, now: number) {
    const source = this.stations.get(key(c, r));
    return source ? accrue(source, now, FUEL_STATION.capacity, FUEL_STATION.refillSeconds).fuel : null;
  }
  canBuyStation(farm: Buyer, c: number, r: number, now: number): true | string {
    if (!validCell(c, r)) return 'Vị trí trạm xăng không hợp lệ.';
    if (!validTime(now) || now < this.tank.updatedAt) return 'Đồng hồ xăng đang lùi hoặc không hợp lệ.';
    if (this.stations.has(key(c, r))) return 'Đã có trạm xăng ở đây.';
    if (farm.level < FUEL_STATION.requiredLevel) return 'Trạm xăng cần nông trại cấp 2.';
    if (!farm.wallet.canAfford(FUEL_STATION.cost)) return 'Không đủ 150 xu để đặt trạm xăng.';
    return true;
  }
  buyStation(farm: Buyer, c: number, r: number, now: number): Result {
    const allowed = this.canBuyStation(farm, c, r, now);
    if (allowed !== true) return { ok: false, reason: allowed };
    farm.wallet.spend(FUEL_STATION.cost);
    this.stations.set(key(c, r), { c, r, fuel: 0, updatedAt: now, remainderMs: 0 });
    return { ok: true };
  }
  removeStation(c: number, r: number) { return this.stations.delete(key(c, r)); }
  debugFill(now: number): void {
    if (!validTime(now) || now < this.tank.updatedAt || [...this.stations.values()].some(s => now < s.updatedAt)) {
      throw new RangeError('Đồng hồ xăng đang lùi hoặc không hợp lệ.');
    }
    this.tank = { fuel: TRACTOR.capacity, updatedAt: now, remainderMs: 0 };
    for (const state of this.stations.values()) {
      state.fuel = FUEL_STATION.capacity; state.updatedAt = now; state.remainderMs = 0;
    }
  }
  refuel(c: number, r: number, from: Point, station: Point, now: number) {
    const distance = Math.hypot(from.x - station.x, from.y - station.y, from.z - station.z);
    if (!Number.isFinite(distance) || distance > FUEL_STATION.reach) return { ok: false, reason: 'Lại gần trạm xăng trong 3 m.' };
    const source = this.stations.get(key(c, r));
    if (!source) return { ok: false, reason: 'Không có trạm xăng.' };
    // Compute both before mutating: a clock failure never transfers half a refill.
    const tank = accrue(this.tank, now, TRACTOR.capacity, TRACTOR.refillSeconds);
    const supply = accrue(source, now, FUEL_STATION.capacity, FUEL_STATION.refillSeconds);
    const transferred = Math.min(TRACTOR.capacity - tank.fuel, supply.fuel);
    if (!transferred) return { ok: false, reason: tank.fuel === TRACTOR.capacity ? 'Bình xăng đã đầy.' : 'Trạm chưa có xăng; chờ tích thêm.' };
    tank.fuel += transferred; supply.fuel -= transferred;
    if (tank.fuel === TRACTOR.capacity) tank.remainderMs = 0;
    this.tank = tank; this.stations.set(key(c, r), { c, r, ...supply });
    return { ok: true, transferred };
  }
  workArea(level: number, c: number, r: number, now: number, action: (c: number, r: number) => Result) {
    if (level < TRACTOR.requiredLevel) return { ok: false, count: 0, reason: 'Máy kéo mở ở cấp 2.' };
    if (!validCell(c, r)) return { ok: false, count: 0, reason: 'Ô trỏ không hợp lệ.' };
    this.tank = accrue(this.tank, now, TRACTOR.capacity, TRACTOR.refillSeconds);
    let count = 0, reason = 'Không có ô hợp lệ để làm việc.';
    // Centre first, then rows from top to bottom; deterministic when fuel runs out.
    const cells = [[c, r]];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dc || dr) cells.push([c + dc, r + dr]);
    for (const [x, y] of cells) {
      if (!this.tank.fuel) { reason = 'Hết xăng; chờ hồi hoặc nạp tại trạm (V).'; break; }
      const result = action(x, y);
      if (result.ok) { this.tank.fuel--; count++; }
      else if (result.reason) reason = result.reason;
    }
    return { ok: count > 0, count, fuel: this.tank.fuel, reason };
  }
  exportState() { return { version: 1, tank: { ...this.tank }, stations: [...this.stations.values()].map(s => ({ ...s })) }; }
  static importState(raw: unknown): TractorState {
    const d = raw as ReturnType<TractorState['exportState']>;
    if (!d || d.version !== 1 || !Array.isArray(d.stations)) throw new RangeError('Dữ liệu máy kéo không hợp lệ.');
    function readFuel(value: Fuel, capacity: number, seconds: number): Fuel {
      if (!value || !Number.isSafeInteger(value.fuel) || value.fuel < 0 || value.fuel > capacity ||
        !validTime(value.updatedAt) || !Number.isSafeInteger(value.remainderMs) || value.remainderMs < 0 || value.remainderMs >= seconds * 1000 ||
        (value.fuel === capacity && value.remainderMs !== 0)) throw new RangeError('Lượng hoặc mốc xăng không hợp lệ.');
      return { fuel: value.fuel, updatedAt: value.updatedAt, remainderMs: value.remainderMs };
    }
    const tank = readFuel(d.tank, TRACTOR.capacity, TRACTOR.refillSeconds), state = new TractorState(tank.updatedAt);
    state.tank = tank;
    for (const s of d.stations) {
      if (!s || !validCell(s.c, s.r) || state.stations.has(key(s.c, s.r))) throw new RangeError('Vị trí trạm xăng không hợp lệ.');
      state.stations.set(key(s.c, s.r), { c: s.c, r: s.r, ...readFuel(s, FUEL_STATION.capacity, FUEL_STATION.refillSeconds) });
    }
    return state;
  }
}
