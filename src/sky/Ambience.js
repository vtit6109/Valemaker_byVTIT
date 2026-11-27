// Ambience: small living details around the player.
//   day   pollen and seed fluff drifting in the sun
//   night fireflies over the grass, more near water
// Uses the Blender sprite soft.png. Fades with time of day and weather.
import { B } from "../engine/babylon.ts";

export function createAmbience(scene, env, td, water) {
  const tSoft = new B.Texture("assets/textures/soft.png", scene);
  const center = new B.Vector3();

  const pollen = new B.ParticleSystem("pollen", 500, scene);
  pollen.particleTexture = tSoft; pollen.emitter = new B.Vector3();
  pollen.minEmitBox = new B.Vector3(-16, 0.2, -16); pollen.maxEmitBox = new B.Vector3(16, 3.5, 16);
  pollen.minSize = 0.035; pollen.maxSize = 0.07; pollen.minLifeTime = 6; pollen.maxLifeTime = 10;
  pollen.direction1 = new B.Vector3(-0.15, -0.02, -0.15); pollen.direction2 = new B.Vector3(0.15, 0.08, 0.15);
  pollen.minEmitPower = 1; pollen.maxEmitPower = 1; pollen.gravity = B.Vector3.Zero();
  pollen.noiseTexture = new B.NoiseProceduralTexture("pollenNoise", 64, scene);
  pollen.noiseTexture.animationSpeedFactor = 0.6; pollen.noiseStrength = new B.Vector3(0.5, 0.25, 0.5);
  pollen.addColorGradient(0, new B.Color4(1, 0.97, 0.85, 0)); pollen.addColorGradient(0.2, new B.Color4(1, 0.97, 0.85, 0.8));
  pollen.addColorGradient(0.8, new B.Color4(1, 0.97, 0.85, 0.8)); pollen.addColorGradient(1, new B.Color4(1, 0.97, 0.85, 0));
  pollen.blendMode = B.ParticleSystem.BLENDMODE_ADD; pollen.emitRate = 0; pollen.start();

  const flies = new B.ParticleSystem("fireflies", 260, scene);
  flies.particleTexture = tSoft; flies.emitter = new B.Vector3();
  flies.minEmitBox = new B.Vector3(-20, 0.3, -20); flies.maxEmitBox = new B.Vector3(20, 2.2, 20);
  flies.minSize = 0.08; flies.maxSize = 0.16; flies.minLifeTime = 4; flies.maxLifeTime = 8;
  flies.direction1 = new B.Vector3(-0.2, -0.05, -0.2); flies.direction2 = new B.Vector3(0.2, 0.12, 0.2);
  flies.minEmitPower = 1; flies.maxEmitPower = 1; flies.gravity = B.Vector3.Zero();
  flies.noiseTexture = new B.NoiseProceduralTexture("flyNoise", 64, scene);
  flies.noiseTexture.animationSpeedFactor = 1.2; flies.noiseStrength = new B.Vector3(1.2, 0.6, 1.2);
  const g = (t, a) => flies.addColorGradient(t, new B.Color4(0.75 * a, 1.0 * a, 0.35 * a, a));
  g(0, 0); g(0.15, 1); g(0.3, 0.15); g(0.45, 1); g(0.6, 0.2); g(0.75, 1); g(1, 0);   // blinking
  flies.blendMode = B.ParticleSystem.BLENDMODE_ADD; flies.emitRate = 0; flies.start();
  // fireflies like water: place them on grass and on river banks
  flies.startPositionFunction = (wm, pos) => {
    for (let k = 0; k < 4; k++) {
      const x = center.x + (Math.random() - 0.5) * 40, z = center.z + (Math.random() - 0.5) * 40;
      const nearWater = water.surfaceAt(x + 1.5, z) !== null || water.surfaceAt(x - 1.5, z) !== null;
      if (k < 3 && !nearWater && Math.random() < 0.55) continue;
      pos.set(x, Math.max(td.hAt(x, z), water.surfaceAt(x, z) ?? -99) + 0.3 + Math.random() * 1.8, z);
      return;
    }
  };

  return {
    update(playerPos) {
      center.copyFrom(playerPos);
      pollen.emitter.set(playerPos.x, td.hAt(playerPos.x, playerPos.z), playerPos.z);
      const day = Math.max(0, Math.min(1, (env.sunDir.y - 0.05) * 4)) * (env.starAmt > 0 ? 0 : 1);
      const calm = (1 - env.rainAmt) * (1 - env.snowAmt) * (1 - env.cloudCover * 0.6);
      pollen.emitRate = 45 * day * calm;
      flies.emitRate = 38 * env.starAmt * (1 - env.rainAmt) * (1 - env.snowAmt) * (1 - env.snowCover);
    },
  };
}
