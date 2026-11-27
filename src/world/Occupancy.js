import { getProcessingBuilding } from '../systems/processing/data.ts';
import { gameNow } from "../core/gameTime.js";
// Occupancy: which object stands on each 1 m cell, and the rules for placing things.
// Items come from assets/data/items.json (written by blender/export_assets.py),
// models from assets/models/buildings.glb.
//
//   canPlace(itemId, c, r, rot)  -> true | "reason"
//   place(itemId, c, r, rot)     -> { ok, id } ; levels the foundation, hides grass,
//                                    adds a soft contact shadow, blocks walking
//   remove(id) / removeAt(c, r)
//   at(c, r) -> object or null ; blocks(x, z) for the player
//   footprint(item, rot) -> [w, h] ; (c, r) is the lower-left cell of the footprint
import { propVCMaterial } from "../core/props.js";
import { B } from "../engine/babylon.ts";
import { getBuilding } from "../systems/buildings/data.ts";
import { checkPlacement } from "./placementRules.js";
import { checkTerrainChanges, foundationPlan } from './terrain/editRules.js';
import { FUEL_STATION } from "../systems/tractor/data.ts";

import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { getDecor } from '../systems/decor/data.ts';
import { canBuyDecor, buyDecor, refundDecor } from '../systems/decor/decor.ts';

export function createOccupancy(scene, env, td, deps, catalog, meshes) {
  const { NX, NY, N } = td;
  const OCC = new Int32Array(N);
  const objects = new Map();
  const skipped = new Map(); // Original save records whose models could not be restored.
  let nextId = 1;
  let getFarm = null, getTractor = null, getTeleport = null, now = () => gameNow();
  const items = Object.fromEntries(catalog.items.map(it => [it.id, it]));
  const material = propVCMaterial(scene, env, "buildingMat");
  for (const it of catalog.items) if (meshes[it.mesh]) { meshes[it.mesh].setEnabled(false); }

  // contact-shadow texture read by the terrain shader
  const occData = new Uint8Array(N * 4);
  const occTex = new B.RawTexture(occData, NX, NY, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
  occTex.wrapU = occTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  const updateOccTex = () => { for (let i = 0; i < N; i++) occData[i * 4] = OCC[i] && objects.get(OCC[i])?.item.blocking ? 255 : 0; occTex.update(occData); };

  const footprint = (item, rot) => (rot % 2 ? [item.footprint[1], item.footprint[0]] : [item.footprint[0], item.footprint[1]]);
  const cellsOf = (c, r, w, h) => { const out = []; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) out.push([x, y]); return out; };

  function canPlace(itemId, c, r, rot = 0, { restoring = false, time = now(), movingId = 0 } = {}) {
    const item = items[itemId]; if (!item) return "Không có vật phẩm này";
    if (!meshes[item.mesh]) return "Chưa có mô hình công trình này.";
    if (!restoring && item.placementEnabled === false) return "Chưa thể đặt vật phẩm này.";
    if (movingId && (!getDecor(itemId) || objects.get(movingId)?.item.id !== itemId || skipped.has(movingId))) return 'Không di chuyển được đồ này.';
    const space = checkPlacement(td, deps, OCC, item, c, r, rot, restoring, movingId);
    if (space !== true) return space;
    if (!restoring && item.kind === 'building') {
      const [w, h] = footprint(item, rot);
      const plan = foundationPlan(td, c, r, w, h);
      const safe = checkTerrainChanges(td, plan.changes, {
        occupiedAt: (x, y) => at(x, y), tileAt: i => getFarm?.().getTile(i),
        hasSoil: (x, y) => !!deps.tiles.get(x, y),
        foundationOuterVertices: plan.outerVertices,
      });
      if (safe !== true) return safe;
    }
    if (movingId) return true; // Moving an owned decoration never charges or checks its unlock level again.
    if (!restoring && getDecor(itemId)) return getFarm
      ? canBuyDecor(getFarm(), itemId) : 'Chưa sẵn sàng đặt đồ trang trí.';
    if (!restoring && itemId === TELEPORT_POST.id) return getFarm && getTeleport
      ? getTeleport().canBuy(getFarm(), c, r) : 'Chưa sẵn sàng đặt trụ dịch chuyển.';
    if (!restoring && itemId === FUEL_STATION.id) return getFarm && getTractor
      ? getTractor().canBuyStation(getFarm(), c, r, time) : 'Chưa sẵn sàng đặt trạm xăng.';
    if (!restoring && (getBuilding(itemId) || getProcessingBuilding(itemId))) return getFarm
      ? getFarm().canBuyBuilding(itemId, c, r, time) : "Chưa sẵn sàng đặt công trình.";
    return true;
  }

  function spawnMesh(obj) {
    const tpl = meshes[obj.item.mesh];
    const m = tpl.clone(`${obj.item.id}#${obj.id}`, null);
    m.parent = null;   // drop the glTF root (it mirrors the model)
    m.setEnabled(true); m.material = material; m.isPickable = false;
    m.rotationQuaternion = null;
    // glTF space is (x, up, -y_blender); z-flip maps it onto the terrain like map_v2.glb
    m.scaling.set(1, 1, -1);
    m.rotation.set(0, -obj.rot * Math.PI / 2, 0);
    const [w, h] = footprint(obj.item, obj.rot);
    const x = td.X0 + obj.c + w / 2, z = td.Y0 + obj.r + h / 2;
    m.position.set(x, obj.base, z);
    obj.mesh = m;
  }

  /** Level the foundation to its average height and soften the edge around it. */
  function levelFoundation(c, r, w, h) {
    const plan = foundationPlan(td, c, r, w, h);
    for (const [i, height] of plan.changes) {
      td.H[i] = height;
      td.DIRT[i] = Math.max(td.DIRT[i], plan.dirt.get(i));
    }
    td.notify(plan.rect);
    return plan.base;
  }

  function place(itemId, c, r, rot = 0, { level = true, restoring = false } = {}) {
    const time = now();
    const ok = canPlace(itemId, c, r, rot, { restoring, time }); if (ok !== true) return { ok: false, reason: ok };
    const item = items[itemId], [w, h] = footprint(item, rot), id = nextId++;
    const obj = { id, item, c, r, rot, base: averageHeight(c, r, w, h), cells: cellsOf(c, r, w, h) };
    // Clone the asset before charging or changing terrain. A render failure is not a purchase.
    try { spawnMesh(obj); }
    catch { obj.mesh?.dispose(); return { ok: false, reason: "Không tạo được mô hình công trình." }; }
    if (!restoring && getDecor(itemId)) {
      const bought = buyDecor(getFarm(), itemId);
      if (!bought.ok) { obj.mesh.dispose(); return bought; }
    }
    if (!restoring && itemId === TELEPORT_POST.id) {
      const bought = getTeleport().buy(getFarm(), c, r);
      if (!bought.ok) { obj.mesh.dispose(); return bought; }
    }
    if (!restoring && itemId === FUEL_STATION.id) {
      const bought = getTractor().buyStation(getFarm(), c, r, time);
      if (!bought.ok) { obj.mesh.dispose(); return bought; }
    }
    if (!restoring && (getBuilding(itemId) || getProcessingBuilding(itemId))) {
      const bought = getFarm().buyBuilding(itemId, c, r, time);
      if (!bought.ok) { obj.mesh.dispose(); return bought; }
    }
    if (level && item.kind === "building") obj.base = levelFoundation(c, r, w, h);
    obj.mesh.position.y = obj.base;
    for (const [x, y] of obj.cells) OCC[td.idx(x, y)] = id;
    objects.set(id, obj); updateOccTex();
    deps.tiles.refreshG({ c0: c, r0: r, c1: c + w, r1: r + h });
    return { ok: true, id };
  }
  function averageHeight(c, r, w, h) { let s = 0, n = 0; for (let y = r; y <= r + h; y++) for (let x = c; x <= c + w; x++) { s += td.H[td.idx(x, y)]; n++; } return s / n; }

  function remove(id, { restoring = false } = {}) {
    const obj = objects.get(id); if (!obj) return false;
    // Restore clears the scene without selling. Missing-model records remain sellable once.
    if (!restoring && getDecor(obj.item.id)) {
      if (!getFarm || !refundDecor(getFarm().wallet, obj.item.id).ok) return false;
    }
    if (!restoring && (getBuilding(obj.item.id) || getProcessingBuilding(obj.item.id))) getFarm?.().removeBuilding(obj.c, obj.r);
    if (!restoring && obj.item.id === TELEPORT_POST.id) getTeleport?.().remove(obj.c, obj.r);
    if (!restoring && obj.item.id === FUEL_STATION.id) getTractor?.().removeStation(obj.c, obj.r);
    for (const [x, y] of obj.cells) OCC[td.idx(x, y)] = 0;
    obj.mesh?.dispose(); objects.delete(id); skipped.delete(id); updateOccTex();
    const [w, h] = footprint(obj.item, obj.rot);
    deps.regrowth?.bare(obj.c, obj.r, obj.c + w - 1, obj.r + h - 1, obj.item.kind === "building" ? 235 : 160);   // bare patch where it stood
    deps.tiles.refreshG({ c0: obj.c - 1, r0: obj.r - 1, c1: obj.c + w + 1, r1: obj.r + h + 1 });
    return true;
  }
  const at = (c, r) => (td.inside(c, r) && OCC[td.idx(c, r)] ? objects.get(OCC[td.idx(c, r)]) : null);

  // Also follow direct terrain restores/notifications; update only intersecting objects.
  td.onChange?.(rect => {
    for (const obj of objects.values()) {
      if (!obj.mesh) continue;
      const [w, h] = footprint(obj.item, obj.rot);
      if (obj.c > rect.c1 || obj.r > rect.r1 || obj.c + w < rect.c0 || obj.r + h < rect.r0) continue;
      obj.base = averageHeight(obj.c, obj.r, w, h);
      obj.mesh.position.y = obj.base;
    }
  });

  function move(id, c, r, rot = 0) {
    const obj = objects.get(id);
    if (!obj || !getDecor(obj.item.id)) return { ok: false, reason: 'Chỉ di chuyển đồ trang trí / nội thất đã mua.' };
    const valid = canPlace(obj.item.id, c, r, rot, { movingId: id });
    if (valid !== true) return { ok: false, reason: valid };
    const [w, h] = footprint(obj.item, rot), [oldW, oldH] = footprint(obj.item, obj.rot);
    const oldC = obj.c, oldR = obj.r;
    for (const [x, y] of obj.cells) OCC[td.idx(x, y)] = 0;
    obj.c = c; obj.r = r; obj.rot = rot; obj.base = averageHeight(c, r, w, h);
    obj.cells = cellsOf(c, r, w, h);
    for (const [x, y] of obj.cells) OCC[td.idx(x, y)] = id;
    obj.mesh.position.set(td.X0 + c + w / 2, obj.base, td.Y0 + r + h / 2);
    obj.mesh.rotation.set(0, -rot * Math.PI / 2, 0);
    updateOccTex();
    deps.regrowth?.bare(oldC, oldR, oldC + oldW - 1, oldR + oldH - 1, 160);
    deps.tiles.refreshG({ c0: oldC - 1, r0: oldR - 1, c1: oldC + oldW + 1, r1: oldR + oldH + 1 });
    deps.tiles.refreshG({ c0: c, r0: r, c1: c + w, r1: r + h });
    return { ok: true, id };
  }

  const ghostMats = new Map();
  return {
    // SaveGame supplies the current farm getter, shared by both world entry paths.
    linkFarm(links) { getFarm = links.getFarm; getTractor = links.getTractor; getTeleport = links.getTeleport; now = links.now; },
    harvestAt(c, r, time = now()) {
      const obj = at(c, r);
      return obj && getBuilding(obj.item.id) && getFarm
        ? getFarm().harvestBuilding(obj.c, obj.r, time) : { ok: false, reason: "Không có công trình để thu." };
    },
    items, catalog, occTex, footprint, canPlace, place, move, remove, at,
    removeAt(c, r) { const o = at(c, r); return o ? remove(o.id) : false; },
    blocks(x, z) { const [c, r] = td.cellOf(x, z); const o = at(c, r); return !!(o && o.item.blocking); },
    get objects() { return [...objects.values()].filter(o => !skipped.has(o.id)); },
    /** A see-through copy of an item for placement previews. */
    makeGhost(itemId) {
      const item = items[itemId]; const tpl = meshes[item.mesh];
      const g = tpl.clone("ghost", null); g.parent = null; g.setEnabled(true); g.isPickable = false; g.rotationQuaternion = null; g.scaling.set(1, 1, -1);
      // One cached material per item: propVCMaterial registers in env.materials (updated every frame).
      if (!ghostMats.has(itemId)) ghostMats.set(itemId, propVCMaterial(scene, env, "ghostMat_" + itemId, { ghost: true }));
      g.material = ghostMats.get(itemId); g.alphaIndex = 50;
      return g;
    },
    exportState() {
      return [...objects.values()].filter(o => !skipped.has(o.id))
        .map(o => ({ item: o.item.id, c: o.c, r: o.r, rot: o.rot })).concat([...skipped.values()]);
    },
    importState(list) {
      for (const id of [...objects.keys()]) remove(id, { restoring: true });
      skipped.clear();
      for (const o of list) {
        const result = place(o.item, o.c, o.r, o.rot, { level: false, restoring: true });
        if (!result.ok) {
          const id = nextId++;
          skipped.set(id, { ...o });
          // Reserve the saved footprint even without a model; keep it out of render consumers.
          const item = items[o.item] ?? getBuilding(o.item) ?? getProcessingBuilding(o.item) ?? getDecor(o.item) ?? (o.item === FUEL_STATION.id ? FUEL_STATION : o.item === TELEPORT_POST.id ? TELEPORT_POST : null);
          if (item && checkPlacement(td, deps, OCC, item, o.c, o.r, o.rot, true) === true) {
            const [w, h] = footprint(item, o.rot), cells = cellsOf(o.c, o.r, w, h);
            objects.set(id, { id, item, c: o.c, r: o.r, rot: o.rot, cells });
            for (const [x, y] of cells) OCC[td.idx(x, y)] = id;
            updateOccTex();
            deps.tiles.refreshG({ c0: o.c, r0: o.r, c1: o.c + w, r1: o.r + h });
          }
          console.warn(`Không khôi phục được ${o.item}: ${result.reason}`);
        }
      }
    },
  };
}
