import { B } from '../engine/babylon.ts';
import { loadGlb, fixGlbRoot } from '../core/assets.js';
import { propVCMaterial } from '../core/props.js';
import { warnMissingAsset } from '../core/farmAssets.js';
import { movementForWorld, TRACTOR_BODY, followGround } from './movementRules.ts';
import { TRACTOR } from '../systems/tractor/data.ts';

// Render / movement only. Fuel and station rules live in systems/tractor.
// T-067: lái thì người ngồi trên ghế (không ẩn); xuống xe thì xe biến mất (gọi lại lúc nào cũng được).
/** Ghế lái trong veh_may_keo.glb (gốc xe, mũi +Z): mặt nệm cao ~0,95 m, lùi ~0,4 m sau tâm xe. */
const SEAT = { y: 0.78, z: -0.38 };
export async function createTractor(scene, env, td, water, walkables, tiles, input, player) {
  const root = new B.TransformNode('tractor', scene);
  root.setEnabled(false);
  let ready = false, driving = false, facing = 0;
  const movement = { x: 0, y: 0 }, vertical = { y: 0, vy: 0 };
  const rules = movementForWorld(td, walkables, water, tiles, TRACTOR_BODY);
  const farmerRules = player.movementRules ?? movementForWorld(td, walkables, water, tiles);
  try {
    const glb = await loadGlb(scene, 'veh_may_keo.glb');
    // veh_may_keo.glb faces -Z after fixGlbRoot; turn it so the nose matches `facing` (+Z).
    const model = new B.TransformNode('tractorModel', scene);
    model.parent = root; model.rotation.y = Math.PI;
    fixGlbRoot(glb.root); glb.root.parent = model;
    const material = propVCMaterial(scene, env, 'tractorMat');
    for (const mesh of Object.values(glb.meshes)) { mesh.material = material; mesh.isPickable = false; }
    ready = true;
  } catch { warnMissingAsset('veh_may_keo.glb'); }

  function toggle(level) {
    if (driving) {
      // Find a walkable spot beside the parked tractor; do not put the farmer in a wall/water.
      for (const [dx, dz] of [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]]) {
        const x = root.position.x + dx, z = root.position.z + dz;
        const rise = walkables.groundY(x, z, root.position.y) - root.position.y;
        if (!farmerRules.stand(x, z, root.position.y) || rise > 0.6 || rise < -1.2) continue;
        if (player.teleport(x, z, facing, root.position.y) === false) continue;
        player.act('Idle'); player.controllable = true;
        driving = false; root.setEnabled(false); return { ok: true };
      }
      return { ok: false, reason: 'Chưa có chỗ an toàn để xuống xe.' };
    }
    if (level < TRACTOR.requiredLevel) return { ok: false, reason: 'Máy kéo mở ở cấp 2.' };
    if (!ready) return { ok: false, reason: 'Chưa có mô hình máy kéo.' };
    if (!rules.stand(player.position.x, player.position.z, player.position.y)) return { ok: false, reason: 'Gọi máy kéo trên đất hoặc cầu trống, nông và đủ rộng.' };
    root.position.copyFrom(player.position); vertical.y = root.position.y; vertical.vy = 0; facing = player.facing; root.rotation.y = facing;
    root.setEnabled(true); player.controllable = false; player.act('Sit');
    driving = true; seatPlayer(0); return { ok: true };
  }
  function reset() {
    if (driving) { player.teleport(root.position.x, root.position.z, facing); player.act('Idle'); }
    driving = false; root.setEnabled(false); player.root.setEnabled(true); player.controllable = true;
  }
  /** Đặt người lên ghế theo vị trí/hướng xe (mỗi khung khi lái). */
  function seatPlayer(dt) {
    const yaw = root.rotation.y, p = root.position;
    player.root.position.set(p.x + Math.sin(yaw) * SEAT.z, p.y + SEAT.y, p.z + Math.cos(yaw) * SEAT.z);
    player.root.rotation.y = yaw;
    if (dt > 0) player.pose?.(dt);
  }
  function update(dt, cam) {
    if (!driving) return;
    const { x, y } = input.moveVector(movement), p = root.position;
    if (x || y) {
      const target = cam.getTarget(), fx = target.x - cam.position.x, fz = target.z - cam.position.z;
      const length = Math.hypot(fx, fz) || 1;
      const dx = (fx * y + fz * x) / length, dz = (fz * y - fx * x) / length;
      const speed = (input.down('run') ? TRACTOR.runSpeed : TRACTOR.speed) * (player.speedAt?.(p.x, p.z) ?? 1);
      rules.move(p, dx * speed * dt, dz * speed * dt);
      facing = Math.atan2(dx, dz); // Root nose is +Z (model turned 180° at load).
      root.rotation.y += (((facing - root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(dt * 10, 1);
    }
    vertical.y = p.y; followGround(vertical, walkables.groundY(p.x, p.z, p.y), dt); p.y = vertical.y;
    seatPlayer(dt);
    for (const material of water.materials) { material.setVector3('player', p); material.setFloat('playerInWater', 0); }
  }
  return { root, toggle, reset, update,
    blocks(x, z) {
      return !driving && root.isEnabled() && Math.abs(x - root.position.x) <= 0.45 && Math.abs(z - root.position.z) <= 0.45;
    },
    occupiesCell(c, r) {
      if (!root.isEnabled()) return false;
      const x0 = td.X0 + c, z0 = td.Y0 + r;
      return root.position.x + 0.45 >= x0 && root.position.x - 0.45 <= x0 + 1 &&
        root.position.z + 0.45 >= z0 && root.position.z - 0.45 <= z0 + 1;
    },
    get driving() { return driving; }, get position() { return root.position; } };
}
