import test from 'node:test';
import assert from 'node:assert/strict';
import { graphicsScene, B } from './helpers/graphicsScene.mjs';

const namedMeshes = (world, prefix) => world.scene.meshes.filter(m => m.name.startsWith(prefix));
const submitted = meshes => meshes.reduce((sum, mesh) => sum + (mesh.isEnabled() ? mesh.subMeshes[0].indexCount : 0), 0);

test('T-037 renderer: asset thật, culling/chỉ số rỗng, rebuild, mask đào đất và bounds sau teleport', async () => {
  const world = await graphicsScene();
  const originals = new Map(), uploadedLengths = new Map();
  const updateIndices = B.Mesh.prototype.updateIndices;
  B.Mesh.prototype.updateIndices = function (indices, ...args) {
    if (this.name.startsWith('grass_') || this.name.startsWith('fineGrass_')) {
      if (!originals.has(this)) originals.set(this, this.getIndices().slice());
      uploadedLengths.set(this, indices.length);
    }
    return updateIndices.call(this, indices, ...args);
  };
  const checkIndices = () => {
    for (const [mesh, original] of originals) {
      if (mesh.isDisposed()) continue;
      assert.deepEqual(mesh.getIndices(), original, `${mesh.name}: mảng chỉ số CPU gốc được giữ nguyên`);
      assert.equal(uploadedLengths.get(mesh), mesh.subMeshes[0].indexCount, `${mesh.name}: chỉ upload phần chỉ số dùng để vẽ`);
      if (mesh.subMeshes[0].indexCount === 0) assert.equal(mesh.isEnabled(), false, `${mesh.name}: chunk rỗng bị tắt`);
    }
  };
  try {
    const measured = await world.measure('medium');
    checkIndices();
    const tall = namedMeshes(world, 'grass_'), fine = namedMeshes(world, 'fineGrass_');
    assert.ok(tall.length > 4 && fine.length >= 4);
    assert.ok(tall.every(m => !m.alwaysSelectAsActiveMesh && m.cullingStrategy === B.Mesh.CULLINGSTRATEGY_STANDARD));
    assert.ok(fine.every(m => !m.alwaysSelectAsActiveMesh && m.cullingStrategy === B.Mesh.CULLINGSTRATEGY_STANDARD));
    // Original full-map indices are retained in CPU geometry; only submissions are culled.
    const fullTall = tall.reduce((n, m) => n + m.getTotalIndices(), 0);
    const fullFine = fine.reduce((n, m) => n + m.getTotalIndices(), 0);
    const unchanged = measured.indices - measured.grassIndices - measured.fineIndices;
    assert.ok(measured.indices <= (unchanged + fullTall + fullFine) / 2, 'mức Vừa giảm ít nhất 50% trên cùng cảnh');
    assert.ok(measured.draws < 150);
    for (const mesh of tall) {
      const positions = mesh.getVerticesData('position'), b = mesh.getBoundingInfo().boundingBox;
      for (let i = 0; i < positions.length; i += 3) {
        assert.ok(positions[i] >= b.minimum.x && positions[i] <= b.maximum.x);
        assert.ok(positions[i + 1] >= b.minimum.y && positions[i + 1] <= b.maximum.y);
        assert.ok(positions[i + 2] >= b.minimum.z && positions[i + 2] <= b.maximum.z);
      }
    }
    const originalFine = submitted(fine);
    assert.ok(originalFine > 0 && originalFine < fullFine);
    // Standing still does not upload either index buffer again.
    let uploads = 0;
    const update = world.engine.updateDynamicIndexBuffer;
    world.engine.updateDynamicIndexBuffer = (...args) => { uploads++; return update.apply(world.engine, args); };
    world.grass.update(world.playerPos); world.fineGrass.update(world.playerPos);
    assert.equal(uploads, 0);
    // Fine mask changes with terrain/surface; removing the mask drops only zero-size blades.
    const originalMask = world.td.GR.slice(); world.td.GR.fill(0);
    world.td.notify({ c0: 0, r0: 0, c1: world.td.NX - 1, r1: world.td.NY - 1 });
    world.fineGrass.update(world.playerPos);
    assert.ok(submitted(fine) < originalFine * .03);
    checkIndices();
    world.td.GR.set(originalMask);
    world.td.notify({ c0: 0, r0: 0, c1: world.td.NX - 1, r1: world.td.NY - 1 });
    world.fineGrass.update(world.playerPos);
    assert.equal(submitted(fine), originalFine);
    checkIndices();
    // Actual vertex uniforms still share the cultivation texture; no second tile state.
    assert.equal(world.grass.material._textures.tileTex, world.tiles.tex);
    assert.equal(world.fineGrass.material._textures.tileTex, world.tiles.tex);
    for (const [x, z] of [[70, -45], [-80, 60], [2000, 2000], [-8, 10]]) {
      world.playerPos.set(x, world.td.hAt(x, z), z);
      world.grass.update(world.playerPos); world.fineGrass.update(world.playerPos);
      checkIndices();
      for (const mesh of fine) {
        const inst = mesh.getVerticesData('inst'), b = mesh.getBoundingInfo().boundingBox;
        for (let i = 0; i < inst.length; i += 4) {
          const ox = inst[i] + Math.floor((x - inst[i]) / 44 + .5) * 44;
          const oz = inst[i + 1] + Math.floor((z - inst[i + 1]) / 44 + .5) * 44;
          assert.ok(ox >= b.minimum.x && ox <= b.maximum.x && oz >= b.minimum.z && oz <= b.maximum.z);
          const y = world.td.hAt(ox, oz);
          assert.ok(y >= b.minimum.y && y <= b.maximum.y);
        }
      }
    }
    world.grass.build(.45); world.grass.update(world.playerPos);
    assert.ok(tall.every(m => m.isDisposed()));
    assert.ok(namedMeshes(world, 'grass_').reduce((n, m) => n + m.getTotalIndices(), 0) < fullTall);
    world.fineGrass.build(0); assert.equal(namedMeshes(world, 'fineGrass_').length, 0);
    world.fineGrass.build(4000); world.fineGrass.update(world.playerPos);
    assert.equal(submitted(namedMeshes(world, 'fineGrass_')), originalFine);
    checkIndices();
  } finally { B.Mesh.prototype.updateIndices = updateIndices; world.dispose(); }
});
