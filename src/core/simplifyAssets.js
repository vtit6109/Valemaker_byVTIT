import { B } from '../engine/babylon.ts';
import { meshReductionRatio, weldColoredMesh, prepareMeshReduction } from './meshReduction.js';

// Called before any instance clones the source. Change geometry only: source
// identity, local transform, parent, material, visibility and collision flags stay.
export async function simplifyAsset(mesh, quality, timeoutMs = 8000) {
  const ratio = meshReductionRatio(mesh?.name, quality);
  const before = (mesh?.getTotalIndices() ?? 0) / 3;
  const started = performance.now();
  const report = applied => ({ name: mesh?.name, before, after: (mesh?.getTotalIndices() ?? 0) / 3,
    applied, elapsedMs: performance.now() - started });
  if (ratio === null || mesh.isDisposed()) return report(false);
  const scene = mesh.getScene();
  let work = null;
  try {
    const welded = weldColoredMesh(mesh.getVerticesData('position'), mesh.getVerticesData('color'), mesh.getIndices());
    const { core: data, details } = prepareMeshReduction(mesh.name, welded);
    const budget = Math.floor(before * ratio) * 3;
    if (!data.indices.length || details.indices.length >= budget) throw new Error('Protected details exceed budget');
    work = new B.Mesh(`${mesh.name}_simplification`, scene);
    work.setEnabled(false);
    work.setVerticesData('position', data.positions);
    work.setVerticesData('color', data.colors);
    work.setIndices(data.indices);
    const simplifier = new B.QuadraticErrorSimplification(work);
    // These assets fit in one batch; avoid many zero-delay timers during loading.
    simplifier.syncIterations = 50000;
    return await new Promise(resolve => {
      let settled = false;
      const finish = applied => { if (!settled) { settled = true; clearTimeout(timer); resolve(report(applied)); } };
      // Babylon has no error callback. A missing callback must not block startup;
      // a late result stays hidden and is discarded, never replacing live instances.
      const timer = setTimeout(() => {
        console.warn(`[ValeMaker] Giản lược ${mesh.name} quá lâu; giữ mô hình gốc.`);
        work.dispose(); finish(false); // a late callback still disposes its own candidate
      }, timeoutMs); // Generous: weak CPUs and busy loading must not silently skip reduction.
      try {
        simplifier.simplify({ quality: Math.min(1, (budget - details.indices.length) / data.indices.length), optimizeMesh: false }, candidate => {
          let applied = false;
          try {
            if (settled || scene.isDisposed || mesh.isDisposed()) return;
            const p = candidate.getVerticesData('position'), c = candidate.getVerticesData('color');
            const indices = candidate.getIndices(), count = candidate.getTotalIndices() + details.indices.length;
            if (!count || count > budget || !p?.every(Number.isFinite)
              || c?.length !== p.length / 3 * 4 || !c.every(Number.isFinite)
              || !indices?.length || indices.length % 3
              || !indices.every(i => Number.isInteger(i) && i >= 0 && i < p.length / 3)) throw new Error('Invalid simplification');
            const offset = p.length / 3;
            candidate.setVerticesData('position', [...p, ...details.positions]);
            candidate.setVerticesData('color', [...c, ...details.colors]);
            candidate.setIndices([...candidate.getIndices(), ...details.indices.map(i => i + offset)]);
            candidate.setVerticesData('normal', new Float32Array(candidate.getTotalVertices() * 3));
            candidate.convertToFlatShadedMesh();
            if (!candidate.getVerticesData('normal').every(Number.isFinite)) throw new Error('Invalid normals');
            candidate.geometry.applyToMesh(mesh);
            applied = true;
          } catch (error) {
            console.warn(`[ValeMaker] Không giản lược được ${mesh.name}; giữ mô hình gốc.`, error);
          } finally { candidate.dispose(); work.dispose(); finish(applied); }
        });
      } catch (error) {
        clearTimeout(timer); throw error;
      }
    });
  } catch (error) {
    work?.dispose();
    scene.getMeshByName(`${work?.name}Decimated`)?.dispose();
    console.warn(`[ValeMaker] Không giản lược được ${mesh.name}; giữ mô hình gốc.`, error);
    return report(false);
  }
}
