// TerrainMesh: draws TerrainData as 32×32 m chunks. When the ground is edited
// only the touched chunks are rebuilt. Low grass is a shader effect; also
// handles farm tiles, fresh earth, wetness, puddles, snow cover, footprints
// and the subtle boundary of locked rings.
import { GLSL_ENV, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from "../../core/shaderlib.js";
import { GLSL_SURFACE } from "../Surface.js";
import { B } from "../../engine/babylon.ts";
const CHUNK = 32;

B.Effect.ShadersStore.terrainVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;attribute vec3 tcol;attribute float grass;attribute float zone;attribute float dirt;
uniform mat4 worldViewProjection;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;varying float vGrass;varying float vZone;varying float vDirt;
void main(){vDirt=dirt;vPos=position;vN=normal;vCol=tcol;vGrass=grass;vZone=zone;gl_Position=worldViewProjection*vec4(position,1.);}`;

B.Effect.ShadersStore.terrainFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;varying float vGrass;varying float vZone;varying float vDirt;
uniform float unlock;uniform float lowGrass;
uniform sampler2D tileTex;uniform sampler2D footTex;uniform vec2 gridOrigin;uniform vec2 gridSize;
uniform sampler2D surfTex;uniform sampler2D atlasTex;uniform sampler2D occTex;
${GLSL_ENV}
${GLSL_LOCKED}
${GLSL_SURFACE}
void main(){
 vec2 xz=vPos.xz;
 float n1=vnoise(xz*0.12),n2=vnoise(xz*0.9+vec2(3.1,7.7)),n3=vnoise(xz*4.0+vec2(11.,5.));
 /* low grass: colour patches + speckle + soft bump */
 vec3 big=mix(vec3(0.86,0.96,0.84),vec3(1.08,1.02,0.80),smoothstep(0.3,0.7,n1));   /* cool green <-> warm straw */
 vec3 mid=mix(vec3(0.90,0.95,0.86),vec3(1.05,1.05,0.97),smoothstep(0.35,0.65,n2));
 vec3 fine=mix(vec3(0.78,0.88,0.70),vec3(1.15,1.15,1.0),n3);
 float g=clamp(vGrass*lowGrass,0.,1.5)*(1.-vDirt);
 vec3 col=vCol*mix(vec3(1.),big*mid*fine,min(g,1.0));
 col*=1.+(gustAt(xz)-0.5)*0.22*wind*min(g,1.)*(1.-snowCover);
 /* painted surfaces: lawn, path, sand, flower bed, mud, gravel, paving, snow */
 vec2 sw;col=surfaceBlend(xz,col,n2,sw);g*=sw.x;
 vec3 N=normalize(vN);
 /* fresh earth from digging / piling: brown on gentle ground, rock on steep cuts */
 if(vDirt>0.01){vec3 earth=vec3(0.50,0.37,0.24)*(0.82+0.3*n3)*(0.9+0.2*n2);
   vec3 rock=vec3(0.50,0.48,0.45)*(0.85+0.25*n3);earth=mix(earth,rock,smoothstep(0.75,0.5,N.y));
   float patchy=smoothstep(0.,0.35,vDirt-(n3*0.55+n2*0.25)*0.6);   /* grass returns in tufts */
   col=mix(col,earth,max(smoothstep(0.45,0.9,vDirt),patchy));}
 N=normalize(N+vec3(n3-0.5,0.,n2-0.5)*0.35*min(g,1.));
 float gloss=sw.y;
 /* farm tiles: 1 tilled, 2 watered, 3 seeded, 4 seeded+watered */
 vec2 cell=floor(xz-gridOrigin);
 float st=floor(texture2D(tileTex,(cell+0.5)/gridSize).r*255.+0.5);
 float soilMask=0.;
 if(st>0.5){
   vec2 f=fract(xz-gridOrigin);
   float ridge=0.5+0.5*cos(f.y*6.2831*2.);
   vec3 soil=vec3(0.47,0.33,0.20)*mix(0.72,1.12,ridge)*(0.9+0.2*n3);
   bool wet=(st>1.5&&st<2.5)||st>3.5;
   if(wet){soil*=0.55;gloss=0.35;}
   if(st>2.5){vec2 q=fract(f*vec2(3.,2.))-0.5;float s=1.-smoothstep(0.06,0.12,length(q*vec2(1.,1.6)));soil=mix(soil,vec3(0.35,0.62,0.18),s);}
   float edge=smoothstep(0.0,0.08,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
   col=mix(col*0.85,soil,edge);soilMask=edge;
   N=normalize(vec3(0.,1.,sin(f.y*6.2831*2.)*0.25));
 }
 /* rain: darker, glossier ground and puddles on flat bare ground */
 float wet=wetness*(1.-snowCover);
 col*=mix(1.,0.62,wet);gloss+=wet*0.12;
 float bare=max(smoothstep(0.35,0.05,vGrass),soilMask);
 float pud=smoothstep(0.71,0.78,vnoise(xz*0.32+vec2(4.,9.))*0.7+vnoise(xz*1.1)*0.3)*smoothstep(0.45,0.95,wetness)*smoothstep(0.985,0.998,vN.y)*bare*(1.-snowCover);
 /* snow cover, thinner on slopes, minus footprints */
 float sm=smoothstep(0.15,0.85,snowCover*(0.45+0.75*vN.y)+(n2-0.5)*0.35);
 float foot=texture2D(footTex,(xz-gridOrigin)/gridSize).r;
 sm*=1.-foot*0.8;
 col=mix(col,vec3(0.92,0.95,1.0)*(0.92+0.08*n3),sm);
 vec3 lit=col*(ambient(N)*1.0+sunColor*max(dot(N,sunDir),0.)*cloudShade(xz));
 lit=mix(vec3(dot(lit,vec3(0.3,0.59,0.11))),lit,0.88);
 /* soft contact shadow around buildings and props */
 float occ=texture2D(occTex,(xz-gridOrigin)/gridSize).r;lit*=1.-0.42*occ;
 vec3 V=normalize(camPos-vPos);
 if(gloss>0.){vec3 H=normalize(V+sunDir);lit+=sunColor*pow(max(dot(N,H),0.),40.)*gloss;}
 if(pud>0.){
   vec3 R=reflect(-V,vec3(0.,1.,0.));vec3 pc=skyReflect(R)*0.85;
   vec2 gg=xz*1.6;vec2 id=floor(gg);vec2 f=fract(gg)-0.5;float t=fract(time*1.2+hash(id));
   pc+=(1.-smoothstep(0.,0.04,abs(length(f)-t*0.4)))*(1.-t)*rainAmt*0.18*step(0.45,hash(id+floor(time*1.2+hash(id))));
   lit=mix(lit,pc*mix(vec3(1.),col,0.3),pud*0.85);
 }
 lit=applyLockedFog(lit,xz);
 gl_FragColor=vec4(applyFog(lit,vPos,1.),1.);
}`;


export function createTerrainMesh(scene, td, env) {
  const { NX, NY, X0, Y0 } = td;
  const engine = scene.getEngine();
  const material = new B.ShaderMaterial("terrainMat", scene, "terrain", {
    attributes: ["position", "normal", "tcol", "grass", "zone", "dirt"],
    uniforms: ["worldViewProjection", "unlock", "lowGrass", "gridOrigin", "gridSize"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["tileTex", "footTex", "cloudTex", "lockedTex", "surfTex", "atlasTex", "occTex"],
  });
  material.backFaceCulling = false;
  material.setVector2("gridOrigin", new B.Vector2(X0, Y0));
  material.setVector2("gridSize", new B.Vector2(NX, NY));
  material.setFloat("unlock", 0);
  material.setFloat("lowGrass", 1);
  env.materials.push(material);

  // height texture: water uses it for depth colour, foam and ice
  const hf = new Float32Array(td.N * 4);
  const hTex = new B.RawTexture(hf, NX, NY, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false,
    B.Texture.NEAREST_SAMPLINGMODE, B.Engine.TEXTURETYPE_FLOAT);
  hTex.wrapU = hTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  function updateHeightTexture() { const H = td.H; for (let i = 0; i < td.N; i++) hf[i * 4] = H[i]; hTex.update(hf); }
  updateHeightTexture();

  const chunks = [];
  for (let r0 = 0; r0 < NY - 1; r0 += CHUNK) for (let c0 = 0; c0 < NX - 1; c0 += CHUNK) {
    const c1 = Math.min(c0 + CHUNK, NX - 1), r1 = Math.min(r0 + CHUNK, NY - 1);
    const w = c1 - c0 + 1, h = r1 - r0 + 1, n = w * h;
    const ch = { c0, r0, c1, r1, w, h, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), tcol: new Float32Array(n * 3),
      grass: new Float32Array(n), zone: new Float32Array(n), dirt: new Float32Array(n), mesh: new B.Mesh(`terrain_${c0}_${r0}`, scene) };
    fill(ch, true);
    const m = ch.mesh;
    m.setVerticesData("position", ch.pos, true); m.setVerticesData("normal", ch.nor, true);
    m.setVerticesBuffer(new B.VertexBuffer(engine, ch.tcol, "tcol", false, false, 3));
    m.setVerticesBuffer(new B.VertexBuffer(engine, ch.zone, "zone", false, false, 1));
    ch.gBuf = new B.VertexBuffer(engine, ch.grass, "grass", true, false, 1); m.setVerticesBuffer(ch.gBuf);
    ch.dBuf = new B.VertexBuffer(engine, ch.dirt, "dirt", true, false, 1); m.setVerticesBuffer(ch.dBuf);
    m.setIndices(indices(ch), null, true);
    m.material = material; m.isPickable = false;
    chunks.push(ch);
  }

  function fill(ch, first) {
    const { H, C, GR, ZN, DIRT } = td;
    for (let r = ch.r0; r <= ch.r1; r++) for (let c = ch.c0; c <= ch.c1; c++) {
      const i = td.idx(c, r), k = (r - ch.r0) * ch.w + (c - ch.c0);
      ch.pos[k * 3] = X0 + c; ch.pos[k * 3 + 1] = H[i]; ch.pos[k * 3 + 2] = Y0 + r;
      const hl = H[td.idx(Math.max(c - 1, 0), r)], hr = H[td.idx(Math.min(c + 1, NX - 1), r)];
      const hd = H[td.idx(c, Math.max(r - 1, 0))], hu = H[td.idx(c, Math.min(r + 1, NY - 1))];
      const nx = -(hr - hl) / 2, nz = -(hu - hd) / 2, l = Math.hypot(nx, 1, nz);
      ch.nor[k * 3] = nx / l; ch.nor[k * 3 + 1] = 1 / l; ch.nor[k * 3 + 2] = nz / l;
      ch.dirt[k] = DIRT[i] / 255; ch.grass[k] = GR[i] / 255;
      if (first) { ch.tcol[k * 3] = C[i * 3] / 255; ch.tcol[k * 3 + 1] = C[i * 3 + 1] / 255; ch.tcol[k * 3 + 2] = C[i * 3 + 2] / 255; ch.zone[k] = ZN[i]; }
    }
  }
  function indices(ch) {
    const out = [];
    for (let r = ch.r0; r < ch.r1; r++) for (let c = ch.c0; c < ch.c1; c++) {
      if (td.HOLE[td.idx(c, r)]) continue;
      const a = (r - ch.r0) * ch.w + (c - ch.c0), b = a + 1, d = a + ch.w, e = d + 1;
      out.push(a, d, b, b, d, e);
    }
    return out;
  }

  td.onChange(rect => {
    for (const ch of chunks) {
      if (rect.c1 + 1 < ch.c0 || rect.c0 - 1 > ch.c1 || rect.r1 + 1 < ch.r0 || rect.r0 - 1 > ch.r1) continue;
      if (rect.regrow) {
        for (let r = Math.max(ch.r0, rect.r0); r <= Math.min(ch.r1, rect.r1); r++)
          for (let c = Math.max(ch.c0, rect.c0); c <= Math.min(ch.c1, rect.c1); c++)
            ch.dirt[(r - ch.r0) * ch.w + c - ch.c0] = td.DIRT[td.idx(c, r)] / 255;
        ch.dBuf.update(ch.dirt);
        continue;
      }
      fill(ch, false);
      ch.mesh.updateVerticesData("position", ch.pos); ch.mesh.updateVerticesData("normal", ch.nor);
      ch.gBuf.update(ch.grass); ch.dBuf.update(ch.dirt);
      if (rect.holes) ch.mesh.setIndices(indices(ch), null, true);
      ch.mesh.refreshBoundingInfo();
    }
    if (!rect.regrow) updateHeightTexture();
  });

  return {
    material, hTex, chunks,
    setUnlock(v) { material.setFloat("unlock", v); },
    setLowGrass(v) { material.setFloat("lowGrass", v); },
  };
}
