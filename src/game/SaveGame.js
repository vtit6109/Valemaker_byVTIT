import { getProcessingBuilding } from '../systems/processing/data.ts';
import { gameNow } from "../core/gameTime.js";
// SaveGame: the whole farm in one versioned object.
// Only what differs from the Blender map is stored, so saves stay small.
//
//   const save = createSaveGame({ td, ponds, tiles, occupancy, terraform, sky, weather, getUnlock, setUnlock });
//   const data = save.serialize();      // plain object, JSON-safe
//   save.load(data);                    // restores everything
//   save.toLocal("slot1") / save.fromLocal("slot1")   // browser storage helpers
//
// Metadata cũ (farmName, playTime, systems) vẫn được giữ khi migration.
// Khách dùng myfarm_save; accountSave.js giữ bản dự phòng riêng cho từng tài khoản.
import { FarmState } from '../systems/farming/farmState.ts';
import { SAVE_VERSION, migrateSave } from '../save/migrateSave.ts';
import { getBuilding } from '../systems/buildings/data.ts';
import { TractorState } from '../systems/tractor/tractor.ts';
import { FUEL_STATION } from '../systems/tractor/data.ts';
import { TeleportState } from '../systems/teleport/teleport.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { getDecor } from '../systems/decor/data.ts';
export { SAVE_VERSION };

export function createSaveGame(w) {
  // Entry supplies gameNow; tests may inject a deterministic clock.
  const now = w.now ?? (() => gameNow());
  let retainedFarm = null, retainedTractor = null, retainedTeleport = null;
  const currentTractor = () => w.getTractor?.() ?? (retainedTractor ??= new TractorState(now()));
  const currentTeleport = () => w.getTeleport?.() ?? (retainedTeleport ??= new TeleportState());
  function currentFarm() {
    if (w.getFarm) return w.getFarm();
    if (!retainedFarm) {
      retainedFarm = new FarmState(now());
    }
    const list = w.tiles.exportState(), ids = new Set();
    for (let k = 0; k < list.length; k += 2) { ids.add(list[k]); retainedFarm.setTilled(list[k]); }
    for (const id of retainedFarm.tileIds()) if (!ids.has(id)) retainedFarm.removeTile(id);
    return retainedFarm;
  }
  w.occupancy.linkFarm?.({ getFarm: currentFarm, getTractor: currentTractor, getTeleport: currentTeleport, now });
  function serialize(extra = {}) {
    const regrowAt = w.syncRegrowth?.() ?? now();
    return {
      ...extra,
      version: SAVE_VERSION,
      savedAt: new Date(now()).toISOString(),
      terrain: w.td.exportEdits(),          // heights, fresh earth, holes, surfaces
      ponds: w.ponds.exportState(),
      tiles: w.tiles.exportState(),
      objects: w.occupancy.exportState(),
      soil: w.terraform.soil,
      unlock: w.getUnlock(),
      skyOffset: w.sky.offset ?? 0,
      regrowAt,
      weather: "auto", // Legacy field: weather now derives from farm epoch/game time.
      farm: currentFarm().exportState(),
      tractor: currentTractor().exportState(),
      teleport: currentTeleport().exportState(),
    };
  }
  function validate(raw) {
    const time = now();
    const d = migrateSave(raw, time, w.plantAssets?.assetIds());
    const restoredFarm = FarmState.importState(d.farm, { now: time, assetIds: w.plantAssets?.assetIds() });
    const restoredTractor = TractorState.importState(d.tractor);
    const restoredTeleport = TeleportState.importState(d.teleport);
    if (d.farm.gridWidth && d.farm.gridWidth !== w.td.NX) throw new Error('Lưới vòi tưới không khớp bản đồ');
    if (d.tiles.some((value, index) => index % 2 === 0 && value >= w.td.NX * w.td.NY)) {
      throw new Error('Ô đất nằm ngoài bản đồ');
    }
    if ((restoredFarm.wildTreeList() ?? []).some(t => t.id >= w.td.NX * (w.td.NY - 1) || t.id % w.td.NX >= w.td.NX - 1)) throw new Error('Cây hoang nằm ngoài bản đồ');
    const occupied = new Map();
    for (const obj of d.objects) {
      const def = getBuilding(obj?.item) ?? getProcessingBuilding(obj?.item) ?? getDecor(obj?.item) ?? (obj?.item === FUEL_STATION.id ? FUEL_STATION : obj?.item === TELEPORT_POST.id ? TELEPORT_POST : null), item = w.occupancy.items?.[obj?.item];
      if (!def && !item) continue; // Legacy callers can carry their own opaque decoration data.
      if (!Number.isSafeInteger(obj.rot) || obj.rot < 0 || obj.rot > 3) throw new Error('Hướng đặt đồ không hợp lệ');
      const size = item?.footprint ?? def.footprint;
      const [width, height] = obj.rot % 2 ? [size[1], size[0]] : size;
      if (!Number.isSafeInteger(obj.c) || !Number.isSafeInteger(obj.r) || obj.c < 0 || obj.r < 0 ||
        obj.c + width >= w.td.NX || obj.r + height >= w.td.NY) throw new Error('Công trình nằm ngoài bản đồ');
      for (let r = obj.r; r < obj.r + height; r++) for (let c = obj.c; c < obj.c + width; c++) {
        const id = r * w.td.NX + c, tile = restoredFarm.getTile(id);
        if (occupied.has(id) || tile.tilled || tile.crop || tile.perennial || tile.animal || tile.sprinkler) {
          throw new Error('Công trình chồng lên ô đã có đồ hoặc cây');
        }
        occupied.set(id, true);
      }
    }
    return { time, d, restoredFarm, restoredTractor, restoredTeleport };
  }
  function load(raw) {
    const { time, d, restoredFarm, restoredTractor, restoredTeleport } = validate(raw);
    // order matters: ground first, then water, then what sits on the ground
    w.td.importEdits(d.terrain);
    w.ponds.importState(d.ponds || []);
    w.tiles.importState(d.tiles || []);
    w.setUnlock(d.unlock || 0);
    w.occupancy.importState(d.objects || []);
    w.terraform.soil = d.soil || 0;
    w.sky.setOffset?.(d.skyOffset);
    // Ignore the old manual weather preference, including rain; keep visual Settings separate.
    retainedFarm = restoredFarm;
    w.setFarm?.(restoredFarm);
    retainedTractor = restoredTractor;
    w.setTractor?.(restoredTractor);
    retainedTeleport = restoredTeleport;
    w.setTeleport?.(restoredTeleport);
    const seeded = restoredFarm.needsWildTrees && !!w.seedWildTrees;
    w.seedWildTrees?.(restoredFarm, time);
    w.tiles.syncFarm?.(restoredFarm, time);
    w.tiles.refreshG({ c0: 0, r0: 0, c1: w.td.NX - 1, r1: w.td.NY - 1 });
    const savedTime = Number.isFinite(d.regrowAt) ? d.regrowAt : Date.parse(d.savedAt);
    w.restoreRegrowth?.(savedTime, time);
    return { ...d, farm: restoredFarm.exportState(), tiles: seeded ? w.tiles.exportState() : d.tiles };
  }
  return {
    serialize, load, validate,
    toLocal(slot = "myfarm_save") { localStorage.setItem(slot, JSON.stringify(serialize())); },
    fromLocal(slot = "myfarm_save") { const s = localStorage.getItem(slot); if (!s) return null; return load(JSON.parse(s)); },
  };
}
