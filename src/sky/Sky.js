// Sky: one dome shader draws the gradient, sun disc + halo, moon, stars,
// thin layered clouds and the rainbow, so clouds properly cover the sun and moon.
// Blender assets: cloud_noise.webp (seamless cloud field, also used for the
// cloud shadows on the ground), moon.webp, sun_halo.webp (T-053: WebP từ PNG Blender).
// Every frame it writes the lighting part of `env` that all materials share.
import { skyClockAt } from "./skyClock.js";
import { GLSL_CLOUD } from "../core/shaderlib.js";
import { B } from "../engine/babylon.ts";
import { arcDir, moonDir, moonPhase, moonIllumination, nightLight, moonLitDir, weatherLightLevel } from "./celestial.ts";

B.Effect.ShadersStore.skyVertexShader = `precision highp float;
attribute vec3 position;uniform mat4 worldViewProjection;varying vec3 vDir;
void main(){vDir=position;gl_Position=worldViewProjection*vec4(position,1.);}`;
B.Effect.ShadersStore.skyFragmentShader = `precision highp float;
varying vec3 vDir;
uniform vec3 sunTrue;uniform vec3 sunColor;uniform vec3 ambSky;uniform vec3 skyZenith;uniform vec3 skyHorizon;uniform vec3 ambGround;uniform vec3 sunGlow;
uniform vec3 camPos;uniform float starAmt;uniform float rainbow;uniform float time;uniform float cloudCover;uniform vec2 cloudOffset;uniform float storm;
uniform float brightness;uniform float sunVis;uniform float moonVis;uniform float moonShow;uniform vec3 moonDir;uniform vec3 moonLit;
uniform sampler2D cloudTex;uniform sampler2D moonTex;uniform sampler2D haloTex;
float h3(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
${GLSL_CLOUD}
vec2 billboard(vec3 d,vec3 c,float size){vec3 r=normalize(cross(vec3(0.,1.,0.),c));vec3 u=cross(c,r);return vec2(dot(d,r),dot(d,u))/size;}
void main(){
 vec3 d=normalize(vDir);float h=d.y;
 vec3 col=mix(skyHorizon,skyZenith,pow(clamp(h,0.,1.),0.45));
 if(h<0.)col=mix(skyHorizon,skyHorizon*0.75+ambGround*0.25,clamp(-h*3.,0.,1.));
 float sd=dot(d,sunTrue);
 /* sun glow, halo (Blender sprite) and disc */
 col+=sunGlow*(pow(max(sd,0.),8.)*0.18+pow(max(sd,0.),60.)*0.3)*sunVis;
 if(sd>0.8){vec2 q=billboard(d,sunTrue,0.42)*0.5+0.5;if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){vec4 hl=texture2D(haloTex,q);col+=hl.rgb*hl.a*hl.a*sunGlow*0.45*sunVis;}}
 float disc=smoothstep(0.99935,0.99962,sd);
 col=mix(col,sunGlow*2.2+vec3(0.4),disc*sunVis);
 /* stars and moon (Blender sprite) */
 if(starAmt>0.){vec3 g=floor(d*260.);float s=step(0.9975,h3(g));float tw=0.6+0.4*sin(time*3.+h3(g+1.)*40.);
   col+=vec3(0.9,0.93,1.)*s*tw*starAmt*smoothstep(0.,0.25,h);}
 /* T-059: trăng có vị trí riêng theo pha; phần sáng là phía quay về mặt trời (khuyết/tròn/không trăng) */
 vec3 md=moonDir;
 col+=vec3(0.55,0.62,0.8)*pow(max(dot(d,md),0.),30.)*0.07*moonVis;vec3 base=col;
 col+=vec3(0.55,0.62,0.8)*pow(max(dot(d,md),0.),300.)*0.3*moonVis;
 if(moonShow>0.&&dot(d,md)>0.95){vec2 b=billboard(d,md,0.06);vec2 q=b*0.5+0.5;
   if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){vec4 m=texture2D(moonTex,q);
     vec3 r=normalize(cross(vec3(0.,1.,0.),md));vec3 u=cross(md,r);
     vec3 n=r*b.x+u*b.y-md*sqrt(max(0.,1.-dot(b,b)));
     float lit=max(smoothstep(-0.06,0.06,dot(n,moonLit)),0.05*starAmt);
     col=mix(col,base,m.a*moonShow*(1.-lit)); /* phần tối che quầng hẹp quanh trăng (giữ sao và quầng rộng) */
     col=mix(col,m.rgb*vec3(0.95,0.97,1.05),m.a*moonShow*lit);}
   }
 /* clouds: a layer at CLOUD_H metres, thin wispy cirrus above it */
 if(h>0.0){
   float t=CLOUD_H/max(h,0.02);vec2 w=camPos.xz+d.xz*t;
   float horizon=smoothstep(0.015,0.2,h);
   float dens=cloudDensity(w)*horizon;
   float toward=cloudDensity(w+sunTrue.xz*45.);
   float light=clamp(1.-(toward-dens*0.35)*0.9,0.25,1.);
   vec3 shade=ambSky*2.3+skyHorizon*0.25;
   vec3 lit=shade*mix(0.55,1.,light)+sunColor*1.35*light*max(sunTrue.y+0.25,0.)/1.25;
   lit+=sunGlow*pow(max(sd,0.),5.)*0.55*(1.-dens)*sunVis;      /* bright rims near the sun */
   /* T-059: mưa → mây đen dày, đáy mây nặng tối hơn */
   lit=mix(lit,lit*vec3(0.3,0.32,0.36)*mix(1.,0.65,dens),storm);
   float a=dens*mix(0.82,0.99,storm);
   /* cirrus: faint wisps in a few patches, two crossing directions, never a full-sky striping */
   vec2 cw=(camPos.xz+d.xz*(CLOUD_H*2.6/max(h,0.12)))*0.00042+cloudOffset*0.3;
   float pm=smoothstep(0.9,2.0,cN(texture2D(cloudTex,cw*0.17+vec2(0.61,0.33)).r,0.5,0.16));
   float sel=smoothstep(-0.6,0.6,cN(texture2D(cloudTex,cw*0.11+vec2(0.2,0.9)).g,0.73,0.095));
   vec2 cr=mat2(0.64,-0.77,0.77,0.64)*cw;
   vec2 wq=(texture2D(cloudTex,cw*1.3).gg*vec2(1.,-1.)-vec2(0.73,-0.73))*0.25;
   float s1=texture2D(cloudTex,cw*1.6+wq).b,s2=texture2D(cloudTex,cr*1.6+wq+vec2(0.4,0.1)).b;
   float st=smoothstep(0.8,0.93,mix(s1,s2,sel));
   float ci=st*pm*0.22*(1.-cloudCover*0.8)*smoothstep(0.1,0.4,h)*(0.25+0.75*sunVis);
   vec3 cic=mix(vec3(1.),sunGlow,0.35)*(ambSky*1.6+sunColor*1.1);
   col=mix(col,cic,ci*(1.-a));
   col=mix(col,lit,a);
 }
 /* rainbow sits in front of the clouds */
 if(rainbow>0.){float ra=dot(d,-sunTrue);float x=(ra-0.743)/0.03;
   if(abs(x)<1.){vec3 rb=clamp(abs(fract(vec3(x*0.5+0.5)+vec3(0.,0.33,0.67))*6.-3.)-1.,0.,1.);
     col+=rb*(1.-abs(x))*rainbow*0.28*smoothstep(0.,0.12,h);}}
 gl_FragColor=vec4(col*brightness,1.);
}`;

const C3 = (r, g, b) => new B.Color3(r, g, b);
// Palettes by sun elevation: [elev, zenith, horizon, sunColor, ambSky, ambGround, glow]
const KEYS = [
  [-0.35, C3(0.015, 0.03, 0.08), C3(0.06, 0.09, 0.18), C3(0.32, 0.39, 0.60), C3(0.20, 0.25, 0.38), C3(0.10, 0.12, 0.19), C3(0.2, 0.25, 0.4)],
  [-0.08, C3(0.08, 0.10, 0.24), C3(0.42, 0.28, 0.34), C3(0.40, 0.34, 0.42), C3(0.25, 0.24, 0.32), C3(0.14, 0.13, 0.16), C3(0.8, 0.4, 0.3)],
  [0.06, C3(0.30, 0.40, 0.70), C3(0.98, 0.66, 0.42), C3(0.78, 0.48, 0.28), C3(0.26, 0.25, 0.32), C3(0.19, 0.14, 0.11), C3(1.0, 0.6, 0.3)],
  [0.30, C3(0.30, 0.55, 0.92), C3(0.70, 0.82, 0.95), C3(0.62, 0.60, 0.55), C3(0.31, 0.36, 0.43), C3(0.21, 0.19, 0.16), C3(1.0, 0.9, 0.7)],
  [1.00, C3(0.24, 0.50, 0.92), C3(0.66, 0.80, 0.96), C3(0.66, 0.64, 0.58), C3(0.32, 0.37, 0.44), C3(0.22, 0.20, 0.17), C3(1.0, 0.95, 0.8)],
];
function palette(e, out) {
  let a = KEYS[0], b = KEYS[0], t = 0;
  if (e >= KEYS[KEYS.length - 1][0]) a = b = KEYS[KEYS.length - 1];
  else for (let i = 0; i < KEYS.length - 1; i++) {
    if (e >= KEYS[i][0] && e <= KEYS[i + 1][0]) { a = KEYS[i]; b = KEYS[i + 1]; t = (e - a[0]) / (b[0] - a[0]); break; }
  }
  t = t * t * (3 - 2 * t);
  for (let k = 0; k < 6; k++) B.Color3.LerpToRef(a[k + 1], b[k + 1], t, out[k]);
}

export function createSky(scene, env, clock = () => ({ now: Date.now(), epoch: Date.now() })) {
  const cloudTex = new B.Texture("assets/textures/cloud_noise.webp", scene, false, false, B.Texture.TRILINEAR_SAMPLINGMODE);
  cloudTex.wrapU = cloudTex.wrapV = B.Texture.WRAP_ADDRESSMODE;
  env.cloudTex = cloudTex;
  const moonTex = new B.Texture("assets/textures/moon.webp", scene, false, false);
  const haloTex = new B.Texture("assets/textures/sun_halo.webp", scene, false, false);
  moonTex.wrapU = moonTex.wrapV = haloTex.wrapU = haloTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;

  const dome = B.MeshBuilder.CreateSphere("sky", { diameter: 1800, segments: 48, sideOrientation: B.Mesh.BACKSIDE }, scene);
  const skyMat = new B.ShaderMaterial("skyMat", scene, "sky", {
    attributes: ["position"],
    uniforms: ["worldViewProjection", "sunTrue", "sunColor", "ambSky", "skyZenith", "skyHorizon", "ambGround", "sunGlow", "camPos",
      "brightness", "starAmt", "rainbow", "time", "cloudCover", "cloudOffset", "storm", "sunVis", "moonVis", "moonShow", "moonDir", "moonLit"],
    samplers: ["cloudTex", "moonTex", "haloTex"],
  });
  skyMat.backFaceCulling = false; skyMat.disableDepthWrite = true;
  skyMat.setTexture("cloudTex", cloudTex); skyMat.setTexture("moonTex", moonTex); skyMat.setTexture("haloTex", haloTex);
  dome.material = skyMat; dome.infiniteDistance = true; dome.isPickable = false;

  // T-062: 1 ngày trong game = 15 phút thật (900 s).
  const state = { hour: 9.0, day: 1, dayLength: 900, paused: false };
  const sunTrue = new B.Vector3(), moon = new B.Vector3(), moonLit = new B.Vector3(), zenith = new B.Vector3(0.15, 1, 0.1).normalize();
  const night = { moonVis: 0, light: 0, moonLight: 0, moonWeight: 0 };
  const colors = Array.from({ length: 6 }, () => new B.Color3());
  const grey = new B.Color3(), greyDim = new B.Color3(), ambient = new B.Color3();
  const greyBase = C3(0.56, 0.6, 0.65);

  let offset = 0;
  function update(dt) {
    const { now, epoch } = clock();
    Object.assign(state, skyClockAt(now + offset, epoch, state.dayLength));
    // Sun rises in the east (+x) at 6:00, passes over the mountains in the north (+z)
    // at noon at ~55°, sets in the west at 18:00: in front of the default camera.
    arcDir(state.hour, sunTrue);
    // T-059: trăng theo pha (chu kỳ vài ngày game): có đêm trăng tròn, đêm trăng khuyết, đêm không trăng.
    const phase = moonPhase(state.day, state.hour), illum = moonIllumination(phase);
    moonDir(state.hour, phase, moon);
    nightLight(moon.y, illum, night);
    moonLitDir(moon, sunTrue, phase, moonLit);
    env.sunDir.copyFrom(sunTrue);
    const e = sunTrue.y;
    env.sunElevation = e; // keep the true sun elevation before sunDir switches to moonlight
    palette(e, colors);
    const [zen, hor, sunC, ambS, ambG, glow] = colors;
    const oc = env.cloudCover, storm = Math.min(1, Math.max(env.rainAmt, env.snowAmt * 0.6));
    greyBase.scaleToRef(Math.max(0.12, Math.min(1, (e + 0.25) * 2.2)), grey);
    const g = Math.min(1, oc * 0.45 + storm * 0.5);
    grey.scaleInPlace(1 - storm * 0.38); // T-059: mưa → trời xám chì
    grey.scaleToRef(0.85, greyDim);
    B.Color3.LerpToRef(zen, greyDim, g, env.skyZenith);
    B.Color3.LerpToRef(hor, grey, g, env.skyHorizon);
    // Đêm (mặt trời dưới chân trời): ánh sáng trực tiếp theo trăng – tròn sáng, khuyết mờ, không trăng chỉ ánh sao.
    const nightK = Math.max(0, Math.min(1, (-e - 0.02) * 10));
    const direct = 1 + (night.light - 1) * nightK;
    // Mây che: nắng/trăng yếu đi; mưa thì gần như chỉ còn ánh sáng tán xạ.
    // Ban đêm mây/mưa chỉ bớt một phần ánh sáng, để đêm mưa vẫn thấy ruộng (T-082).
    const dimK = 1 - nightK * 0.7;
    sunC.scaleToRef((1 - (0.35 * oc + 0.45 * storm) * dimK) * direct, env.sunColor);
    ambS.scaleToRef(1.15, ambient);
    B.Color3.LerpToRef(ambS, ambient, g, env.ambSky);
    env.ambSky.scaleInPlace(1 - nightK * 0.15 * (1 - Math.min(1, night.moonLight * 1.5)) - storm * 0.12 * dimK);
    env.ambGround.copyFrom(ambG);
    env.sunGlow.copyFrom(glow);
    B.Color3.LerpToRef(env.skyHorizon, grey, 0.15 + storm * 0.4, env.fogColor);
    env.fogDensity = 0.0024 + storm * 0.006 + env.snowAmt * 0.004;
    env.lightLevel = weatherLightLevel(e);
    env.starAmt = Math.max(0, Math.min(1, (-e - 0.02) * 5));
    // low mist in hollows at dawn and dusk, after rain and on quiet nights
    const hh = state.hour;
    env.mist = Math.min(1, (Math.exp(-(((hh - 6.4) / 1.2) ** 2)) + Math.exp(-(((hh - 18.8) / 1.3) ** 2)) * 0.6) * 0.6 + env.wetness * 0.25 + env.starAmt * 0.12) * (1 - Math.min(env.wind, 2) * 0.2);
    // at night the light comes from the moon, on the opposite side
    // Đêm: ánh sáng (và bóng mây) đi từ hướng mặt trăng; không trăng thì ánh sao mờ từ gần đỉnh trời.
    if (e < -0.06) {
      // Trộn liên tục theo ánh trăng: trăng mọc/lặn thì bóng mây trượt dần, không nhảy.
      env.sunDir.copyFrom(moon); env.sunDir.y = Math.max(env.sunDir.y, 0.25); env.sunDir.normalize();
      B.Vector3.LerpToRef(zenith, env.sunDir, night.moonWeight, env.sunDir);
      env.sunDir.normalize();
    }
    scene.clearColor.set(env.skyHorizon.r, env.skyHorizon.g, env.skyHorizon.b, 1);
    // clouds drift with the wind (texture offset; ground shadows use the same offset)
    const sp = (0.6 + env.wind * 1.4) * dt * 0.0011;
    env.cloudOffset.x += env.windDir.x * sp * 6; env.cloudOffset.y += env.windDir.y * sp * 6;

    skyMat.setVector3("sunTrue", sunTrue);
    skyMat.setColor3("sunColor", env.sunColor); skyMat.setColor3("ambSky", env.ambSky);
    skyMat.setColor3("skyZenith", env.skyZenith); skyMat.setColor3("skyHorizon", env.skyHorizon);
    skyMat.setColor3("ambGround", env.ambGround); skyMat.setColor3("sunGlow", env.sunGlow);
    skyMat.setVector3("camPos", env.camPos);
    skyMat.setFloat("brightness", env.brightness);
    skyMat.setFloat("starAmt", env.starAmt); skyMat.setFloat("rainbow", env.rainbow);
    skyMat.setFloat("time", env.time); skyMat.setFloat("cloudCover", oc); skyMat.setVector2("cloudOffset", env.cloudOffset);
    skyMat.setFloat("storm", storm);
    skyMat.setFloat("sunVis", Math.max(0, Math.min(1, (e + 0.06) * 8)));
    // Trăng ban ngày (chiều thượng huyền, sáng hạ huyền) mờ hơn ban đêm.
    const above = Math.max(0, Math.min(1, (moon.y + 0.02) * 6)), dayFade = 0.4 + 0.6 * env.starAmt;
    skyMat.setFloat("moonShow", above * dayFade);
    skyMat.setFloat("moonVis", night.moonVis * dayFade);
    skyMat.setVector3("moonDir", moon); skyMat.setVector3("moonLit", moonLit);
  }
  return {
    update, state,
    setHour(h) {
      const { now, epoch } = clock();
      const current = skyClockAt(now + offset, epoch, state.dayLength);
      offset += (h - current.hour) * state.dayLength * 1000 / 24;
      update(0);
    },
    get offset() { return offset; },
    setOffset(value) { offset = Number.isFinite(value) ? value : 0; },
    get hour() { return state.hour; },
    get day() { return state.day; },
    /** Game-time step in days for a real-time step dt (0 while paused). */
    daysFor(dt) { return state.paused ? 0 : dt / state.dayLength; },
    /** Jump forward (for testing or sleeping); returns the days skipped. */
    skip(days) { offset += days * state.dayLength * 1000; update(0); return days; },
  };
}
