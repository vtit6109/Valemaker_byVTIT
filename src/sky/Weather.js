// Weather: sunny / cloudy / rain / snow with smooth transitions.
// Particles use the Blender sprites (rain_drop, splash, snowflake, soft).
// Writes cloudCover / rainAmt / snowAmt / wetness / snowCover / rainbow into env,
// waters farm tiles while it rains and keeps footprints in the snow.
import { weatherAt, isRain, rainTick, migrateWeatherEffects, WEATHER_SPELL_MS } from "../systems/progression/weather.ts";
import { B } from "../engine/babylon.ts";

const WEATHER = {
  sunny: { cloud: 0.25, rain: 0, snow: 0 },
  cloudy: { cloud: 0.75, rain: 0, snow: 0 },
  rain: { cloud: 1, rain: 1, snow: 0 },
  storm: { cloud: 1.0, rain: 1.6, snow: 0 },
  snow: { cloud: 0.85, rain: 0, snow: 1 },
};

// terrain = { td, material }, water = { surfaceAt(x, z), river: river mesh }
export function createWeather(scene, env, terrain, tiles, water, options = {}) {
  const { NX, NY, X0, Y0 } = terrain.td;
  let target = WEATHER.sunny, name = "sunny";
  let effects = "auto", weatherEpoch = null, weatherSpell = -1;
  let rainTimer = 0, rainbowT = 0, wasRaining = false;

  // footprints: 2 texels per metre, R = how deep the print is (0..255)
  const FW = NX * 2, FH = NY * 2;
  const foot = new Uint8Array(FW * FH * 4);
  const footTex = new B.RawTexture(foot, FW, FH, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
  footTex.wrapU = footTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  terrain.material.setTexture("footTex", footTex);
  terrain.material.setTexture("tileTex", tiles.tex);
  let footDirty = false, footFill = 0;

  const tRain = new B.Texture("assets/textures/rain_drop.png", scene);
  const tSplash = new B.Texture("assets/textures/splash.png", scene);
  const tSnow = new B.Texture("assets/textures/snowflake.png", scene);
  const tSoft = new B.Texture("assets/textures/soft.png", scene);

  // rain streaks around the camera
  const rain = new B.ParticleSystem("rain", 9000, scene);
  rain.particleTexture = tRain;
  rain.emitter = new B.Vector3();
  rain.minEmitBox = new B.Vector3(-35, 0, -35); rain.maxEmitBox = new B.Vector3(35, 0, 35);
  rain.billboardMode = B.ParticleSystem.BILLBOARDMODE_STRETCHED;
  rain.minSize = 0.11; rain.maxSize = 0.15; rain.minScaleY = 6; rain.maxScaleY = 9;
  rain.minLifeTime = 1.1; rain.maxLifeTime = 1.4;
  rain.direction1 = new B.Vector3(-1, -24, -1); rain.direction2 = new B.Vector3(1, -26, 1);
  rain.minEmitPower = 1; rain.maxEmitPower = 1; rain.gravity = new B.Vector3(0, -4, 0);
  rain.emitRate = 0; rain.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  rain.start();

  // splashes on the ground / water near the player
  const splash = new B.ParticleSystem("splash", 1500, scene);
  splash.particleTexture = tSplash; splash.emitter = new B.Vector3();
  splash.minLifeTime = 0.25; splash.maxLifeTime = 0.4; splash.emitRate = 0;
  splash.addSizeGradient(0, 0.12); splash.addSizeGradient(1, 0.75);
  splash.direction1 = splash.direction2 = new B.Vector3(0, 0.01, 0); splash.minEmitPower = splash.maxEmitPower = 0;
  splash.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  let center = new B.Vector3();
  splash.startPositionFunction = (wm, pos) => {
    const x = center.x + (Math.random() - 0.5) * 36, z = center.z + (Math.random() - 0.5) * 36;
    const w = water.surfaceAt(x, z);
    pos.set(x, Math.max(terrain.td.hAt(x, z), w ?? -99) + 0.03, z);
  };
  splash.start();

  // snowflakes drifting with turbulence
  const snow = new B.ParticleSystem("snow", 6000, scene);
  snow.particleTexture = tSnow; snow.emitter = new B.Vector3();
  snow.minEmitBox = new B.Vector3(-40, -18, -40); snow.maxEmitBox = new B.Vector3(40, 4, 40);
  snow.minSize = 0.1; snow.maxSize = 0.22; snow.minLifeTime = 9; snow.maxLifeTime = 13;
  snow.direction1 = new B.Vector3(-0.4, -1.7, -0.4); snow.direction2 = new B.Vector3(0.4, -2.3, 0.4);
  snow.minEmitPower = 1; snow.maxEmitPower = 1; snow.gravity = B.Vector3.Zero();
  snow.minAngularSpeed = -1.5; snow.maxAngularSpeed = 1.5;
  snow.noiseTexture = new B.NoiseProceduralTexture("snowNoise", 128, scene);
  snow.noiseTexture.animationSpeedFactor = 1.5; snow.noiseTexture.brightness = 0.5; snow.noiseTexture.octaves = 3;
  snow.noiseStrength = new B.Vector3(2.5, 0.4, 2.5);
  snow.emitRate = 0; snow.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  snow.start();

  // soft mist puffs at the waterfall base (always on)
  const mist = new B.ParticleSystem("mist", 300, scene);
  mist.particleTexture = tSoft;
  mist.minLifeTime = 1.5; mist.maxLifeTime = 3; mist.emitRate = 30;
  mist.addSizeGradient(0, 0.8); mist.addSizeGradient(1, 3.2);
  mist.color1 = new B.Color4(1, 1, 1, 0.22); mist.color2 = new B.Color4(1, 1, 1, 0.12); mist.colorDead = new B.Color4(1, 1, 1, 0);
  mist.direction1 = new B.Vector3(-0.5, 0.4, -0.5); mist.direction2 = new B.Vector3(0.5, 1.0, 0.5);
  mist.minEmitPower = 0.3; mist.maxEmitPower = 0.8; mist.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  mist.emitter = findWaterfall(); mist.minEmitBox = new B.Vector3(-1.5, 0, -1.5); mist.maxEmitBox = new B.Vector3(1.5, 0.3, 1.5);
  mist.start();

  function findWaterfall() {
    // steepest ribbon step = foot of the waterfall
    const m = water.river, p = m.getVerticesData("position"), st = m.getVerticesData("steep");
    let best = 0, bi = 0;
    for (let i = 0; i < st.length; i++) if (st[i] > best) { best = st[i]; bi = i; }
    let j = bi; while (j + 2 < st.length && st[j + 2] > 0.2) j += 2;
    return new B.Vector3(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
  }

  const approach = (cur, tgt, rate, dt) => cur + Math.max(-rate * dt, Math.min(rate * dt, tgt - cur));

  // Compatibility with old callers: manual rain/snow now mean Automatic.
  function set(n) { effects = migrateWeatherEffects(n); }

  function stamp(x, z) {
    if (env.snowCover < 0.08) return;
    const fx = Math.floor((x - X0) * 2), fz = Math.floor((z - Y0) * 2);
    for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) {
      const c = fx + a, r = fz + b;
      if (c < 0 || r < 0 || c >= FW || r >= FH) continue;
      foot[(r * FW + c) * 4] = 255;
    }
    footDirty = true;
  }

  function update(dt, cam, playerPos, now, epoch, instant = false, realDt = dt) {
    // Only the farm clock determines rain watering; visual interpolation never does.
    if (now !== undefined && epoch !== undefined) {
      const spell = Math.floor(Math.max(0, now - epoch) / WEATHER_SPELL_MS);
      if (epoch !== weatherEpoch || spell !== weatherSpell) {
        name = weatherAt(now, epoch); weatherEpoch = epoch; weatherSpell = spell;
      }
    }
    target = WEATHER[effects === "sunny" ? "sunny" : name];
    if (instant) { env.cloudCover = target.cloud; env.rainAmt = Math.min(target.rain, 1); env.snowAmt = target.snow; }
    // T-059: mây đen kéo tới trước, mưa chỉ rơi khi mây đã dày; tạnh thì mưa ngớt trước rồi mây mới tan.
    env.cloudCover = approach(env.cloudCover, target.cloud, target.rain > 0 ? 0.2 : 0.12, dt);
    const underCloud = Math.max(0, Math.min(1, (env.cloudCover - 0.7) / 0.22));
    env.rainAmt = approach(env.rainAmt, Math.min(target.rain, 1) * underCloud, 0.2, dt);
    env.snowAmt = approach(env.snowAmt, target.snow, 0.15, dt);
    const sunny = 1 - env.cloudCover;
    // wetness builds while raining and dries in the sun
    env.wetness = Math.min(1, Math.max(0, env.wetness + (env.rainAmt * dt / 20) - (env.rainAmt < 0.05 ? dt / 70 * (0.4 + sunny) : 0)));
    // snow settles slowly and melts faster in rain or sun
    env.snowCover = Math.min(1, Math.max(0, env.snowCover + env.snowAmt * dt / 35 - (env.snowAmt < 0.05 ? dt / 45 * (0.3 + sunny + env.rainAmt * 2) : 0)));
    env.wind = approach(env.wind, api.baseWind * (target.rain > 1 ? 1.8 : target.rain > 0 ? 1.25 : 1), 0.5, dt);

    const lvl = env.lightLevel, brightness = env.brightness;
    center = playerPos;
    rain.emitter.set(cam.target.x, cam.target.y + 22, cam.target.z);
    rain.emitRate = env.rainAmt * 5500 * (target.rain > 1 ? 1.5 : 1);
    rain.direction1.set(env.windDir.x * env.wind * 3 - 1, -24, env.windDir.y * env.wind * 3 - 1);
    rain.direction2.set(env.windDir.x * env.wind * 3 + 1, -26, env.windDir.y * env.wind * 3 + 1);
    rain.color1.set((0.75 * lvl + 0.25) * brightness, (0.8 * lvl + 0.25) * brightness, (0.85 * lvl + 0.3) * brightness, 0.6); rain.color2 = rain.color1;
    splash.emitRate = env.rainAmt * 450;
    splash.color1.set(lvl * brightness, lvl * brightness, lvl * brightness, 1); splash.color2 = splash.color1; splash.colorDead.set(lvl * brightness, lvl * brightness, lvl * brightness, 0);
    snow.emitter.set(cam.target.x, cam.target.y + 20, cam.target.z);
    snow.emitRate = env.snowAmt * 700;
    snow.gravity.set(env.windDir.x * env.wind * 0.4, 0, env.windDir.y * env.wind * 0.4);
    snow.color1.set((lvl * 0.9 + 0.1) * brightness, (lvl * 0.9 + 0.1) * brightness, (lvl * 0.9 + 0.15) * brightness, 0.95); snow.color2 = snow.color1;
    mist.color1.set(lvl * brightness, lvl * brightness, lvl * brightness, 0.22);
    mist.color2.set(lvl * brightness, lvl * brightness, lvl * brightness, 0.12);

    // rain waters tilled tiles
    if (isRain(name)) {
      const tick = rainTick(rainTimer, realDt);
      rainTimer = tick.timer;
      if (tick.water) {
        if (options.onRain) options.onRain(); else tiles.waterAll();
      }
    } else rainTimer = 0;
    // rainbow when the rain stops while the sun is up
    if (env.rainAmt > 0.6) wasRaining = true;
    if (wasRaining && env.rainAmt < 0.15 && env.cloudCover < 0.8 && env.sunElevation > 0.05) { rainbowT = 40; wasRaining = false; }
    rainbowT = Math.max(0, rainbowT - dt);
    env.rainbow = Math.min(1, rainbowT / 8) * Math.min(1, (40 - rainbowT) / 4) * (1 - env.rainAmt);

    // falling snow slowly fills footprints back in
    footFill += dt;
    if (footFill > 1.5) {
      footFill = 0;
      const k = env.snowAmt > 0.2 ? 10 : (env.snowCover < 0.05 ? 255 : 0);
      if (k > 0) { for (let i = 0; i < foot.length; i += 4) if (foot[i]) foot[i] = Math.max(0, foot[i] - k); footDirty = true; }
    }
    if (footDirty) { footTex.update(foot); footDirty = false; }
  }
  const api = { set, update, stamp, baseWind: 1, get name() { return name; } };
  return api;
}
