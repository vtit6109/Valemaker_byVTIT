// One water shader for rivers, lakes and dug ponds: waves, flow, depth colour,
// shore foam, waterfall foam, rain rings, edge ice and player ripples.
// Depth comes from the terrain height texture, so any new pond gets correct
// shores and foam without extra work.
import { GLSL_ENV, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from "../../core/shaderlib.js";
import { B } from "../../engine/babylon.ts";

B.Effect.ShadersStore.waterVertexShader = `precision highp float;
attribute vec3 position;attribute vec2 uv;attribute float flow;attribute float steep;
uniform mat4 worldViewProjection;
varying vec3 vPos;varying vec2 vUV;varying float vFlow;varying float vSteep;
void main(){vPos=position;vUV=uv;vFlow=flow;vSteep=steep;gl_Position=worldViewProjection*vec4(position,1.);}`;

B.Effect.ShadersStore.waterFragmentShader = `precision highp float;
varying vec3 vPos;varying vec2 vUV;varying float vFlow;varying float vSteep;
uniform sampler2D hTex;uniform vec2 gridOrigin;uniform vec2 gridSize;
uniform vec3 player;uniform float playerInWater;
${GLSL_ENV}
${GLSL_LOCKED}
float th(vec2 xz){vec2 g=xz-gridOrigin;vec2 i=floor(g);vec2 f=g-i;vec2 ts=1./gridSize;
 float a=texture2D(hTex,(i+vec2(0.5,0.5))*ts).r,b=texture2D(hTex,(i+vec2(1.5,0.5))*ts).r;
 float c=texture2D(hTex,(i+vec2(0.5,1.5))*ts).r,d=texture2D(hTex,(i+vec2(1.5,1.5))*ts).r;
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float wh(vec2 c){return vnoise(c)*0.5+vnoise(c*2.3+vec2(5.2,1.3))*0.25+vnoise(c*5.1-vec2(2.1,7.7))*0.12;}
void main(){
 vec2 xz=vPos.xz;
 float depth=vPos.y-th(xz);
 float spd=0.7+vSteep*7.;
 vec2 c=mix(xz*0.55+vec2(time*0.12,time*0.07),vec2(vUV.x*3.,vUV.y*7.-time*spd),vFlow);
 float e=0.06;
 float hx=wh(c+vec2(e,0.))-wh(c-vec2(e,0.)),hz=wh(c+vec2(0.,e))-wh(c-vec2(0.,e));
 float k=(1.6+vSteep*4.)*(1.+rainAmt*0.6);
 vec3 N=normalize(vec3(-hx*k,1.,-hz*k));
 /* rain rings */
 if(rainAmt>0.01){vec2 gg=xz*1.3;vec2 id=floor(gg);vec2 f=fract(gg)-0.5;float t=fract(time*1.4+hash(id));
   float r=(1.-smoothstep(0.,0.06,abs(length(f)-t*0.45)))*(1.-t)*rainAmt*step(0.35,hash(id+floor(time*1.4+hash(id))));N=normalize(N+vec3(f.x,0.,f.y)*r*2.5);}
 /* player ripples */
 if(playerInWater>0.5){vec2 dv=xz-player.xz;float dd=length(dv);
   if(dd<4.){float r=sin(dd*9.-time*7.)*exp(-dd*0.9)*0.35;N=normalize(N+vec3(dv.x,0.,dv.y)/max(dd,0.01)*r);}}
 vec3 V=normalize(camPos-vPos);
 float fres=0.04+0.86*pow(1.-max(dot(N,V),0.),4.);
 vec3 deep=vec3(0.04,0.20,0.32),shallow=vec3(0.22,0.55,0.58);
 /* T-070: nước đứng (hồ/kênh đào ~0,5 m) nhìn như sâu hơn để cùng màu với sông, không nhạt/thấy đáy */
 float look=depth*mix(2.4,1.,vFlow);
 vec3 wcol=mix(shallow,deep,smoothstep(0.05,1.6,look));
 float dif=max(dot(N,sunDir),0.)*cloudShade(xz);
 vec3 lightC=ambient(N)*1.4+sunColor*dif*1.2;
 vec3 col=mix(wcol*lightC,skyReflect(reflect(-V,N)),fres);
 vec3 Hh=normalize(V+sunDir);col+=sunColor*pow(max(dot(N,Hh),0.),180.)*3.5*(1.-cloudCover*0.85);
 /* foam: shoreline + waterfall */
 float fn=vnoise(c*3.+vec2(time*0.6,0.));
 /* T-070: nước đứng (hồ/kênh đào, thường nông) chỉ có bọt sát mép, không phủ trắng cả mặt */
 float shore=(1.-smoothstep(0.0,mix(0.09,0.32,vFlow),depth))*smoothstep(0.35,0.7,fn+0.25*sin(time*1.5+xz.x*0.7));
 float fall=smoothstep(0.08,0.35,vSteep)*(0.55+0.45*vnoise(vec2(vUV.x*8.,vUV.y*20.-time*9.)));
 float foam=clamp(shore*0.85+fall,0.,1.);
 col=mix(col,vec3(0.95,0.97,0.98)*lightC,foam);
 float alpha=clamp(0.5+look*0.45,0.5,0.93);alpha=max(alpha,foam);
 /* thin ice along still edges when snow lies */
 float ice=smoothstep(0.55,0.12,depth)*smoothstep(0.4,0.9,snowCover)*(1.-vFlow*0.6);
 col=mix(col,vec3(0.85,0.92,0.97)*(0.85+0.15*vnoise(xz*2.))*lightC,ice);alpha=max(alpha,ice*0.95);
 alpha*=smoothstep(-0.05,0.05,depth);
 gl_FragColor=vec4(applyFog(applyLockedFog(col,vPos.xz),vPos,1.),alpha);
}`;


export function createWaterMaterial(scene, env, td, hTex, name = "waterMat") {
  const m = new B.ShaderMaterial(name, scene, "water", {
    attributes: ["position", "uv", "flow", "steep"],
    uniforms: ["worldViewProjection", "gridOrigin", "gridSize", "player", "playerInWater"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["hTex", "cloudTex", "lockedTex"], needAlphaBlending: true,
  });
  m.backFaceCulling = false;
  m.setTexture("hTex", hTex);
  m.setVector2("gridOrigin", new B.Vector2(td.X0, td.Y0));
  m.setVector2("gridSize", new B.Vector2(td.NX, td.NY));
  m.setVector3("player", B.Vector3.Zero());
  m.setFloat("playerInWater", 0);
  env.materials.push(m);
  return m;
}
