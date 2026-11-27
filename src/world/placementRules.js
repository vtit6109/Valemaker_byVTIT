/** Pure footprint checks. Saved objects keep their place when the terrain changes. */
export function checkPlacement(td, deps, occupied, item, c, r, rot, restoring = false, ignoreId = 0) {
  if (![c, r, rot].every(Number.isSafeInteger) || rot < 0 || rot > 3) return 'Ô hoặc hướng đặt không hợp lệ.';
  const [w, h] = rot % 2 ? [item.footprint[1], item.footprint[0]] : item.footprint;
  let lo = Infinity, hi = -Infinity;
  for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) {
    if (!td.inside(x, y) || x >= td.NX - 1 || y >= td.NY - 1) return 'Ra ngoài bản đồ';
    const i = td.idx(x, y);
    if (occupied[i] && occupied[i] !== ignoreId) return 'Chỗ này đã có đồ';
    if (restoring) continue;
    if (deps.blocksPlacement?.(x, y)) return 'Chỗ này có máy kéo; hãy di chuyển xe trước.';
    if (td.ZN[i] > deps.tiles.unlock) return 'Khu này chưa mở khóa';
    if (td.HOLE[i]) return 'Ở đây không có đất';
    if (deps.tiles.get(x, y)) return 'Đang có ô đất trồng';
    const [cx, cz] = td.cellCenter(x, y);
    if (deps.water.surfaceAt(cx, cz) !== null) return 'Không đặt trên nước';
    for (const height of td.cellHeights(x, y)) { lo = Math.min(lo, height); hi = Math.max(hi, height); }
  }
  if (restoring) return true;
  const maxSlope = item.kind === 'building' ? 1.6 : 0.8;
  return hi - lo > maxSlope ? 'Đất dốc quá, hãy san phẳng trước' : true;
}
