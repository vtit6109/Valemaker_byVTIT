// Nối lưới thuần và world hiện tại; mọi kiểm tra đọc lại khi đường/vật thay đổi.
import { movementForWorld } from './movementRules.ts';
import { B } from '../engine/babylon.ts';
import { WorkQueue, inWorkRange, WORK_LIMIT } from './workQueue.ts';

export function objectBounds(td, occupancy, obj) {
  const [w, h] = occupancy.footprint(obj.item, obj.rot);
  return { x0: td.X0 + obj.c, z0: td.Y0 + obj.r, x1: td.X0 + obj.c + w, z1: td.Y0 + obj.r + h };
}

export function createWorkNavigation({ td, walkables, water, tiles, player, vehicle }, fail) {
  const center = (c, r) => ({ x: td.X0 + c + 0.5, z: td.Y0 + r + 0.5 });
  const rules = movementForWorld(td, walkables, water, tiles, undefined,
    (x, z) => vehicle?.occupiesCell(Math.floor(x - td.X0), Math.floor(z - td.Y0)) ?? false);
  const stand = p => rules.stand(p.x, p.z, player.position.y);
  function standing(p, grid) {
    const [c, r] = td.cellOf(p.x, p.z), cp = center(c, r);
    // Điểm lưới dùng cache của A*; vị trí thật của người vẫn kiểm trực tiếp.
    return p.x === cp.x && p.z === cp.z ? grid.walkable(c, r) : stand(p);
  }
  function segment(a, b) {
    if (!standing(b, this)) return false;
    // Cache cạnh T-021 là vô hướng: chỉ cache đoạn an toàn ở cả hai hướng.
    return rules.segment(a.x, a.z, b.x, b.z, player.position.y, true);
  }
  const grid = {
    cell: p => td.cellOf(p.x, p.z), center,
    walkable: (c, r) => stand(center(c, r)), segment,
    approach(p, job) {
      if (!inWorkRange(p, job)) return false;
      if (!standing(p, this) || (job.canApproach && !job.canApproach(p))) return false;
      if (job.walkOnly) return this.segment(p, { x: job.x, z: job.z });
      const bounds = job.footprint ?? job.bounds;
      // Luôn đứng cạnh footprint (kể cả ô đặt mới), không đứng trong món sắp dựng.
      if (p.x > bounds.x0 - 0.28 && p.x < bounds.x1 + 0.28 &&
          p.z > bounds.z0 - 0.28 && p.z < bounds.z1 + 0.28) return false;
      // Không thao tác xuyên hàng rào, nước hoặc vách ở giữa người và mép đích.
      const x = Math.max(bounds.x0, Math.min(bounds.x1, p.x));
      const z = Math.max(bounds.z0, Math.min(bounds.z1, p.z));
      const distance = Math.hypot(x - p.x, z - p.z), fraction = Math.max(0, distance - 0.35) / (distance || 1);
      return this.segment(p, { x: p.x + (x - p.x) * fraction, z: p.z + (z - p.z) * fraction });
    },
  };
  player.canAutoStep = (a, b) => grid.segment(a, b);
  const queue = new WorkQueue({
    position: () => player.position, speed: () => player.speed,
    move: (x, z) => player.setAutoMove(x, z), face: (x, z) => player.face(x, z),
    facing: (x, z) => player.isFacing(x, z),
    perform: (name, impact, done) => player.performWork(name, impact, done), cancel: () => { player.clearAutoMove(); player.cancelWork(); },
  }, grid, fail);
  return queue;
}

/** Pool tối đa 25 dấu; chỉ đổi mesh khi hàng việc hoặc cao độ đích thay đổi. */
export function createWorkMarkers(scene, td, queue) {
  const meshes = [];
  const material = new B.StandardMaterial('workMarkerMat', scene);
  material.disableLighting = true; material.emissiveColor = new B.Color3(1, 0.8, 0.2); material.alpha = 0.85; material.backFaceCulling = false;
  let revision = -1;
  function update() {
    if (revision === queue.revision) return;
    revision = queue.revision;
    const jobs = queue.current ? [queue.current, ...queue.pending] : queue.pending;
    for (let i = 0; i < Math.max(meshes.length, jobs.length); i++) {
      if (i >= WORK_LIMIT) break;
      if (!meshes[i]) {
        const mesh = B.MeshBuilder.CreateDisc('workMarker', { radius: 0.3, tessellation: 24 }, scene);
        mesh.rotation.x = Math.PI / 2; mesh.material = material; mesh.isPickable = false; meshes.push(mesh);
      }
      meshes[i].setEnabled(i < jobs.length);
      if (jobs[i]) meshes[i].position.set(jobs[i].x, td.hAt(jobs[i].x, jobs[i].z) + 0.09, jobs[i].z);
    }
  }
  return { update, dispose() { for (const mesh of meshes) mesh.dispose(); material.dispose(); } };
}
