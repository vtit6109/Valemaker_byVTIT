// T-059: mặt trời, mặt trăng theo pha, nguồn sáng ban đêm. Thuần (không Babylon/DOM) để test.
// Hướng trong thế giới: Đông = +x (mặt trời mọc), Bắc = +z (dãy núi), trên = +y.

/** Một chu kỳ trăng (ngày trong game): đủ ngắn để người chơi thấy trăng tròn/khuyết/không trăng. */
export const LUNAR_DAYS = 8;

export type Dir = { x: number; y: number; z: number };

/** Hướng một thiên thể theo "giờ trên cung trời" (6h mọc phía Đông, 12h cao ~55° phía Bắc, 18h lặn phía Tây). */
export function arcDir(hour: number, out: Dir = { x: 0, y: 0, z: 0 }): Dir {
  const a = (hour - 6) / 12 * Math.PI;
  const x = Math.cos(a), y = Math.sin(a) * 0.82, z = 0.32 + Math.sin(a) * 0.4;
  const l = Math.hypot(x, y, z);
  out.x = x / l; out.y = y / l; out.z = z / l;
  return out;
}

/** Pha trăng 0..1: 0 = không trăng (sóc), 0,25 = thượng huyền, 0,5 = trăng tròn, 0,75 = hạ huyền. */
export function moonPhase(day: number, hour: number): number {
  const t = ((day - 1) + hour / 24) / LUNAR_DAYS + 0.5; // ngày 1 bắt đầu bằng trăng tròn
  return ((t % 1) + 1) % 1;
}

/** Phần mặt trăng được chiếu sáng 0..1. */
export function moonIllumination(phase: number): number {
  return (1 - Math.cos(phase * Math.PI * 2)) / 2;
}

/**
 * Mặt trăng đi chậm hơn mặt trời: trễ phase × 24 giờ. Trăng tròn mọc lúc 18h và ở trên trời cả đêm;
 * không trăng thì đi cùng mặt trời (ban ngày, không thấy); trăng khuyết chỉ lên nửa đêm.
 */
export function moonDir(hour: number, phase: number, out: Dir = { x: 0, y: 0, z: 0 }): Dir {
  return arcDir(hour - phase * 24, out);
}

export type NightLight = {
  /** Độ sáng thấy được của trăng trên bầu trời 0..1 (đã tính pha và độ cao). */
  moonVis: number;
  /** Cường độ ánh sáng trực tiếp ban đêm 0..1 (nhân với màu đêm). */
  light: number;
  /** Ánh trăng thật (độ cao × độ tròn) 0..1. */
  moonLight: number;
  /** Trọng số hướng sáng đêm: 0 = ánh sao từ đỉnh trời, 1 = từ hướng mặt trăng (đổi liên tục, không nhảy). */
  moonWeight: number;
};

/** Ánh sáng ban đêm: trăng lên cao và càng tròn càng sáng. */
export function nightLight(moonY: number, illumination: number, out: NightLight = { moonVis: 0, light: 0, moonLight: 0, moonWeight: 0 }): NightLight {
  const up = Math.max(0, Math.min(1, (moonY + 0.02) * 6));
  out.moonVis = up * Math.min(1, illumination * 1.6);
  const moonLight = up * illumination;
  out.light = 0.66 + 0.54 * moonLight; // đêm không trăng vẫn đủ thấy đường đi
  out.moonLight = moonLight;
  out.moonWeight = Math.min(1, moonLight / 0.3);
  return out;
}

/** Hệ số sáng cho hạt thời tiết, giữ sàn vào ban đêm. */
export function weatherLightLevel(sunElevation: number): number {
  return Math.max(0.35, Math.min(1, (sunElevation + 0.15) * 2.5));
}

/**
 * Hướng "ánh mặt trời chiếu lên mặt trăng" để tô phần sáng đúng theo pha (shader: dot(pháp tuyến, L)).
 * Không dùng thẳng hướng mặt trời vì cung trời trong game không đối xứng (trăng tròn sẽ hụt một viền).
 * θ = |pha − 0,5|·2π: 0 → L hướng về người xem (tròn), π/2 → vuông góc (bán nguyệt), π → phía sau (không trăng).
 * Phía sáng quay về mặt trời: thành phần của hướng mặt trời vuông góc với hướng trăng.
 */
export function moonLitDir(moon: Dir, sun: Dir, phase: number, out: Dir = { x: 0, y: 0, z: 0 }): Dir {
  const theta = Math.abs(phase - 0.5) * Math.PI * 2;
  const k = sun.x * moon.x + sun.y * moon.y + sun.z * moon.z;
  let tx = sun.x - k * moon.x, ty = sun.y - k * moon.y, tz = sun.z - k * moon.z;
  let l = Math.hypot(tx, ty, tz);
  if (l < 1e-6) { tx = -moon.y * moon.x; ty = 1 - moon.y * moon.y; tz = -moon.y * moon.z; l = Math.hypot(tx, ty, tz) || 1; } // trùng hướng: lấy phía trên
  const c = Math.cos(theta), s = Math.sin(theta) / l;
  out.x = -moon.x * c + tx * s; out.y = -moon.y * c + ty * s; out.z = -moon.z * c + tz * s;
  return out;
}

/** T-059 la bàn: hướng camera đang nhìn, độ theo chiều kim đồng hồ từ Bắc (0 = Bắc, 90 = Đông). */
export function headingDeg(cameraAlpha: number): number {
  // ArcRotate đứng ở target + (cos α, sin α) → nhìn theo (-cos α, -sin α) trên mặt phẳng x/z.
  const deg = Math.atan2(-Math.cos(cameraAlpha), -Math.sin(cameraAlpha)) * 180 / Math.PI;
  return ((deg % 360) + 360) % 360;
}
