// Terrain edits are planned and validated as a whole before spending soil,
// changing heights/dirt or notifying renderers. Rejected brushes do nothing.
/** T-068: lý do khi Đắp/San phẳng đã đưa đất về đúng mặt đất ban đầu (tự ngưng, không phải lỗi). */
const AT_BASE = 'Đã bằng mặt đất ban đầu';

export function createTerraform(td, opts = {}) {
  const rules = {
    canEditVertex: opts.canEditVertex || (() => true),
    validateChanges: opts.validateChanges || (() => true),
    useSoil: opts.useSoil ?? true,
    soilPerM3: 1,
  };
  let soil = opts.startSoil ?? 0;

  function brush(x, z, radius, heightAt, dirtScale = 1) {
    const [vc, vr] = td.vertexOf(x, z), R = Math.ceil(radius) + 1;
    const changes = new Map(), dirt = new Map();
    const rect = { c0: Infinity, r0: Infinity, c1: -Infinity, r1: -Infinity, holes: false };
    let delta = 0, volume = 0;
    for (let r = vr - R; r <= vr + R; r++) for (let c = vc - R; c <= vc + R; c++) {
      if (!td.inside(c, r)) continue;
      const d = Math.hypot(td.X0 + c - x, td.Y0 + r - z);
      if (d > radius) continue;
      const w = (1 - (d / radius) ** 2) ** 2, i = td.idx(c, r);
      const nh = Math.fround(heightAt(i, w, delta));
      if (!Number.isFinite(nh) || Math.abs(nh - td.H[i]) <= 1e-4) continue;
      const allowed = rules.canEditVertex(c, r, i);
      if (allowed !== true) return { ok: false, moved: 0, soil, reason: typeof allowed === 'string' ? allowed : 'Không sửa được đất ở đây' };
      changes.set(i, nh); dirt.set(i, Math.min(255, Math.round(w * dirtScale * 400)));
      delta += nh - td.H[i]; volume += Math.abs(nh - td.H[i]);
      rect.c0 = Math.min(rect.c0, c); rect.r0 = Math.min(rect.r0, r); rect.c1 = Math.max(rect.c1, c); rect.r1 = Math.max(rect.r1, r);
    }
    const allowed = rules.validateChanges(changes);
    if (allowed !== true) return { ok: false, moved: 0, soil, reason: typeof allowed === 'string' ? allowed : 'Không sửa được đất ở đây' };
    if (!changes.size) return { ok: false, moved: 0, soil };
    for (const [i, height] of changes) {
      td.H[i] = height;
      td.DIRT[i] = Math.max(td.DIRT[i], dirt.get(i));
    }
    return { ok: true, moved: volume, delta, rect };
  }
  function finish(result, soilDelta = 0) {
    if (result.ok) { soil = Math.max(0, soil + soilDelta); td.notify(result.rect); }
    return { ok: result.ok, moved: result.moved, soil, ...(result.reason ? { reason: result.reason } : {}), ...(result.info ? { info: true } : {}) };
  }
  const noSoil = () => ({ ok: false, moved: 0, soil, reason: 'Hết đất, hãy đào trước' });
  // T-068: Đắp / San phẳng chỉ đưa đất về mặt đất ban đầu (BASE_H), không đắp/san cao hơn hay thấp hơn nó.
  const atBase = result => (!result.ok && !result.reason ? { ...result, reason: AT_BASE, info: true } : result);

  return {
    rules,
    get soil() { return soil; },
    set soil(v) { soil = v; },
    dig(x, z, { radius = 1.3, depth = 0.4 } = {}) {
      const result = brush(x, z, radius, (i, w) => Math.max(td.H[i] - depth * w, td.MIN_H));
      return finish(result, result.ok ? -result.delta * rules.soilPerM3 : 0);
    },
    raise(x, z, { radius = 1.3, amount = 0.3 } = {}) {
      if (rules.useSoil && soil <= 0.01) return noSoil();
      const result = brush(x, z, radius, (i, w, delta) => {
        const add = Math.min(amount * w, td.BASE_H[i] - td.H[i], rules.useSoil ? soil - delta : Infinity);
        return td.H[i] + Math.max(0, add);
      });
      return finish(atBase(result), result.ok && rules.useSoil ? -result.delta : 0);
    },
    // T-070: mạnh hơn (0,7) + bước tối thiểu 4 cm·w → không còn "lấp mãi không đầy" khi gần tới đích.
    flatten(x, z, { radius = 1.6, target, strength = 0.7, minStep = 0.04 } = {}) {
      const t = target ?? td.hAt(x, z);
      let starved = false, allBase = true;
      const result = brush(x, z, radius, (i, w, delta) => {
        const h = td.H[i], base = td.BASE_H[i];
        if (Math.abs(h - base) > 1e-3) allBase = false;
        let dh = (t - h) * w * strength;
        const step = minStep * w;
        if (Math.abs(dh) < step) dh = Math.sign(t - h) * Math.min(Math.abs(t - h), step);
        // Không vượt qua mặt đất ban đầu: lấp chỗ trũng tối đa tới BASE_H, gọt chỗ đắp tối đa xuống BASE_H.
        if (dh > 0) dh = Math.min(dh, Math.max(0, base - h)); else dh = Math.max(dh, Math.min(0, base - h));
        if (dh > 1e-4 && rules.useSoil && soil - delta < dh) { starved = true; return h; }
        return h + dh;
      }, 0.6);
      if (!result.ok && !result.reason) {
        if (starved) return noSoil();
        // Cả vùng cọ đã ở mặt đất ban đầu → tự ngưng; còn lại là đã phẳng theo độ cao đích (đứng dưới đáy hố…).
        return finish({ ...result, reason: allBase ? AT_BASE : 'Đã phẳng theo độ cao chỗ bạn đứng', info: true });
      }
      return finish(result, result.ok && rules.useSoil ? -result.delta : 0);
    },
    smooth(x, z, { radius = 1.6, strength = 0.5 } = {}) {
      // Planning reads the original heights, so smoothing needs no full-map copy.
      const result = brush(x, z, radius, (i, w) => {
        const c = i % td.NX, r = Math.floor(i / td.NX);
        if (!c || !r || c === td.NX - 1 || r === td.NY - 1) return td.H[i];
        const avg = (td.H[i - 1] + td.H[i + 1] + td.H[i - td.NX] + td.H[i + td.NX]) / 4;
        return td.H[i] + (avg - td.H[i]) * w * strength;
      }, 0);
      return finish(result);
    },
    setHole(c, r, on = true) {
      if (c < 0 || r < 0 || c >= td.NX - 1 || r >= td.NY - 1) return { ok: false };
      for (let y = r; y <= r + 1; y++) for (let x = c; x <= c + 1; x++) {
        const allowed = rules.canEditVertex(x, y, td.idx(x, y));
        if (allowed !== true) return { ok: false, reason: typeof allowed === 'string' ? allowed : 'Không sửa được đất ở đây' };
      }
      // Treat opening a hole as an unusable cell for the same farm safety checks.
      const changes = new Map(on ? [[td.idx(c, r), -Infinity]] : []);
      const allowed = rules.validateChanges(changes);
      if (allowed !== true) return { ok: false, reason: allowed };
      td.HOLE[td.idx(c, r)] = on ? 1 : 0;
      td.notify({ c0: c, r0: r, c1: c + 1, r1: r + 1, holes: true });
      return { ok: true };
    },
  };
}
