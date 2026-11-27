import { TREES } from './data.ts';

export const WILD_TREE_LAYOUT_VERSION = 2;
// Map metres: median 9.70, upper quartile 19.54, top decile 30.02, summit 43.64.
export const WILD_TREES = { count: 68, clusterGap: 10, pathDistance: 4, maxRelief: 0.35 };
export interface WildTreeSite {
  id: number; x: number; z: number; height: number; relief: number;
  waterDistance: number; waterYaw?: number; water: boolean; initial: boolean; blocked: boolean;
  pathDistance: number; edgeDistance: number; startDistance: number; sunExposure?: number;
}
export interface WildTreeRecord {
  id: number; plantId: string; dug: boolean;
  /** Anchor cell; absent for a solitary tree or a pre-clump v12 save. */
  cluster?: number;
  /** Coconut lean toward its original shoreline, radians from +Z. */
  waterYaw?: number;
}
export interface WildTreeHabitat {
  minHeight: number; maxHeight: number; minWater: number; maxWater: number;
  maxRelief: number; spacing: number; count: number;
}
const warm = { minHeight: 1, maxHeight: 13, minWater: 5, maxWater: Infinity, maxRelief: 0.30, spacing: 3.5, count: 3 };
const temperate = { minHeight: 10, maxHeight: 27, minWater: 8, maxWater: Infinity, maxRelief: 0.30, spacing: 3.5, count: 4 };
const dry = { minHeight: 20, maxHeight: 35, minWater: 18, maxWater: Infinity, maxRelief: 0.35, spacing: 4.5, count: 3 };
export const WILD_TREE_HABITATS: Readonly<Record<string, WildTreeHabitat>> = {
  dua_xiem: { minHeight: 0, maxHeight: 1.5, minWater: 0, maxWater: 6, maxRelief: 0.25, spacing: 4.5, count: 4 },
  tre: { minHeight: 0, maxHeight: 9, minWater: 0, maxWater: 8, maxRelief: 0.30, spacing: 2.5, count: 7 },
  chuoi: { minHeight: 0, maxHeight: 5, minWater: 4, maxWater: 15, maxRelief: 0.3, spacing: 3, count: 4 },
  oi_mat: { ...warm, count: 4 }, khe_hong: warm, cam: warm, chanh: warm,
  xoai: { ...warm, spacing: 4.5 }, quyt_nang: { ...warm, count: 1 },
  tao: temperate, le: temperate, dao: temperate, anh_dao: { ...temperate, count: 5 }, man_tim: temperate,
  hanh_nhan: dry, oc_cho: dry,
  thong: { minHeight: 30, maxHeight: 45, minWater: 18, maxWater: Infinity, maxRelief: 0.35, spacing: 2.8, count: 8 },
};
export function fitsWildTreeHabitat(plantId: string, s: WildTreeSite): boolean {
  const h = WILD_TREE_HABITATS[plantId];
  return !!h && !s.initial && !s.blocked && !s.water && s.pathDistance >= WILD_TREES.pathDistance && s.edgeDistance >= 4 &&
    s.height >= h.minHeight && s.height <= h.maxHeight && s.waterDistance >= h.minWater && s.waterDistance <= h.maxWater && s.relief <= h.maxRelief;
}
const hash = (id: number, seed = 0) => {
  let n = Math.imul(id ^ seed ^ 0x28f43, 0x45d9f3b); n ^= n >>> 16;
  return (Math.imul(n, 0x45d9f3b) >>> 0) / 4294967296;
};
/** Stable sub-cell position; the trunk stays inside its validated, occupied cell. */
export function wildTreeOffset(id: number): { x: number; z: number } {
  return { x: (hash(id, 173) - 0.5) * 0.8, z: (hash(id, 293) - 0.5) * 0.8 };
}
/** Appearance is derived, not save state; normal planted crops retain their old scale. */
export function wildTreeVariation(id: number): { yaw: number; scale: number } {
  return { yaw: hash(id, 31) * Math.PI * 2, scale: 0.85 + hash(id, 97) * 0.3 };
}
/** Seeded dart throwing on natural cells. Compact centres, looser edges, separated clearings.
 * No time/random/renderer; occupied old-save cells are skipped, never moved to make room.
 */
export function generateWildTrees(sites: readonly WildTreeSite[]): WildTreeRecord[] {
  const result: WildTreeRecord[] = [], clumps: { x: number; z: number; radius: number }[] = [];
  let maxDistance = 1;
  for (const s of sites) maxDistance = Math.max(maxDistance, s.startDistance);
  // Reserve scarce shorelines and summits first, then high-level slopes, then accessible groves.
  const priority = ['dua_xiem', 'tre', 'chuoi', 'thong', 'oc_cho', 'hanh_nhan', 'anh_dao', 'le', 'dao', 'xoai', 'chanh', 'cam', 'khe_hong', 'oi_mat', 'man_tim', 'tao', 'quyt_nang'];
  for (let species = 0; species < priority.length; species++) {
    const plantId = priority[species], habitat = WILD_TREE_HABITATS[plantId];
    const tree = TREES.find(t => t.id === plantId)!;
    const available = sites.filter(s => fitsWildTreeHabitat(plantId, s));
    const target = 0.28 + 0.66 * Math.sqrt((tree.requiredLevel - 1) / 199);
    // Dense groves need room for every triple to stay clear of a straight line.
    const radius = habitat.spacing * Math.sqrt(habitat.count) * (habitat.count >= 7 ? 1.1 : 0.9);
    const anchors = available.filter(s => clumps.every(p => (s.x - p.x) ** 2 + (s.z - p.z) ** 2 >= (p.radius + radius + WILD_TREES.clusterGap) ** 2))
      .map(site => ({ site, score: Math.abs(site.startDistance / maxDistance - target) + hash(site.id, species) * 0.16 -
        (habitat === temperate || plantId === 'anh_dao' ? (site.sunExposure ?? 0) * 0.08 : 0) }));
    anchors.sort((a, b) => a.score - b.score || a.site.id - b.site.id);
    let best: WildTreeSite[] = [], anchor: WildTreeSite | undefined;
    // Try four dart orders per anchor before moving on; keep retries bounded.
    for (let attempt = 0; attempt < Math.min(60, anchors.length) * 4; attempt++) {
      const centre = anchors[Math.floor(attempt / 4)].site;
      const dartSeed = centre.id ^ Math.imul(attempt % 4, 0x9e3779b1);
      const pocket = available.filter(s => (s.x - centre.x) ** 2 + (s.z - centre.z) ** 2 <= radius ** 2)
        .map(site => {
          const edge2 = ((site.x - centre.x) ** 2 + (site.z - centre.z) ** 2) / radius ** 2;
          // Exponential race: seeded random darts, weighted toward the centre.
          return { site, rank: -Math.log(Math.max(1e-9, hash(site.id, dartSeed))) / Math.exp(-2 * edge2) };
        });
      pocket.sort((a, b) => a.rank - b.rank || a.site.id - b.site.id);
      const selected: WildTreeSite[] = [];
      const steps: { x: number; z: number; length: number }[] = [];
      candidate: for (const { site: s } of pocket) {
        // Coconut candidates form a thin, naturally curved band following the water edge.
        if (plantId === 'dua_xiem' && Math.abs(s.waterDistance - centre.waterDistance) > 1.5) continue;
        const edge = Math.hypot(s.x - centre.x, s.z - centre.z) / radius;
        const spacing = habitat.spacing * (1 + 0.16 * edge);
        if (selected.some(p => (s.x - p.x) ** 2 + (s.z - p.z) ** 2 < spacing ** 2)) continue;
        if (plantId !== 'dua_xiem') {
          for (let i = 0; i < selected.length; i++) for (let j = i + 1; j < selected.length; j++) {
            const a = selected[i], b = selected[j];
            const area2 = Math.abs((b.x - a.x) * (s.z - a.z) - (b.z - a.z) * (s.x - a.x));
            const longest = Math.max(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(s.x - a.x, s.z - a.z), Math.hypot(s.x - b.x, s.z - b.z));
            // Minimum triangle altitude: reject every nearly straight triple.
            if (area2 / longest < 0.5) continue candidate;
          }
          const added = selected.map(p => ({ x: s.x - p.x, z: s.z - p.z, length: Math.hypot(s.x - p.x, s.z - p.z) }));
          const all = [...steps, ...added];
          for (const a of all) {
            let matches = 0;
            for (const b of all) if (Math.abs(a.length - b.length) <= 0.1 &&
              Math.abs(a.x * b.z - a.z * b.x) / Math.max(a.length, b.length) <= 0.1) matches++;
            if (matches > 2) continue candidate;
          }
          steps.push(...added);
        }
        selected.push(s);
        if (selected.length === habitat.count) break;
      }
      if (selected.length > best.length) { best = selected; anchor = centre; }
      if (best.length === habitat.count) break;
    }
    if (!anchor || best.length < Math.min(3, habitat.count)) continue;
    clumps.push({ x: anchor.x, z: anchor.z, radius });
    for (const s of best) result.push({ id: s.id, plantId, dug: false,
      ...(best.length > 1 ? { cluster: anchor.id } : {}),
      ...(plantId === 'dua_xiem' && s.waterYaw !== undefined ? { waterYaw: s.waterYaw } : {}),
    });
  }
  // A second low-level citrus solitary tree, away from every grove.
  const lone = sites.filter(s => fitsWildTreeHabitat('quyt_nang', s) && clumps.every(p => (s.x - p.x) ** 2 + (s.z - p.z) ** 2 > (p.radius + 14) ** 2));
  lone.sort((a, b) => hash(a.id, 81) - hash(b.id, 81) || a.id - b.id);
  if (lone[0]) result.push({ id: lone[0].id, plantId: 'quyt_nang', dug: false });
  return result.sort((a, b) => a.id - b.id);
}
