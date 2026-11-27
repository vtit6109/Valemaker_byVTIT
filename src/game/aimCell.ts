// T-066: ô "trước mặt" khi chuột ẩn – khớp lưới, không nhảy ô khi nhân vật/xe chỉ nhích nhẹ hay xoay ít.
// Lấy ô đang đứng + 1 bước theo 8 hướng (máy kéo: 2 bước, vùng 3×3 nằm ngay trước mũi xe). Thuần, có test.

/** Hướng k (0..7) theo face = atan2(dx, dz): dx = sin(k·45°), dz = cos(k·45°) → bước ô (dc, dr). */
const STEPS: readonly (readonly [number, number])[] = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const SECTOR = Math.PI / 4;

const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Ô chứa (x, z); vẫn giữ ô cũ khi còn trong ô cũ nới thêm `margin` m (đứng sát mép không nhảy qua lại). */
export function stickyCell(x: number, z: number, X0: number, Y0: number, prev: { c: number; r: number } | null, margin = 0.2) {
  const c = Math.floor(x - X0), r = Math.floor(z - Y0);
  if (prev && (prev.c !== c || prev.r !== r)) {
    const lx = x - X0 - prev.c, lz = z - Y0 - prev.r;
    if (lx > -margin && lx < 1 + margin && lz > -margin && lz < 1 + margin) return { c: prev.c, r: prev.r };
  }
  return { c, r };
}

/** Hướng 8 ngả của góc quay; giữ ngả cũ tới khi lệch quá biên thêm `slack` rad (~10°). */
export function stickySector(face: number, prev: number | null, slack = 0.18): number {
  if (prev !== null && angleGap(face, prev * SECTOR) < SECTOR / 2 + slack) return prev;
  return ((Math.round(face / SECTOR) % 8) + 8) % 8;
}

export function createAim() {
  let base: { c: number; r: number } | null = null, sector: number | null = null, lockFace: number | null = null;
  return {
    /**
     * Ô đích khi đứng ở (x, z) quay mặt `face`; `steps` = số ô ra phía trước (đi bộ 1, máy kéo 2).
     * `lockSector`: đang làm việc / giữ E đứng yên – nhân vật tự quay về tâm ô việc, không được kéo ô đích sang ô chéo.
     * `slack`: độ trễ đổi hướng (rad). T-070: máy kéo dùng trễ nhỏ – vùng 3×3 xa 2 ô nên lệch chéo nhìn rất rõ.
     */
    update(x: number, z: number, face: number, X0: number, Y0: number, steps = 1, lockSector = false, slack = 0.18) {
      base = stickyCell(x, z, X0, Y0, base);
      if (lockSector && sector !== null) lockFace = face;
      // Việc xong nhân vật vẫn quay theo ô vừa làm: giữ hướng cũ tới khi người chơi tự quay (góc đổi thật).
      else if (lockFace !== null && sector !== null && angleGap(face, lockFace) < 0.05) { /* giữ sector */ }
      else { lockFace = null; sector = stickySector(face, sector, slack); }
      const [dc, dr] = STEPS[sector];
      return { c: base.c + dc * steps, r: base.r + dr * steps };
    },
    reset() { base = null; sector = null; lockFace = null; },
  };
}

/**
 * Tia chuột cắt mặt đất: dò thô theo bước rồi chia đôi đoạn cuối để lấy điểm chạm thật
 * (dò thô 0,25 m có thể vượt qua mép đồi/ô khi camera nghiêng thấp → chọn nhầm ô phía sau).
 * `below(t)` = điểm trên tia ở khoảng t đã nằm dưới mặt đất. Trả về t hoặc NaN nếu không trúng.
 */
export function rayGroundT(below: (t: number) => boolean, maxT = 600, fine = 0.25, coarse = 1, fineUntil = 50): number {
  let prev = 0, t = 0;
  for (let s = 0; s < 2000 && t <= maxT; s++) {
    if (below(t)) {
      if (t === 0) return 0;
      let lo = prev, hi = t;
      for (let k = 0; k < 10; k++) { const mid = (lo + hi) / 2; if (below(mid)) hi = mid; else lo = mid; }
      return hi;
    }
    prev = t; t += t < fineUntil ? fine : coarse;
  }
  return NaN;
}
