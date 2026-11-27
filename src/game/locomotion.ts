// Vận tốc (m/s), gia tốc (m/s²), dt (giây). Không phụ thuộc render/input.
// Ghi cả tích phân quãng đường vào out tái sử dụng: không lấy vận tốc cuối khung × dt.
type MotionStep = { x: number; z: number; dx: number; dz: number };

export function stepVelocity(
  x: number, z: number, targetX: number, targetZ: number,
  dt: number, acceleration: number, deceleration: number, out: MotionStep,
): MotionStep {
  if (!Number.isFinite(dt) || dt <= 0) {
    out.x = x; out.z = z; out.dx = 0; out.dz = 0;
    return out;
  }
  const speed = Math.hypot(x, z), targetSpeed = Math.hypot(targetX, targetZ);
  if (x * targetX + z * targetZ < 0) {
    // Góc đổi hướng >90°: phanh hết vận tốc cũ trước, dùng thời gian còn lại để đi hướng mới.
    const brakeTime = speed / deceleration;
    approach(x, z, 0, 0, Math.min(dt, brakeTime), deceleration, out);
    if (dt <= brakeTime) return out;
    const brakeX = out.dx, brakeZ = out.dz;
    approach(0, 0, targetX, targetZ, dt - brakeTime, acceleration, out);
    out.dx += brakeX; out.dz += brakeZ;
    return out;
  }
  return approach(x, z, targetX, targetZ, dt, targetSpeed > speed ? acceleration : deceleration, out);
}

function approach(x: number, z: number, tx: number, tz: number, dt: number, rate: number, out: MotionStep) {
  const dx = tx - x, dz = tz - z, distance = Math.hypot(dx, dz);
  if (distance === 0) {
    out.x = x; out.z = z; out.dx = x * dt; out.dz = z * dt;
    return out;
  }
  const rampTime = Math.min(dt, distance / rate), fraction = Math.min(1, rate * dt / distance);
  const vx = x + dx * fraction, vz = z + dz * fraction;
  out.x = vx; out.z = vz;
  out.dx = (x + vx) * 0.5 * rampTime + vx * (dt - rampTime);
  out.dz = (z + vz) * 0.5 * rampTime + vz * (dt - rampTime);
  return out;
}

/** Quay theo cung ngắn nhất, giới hạn rad/s, không vượt hướng đích. */
export function turnTowards(current: number, target: number, dt: number, rate: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return current;
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + Math.max(-rate * dt, Math.min(rate * dt, delta));
}
