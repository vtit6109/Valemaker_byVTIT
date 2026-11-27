// Luật di chuyển thuần, đơn vị m và s. Dùng chung cho người, xe và A*.
const MOVEMENT = {
  radius: 0.3, tractorRadius: 0.45, maxStep: 0.6, maxDrop: 1.2,
  lookAhead: 0.5, maxSlope: 40 * Math.PI / 180, // chặn lên dốc đất >40° đo trên 0,5 m cố định
  playerDepth: 0.9, tractorDepth: 0.5, gravity: 18, stepSeconds: 0.1,
  substep: 0.2, maxTravel: 2.4, // tối đa 12 bước/khung, tránh xuyên khi tab bị treo
};
type Queries = {
  groundY(x: number, z: number, fromY?: number): number;
  isBlocked(x: number, z: number): boolean;
  water(x: number, z: number): number | null;
  allowed(x: number, z: number): boolean;
  hole(x: number, z: number, y: number): boolean;
  deck?(x: number, z: number): boolean;
  overlap?(x: number, z: number, radius: number): number;
};
type Position = { x: number; y: number; z: number };
type Profile = { radius: number; depth: number; square?: boolean };
export const FARMER_BODY: Profile = { radius: MOVEMENT.radius, depth: MOVEMENT.playerDepth };
export const TRACTOR_BODY: Profile = { radius: MOVEMENT.tractorRadius, depth: MOVEMENT.tractorDepth, square: true };
const CIRCLE = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1, Math.SQRT1_2, Math.SQRT1_2,
  -Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2];
const SQUARE = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, 1, 1, -1, -1, -1];

export function createMovementRules(q: Queries, body = FARMER_BODY) {
  const offsets = body.square ? SQUARE : CIRCLE;
  // Cache hữu hạn, tái dùng bộ nhớ. Xóa bằng generation ở mỗi lời gọi công khai,
  // nên sửa đất/đặt đồ giữa hai frame hay hai lần tìm đường có hiệu lực ngay.
  const size = 512, xs = new Float64Array(size), zs = new Float64Array(size), ys = new Float64Array(size);
  const grounds = new Float64Array(size), waters = new Float64Array(size);
  const groundGen = new Float64Array(size), waterGen = new Float64Array(size);
  let generation = 0;
  function slot(x: number, z: number) {
    return (Math.imul(Math.round(x * 10000), 73856093) ^ Math.imul(Math.round(z * 10000), 19349663)) & (size - 1);
  }
  function groundAt(x: number, z: number, fromY = Infinity) {
    const i = slot(x, z);
    if (groundGen[i] === generation && xs[i] === x && zs[i] === z && ys[i] === fromY) return grounds[i];
    if (xs[i] !== x || zs[i] !== z) waterGen[i] = 0;
    xs[i] = x; zs[i] = z; ys[i] = fromY; groundGen[i] = generation;
    return grounds[i] = q.groundY(x, z, fromY);
  }
  function waterAt(x: number, z: number) {
    const i = slot(x, z);
    if (waterGen[i] !== generation || xs[i] !== x || zs[i] !== z) {
      if (xs[i] !== x || zs[i] !== z) groundGen[i] = 0;
      xs[i] = x; zs[i] = z; waterGen[i] = generation;
      waters[i] = q.water(x, z) ?? NaN;
    }
    return Number.isNaN(waters[i]) ? null : waters[i];
  }
  // Chỉ dùng khi bị đồ mới đặt đè lên. Đo khoảng cách tới lối thoát gần nhất,
  // không cho đi sâu hơn hoặc lang thang trong lòng footprint. Không raycast.
  function penetration(x: number, z: number) {
    if (!q.isBlocked(x, z)) return 0;
    let best = 8;
    for (let i = 2; i < CIRCLE.length; i += 2) {
      const dx = CIRCLE[i], dz = CIRCLE[i + 1];
      for (let d = 0.2; d <= best + 0.2; d += 0.2) {
        if (q.isBlocked(x + dx * d, z + dz * d)) continue;
        let lo = d - 0.2, hi = d;
        for (let k = 0; k < 9; k++) {
          const mid = (lo + hi) / 2;
          if (q.isBlocked(x + dx * mid, z + dz * mid)) lo = mid; else hi = mid;
        }
        best = Math.min(best, hi); break;
      }
    }
    return best;
  }
  function overlap(x: number, z: number) {
    let score = q.overlap?.(x, z, body.radius * (body.square ? Math.SQRT2 : 1)) ?? 0;
    for (let i = 0; i < offsets.length; i += 2) score += penetration(x + offsets[i] * body.radius, z + offsets[i + 1] * body.radius);
    return score;
  }
  function safe(x: number, z: number, y: number) {
    if (!Number.isFinite(y)) return false;
    for (let i = 0; i < offsets.length; i += 2) {
      const px = x + offsets[i] * body.radius, pz = z + offsets[i + 1] * body.radius;
      if (!q.allowed(px, pz)) return false;
      const gy = groundAt(px, pz, y), water = waterAt(px, pz);
      // Chân còn chạm mép trên khi bắt đầu rơi; giới hạn bậc lên xét ở tâm bên dưới.
      if (!Number.isFinite(gy) || q.hole(px, pz, gy) || gy - y > MOVEMENT.maxDrop + 1e-6 ||
          y - gy > MOVEMENT.maxDrop + 1e-6 || (water !== null && water - gy > body.depth + 1e-6)) return false;
    }
    return true;
  }
  function solid(x: number, z: number) {
    if ((q.overlap?.(x, z, body.radius * (body.square ? Math.SQRT2 : 1)) ?? 0) > 1e-8) return true;
    for (let i = 0; i < offsets.length; i += 2) if (q.isBlocked(x + offsets[i] * body.radius, z + offsets[i + 1] * body.radius)) return true;
    return false;
  }
  function stand(x: number, z: number, fromY = Infinity) {
    return safe(x, z, groundAt(x, z, fromY)) && !solid(x, z);
  }
  // Hệ số dốc theo 0,5 m cố định, không theo quãng dịch chuyển mỗi frame.
  function slope(x: number, z: number, dx: number, dz: number, fromY = Infinity) {
    const len = Math.hypot(dx, dz);
    if (!len) return 1;
    const ux = dx / len, uz = dz / len, y = groundAt(x, z, fromY);
    const ex = x + ux * MOVEMENT.lookAhead, ez = z + uz * MOVEMENT.lookAhead;
    const ey = groundAt(ex, ez, y), rise = ey - y;
    if (q.deck?.(x, z) || q.deck?.(ex, ez)) return 1; // mesh: luật bậc thay vì độ dốc đất
    if (-rise > MOVEMENT.maxDrop + 1e-6) return 0; // vách liên tục cũng phải xét trên 0,5 m
    const angle = Math.atan2(rise, MOVEMENT.lookAhead);
    let steep = angle > MOVEMENT.maxSlope + 1e-6;
    if (rise > 1e-6 && !steep) {
      // Đo thêm hướng ngang dốc: tách X/Z không được lách lên mặt đất >40°
      // chỉ vì từng hướng riêng lẻ có góc nhỏ hơn (vd dốc 45° xoay 45°).
      const left = groundAt(x - uz * MOVEMENT.lookAhead / 2, z + ux * MOVEMENT.lookAhead / 2, y);
      const right = groundAt(x + uz * MOVEMENT.lookAhead / 2, z - ux * MOVEMENT.lookAhead / 2, y);
      steep = Math.atan2(Math.hypot(rise, left - right), MOVEMENT.lookAhead) > MOVEMENT.maxSlope + 1e-6;
    }
    if (steep) {
      // Bậc thấp với hai mặt phẳng; dốc liên tục 45° không được coi là bậc.
      const before = groundAt(x - ux * 0.1, z - uz * 0.1, y);
      const after = groundAt(ex + ux * 0.1, ez + uz * 0.1, ey);
      if (rise <= MOVEMENT.maxStep && Math.abs(before - y) < 0.01 && Math.abs(after - ey) < 0.01) return 1;
      return 0;
    }
    if (angle < 0) return 1 + Math.min(0.1, -angle / MOVEMENT.maxSlope * 0.1);
    return 1 - Math.min(0.55, Math.max(0, angle * 180 / Math.PI - 10) / 25 * 0.55);
  }
  function transition(ax: number, az: number, bx: number, bz: number, fromY = Infinity, escape = false) {
    const ay = groundAt(ax, az, fromY), by = groundAt(bx, bz, ay);
    if (!safe(bx, bz, by) || by - ay > MOVEMENT.maxStep + 1e-6 || ay - by > MOVEMENT.maxDrop + 1e-6) return 0;
    if (solid(bx, bz)) {
      if (!escape || overlap(bx, bz) >= overlap(ax, az) - 1e-5) return 0;
    }
    return slope(ax, az, bx - ax, bz - az, ay);
  }
  function segment(ax: number, az: number, bx: number, bz: number, fromY = Infinity, symmetric = false) {
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / MOVEMENT.substep));
    let x = ax, z = az, y = groundAt(ax, az, fromY);
    for (let i = 1; i <= steps; i++) {
      const nx = ax + (bx - ax) * i / steps, nz = az + (bz - az) * i / steps;
      if (!transition(x, z, nx, nz, y)) return false;
      const nextY = groundAt(nx, nz, y);
      // Cache cạnh A* vô hướng: kiểm hướng lên ngược khi đoạn này đang đi xuống.
      if (symmetric && nextY < y - 1e-6 && (y - nextY > MOVEMENT.maxStep || !slope(nx, nz, x - nx, z - nz, nextY))) return false;
      x = nx; z = nz; y = nextY;
    }
    return true;
  }
  function moveFactor(p: Position, dx: number, dz: number, floor: number, remaining: number) {
    const length = Math.hypot(dx, dz);
    if (!length) return 0;
    const factor = transition(p.x, p.z, p.x + dx, p.z + dz, floor, true);
    if (!factor) return 0;
    const scale = Math.min(factor, remaining / length);
    // Xuống dốc có thể đi xa hơn ý định; kiểm lại chính đoạn thực sự sẽ đi.
    if (!(scale > 0) || (scale !== 1 && !transition(p.x, p.z, p.x + dx * scale, p.z + dz * scale, floor, true))) return 0;
    return scale;
  }
  // Ép vào out/vị trí có sẵn; không tạo object trong vòng render.
  function move(p: Position, dx: number, dz: number) {
    const distance = Math.hypot(dx, dz), fraction = Math.min(1, MOVEMENT.maxTravel / (distance || 1));
    dx *= fraction; dz *= fraction;
    const steps = Math.max(1, Math.ceil(distance * fraction / MOVEMENT.substep));
    dx /= steps; dz /= steps;
    let floor = groundAt(p.x, p.z, p.y);
    let traveled = 0, requested = 0;
    for (let i = 0; i < steps; i++) {
      let mx = dx, mz = dz, factor = moveFactor(p, mx, mz, floor, MOVEMENT.maxTravel - traveled);
      if (!factor) {
        // Mỗi bước con chỉ trượt MỘT trục; hệ số lấy từ transition của trục đó.
        // Không ghép hai trục đã qua riêng thành hướng chéo vốn bị chặn.
        const xFirst = Math.abs(dx) >= Math.abs(dz);
        mx = xFirst ? dx : 0; mz = xFirst ? 0 : dz;
        factor = moveFactor(p, mx, mz, floor, MOVEMENT.maxTravel - traveled);
        if (!factor) {
          mx = xFirst ? 0 : dx; mz = xFirst ? dz : 0;
          factor = moveFactor(p, mx, mz, floor, MOVEMENT.maxTravel - traveled);
        }
      }
      if (factor) {
        p.x += mx * factor; p.z += mz * factor;
        const length = Math.hypot(mx, mz);
        traveled += length * factor; requested += length;
      }
      floor = groundAt(p.x, p.z, floor);
    }
    return requested ? traveled / requested : 1; // clip dùng hệ số của hướng đã đi
  }
  return {
    stand(x: number, z: number, y = Infinity) { generation++; return stand(x, z, y); },
    slope(x: number, z: number, dx: number, dz: number, y = Infinity) { generation++; return slope(x, z, dx, dz, y); },
    transition(ax: number, az: number, bx: number, bz: number, y = Infinity, escape = false) { generation++; return transition(ax, az, bx, bz, y, escape); },
    segment(ax: number, az: number, bx: number, bz: number, y = Infinity, symmetric = false) { generation++; return segment(ax, az, bx, bz, y, symmetric); },
    move(p: Position, dx: number, dz: number) { generation++; return move(p, dx, dz); },
  };
}

// Adapter cấu trúc dữ liệu; vẫn thuần, không import renderer/DOM.
export function movementForWorld(td: {
  X0: number; Y0: number; NX: number; NY: number; MIN_H: number;
  zoneAt(x: number, z: number): number; isHole(x: number, z: number): boolean;
}, walkables: { groundY: Queries['groundY']; isBlocked: Queries['isBlocked'];
  isDeck?: Queries['deck']; bodyOverlap?: Queries['overlap'] }, water: { surfaceAt: Queries['water'] },
 tiles: { unlock: number }, body = FARMER_BODY, extraBlocked?: Queries['isBlocked']) {
  return createMovementRules({
    groundY: (x, z, y) => walkables.groundY(x, z, y),
    isBlocked: (x, z) => walkables.isBlocked(x, z) || !!extraBlocked?.(x, z),
    water: (x, z) => water.surfaceAt(x, z),
    allowed: (x, z) => x >= td.X0 && z >= td.Y0 && x < td.X0 + td.NX - 1 && z < td.Y0 + td.NY - 1 && td.zoneAt(x, z) <= tiles.unlock,
    hole: (x, z, y) => td.isHole(x, z) && y <= td.MIN_H,
    deck: (x, z) => walkables.isDeck?.(x, z) ?? false,
    overlap: (x, z, radius) => walkables.bodyOverlap?.(x, z, radius) ?? 0,
  }, body);
}

export function followGround(state: { y: number; vy: number }, ground: number, dt: number) {
  if (!(dt > 0) || !Number.isFinite(ground)) return;
  if (ground >= state.y) {
    state.y += (ground - state.y) * (1 - Math.exp(-dt * 3 / MOVEMENT.stepSeconds)); // ~95% sau 0,1 s
    state.vy = 0;
  } else if (state.y - ground <= 0.3 && state.vy === 0) {
    // Bám mặt dốc liên tục khi bước hạ nhỏ; chỉ bắt đầu rơi ở mép bậc/vách.
    state.y = ground; state.vy = 0;
  } else {
    state.y = Math.max(ground, state.y + state.vy * dt - 0.5 * MOVEMENT.gravity * dt * dt);
    state.vy -= MOVEMENT.gravity * dt;
    if (state.y === ground) state.vy = 0;
  }
}

export type BridgeEdge = { ax: number; az: number; bx: number; bz: number };
export function edgeOverlap(edge: BridgeEdge, x: number, z: number, radius: number) {
  const dx = edge.bx - edge.ax, dz = edge.bz - edge.az;
  const t = Math.max(0, Math.min(1, ((x - edge.ax) * dx + (z - edge.az) * dz) / (dx * dx + dz * dz)));
  return Math.max(0, radius - Math.hypot(x - edge.ax - dx * t, z - edge.az - dz * t));
}
