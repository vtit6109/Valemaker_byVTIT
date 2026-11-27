// Loading Blender exports (.glb) and small helpers.
import { B } from "../engine/babylon.ts";
import { scheduleAsset, assetProgress } from './assetLoading.js';

let glbPack = null;
export async function loadGlb(scene, file, priority = 0) {
  const path = `assets/models/${file}`;
  assetProgress(path);
  return scheduleAsset(async () => {
    const progress = event => assetProgress(path, event.loaded, event.lengthComputable ? event.total : 0);
    // Hosts that cannot serve .glb (e.g. the claude.ai preview) set
    // window.MYFARM_GLB_PACK to a JSON file of { "name.glb": "<base64>" }.
    let res;
    if (window.MYFARM_GLB_PACK) {
      glbPack ??= fetch(window.MYFARM_GLB_PACK).then(response => response.json());
      const pack = await glbPack;
      res = await B.SceneLoader.ImportMeshAsync("", "", "data:;base64," + pack[file], scene, progress, ".glb");
    } else {
      res = await B.SceneLoader.ImportMeshAsync("", "assets/models/", file, scene, progress);
    }
    const out = {};
    for (const m of res.meshes) {
      if (m.name === "__root__") continue;
      // Vertex alpha is our "glows at night" marker (lanterns, windows), not transparency.
      // Left on, Babylon sends the whole mesh to the unsorted transparent pass and parts
      // built later (e.g. the bridge stone piers) show through the deck.
      m.hasVertexAlpha = false;
      out[m.name] = m;
    }
    assetProgress(path, 0, 0, true);
    return { meshes: out, root: res.meshes.find(m => m.name === "__root__"),
      animationGroups: res.animationGroups || [], skeletons: res.skeletons || [] };
  }, path, priority);
}

/**
 * glTF -> Babylon axis fix: Blender (X, Y, Z-up) ends up in Babylon as (X, Z, Y)
 * once the loader root is replaced by a plain z-flip. terrain.js uses the same
 * mapping, so meshes from map_v2.glb land exactly on the heightfield.
 */
export function fixGlbRoot(root) {
  root.rotationQuaternion = B.Quaternion.Identity();
  root.scaling = new B.Vector3(1, 1, -1);
}

/** Linear -> sRGB for vertex colours coming out of Blender. */
export const toSrgb = v => Math.pow(Math.max(v, 0), 1 / 2.2);
