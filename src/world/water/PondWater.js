// PondWater: water in holes the player digs.
// fill(c, r) floods a dug basin up to its lowest rim (where water would spill),
// like real water. A pond dug next to the river or lake joins it and takes its
// level. When the ground changes (deeper, wider, bank raised or broken) every
// touched pond is recomputed: it grows, merges, drops or drains.
// Adjacent wet cells form one pond, ready for fish later (pond size = cells.length).
import { B } from "../../engine/babylon.ts";
const MAX_CELLS = 2500;   // bigger than this = the hole is open to the plain, water runs away
const MIN_DEPTH = 0.15;   // a pond must be at least this deep to hold water
// T-069: a cut joined to the river is just a wider river: water flows in as soon as the floor is below the river surface.
const RIVER_DEPTH = 0.05;
const SPILL_TOL = 0.03;   // ignore bumps smaller than this when looking for the rim

class MinHeap {
  constructor() { this.a = []; }
  push(i, h) { const a = this.a; a.push([h, i]); let k = a.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (a[p][0] <= a[k][0]) break; [a[p], a[k]] = [a[k], a[p]]; k = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === k) break; [a[m], a[k]] = [a[k], a[m]]; k = m; } } return top; }
  get size() { return this.a.length; }
}

export function createPondWater(scene, td, river, material) {
  const { NX, NY, N } = td;
  const pondOf = new Int32Array(N);       // pond id per cell, 0 = dry
  const ponds = new Map();                // id -> { id, level, cells: number[] }
  let nextId = 1, mesh = null;
  const cellMin = i => { const c = i % NX, r = (i / NX) | 0; return td.cellMin(c, r); };
  const neighbours = i => { const c = i % NX, r = (i / NX) | 0, out = [];
    if (c > 0) out.push(i - 1); if (c < NX - 2) out.push(i + 1); if (r > 0) out.push(i - NX); if (r < NY - 2) out.push(i + NX); return out; };
  const riverLevelAt = i => { const c = i % NX, r = (i / NX) | 0, [x, z] = td.cellCenter(c, r); return river.surfaceAt(x, z); };

  /** Water level this basin would hold, or { fail }. */
  function spillLevel(seed) {
    const seen = new Uint8Array(N), heap = new MinHeap();
    let level = -Infinity, count = 0;
    heap.push(seed, cellMin(seed)); seen[seed] = 1;
    while (heap.size) {
      const [h, i] = heap.pop();
      // T-069: river water whose surface reaches over the rim so far joins first (a shallow bank under the
      // ribbon edge, then the deeper bed). A bank higher than the river keeps the basin closed (spill rule).
      const rl = riverLevelAt(i);
      if (rl !== null && rl > h && rl >= level - SPILL_TOL) return { level: rl, river: true }; // joined the river / lake
      if (h < level - SPILL_TOL) return { level };            // found the spill point
      level = Math.max(level, h);
      if (++count > MAX_CELLS) return { fail: "Hố hở quá, nước chảy đi mất" };
      for (const n of neighbours(i)) if (!seen[n] && !td.HOLE[n]) { seen[n] = 1; heap.push(n, cellMin(n)); }
    }
    return { level };
  }

  /** Walk downhill to the bottom of the basin the cell belongs to. */
  function descend(i) {
    for (let k = 0; k < 4000; k++) {
      let best = i, bh = cellMin(i);
      // T-069: never slide into the river bed – the basin bottom is on the dry side (the river already has water).
      for (const n of neighbours(i)) { const h = cellMin(n); if (h < bh - SPILL_TOL && !td.HOLE[n] && riverLevelAt(n) === null) { best = n; bh = h; } }
      if (best === i) return i; i = best;
    }
    return i;
  }

  function floodCells(seed, surface) {
    const out = [], seen = new Uint8Array(N), stack = [seed]; seen[seed] = 1;
    while (stack.length) {
      const i = stack.pop();
      if (cellMin(i) >= surface || td.HOLE[i]) continue;
      if (riverLevelAt(i) !== null) continue;   // the river / lake already has water there
      out.push(i);
      for (const n of neighbours(i)) if (!seen[n]) { seen[n] = 1; stack.push(n); }
    }
    return out;
  }

  function removePond(id) { const p = ponds.get(id); if (!p) return; for (const i of p.cells) if (pondOf[i] === id) pondOf[i] = 0; ponds.delete(id); }

  /** Pour water into the dug cell (c, r). */
  function fill(c, r, { rebuild = true } = {}) {
    if (!td.inside(c, r)) return { ok: false, reason: "Ngoài bản đồ" };
    let seed = td.idx(c, r);
    if (riverLevelAt(seed) !== null || pondOf[seed]) return { ok: false, reason: "Ở đây đã có nước" };
    seed = descend(seed);
    const res = spillLevel(seed);
    if (res.fail) return { ok: false, reason: res.fail };
    const surface = res.river ? res.level : res.level - 0.05;
    if (surface - cellMin(seed) < (res.river ? RIVER_DEPTH : MIN_DEPTH)) return { ok: false, reason: "Hố chưa đủ sâu để giữ nước" };
    const cells = floodCells(seed, surface);
    if (!cells.length) return { ok: false, reason: "Ở đây đã có nước" };
    // merge with ponds it now touches
    for (const i of cells) if (pondOf[i]) removePond(pondOf[i]);
    const id = nextId++;
    ponds.set(id, { id, level: surface, cells, river: !!res.river });
    for (const i of cells) pondOf[i] = id;
    if (rebuild) build();
    return { ok: true, id, cells: cells.length, level: surface };
  }

  /** Called after terrain edits: recompute touched ponds, let river water flow into new cuts. */
  function onTerrainChanged(rect) {
    if (rect.regrow) return;   // only grass changed, not the ground shape
    const touched = new Set(), seeds = [];
    for (let r = Math.max(rect.r0 - 2, 0); r <= Math.min(rect.r1 + 1, NY - 2); r++)
      for (let c = Math.max(rect.c0 - 2, 0); c <= Math.min(rect.c1 + 1, NX - 2); c++) {
        const i = td.idx(c, r);
        if (pondOf[i]) touched.add(pondOf[i]);
        else if (r >= rect.r0 - 1 && c >= rect.c0 - 1) seeds.push(i);
      }
    let changed = false;
    for (const id of touched) {
      const p = ponds.get(id); if (!p) continue;
      let low = p.cells[0]; for (const i of p.cells) if (cellMin(i) < cellMin(low)) low = i;
      removePond(id); changed = true;
      const c = low % NX, r = (low / NX) | 0;
      fill(c, r, { rebuild: false });
    }
    // a cut that reaches below the river / lake fills from it
    for (const i of seeds) {
      if (pondOf[i]) continue;
      const h = cellMin(i);
      for (const n of neighbours(i)) {
        const riverLevel = riverLevelAt(n), pond = pondOf[n] ? ponds.get(pondOf[n]) : null;
        const rl = riverLevel ?? (pond ? pond.level : null);
        // Nối sông (hoặc nhánh đã nối sông): nước chảy vào ngay; hồ tự đổ thì vẫn cần đủ sâu như cũ.
        const need = riverLevel !== null || pond?.river ? RIVER_DEPTH : MIN_DEPTH;
        if (rl !== null && rl - h > need) { const c = i % NX, r = (i / NX) | 0; if (fill(c, r, { rebuild: false }).ok) changed = true; break; }
      }
    }
    if (changed) build();
  }
  td.onChange(onTerrainChanged);

  function build() {
    if (mesh) { mesh.dispose(); mesh = null; }
    const P = [], UV = [], I = [];
    for (const p of ponds.values()) for (const i of p.cells) {
      const c = i % NX, r = (i / NX) | 0, x = td.X0 + c, z = td.Y0 + r, v = P.length / 3;
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { P.push(x + dx, p.level, z + dz); UV.push((x + dx) / 8, (z + dz) / 8); }
      I.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
    if (!I.length) return;
    const n = P.length / 3, engine = scene.getEngine();
    mesh = new B.Mesh("ponds", scene);
    mesh.setVerticesData("position", new Float32Array(P)); mesh.setVerticesData("uv", new Float32Array(UV));
    mesh.setVerticesBuffer(new B.VertexBuffer(engine, new Float32Array(n), "flow", false, false, 1));
    mesh.setVerticesBuffer(new B.VertexBuffer(engine, new Float32Array(n), "steep", false, false, 1));
    mesh.setIndices(I); mesh.material = material; mesh.alphaIndex = 11; mesh.isPickable = false;
  }

  return {
    fill, build,
    get ponds() { return [...ponds.values()]; },
    pondAtCell(c, r) { const id = td.inside(c, r) ? pondOf[td.idx(c, r)] : 0; return id ? ponds.get(id) : null; },
    surfaceAt(x, z) { const [c, r] = td.cellOf(x, z); const p = this.pondAtCell(c, r); return p ? p.level : null; },
    exportState() { return [...ponds.values()].map(p => ({ level: p.level, cells: p.cells, ...(p.river ? { river: true } : {}) })); },
    importState(list) {
      ponds.clear(); pondOf.fill(0);
      for (const p of list) { const id = nextId++; ponds.set(id, { id, level: p.level, cells: p.cells, river: !!p.river }); for (const i of p.cells) pondOf[i] = id; }
      build();
    },
  };
}
