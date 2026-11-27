import { B } from '../engine/babylon.ts';

// One byte per cell: zero in open land, increasing with distance into locked land.
export function createLockedFog(scene, td, env) {
  const { NX, NY, X0, Y0, ZN } = td;
  const data = new Uint8Array(NX * NY), distance = new Int32Array(data.length);
  const queue = new Int32Array(data.length);
  const tex = new B.RawTexture(data, NX, NY, B.Engine.TEXTUREFORMAT_RED, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
  tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  env.lockedTex = tex;
  env.lockedOrigin = new B.Vector2(X0, Y0);
  env.lockedSize = new B.Vector2(NX, NY);
  function setUnlock(unlock) {
    env.lockedUnlock = unlock;
    let head = 0, tail = 0;
    for (let i = 0; i < data.length; i++) {
      if (ZN[i] <= unlock) { distance[i] = 0; queue[tail++] = i; }
      else distance[i] = -1;
    }
    while (head < tail) {
      const i = queue[head++], x = i % NX, y = Math.floor(i / NX), d = distance[i] + 1;
      for (const j of [x > 0 ? i - 1 : -1, x + 1 < NX ? i + 1 : -1, y > 0 ? i - NX : -1, y + 1 < NY ? i + NX : -1]) {
        if (j >= 0 && distance[j] < 0) { distance[j] = d; queue[tail++] = j; }
      }
    }
    for (let i = 0; i < data.length; i++) data[i] = distance[i] === 0 ? 0 : Math.min(255, Math.max(1, distance[i]) * 13);
    tex.update(data);
  }
  setUnlock(0);
  return { setUnlock };
}
