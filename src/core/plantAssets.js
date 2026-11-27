// Metadata is available immediately for icons/availability. Meshes are only
// requested by ensure(), never by a picker/quest reading metadata.
export function createPlantAssets(original, full, loadModel, warn, onReady = () => {}) {
  const definitions = new Map(Object.entries({
    ...Object.fromEntries(Object.entries(full.plants).filter(([, def]) => def.kind !== 'mineral')),
    ...original.plants, ...(original.animals ?? {}),
  }).filter(([, def]) => def.model && def.icon &&
    (Array.isArray(def.stages) ? def.stages.length === 4 && def.stages.every(Boolean) : def.mesh)));
  const models = new Map(), requests = new Map(), ready = new Map(), failed = new Set();
  async function load(id, def) {
    try {
      if (!models.has(def.model)) models.set(def.model, Promise.resolve().then(() => loadModel(def.model)));
      const meshes = await models.get(def.model);
      if (!meshes) { failed.add(id); return null; } // Includes a disposed scene.
      const names = def.stages ?? [def.mesh];
      const missing = names.filter(name => !meshes[name]);
      if (missing.length) {
        failed.add(id);
        missing.forEach(name => warn(`${def.model}/${name}`));
        return null;
      }
      const asset = { ...def, sources: names.map(name => meshes[name]) };
      ready.set(id, asset);
      return asset;
    } catch {
      failed.add(id);
      warn(def.model);
      return null; // Cache failures too: no repeated requests every farm tick.
    }
  }
  return {
    assetIds: () => [...definitions.keys()],
    hasAsset: id => definitions.has(id),
    definition: id => definitions.get(id),
    get: id => ready.get(id),
    failed: id => failed.has(id),
    ensure(id) {
      const def = definitions.get(id);
      if (!def) return Promise.resolve(null);
      if (!requests.has(id)) requests.set(id, load(id, def).then(asset => {
        if (asset) onReady(id); // Render as soon as sources exist, without a farm tick delay.
        return asset;
      }));
      return requests.get(id);
    },
  };
}
