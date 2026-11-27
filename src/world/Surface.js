// Surface: what the ground is made of, per 1 m cell (TerrainData.SURF).
// The terrain shader paints each type from assets/textures/surface_atlas.webp (T-053: WebP từ PNG Blender)
// (made in Blender, scene Bake_Clouds -> surfaces/) with soft, slightly ragged edges.
// Flags tell the rest of the game what each surface allows.
import { B } from "../engine/babylon.ts";

// id must match the shader's atlas order (atlas tile = id - 1). Add new types at the end.
export const SURFACES = [
  { id: 0, key: "natural",   name: "Tự nhiên",   farm: true,  tallGrass: true,  fineGrass: true,  speed: 1.0 },
  { id: 1, key: "lawn",      name: "Thảm cỏ",    farm: true,  tallGrass: false, fineGrass: true,  speed: 1.0 },
  { id: 2, key: "path",      name: "Đường đất",  farm: false, tallGrass: false, fineGrass: false, speed: 1.15 },
  { id: 3, key: "sand",      name: "Cát",        farm: false, tallGrass: false, fineGrass: false, speed: 0.9 },
  { id: 4, key: "flowerbed", name: "Luống hoa",  farm: false, tallGrass: false, fineGrass: false, speed: 1.0, flowerBed: true },
  { id: 5, key: "mud",       name: "Bùn",        farm: false, tallGrass: false, fineGrass: false, speed: 0.75 },
  { id: 6, key: "gravel",    name: "Sỏi",        farm: false, tallGrass: false, fineGrass: false, speed: 1.05 },
  { id: 7, key: "pavement",  name: "Đá lát",     farm: false, tallGrass: false, fineGrass: false, speed: 1.2 },
  { id: 8, key: "snow",      name: "Tuyết",      farm: false, tallGrass: false, fineGrass: false, speed: 0.85 },
];
export const SURF = Object.fromEntries(SURFACES.map(s => [s.key.toUpperCase(), s.id]));

/** GLSL: blend the 4 surface cells around a point. Needs surfTex, atlasTex, gridOrigin, gridSize. */
export const GLSL_SURFACE = `
float surfScale(float t){ if(t<1.5)return 2.5; if(t<2.5)return 2.2; if(t<3.5)return 3.; if(t<4.5)return 1.6; if(t<5.5)return 3.; if(t<6.5)return 1.6; if(t<7.5)return 3.2; return 3.; }
vec3 surfColor(float t,vec2 xz,vec3 natural){
 if(t<0.5)return natural;
 float k=t-1.;float col=mod(k,4.);float row=floor(k/4.);
 vec2 f=fract(xz/surfScale(t));f=0.004+f*0.992;
 vec2 uv=vec2((col+f.x)/4.,1.-(row+1.-f.y)/2.);
 vec3 c=texture2D(atlasTex,uv).rgb;
 return c*c*0.85+c*0.15;   /* the atlas is display-encoded: bring it back toward linear-ish */
}
float surfAt(vec2 cell){return floor(texture2D(surfTex,(cell+0.5)/gridSize).r*255.+0.5);}
/* returns the blended colour; w.x = how much is natural ground, w.y = gloss */
vec3 surfaceBlend(vec2 xz,vec3 natural,float jitter,out vec2 w){
 vec2 g=xz-gridOrigin-0.5;vec2 i=floor(g);vec2 f=g-i;
 float t00=surfAt(i),t10=surfAt(i+vec2(1.,0.)),t01=surfAt(i+vec2(0.,1.)),t11=surfAt(i+vec2(1.,1.));
 if(t00==t10&&t00==t01&&t00==t11){w=vec2(t00<0.5?1.:(t00<1.5?0.6:0.),t00>4.5&&t00<5.5?0.35:0.);return surfColor(t00,xz,natural);}
 float s=0.16;vec2 e=smoothstep(0.5-s,0.5+s,f+(jitter-0.5)*0.3);
 vec3 c=mix(mix(surfColor(t00,xz,natural),surfColor(t10,xz,natural),e.x),mix(surfColor(t01,xz,natural),surfColor(t11,xz,natural),e.x),e.y);
 vec4 nat=vec4(t00<0.5?1.:(t00<1.5?0.6:0.),t10<0.5?1.:(t10<1.5?0.6:0.),t01<0.5?1.:(t01<1.5?0.6:0.),t11<0.5?1.:(t11<1.5?0.6:0.));
 vec4 mud=vec4(t00>4.5&&t00<5.5?0.35:0.,t10>4.5&&t10<5.5?0.35:0.,t01>4.5&&t01<5.5?0.35:0.,t11>4.5&&t11<5.5?0.35:0.);
 w=vec2(mix(mix(nat.x,nat.y,e.x),mix(nat.z,nat.w,e.x),e.y),mix(mix(mud.x,mud.y,e.x),mix(mud.z,mud.w,e.x),e.y));
 return c;
}`;

export function createSurface(scene, td) {
  const { NX, NY, N } = td;
  const data = new Uint8Array(N * 4);
  const tex = new B.RawTexture(data, NX, NY, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.NEAREST_SAMPLINGMODE);
  tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  const atlas = new B.Texture("assets/textures/surface_atlas.webp", scene, false, true, B.Texture.TRILINEAR_SAMPLINGMODE);
  atlas.wrapU = atlas.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  atlas.anisotropicFilteringLevel = 4;
  const listeners = [];
  function sync() { for (let i = 0; i < N; i++) data[i * 4] = td.SURF[i]; tex.update(data); }
  sync();
  // terrain reloads (save games) also restore surfaces
  td.onChange(rect => { if (rect.surface) { sync(); for (const fn of listeners) fn(rect); } });

  const api = {
    tex, atlas, types: SURFACES,
    typeAt(x, z) { const [c, r] = td.cellOf(x, z); return td.inside(c, r) ? SURFACES[td.SURF[td.idx(c, r)]] : SURFACES[0]; },
    typeOfCell(i) { return SURFACES[td.SURF[i]] || SURFACES[0]; },
    /** canPaint(c, r) -> true or a reason; set from main.js (zones, water, buildings). */
    canPaint: () => true,
    /** Paint a square brush of (2·radius+1)² cells. Returns { ok, cells } or { ok:false, reason }. */
    paint(c, r, type, radius = 0) {
      let n = 0, reason = null;
      const rect = { c0: c - radius, r0: r - radius, c1: c + radius + 1, r1: r + radius + 1, surface: true };
      for (let y = r - radius; y <= r + radius; y++) for (let x = c - radius; x <= c + radius; x++) {
        if (!td.inside(x, y)) continue;
        const ok = api.canPaint(x, y); if (ok !== true) { reason = ok; continue; }
        const i = td.idx(x, y); if (td.SURF[i] === type) continue;
        td.SURF[i] = type; data[i * 4] = type; n++;
      }
      if (!n) return { ok: false, reason: reason || "Đã là loại nền này" };
      tex.update(data);
      for (const fn of listeners) fn(rect);
      return { ok: true, cells: n };
    },
    onChange(fn) { listeners.push(fn); },
  };
  return api;
}
