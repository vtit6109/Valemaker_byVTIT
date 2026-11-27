// Node-only renderer fixture: runtime Babylon still enters through its facade.
// NullEngine replaces the GPU solely in this test/measurement process.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
const hook = registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('@babylonjs/') && !specifier.endsWith('.js') ? specifier + '.js' : specifier, context);
} });
const facade = await import('../../src/engine/babylon.ts');
export const B = facade.B;
const { NullEngine } = facade;
hook.deregister();
const { createSky } = await import('../../src/sky/Sky.js');
const { createEnv } = await import('../../src/core/env.js');
const { TerrainData } = await import('../../src/world/terrain/TerrainData.js');
const { createTerrainMesh } = await import('../../src/world/terrain/TerrainMesh.js');
const { createRiverWater } = await import('../../src/world/water/RiverWater.js');
const { createTiles } = await import('../../src/world/Tiles.js');
const { createSurface } = await import('../../src/world/Surface.js');
const { createWalkables } = await import('../../src/world/Walkables.js');
const { createCropView } = await import('../../src/world/CropView.js');
const { collectWildTreeSites } = await import('../../src/world/wildTreeSites.js');
const { generateWildTrees } = await import('../../src/systems/farming/wildTrees.ts');
const { FarmState } = await import('../../src/systems/farming/farmState.ts');
const { createPlantAssets } = await import('../../src/core/plantAssets.js');
const { GRASS_DETAIL } = await import('../../src/world/grassChunks.js');
const { simplifyAsset } = await import('../../src/core/simplifyAssets.js');
export { GRASS_DETAIL };
const root = new URL('../../', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL('public/assets/data/' + name, root), 'utf8'));

// Load current or committed T-036 grass through the same facade. Only imports are adapted.
async function grassModules(baseline) {
  const modules = {};
  for (const file of ['Grass', 'FineGrass']) {
    const path = `src/world/${file}.js`;
    let source = baseline ? readFileSync(new URL('.t037-baseline/' + path, root), 'utf8') : readFileSync(new URL(path, root), 'utf8');
    source = source.replace(/import \{ B \} from [^;]+;/, 'const B = globalThis.__grassMeasurementB;');
    source = source.replace(/from (["'])(\.[^"']+)\1/g, (_, q, path) => `from ${q}${path === './Grass.js' ? modules.Grass : new URL(path, new URL('src/world/', root)).href}${q}`);
    modules[file] = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  }
  globalThis.__grassMeasurementB = B;
  const grass = await import(modules.Grass), fine = await import(modules.FineGrass);
  delete globalThis.__grassMeasurementB;
  return { ...grass, ...fine };
}

export async function graphicsScene(baseline = false, modelQuality = 'high') {
  const engine = new NullEngine({ renderWidth: 1920, renderHeight: 1080, textureSize: 512, deterministicLockstep: false });
  // Exercise hardware instancing, like the player's WebGL2 engine.
  engine.getCaps().instancedArrays = true;
  const scene = new B.Scene(engine), env = createEnv();
  const sky = createSky(scene, env); sky.update(0);
  async function glb(file) {
    const result = await B.SceneLoader.ImportMeshAsync('', '', readFileSync(new URL('public/assets/models/' + file, root)), scene, undefined, '.glb');
    const meshes = Object.fromEntries(result.meshes.filter(m => m.name !== '__root__').map(m => [m.name, m]));
    for (const m of Object.values(meshes)) { m.setEnabled(false); m.hasVertexAlpha = false; }
    return { ...result, meshes, root: result.meshes.find(m => m.name === '__root__') };
  }
  const data = json('map_v2_data.json'), td = new TerrainData(data);
  const terrain = createTerrainMesh(scene, td, env);
  const plain = new B.StandardMaterial('measurement', scene);
  plain.disableLighting = true;
  const river = createRiverWater(scene, data, plain);
  const bridge = await glb('bridge.glb');
  const reductions = [await simplifyAsset(bridge.meshes.Bridge_V2, modelQuality)];
  bridge.root.rotationQuaternion = B.Quaternion.Identity(); bridge.root.scaling.set(1, 1, -1);
  bridge.meshes.Bridge_V2.setEnabled(true); bridge.meshes.Bridge_V2.material = plain;
  const walkables = createWalkables(td); walkables.add(bridge.meshes.Bridge_Walk, { bridge: true });
  const tiles = createTiles(scene, td, terrain, null), surface = createSurface(scene, td);
  tiles.link({ surface });
  const now = 1800000000000;
  const assets = createPlantAssets(json('plant_models.json'), json('plant_models_full.json'), async file => {
    const { meshes } = await glb(file);
    if (file === 'tree_tre.glb') reductions.push(...await Promise.all(
      ['tree_tre_s2', 'tree_tre_s3'].map(name => simplifyAsset(meshes[name], modelQuality))));
    return meshes;
  }, () => {});
  const farm = new FarmState(now, undefined, 100, td.NX, assets.assetIds());
  const sites = collectWildTreeSites(td, data.water, { blocked: () => false, extraWater: () => null, deck: (x, z) => walkables.isDeck(x, z) });
  farm.initializeWildTrees(generateWildTrees(sites), now);
  await Promise.all([...new Set(farm.wildTreeList().map(t => t.plantId))].map(id => assets.ensure(id)));
  const crops = createCropView(scene, td, env, assets); crops.update(farm, now);
  tiles.syncFarm(farm, now);
  const playerPos = new B.Vector3(-8, td.hAt(-8, 10), 10);
  const farmer = await glb('char_farmer.glb');
  for (const [name, mesh] of Object.entries(farmer.meshes)) {
    if (!name.startsWith('tool_')) { mesh.setEnabled(true); mesh.material = plain; mesh.alwaysSelectAsActiveMesh = true; }
  }
  farmer.root.position.copyFrom(playerPos);
  // Same idle, no-rain world for all measurements; omit particles and postprocess GPU passes.
  const cam = new B.ArcRotateCamera('cam', -Math.PI / 2 - 0.3, 1.05, 16,
    new B.Vector3(-8, playerPos.y + 1.1, 10), scene);
  cam.minZ = .1; cam.maxZ = 2000;
  const { createGrass, createFineGrass } = await grassModules(baseline);
  const bushes = await glb('grass_bushes.glb');
  const grass = createGrass(scene, td, tiles, env, bushes.meshes);
  const fineGrass = createFineGrass(scene, td, tiles, terrain, env, bushes.meshes, { count: 0 });
  fineGrass.linkSurface(surface);
  // Count submitted geometry after real Babylon frustum/instance evaluation. No GPU/FPS claim.
  // Standard materials avoid shader readiness and texture loading in NullEngine.
  for (const mesh of scene.meshes) if (mesh.material) mesh.material = plain;
  async function measure(level, density = 1) {
    const q = GRASS_DETAIL[level];
    grass.build(q.bush * density); fineGrass.build(q.fine); grass.setDistance?.(q.distance);
    grass.update(playerPos); fineGrass.update(playerPos);
    for (const mesh of scene.meshes) if (mesh.name.startsWith('grass') || mesh.name.startsWith('fineGrass')) mesh.material = plain;
    for (let i = 0; i < 10; i++) { scene.render(); await new Promise(resolve => setTimeout(resolve, 10)); }
    const counts = { indices: 0, draws: 0, grassIndices: 0, fineIndices: 0 };
    const draw = engine.drawElementsType;
    engine.drawElementsType = (mode, start, count, instances = 1) => {
      counts.indices += count * instances; counts.draws++;
    };
    // Track grass through onBeforeDrawObservable, using actual render submissions.
    const observers = [];
    for (const mesh of scene.meshes) {
      const key = mesh.name.startsWith('fineGrass') ? 'fineIndices' : mesh.name.startsWith('grass') ? 'grassIndices' : null;
      if (key) observers.push([mesh, mesh.onBeforeDrawObservable.add(() => { counts[key] += mesh.subMeshes.reduce((n, sub) => n + sub.indexCount, 0); })]);
    }
    scene.render(); engine.drawElementsType = draw;
    for (const [mesh, observer] of observers) mesh.onBeforeDrawObservable.remove(observer);
    return counts;
  }
  return { engine, scene, td, tiles, terrain, grass, fineGrass, playerPos, cam, measure,
    reductions, assets, farm, crops, now, walkables, bridge,
    dispose() { scene.dispose(); engine.dispose(); } };
}
