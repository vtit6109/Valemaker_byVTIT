// GLSL shared by every lit surface: lighting, fog, cloud shadows, noise.
export const ENV_UNIFORMS = [
  "sunDir", "sunElevation", "sunColor", "ambSky", "ambGround", "fogColor", "fogDensity", "camPos", "time",
  "wetness", "snowCover", "rainAmt", "cloudCover", "cloudOffset", "skyZenith", "skyHorizon",
  "sunGlow", "mist", "wind", "windDir", "brightness",
];

// Cloud field shared by the sky dome and the cloud shadows on the ground.
// cloud_noise.webp (Blender bake, T-053 WebP): R = cumulus field (seamless fBm, mean 0.5 / sd 0.16), G = fine detail, B = cirrus streaks.
// Cumulus = clustered, domain-warped blobs with fluffy eroded edges; coverage
// (cloudCover 0..1) moves the threshold in noise "sigma" units, so sunny skies
// get a few separate clouds and rain gives a near overcast deck.
export const GLSL_CLOUD = `
const float CLOUD_H=320.;
float cN(float v,float m,float s){return (v-m)/s;}
float cloudDensity(vec2 w){
 vec2 uv=w*0.00052+cloudOffset;
 vec2 warp=vec2(texture2D(cloudTex,uv*0.61+vec2(0.52,0.21)).g,texture2D(cloudTex,uv*0.61+vec2(0.17,0.83)).g)-0.73;
 warp*=0.2;
 float big=cN(texture2D(cloudTex,uv*0.19+vec2(0.13,0.71)).r,0.5,0.16);
 float b1=cN(texture2D(cloudTex,uv+warp).r,0.5,0.16);
 float b2=cN(texture2D(cloudTex,uv*2.3+warp*1.7+vec2(0.31,0.67)).r,0.5,0.16);
 float dt=cN(texture2D(cloudTex,uv*6.3+warp*2.4+vec2(0.77,0.19)).g,0.73,0.095);
 float n=b1+b2*0.18+big*0.35+dt*0.05;
 float th=mix(1.5,-1.5,cloudCover);
 float c=smoothstep(th,th+0.9,n);
 return c*c*(3.-2.*c);}
`;

export const GLSL_ENV = `
uniform vec3 sunDir;uniform float sunElevation;uniform vec3 sunColor;uniform vec3 ambSky;uniform vec3 ambGround;
uniform vec3 fogColor;uniform float fogDensity;uniform vec3 camPos;uniform float time;
uniform float wetness;uniform float snowCover;uniform float rainAmt;uniform float cloudCover;uniform vec2 cloudOffset;
uniform vec3 skyZenith;uniform vec3 skyHorizon;uniform sampler2D cloudTex;
uniform float brightness;uniform vec3 sunGlow;uniform float mist;uniform float wind;uniform vec2 windDir;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);}
${GLSL_CLOUD}
/* T-059: bóng mây rõ khi trời nắng có mây rải rác; trời u ám thì nắng đã tán xạ (sunColor yếu) nên bóng nhạt dần */
float cloudShade(vec2 xz){vec2 w=xz+sunDir.xz/max(sunDir.y,0.2)*CLOUD_H;
 return 1.-cloudDensity(w)*(0.62-0.22*cloudCover);}
vec3 ambient(vec3 N){return mix(ambGround,ambSky,N.y*0.5+0.5);}
vec3 skyReflect(vec3 R){return mix(skyHorizon,skyZenith,clamp(R.y*1.4,0.,1.));}
/* aerial perspective: haze glows toward the sun, low mist settles in hollows */
vec3 applyFog(vec3 c,vec3 p,float k){vec3 v=p-camPos;float d=length(v);v/=max(d,1e-3);
 float sun=pow(max(dot(v,sunDir),0.),5.)*(1.-cloudCover*0.7);
 vec3 fc=mix(fogColor,sunGlow*0.8+fogColor*0.35,sun*0.4);
 float low=mist*exp(-max(p.y+0.5,0.)*0.35);
 float f=1.-exp(-d*fogDensity*k*(1.+low*2.5));
 f=max(f,low*0.22*smoothstep(8.,60.,d));
 return mix(c*brightness,fc*brightness,f);}
/* the travelling gust field shared by grass, bushes and the ground */
float gustAt(vec2 xz){return vnoise(xz*0.06+windDir*time*0.9)*0.7+vnoise(xz*0.17+windDir*time*1.6)*0.3;}
`;

// For vertex shaders that only need noise + time.
export const GLSL_NOISE = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);}
`;

// Shared locked-area fog; the texture is rebuilt only when the unlocked ring changes.
export const LOCKED_UNIFORMS = ['lockedOrigin', 'lockedSize', 'lockedUnlock'];
export const GLSL_LOCKED = `
uniform sampler2D lockedTex;uniform vec2 lockedOrigin;uniform vec2 lockedSize;uniform float lockedUnlock;
float lockedFog(vec2 xz){
 vec2 uv=(xz-lockedOrigin+0.5)/lockedSize;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;
 float d=texture2D(lockedTex,uv).r;
 float mask=smoothstep(0.002,0.05,d);
 float n=vnoise(xz*0.10+vec2(time*0.012,time*0.007));
 return mask*mix(0.31,0.68,smoothstep(0.05,0.9,d))*mix(0.65,1.18,n);
}
vec3 applyLockedFog(vec3 c,vec2 xz){
 vec3 tint=mix(fogColor*0.55,ambSky*0.7+vec3(0.12,0.15,0.19),0.55);
 return mix(c,tint,clamp(lockedFog(xz),0.,0.72));
}`;
