import { wildTreeOffset } from '../systems/farming/wildTrees.ts';

// One-time map sampling. Pure structural adapter, also exercised with the real map in Node.
export function collectWildTreeSites(td, waterData, { blocked = () => false, extraWater = () => null, deck = () => false } = {}) {
  // Rasterize exported water triangles at cell centres. Blender (x,z,height) becomes (x,height,z).
  const wet = new Uint8Array(td.N), vertices = waterData.v, nx = td.NX, ny = td.NY;
  for (let k = 0; k < waterData.i.length; k += 3) {
    const a = waterData.i[k] * 3, b = waterData.i[k + 1] * 3, d = waterData.i[k + 2] * 3;
    const ax = vertices[a], az = vertices[a + 1], bx = vertices[b] - ax, bz = vertices[b + 1] - az;
    const dx = vertices[d] - ax, dz = vertices[d + 1] - az, det = bx * dz - bz * dx;
    if (Math.abs(det) < 1e-10) continue;
    const c0 = Math.max(0, Math.floor(Math.min(ax, vertices[b], vertices[d]) - td.X0));
    const c1 = Math.min(nx - 2, Math.ceil(Math.max(ax, vertices[b], vertices[d]) - td.X0));
    const r0 = Math.max(0, Math.floor(Math.min(az, vertices[b + 1], vertices[d + 1]) - td.Y0));
    const r1 = Math.min(ny - 2, Math.ceil(Math.max(az, vertices[b + 1], vertices[d + 1]) - td.Y0));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const x = td.X0 + c + 0.5 - ax, z = td.Y0 + r + 0.5 - az;
      const u = (x * dz - z * dx) / det, v = (bx * z - bz * x) / det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) wet[r * nx + c] = 1;
    }
  }
  const unsafe = new Uint8Array(td.N), initial = new Uint8Array(td.N), decks = new Uint8Array(td.N);
  let sx = 0, sz = 0, count = 0;
  for (let r = 0; r < ny - 1; r++) for (let c = 0; c < nx - 1; c++) {
    const id = r * nx + c, x = td.X0 + c + 0.5, z = td.Y0 + r + 0.5;
    if (td.ZN[id] === 0) { sx += x; sz += z; count++; initial[id] = 1; }
    if (extraWater(x, z) !== null) wet[id] = 1;
    decks[id] = deck(x, z) ? 1 : 0;
    unsafe[id] = blocked(c, r) || td.HOLE[id] || td.SURF[id] !== 0 || td.PD[id] * td.pathScale < 4 ? 1 : 0;
  }
  sx /= count || 1; sz /= count || 1;
  // Two-pass 8-neighbour distance transform, O(cells), including restored ponds.
  // Octile distance is conservative relative to Euclidean; +sqrt(.5) covers sub-cell offsets.
  const distance = new Float32Array(td.N).fill(Infinity), nearest = new Int32Array(td.N).fill(-1);
  for (let id = 0; id < td.N; id++) if (wet[id]) { distance[id] = 0; nearest[id] = id; }
  function relax(id, other, cost) {
    if (distance[other] + cost < distance[id]) { distance[id] = distance[other] + cost; nearest[id] = nearest[other]; }
  }
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
    const id = r * nx + c;
    if (c) relax(id, id - 1, 1);
    if (r) { relax(id, id - nx, 1); if (c) relax(id, id - nx - 1, Math.SQRT2); if (c + 1 < nx) relax(id, id - nx + 1, Math.SQRT2); }
  }
  for (let r = ny - 1; r >= 0; r--) for (let c = nx - 1; c >= 0; c--) {
    const id = r * nx + c;
    if (c + 1 < nx) relax(id, id + 1, 1);
    if (r + 1 < ny) { relax(id, id + nx, 1); if (c) relax(id, id + nx - 1, Math.SQRT2); if (c + 1 < nx) relax(id, id + nx + 1, Math.SQRT2); }
  }
  // Dilate once: four cells around bridge decks, two around other exclusions.
  const excluded = new Uint8Array(td.N);
  for (let r = 0; r < ny - 1; r++) for (let c = 0; c < nx - 1; c++) {
    const id = r * nx + c;
    if (!initial[id] && !unsafe[id] && !wet[id] && !decks[id]) continue;
    const buffer = decks[id] ? 4 : 2;
    for (let dr = -buffer; dr <= buffer; dr++) for (let dc = -buffer; dc <= buffer; dc++) {
      if (c + dc >= 0 && c + dc < nx && r + dr >= 0 && r + dr < ny) excluded[id + dr * nx + dc] = 1;
    }
  }
  const sites = [];
  for (let r = 4; r < ny - 5; r++) for (let c = 4; c < nx - 5; c++) {
    const id = r * nx + c;
    if (excluded[id]) continue;
    const relief = td.cellRelief(c, r);
    if (relief > 0.35) continue; // Keep existing harvesting/placement terrain rules; other species are stricter.
    const offset = wildTreeOffset(id);
    const x = td.X0 + c + 0.5 + offset.x, z = td.Y0 + r + 0.5 + offset.z, near = nearest[id];
    sites.push({ id, x, z, height: td.hAt(x, z), relief, initial: false, blocked: false, water: false,
      waterDistance: distance[id] + Math.SQRT1_2,
      ...(near >= 0 ? { waterYaw: Math.atan2(near % nx - c - offset.x, Math.floor(near / nx) - r - offset.z) } : {}),
      // Sky's midday sun points toward +Z; favour slopes with a normal facing it.
      sunExposure: -(td.H[id + nx] + td.H[id + nx + 1] - td.H[id] - td.H[id + 1]) / 2,
      pathDistance: td.PD[id] * td.pathScale, edgeDistance: Math.min(c, r, nx - c - 1, ny - r - 1), startDistance: Math.hypot(x - sx, z - sz) });
  }
  return sites;
}
