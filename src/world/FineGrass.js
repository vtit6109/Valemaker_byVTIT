// FineGrass: short, dense blades only around the player, for close-up detail.
// Chunked meshes of N small clumps (Grass_Fine_1 from grass_bushes.glb). The GPU
// wraps every clump to stay inside a circle around the player, reads the ground
// height and the grass mask from textures, and shrinks clumps toward the edge of
// the circle. CPU bounds follow the wrap; mask changes prune zero-size blades.
import { GLSL_ENV, GLSL_NOISE, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from "../core/shaderlib.js";
import { GLSL_GRASS_MOTION, GLSL_GRASS_SHADE, GRASS_SETS, templateFromMesh } from "./Grass.js";
import { toSrgb } from "../core/assets.js";
import { groupGrass, wrappedRange, fineMaskAt } from "./grassChunks.js";
import { B } from "../engine/babylon.ts";

B.Effect.ShadersStore.fineGrassVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 bcol;attribute vec4 inst;
uniform sampler2D lockedTex;uniform vec2 lockedOrigin;uniform vec2 lockedSize;
uniform mat4 viewProjection;uniform float time;uniform float wind;uniform vec2 windDir;uniform vec3 player;uniform float snowCover;
uniform sampler2D tileTex;uniform sampler2D hTex;uniform sampler2D maskTex;uniform vec2 gridOrigin;uniform vec2 gridSize;
uniform vec3 center;uniform float radius;uniform float density;
varying vec3 vCol;varying vec3 vPos;varying float vH;varying float vGust;varying float vKind;
${GLSL_NOISE}
${GLSL_GRASS_MOTION}
float th(vec2 xz){vec2 g=xz-gridOrigin;vec2 i=floor(g);vec2 f=g-i;vec2 ts=1./gridSize;
 float a=texture2D(hTex,(i+vec2(0.5,0.5))*ts).r,b=texture2D(hTex,(i+vec2(1.5,0.5))*ts).r;
 float c=texture2D(hTex,(i+vec2(0.5,1.5))*ts).r,d=texture2D(hTex,(i+vec2(1.5,1.5))*ts).r;
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
void main(){
 float span=radius*2.;
 vec2 o=inst.xy+floor((center.xz-inst.xy)/span+0.5)*span;          /* wrap around the player */
 vec2 uv=(o-gridOrigin)/gridSize;
 float m=texture2D(maskTex,uv).r;
 vec4 tl=texture2D(tileTex,(floor(o-gridOrigin)+0.5)/gridSize);
 float dist=length(o-center.xz);
 float s=inst.w*smoothstep(radius,radius*0.55,dist)*step(inst.z,m*density);
 s*=1.-0.5*smoothstep(0.01,0.7,texture2D(lockedTex,(o-lockedOrigin+0.5)/lockedSize).r);
 if(tl.r>0.002)s=0.;
 s*=1.-smoothstep(0.05,0.9,tl.g);
 vec3 local=position*s;
 vec3 base=vec3(o.x,th(o)-0.01,o.y);
 float gust;
 vec3 p=grassMotion(base+local,o,local.y,time,wind,windDir,player,snowCover,gust);
 vCol=bcol;vPos=p;vH=local.y;vGust=gust;vKind=0.;
 gl_Position=viewProjection*vec4(p,1.);
}`;
B.Effect.ShadersStore.fineGrassFragmentShader = `precision highp float;
varying vec3 vCol;varying vec3 vPos;varying float vH;varying float vGust;varying float vKind;
${GLSL_ENV}
${GLSL_LOCKED}
${GLSL_GRASS_SHADE}
void main(){gl_FragColor=vec4(shadeGrass(vCol,vPos,vH*1.6,vGust,0.),1.);}`;

export function createFineGrass(scene, td, tiles, terrainMesh, env, meshes, { count = 4000, radius = 22 } = {}) {
  const tpl = templateFromMesh(meshes[GRASS_SETS.fine[0]]);
  const { NX, NY, X0, Y0 } = td;
  // mask: low grass amount minus fresh earth
  const mask = new Uint8Array(td.N * 4);
  const maskTex = new B.RawTexture(mask, NX, NY, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
  maskTex.wrapU = maskTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  let surface = null, maskRevision = 0, density = 1;
  function updateMask(rect = { c0: 0, r0: 0, c1: NX - 1, r1: NY - 1 }) {
    let changed = false;
    for (let r = Math.max(0, rect.r0); r <= Math.min(NY - 1, rect.r1); r++)
    for (let c = Math.max(0, rect.c0); c <= Math.min(NX - 1, rect.c1); c++) {
      const i = td.idx(c, r);
      const sf = surface ? surface.typeOfCell(i) : null;
      let g = td.GR[i] * (1 - td.DIRT[i] / 255) * (td.PD[i] * td.pathScale > 1.8 ? 1 : 0.15);
      if (sf && !sf.fineGrass) g = 0;
      else if (sf && sf.key === "lawn") g = Math.max(g, 200);   // lawns are evenly covered
      const value = Math.trunc(Math.min(255, g * 1.15));
      if (mask[i * 4] !== value) { mask[i * 4] = value; changed = true; }
    }
    if (changed) { maskTex.update(mask); maskRevision++; }
  }
  updateMask();
  td.onChange(rect => { if (!rect.surface || !surface) updateMask(rect); });

  const material = new B.ShaderMaterial("fineGrassMat", scene, "fineGrass", {
    attributes: ["position", "bcol", "inst"],
    uniforms: ["viewProjection", "player", "gridOrigin", "gridSize", "center", "radius", "density"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["tileTex", "hTex", "maskTex", "cloudTex", "lockedTex"],
  });
  material.backFaceCulling = false;
  material.setTexture("tileTex", tiles.tex); material.setTexture("hTex", terrainMesh.hTex); material.setTexture("maskTex", maskTex);
  material.setVector2("gridOrigin", new B.Vector2(X0, Y0)); material.setVector2("gridSize", new B.Vector2(NX, NY));
  material.setFloat("radius", radius); material.setFloat("density", 1);
  material.setVector3("center", B.Vector3.Zero()); material.setVector3("player", B.Vector3.Zero());
  env.materials.push(material);
  const chunks = [];
  let lastX = NaN, lastZ = NaN, lastMaskRevision = -1;
  const xRange = [0, 0], zRange = [0, 0];
  const minBound = B.Vector3.Zero(), maxBound = B.Vector3.Zero();
  // Includes every permitted terrain edit plus blade height and wind.
  let minY = td.MIN_H - 3, maxY = 0;
  for (const h of td.BASE_H) maxY = Math.max(maxY, h + td.MAX_RAISE + 4);

  function build(n) {
    for (const chunk of chunks) chunk.mesh.dispose();
    chunks.length = 0;
    lastX = NaN;
    if (!n) return;
    let seed = 1234;
    const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const items = [];
    for (let k = 0; k < n; k++) items.push({ x: (R() * 2 - 1) * radius, z: (R() * 2 - 1) * radius,
      thr: R(), sc: 0.7 + R() * 0.6, ang: R() * 6.2831, tint: 0.85 + R() * 0.3, wrapX: NaN, wrapZ: NaN, draw: true });
    for (const [key, group] of groupGrass(items)) {
      const cnt = tpl.v.length / 3, tv = cnt * group.length;
      const P = new Float32Array(tv * 3), COL = new Float32Array(tv * 3), INST = new Float32Array(tv * 4), I = new Uint32Array(tpl.i.length * group.length);
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let k = 0; k < group.length; k++) {
        const { x: ox, z: oz, thr, sc, ang, tint } = group[k];
        minX = Math.min(minX, ox); maxX = Math.max(maxX, ox); minZ = Math.min(minZ, oz); maxZ = Math.max(maxZ, oz);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        for (let j = 0; j < cnt; j++) {
          const vi = k * cnt + j, x = tpl.v[j * 3], y = tpl.v[j * 3 + 1], z = tpl.v[j * 3 + 2];
          P[vi * 3] = x * ca - z * sa; P[vi * 3 + 1] = y; P[vi * 3 + 2] = x * sa + z * ca;
          for (let c = 0; c < 3; c++) COL[vi * 3 + c] = (tpl.c ? toSrgb(tpl.c[j * tpl.cs + c]) : 0.5) * tint;
          INST[vi * 4] = ox; INST[vi * 4 + 1] = oz; INST[vi * 4 + 2] = thr; INST[vi * 4 + 3] = sc;
        }
        for (let j = 0; j < tpl.i.length; j++) I[k * tpl.i.length + j] = tpl.i[j] + k * cnt;
      }
      const engine = scene.getEngine();
      const mesh = new B.Mesh(`fineGrass_${key}`, scene);
      mesh.setVerticesData("position", P);
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, COL, "bcol", false, false, 3));
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, INST, "inst", false, false, 4));
      mesh.setIndices(I, null, true); mesh.material = material; mesh.isPickable = false; mesh.cullingStrategy = B.Mesh.CULLINGSTRATEGY_STANDARD;
      chunks.push({ mesh, minX, minZ, maxX, maxZ, items: group, drawnIndices: I.slice(), revision: -1 });
    }
  }
  build(count);

  let boundPlayer = null;
  return {
    build, material,
    update(playerPos) {
      if (boundPlayer !== playerPos) {
        material.setVector3("center", playerPos); material.setVector3("player", playerPos); boundPlayer = playerPos;
      }
      if (lastX === playerPos.x && lastZ === playerPos.z && lastMaskRevision === maskRevision) return;
      lastX = playerPos.x; lastZ = playerPos.z; lastMaskRevision = maskRevision;
      for (const chunk of chunks) {
        // Blades rejected by the mask already collapse to zero area in the shader.
        // Exclude their indices too; upload only when wraps/mask/density change visibility.
        let changed = chunk.revision !== maskRevision;
        for (const item of chunk.items) {
          const wx = Math.floor((playerPos.x - item.x) / (radius * 2) + .5);
          const wz = Math.floor((playerPos.z - item.z) / (radius * 2) + .5);
          if (wx === item.wrapX && wz === item.wrapZ && chunk.revision === maskRevision) continue;
          item.wrapX = wx; item.wrapZ = wz;
          const m = fineMaskAt(mask, NX, NY, item.x + wx * radius * 2 - X0, item.z + wz * radius * 2 - Y0);
          const draw = item.thr <= m * density + 1 / 255; // keep a texel of precision margin
          if (item.draw !== draw) changed = true;
          item.draw = draw;
        }
        chunk.revision = maskRevision;
        if (changed) {
          let offset = 0;
          for (let k = 0; k < chunk.items.length; k++) if (chunk.items[k].draw) {
            for (const index of tpl.i) chunk.drawnIndices[offset++] = index + k * (tpl.v.length / 3);
          }
          chunk.mesh.updateIndices(chunk.drawnIndices.subarray(0, offset), 0, true);
          chunk.mesh.subMeshes[0].indexCount = offset;
          chunk.mesh.setEnabled(offset > 0);
        }
        const x = wrappedRange(chunk.minX, chunk.maxX, playerPos.x, radius, xRange);
        const z = wrappedRange(chunk.minZ, chunk.maxZ, playerPos.z, radius, zRange);
        let localMinY = maxY, localMaxY = minY;
        for (const terrainChunk of terrainMesh.chunks) {
          const b = terrainChunk.mesh.getBoundingInfo().boundingBox;
          if (b.maximum.x < x[0] || b.minimum.x > x[1] || b.maximum.z < z[0] || b.minimum.z > z[1]) continue;
          localMinY = Math.min(localMinY, b.minimum.y - 3);
          localMaxY = Math.max(localMaxY, b.maximum.y + 4);
        }
        if (localMinY > localMaxY) { localMinY = minY; localMaxY = maxY; }
        minBound.set(x[0] - 3, localMinY, z[0] - 3); maxBound.set(x[1] + 3, localMaxY, z[1] + 3);
        chunk.mesh.getBoundingInfo().reConstruct(minBound, maxBound);
      }
    },
    setDensity(v) { density = v; maskRevision++; material.setFloat("density", v); },
    linkSurface(s) { surface = s; updateMask(); s.onChange(updateMask); },
  };
}
