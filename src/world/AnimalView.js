import { createFarmInstances } from './CropView.js';

// No animal models in plant_models.json yet. Saved animals keep all gameplay via FarmState.
// Future entries under "animals": {model, mesh, icon}; no code-built body/status meshes.
export function createAnimalView(scene, td, env, assets) {
  const instances = createFarmInstances(scene, env, 'animals');
  function update(farm) {
    const entries = [];
    for (const id of farm.tileIds()) {
      const animal = farm.getTile(id).animal, asset = animal && assets.get(animal.animalId);
      if (animal && !asset) void assets.ensure(animal.animalId);
      if (!asset) continue;
      const [x, z] = td.cellCenter(id % td.NX, Math.floor(id / td.NX));
      entries.push({ id, source: asset.sources[0], x, y: td.hAt(x, z), z, yaw: 0 });
    }
    instances.update(entries);
  }
  return { update };
}
