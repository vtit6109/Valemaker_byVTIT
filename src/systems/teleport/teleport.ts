import { TELEPORT_POST } from './data.ts';

type Post = { c: number; r: number; name: string };
type Point = { x: number; y: number; z: number };
type Buyer = { level: number; wallet: { canAfford(cost: { diamonds: number }): boolean; spend(cost: { diamonds: number }): boolean } };
const validCell = (c: number, r: number) => Number.isSafeInteger(c) && c >= 0 && Number.isSafeInteger(r) && r >= 0;
const key = (c: number, r: number) => `${c},${r}`;

export class TeleportState {
  private posts = new Map<string, Post>();
  list(): Post[] { return [...this.posts.values()].map(p => ({ ...p })); }
  get(c: number, r: number): Post | null { const post = this.posts.get(key(c, r)); return post ? { ...post } : null; }
  canBuy(farm: Buyer, c: number, r: number): true | string {
    if (!validCell(c, r)) return 'Vị trí trụ không hợp lệ.';
    if (this.posts.has(key(c, r))) return 'Đã có trụ ở đây.';
    if (farm.level < TELEPORT_POST.requiredLevel) return `Trụ dịch chuyển cần nông trại cấp ${TELEPORT_POST.requiredLevel}.`;
    if (this.posts.size >= TELEPORT_POST.limit) return `Tối đa ${TELEPORT_POST.limit} trụ dịch chuyển.`;
    if (!farm.wallet.canAfford(TELEPORT_POST.cost)) return `Không đủ ${TELEPORT_POST.cost.diamonds} kim cương để đặt trụ.`;
    return true;
  }
  buy(farm: Buyer, c: number, r: number) {
    const allowed = this.canBuy(farm, c, r);
    if (allowed !== true) return { ok: false, reason: allowed };
    if (!farm.wallet.spend(TELEPORT_POST.cost)) return { ok: false, reason: 'Không đủ kim cương để đặt trụ.' };
    // Smallest free default name; removing one post never renames the others.
    const names = new Set(this.list().map(p => p.name));
    let number = 1;
    while (names.has(`Trụ ${number}`)) number++;
    this.posts.set(key(c, r), { c, r, name: `Trụ ${number}` });
    return { ok: true };
  }
  remove(c: number, r: number) { return this.posts.delete(key(c, r)); }
  canTravel(source: Post, destination: Post, from: Point, sourcePosition: Point, driving: boolean): true | string {
    if (driving) return 'Hãy xuống máy kéo trước khi dịch chuyển.';
    if (!this.get(source.c, source.r) || !this.get(destination.c, destination.r)) return 'Trụ dịch chuyển không còn tồn tại.';
    if (source.c === destination.c && source.r === destination.r) return 'Hãy chọn một trụ khác.';
    const distance = Math.hypot(from.x - sourcePosition.x, from.y - sourcePosition.y, from.z - sourcePosition.z);
    if (!Number.isFinite(distance) || distance > TELEPORT_POST.reach) return 'Lại gần trụ dịch chuyển trong 2 m.';
    return true;
  }
  exportState() { return { version: 1, posts: this.list() }; }
  static importState(raw: unknown): TeleportState {
    const d = raw as ReturnType<TeleportState['exportState']>;
    if (!d || d.version !== 1 || !Array.isArray(d.posts)) throw new Error('Dữ liệu trụ dịch chuyển không hợp lệ.');
    const state = new TeleportState(), names = new Set<string>();
    for (const p of d.posts) {
      if (!p || !validCell(p.c, p.r) || state.posts.has(key(p.c, p.r)) ||
        typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80 || names.has(p.name)) throw new Error('Tên hoặc vị trí trụ không hợp lệ.');
      state.posts.set(key(p.c, p.r), { c: p.c, r: p.r, name: p.name }); names.add(p.name);
    }
    return state;
  }
}

/** Nearest empty walkable cell beside the destination. Caller checks terrain / collisions. */
export function nearestLanding(c: number, r: number, canLand: (c: number, r: number) => boolean): { c: number; r: number } | null {
  if (!validCell(c, r)) return null;
  const candidates: { c: number; r: number; distance: number }[] = [];
  for (let dr = -TELEPORT_POST.landingRadius; dr <= TELEPORT_POST.landingRadius; dr++) {
    for (let dc = -TELEPORT_POST.landingRadius; dc <= TELEPORT_POST.landingRadius; dc++) {
      if ((dc || dr) && validCell(c + dc, r + dr)) candidates.push({ c: c + dc, r: r + dr, distance: dc * dc + dr * dr });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.r - b.r || a.c - b.c);
  const found = candidates.find(p => canLand(p.c, p.r));
  return found ? { c: found.c, r: found.r } : null;
}
