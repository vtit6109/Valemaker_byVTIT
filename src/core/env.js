// One "env" object drives lighting and weather for the whole scene.
// sky/Sky.js and sky/Weather.js write it, applyEnv() pushes it into materials.
import { B } from "../engine/babylon.ts";

const bindings = [
  ['setVector3', ['sunDir', 'camPos']],
  ['setColor3', ['sunColor', 'ambSky', 'ambGround', 'fogColor', 'skyZenith', 'skyHorizon', 'sunGlow']],
  ['setVector2', ['cloudOffset', 'windDir', 'lockedOrigin', 'lockedSize']],
  ['setFloat', ['sunElevation', 'fogDensity', 'time', 'wetness', 'snowCover', 'rainAmt', 'cloudCover', 'mist', 'wind', 'lockedUnlock', 'brightness']],
];
const applied = new WeakMap();

/** Push the current env values into a ShaderMaterial. */
export function applyEnv(mat, env) {
  let previous = applied.get(mat);
  if (!previous) { previous = {}; applied.set(mat, previous); }
  // Babylon ShaderMaterial retains vector/color references; in-place changes are
  // read on bind. Rebind only replacements, plus scalars/textures that changed.
  for (const [setter, names] of bindings) for (const name of names) {
    if (env[name] !== undefined && previous[name] !== env[name]) {
      mat[setter](name, env[name]); previous[name] = env[name];
    }
  }
  if (env.lockedTex && mat.options.samplers.includes("lockedTex") && previous.lockedTex !== env.lockedTex) {
    mat.setTexture("lockedTex", env.lockedTex); previous.lockedTex = env.lockedTex;
  }
  if (env.cloudTex && previous.cloudTex !== env.cloudTex) {
    mat.setTexture("cloudTex", env.cloudTex); previous.cloudTex = env.cloudTex;
  }
}

/** Default env: a clear mid-morning. sky.js / weather.js overwrite it every frame. */
export function createEnv() {
  return {
    sunDir: new B.Vector3(-0.45, 0.78, -0.43).normalize(),
    sunElevation: 0.78 / Math.hypot(-0.45, 0.78, -0.43), // true sun, even when sunDir follows the moon
    sunColor: new B.Color3(0.62, 0.6, 0.55),
    ambSky: new B.Color3(0.31, 0.36, 0.43),
    ambGround: new B.Color3(0.21, 0.19, 0.16),
    fogColor: new B.Color3(0.7, 0.8, 0.92),
    fogDensity: 0.0035,
    camPos: new B.Vector3(),
    time: 0, brightness: 1,
    wetness: 0, snowCover: 0, rainAmt: 0, snowAmt: 0,
    cloudCover: 0.3, cloudOffset: new B.Vector2(0, 0),
    skyZenith: new B.Color3(0.3, 0.55, 0.92),
    skyHorizon: new B.Color3(0.7, 0.82, 0.95),
    sunGlow: new B.Color3(1, 0.9, 0.7),
    starAmt: 0, rainbow: 0, mist: 0,
    wind: 1, windDir: new B.Vector2(0.9, 0.4).normalize(),
    lightLevel: 1, // 0 = night, 1 = full day (used to tint particles)
    materials: [],  // every ShaderMaterial that wants env uniforms
  };
}
