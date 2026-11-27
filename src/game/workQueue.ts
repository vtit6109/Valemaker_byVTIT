// T-021: lưới 1 m, A* và hàng việc thuần. Không đọc đồng hồ, DOM hay Babylon.
export const WORK_REACH = 1.4; // m tới mép ô/footprint; đứng ngoài vật ít nhất bán kính thân.
export const WORK_LIMIT = 25;
const PATH_RADIUS = 40; // m quanh vị trí bắt đầu; không tìm xuyên toàn bản đồ.
/** Giữ E: chỉ chọn đích mới khi chuột dịch >=3 px; shape lặp trên đích đã giữ. */
export class HeldWorkPointer<T> {
  private x = NaN;
  private y = NaN;
  private target: T | null = null;
  reset(): void { this.x = this.y = NaN; this.target = null; }
  sample(x: number, y: number, target: T | null, repeat = false): T | null {
    const moved = !Number.isFinite(this.x) || Math.hypot(x - this.x, y - this.y) >= 3;
    if (moved) { this.x = x; this.y = y; this.target = target; }
    return target !== null && (moved || repeat) ? this.target : null;
  }
}
export type Point = { x: number; z: number };
export type Bounds = { x0: number; z0: number; x1: number; z1: number };
export type Work = {
  key: string; x: number; z: number; bounds: Bounds; footprint?: Bounds; range?: number; animation?: string;
  walkOnly?: boolean;
  execute(): void;
  valid?(): boolean;
  /** Việc bị bỏ vì đích đã đổi (valid() sai) hoặc người bị đẩy khỏi tầm lúc chạm: báo người chơi. */
  skipped?(): void;
  canApproach?(p: Point): boolean;
};
/** Đích đi bộ dùng tâm ô của lưới A*, không có hoạt ảnh hoặc tác động luật chơi. */
export function walkDestination(x: number, z: number): Work {
  return { key: 'walk', x, z, bounds: { x0: x, x1: x, z0: z, z1: z }, range: 0.12,
    walkOnly: true, execute() {} };
}
export function edgeDistance(p: Point, b: Bounds): number {
  return Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.z0 - p.z, 0, p.z - b.z1));
}
export function inWorkRange(p: Point, job: Work): boolean {
  return edgeDistance(p, job.bounds) <= (job.range ?? WORK_REACH);
}
export interface PathGrid {
  cell(p: Point): [number, number];
  center(c: number, r: number): Point;
  walkable(c: number, r: number): boolean;
  segment(a: Point, b: Point): boolean;
  approach(p: Point, job: Work): boolean;
}
type Node = { c: number; r: number; g: number; f: number; parent: Node | null };

/** A* bốn hướng: không cắt góc tường. Goal là mọi điểm đứng đi được trong tầm. */
export function findWorkPath(grid: PathGrid, start: Point, job: Work, radius = PATH_RADIUS): Point[] | null {
  if (grid.approach(start, job)) return [];
  if (edgeDistance(start, job.bounds) > radius + (job.range ?? WORK_REACH)) return null;
  const [sc, sr] = grid.cell(start), origin = grid.center(sc, sr);
  // Cache chỉ sống trong lần tìm này: lần tìm lại vẫn đọc vật cản/địa hình mới.
  const cells = new Map<string, boolean>(), segments = new Map<string, boolean>();
  const cached: PathGrid = {
    ...grid,
    walkable(c, r) {
      const key = `${c},${r}`;
      if (!cells.has(key)) cells.set(key, grid.walkable(c, r));
      return cells.get(key)!;
    },
    segment(a, b) {
      const ak = `${a.x},${a.z}`, bk = `${b.x},${b.z}`;
      const key = ak < bk ? `${ak}:${bk}` : `${bk}:${ak}`;
      if (!segments.has(key)) segments.set(key, grid.segment.call(cached, a, b));
      return segments.get(key)!;
    },
  };
  // Chỉ xét các điểm đứng quanh đích trước khi mở A*. Đích kín nước/rào không
  // có điểm tương tác thì trả ngay, không quét ~5.000 ô quanh người.
  const reach = job.range ?? WORK_REACH;
  const [c0, r0] = grid.cell({ x: Math.max(start.x - radius, job.bounds.x0 - reach), z: Math.max(start.z - radius, job.bounds.z0 - reach) });
  const [c1, r1] = grid.cell({ x: Math.min(start.x + radius, job.bounds.x1 + reach), z: Math.min(start.z + radius, job.bounds.z1 + reach) });
  const goals = new Set<string>();
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const p = grid.center(c, r);
    if (inWorkRange(p, job) && Math.hypot(p.x - start.x, p.z - start.z) <= radius &&
        cached.walkable(c, r) && cached.approach(p, job)) goals.add(`${c},${r}`);
  }
  if (!goals.size || !cached.segment(start, origin)) return null;
  const heuristic = (p: Point) => Math.max(0, edgeDistance(p, job.bounds) - (job.range ?? WORK_REACH));
  const heap: Node[] = [], best = new Map<string, number>();
  function push(node: Node) {
    let i = heap.length; heap.push(node);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].f <= node.f) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = node;
  }
  function pop(): Node {
    const first = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].f < heap[child].f) child++;
        if (heap[child].f >= last.f) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = last;
    }
    return first;
  }
  push({ c: sc, r: sr, g: 0, f: heuristic(origin), parent: null }); best.set(`${sc},${sr}`, 0);
  let visits = 0;
  while (heap.length && visits++ < 10000) {
    const node = pop(), p = grid.center(node.c, node.r);
    if (node.g !== best.get(`${node.c},${node.r}`)) continue;
    if (goals.has(`${node.c},${node.r}`)) {
      const path: Point[] = [];
      for (let n: Node | null = node; n; n = n.parent) path.push(grid.center(n.c, n.r));
      return path.reverse();
    }
    for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const c = node.c + dc, r = node.r + dr, next = grid.center(c, r), key = `${c},${r}`, g = node.g + 1;
      if (Math.hypot(next.x - start.x, next.z - start.z) > radius || g >= (best.get(key) ?? Infinity) ||
          !cached.walkable(c, r) || !cached.segment(p, next)) continue;
      best.set(key, g); push({ c, r, g, f: g + heuristic(next), parent: node });
    }
  }
  return null;
}

export interface WorkDriver {
  position(): Point;
  speed(): number;
  move(x: number, z: number): void;
  face(x: number, z: number): void;
  facing(x: number, z: number): boolean;
  perform(name: string, impact: () => void, done: () => void): void;
  cancel(): void;
}

export class WorkQueue {
  readonly pending: Work[] = [];
  current: Work | null = null;
  revision = 0;
  private driver: WorkDriver;
  private grid: PathGrid;
  private fail: () => void;
  private path: Point[] | null = null;
  private index = 0;
  private acting = false;
  private token = 0;
  private stalled = 0;
  private previousDistance = Infinity;
  private replans = 0;
  private reportedFailure = false;
  constructor(driver: WorkDriver, grid: PathGrid, fail: () => void) {
    this.driver = driver; this.grid = grid; this.fail = fail;
  }
  enqueue(job: Work): boolean {
    if (this.pending.length + (this.current ? 1 : 0) >= WORK_LIMIT ||
        this.current?.key === job.key || this.pending.some(j => j.key === job.key)) return false;
    if (!this.current && !this.pending.length) this.reportedFailure = false;
    this.pending.push(job); this.revision++; return true;
  }
  cancel(): void {
    this.token++; this.pending.length = 0; this.current = null; this.path = null; this.acting = false;
    this.reportedFailure = false;
    this.driver.move(0, 0); this.driver.cancel(); this.revision++;
  }
  private finish(): void {
    this.current = null; this.path = null; this.acting = false; this.driver.move(0, 0); this.driver.cancel(); this.revision++;
  }
  private failOnce(): void {
    if (!this.reportedFailure) { this.reportedFailure = true; this.fail(); }
  }
  update(dt: number): void {
    const d = this.driver, p = d.position();
    if (!this.current) {
      if (!this.pending.length) return;
      // Chọn gần nhất sau MỖI việc, giữ thứ tự thêm khi bằng khoảng cách.
      let nearest = 0;
      for (let i = 1; i < this.pending.length; i++) {
        if (edgeDistance(p, this.pending[i].bounds) < edgeDistance(p, this.pending[nearest].bounds)) nearest = i;
      }
      this.current = this.pending.splice(nearest, 1)[0]; this.revision++;
      this.path = null; this.index = 0; this.stalled = 0; this.previousDistance = Infinity; this.replans = 0;
    }
    const job = this.current;
    if (this.acting) return;
    if (job.valid && !job.valid()) { this.finish(); job.skipped?.(); return; } // Ô/vật đổi: bỏ qua, không phải lỗi đường đi.
    if (this.grid.approach(p, job)) {
      d.move(0, 0); d.face(job.x, job.z);
      if (d.speed() > 0.04 || !d.facing(job.x, job.z)) return;
      if (!job.animation) { this.finish(); job.execute(); return; }
      this.acting = true;
      const token = ++this.token;
      let applied = false;
      d.perform(job.animation, () => {
        if (token !== this.token || this.current !== job || applied) return;
        applied = true;
        // Không dự trữ tiền/hạt. Revalidate vị trí, vật và luật chơi tại mốc chạm.
        if ((!job.valid || job.valid()) && this.grid.approach(d.position(), job)) job.execute();
        else job.skipped?.();
      }, () => { if (token === this.token && this.current === job) this.finish(); });
      return;
    }
    if (!this.path) {
      this.path = findWorkPath(this.grid, p, job); this.index = 0;
      if (!this.path) { this.finish(); this.failOnce(); return; }
    }
    while (this.index < this.path.length && Math.hypot(this.path[this.index].x - p.x, this.path[this.index].z - p.z) < 0.09) {
      this.index++; this.previousDistance = Infinity; this.stalled = 0;
    }
    const next = this.path[this.index];
    if (!next) { this.path = null; return; }
    const distance = Math.hypot(next.x - p.x, next.z - p.z);
    this.stalled = distance < this.previousDistance - 0.001 ? 0 : this.stalled + dt;
    this.previousDistance = distance;
    if (!this.grid.segment(p, next) || this.stalled > 1) {
      d.move(0, 0);
      if (++this.replans > 2) { this.finish(); this.failOnce(); }
      else { this.path = null; this.stalled = 0; this.previousDistance = Infinity; }
      return;
    }
    // Analog đích giảm dần ở mỗi waypoint để locomotion có đủ quãng phanh, không vượt góc.
    const strength = Math.min(1, distance * 2.5);
    d.move((next.x - p.x) / distance * strength, (next.z - p.z) / distance * strength);
  }
}
