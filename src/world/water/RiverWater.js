// River ribbon + the natural pond and lake, exported from Blender.
// These keep their level fixed; dug ponds live in PondWater.js.
import { B } from "../../engine/babylon.ts";

export function createRiverWater(scene, data, material) {
  const W = data.water, nv = W.v.length / 3;
  const wp = new Float32Array(nv * 3), wuv = new Float32Array(nv * 2), wfl = new Float32Array(nv), wst = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    wp[i * 3] = W.v[i * 3]; wp[i * 3 + 1] = W.v[i * 3 + 2]; wp[i * 3 + 2] = W.v[i * 3 + 1];
    wuv[i * 2] = W.uv[i * 2]; wuv[i * 2 + 1] = W.uv[i * 2 + 1];
  }
  // The river ribbon comes first (left/right vertex pairs), the two natural ponds last (96 verts each).
  const ribbonN = nv - 192;
  for (let i = 0; i < ribbonN; i++) {
    wfl[i] = 1;
    const p = Math.floor(i / 2), q = Math.min(p + 1, ribbonN / 2 - 1), pr = Math.max(p - 1, 0);
    const a = pr * 2, b = q * 2;
    const dy = Math.abs(wp[b * 3 + 1] - wp[a * 3 + 1]), dh = Math.hypot(wp[b * 3] - wp[a * 3], wp[b * 3 + 2] - wp[a * 3 + 2]) + 1e-3;
    wst[i] = Math.min(dy / dh, 1.5);
  }
  const engine = scene.getEngine();
  const mesh = new B.Mesh("river", scene);
  mesh.setVerticesData("position", wp); mesh.setVerticesData("uv", wuv);
  mesh.setVerticesBuffer(new B.VertexBuffer(engine, wfl, "flow", false, false, 1));
  mesh.setVerticesBuffer(new B.VertexBuffer(engine, wst, "steep", false, false, 1));
  mesh.setIndices(W.i);
  mesh.material = material; mesh.alphaIndex = 10; mesh.isPickable = false;

  const ray = new B.Ray(new B.Vector3(), new B.Vector3(0, -1, 0), 80);
  /** River / lake surface height under (x, z), or null. */
  function surfaceAt(x, z) {
    ray.origin.set(x, 60, z);
    const h = ray.intersectsMesh(mesh, false);
    return h.hit ? h.pickedPoint.y : null;
  }
  return { mesh, surfaceAt };
}
