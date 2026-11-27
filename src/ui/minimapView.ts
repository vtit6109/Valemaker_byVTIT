// Các phép tính bản đồ không phụ thuộc trình duyệt hoặc renderer.
export function mapOffset(dx: number, dz: number, heading: number, scale = 1) {
  const h = heading * Math.PI / 180, c = Math.cos(h), s = Math.sin(h);
  return { x: (dx * c - dz * s) * scale, y: -(dx * s + dz * c) * scale };
}
export function farmColor(tile: { tilled?: boolean; crop?: unknown; perennial?: unknown; sprinkler?: unknown }, growth: number): string | null {
  if (tile.sprinkler) return '#3999e3';
  if (tile.perennial) return '#21612c';
  if (tile.crop) return growth >= 1 ? '#f4d44c' : '#5eae48';
  return tile.tilled ? '#895331' : null;
}
export function needsRedraw(previous: { x: number; z: number; heading: number; time: number } | null, x: number, z: number, heading: number, time: number): boolean {
  if (!previous) return true;
  const angle = Math.abs(((heading - previous.heading + 540) % 360) - 180);
  return Math.hypot(x - previous.x, z - previous.z) > 0.3 || angle > 1 || time - previous.time >= 100;
}
