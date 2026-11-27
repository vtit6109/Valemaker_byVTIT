// Regrowth: bare earth slowly turns green again.
// Fresh earth (TerrainData.DIRT) left by digging, piling, removed buildings or
// tiles returned to grass fades back to grass over REGROW_DAYS in-game days.
// Every spot grows at a slightly different speed, so grass comes back in tufts
// and patches. The low grass, the fine grass and the tall bushes all follow.
//
// Not regrown: painted surfaces other than natural / lawn, cells with a building,
// farm tiles, ponds, holes and steep cuts (those stay earth / rock).
const REGROW_DAYS = 2.5;        // average; each spot takes 2–3 days

export function createRegrowth(td, links) {
  const { NX, NY } = td;
  const active = new Set();
  let acc = 0, tick = 0;

  const scan = rect => {
    for (let r = Math.max(rect.r0 - 1, 0); r <= Math.min(rect.r1 + 1, NY - 1); r++)
      for (let c = Math.max(rect.c0 - 1, 0); c <= Math.min(rect.c1 + 1, NX - 1); c++) {
        const i = td.idx(c, r); if (td.DIRT[i]) active.add(i);
      }
  };
  scan({ c0: 0, r0: 0, c1: NX - 1, r1: NY - 1 });
  td.onChange(rect => { if (!rect.regrow) scan(rect); });

  // per-vertex speed: 0.8x .. 1.2x of the average (deterministic, so saves need nothing extra)
  const speed = i => { const s = Math.sin(i * 12.9898) * 43758.5453; return 0.8 + 0.4 * (s - Math.floor(s)); };

  function canGrow(i) {
    const c = i % NX, r = (i / NX) | 0;
    // the four cells that share this vertex
    for (let n = 0; n < 4; n++) {
      const x = c - (n % 2), y = r - ((n / 2) | 0);
      if (!td.inside(x, y) || x >= NX - 1 || y >= NY - 1) continue;
      const k = td.idx(x, y);
      if (td.HOLE[k]) return false;
      if (links.occupancy?.at(x, y)) return false;
      if (links.tiles?.get(x, y)) return false;
      if (links.ponds?.pondAtCell(x, y)) return false;
      const sf = links.surface?.typeOfCell(k);
      if (sf && sf.key !== "natural" && sf.key !== "lawn") return false;
    }
    // steep cuts stay bare
    const h = td.H[i];
    return (c === 0 || Math.abs(td.H[i - 1] - h) < 0.55) &&
      (c === NX - 1 || Math.abs(td.H[i + 1] - h) < 0.55) &&
      (r === 0 || Math.abs(td.H[i - NX] - h) < 0.55) &&
      (r === NY - 1 || Math.abs(td.H[i + NX] - h) < 0.55);
  }

  /** Advance regrowth by `days` of game time. Cheap: only bare spots are visited. */
  function grow(days) {
    if (!active.size || days <= 0) return;
    const rect = { c0: Infinity, r0: Infinity, c1: -Infinity, r1: -Infinity, regrow: true };
    const per = 255 / REGROW_DAYS;
    for (const i of active) {
      if (!td.DIRT[i]) { active.delete(i); continue; }
      if (!canGrow(i)) continue;
      const v = Math.max(0, td.DIRT[i] - per * speed(i) * days);
      const nv = Math.floor(v);
      if (nv === td.DIRT[i]) continue;
      td.DIRT[i] = nv;
      if (!nv) active.delete(i);
      const c = i % NX, r = (i / NX) | 0;
      rect.c0 = Math.min(rect.c0, c); rect.r0 = Math.min(rect.r0, r); rect.c1 = Math.max(rect.c1, c); rect.r1 = Math.max(rect.r1, r);
    }
    if (rect.c0 !== Infinity) td.notify(rect);
  }

  return {
    REGROW_DAYS,
    get bareSpots() { return active.size; },
    /** call every frame with the game-time step in days */
    update(dtDays, dtReal) {
      acc += dtDays; tick += dtReal;
      if (tick < 0.5) return;             // apply twice a second
      tick = 0; const d = acc; acc = 0; grow(d);
    },
    grow,
    /** Mark cells as freshly bared (removed building, tile returned to grass). */
    bare(c0, r0, c1, r1, amount = 230) {
      for (let r = r0; r <= r1 + 1; r++) for (let c = c0; c <= c1 + 1; c++) {
        if (!td.inside(c, r)) continue;
        const i = td.idx(c, r); td.DIRT[i] = Math.max(td.DIRT[i], amount); active.add(i);
      }
      td.notify({ c0: c0, r0: r0, c1: c1 + 1, r1: r1 + 1, regrow: true });
    },
  };
}
