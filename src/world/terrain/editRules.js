// Pure rules shared by terrain brushes and building foundations. No render/save state.
const MAX_FARM_RELIEF = 0.35;

/** A vertex supports up to four cells, including their shared edges and corners. */
export function canEditTerrainVertex(td, c, r, { occupiedAt, tileAt, unlock = Infinity } = {}, allowOccupied = false) {
  if (td.ZN[td.idx(c, r)] > unlock) return 'Khu này chưa mở khóa';
  // Only a foundation's outer smoothing ring may move occupants by less than 5 cm.
  if (allowOccupied) return true;
  for (let y = r - 1; y <= r; y++) for (let x = c - 1; x <= c; x++) {
    if (x < 0 || y < 0 || x >= td.NX - 1 || y >= td.NY - 1) continue;
    if (occupiedAt?.(x, y)) return 'Có công trình hoặc đồ đặt ở đây';
    const tile = tileAt?.(td.idx(x, y));
    if (tile?.animal) return 'Có vật nuôi ở đây';
    if (tile?.sprinkler) return 'Có vòi tưới ở đây';
    if (tile?.perennial) return 'Có cây lâu năm ở đây';
  }
  return true;
}

/** Validate the complete proposed heights, before any mutation or notification. */
export function checkTerrainChanges(td, changes, deps = {}) {
  const cells = new Set();
  for (const [i, height] of changes) {
    if (height === td.H[i]) continue;
    const c = i % td.NX, r = Math.floor(i / td.NX);
    const allowOccupied = deps.foundationOuterVertices?.has(i) && Math.abs(height - td.H[i]) < 0.05;
    const allowed = canEditTerrainVertex(td, c, r, deps, allowOccupied);
    if (allowed !== true) return allowed;
    // setHole uses -Infinity to represent removing this cell's ground.
    if (height === -Infinity) {
      const tile = deps.tileAt?.(i);
      if (tile?.tilled || tile?.crop || deps.hasSoil?.(c, r)) return 'Có ô đất trồng ở đây';
    }
    for (let y = r - 1; y <= r; y++) for (let x = c - 1; x <= c; x++) {
      if (x >= 0 && y >= 0 && x < td.NX - 1 && y < td.NY - 1) cells.add(td.idx(x, y));
    }
  }
  for (const i of cells) {
    const tile = deps.tileAt?.(i);
    if (!tile?.tilled && !tile?.crop && !deps.hasSoil?.(i % td.NX, Math.floor(i / td.NX))) continue;
    const heights = [i, i + 1, i + td.NX, i + td.NX + 1].map(v => changes.get(v) ?? td.H[v]);
    if (Math.max(...heights) - Math.min(...heights) > MAX_FARM_RELIEF) return 'Không sửa sát luống được vì đất sẽ quá dốc; hãy dỡ luống trước';
    if (Math.min(...heights) < -0.05) return 'Không đào sát luống được; hãy dỡ luống trước';
  }
  return true;
}

/** Exact foundation preview, also used when applying an approved placement. */
export function foundationPlan(td, c, r, w, h) {
  let sum = 0, count = 0;
  for (let y = r; y <= r + h; y++) for (let x = c; x <= c + w; x++) { sum += td.H[td.idx(x, y)]; count++; }
  const base = Math.fround(sum / count), changes = new Map(), dirt = new Map(), outerVertices = new Set();
  for (let y = r - 1; y <= r + h + 1; y++) for (let x = c - 1; x <= c + w + 1; x++) {
    if (!td.inside(x, y)) continue;
    const i = td.idx(x, y), inside = x >= c && x <= c + w && y >= r && y <= r + h;
    changes.set(i, inside ? base : Math.fround((td.H[i] + base) / 2));
    if (!inside) outerVertices.add(i);
    dirt.set(i, inside ? 120 : 50);
  }
  return { base, changes, dirt, outerVertices, rect: { c0: c - 1, r0: r - 1, c1: c + w + 1, r1: r + h + 1 } };
}
