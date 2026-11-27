// Pure placement/culling helpers shared by both grass layers. Coordinates are metres.
export const GRASS_DETAIL = {
  low: { bush: 0.6, fine: 0, distance: 45 },
  medium: { bush: 0.9, fine: 4000, distance: 60 },
  high: { bush: 1.2, fine: 8000, distance: 110 },
};

export function groupGrass(items, size = 32) {
  const chunks = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.x / size)},${Math.floor(item.z / size)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(item);
  }
  return chunks;
}

export function chunkInRange(minX, minZ, maxX, maxZ, x, z, distance) {
  const dx = Math.max(minX - x, 0, x - maxX), dz = Math.max(minZ - z, 0, z - maxZ);
  return dx * dx + dz * dz <= distance * distance;
}

// The fine layer wraps each clump independently in a square around the player.
// A chunk crossing the wrap seam spans both edges, so keep its conservative bounds.
export function wrappedRange(min, max, center, radius, out = [0, 0]) {
  const span = radius * 2;
  const a = Math.floor((center - min) / span + 0.5);
  const b = Math.floor((center - max) / span + 0.5);
  out[0] = a === b ? min + a * span : center - radius;
  out[1] = a === b ? max + b * span : center + radius;
  return out;
}

// Match the fine shader's bilinear, clamped mask lookup (texel centres at i + .5).
export function fineMaskAt(mask, width, height, x, z) {
  const gx = Math.max(0, Math.min(width - 1, x - .5));
  const gz = Math.max(0, Math.min(height - 1, z - .5));
  const c = Math.floor(gx), r = Math.floor(gz), fx = gx - c, fz = gz - r;
  const c1 = Math.min(c + 1, width - 1), r1 = Math.min(r + 1, height - 1);
  const a = mask[(r * width + c) * 4], b = mask[(r * width + c1) * 4];
  const d = mask[(r1 * width + c) * 4], e = mask[(r1 * width + c1) * 4];
  return ((a * (1 - fx) + b * fx) * (1 - fz) + (d * (1 - fx) + e * fx) * fz) / 255;
}
