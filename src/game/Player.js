// Main character: the farmer from assets/models/char_farmer.glb (Blender: blender/Myfarm_Character.blend).
// Walks on terrain and walkables (bridge, later tunnel floors), wades through rivers and dug ponds,
// leaves footprints in snow. Animations: Idle/Walk/Run/Wade by speed, one-shot actions per tool.
// Phím KHÔNG nghe trực tiếp nữa: `input` (src/input/inputManager.ts) cho biết hành động đang giữ
// (moveForward/Back/Left/Right, run). Ngồi / vẫy tay gọi qua api.toggleSit() / api.wave().
// api.controllable = false khi ở menu hoặc chế độ xây dựng.
import { propMaterial, propSkinMaterial } from "../core/props.js";
import { loadGlb } from "../core/assets.js";
import { B } from "../engine/babylon.ts";
import { stepVelocity, turnTowards } from "./locomotion.ts";
import { movementForWorld, followGround } from "./movementRules.ts";

// Chỉ áp dụng cho người đi bộ; m/s, m/s², rad/s và giây.
const MOTION = {
  walkSpeed: 3.0, runSpeed: 5.4,
  acceleration: 16, deceleration: 20, // đạt tốc độ sau ~0,19/0,34 s; dừng sau 0,15/0,27 s
  turnSpeed: 12, // quay đầu trong ~0,26 s, theo hướng input mong muốn
  animationFade: 0.16, idleSpeed: 0.04,
  runEnter: 4.3, runExit: 3.9, // m/s sau khi chia hệ số môi trường; hysteresis Walk/Run
  // Giữ nhịp bước đã căn cho clip gốc; speedRatio = vận tốc thực / tốc độ clip.
  walkClipSpeed: 4.2 / 1.55, runClipSpeed: 7.5 / 1.25, wadeClipSpeed: 1.9,
};

const CHAR_FILE = "char_farmer.glb";
// action -> tool mesh shown in the hand while it plays (null = empty hands)
const ACTION_TOOL = {
  Dig: "tool_shovel", Hoe: "tool_hoe", Water: "tool_can", Plant: "tool_seeds", Harvest: "tool_basket",
  Build: "tool_hammer", Paint: "tool_brush", Sit: null, Sleep: null, Wave: null,
};
const LOOPING = new Set(["Idle", "Walk", "Run", "Wade", "Sit", "Sleep"]);

export function createPlayer(scene, env, td, water, walkables, tiles, weather, onMessage, input) {
  const root = new B.TransformNode("player", scene);
  root.position.set(-8, 0, 10);
  let autoX = 0, autoZ = 0, workAction = null;
  let facing = 0, inWater = false, stepAcc = 0, vx = 0, vz = 0, runClip = false, mult = 1;

  // placeholder capsule until the glb arrives (or if it fails to load)
  const temp = [];
  const part = (mesh, color, y) => { mesh.parent = root; mesh.position.y = y; mesh.isPickable = false; mesh.material = propMaterial(scene, env, mesh.name + "Mat", color, 1); temp.push(mesh); return mesh; };
  part(B.MeshBuilder.CreateCapsule("body", { radius: 0.28, height: 1.2 }, scene), new B.Color3(0.25, 0.45, 0.75), 0.6);
  part(B.MeshBuilder.CreateSphere("head", { diameter: 0.42 }, scene), new B.Color3(0.95, 0.78, 0.62), 1.38);

  // ---------------- character model + animation state ----------------
  const anim = { groups: {}, cur: null, action: null, tools: {}, ready: false, active: new Map(), fadeTime: 0, fadeDuration: MOTION.animationFade };
  const loaded = loadGlb(scene, CHAR_FILE).then(glb => {
    temp.forEach(m => m.dispose()); temp.length = 0;
    glb.root.parent = root;                 // keep __root__ (its z-flip) so the skin stays correct
    const mat = propSkinMaterial(scene, env, "charMat");
    for (const [name, m] of Object.entries(glb.meshes)) {
      m.isPickable = false; m.alwaysSelectAsActiveMesh = true;   // skinned bounds lag behind poses
      m.hasVertexAlpha = false;   // COLOR_0 is RGBA: otherwise Babylon sorts it as transparent and the back shows through
      if (m.material && m.material !== mat) m.material.dispose();
      m.material = mat;
      if (name.startsWith("tool_")) { anim.tools[name] = m; m.setEnabled(false); }
    }
    for (const g of glb.animationGroups) {
      g.stop();
      // Blend bằng trọng số theo giây ở dưới, tránh blend theo số frame của Babylon.
      for (const ta of g.targetedAnimations) ta.animation.enableBlending = false;
      anim.groups[g.name] = g;
    }
    anim.ready = true;
    play("Idle");
  }).catch(e => { console.warn("Không tải được nhân vật", e); onMessage?.("Không tải được nhân vật – dùng hình tạm"); });

  function showTool(name) { for (const [n, m] of Object.entries(anim.tools)) m.setEnabled(n === name); }

  function rememberWeight(state, clip) { state.from = clip.weight; }

  function startClip(g, loop, speed, fadeDuration = MOTION.animationFade) {
    anim.active.forEach(rememberWeight);
    const first = anim.active.size === 0;
    if (!anim.active.has(g)) {
      g.weight = first ? 1 : 0;
      g.start(loop, speed, g.from, g.to, false);
      anim.active.set(g, { from: g.weight });
    }
    g.speedRatio = speed;
    anim.cur = g; anim.fadeTime = 0; anim.fadeDuration = fadeDuration;
  }

  function blendClip(state, g) {
    const t = Math.min(anim.fadeTime / anim.fadeDuration, 1);
    g.weight = state.from + ((g === anim.cur ? 1 : 0) - state.from) * t;
    if (g !== anim.cur && t === 1) { g.stop(); anim.active.delete(g); }
  }

  function blendClips(dt) {
    anim.fadeTime += dt;
    anim.active.forEach(blendClip);
  }

  /** Play a looping clip (locomotion / sit / sleep). */
  function play(name, speed = 1, fadeDuration = MOTION.animationFade) {
    const g = anim.groups[name]; if (!g) return;
    if (anim.cur === g) { g.speedRatio = speed; return; }
    startClip(g, true, speed, fadeDuration);
  }
  /** One-shot action; returns to locomotion when done. Moving cancels it. */
  function act(name, speed = 1.15) {
    cancelWork();
    if (!anim.ready || !anim.groups[name]) return;
    if (name === "Idle") { anim.action = null; showTool(null); return; }
    if (anim.action === name && anim.groups[name].isPlaying && !LOOPING.has(name)) return;   // holding E: let it finish
    if (LOOPING.has(name)) { anim.action = name; showTool(ACTION_TOOL[name] ?? null); play(name); return; }
    const g = anim.groups[name];
    // Callback của hành động bị hủy không được xóa hành động mới.
    anim.active.forEach((state, clip) => {
      if (!LOOPING.has(clip.name)) { clip.onAnimationGroupEndObservable.clear(); clip.stop(); anim.active.delete(clip); }
    });
    anim.action = name;
    showTool(ACTION_TOOL[name] ?? null);
    g.onAnimationGroupEndObservable.clear();
    g.onAnimationGroupEndObservable.addOnce(() => {
      anim.active.delete(g);
      if (anim.action === name) { anim.action = null; showTool(null); }
      if (anim.cur === g) anim.cur = null;
    });
    startClip(g, false, speed);
  }

  // Các clip hiện có chưa có event chạm được xuất. Dùng cuối clip làm mốc theo T-021;
  // theo frame thật của Babylon, không hẹn timer từ lúc click. Thiếu clip: động tác tạm 0,55 s.
  function cancelWork() {
    const work = workAction; workAction = null;
    work?.done(); // báo kết thúc cả khi clip bị hành động khác ngắt, không để hàng việc kẹt
  }
  function performWork(name, impact, done) {
    const clip = anim.groups[name];
    // Babylon có thể còn isPlaying ở frame cuối trước callback kết thúc.
    // Việc kế cùng clip phải bắt đầu lại từ đầu, không vướng guard giữ E của act().
    if (clip?.isPlaying && !LOOPING.has(name) && clip.getCurrentFrame() >= clip.to - 0.001) clip.stop();
    act(name);
    workAction = { name, clip: anim.groups[name] ?? null, impact, done, elapsed: 0 };
  }
  function updateWork(dt) {
    const work = workAction;
    if (!work) return;
    const clip = work.clip;
    work.elapsed += dt;
    const ended = clip ? !clip.isPlaying || clip.getCurrentFrame() >= clip.to - 0.001 : work.elapsed >= 0.55;
    if (!ended) return;
    workAction = null;
    try { work.impact(); } finally { work.done(); }
  }

  // ---------------- input + movement ----------------
  const rules = movementForWorld(td, walkables, water, tiles);
  const vertical = { y: 0, vy: 0 };
  const forward = new B.Vector3(), direction = new B.Vector3();
  const movement = { x: 0, y: 0 };
  const motion = { x: 0, z: 0, dx: 0, dz: 0 };
  let actualSpeed = 0;

  function updateClipSpeed(state, g) {
    if (g.name === "Walk") g.speedRatio = actualSpeed / MOTION.walkClipSpeed;
    else if (g.name === "Run") g.speedRatio = actualSpeed / MOTION.runClipSpeed;
    else if (g.name === "Wade") g.speedRatio = actualSpeed / MOTION.wadeClipSpeed;
  }

  function update(dt, cam) {
    const p = root.position;
    let fx = 0, fz = 0, targetX = 0, targetZ = 0;
    const controlled = api.controllable && input?.enabled;
    if (controlled) {
      input.moveVector(movement); fx = movement.x; fz = movement.y;
    } else { vx = 0; vz = 0; } // menu khóa input: không trôi qua UI
    const automatic = controlled && !fx && !fz && (autoX || autoZ);
    if (fx || fz) cancelWork();
    if (automatic) { fx = autoX; fz = autoZ; }
    if (fx || fz) {
      cam.getTarget().subtractToRef(cam.position, forward); forward.y = 0; forward.normalize();
      // moveVector đã giới hạn độ dài <=1; giữ biên độ analog, chéo không nhanh hơn.
      const dir = direction.set(forward.x * fz + forward.z * fx, 0, forward.z * fz - forward.x * fx);
      if (automatic) dir.set(autoX, 0, autoZ);
      facing = Math.atan2(dir.x, dir.z); // quay theo ý định kể cả lúc phanh hoặc bị chặn
      // Giữ hệ số cuối khi thả phím để chọn clip đúng trong đoạn phanh.
      mult = (inWater ? 0.45 : 1) * (env.snowCover > 0.5 ? 0.85 : 1) * (api.speedAt ? api.speedAt(p.x, p.z) : 1);
      const sp = (!automatic && input.down("run") ? MOTION.runSpeed : MOTION.walkSpeed) * mult;
      targetX = dir.x * sp; targetZ = dir.z * sp;
      if (anim.action) { anim.action = null; showTool(null); } // input di chuyển hủy hành động
    } else if (anim.action) { vx = 0; vz = 0; } // chỉ dừng quán tính khi thao tác/ngồi mà không có input
    stepVelocity(vx, vz, targetX, targetZ, dt, MOTION.acceleration, MOTION.deceleration, motion);
    vx = motion.x; vz = motion.z;
    let distance = 0, slopeMult = 1;
    if (motion.dx || motion.dz) {
      const oldX = p.x, oldZ = p.z;
      // Luật chung cũng kiểm từng đoạn nhỏ; A* đọc lại cùng world khi tìm lại.
      slopeMult = rules.move(p, motion.dx, motion.dz);
      const movedX = p.x - oldX, movedZ = p.z - oldZ;
      distance = Math.hypot(movedX, movedZ);
      if (distance) {
        stepAcc += distance;
        if (stepAcc > 0.45) { stepAcc %= 0.45; weather.stamp(p.x, p.z); }
      }
      if (Math.abs(movedX) < Math.abs(motion.dx) * 0.01) vx = 0;
      if (Math.abs(movedZ) < Math.abs(motion.dz) * 0.01) vz = 0;
    }
    const sp = dt > 0 ? distance / dt : 0; // vận tốc thật sau kiểm tra va chạm
    const gy = walkables.groundY(p.x, p.z, p.y);
    const ws = water.surfaceAt(p.x, p.z);
    inWater = ws !== null && ws > gy + 0.05;
    vertical.y = p.y; followGround(vertical, gy, dt); p.y = vertical.y;
    root.rotation.y = turnTowards(root.rotation.y, facing, dt, MOTION.turnSpeed);
    for (const m of water.materials) { m.setVector3("player", p); m.setFloat("playerInWater", inWater ? 1 : 0); }

    // locomotion clip (unless an action / sit is playing)
    if (anim.action && !LOOPING.has(anim.action)) {
      const g = anim.groups[anim.action];
      const fps = g.targetedAnimations[0]?.animation.framePerSecond;
      const remaining = (g.to - g.getCurrentFrame()) / (fps * g.speedRatio);
      // Fade trước khi clip tự dừng; rút ngắn fade theo thời gian còn lại để tránh bật Idle.
      if (anim.cur === g && remaining > 0 && remaining <= MOTION.animationFade) play("Idle", 1, remaining);
    }
    if (anim.ready && !anim.action) {
      runClip = runClip ? sp / (mult * slopeMult) > MOTION.runExit : sp / (mult * slopeMult) > MOTION.runEnter;
      if (sp < MOTION.idleSpeed) play("Idle");
      else if (inWater) play("Wade", sp / MOTION.wadeClipSpeed);
      else if (runClip) play("Run", sp / MOTION.runClipSpeed);
      else play("Walk", sp / MOTION.walkClipSpeed);
    }
    // Cả hai clip trong lúc cross-fade phải cùng bám vận tốc hiện tại.
    actualSpeed = sp;
    anim.active.forEach(updateClipSpeed);
    blendClips(dt);
    if (!controlled) cancelWork();
    updateWork(dt);
  }

  const api = {
    root, update, movementRules: rules, speedAt: null, canAutoStep: null, act, loaded, controllable: true,
    setAutoMove(x, z) { autoX = x; autoZ = z; },
    clearAutoMove() { autoX = 0; autoZ = 0; },
    performWork,
    cancelWork() {
      if (!workAction) return;
      cancelWork();
      anim.action = null; showTool(null); play("Idle");
    },
    get speed() { return Math.hypot(vx, vz); },
    isFacing(x, z) {
      const target = Math.atan2(x - root.position.x, z - root.position.z);
      return Math.abs(Math.atan2(Math.sin(target - root.rotation.y), Math.cos(target - root.rotation.y))) < 0.08;
    },
    /** T-067: chỉ chạy hoà trộn hoạt ảnh (ngồi trên máy kéo) – không đi, không đọc phím. */
    pose(dt) { anim.active.forEach(updateClipSpeed); blendClips(dt); },
    toggleSit() { act(anim.action === "Sit" ? "Idle" : "Sit"); },   // ngồi / đứng dậy
    wave() { act("Wave"); },                                         // vẫy tay chào
    get facing() { return facing; },
    /** Đặt nhân vật (nạp save / dịch chuyển). */
    teleport(x, z, face = facing, fromY = Infinity) {
      autoX = 0; autoZ = 0; cancelWork();
      // Save cũ có thể nằm trong nước sâu/đồ mới đặt: tìm điểm an toàn gần đó.
      // Không đổi dữ liệu save. Không đặt vào ô khóa hoặc ngoài bản đồ.
      if (!rules.stand(x, z, fromY)) {
        let found = false;
        for (let radius = 0.5; radius <= 8 && !found; radius += 0.5) {
          for (let i = 0; i < 16; i++) {
            const angle = i * Math.PI / 8, nx = x + Math.cos(angle) * radius, nz = z + Math.sin(angle) * radius;
            if (!rules.stand(nx, nz, fromY)) continue;
            x = nx; z = nz; found = true; break;
          }
        }
        if (!found) return false;
      }
      root.position.set(x, walkables.groundY(x, z, fromY), z);
      vertical.y = root.position.y; vertical.vy = 0;
      facing = face; root.rotation.y = face;
      vx = 0; vz = 0; stepAcc = 0; runClip = false;
      if (anim.action) { anim.action = null; showTool(null); }
      anim.active.forEach((state, g) => { g.onAnimationGroupEndObservable.clear(); g.stop(); });
      anim.active.clear(); anim.cur = null;
      play("Idle");
      return true;
    },
    get position() { return root.position; },
    get inWater() { return inWater; },
    /** T-061: đang rơi thật (rời mép/bậc), không phải bám dốc đi xuống. */
    get falling() { return vertical.vy < 0; },
    get action() { return anim.action; },
    face(x, z) { facing = Math.atan2(x - root.position.x, z - root.position.z); },
  };
  return api;
}
