import { getProcessingBuilding } from '../systems/processing/data.ts';
import { createPlantAssets } from './plantAssets.js';
import { loadGlb, fixGlbRoot } from './assets.js';
import { getBuilding } from '../systems/buildings/data.ts';
import { FUEL_STATION } from '../systems/tractor/data.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { getDecor } from '../systems/decor/data.ts';
import { readAssetJSON } from './assetLoading.js';

const warned = new Set();
export function warnMissingAsset(name) {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`[ValeMaker] Thiếu asset ${name}; bỏ qua hình hiển thị.`);
}

const readCatalog = file => readAssetJSON(`assets/data/${file}`);

// Omitting startupItems preserves the eager API used by the alternate world entry.
export async function loadFarmProps(scene, givenCatalog, startupItems = null) {
  const [original, extra, processingCatalog, decorCatalog, furnitureCatalog] = await Promise.all([
    givenCatalog ?? readCatalog('items.json'), readCatalog('farm_props.json'), readCatalog('farm_buildings.json'),
    readCatalog('decor.json'), readCatalog('furniture.json'),
  ]);
  const groups = [
    ['buildings.glb', original, false], ['farm_props.glb', extra, false],
    ['farm_buildings.glb', processingCatalog, false], ['decor.glb', decorCatalog, true],
    ['furniture.glb', furnitureCatalog, true],
  ];
  const meshes = {}, requests = new Map();
  const items = new Map(original.items.map(item => [item.id, item]));
  for (const item of extra.items) items.set(item.id, { ...item, placementEnabled: false });
  for (const item of processingCatalog.items) if (getProcessingBuilding(item.id)) items.set(item.id, { ...item, placementEnabled: true });
  for (const item of [...decorCatalog.items, ...furnitureCatalog.items]) {
    const def = getDecor(item.id);
    if (def) items.set(item.id, { ...item, ...def, placementEnabled: true, modelAvailable: true });
  }
  const catalog = { ...original, items: [...items.values()].map(item =>
    (getBuilding(item.id) || getProcessingBuilding(item.id) || item.id === FUEL_STATION.id || item.id === TELEPORT_POST.id)
      ? { ...item, placementEnabled: true } : item) };
  async function ensureGroup([file, metadata, optional]) {
    if (!requests.has(file)) requests.set(file, (async () => {
      let glb;
      try { glb = await loadGlb(scene, file); }
      catch (error) {
        if (!optional) { requests.delete(file); throw error; }
        warnMissingAsset(file); glb = { root: null, meshes: {} };
      }
      if (scene.isDisposed) { glb.root?.dispose(false, true); return glb; }
      if (glb.root) fixGlbRoot(glb.root);
      for (const mesh of Object.values(glb.meshes)) mesh.setEnabled(false);
      Object.assign(meshes, glb.meshes);
      for (const item of catalog.items) if (metadata.items.some(def => def.id === item.id) && getDecor(item.id)) {
        item.modelAvailable = !!meshes[item.mesh];
      }
      return glb;
    })());
    return requests.get(file);
  }
  const initial = startupItems === null ? groups : groups.filter(([file, metadata]) =>
    file === 'buildings.glb' || file === 'farm_props.glb' || metadata.items.some(item => startupItems.includes(item.id)));
  await Promise.all(initial.map(ensureGroup));
  return { catalog, meshes,
    buildings: await requests.get('buildings.glb'), props: await requests.get('farm_props.glb'),
    ensureItem: id => { const group = groups.find(([, metadata]) => metadata.items.some(item => item.id === id)); return group ? ensureGroup(group) : Promise.resolve(null); },
    loadRemaining: () => Promise.all(groups.map(ensureGroup)),
  };
}

export async function loadPlantAssets(scene, onReady, modelQuality = 'high') {
  const [original, full] = await Promise.all([
    readCatalog('plant_models.json'), readCatalog('plant_models_full.json'),
  ]);
  // JSON only at startup. A selected/planted type loads its own GLB once;
  // original definitions win on duplicate IDs to preserve the old visuals.
  return createPlantAssets(original, full, async file => {
    const glb = await loadGlb(scene, file, -1);
    if (scene.isDisposed) { glb.root?.dispose(false, true); return null; }
    fixGlbRoot(glb.root);
    for (const mesh of Object.values(glb.meshes)) mesh.setEnabled(false);
    if (file === 'tree_tre.glb') {
      // Dynamic: keeps Babylon out of Node tests that import this module.
      const { simplifyAsset } = await import('./simplifyAssets.js');
      await Promise.all(['tree_tre_s2', 'tree_tre_s3'].map(name => simplifyAsset(glb.meshes[name], modelQuality)));
      if (scene.isDisposed) { glb.root?.dispose(false, true); return null; }
    }
    return glb.meshes;
  }, warnMissingAsset, onReady);
}
