// TerrainData: the editable source of truth for the ground.
// A 1 m grid of vertices (NX × NY). Cell (c, r) is the square between
// vertices (c, r) and (c+1, r+1); cell arrays use the same index as the
// vertex at its lower-left corner.
//
// Layers
//   H      height in metres (edited by Terraform)
//   BASE_H height as exported from Blender (limits, reset, save diffs)
//   C      base colour from Blender (rgb bytes)
//   GR     low-grass mask, TL tall-grass mask (0..255)
//   ZN     unlock ring per vertex (0 start, 1 Lv20, 2 Lv60, 3 Lv150)
//   PD     distance to the nearest path × 10
//   DIRT   fresh-earth amount from digging / piling (0..255, per vertex)
//   HOLE   1 = no ground in this cell (tunnel / cave entrance)
//   SURF   surface type per cell (see world/Surface.js), BASE_SURF the original
//
// Anything that depends on the ground subscribes with onChange(rect).

export class TerrainData {
  constructor(data) {
    const raw = Uint8Array.from(atob(data.bin), c => c.charCodeAt(0));
    this.NX = data.nx; this.NY = data.ny; this.X0 = data.x0; this.Y0 = data.y0;
    this.pathScale = data.pathScale;
    const N = this.N = this.NX * this.NY;
    const Hq = new Uint16Array(raw.buffer.slice(0, N * 2));
    let off = N * 2;
    const take = n => { const a = raw.slice(off, off + n); off += n; return a; };
    this.C = take(N * 3); this.GR = take(N); this.TL = take(N); this.ZN = take(N); this.PD = take(N);
    this.H = new Float32Array(N);
    for (let i = 0; i < N; i++) this.H[i] = data.hmin + Hq[i] / 65535 * (data.hmax - data.hmin);
    this.BASE_H = this.H.slice();
    this.DIRT = new Uint8Array(N);
    this.HOLE = new Uint8Array(N);
    // surface: paths from Blender start as 'path' (2), everything else 'natural' (0)
    this.SURF = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (this.PD[i] * this.pathScale < 1.7) this.SURF[i] = 2;
    this.BASE_SURF = this.SURF.slice();
    this.MIN_H = -4;            // deepest anyone can dig (absolute)
    this.MAX_RAISE = 4;         // highest pile above the original ground
    this._listeners = [];
  }

  idx(c, r) { return r * this.NX + c; }
  inside(c, r) { return c >= 0 && r >= 0 && c < this.NX && r < this.NY; }
  cellOf(x, z) { return [Math.floor(x - this.X0), Math.floor(z - this.Y0)]; }
  vertexOf(x, z) { return [Math.round(x - this.X0), Math.round(z - this.Y0)]; }
  cellCenter(c, r) { return [this.X0 + c + 0.5, this.Y0 + r + 0.5]; }

  /** Bilinear ground height at a world position. */
  hAt(x, z) {
    const { NX, NY, H } = this;
    const gx = Math.min(Math.max(x - this.X0, 0), NX - 1.001), gz = Math.min(Math.max(z - this.Y0, 0), NY - 1.001);
    const c = Math.floor(gx), r = Math.floor(gz), fx = gx - c, fz = gz - r, i = r * NX + c;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fz) + (H[i + NX] * (1 - fx) + H[i + NX + 1] * fx) * fz;
  }
  /** The four corner heights of a cell. */
  cellHeights(c, r) { const i = this.idx(c, r), NX = this.NX, H = this.H; return [H[i], H[i + 1], H[i + NX], H[i + NX + 1]]; }
  cellMin(c, r) { return Math.min(...this.cellHeights(c, r)); }
  cellRelief(c, r) { const h = this.cellHeights(c, r); return Math.max(...h) - Math.min(...h); }
  zoneAt(x, z) { const [c, r] = this.vertexOf(x, z); return this.inside(c, r) ? this.ZN[this.idx(c, r)] : 9; }
  isHole(x, z) { const [c, r] = this.cellOf(x, z); return this.inside(c, r) && this.HOLE[this.idx(c, r)] === 1; }

  /** Subscribe to edits. fn({c0, r0, c1, r1, holes}) gets the changed vertex rectangle. */
  onChange(fn) { this._listeners.push(fn); }
  notify(rect) { for (const fn of this._listeners) fn(rect); }

  /** Only what differs from the Blender export, for save games. */
  exportEdits() {
    const h = [], dirt = [], holes = [], surf = [];
    for (let i = 0; i < this.N; i++) {
      if (this.SURF[i] !== this.BASE_SURF[i]) surf.push(i, this.SURF[i]);
      if (Math.abs(this.H[i] - this.BASE_H[i]) > 1e-3) h.push(i, Math.round(this.H[i] * 1000) / 1000);
      if (this.DIRT[i]) dirt.push(i, this.DIRT[i]);
      if (this.HOLE[i]) holes.push(i);
    }
    return { v: 2, h, dirt, holes, surf };
  }
  importEdits(e) {
    this.H.set(this.BASE_H); this.DIRT.fill(0); this.HOLE.fill(0); this.SURF.set(this.BASE_SURF);
    for (let k = 0; k < e.h.length; k += 2) this.H[e.h[k]] = e.h[k + 1];
    for (let k = 0; k < e.dirt.length; k += 2) this.DIRT[e.dirt[k]] = e.dirt[k + 1];
    for (const i of e.holes) this.HOLE[i] = 1;
    if (e.surf) for (let k = 0; k < e.surf.length; k += 2) this.SURF[e.surf[k]] = e.surf[k + 1];
    this.notify({ c0: 0, r0: 0, c1: this.NX - 1, r1: this.NY - 1, holes: true, surface: true });
  }
}
