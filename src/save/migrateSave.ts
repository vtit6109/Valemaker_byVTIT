import { FarmState } from '../systems/farming/farmState.ts';
import { getProcessingBuilding } from '../systems/processing/data.ts';
import { getBuilding } from '../systems/buildings/data.ts';
import { buildingKey, validBuildingCell } from '../systems/buildings/buildings.ts';

import { TractorState } from '../systems/tractor/tractor.ts';
import { FUEL_STATION } from '../systems/tractor/data.ts';

import { TeleportState } from '../systems/teleport/teleport.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';

import { SAVE_VERSION } from './saveVersion.js';
export { SAVE_VERSION };

const validRot = (rot: unknown) => Number.isInteger(rot) && (rot as number) >= 0 && (rot as number) <= 3;

/** v14 separates future nut/bamboo harvests. Existing mixed bean/vegetable stock stays intact. */
export function migrateSave(raw: unknown, now: number, assetIds?: readonly string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Bản lưu không hợp lệ');
  let data = { ...raw } as Record<string, any>;
  if (data.version == null || data.version === 1) {
    data = {
      ...data, version: 2, ponds: data.ponds ?? [], tiles: data.tiles ?? [], objects: data.objects ?? [],
      soil: data.soil ?? 0, unlock: data.unlock ?? 0, hour: data.hour ?? 9, weather: data.weather ?? 'sunny',
    };
  }
  if (![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, SAVE_VERSION].includes(data.version)) throw new Error('Phiên bản bản lưu không được hỗ trợ');
  data.unlock = data.unlock ?? 0;
  if (!Number.isSafeInteger(data.unlock) || data.unlock < 0) throw new Error('Mức mở vùng không hợp lệ');
  if (data.version === 2 && data.tiles == null) data.tiles = [];
  if (!Array.isArray(data.tiles) || data.tiles.length % 2) throw new Error('Dữ liệu ô đất không hợp lệ');
  const seen = new Set<number>();
  for (let k = 0; k < data.tiles.length; k += 2) {
    const id = data.tiles[k], state = data.tiles[k + 1];
    if (!Number.isSafeInteger(id) || id < 0 || seen.has(id) || !Number.isInteger(state) || state < 1 || state > 4) {
      throw new Error('Dữ liệu ô đất không hợp lệ');
    }
    seen.add(id);
  }
  if (data.version === 2) {
    // Save v2 chưa có ví: giữ mức chuyển đổi lịch sử, không áp dụng vốn farm mới.
    const farm = new FarmState(now, 200);
    // Preview seedlings had no crop type/timestamps: preserve their tilled land.
    const tiles = data.tiles.map((value: number, index: number) => index % 2 ? 1 : value);
    for (let k = 0; k < tiles.length; k += 2) farm.setTilled(tiles[k]);
    data = { ...data, version: 3, tiles, farm: farm.exportState() };
  }
  // Validate before SaveGame mutates the world. Unknown farm versions never reset to defaults.
  if (data.version >= 4 && (!data.farm || data.farm.version < 2)) throw new Error('Bản lưu v4 trở lên cần dữ liệu nông trại v2 trở lên');
  if (data.version >= 5 && (!data.farm || data.farm.version < 3)) throw new Error('Bản lưu v5 trở lên cần dữ liệu nông trại v3 trở lên');
  if (data.version >= 6 && data.farm?.version < 4) throw new Error('Bản lưu v6 trở lên cần dữ liệu nông trại v4 trở lên');
  if (data.version === 7 && data.farm?.version !== 5) throw new Error('Bản lưu v7 cần dữ liệu nông trại v5');
  if (data.version === 8 && data.farm?.version !== 6) throw new Error('Bản lưu v8 cần dữ liệu nông trại v6');
  if (data.version >= 9 && data.version <= 10 && data.farm?.version !== 6) throw new Error('Bản lưu v9–v10 cần dữ liệu nông trại v6');
  if (data.version === 11 && data.farm?.version !== 7) throw new Error('Bản lưu v11 cần dữ liệu nông trại v7');
  if (data.version === 12 && data.farm?.version !== 8) throw new Error('Bản lưu v12 cần dữ liệu nông trại v8');
  if (data.version === 13 && data.farm?.version !== 8) throw new Error('Bản lưu v13 cần dữ liệu nông trại v8');
  if (data.version === 14 && data.farm?.version !== 8) throw new Error('Bản lưu v14 cần dữ liệu nông trại v8');
  if (data.version === 15 && data.farm?.version !== 8) throw new Error('Bản lưu v15 cần dữ liệu nông trại v8');
  const questOptions = { now, assetIds };
  let farm = FarmState.importState(data.farm, questOptions);
  if (data.version < 14) {
    // Old stock has no provenance: never guess how much dau/rau came from trees.
    // Preserve every unit and explicit limit; new buckets inherit paid/custom capacity.
    const capacities = farm.inventory.exportState().capacities;
    for (const [resource, source] of [['hat', 'dau'], ['mang', 'rau']]) {
      if (!Object.hasOwn(capacities, resource) && farm.inventory.capacity(resource) !== farm.inventory.capacity(source)) {
        farm.inventory.setCapacity(resource, farm.inventory.capacity(source));
      }
    }
  }
  if (data.version < 15) {
    const snapshot = farm.exportState();
    snapshot.guide = { step: farm.level >= 3 ? 8 : 0, progress: [] };
    farm = FarmState.importState(snapshot, questOptions);
  }
  data.objects = data.objects ?? [];
  if (!Array.isArray(data.objects)) throw new Error('Danh sách công trình không hợp lệ');
  const producers = data.objects.filter(o => o && typeof o.item === 'string' && getBuilding(o.item));
  const positions = new Set<string>();
  for (const obj of producers) {
    const key = buildingKey(obj.c, obj.r);
    if (!validBuildingCell(obj.c, obj.r) || !validRot(obj.rot) || positions.has(key)) {
      throw new Error('Vị trí công trình không hợp lệ');
    }
    positions.add(key);
  }
  if (data.version < 8) {
    const savedTime = typeof data.savedAt === 'string' ? Date.parse(data.savedAt) : NaN;
    const cycleStartedAt = Math.max(farm.epoch, Number.isSafeInteger(savedTime) ? savedTime : now);
    const snapshot = farm.exportState();
    snapshot.buildings = producers.map(o => ({ item: o.item, c: o.c, r: o.r, cycleStartedAt }));
    farm = FarmState.importState(snapshot, questOptions);
    data = { ...data, version: 8, farm: farm.exportState() };
  }
  const stations: { item: string; c: number; r: number; rot: number }[] = data.objects.filter((o: any) => o?.item === FUEL_STATION.id);
  if (data.version < 9) {
    const savedTime = typeof data.savedAt === 'string' ? Date.parse(data.savedAt) : NaN;
    const start = Math.max(farm.epoch, Number.isSafeInteger(savedTime) ? savedTime : now);
    const tractor = new TractorState(start).exportState();
    tractor.stations = stations.map(o => ({ c: o.c, r: o.r, fuel: 0, updatedAt: start, remainderMs: 0 }));
    data = { ...data, version: 9, tractor };
  }
  const tractor = TractorState.importState(data.tractor).exportState();
  if (tractor.stations.length !== stations.length || tractor.stations.some(s => !stations.some(o =>
    o.c === s.c && o.r === s.r && validRot(o.rot)))) {
    throw new Error('Trạm xăng và lượng xăng lưu không khớp');
  }
  const posts = data.objects.filter((o: any) => o?.item === TELEPORT_POST.id);
  if (data.version < 10) {
    data = { ...data, version: 10, teleport: { version: 1, posts: posts.map((o: any, i: number) => ({ c: o.c, r: o.r, name: `Trụ ${i + 1}` })) } };
  }
  const teleport = TeleportState.importState(data.teleport).exportState();
  if (teleport.posts.length !== posts.length || teleport.posts.some(p => !posts.some((o: any) =>
    o.c === p.c && o.r === p.r && validRot(o.rot)))) {
    throw new Error('Trụ dịch chuyển và tên lưu không khớp');
  }
  if (data.version < 11 && farm.processingList().length) throw new Error('Bản lưu cũ không có hàng chờ chế biến');
  const processors = data.objects.filter((o: any) => o && typeof o.item === 'string' && getProcessingBuilding(o.item));
  const processing = farm.processingList();
  if (processing.length !== processors.length || processing.some(s => !processors.some((o: any) =>
    o.item === s.item && o.c === s.c && o.r === s.r && validRot(o.rot))) ||
    new Set(processors.map((o: any) => buildingKey(o.c, o.r))).size !== processors.length) {
    throw new Error('Công trình và hàng chờ chế biến không khớp');
  }
  if (data.version < 11) data = { ...data, version: 11, farm: farm.exportState() };
  const states = farm.buildingList();
  if (states.length !== producers.length || states.some(s => !producers.some(o => o.item === s.item && o.c === s.c && o.r === s.r))) {
    throw new Error('Công trình và chu kỳ sản xuất không khớp');
  }
  const farmIds = Array.from(farm.tileIds());
  if (farmIds.length !== seen.size || farmIds.some(id => !seen.has(id) || (!farm.getTile(id).tilled && !farm.getTile(id).perennial && !farm.getTile(id).animal && !farm.getTile(id).sprinkler))) {
    throw new Error('Ô đất và dữ liệu nông trại không khớp');
  }
  return { ...data, version: SAVE_VERSION, farm: farm.exportState() };
}
