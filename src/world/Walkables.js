// Terrain + static floors. Bake mesh triangles once, then sample without raycasts.
import { B } from '../engine/babylon.ts';
import { edgeOverlap } from '../game/movementRules.ts';

export function createWalkables(td) {
  const floors = [], blockers = [];
  const point = new B.Vector3();
  function height(floor, x, z) {
    if (x < floor.x0 || x > floor.x1 || z < floor.z0 || z > floor.z1) return -Infinity;
    let best = -Infinity;
    for (const t of floor.triangles) {
      if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
      const u = ((x - t.ax) * t.cz - (z - t.az) * t.cx) / t.det;
      const v = (t.bx * (z - t.az) - t.bz * (x - t.ax)) / t.det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, t.ay + u * t.by + v * t.cy);
    }
    return best;
  }
  function groundY(x, z, fromY = Infinity) {
    const hole = td.isHole(x, z), terrainY = hole ? -Infinity : td.hAt(x, z);
    let best = terrainY;
    for (const floor of floors) {
      const y = height(floor, x, z);
      if (!Number.isFinite(y) || y > fromY + 1.2) continue;
      if (terrainY - y > 2.2 && fromY < terrainY - 1) best = y;
      else best = Math.max(best, y);
    }
    return Number.isFinite(best) ? best : td.MIN_H;
  }
  function add(mesh, { bridge = false } = {}) {
    const matrix = mesh.computeWorldMatrix(true), positions = mesh.getVerticesData('position'), indices = mesh.getIndices();
    const vertices = [], floor = { mesh, triangles: [], edges: [], gates: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]); maxX = Math.max(maxX, positions[i]);
      minZ = Math.min(minZ, positions[i + 2]); maxZ = Math.max(maxZ, positions[i + 2]);
      point.set(positions[i], positions[i + 1], positions[i + 2]);
      B.Vector3.TransformCoordinatesToRef(point, matrix, point);
      vertices.push({ x: point.x, y: point.y, z: point.z });
      floor.x0 = Math.min(floor.x0, point.x); floor.x1 = Math.max(floor.x1, point.x);
      floor.z0 = Math.min(floor.z0, point.z); floor.z1 = Math.max(floor.z1, point.z);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]];
      const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z, det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-10) continue;
      floor.triangles.push({ ax: a.x, az: a.z, ay: a.y, bx, bz, by: b.y - a.y, cx, cz, cy: c.y - a.y, det,
        x0: Math.min(a.x, b.x, c.x), x1: Math.max(a.x, b.x, c.x), z0: Math.min(a.z, b.z, c.z), z1: Math.max(a.z, b.z, c.z) });
    }
    if (bridge) {
      // Bridge_Walk hiện tại là dải chữ nhật dài theo X local (có xoay trong world).
      // Hai cạnh dài là lan can; hai cạnh ngắn chỉ mở nếu sát đất <=0,3 m.
      const corners = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]].map(([x, z]) => {
        point.set(x, 0, z); B.Vector3.TransformCoordinatesToRef(point, matrix, point);
        return { x: point.x, z: point.z };
      });
      const longX = maxX - minX >= maxZ - minZ;
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4], edge = { ax: a.x, az: a.z, bx: b.x, bz: b.z };
        if ((i % 2 === 0) === longX) floor.edges.push(edge);
        else floor.gates.push(edge);
      }
    }
    floors.push(floor);
  }
  return {
    add,
    addBlocker(fn) { blockers.push(fn); },
    isBlocked(x, z) { for (const fn of blockers) if (fn(x, z)) return true; return false; },
    bodyOverlap(x, z, radius) {
      let overlap = 0;
      for (const floor of floors) {
        if (x < floor.x0 - radius || x > floor.x1 + radius || z < floor.z0 - radius || z > floor.z1 + radius) continue;
        for (const edge of floor.edges) overlap += edgeOverlap(edge, x, z, radius);
        for (const gate of floor.gates) {
          const contact = edgeOverlap(gate, x, z, radius);
          if (!contact) continue;
          // Rà cả hai mép đầu cầu khi đất bị sửa, tránh lối ra treo trên hố.
          for (let i = 0; i <= 2; i++) {
            const px = gate.ax + (gate.bx - gate.ax) * i / 2, pz = gate.az + (gate.bz - gate.az) * i / 2;
            if (Math.abs(height(floor, px, pz) - td.hAt(px, pz)) <= 0.3) continue;
            overlap += contact; break;
          }
        }
      }
      return overlap;
    },
    isDeck(x, z) { for (const floor of floors) if (Number.isFinite(height(floor, x, z))) return true; return false; },
    remove(mesh) { const k = floors.findIndex(floor => floor.mesh === mesh); if (k >= 0) floors.splice(k, 1); },
    groundY,
  };
}
