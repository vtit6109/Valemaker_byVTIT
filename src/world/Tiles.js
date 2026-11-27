// Farm tiles on a 1 m grid. State lives in a small texture read by the
// terrain shader (soil look) and the grass shader (hide bushes).
//   R: 0 grass · 1 tilled · 2 tilled+watered · 3 seeded · 4 seeded+watered
//   G: 255 = no tall grass here (dug, piled, pond, hole, painted surface, building)
import { B } from "../engine/babylon.ts";

export const TOOLS = { HOE: 1, WATER: 2, SEED: 3, CLEAR: 4 };
const DRY_AFTER_MS = 90000;

export function createTiles(scene, td, terrainMesh, ponds) {
  const { NX, NY, X0, Y0, H, ZN, PD } = td;
  const idx = (c, r) => r * NX + c;
  const terrain = td;
  const N = NX * NY;
  const data = new Uint8Array(N * 4);
  const tex = new B.RawTexture(data, NX, NY, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.NEAREST_SAMPLINGMODE);
  tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  const wetUntil = new Map();
  // Occupied natural ground: block other tools without painting tilled soil in R.
  const naturalOccupants = new Set();
  let unlock = 0, dirty = false;

  const tDust = new B.Texture("assets/textures/dust.png", scene);
  const tDrop = new B.Texture("assets/textures/droplet.png", scene);

  const burstPool = [];
  function burst(x, z, kind) {
    const water = kind === "water";
    let ps = burstPool.find(system => !system.isStarted());
    if (!ps) { ps = new B.ParticleSystem("burst", 60, scene); burstPool.push(ps); }
    ps.particleTexture = water ? tDrop : tDust;
    const y = terrain.hAt(x, z);
    ps.emitter = new B.Vector3(x, y + (water ? 0.9 : 0.05), z);
    ps.minEmitBox = new B.Vector3(-0.4, 0, -0.4); ps.maxEmitBox = new B.Vector3(0.4, 0, 0.4);
    ps.minSize = water ? 0.05 : 0.12; ps.maxSize = water ? 0.1 : 0.3;
    ps.minLifeTime = 0.3; ps.maxLifeTime = 0.8; ps.emitRate = 0; ps.manualEmitCount = water ? 60 : 35;
    ps.direction1 = new B.Vector3(-0.6, water ? -1 : 1.6, -0.6); ps.direction2 = new B.Vector3(0.6, water ? -0.4 : 2.6, 0.6);
    ps.gravity = new B.Vector3(0, -9, 0); ps.minEmitPower = 0.6; ps.maxEmitPower = 1.4;
    ps.color1 = new B.Color4(1, 1, 1, 1); ps.color2 = new B.Color4(1, 1, 1, 0.8); ps.colorDead = new B.Color4(1, 1, 1, 0);
    ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD; ps.targetStopDuration = 0.15; ps.disposeOnStop = false; ps.start();
  }

  /** true, or a Vietnamese reason why this cell cannot be farmed. */
  function canFarm(c, r) {
    if (c < 1 || r < 1 || c >= NX - 2 || r >= NY - 2) return "Ngoài bản đồ";
    const i = idx(c, r);
    if (ZN[i] > unlock) return "Khu này chưa mở khóa";
    const a = H[i], b = H[i + 1], cH = H[i + NX], d = H[i + NX + 1];
    const low = Math.min(a, b, cH, d);
    if (Math.max(a, b, cH, d) - low > 0.35) return "Đất dốc quá, không cuốc được";
    if (low < -0.05) return "Sát mép nước, không cuốc được";
    if (PD[i] * terrain.pathScale < 2.4) return "Đây là đường đi";
    if (td.HOLE[i]) return "Ở đây không có đất";
    if (ponds && ponds.pondAtCell(c, r)) return "Ô này đang có nước";
    if (links.occupancy && links.occupancy.at(c, r)) return "Ô này đã có đồ đặt";
    const sf = links.surface && links.surface.typeOfCell(i);
    if (sf && !sf.farm) return "Không cuốc được trên " + sf.name.toLowerCase();
    return true;
  }
  const get = (c, r) => naturalOccupants.has(idx(c, r)) ? 3 : data[idx(c, r) * 4];
  function set(c, r, v) {
    const i = idx(c, r);
    data[i * 4] = v;
    if (!v) {
      naturalOccupants.delete(i); wetUntil.delete(i);
      refreshG({ c0: c, r0: r, c1: c, r1: r });
    }
    dirty = true;
  }

  function useTool(tool, c, r) {
    const ok = canFarm(c, r);
    if (ok !== true) return ok;
    const i = idx(c, r), st = get(c, r), cx = X0 + c + 0.5, cz = Y0 + r + 0.5;
    if (tool === TOOLS.HOE) { if (st !== 0) return "Ô này đã cuốc rồi"; set(c, r, 1); burst(cx, cz, "dirt"); }
    else if (tool === TOOLS.WATER) {
      if (st === 0) return "Chỉ tưới được ô đã cuốc";
      if (st === 1 || st === 3) set(c, r, st + 1);
      burst(cx, cz, "water"); wetUntil.set(i, performance.now() + DRY_AFTER_MS);
    }
    else if (tool === TOOLS.SEED) { if (st === 0) return "Cần cuốc đất trước"; if (st >= 3) return "Ô này đã gieo hạt"; set(c, r, st + 2); }
    else if (tool === TOOLS.CLEAR) {
      if (st === 0) return null;
      if (links.onClear?.(i) === false) return "Chưa dỡ được ô này.";
      set(c, r, 0); wetUntil.delete(i); links.regrowth?.bare(c, r, c, r);
    }
    return null;
  }

  /** Rain waters every tilled tile. */
  function waterAll() {
    const until = performance.now() + DRY_AFTER_MS;
    for (let i = 0; i < N; i++) {
      const st = data[i * 4];
      if (st === 1 || st === 3) { data[i * 4] = st + 1; dirty = true; }
      if (st > 0) wetUntil.set(i, until);
    }
  }

  // Crop moisture uses epoch milliseconds from FarmState, never this layer's preview timer.
  function syncFarm(farm, now) {
    for (const i of farm.tileIds()) {
      const tile = farm.getTile(i), crop = tile.crop ?? tile.perennial;
      const c = i % NX, r = Math.floor(i / NX);
      if ((tile.perennial || tile.animal || tile.sprinkler) && !tile.tilled) {
        naturalOccupants.add(i);
        wetUntil.delete(i);
        if (data[i * 4] !== 0 || data[i * 4 + 1] !== 255) {
          data[i * 4] = 0; data[i * 4 + 1] = 255; dirty = true;
        }
      } else if (crop) {
        wetUntil.delete(i);
        const state = farm.isWetAt(i, now) ? 4 : 3;
        if (get(c, r) !== state) set(c, r, state);
      } else if (tile.tilled && !get(c, r)) set(c, r, 1);
    }
  }

  // Other systems this layer looks at (set by main.js once they exist).
  const links = { surface: null, occupancy: null, regrowth: null };
  // G channel: where tall grass may not grow. Recomputed for any changed rectangle.
  function refreshG(rect) {
    for (let r = Math.max(rect.r0 - 1, 0); r <= Math.min(rect.r1, NY - 1); r++)
      for (let c = Math.max(rect.c0 - 1, 0); c <= Math.min(rect.c1, NX - 1); c++) {
        const i = idx(c, r);
        const dirt = Math.max(td.DIRT[i], c + 1 < NX ? td.DIRT[i + 1] : 0, r + 1 < NY ? td.DIRT[i + NX] : 0, c + 1 < NX && r + 1 < NY ? td.DIRT[i + NX + 1] : 0);
        const sf = links.surface ? links.surface.typeOfCell(i) : null;
        const blocked = naturalOccupants.has(i) || td.HOLE[i] || (sf && !sf.tallGrass) || (links.occupancy && links.occupancy.at(c, r));
        // 255 = no tall grass; in between = grass growing back as the earth heals
        data[i * 4 + 1] = blocked ? 255 : Math.min(255, Math.max(0, (dirt - 15) * 1.6));
      }
    dirty = true;
  }
  // Terrain notifications only update grass. Asset removal is an explicit tool action;
  // terrain brushes/foundations validate farm safety before changing heights.
  td.onChange(refreshG);

  function update() {
    const now = performance.now();
    for (const [i, t] of wetUntil) {
      if (now > t) { const st = data[i * 4]; if (st === 2 || st === 4) { data[i * 4] = st - 1; dirty = true; } wetUntil.delete(i); }
    }
    if (dirty) { tex.update(data); dirty = false; }
  }
  return {
    tex, canFarm, useTool, waterAll, syncFarm, update, get, set, refreshG,
    link(o) { Object.assign(links, o); refreshG({ c0: 0, r0: 0, c1: NX - 1, r1: NY - 1 }); },
    exportState() {
      const out = [];
      for (let i = 0; i < N; i++) {
        const state = naturalOccupants.has(i) ? 3 : data[i * 4];
        if (state) out.push(i, state);
      }
      return out;
    },
    importState(list) { naturalOccupants.clear(); for (let i = 0; i < N; i++) data[i * 4] = 0; for (let k = 0; k < list.length; k += 2) data[list[k] * 4] = list[k + 1] === 2 ? 1 : list[k + 1] === 4 ? 3 : list[k + 1]; wetUntil.clear(); dirty = true; },
    cellOf: (x, z) => td.cellOf(x, z),
    setUnlock: v => { unlock = v; terrainMesh.setUnlock(v); },
    get unlock() { return unlock; },
  };
}
