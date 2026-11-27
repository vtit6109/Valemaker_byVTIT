import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meshReductionRatio, weldColoredMesh, prepareMeshReduction } from '../src/core/meshReduction.js';
import { graphicsScene, B } from './helpers/graphicsScene.mjs';
const { simplifyAsset } = await import('../src/core/simplifyAssets.js');
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { harvestPerennial } from '../src/systems/farming/perennials.ts';

const snapshot = mesh => ({ geometry: mesh.geometry, parent: mesh.parent, material: mesh.material,
  position: mesh.position.asArray(), rotation: mesh.rotationQuaternion?.asArray(), scale: mesh.scaling.asArray(),
  enabled: mesh.isEnabled(), visible: mesh.isVisible, pickable: mesh.isPickable });
const rgbaSet = mesh => {
  const data = mesh.getVerticesData('color'), result = new Set();
  for (let i = 0; i < data.length; i += 4) result.add(Array.from(data.slice(i, i + 4)).join(','));
  return result;
};
const triangles = data => {
  const result = new Set();
  for (let i = 0; i < data.indices.length; i += 3) {
    result.add(data.indices.slice(i, i + 3).map(index => [
      ...data.positions.slice(index * 3, index * 3 + 3), ...data.colors.slice(index * 4, index * 4 + 4),
    ].map(v => v.toFixed(5)).join(',')).sort().join(';'));
  }
  return result;
};
const vertexData = mesh => ({ positions: Array.from(mesh.getVerticesData('position')),
  colors: Array.from(mesh.getVerticesData('color')), indices: Array.from(mesh.getIndices()) });
const checkProtected = (original, reduced) => {
  const data = vertexData(original), welded = weldColoredMesh(data.positions, data.colors, data.indices);
  const { details } = prepareMeshReduction(original.name, welded);
  assert.ok(details.indices.length > 0);
  const faces = triangles(vertexData(reduced));
  for (const face of triangles(details)) assert.ok(faces.has(face), 'giữ nguyên từng mặt lá/giấy đèn lồng');
};

test('T-039: chỉ Thấp/Vừa và hai stage tre/cầu được giảm', () => {
  for (const quality of ['low', 'medium']) {
    for (const stage of [2, 3]) assert.equal(meshReductionRatio(`tree_tre_s${stage}`, quality), .48);
    assert.equal(meshReductionRatio('Bridge_V2', quality), .39);
  }
  for (const quality of ['high', 'custom', undefined]) assert.equal(meshReductionRatio('Bridge_V2', quality), null);
  for (const name of ['Bridge_Walk', 'tree_tre_s0', 'tree_tre_s1', 'tree_tao_s3']) assert.equal(meshReductionRatio(name, 'medium'), null);
});

test('T-039: weld bỏ mặt trùng/đỉnh rời, giữ ranh giới RGBA và không sửa đầu vào', () => {
  const p = [0,0,0, 1,0,0, 0,1,0, 0,0,0, 1,0,0, 0,1,0, 0,0,0];
  const c = Array.from({ length: 7 }, (_, i) => [1,.5,0,i === 6 ? 0 : 1]).flat();
  const indices = [0,1,2, 3,4,5, 5,4,3, 0,3,1, 6,1,2];
  const original = structuredClone({ p, c, indices });
  const out = weldColoredMesh(p, c, indices);
  assert.equal(out.positions.length, 12);
  assert.deepEqual(out.indices, [0,1,2, 3,1,2]);
  assert.deepEqual(out.colors.slice(-4), [1,.5,0,0]);
  assert.deepEqual({ p, c, indices }, original);
  assert.throws(() => weldColoredMesh([NaN,0,0], [1,1,1,1], [0,0,0]));
  assert.throws(() => weldColoredMesh(p, c, [0,1,99]));
  assert.throws(() => weldColoredMesh(p, [], indices));
});

test('T-039 renderer: geometry thật giảm, màu/transform/đi cầu giữ nguyên, thin instance đủ stage sau thu hoạch', async () => {
  const world = await graphicsScene(false, 'medium');
  try {
    assert.equal(world.reductions.length, 3);
    for (const r of world.reductions) {
      assert.equal(r.applied, true);
      assert.ok(r.after <= r.before * (r.name === 'Bridge_V2' ? .4 : .5));
    }
    const glb = await B.SceneLoader.ImportMeshAsync('', '', readFileSync('public/assets/models/tree_tre.glb'), world.scene, undefined, '.glb');
    for (const original of glb.meshes) {
      original.setEnabled(false);
      if (!original.name.startsWith('tree_tre_s')) continue;
      const reduced = world.assets.get('tre').sources[Number(original.name.at(-1))];
      const palette = rgbaSet(original);
      for (const color of rgbaSet(reduced)) assert.ok(palette.has(color), 'giữ nguyên màu RGBA gốc');
      if (original.name.endsWith('2') || original.name.endsWith('3')) {
        checkProtected(original, reduced);
        const before = snapshot(original);
        assert.equal((await simplifyAsset(original, 'low')).applied, true);
        assert.ok(original.getTotalIndices() <= reduced.getTotalIndices());
        for (const key of ['parent', 'material', 'position', 'rotation', 'scale', 'enabled', 'visible', 'pickable']) {
          assert.deepEqual(snapshot(original)[key], before[key]);
        }
      }
      if (original.name.endsWith('0') || original.name.endsWith('1')) {
        assert.deepEqual(reduced.getIndices(), original.getIndices());
        assert.deepEqual(reduced.getVerticesData('position'), original.getVerticesData('position'));
      }
      const normals = reduced.getVerticesData('normal');
      assert.equal(normals.length, reduced.getTotalVertices() * 3);
      assert.ok(normals.every(Number.isFinite));
      const before = snapshot(original), after = snapshot(reduced);
      for (const key of ['position', 'rotation', 'scale']) assert.deepEqual(after[key], before[key]);
    }
    const rawBridge = await B.SceneLoader.ImportMeshAsync('', '', readFileSync('public/assets/models/bridge.glb'), world.scene, undefined, '.glb');
    const originalBridge = rawBridge.meshes.find(m => m.name === 'Bridge_V2');
    for (const m of rawBridge.meshes) m.setEnabled(false);
    checkProtected(originalBridge, world.bridge.meshes.Bridge_V2);
    const originalPalette = rgbaSet(originalBridge);
    for (const color of rgbaSet(world.bridge.meshes.Bridge_V2)) assert.ok(originalPalette.has(color));
    const walk = world.bridge.meshes.Bridge_Walk, before = snapshot(walk);
    const positions = Array.from(walk.getVerticesData('position')), indices = Array.from(walk.getIndices());
    assert.equal((await simplifyAsset(walk, 'low')).applied, false);
    assert.deepEqual(snapshot(walk), before);
    assert.deepEqual(Array.from(walk.getVerticesData('position')), positions);
    assert.deepEqual(Array.from(walk.getIndices()), indices);
    const matrix = walk.computeWorldMatrix(true);
    for (let i = 0; i <= 100; i++) {
      const point = B.Vector3.TransformCoordinates(new B.Vector3(-5 + i / 10, 0, 0), matrix);
      assert.equal(world.walkables.isDeck(point.x, point.z), true);
      const expected = .06 + .8 * (1 - ((-5 + i / 10) / 5) ** 2);
      assert.ok(Math.abs(world.walkables.groundY(point.x, point.z) - expected) < .01);
    }
    const id = 0, epoch = world.now;
    const plant = { plantId: 'tre', plantedAt: epoch, updatedAt: epoch, cycleStartedAt: epoch,
      wetUntil: epoch, wetMs: 0, lastHarvestedSeason: -1 };
    const farm = { revision: 0, epoch, wildTreeList: () => [], tileIds: () => [id],
      getTile: () => ({ perennial: plant }) };
    for (const [time, stage] of [[0,0], [.4,1], [.8,2], [1,3]]) {
      world.crops.update(farm, epoch + time * SEASON_MS);
      const mesh = world.scene.getMeshByName(`plants_tree_tre_s${stage}`);
      assert.ok(mesh.isEnabled()); assert.equal(mesh.thinInstanceCount, 1);
      assert.equal(mesh.geometry, world.assets.get('tre').sources[stage].geometry);
    }
    harvestPerennial(plant, epoch + SEASON_MS, epoch); farm.revision++;
    world.crops.update(farm, epoch + SEASON_MS);
    assert.equal(world.scene.getMeshByName('plants_tree_tre_s3').isEnabled(), false);
    assert.equal(world.scene.getMeshByName('plants_tree_tre_s2').isEnabled(), true);
    assert.ok(!world.scene.meshes.some(m => m.name.includes('simplification')));
  } finally { world.dispose(); }
});

test('T-039: Cao bỏ qua; lỗi/timeout/kết quả đến muộn giữ mesh gốc, dọn mesh tạm', async () => {
  const world = await graphicsScene();
  const implementation = B.QuadraticErrorSimplification.prototype.simplify;
  const warn = console.warn; console.warn = () => {};
  try {
    const mesh = world.bridge.meshes.Bridge_V2, original = snapshot(mesh);
    assert.equal((await simplifyAsset(mesh, 'high')).applied, false);
    assert.deepEqual(snapshot(mesh), original);
    for (const failure of ['throw', 'invalid', 'late']) {
      let complete;
      B.QuadraticErrorSimplification.prototype.simplify = function (_, callback) {
        if (failure === 'throw') throw new Error('test failure');
        const candidate = new B.Mesh('invalid_candidate', world.scene);
        candidate.isVisible = false;
        if (failure === 'late') complete = () => callback(candidate);
        else callback(candidate);
      };
      assert.equal((await simplifyAsset(mesh, 'low', 20)).applied, false);
      assert.deepEqual(snapshot(mesh), original);
      complete?.();
      assert.deepEqual(snapshot(mesh), original);
      assert.ok(!world.scene.meshes.some(m => m.name.includes('simplification') || m.name === 'invalid_candidate'));
    }
  } finally {
    B.QuadraticErrorSimplification.prototype.simplify = implementation;
    console.warn = warn; world.dispose();
  }
});
