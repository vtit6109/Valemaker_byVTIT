import { movementForWorld } from './movementRules.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { nearestLanding } from '../systems/teleport/teleport.ts';

// Scene adapter: all landing checks read the current world at the time of travel.
export function findTeleportLanding(w, post) {
  const { td, tiles, farm, occupancy, walkables, water, vehicle } = w;
  const rules = movementForWorld(td, walkables, water, tiles, undefined,
    (x, z) => vehicle.occupiesCell(Math.floor(x - td.X0), Math.floor(z - td.Y0)));
  return nearestLanding(post.c, post.r, (c, r) => {
    if (!td.inside(c, r) || c >= td.NX - 1 || r >= td.NY - 1 || td.ZN[td.idx(c, r)] > tiles.unlock ||
      occupancy.at(c, r) || tiles.get(c, r) || vehicle.occupiesCell(c, r)) return false;
    const tile = farm.getTile(td.idx(c, r));
    if (tile.tilled || tile.crop || tile.perennial || tile.animal || tile.sprinkler) return false;
    const [x, z] = td.cellCenter(c, r);
    const centerY = walkables.groundY(x, z, post.mesh.position.y);
    if (!Number.isFinite(centerY) || Math.abs(centerY - post.mesh.position.y) >= 0.6) return false;
    if (!rules.stand(x, z, post.mesh.position.y)) return false;
    // Trụ vẫn chọn bãi khô; lội nước là hành động di chuyển chủ động.
    const surface = water.surfaceAt(x, z);
    if (surface !== null && surface > centerY + 0.05) return false;
    return true;
  });
}

export function createTeleport({ getState, getWorld, player, vehicle, input, panel, toast, onTravel,
  delay = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let active = false, generation = 0, previous = null;
  const renderedPosts = () => getWorld().occupancy.objects.filter(o => o.item.id === TELEPORT_POST.id);
  const objectAt = post => renderedPosts().find(o => o.c === post.c && o.r === post.r);
  function reset() {
    generation++;
    panel.hide(); panel.fade(false);
    if (previous) { input.enabled = previous.input; player.controllable = previous.player; }
    previous = null; active = false;
  }
  function check(source, destination) {
    if (vehicle.driving) return 'Hãy xuống máy kéo trước khi dịch chuyển.';
    const obj = objectAt(source), dest = objectAt(destination);
    if (!obj || !dest) return 'Trụ dịch chuyển không còn mô hình để sử dụng.';
    return getState().canTravel(source, destination, player.position, obj.mesh.position, vehicle.driving);
  }
  async function select(source, destination) {
    const allowed = check(source, destination);
    if (allowed !== true) { toast(allowed); reset(); return; }
    const token = ++generation;
    panel.hide(); panel.fade(true);
    try {
      await delay(160);
      if (token !== generation) return;
      const recheck = check(source, destination);
      if (recheck !== true) { toast(recheck); return; }
      const landing = findTeleportLanding(getWorld(), objectAt(destination));
      if (!landing) { toast('Không có ô trống đi được cạnh trụ đích; hãy dọn chỗ trước.'); return; }
      const world = getWorld(), target = objectAt(destination);
      const [x, z] = world.td.cellCenter(landing.c, landing.r);
      const y = world.walkables.groundY(x, z, target.mesh.position.y);
      if (player.teleport(x, z, undefined, y) === false) {
        toast('Không còn chỗ an toàn để dịch chuyển.'); return;
      }
      // Player có thể chọn bãi gần đó; lấy sàn tại tọa độ thực sau dịch chuyển.
      player.position.y = world.walkables.groundY(player.position.x, player.position.z, player.position.y);
      onTravel();
      toast(`Đã tới ${destination.name}`);
      panel.fade(false);
      await delay(160);
    } catch (error) { toast(`Chưa dịch chuyển được: ${error.message}`); }
    finally { if (token === generation) reset(); }
  }
  // T-021 truyền trụ đã chọn sau khi đi tới; gọi không tham số vẫn chọn trụ gần nhất như cũ.
  function open(preferred = null) {
    if (active) return;
    if (vehicle.driving) return toast('Hãy xuống máy kéo trước khi dịch chuyển.');
    if (!input.enabled || !player.controllable) return;
    let source = null, distance = Infinity;
    for (const obj of renderedPosts()) {
      if (preferred && (obj.c !== preferred.c || obj.r !== preferred.r)) continue;
      const p = obj.mesh.position, from = player.position;
      const d = Math.hypot(from.x - p.x, from.y - p.y, from.z - p.z);
      if (d <= TELEPORT_POST.reach && d < distance) { source = getState().get(obj.c, obj.r); distance = d; }
    }
    if (!source) return toast('Lại gần trụ dịch chuyển trong 2 m rồi tương tác.');
    const destinations = getState().list().filter(p => (p.c !== source.c || p.r !== source.r) && objectAt(p));
    if (!destinations.length) return toast('Cần ít nhất 2 trụ có mô hình để dịch chuyển.');
    previous = { input: input.requested, player: player.controllable };
    active = true; input.enabled = false; player.controllable = false; player.act('Idle');
    panel.show(source, destinations, destination => select(source, destination), reset);
  }
  return { open, reset, get active() { return active; } };
}
