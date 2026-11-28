// Lit material for props: bridge, buildings, character, decorations.
import { GLSL_ENV, ENV_UNIFORMS, GLSL_LOCKED, LOCKED_UNIFORMS } from "./shaderlib.js";
import { B } from "../engine/babylon.ts";

/** Plain lit material for props (bridge, character, future buildings). */
B.Effect.ShadersStore.propVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;
uniform mat4 world;uniform mat4 worldViewProjection;
varying vec3 vPos;varying vec3 vN;
void main(){vec4 w=world*vec4(position,1.);vPos=w.xyz;vN=normalize(mat3(world)*normal);gl_Position=worldViewProjection*vec4(position,1.);}`;
B.Effect.ShadersStore.propFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;
uniform vec3 albedo;uniform float outdoor;
${GLSL_ENV}
${GLSL_LOCKED}
void main(){
 vec3 N=normalize(vN);vec3 V=normalize(camPos-vPos);if(dot(N,V)<0.)N=-N;
 vec3 c=albedo*mix(1.,0.65,wetness*outdoor*(1.-snowCover));
 float sm=smoothstep(0.55,0.9,N.y)*smoothstep(0.1,0.7,snowCover)*outdoor;c=mix(c,vec3(0.93,0.95,1.),sm);
 vec3 lit=c*(ambient(N)+sunColor*max(dot(N,sunDir),0.)*cloudShade(vPos.xz));
 gl_FragColor=vec4(applyFog(applyLockedFog(lit,vPos.xz),vPos,1.),1.);
}`;

export function propMaterial(scene, env, name, color, outdoor = 1) {
  const m = new B.ShaderMaterial(name, scene, "prop", {
    attributes: ["position", "normal"],
    uniforms: ["world", "worldViewProjection", "albedo", "outdoor"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["cloudTex", "lockedTex"],
  });
  m.setColor3("albedo", color);
  m.setFloat("outdoor", outdoor);
  m.backFaceCulling = false;
  env.materials.push(m);
  return m;
}

/** Same look for models that carry their colours as vertex colours (buildings.glb).
 *  `ghost` > 0 draws a see-through placement preview tinted by `tint`. */
B.Effect.ShadersStore.propVCVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;attribute vec4 color;
uniform mat4 world;uniform mat4 worldViewProjection;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;varying float vEm;
void main(){vec4 w=world*vec4(position,1.);vPos=w.xyz;vN=normalize(mat3(world)*normal);vCol=pow(max(color.rgb,vec3(0.)),vec3(1./2.2));vEm=1.-clamp(color.a,0.,1.);gl_Position=worldViewProjection*vec4(position,1.);}`;
/* vertex alpha < 1 marks glowing parts (lantern paper, windows): lit at dusk and night */
B.Effect.ShadersStore.propVCFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;varying float vEm;
uniform float outdoor;uniform float ghost;uniform float emissive;uniform vec3 tint;
${GLSL_ENV}
${GLSL_LOCKED}
void main(){
 vec3 N=normalize(vN);vec3 V=normalize(camPos-vPos);if(dot(N,V)<0.)N=-N;
 vec3 c=vCol*mix(1.,0.7,wetness*outdoor*(1.-snowCover));
 float sm=smoothstep(0.55,0.9,N.y)*smoothstep(0.1,0.7,snowCover)*outdoor;c=mix(c,vec3(0.93,0.95,1.),sm);
 vec3 lit=c*(ambient(N)*1.1+sunColor*max(dot(N,sunDir),0.)*cloudShade(vPos.xz));
 float night=smoothstep(0.18,-0.06,sunElevation);
 lit=mix(lit,vCol*(0.55+4.0*night)+lit*0.3,vEm*emissive);
 if(ghost>0.){gl_FragColor=vec4(mix(lit,tint,0.55)*brightness,0.55);return;}
 gl_FragColor=vec4(applyFog(applyLockedFog(lit,vPos.xz),vPos,1.),1.);
}`;

export function propVCMaterial(scene, env, name, { outdoor = 1, ghost = false, emissive = true } = {}) {
  const m = new B.ShaderMaterial(name, scene, "propVC", {
    attributes: ["position", "normal", "color"],
    uniforms: ["world", "worldViewProjection", "outdoor", "ghost", "emissive", "tint"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["cloudTex", "lockedTex"], needAlphaBlending: ghost,
  });
  m.setFloat("outdoor", outdoor); m.setFloat("ghost", ghost ? 1 : 0); m.setFloat("emissive", emissive ? 1 : 0); m.setColor3("tint", new B.Color3(0.4, 1, 0.5));
  m.backFaceCulling = false;
  env.materials.push(m);
  return m;
}

/** Skinned version of propVC for characters (char_*.glb): same lighting, fog, wetness and
 *  snow as the buildings, plus a soft rim so the character reads against the grass. */
B.Effect.ShadersStore.propSkinVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;attribute vec4 color;
#include<bonesDeclaration>
uniform mat4 world;uniform mat4 viewProjection;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;
void main(){mat4 finalWorld=world;
#include<bonesVertex>
vec4 w=finalWorld*vec4(position,1.);vPos=w.xyz;vN=normalize(mat3(finalWorld)*normal);
vCol=pow(max(color.rgb,vec3(0.)),vec3(1./2.2));gl_Position=viewProjection*w;}`;
B.Effect.ShadersStore.propSkinFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;varying vec3 vCol;
uniform float outdoor;
${GLSL_ENV}
${GLSL_LOCKED}
void main(){
 vec3 N=normalize(vN);vec3 V=normalize(camPos-vPos);if(dot(N,V)<0.)N=-N;
 vec3 c=vCol*mix(1.,0.72,wetness*outdoor*(1.-snowCover));
 float sm=smoothstep(0.6,0.95,N.y)*smoothstep(0.2,0.8,snowCover)*outdoor*0.8;c=mix(c,vec3(0.93,0.95,1.),sm);
 float wrap=max(dot(N,sunDir)*0.8+0.2,0.);
 vec3 lit=c*(ambient(N)*1.15+sunColor*wrap*cloudShade(vPos.xz));
 lit+=c*pow(1.-max(dot(N,V),0.),3.)*0.35*(ambSky+sunColor*0.3);
 gl_FragColor=vec4(applyFog(applyLockedFog(lit,vPos.xz),vPos,1.),1.);
}`;

export function propSkinMaterial(scene, env, name, { outdoor = 1 } = {}) {
  const m = new B.ShaderMaterial(name, scene, "propSkin", {
    attributes: ["position", "normal", "color"],
    uniforms: ["world", "viewProjection", "outdoor"].concat(ENV_UNIFORMS, LOCKED_UNIFORMS),
    samplers: ["cloudTex", "lockedTex"],
  });
  m.setFloat("outdoor", outdoor);
  m.backFaceCulling = false;
  env.materials.push(m);
  return m;
}
