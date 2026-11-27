import { B } from '../engine/babylon.ts';
import { createFarmInstances } from './CropView.js';

// Billboard VFX uses the existing soft texture; its vertex drift needs no per-frame allocations.
B.Effect.ShadersStore.lockedMistVertexShader = `precision highp float;
attribute vec3 position;attribute vec2 uv;uniform mat4 worldViewProjection;uniform float time;
varying vec2 vUV;
void main(){vUV=uv;vec3 p=position;p.x+=sin(time*0.16+uv.y*1.5)*0.18;gl_Position=worldViewProjection*vec4(p,1.);}`;
B.Effect.ShadersStore.lockedMistFragmentShader = `precision highp float;
varying vec2 vUV;uniform sampler2D mistTex;uniform vec3 fogColor;uniform vec3 ambSky;uniform vec3 sunColor;uniform float brightness;
void main(){float a=texture2D(mistTex,vUV).a*0.42;vec3 c=mix(fogColor*0.55,ambSky*0.7+vec3(0.12,0.15,0.19),0.55);gl_FragColor=vec4(c*brightness,a);}`;

export function createLockedBoundary(scene, td, water, env, props) {
  const walls = createFarmInstances(scene, env, 'lockedWall');
  const material = new B.ShaderMaterial('lockedMistMat', scene, 'lockedMist', {
    attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'time', 'fogColor', 'ambSky', 'sunColor', 'brightness'],
    samplers: ['mistTex'], needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.setTexture('mistTex', new B.Texture('assets/textures/soft.png', scene));
  env.materials.push(material);
  const mist = Array.from({ length: 64 }, (_, i) => {
    const mesh = B.MeshBuilder.CreatePlane(`lockedMist_${i}`, { size: 1 }, scene);
    mesh.material = material; mesh.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false; mesh.checkCollisions = false; mesh.setEnabled(false);
    return mesh;
  });
  let source = null, unlock = 0, quality = 'high', segments = [], lastX = Infinity, lastZ = Infinity;
  function render() {
    walls.update(source ? segments.map((s, id) => ({ id, source, x: s.x, y: s.y, z: s.z, yaw: s.yaw })) : []);
    lastX = Infinity;
  }
  function update(pos) {
    if ((pos.x-lastX)**2+(pos.z-lastZ)**2 < 900) return;
    lastX = pos.x; lastZ = pos.z;
    const count = quality === 'low' ? 0 : quality === 'high' ? 64 : 32;
    const nearby = segments.slice().sort((a,b) => (a.x-pos.x)**2+(a.z-pos.z)**2 - ((b.x-pos.x)**2+(b.z-pos.z)**2)).slice(0, Math.min(100, segments.length));
    for (let i = 0; i < mist.length; i++) {
      const mesh = mist[i], active = i < count && nearby.length > 0;
      mesh.setEnabled(active);
      if (!active) continue;
      const s = nearby[Math.floor(i * nearby.length / count)];
      mesh.position.set(s.x + s.dx * (3 + i % 3), s.y + 2.3 + (i % 3) * 0.4, s.z + s.dz * (3 + i % 3));
      mesh.scaling.set(10, 4.5, 1);
    }
  }

  function rebuild() {
    segments = [];
    const { NX, NY, X0, Y0, ZN } = td;
    const add = (c, r, dc, dr) => {
      const a = ZN[td.idx(c, r)] <= unlock, b = ZN[td.idx(c + dc, r + dr)] <= unlock;
      if (a === b) return;
      const sign = a ? 1 : -1, dx = dc * sign, dz = dr * sign;
      const x = X0 + c + dc * 0.5 + dx * 0.13, z = Y0 + r + dr * 0.5 + dz * 0.13;
      // Sample the whole segment and both sides to keep water crossings open.
      for (const t of [-0.5, 0, 0.5]) for (const offset of [-0.15, 0.15]) {
        const sx = x + dr * t + dc * offset, sz = z + dc * t + dr * offset;
        const level = water.surfaceAt(sx, sz);
        if (level !== null && td.hAt(sx, sz) < level) return;
      }
      segments.push({ x, z, y: td.hAt(x, z), dx, dz, yaw: dc ? Math.PI / 2 : 0 });
    };
    for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
      if (c + 1 < NX) add(c, r, 1, 0);
      if (r + 1 < NY) add(c, r, 0, 1);
    }
    render();
  }
  rebuild();
  void props.ensureItem('deco_hang_rao_da_1x1').then(() => {
    if (scene.isDisposed) return;
    source = props.meshes.deco_hang_rao_da_1x1;
    if (source) render();
  }).catch(error => console.warn('Không thể tải tường đá:', error));
  return {
    update,
    setUnlock(value) { if (unlock !== value) { unlock = value; rebuild(); } },
    setQuality(value) { if (quality !== value) { quality = value; render(); } },
  };
}
