// Tall grass, seed grass and wildflowers (models from assets/models/grass_bushes.glb).
// Placed from the Blender density maps with Poisson-style spacing, merged into 32 m
// chunks with conservative wind bounds for frustum and distance culling.
// The vertex shader bends them in the wind and around the player; the fragment shader adds base shadow, sunlight shining through blades
// and the bright "waves" that roll across the field with each gust.
import { GLSL_ENV, GLSL_NOISE, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from "../core/shaderlib.js";
import { toSrgb } from "../core/assets.js";
import { groupGrass, chunkInRange } from "./grassChunks.js";
import { B } from "../engine/babylon.ts";

export const GRASS_SETS = {
  tufts: ["Grass_Tuft_1", "Grass_Tuft_2", "Grass_Tuft_3"],
  seed: ["Grass_Seed_1"],
  flowers: ["Flower_1", "Flower_2", "Flower_3"],
  fine: ["Grass_Fine_1"],
};

/** Wind / push / hide logic shared by tall grass and the fine near-grass layer. */
export const GLSL_GRASS_MOTION = `
vec3 grassMotion(vec3 p,vec2 o,float hgt,float time,float wind,vec2 windDir,vec3 player,float snowCover,out float gust){
 float k=pow(clamp(hgt/0.9,0.,1.4),1.5);
 float w=wind*(1.-snowCover*0.6);
 gust=vnoise(o*0.06+windDir*time*0.9)*0.7+vnoise(o*0.17+windDir*time*1.6)*0.3;
 vec2 g2=(vec2(gust,vnoise(o*0.06+windDir*time*0.9+17.3))-0.5)*w*0.9+windDir*w*(0.12+gust*0.3);
 float ph=hash(o)*6.2831;
 vec2 flut=vec2(sin(time*6.+ph),cos(time*5.3+ph))*0.035*w;
 p.xz+=(g2+flut)*k;
 p.y-=(snowCover*0.18+length(g2)*0.12)*k;
 vec2 dv=p.xz-player.xz;float dd=length(dv);
 if(dd<1.1){float s=(1.1-dd)/1.1;p.xz+=normalize(dv+vec2(0.0001))*s*0.55*k;p.y-=s*0.25*k;}
 return p;
}`;

B.Effect.ShadersStore.bushVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 bcol;attribute vec3 origin;attribute float hgt;attribute float kind;
uniform sampler2D lockedTex;uniform vec2 lockedOrigin;uniform vec2 lockedSize;
uniform mat4 viewProjection;uniform float time;uniform float wind;uniform vec2 windDir;uniform vec3 player;uniform float snowCover;
uniform sampler2D tileTex;uniform vec2 gridOrigin;uniform vec2 gridSize;uniform float grassDistance;
varying vec3 vCol;varying vec3 vPos;varying float vH;varying float vGust;varying float vKind;
${GLSL_NOISE}
${GLSL_GRASS_MOTION}
void main(){
 vec2 o=origin.xz;float gust;
 vec3 p=grassMotion(position,o,hgt,time,wind,windDir,player,snowCover,gust);
 float locked=texture2D(lockedTex,(o-lockedOrigin+0.5)/lockedSize).r;
 p=mix(p,origin,smoothstep(0.01,0.7,locked)*0.45);
 vec4 tl=texture2D(tileTex,(floor(o-gridOrigin)+0.5)/gridSize);
 if(tl.r>0.002)p=origin;
 else p=mix(p,origin,max(smoothstep(0.05,0.9,tl.g),smoothstep(grassDistance*0.72,grassDistance,length(o-player.xz))));   /* bare ground: shrink, regrow as it heals */
 vCol=bcol;vPos=p;vH=hgt;vGust=gust;vKind=kind;
 gl_Position=viewProjection*vec4(p,1.);
}`;

/** Shared look for every grass blade and flower. */
export const GLSL_GRASS_SHADE = `
vec3 shadeGrass(vec3 col,vec3 pos,float h,float gust,float kind){
 vec3 V=normalize(camPos-pos);
 float dryP=vnoise(pos.xz*0.045+vec2(7.,3.));
 vec3 c=col;
 if(kind<0.5)c=mix(c,c*vec3(1.12,1.0,0.68),smoothstep(0.55,0.85,dryP)*0.45);  /* dry patches */
 c*=mix(1.,0.68,wetness*(1.-snowCover));
 c*=mix(0.62,1.,smoothstep(0.,0.3,h));                                          /* shade at the root */
 c*=1.+(gust-0.45)*0.55*wind*smoothstep(0.08,0.45,h)*(1.-snowCover);            /* wind waves */
 c=mix(c,vec3(0.93,0.95,1.),snowCover*smoothstep(0.12,0.7,h)*0.85);
 float low=1.-smoothstep(0.05,0.5,sunDir.y);
 float back=pow(max(dot(-V,sunDir),0.),4.)*(0.6+low*1.4)*smoothstep(0.05,0.6,h);
 float sh=cloudShade(pos.xz);
 vec3 lit=c*(ambient(vec3(0.,1.,0.))*1.25+sunColor*(0.45+0.55*max(sunDir.y,0.))*sh);
 lit+=sunColor*c*vec3(1.3,1.35,0.8)*back*1.6*sh;                                   /* light through the blades */
 return applyFog(applyLockedFog(lit,pos.xz),pos,1.);
}`;

B.Effect.ShadersStore.bushFragmentShader = `precision highp float;
varying vec3 vCol;varying vec3 vPos;varying float vH;varying float vGust;varying float vKind;
${GLSL_ENV}
${GLSL_LOCKED}
${GLSL_GRASS_SHADE}
void main(){gl_FragColor=vec4(shadeGrass(vCol,vPos,vH,vGust,vKind),1.);}`;

function rng(seed) {
  return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** Smooth 2D value noise for placement patterns (flower meadows, colour patches). */
function vnoise(x, z, seed) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

export function templateFromMesh(m) {
  const d = { v: m.getVerticesData("position"), c: m.getVerticesData("color"), i: m.getIndices() };
  d.cs = d.c ? d.c.length / (d.v.length / 3) : 4;
  m.setEnabled(false);
  return d;
}

export function createGrass(scene, td, tiles, env, meshes) {
  const { NX, NY, X0, Y0, GR, TL } = td;
  const idx = (c, r) => r * NX + c;
  const set = names => names.filter(n => meshes[n]).map(n => templateFromMesh(meshes[n]));
  const T = { tufts: set(GRASS_SETS.tufts), seed: set(GRASS_SETS.seed), flowers: set(GRASS_SETS.flowers) };
  for (const n of GRASS_SETS.fine) if (meshes[n]) meshes[n].setEnabled(false);

  const material = new B.ShaderMaterial("bushMat", scene, "bush", {
    attributes: ["position", "bcol", "origin", "hgt", "kind"],
    uniforms: ["viewProjection", "player", "gridOrigin", "gridSize", "grassDistance"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["tileTex", "cloudTex", "lockedTex"],
  });
  material.backFaceCulling = false;
  material.setTexture("tileTex", tiles.tex);
  material.setVector2("gridOrigin", new B.Vector2(X0, Y0));
  material.setVector2("gridSize", new B.Vector2(NX, NY));
  material.setVector3("player", B.Vector3.Zero());
  env.materials.push(material);
  const chunks = [];
  let count = 0, distance = 60;
  const minBound = B.Vector3.Zero(), maxBound = B.Vector3.Zero();
  material.setFloat("grassDistance", distance);

  function scatter(R, minD, tries, prob, out) {
    const grid = new Map(), cell = minD;
    for (let t = 0; t < tries; t++) {
      const x = X0 + R() * (NX - 1), z = Y0 + R() * (NY - 1);
      const i = idx(Math.min(Math.round(x - X0), NX - 1), Math.min(Math.round(z - Y0), NY - 1));
      const p = prob(x, z, i); if (p <= 0 || R() > p) continue;
      const gx = Math.floor((x - X0) / cell), gz = Math.floor((z - Y0) / cell);
      let ok = true;
      for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1 && ok; b++) {
        const L = grid.get((gx + a) * 10000 + gz + b);
        if (L) for (const q of L) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < minD * minD) { ok = false; break; }
      }
      if (!ok) continue;
      const key = gx * 10000 + gz; if (!grid.has(key)) grid.set(key, []); grid.get(key).push([x, z]);
      out.push({ x, z, i });
    }
  }

  function build(density = 1) {
    for (const chunk of chunks) chunk.mesh.dispose();
    chunks.length = 0;
    rangeX = NaN;
    const R = rng(7), items = [];
    // tall tufts and seed grass
    const tuftPts = [];
    scatter(R, 2.2 / Math.sqrt(density), Math.floor(60000 * density), (x, z, i) => (GR[i] / 255) * (0.25 + 0.75 * TL[i] / 255) * 0.9, tuftPts);
    for (const p of tuftPts) {
      const tall = TL[p.i] / 255;
      if (T.seed.length && tall > 0.45 && R() < 0.22) items.push({ ...p, d: T.seed[0], kind: 0 });
      else items.push({ ...p, d: T.tufts[Math.min(T.tufts.length - 1, Math.floor(tall * 2.2 + R() * 0.9))], kind: 0 });
    }
    // wildflower meadows: patches of one colour, more in the open rings
    const flowerPts = [];
    if (T.flowers.length) scatter(R, 1.8 / Math.sqrt(density), Math.floor(50000 * density), (x, z, i) => {
      const m = vnoise(x * 0.035, z * 0.035, 3); if (m < 0.5) return 0;
      return (GR[i] / 255) * (m - 0.5) * 2.2 * (td.ZN[i] <= 1 ? 1 : 0.5) * (td.PD[i] * td.pathScale > 2.5 ? 1 : 0);
    }, flowerPts);
    for (const p of flowerPts) {
      const k = Math.min(T.flowers.length - 1, Math.floor(vnoise(p.x * 0.02, p.z * 0.02, 9) * T.flowers.length * 1.3));
      items.push({ ...p, d: T.flowers[k], kind: 1 });
    }
    // Draw only visible chunks; the scatter and random transforms stay identical.
    for (const it of items) {
      it.ang = R() * 6.2831; it.scale = (0.75 + R() * 0.5) * (it.kind ? 1.9 : 1); it.tint = 0.88 + R() * 0.24;
    }
    let vertices = 0;
    for (const [key, group] of groupGrass(items)) {
      let tv = 0, ti = 0;
      for (const it of group) { tv += it.d.v.length / 3; ti += it.d.i.length; }
      const P = new Float32Array(tv * 3), COL = new Float32Array(tv * 3), O = new Float32Array(tv * 3), HG = new Float32Array(tv), K = new Float32Array(tv), I = new Uint32Array(ti);
      let vo = 0, io = 0;
      for (const it of group) {
        it.indexStart = io; it.indexCount = it.d.i.length; it.draw = true;
        const d = it.d, cnt = d.v.length / 3;
        const ang = it.ang, s = it.scale, ca = Math.cos(ang), sa = Math.sin(ang), y0 = td.hAt(it.x, it.z);
        const tint = it.tint, warm = it.kind ? 0 : (vnoise(it.x * 0.05, it.z * 0.05, 5) - 0.5) * 0.25;
        for (let j = 0; j < cnt; j++) {
          const bx = d.v[j * 3], bh = d.v[j * 3 + 1], bz = d.v[j * 3 + 2], vi = vo + j;
          P[vi * 3] = it.x + (bx * ca - bz * sa) * s; P[vi * 3 + 1] = y0 + bh * s - 0.02; P[vi * 3 + 2] = it.z + (bx * sa + bz * ca) * s;
          const col = k => d.c ? toSrgb(d.c[j * d.cs + k]) : 0.5;
          COL[vi * 3] = col(0) * tint * (1 + warm); COL[vi * 3 + 1] = col(1) * tint; COL[vi * 3 + 2] = col(2) * tint * (1 - warm);
          O[vi * 3] = it.x; O[vi * 3 + 1] = y0; O[vi * 3 + 2] = it.z; HG[vi] = bh * s; K[vi] = it.kind;
        }
        for (let j = 0; j < d.i.length; j++) I[io + j] = d.i[j] + vo;
        vo += cnt; io += d.i.length;
      }
      const engine = scene.getEngine();
      const mesh = new B.Mesh(`grass_${key}`, scene);
      mesh.setVerticesData("position", P);
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, COL, "bcol", false, false, 3));
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, O, "origin", false, false, 3));
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, HG, "hgt", false, false, 1));
      mesh.setVerticesBuffer(new B.VertexBuffer(engine, K, "kind", false, false, 1));
      mesh.setIndices(I, null, true); mesh.material = material; mesh.isPickable = false; mesh.cullingStrategy = B.Mesh.CULLINGSTRATEGY_STANDARD;
      // Wind and the player's push move vertices beyond their static positions.
      const bounds = mesh.getBoundingInfo().boundingBox;
      const minimum = bounds.minimum.clone(), maximum = bounds.maximum.clone();
      mesh.getBoundingInfo().reConstruct(minimum.subtract(new B.Vector3(3, 2, 3)), maximum.add(new B.Vector3(3, 2, 3)));
      chunks.push({ mesh, items: group, indices: I, drawnIndices: I.slice(), minimum, maximum, padding: 3 }); vertices += tv;
    }
    count = items.length;
    return { tufts: tuftPts.length, flowers: flowerPts.length, vertices };
  }
  let boundPlayer = null, rangeX = NaN, rangeZ = NaN;
  function update(playerPos) {
    // ShaderMaterial reads this vector by reference on bind, including movement.
    if (boundPlayer !== playerPos) { material.setVector3("player", playerPos); boundPlayer = playerPos; }
    // Ignore only clumps already fully shrunk by the distance shader. A 2 m margin
    // allows checking once per metre of travel while retaining every visible blade.
    const prune = !Number.isFinite(rangeX) || (playerPos.x - rangeX) ** 2 + (playerPos.z - rangeZ) ** 2 >= 1;
    if (prune) { rangeX = playerPos.x; rangeZ = playerPos.z; }
    for (const chunk of chunks) {
      const mesh = chunk.mesh;
      // Strong storms need more room than the ordinary 3 m wind/push allowance.
      const padding = Math.max(3, Math.ceil((env.wind * 1.5 + 1) * 4) / 4);
      if (padding !== chunk.padding) {
        minBound.set(chunk.minimum.x - padding, chunk.minimum.y - 2, chunk.minimum.z - padding);
        maxBound.set(chunk.maximum.x + padding, chunk.maximum.y + 2, chunk.maximum.z + padding);
        mesh.getBoundingInfo().reConstruct(minBound, maxBound); chunk.padding = padding;
      }
      if (prune) {
        let changed = false;
        for (const item of chunk.items) {
          const draw = (item.x - playerPos.x) ** 2 + (item.z - playerPos.z) ** 2 <= (distance + 2) ** 2;
          if (draw !== item.draw) changed = true;
          item.draw = draw;
        }
        if (changed) {
          let offset = 0;
          for (const item of chunk.items) if (item.draw) {
            for (let j = 0; j < item.indexCount; j++) chunk.drawnIndices[offset++] = chunk.indices[item.indexStart + j];
          }
          mesh.updateIndices(chunk.drawnIndices.subarray(0, offset), 0, true); mesh.subMeshes[0].indexCount = offset;
        }
      }
      const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
      const enabled = mesh.subMeshes[0].indexCount > 0 && chunkInRange(minimum.x, minimum.z, maximum.x, maximum.z, playerPos.x, playerPos.z, distance);
      if (mesh.isEnabled() !== enabled) mesh.setEnabled(enabled);
    }
  }
  return { build, update, material, setDistance(v) { distance = v; rangeX = NaN; material.setFloat("grassDistance", v); }, get count() { return count; } };
}
