import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { stepVelocity, turnTowards } from '../src/game/locomotion.ts';
import { walkDestination } from '../src/game/workQueue.ts';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected}`);
const step = (x, z, tx, tz, dt) => stepVelocity(x, z, tx, tz, dt, 16, 24, { x: 0, z: 0, dx: 0, dz: 0 });

test('stepVelocity ghi cùng object out qua mọi nhánh, không giữ lại dữ liệu của khung cũ', () => {
  const out = { x: 99, z: 99, dx: 99, dz: 99 };
  for (const [x, z, tx, tz, dt] of [
    [0, 0, 3, 1, 0.05], [3, 1, 3, 1, 0.1], [3, 0, -3, 0, 0.05],
    [3, 0, -3, 0, 0.2], [0, 0, 0, 0, 1], [2, 1, 3, 0, NaN],
  ]) {
    assert.equal(stepVelocity(x, z, tx, tz, dt, 16, 24, out), out);
    assert.deepEqual(out, step(x, z, tx, tz, dt));
  }
});

test('tăng tốc có giới hạn, tới đích không vượt; tích phân cả phần còn lại của khung', () => {
  const first = step(0, 0, 3, 0, 0.05);
  near(first.x, 0.8); near(first.dx, 0.02);
  const full = step(0, 0, 3, 0, 1);
  near(full.x, 3); near(full.dx, 3 * (1 - 3 / 16 / 2));
  assert.deepEqual(step(0, 0, 0, 0, 1), { x: 0, z: 0, dx: 0, dz: 0 });
  for (const dt of [0, -1, NaN, Infinity]) assert.deepEqual(step(2, 1, 3, 0, dt), { x: 2, z: 1, dx: 0, dz: 0 });
});

test('thả phím phanh tới 0: chạy dừng sau 0,225 s, trượt 0,6075 m, không rung quanh 0', () => {
  const braking = step(5.4, 0, 0, 0, 0.1);
  near(braking.x, 3); near(braking.dx, 0.42);
  const stop = step(5.4, 0, 0, 0, 0.225);
  near(stop.x, 0); near(stop.dx, 0.6075);
  assert.deepEqual(step(stop.x, stop.z, 0, 0, 1), { x: 0, z: 0, dx: 0, dz: 0 });
});

test('quay đầu/góc tù: phanh hướng cũ về 0 rồi mới tăng tốc hướng mới', () => {
  const before = step(3, 0, -3, 0, 0.1);
  near(before.x, 0.6); assert.ok(before.dx > 0);
  const boundary = step(3, 0, -3, 0, 0.125);
  near(boundary.x, 0); near(boundary.dx, 0.1875);
  const after = step(3, 0, -3, 0, 0.175);
  near(after.x, -0.8); near(after.dx, 0.1675);
  near(step(3, 0, -2, 2, 0.1).z, 0);
});

test('quãng đường và vận tốc giống nhau ở 30/60/144 FPS, kể cả phanh và đảo hướng', () => {
  const simulate = fps => {
    let vx = 0, vz = 0, x = 0, z = 0;
    for (const [tx, tz] of [[3, 0], [5.4, 0], [-3, 0], [0, 0]]) {
      for (let i = 0; i < fps; i++) {
        const s = step(vx, vz, tx, tz, 1 / fps);
        vx = s.x; vz = s.z; x += s.dx; z += s.dz;
      }
    }
    return { vx, vz, x, z };
  };
  const base = simulate(30);
  for (const fps of [60, 144]) for (const [key, value] of Object.entries(simulate(fps))) near(value, base[key]);
});

test('đổi hướng vuông góc liên tục, analog tỉ lệ và vận tốc không vượt mục tiêu', () => {
  const corner = step(3, 0, 0, 3, 0.01);
  assert.ok(corner.x > 0 && corner.x < 3 && corner.z > 0 && corner.z < 3);
  near(step(0, 0, 0.75, 0, 1).x, 0.75);
  const diagonal = step(0, 0, 3 / Math.SQRT2, 3 / Math.SQRT2, 1);
  near(Math.hypot(diagonal.x, diagonal.z), 3);
});

test('quay theo cung ngắn nhất qua ±π, độc lập FPS và không vượt đích', () => {
  near(turnTowards(Math.PI - 0.05, -Math.PI + 0.05, 0.1, 12), Math.PI + 0.05);
  near(turnTowards(0, 1, 0, 12), 0);
  for (const fps of [30, 144]) {
    let angle = 0;
    for (let i = 0; i < fps; i++) angle = turnTowards(angle, Math.PI, 1 / fps, 12);
    near(angle, Math.PI);
  }
});

// Chạy adapter Player thật; chỉ giả các biên GPU/GLB để kiểm tra input, va chạm và clip.
const navigationUrl = new URL('../src/game/workNavigation.js?work-test', import.meta.url).href;
const tractorUrl = new URL('../src/game/Tractor.js?T023', import.meta.url).href;
const playerUrl = new URL('../src/game/Player.js?locomotion-test', import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === playerUrl || context.parentURL === navigationUrl || context.parentURL === tractorUrl) {
    const source = specifier === '../engine/babylon.ts' ? `
      class Vector3 {
        constructor(x=0,y=0,z=0) { this.set(x,y,z); }
        set(x,y,z) { this.x=x; this.y=y; this.z=z; return this; }
        copyFrom(p) { return this.set(p.x,p.y,p.z); }
        normalize() { const n=Math.hypot(this.x,this.y,this.z)||1; this.x/=n; this.y/=n; this.z/=n; return this; }
        subtractToRef(other,out) { return out.set(this.x-other.x,this.y-other.y,this.z-other.z); }
      }
      class TransformNode { constructor() { this.position=new Vector3(); this.rotation={y:0}; } setEnabled(on) { this.enabled=on; } isEnabled() { return this.enabled; } }
      const mesh=()=>({position:{},dispose(){}});
      export const B={Vector3,TransformNode,Color3:class{},MeshBuilder:{CreateCapsule:mesh,CreateSphere:mesh}};
    ` : specifier === '../core/props.js' ? 'export const propMaterial=()=>({}), propSkinMaterial=()=>({}), propVCMaterial=()=>({});'
      : specifier === '../core/assets.js' ? 'export const loadGlb = scene => Promise.resolve(scene.glb); export const fixGlbRoot=()=>{};'
      : specifier === '../core/farmAssets.js' ? 'export const warnMissingAsset=()=>{};' : null;
    if (source) return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  }
  return next(specifier, context);
} });
let createPlayer, createWorkNavigation, createTractor;
try { ({ createPlayer } = await import(playerUrl)); ({ createWorkNavigation } = await import(navigationUrl)); ({ createTractor } = await import(tractorUrl)); } finally { hooks.deregister(); }

async function setup() {
  const groups = Object.fromEntries(['Idle', 'Walk', 'Run', 'Wade', 'Wave', 'Sit', 'Hoe'].map(name => [name, {
    name, from: 0, to: 60, frame: 0, weight: -1, starts: 0,
    targetedAnimations: [{ animation: { framePerSecond: 60 } }], isPlaying: false,
    onAnimationGroupEndObservable: { clear() { this.callback = null; }, addOnce(cb) { this.callback = cb; } },
    start(loop, speed) { this.starts++; this.frame = this.from; this.isPlaying = true; this.speedRatio = speed; this.loop = loop; },
    getCurrentFrame() { return this.isPlaying ? this.frame : 0; },
    stop() {
      if (!this.isPlaying) return;
      this.isPlaying = false;
      const cb = this.onAnimationGroupEndObservable.callback;
      this.onAnimationGroupEndObservable.clear(); cb?.();
    },
  }]));
  const scene = { glb: { root: {}, meshes: {}, animationGroups: Object.values(groups) } };
  const env = { snowCover: 0 }, keys = new Set(), stick = { x: 0, y: 0 }, stamps = [], messages = [];
  const input = { enabled: true, down: a => keys.has(a), moveVector: out => Object.assign(out, stick) };
  const terrain = { zoneAt: () => 0, NX: 100, NY: 100, X0: -50, Y0: -50, MIN_H: -4,
    cellOf: (x, z) => [Math.floor(x + 50), Math.floor(z + 50)],
    cellCenter: (c, r) => [c - 49.5, r - 49.5],
    inside: (c, r) => c >= 0 && r >= 0 && c < 100 && r < 100, isHole: () => false }, water = { surfaceAt: () => null, materials: [] };
  const walkables = { isBlocked: () => false, groundY: () => 0 };
  const player = createPlayer(scene, env, terrain, water, walkables, { unlock: 0 }, { stamp: (...p) => stamps.push(p) }, m => messages.push(m), input);
  await player.loaded;
  player.teleport(0, 0, 0);
  const cam = { position: { x: 0, y: 5, z: -10 }, getTarget: () => ({ subtractToRef: (other, out) => out.set(-other.x, -other.y, -other.z) }) };
  const tick = dt => {
    player.update(dt, cam);
    for (const g of Object.values(groups)) {
      if (!g.isPlaying) continue;
      g.frame += dt * g.speedRatio * g.targetedAnimations[0].animation.framePerSecond;
      if (g.frame >= g.to) {
        if (g.loop) g.frame = g.from + (g.frame - g.from) % (g.to - g.from);
        else g.stop();
      }
    }
  };
  const frames = (seconds = 1, fps = 60) => { for (let i = 0; i < Math.round(seconds * fps); i++) tick(1 / fps); };
  return { player, env, input, keys, stick, water, walkables, terrain, stamps, messages, groups, cam, tick, frames };
}

test('Player: 3/5,4 m/s, analog, quán tính thả phím, teleport và khóa điều khiển', async () => {
  const s = await setup(); s.stick.y = 1; s.frames();
  let z = s.player.position.z; s.frames(); near(s.player.position.z - z, 3);
  s.keys.add('run'); s.frames(); z = s.player.position.z; s.frames(); near(s.player.position.z - z, 5.4);
  s.stick.y = 0; z = s.player.position.z; s.frames(0.3); near(s.player.position.z - z, 0.729);
  s.frames(); near(s.player.position.z - z, 0.729);
  s.keys.clear(); s.stick.y = 0.25; s.frames(); z = s.player.position.z; s.frames(); near(s.player.position.z - z, 0.75);
  s.player.teleport(20, 30); s.stick.y = 0; s.frames(); near(s.player.position.z, 30);
  s.stick.y = 1; s.frames(); s.player.controllable = false; z = s.player.position.z; s.frames(); near(s.player.position.z, z);
  s.player.controllable = true; s.frames(); s.input.enabled = false; z = s.player.position.z; s.frames(); near(s.player.position.z, z);
});

test('Player: giữ hệ số mặt nền/tuyết/nước và chọn Wade theo vận tốc thật', async () => {
  const s = await setup(); s.stick.y = 1; s.player.speedAt = () => 0.8; s.env.snowCover = 1;
  s.frames(); let z = s.player.position.z; s.frames(); near(s.player.position.z - z, 3 * 0.8 * 0.85);
  s.water.surfaceAt = () => 0.6; s.frames(); z = s.player.position.z; s.frames();
  near(s.player.position.z - z, 3 * 0.8 * 0.85 * 0.45);
  near(s.player.position.y, 0); near(s.groups.Wade.weight, 1);
  near(s.groups.Wade.speedRatio, 3 * 0.8 * 0.85 * 0.45 / 1.9);
});

test('Player: bị chặn bởi nhà/bậc cao/khu khóa → không bước chân, không dấu chân', async () => {
  for (const obstacle of ['building', 'ledge', 'zone']) {
    const s = await setup(); s.stick.y = 1;
    if (obstacle === 'building') s.walkables.isBlocked = (x, z) => z > 0;
    if (obstacle === 'ledge') s.walkables.groundY = (x, z) => z > 0 ? 1 : 0;
    if (obstacle === 'zone') s.terrain.zoneAt = (x, z) => z > 0 ? 1 : 0;
    s.frames(); near(s.player.position.z, 0); assert.equal(s.stamps.length, 0); near(s.groups.Idle.weight, 1);
  }
});

test('Player: clip theo vận tốc thực, Walk↔Run có trọng số blend; phanh về Walk/Idle', async () => {
  const s = await setup(); s.stick.y = 1; s.frames();
  near(s.groups.Walk.weight, 1); near(s.groups.Walk.speedRatio, 3 * 1.55 / 4.2);
  s.keys.add('run'); s.frames(0.1);
  assert.ok(s.groups.Walk.isPlaying); assert.ok(s.groups.Run.isPlaying);
  assert.ok(s.groups.Run.weight > 0 && s.groups.Run.weight < 1);
  near(s.groups.Walk.weight + s.groups.Run.weight, 1);
  s.frames(); near(s.groups.Run.weight, 1); near(s.groups.Run.speedRatio, 5.4 * 1.25 / 7.5);
  s.keys.clear(); s.stick.y = 0; s.frames(0.05);
  assert.ok(s.groups.Run.isPlaying); // thả Shift chưa lập tức đổi clip, đang phanh
  s.frames(); near(s.groups.Idle.weight, 1);
  s.player.act('Hoe'); assert.equal(s.player.action, 'Hoe'); s.stick.y = 1; s.frames(); assert.equal(s.player.action, null);
  s.stick.y = 0; s.frames(); s.player.toggleSit(); s.frames(); assert.equal(s.player.action, 'Sit');
  s.player.teleport(1, 2); assert.equal(s.player.action, null); near(s.groups.Idle.weight, 1);
});

test('Player: giữ E gọi act mỗi 0,12 s không giảm tốc khi đi/chạy, kể cả đang tăng tốc', async () => {
  for (const fps of [30, 60, 144]) for (const run of [false, true]) {
    const baseline = await setup(), usingTool = await setup();
    for (const s of [baseline, usingTool]) { s.stick.y = 1; if (run) s.keys.add('run'); }
    let nextAction = 0;
    for (let i = 0; i < fps * 3; i++) {
      if (i / fps >= nextAction) { usingTool.player.act('Hoe'); nextAction += 0.12; }
      baseline.tick(1 / fps); usingTool.tick(1 / fps);
      near(usingTool.player.position.z, baseline.player.position.z);
      assert.equal(usingTool.player.action, null);
    }
  }
});

test('Player: chỉ xóa quán tính hành động/ngồi khi không có input di chuyển', async () => {
  for (const action of ['Hoe', 'Wave', 'Sit']) {
    const s = await setup(); s.stick.y = 1; s.frames();
    const z = s.player.position.z;
    s.stick.y = 0; s.player.act(action); s.frames(0.2);
    near(s.player.position.z, z); assert.equal(s.player.action, action);
  }
});

test('Player: hướng nhìn theo input ngay khi quay đầu còn phanh, bị chặn vẫn quay, thả phím giữ hướng', async () => {
  const s = await setup(); s.stick.y = 1; s.frames();
  const z = s.player.position.z;
  s.stick.y = -1; s.tick(0.05);
  assert.ok(s.player.position.z > z); // vẫn đang phanh vận tốc cũ
  near(s.player.facing, Math.PI); near(s.player.root.rotation.y, 12 * 0.05);
  s.stick.y = 0; s.frames(); near(s.player.facing, Math.PI); near(s.player.root.rotation.y, Math.PI);
  s.player.teleport(0, 0, 0); s.walkables.isBlocked = x => x > 0;
  s.stick.x = 1; s.frames(); near(s.player.position.x, 0);
  near(s.player.facing, Math.PI / 2); near(s.player.root.rotation.y, Math.PI / 2);
  near(s.groups.Idle.weight, 1);
  s.stick.x = 0; s.frames(); near(s.player.facing, Math.PI / 2);
});

test('Player: hành động một lần fade về Idle trước khi kết thúc, không bật weight hoặc khởi động lại Idle', async () => {
  for (const fps of [30, 60, 144]) for (const name of ['Hoe', 'Wave']) {
    const s = await setup(); s.player.act(name);
    let blendedFrames = 0, previousIdle = null;
    for (let i = 0; i < fps * 2; i++) {
      s.tick(1 / fps);
      if (s.groups[name].frame > 30 && s.groups[name].isPlaying) {
        if (s.groups.Idle.isPlaying) {
          assert.ok(s.groups.Idle.weight > 0 && s.groups.Idle.weight < 1);
          near(s.groups.Idle.weight + s.groups[name].weight, 1);
          if (previousIdle !== null) assert.ok(s.groups.Idle.weight > previousIdle);
          previousIdle = s.groups.Idle.weight; blendedFrames++;
          s.player.act(name); // giữ E không khởi động lại hành động trong đoạn fade về Idle
        }
      } else if (blendedFrames > 0) break;
    }
    assert.ok(blendedFrames >= 3);
    assert.equal(s.player.action, null); near(s.groups.Idle.weight, 1);
    const idleFrame = s.groups.Idle.frame;
    s.tick(1 / fps); assert.ok(s.groups.Idle.frame > idleFrame); near(s.groups.Idle.weight, 1);
  }
});

test('Player: chạy trên bùn/tuyết vẫn Run, thả Shift về Walk; hysteresis tránh rung clip', async () => {
  for (const [surface, snow] of [[0.75, 0], [0.85, 0], [1, 1], [0.75, 1]]) {
    const s = await setup(); s.stick.y = 1; s.keys.add('run');
    s.player.speedAt = () => surface; s.env.snowCover = snow;
    s.frames(); let z = s.player.position.z; s.frames();
    const speed = 5.4 * surface * (snow ? 0.85 : 1);
    near(s.player.position.z - z, speed); near(s.groups.Run.weight, 1);
    near(s.groups.Run.speedRatio, speed * 1.25 / 7.5);
    s.keys.clear(); s.frames(); near(s.groups.Walk.weight, 1);
  }
  const s = await setup(); s.stick.y = 1; s.keys.add('run'); s.frames();
  s.stick.y = 4.1 / 5.4; s.frames(); near(s.groups.Run.weight, 1);
  s.stick.y = 3.8 / 5.4; s.frames(); near(s.groups.Walk.weight, 1);
  s.stick.y = 4.1 / 5.4; s.frames(); near(s.groups.Walk.weight, 1);
});

test('Player: đi bộ trên đá lát speedAt=1.2 vẫn Walk, speedRatio theo tốc độ thực', async () => {
  const s = await setup(); s.stick.y = 1; s.player.speedAt = () => 1.2;
  s.frames(); const z = s.player.position.z; s.frames();
  near(s.player.position.z - z, 3 * 1.2);
  near(s.groups.Walk.weight, 1); assert.equal(s.groups.Run.isPlaying, false);
  near(s.groups.Walk.speedRatio, 3 * 1.2 * 1.55 / 4.2);
});

test('Player: chạy trên sỏi speedAt=1.05 rồi thả riêng Shift trở về Walk', async () => {
  const s = await setup(); s.stick.y = 1; s.keys.add('run'); s.player.speedAt = () => 1.05;
  s.frames(); near(s.groups.Run.weight, 1);
  s.keys.clear(); s.frames(); const z = s.player.position.z; s.frames();
  near(s.player.position.z - z, 3 * 1.05);
  near(s.groups.Walk.weight, 1); assert.equal(s.groups.Run.isPlaying, false);
  near(s.groups.Walk.speedRatio, 3 * 1.05 * 1.55 / 4.2);
});

test('Player: chạy trên bùn có tuyết vẫn Run, giữ hệ số cuối khi thả phím', async () => {
  const s = await setup(); s.stick.y = 1; s.keys.add('run');
  s.player.speedAt = () => 0.75; s.env.snowCover = 1;
  s.frames(); near(s.groups.Run.weight, 1);
  near(s.groups.Run.speedRatio, 5.4 * 0.75 * 0.85 * 1.25 / 7.5);
  s.stick.y = 0; s.keys.clear();
  s.player.speedAt = () => { assert.fail('không tính lại hệ số mặt nền khi đã thả phím'); };
  s.env.snowCover = 0;
  s.tick(0.01); near(s.groups.Run.weight, 1);
  near(s.groups.Run.speedRatio, (5.4 * 0.75 * 0.85 - 0.1) * 1.25 / 7.5);
  s.frames(); near(s.groups.Idle.weight, 1);
});

test('Player: quãng đường và góc quay tương đương ở 30/144 FPS', async () => {
  const values = [];
  for (const fps of [30, 144]) {
    const s = await setup(); s.stick.y = 1; s.frames(1, fps);
    s.stick.y = -1; s.frames(1, fps); s.stick.y = 0; s.frames(1, fps);
    values.push([s.player.position.z, s.player.root.rotation.y, s.groups.Idle.weight]);
  }
  values[0].forEach((v, i) => near(v, values[1][i]));
});


test('T-021 Player: hướng tự đi theo tọa độ world dùng cùng gia tốc 3 m/s, Shift không tự chạy', async () => {
  for (const fps of [30, 60, 144]) {
    const s = await setup(); s.keys.add('run'); s.player.setAutoMove(1, 0); s.frames(1, fps);
    const x = s.player.position.x;
    s.frames(1, fps); near(s.player.position.x - x, 3); near(s.player.position.z, 0);
    near(s.groups.Walk.speedRatio, 3 / (4.2 / 1.55));
    s.player.setAutoMove(0, 0); const end = s.player.position.x; s.frames(0.3, fps);
    near(s.player.position.x - end, 0.225);
    s.player.clearAutoMove(); s.stick.y = 1; s.frames(1, fps);
    assert.ok(s.player.position.z > 0); // nhập tay vẫn theo camera
    s.player.teleport(10, 10); s.stick.y = 0; s.frames(1, fps);
    near(s.player.position.x, 10); near(s.player.position.z, 10);
  }
});
test('T-021 Player: chỉ áp hiệu ứng ở cuối clip, một lần; hủy/di chuyển/khóa/teleport bỏ callback', async () => {
  for (const cancel of [null, 'cancel', 'move', 'lock', 'teleport', 'wave']) {
    const s = await setup(); let hits = 0, ends = 0;
    s.player.performWork('Hoe', () => hits++, () => ends++);
    s.frames(0.4); assert.equal(hits, 0);
    if (cancel === 'cancel') s.player.cancelWork();
    if (cancel === 'move') s.stick.y = 1;
    if (cancel === 'lock') s.input.enabled = false;
    if (cancel === 'teleport') s.player.teleport(20, 20);
    if (cancel === 'wave') s.player.wave();
    s.frames(2);
    assert.equal(hits, cancel ? 0 : 1); assert.equal(ends, 1);
    s.frames(2); assert.equal(hits, cancel ? 0 : 1);
  }
});
test('T-021 Player: thiếu clip vẫn đợi động tác tạm, không áp ngay khi click', async () => {
  const s = await setup(); let hits = 0;
  s.player.performWork('Build', () => hits++, () => {});
  s.frames(0.4); assert.equal(hits, 0);
  s.frames(0.4); assert.equal(hits, 1);
});

test('T-021 Player: hai việc cùng clip ở frame cuối còn isPlaying phải chạy lại từ đầu', async () => {
  const s = await setup(); let hits = 0, ends = 0;
  s.player.performWork('Hoe', () => hits++, () => ends++);
  const clip = s.groups.Hoe;
  clip.frame = clip.to;
  // Giả thứ tự Babylon: frame đã chạm cuối nhưng observable kết thúc chưa phát.
  s.player.update(0, s.cam);
  assert.equal(hits, 1); assert.equal(ends, 1); assert.equal(clip.isPlaying, true);
  s.player.performWork('Hoe', () => hits++, () => ends++);
  assert.equal(clip.starts, 2); assert.equal(clip.frame, clip.from); assert.equal(clip.isPlaying, true);
  s.player.update(.1, s.cam); assert.equal(hits, 1); assert.equal(ends, 1);
  clip.frame = clip.to; s.player.update(0, s.cam);
  assert.equal(hits, 2); assert.equal(ends, 2);
  s.player.update(.1, s.cam); assert.equal(hits, 2);
});

function workJob(x, z, execute, extra = {}) {
  return { key: `${x},${z}`, x, z, bounds: { x0: x - 0.5, x1: x + 0.5, z0: z - 0.5, z1: z + 0.5 },
    animation: 'Hoe', execute, ...extra };
}
function navigation(s) {
  const failures = [];
  const q = createWorkNavigation({ td: s.terrain, walkables: s.walkables, water: s.water, tiles: { unlock: 0 },
    player: s.player, vehicle: null }, () => failures.push('Không đến được chỗ này'));
  const simulate = (seconds, fps = 60) => {
    for (let i = 0; i < seconds * fps; i++) { q.update(1 / fps); s.tick(1 / fps); }
  };
  return { q, failures, simulate };
}
test('T-046 tay không: A* đi vòng rào tới tâm ô, không hoạt ảnh hoặc tác động (30/60/144 FPS)', async () => {
  for (const fps of [30, 60, 144]) {
    const s = await setup();
    s.walkables.isBlocked = (x, z) => x >= 3 && x < 4 && z >= -2 && z < 3;
    let actions = 0; s.player.performWork = () => actions++;
    const n = navigation(s); n.q.enqueue(walkDestination(8.5, 0.5));
    n.simulate(20, fps);
    assert.deepEqual(n.failures, []); assert.equal(n.q.current, null); assert.equal(actions, 0);
    assert.ok(Math.hypot(s.player.position.x - 8.5, s.player.position.z - .5) < .13);
    assert.equal(s.player.speed, 0);
  }
});
test('T-046 tay không: ô bị chiếm/nước sâu từ chối, hủy đích dừng đi tự động', async () => {
  for (const obstacle of ['building', 'water']) {
    const s = await setup();
    if (obstacle === 'building') s.walkables.isBlocked = (x, z) => x >= 8 && x < 9 && z >= 0 && z < 1;
    else s.water.surfaceAt = (x, z) => x >= 8 && x < 9 && z >= 0 && z < 1 ? 2 : null;
    const n = navigation(s); n.q.enqueue(walkDestination(8.5, .5)); n.simulate(1);
    assert.equal(n.failures.length, 1); assert.equal(n.q.current, null);
  }
  const s = await setup(), n = navigation(s);
  n.q.enqueue(walkDestination(8.5, .5)); n.simulate(.5); n.q.cancel(); n.simulate(.5);
  const position = { ...s.player.position }; n.simulate(1);
  assert.deepEqual({ ...s.player.position }, position); assert.equal(s.player.speed, 0);
});
test('T-021 tích hợp: click ô xa → đi vòng rào, dừng, quay mặt, hoạt ảnh, rồi đổi ô (30/60/144 FPS)', async () => {
  for (const fps of [30, 60, 144]) {
    const s = await setup();
    s.walkables.isBlocked = (x, z) => x >= 3 && x < 4 && z >= -2 && z < 3;
    const n = navigation(s); let hits = 0, location;
    n.q.enqueue(workJob(8.5, 0.5, () => { hits++; location = { ...s.player.position }; }));
    n.simulate(0.3, fps); assert.equal(hits, 0); assert.ok(s.player.position.x > 0);
    n.simulate(20, fps);
    assert.deepEqual(n.failures, []); assert.equal(hits, 1); assert.equal(n.q.current, null);
    assert.ok(location.x >= 6.6 && location.x < 8.22); assert.ok(s.player.isFacing(8.5, 0.5));
    assert.equal(s.player.speed, 0);
  }
});
test('T-021 tích hợp: nước kín không có đường, cầu trên nước đi được, không đi xuyên vật cản', async () => {
  for (const bridge of [false, true]) {
    const s = await setup(); s.water.surfaceAt = (x, z) => x >= 3 && x < 4 ? 1 : null;
    s.walkables.groundY = (x, z) => bridge && x >= 3 && x < 4 && Math.abs(z - 0.5) < 1 ? 1 : 0;
    // Cầu có dốc đầu/cuối, không dùng bậc đứng 1 m.
    if (bridge) {
      s.walkables.groundY = (x, z) => Math.abs(z - 0.5) < 1 ? Math.max(0, 1 - Math.max(3 - x, x - 4, 0)) : 0;
      s.walkables.isDeck = (x, z) => x >= 2 && x <= 5 && Math.abs(z - 0.5) < 1;
    }
    const n = navigation(s); let hits = 0;
    n.q.enqueue(workJob(8.5, 0.5, () => hits++)); n.simulate(20);
    assert.equal(hits, bridge ? 1 : 0); assert.equal(n.failures.length, bridge ? 0 : 1);
  }
});
test('T-021 tích hợp: công trình/trụ/trạm đi tới trong 2 m, không chạy hoạt ảnh nông cụ', async () => {
  for (const kind of ['processing', 'teleport', 'fuel']) {
    const s = await setup(), bounds = { x0: 8, x1: 9, z0: 0, z1: 1 };
    s.walkables.isBlocked = (x, z) => x >= 8 && x < 9 && z >= 0 && z < 1;
    const n = navigation(s); let opened = 0;
    n.q.enqueue(workJob(8.5, 0.5, () => {
      opened++;
      if (kind !== 'processing') assert.ok(Math.hypot(s.player.position.x - 8.5, s.player.position.z - 0.5) <= 2);
    }, { animation: undefined, range: kind === 'processing' ? 2 : 1.8, footprint: bounds,
      bounds: kind === 'processing' ? bounds : { x0: 8.5, x1: 8.5, z0: 0.5, z1: 0.5 } }));
    n.simulate(0.3); assert.equal(opened, 0);
    n.simulate(10); assert.equal(opened, 1); assert.deepEqual(n.failures, []);
    assert.equal(s.groups.Hoe.isPlaying, false);
  }
});
test('T-021 tích hợp: hủy giữa đường và trước cuối hoạt ảnh không đổi ô/tiền', async () => {
  for (const seconds of [0.3, 4.5]) {
    const s = await setup(), n = navigation(s); let coins = 100, changed = 0;
    for (let i = 0; i < 5; i++) n.q.enqueue(workJob(8.5 + i, 0.5, () => { coins -= 10; changed++; }));
    n.simulate(seconds); n.q.cancel(); const before = coins;
    n.simulate(10); assert.equal(coins, before);
    assert.equal(n.q.pending.length, 0); assert.equal(n.q.current, null);
    if (seconds === 0.3) { assert.equal(changed, 0); assert.equal(coins, 100); }
  }
});


test('T-021 tích hợp: 5 ô làm lần lượt, chọn gần nhất sau mỗi việc và không lặp lại ô', async () => {
  const s = await setup(), n = navigation(s), order = [];
  for (const x of [12.5, 8.5, 11.5, 9.5, 10.5]) n.q.enqueue(workJob(x, 0.5, () => order.push(x)));
  n.simulate(25);
  assert.deepEqual(order, [8.5, 9.5, 10.5, 11.5, 12.5]); assert.deepEqual(n.failures, []);
  assert.equal(n.q.current, null); assert.equal(n.q.pending.length, 0);
});
test('T-021 tích hợp: không đứng trong footprint món sắp đặt, kể cả đang đứng ngay giữa đích', async () => {
  const s = await setup(), n = navigation(s); let placed = 0;
  const bounds = { x0: -1, x1: 1, z0: -1, z1: 1 };
  n.q.enqueue(workJob(0, 0, () => {
    placed++;
    assert.ok(Math.abs(s.player.position.x) >= 1.28 || Math.abs(s.player.position.z) >= 1.28);
  }, { bounds }));
  n.simulate(8); assert.equal(placed, 1); assert.deepEqual(n.failures, []);
});

test('T-021 A* adapter: đếm mẫu thật khi đích kín nước và khi bị chia cắt bởi rào dài', async t => {
  for (const scene of ['water-target','fence-wall']) {
    const s = await setup(); s.player.teleport(.5,.5);
    let ground=0, waterSamples=0;
    s.walkables.groundY=()=>{ground++;return 0;};
    s.walkables.isBlocked=(x,z)=>scene==='fence-wall' && x>=3 && x<4;
    s.water.surfaceAt=(x,z)=>{waterSamples++;return scene==='water-target' && x>=9 && x<12 && z>=-1 && z<2 ? 1 : null;};
    const n=navigation(s); n.q.enqueue(workJob(10.5,.5,()=>assert.fail('không được tác động'))); n.q.update(.02);
    assert.equal(n.failures.length,1); assert.equal(n.q.current,null);
    t.diagnostic(`${scene}: groundY=${ground}, surfaceAt=${waterSamples}`);
    if (scene==='water-target') { assert.equal(ground,9); assert.equal(waterSamples,9); }
    else { assert.ok(ground<153000); assert.ok(waterSamples<150000); }
  }
});

test('T-023 Player: dốc nhân cùng môi trường, clip theo sp/mult; rơi/nâng bậc ở 30/144 FPS', async () => {
  for (const fps of [30,144]) {
    const s=await setup(); s.walkables.groundY=(x,z)=>z*Math.tan(25*Math.PI/180);
    s.player.speedAt=()=>.8; s.env.snowCover=1; s.stick.y=1;
    s.frames(1,fps); const z=s.player.position.z; s.frames(1,fps);
    near(s.player.position.z-z,3*.8*.85*.67); near(s.groups.Walk.speedRatio,3*.8*.85*.67/(4.2/1.55));
    s.walkables.groundY=(x,z)=>z>=0 ? 0 : .5; s.player.teleport(0,-.6); s.stick.y=1;
    let fell=false;
    for(let i=0;i<fps;i++) { s.tick(1/fps); if(s.player.position.z>0 && s.player.position.y>0 && s.player.position.y<.5) fell=true; }
    assert.equal(fell,true); near(s.player.position.y,0);
    s.stick.y=-1; let lifted=false;
    for(let i=0;i<fps*2;i++) { s.tick(1/fps); if(s.player.position.z<0 && s.player.position.y>0 && s.player.position.y<.49) lifted=true; }
    assert.equal(lifted,true); near(s.player.position.y,.5,1e-4);
  }
});
test('T-023 Player: teleport tránh đích bị chặn/nước sâu/biên, giữ vị trí khi không có bãi an toàn', async () => {
  const s=await setup(); s.walkables.isBlocked=(x,z)=>Math.abs(x)<1&&Math.abs(z)<1;
  assert.equal(s.player.teleport(0,0),true); assert.equal(s.player.movementRules.stand(s.player.position.x,s.player.position.z),true);
  s.water.surfaceAt=(x,z)=>x>10?2:null; assert.equal(s.player.teleport(11,0),true); assert.ok(s.player.position.x<=9.7);
  s.water.surfaceAt=()=>null; assert.equal(s.player.teleport(49,0),true); assert.ok(s.player.position.x<=48.7);
  const old={...s.player.position}; s.walkables.isBlocked=()=>true;
  assert.equal(s.player.teleport(0,0),false); assert.deepEqual({...s.player.position},old);
});
test('T-023 navigation adapter: A* từ chối dốc 45° bằng cùng luật của Player', async () => {
  const s=await setup(); s.walkables.groundY=(x,z)=>Math.max(0,x-2);
  const n=navigation(s); let hits=0; n.q.enqueue(workJob(8.5,.5,()=>hits++)); n.simulate(10);
  assert.equal(hits,0); assert.equal(n.failures.length,1); assert.ok(s.player.position.x<2.5);
});
async function tractorSetup() {
  const s=await setup();
  const tractor=await createTractor({glb:{root:{},meshes:{}}},s.env,s.terrain,s.water,s.walkables,{unlock:0},s.input,s.player);
  const cam={position:{x:0,y:5,z:-10},getTarget:()=>({x:0,z:0})};
  return {...s,tractor,drive:(seconds,fps=60)=>{for(let i=0;i<seconds*fps;i++) tractor.update(1/fps,cam);}};
}
test('T-023 Tractor thật: ngưỡng nước 0,5 m, dốc 45°, trượt tường, không rơi vách 2 m', async () => {
  for(const obstacle of ['water','slope','cliff','wall']) {
    const s=await tractorSetup(); assert.equal(s.tractor.toggle(2).ok,true);
    if(obstacle==='water') s.water.surfaceAt=(x,z)=>z>1?1.5:null;
    if(obstacle==='slope') s.walkables.groundY=(x,z)=>Math.max(0,z-1);
    if(obstacle==='cliff') s.walkables.groundY=(x,z)=>z>1?-2:0;
    if(obstacle==='wall') {s.walkables.isBlocked=(x,z)=>z>1;s.stick.x=.5;}
    s.stick.y=1; s.drive(1); assert.ok(s.tractor.position.z<=1);
    if(obstacle==='wall') assert.ok(s.tractor.position.x>1);
  }
  const s=await tractorSetup(); s.water.surfaceAt=()=>.5; assert.equal(s.tractor.toggle(2).ok,true);
  s.stick.y=1; s.drive(1); assert.ok(s.tractor.position.z>5);
});
test('T-023/T-067 Tractor: xuống xe cần bãi ngoài thân; xuống rồi xe biến mất (không chặn, không chiếm ô)', async () => {
  const s=await tractorSetup(); assert.equal(s.tractor.toggle(2).ok,true);
  s.walkables.isBlocked=(x,z)=>Math.hypot(x,z)>.6;
  assert.equal(s.tractor.toggle(2).ok,false); assert.equal(s.tractor.driving,true);
  s.walkables.isBlocked=()=>false; assert.equal(s.tractor.toggle(2).ok,true);
  assert.ok(Math.hypot(s.player.position.x,s.player.position.z)>=1.3);
  assert.equal(s.tractor.blocks(0,0),false); assert.equal(s.tractor.occupiesCell(0,0),false);
  assert.equal(s.tractor.root.isEnabled(),false);
  assert.equal(s.tractor.toggle(2).ok,true, 'gọi lại được ngay');
  s.tractor.reset(); assert.equal(s.tractor.blocks(0,0),false);
});

test('T-023 sửa 1: Player/Tractor không leo dốc 45°/48° xoay 45° hoặc xuống vách đất liên tục', async () => {
  for (const fps of [30, 144]) for (const kind of ['player', 'tractor']) for (const degrees of [45, 48, 'cliff']) {
    const s = await (kind === 'player' ? setup() : tractorSetup());
    if (kind === 'tractor') assert.equal(s.tractor.toggle(2).ok, true);
    s.walkables.groundY = degrees === 'cliff' ? (x, z) => -3 * Math.max(0, Math.min(1, z))
      : (x, z) => (x + z) * Math.SQRT1_2 * Math.tan(degrees * Math.PI / 180);
    s.keys.add('run');
    s.stick.x = degrees === 'cliff' ? 0 : Math.SQRT1_2;
    s.stick.y = degrees === 'cliff' ? 1 : Math.SQRT1_2;
    if (kind === 'player') s.frames(1, fps); else s.drive(1, fps);
    const p = kind === 'player' ? s.player.position : s.tractor.position;
    near(p.x, 0); near(p.z, 0);
  }
});

test('T-023 sửa 1: Player/Tractor xuống dốc 30° đi/chạy bám đất, khe hở <2 cm', async () => {
  for (const fps of [30, 60, 144]) for (const kind of ['player', 'tractor']) for (const run of [false, true]) {
    const s = await (kind === 'player' ? setup() : tractorSetup());
    s.walkables.groundY = (x, z) => -z * Math.tan(Math.PI / 6);
    if (kind === 'tractor') assert.equal(s.tractor.toggle(2).ok, true);
    if (run) s.keys.add('run');
    s.stick.y = 1;
    let gap = 0;
    for (let i = 0; i < fps * 2; i++) {
      if (kind === 'player') s.tick(1 / fps); else s.drive(1 / fps, fps);
      const p = kind === 'player' ? s.player.position : s.tractor.position;
      gap = Math.max(gap, Math.abs(p.y - s.walkables.groundY(p.x, p.z)));
    }
    assert.ok(gap < .02, `${kind}, run=${run}, ${fps} FPS: gap=${gap}`);
  }
});

test('T-023 sửa 1: trượt Player/Tractor giảm tốc theo dốc 25° của hướng thực đi', async () => {
  for (const kind of ['player', 'tractor']) {
    const s = await (kind === 'player' ? setup() : tractorSetup());
    s.walkables.groundY = (x, z) => z * Math.tan(25 * Math.PI / 180);
    if (kind === 'tractor') assert.equal(s.tractor.toggle(2).ok, true);
    s.walkables.isBlocked = x => x > (kind === 'player' ? .300001 : .450001);
    s.stick.x = Math.SQRT1_2; s.stick.y = Math.SQRT1_2;
    const advance = () => kind === 'player' ? s.frames() : s.drive(1);
    const p = kind === 'player' ? s.player.position : s.tractor.position;
    advance(); const z = p.z; advance();
    near(p.x, 0); near(p.z - z, (kind === 'player' ? 3 : 9) * Math.SQRT1_2 * .67, .001);
  }
});

