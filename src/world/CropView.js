import { B } from '../engine/babylon.ts';
import { GLSL_ENV, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from '../core/shaderlib.js';
import { warnMissingAsset } from '../core/farmAssets.js';
import { treeStage } from '../systems/farming/perennials.ts';
import { wildTreeOffset, wildTreeVariation } from '../systems/farming/wildTrees.ts';
import { ripenessMarker, showRipenessMarker } from '../systems/farming/ripeness.ts';
import { getPlant } from '../systems/farming/data.ts';

B.Effect.ShadersStore.cropVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;attribute vec4 color;
uniform mat4 world;uniform mat4 viewProjection;
#ifdef INSTANCES
attribute vec4 world0;attribute vec4 world1;attribute vec4 world2;attribute vec4 world3;
#endif
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;
void main(){
 mat4 model=world;
 #ifdef INSTANCES
 model=mat4(world0,world1,world2,world3);
 #endif
 vec4 p=model*vec4(position,1.);vPos=p.xyz;
 vec3 scale2=vec3(dot(model[0].xyz,model[0].xyz),dot(model[1].xyz,model[1].xyz),dot(model[2].xyz,model[2].xyz));
 vN=normalize(mat3(model)*(normal/scale2));
 vCol=pow(max(color.rgb,vec3(0.)),vec3(1./2.2));gl_Position=viewProjection*p;
}`;
B.Effect.ShadersStore.cropFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;
${GLSL_ENV}
${GLSL_LOCKED}
void main(){
 vec3 N=normalize(vN);if(dot(N,camPos-vPos)<0.)N=-N;
 vec3 c=vCol*mix(1.,0.72,wetness);
 vec3 lit=c*(ambient(N)+sunColor*max(dot(N,sunDir),0.)*cloudShade(vPos.xz));
 gl_FragColor=vec4(applyFog(applyLockedFog(lit,vPos.xz),vPos,1.),1.);
}`;

// Reused by plants, sprinklers and future animal assets. Each GLB source has one pool.
export function createFarmInstances(scene, env, name) {
  const groups = new Map();
  let previous = new Map(), next = new Map();
  const changed = new Set();
  const scale = new B.Vector3(1, 1, -1), position = new B.Vector3();
  const rotation = B.Quaternion.Identity(), matrix = B.Matrix.Identity();
  const material = new B.ShaderMaterial(`${name}_mat`, scene, 'crop', {
    attributes: ['position', 'normal', 'color'],
    uniforms: ['world', 'viewProjection', ...ENV_UNIFORMS, ...LOCKED_UNIFORMS], samplers: ['cloudTex', 'lockedTex'],
  });
  material.backFaceCulling = false;
  env.materials.push(material);

  function groupFor(source) {
    if (groups.has(source)) return groups.get(source);
    const mesh = source.clone(`${name}_${source.name}`, null);
    mesh.parent = null; mesh.position.setAll(0); mesh.scaling.setAll(1);
    mesh.rotationQuaternion = null; mesh.rotation.setAll(0);
    mesh.material = material; mesh.isPickable = false; mesh.setEnabled(false);
    // The instance matrices include the glTF z-flip; no source/root transform is applied twice.
    const group = { mesh, buffer: new Float32Array(16), uploaded: null, capacity: 1 };
    groups.set(source, group);
    return group;
  }

  function update(entries) {
    next.clear(); changed.clear();
    for (const entry of entries) {
      next.set(entry.id, entry);
      const old = previous.get(entry.id);
      if (!old || old.source !== entry.source || old.y !== entry.y || old.x !== entry.x || old.z !== entry.z || old.yaw !== entry.yaw ||
        old.scale !== entry.scale || old.pitch !== entry.pitch || old.roll !== entry.roll) {
        changed.add(entry.source);
        if (old) changed.add(old.source);
      }
    }
    for (const [id, old] of previous) if (!next.has(id)) changed.add(old.source);
    for (const source of changed) {
      const group = groupFor(source);
      let count = 0;
      for (const entry of next.values()) if (entry.source === source) count++;
      if (count > group.capacity) {
        group.capacity = 2 ** Math.ceil(Math.log2(count));
        group.buffer = new Float32Array(group.capacity * 16);
      }
      let offset = 0;
      for (const entry of next.values()) {
        if (entry.source !== source) continue;
        position.set(entry.x, entry.y, entry.z);
        const size = entry.scale ?? 1;
        scale.set(size, size, -size);
        B.Quaternion.RotationYawPitchRollToRef(entry.yaw ?? 0, entry.pitch ?? 0, entry.roll ?? 0, rotation);
        B.Matrix.ComposeToRef(scale, rotation, position, matrix);
        matrix.copyToArray(group.buffer, offset); offset += 16;
      }
      if (count) {
        if (group.uploaded !== group.buffer) {
          group.mesh.thinInstanceSetBuffer('matrix', group.buffer, 16, false);
          group.uploaded = group.buffer;
        } else group.mesh.thinInstanceBufferUpdated('matrix');
        group.mesh.thinInstanceCount = count;
        group.mesh.thinInstanceRefreshBoundingInfo();
      } else group.mesh.thinInstanceCount = 0;
      group.mesh.setEnabled(count > 0);
    }
    const spare = previous; previous = next; next = spare;
  }
  return { update };
}

export function plantStage(progress) {
  return progress >= 1 ? 3 : progress >= 0.5 ? 2 : progress > 0 ? 1 : 0;
}

function createRipenessMarkers(scene) {
  // Placeholder symbol: two shared discs and an expandable instance pool.
  const markers = [], markerSources = ['soon', 'ripe'].map((state) => {
    const mesh = B.MeshBuilder.CreateDisc(`ripeness_${state}`, { radius: 0.19, tessellation: 4 }, scene);
    const mat = new B.StandardMaterial(`ripeness_${state}_mat`, scene);
    mat.disableLighting = true; mat.emissiveColor = state === 'ripe' ? new B.Color3(1, 0.72, 0.05) : new B.Color3(0.92, 0.98, 0.78);
    mat.alpha = 1; mat.backFaceCulling = false;
    mesh.material = mat; mesh.isVisible = false; mesh.isPickable = false;
    return mesh;
  });
  const markerPools = [[], []];
  const animate = scene.onBeforeRenderObservable.add(() => {
    const bob = Math.sin(performance.now() * 0.004) * 0.07;
    for (const marker of markers) if (marker.ripe) marker.mesh.position.y = marker.y + bob;
  });
  scene.onDisposeObservable.add(() => {
    scene.onBeforeRenderObservable.remove(animate);
    for (const pool of markerPools) for (const mesh of pool) mesh.dispose();
    for (const source of markerSources) { source.material.dispose(); source.dispose(); }
  });
  return { update(rows) {
    markers.length = 0;
    const counts = [0, 0];
    for (const row of rows) {
      if (!row.shown || !row.source || row.marker === 'unripe') continue;
      const type = row.marker === 'ripe' ? 1 : 0, index = counts[type]++, pool = markerPools[type];
      if (!pool[index]) {
        const mesh = markerSources[type].createInstance(`ripeness_${type}_${index}`);
        mesh.billboardMode = B.Mesh.BILLBOARDMODE_ALL; mesh.isPickable = false;
        pool.push(mesh);
      }
      const mesh = pool[index], bounds = row.source.getBoundingInfo().boundingBox;
      const y = row.entry.y + Math.max(0.5, bounds.maximum.y * (row.entry.scale ?? 1)) + (type ? 0.2 : 0.08); // sắp chín đặt thấp hơn
      mesh.position.set(row.entry.x, y, row.entry.z);
      mesh.scaling.setAll(type ? 1 : 0.8); mesh.setEnabled(true);
      markers.push({ mesh, y, ripe: !!type });
    }
    for (let type = 0; type < 2; type++) for (let i = counts[type]; i < markerPools[type].length; i++) markerPools[type][i].setEnabled(false);
  } };
}

/**
 * `near(x, z)` (T-053, tùy chọn): chỉ tải GLB của cây/cây trồng gần camera; cây xa xin tải khi
 * camera tới gần hoặc thu nhỏ ra. Không truyền thì tải hết như cũ.
 */
export function createCropView(scene, td, env, assets, near = null) {
  const instances = createFarmInstances(scene, env, 'plants');
  const markerPool = createRipenessMarkers(scene);
  let lastFarm = null, revision = -1, worldRevision = -1;
  let rows = [], waiting = [];
  function update(farm, now, world = 0, unlock = 0) {
    let changed = lastFarm !== farm || revision !== farm.revision || worldRevision !== world;
    let markerChanged = false;
    if (changed) {
      lastFarm = farm; revision = farm.revision; worldRevision = world;
      rows = []; waiting = [];
      const wild = new Map((farm.wildTreeList() ?? []).filter(t => !t.dug).map(t => [t.id, t]));
      for (const id of farm.tileIds()) {
        const tile = farm.getTile(id), plant = tile.crop ?? tile.perennial;
        if (!plant) continue;
        const plantId = plant.cropId ?? plant.plantId;
        const asset = assets.get(plantId);
        let [x, z] = td.cellCenter(id % td.NX, Math.floor(id / td.NX));
        if (!asset) {
          // Old tree saves remain playable without drawing replacement geometry.
          if (!near || near(x, z)) void assets.ensure(plantId); else waiting.push({ plantId, x, z });
          continue;
        }

        // Stable pseudo-random yaw: independent of frame time, save/load and other planted cells.
        const yaw = ((Math.imul(id + 1, 2654435761) >>> 0) / 4294967296) * Math.PI * 2;
        const wildTree = wild.get(id);
        const variation = wildTree ? wildTreeVariation(id) : { yaw, scale: 1 };
        if (wildTree) { const offset = wildTreeOffset(id); x += offset.x; z += offset.z; }
        const waterYaw = wildTree?.waterYaw;
        // 5 degrees toward the water, independent of the random turn around the trunk.
        const lean = waterYaw === undefined ? 0 : 0.087;
        const direction = (waterYaw ?? 0) - variation.yaw;
        rows.push({ id, asset, plant, wildTree: !!wildTree, requiredLevel: getPlant(plantId).requiredLevel, source: null, entry: { id, source: null, x, y: td.hAt(x, z), z, ...variation,
          pitch: lean * Math.cos(direction), roll: -lean * Math.sin(direction) } });
      }
    }
    // Cây chưa tải ở xa: xét lại mỗi lượt 1 Hz; tải xong thì world revision đổi và dựng lại danh sách.
    for (let i = waiting.length - 1; i >= 0; i--) {
      const tree = waiting[i];
      if (near(tree.x, tree.z)) { waiting.splice(i, 1); void assets.ensure(tree.plantId); }
    }
    // Check time-dependent stages at 1 Hz, but rebuild instance lists only on changes.
    for (const row of rows) {
      const stage = row.asset.kind === 'tree' ? treeStage(row.plant, now, farm.epoch) : plantStage(farm.growthAt(row.id, now));
      const source = row.asset.sources[stage];
      if (source !== row.source) { row.source = source; row.entry.source = source; changed = true; }
      const progress = row.asset.kind === 'tree' ? (stage === 3 ? 1 : 0) : farm.growthAt(row.id, now);
      // Trees only show a symbol when fruit is actually available.
      const marker = !showRipenessMarker(row.wildTree, farm.level, row.requiredLevel, row.wildTree ? td.ZN[row.id] : 0, unlock) ? 'unripe' : row.asset.kind === 'tree' ? (progress >= 1 ? 'ripe' : 'unripe') :
        ripenessMarker(progress, farm.growthAt(row.id, now + 30000) >= 1 ? 30 : Infinity);
      if (marker !== row.marker) { row.marker = marker; markerChanged = true; }
    }
    if (changed) publish();
    else if (markerChanged) markerPool.update(rows);
  }
  // T-054: cây ngoài tầm camera không vẽ (cùng tầm với tải). Chỉ gửi lại pool khi có cây đổi trạng thái.
  function publish() {
    for (const row of rows) row.shown = !near || near(row.entry.x, row.entry.z);
    // Fresh entries preserve the previous transform/source snapshot in the pool.
    const entries = rows.filter(row => row.source && row.shown).map(row => ({ ...row.entry }));
    instances.update(entries);
    markerPool.update(rows);
  }
  /** Gọi khi camera đi/thu phóng đáng kể (main.js giới hạn tần suất). */
  function cull() {
    if (!near) return;
    for (const row of rows) if (row.shown !== near(row.entry.x, row.entry.z)) { publish(); return; }
  }
  return { update, cull };
}

export function createSprinklerView(scene, td, env, props) {
  const item = props.catalog.items.find(item => item.id === 'bld_voi_tuoi_1x1');
  const source = props.meshes[item?.mesh];
  if (!source) warnMissingAsset('farm_props.glb/bld_voi_tuoi_1x1');
  const instances = createFarmInstances(scene, env, 'sprinklers');
  function update(farm) {
    if (!source) return;
    const entries = [];
    for (const id of farm.tileIds()) {
      if (!farm.getTile(id).sprinkler) continue;
      const [x, z] = td.cellCenter(id % td.NX, Math.floor(id / td.NX));
      entries.push({ id, source, x, y: td.hAt(x, z), z, yaw: 0 });
    }
    instances.update(entries);
  }
  return { update };
}
