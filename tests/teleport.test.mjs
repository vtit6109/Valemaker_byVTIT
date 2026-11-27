import test from 'node:test';
import assert from 'node:assert/strict';
import { TeleportState, nearestLanding } from '../src/systems/teleport/teleport.ts';
import { TELEPORT_POST } from '../src/systems/teleport/data.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { xpForLevel } from '../src/systems/progression/levels.ts';
import { TractorState } from '../src/systems/tractor/tractor.ts';
import { migrateSave, SAVE_VERSION } from '../src/save/migrateSave.ts';
import { createSaveGame } from '../src/game/SaveGame.js';
import { createTeleport, findTeleportLanding } from '../src/game/Teleport.js';
import { ACTIONS, defaultBindings } from '../src/input/bindings.ts';
import { checkPlacement } from '../src/world/placementRules.js';

const epoch = 1_800_000_000_000;
const copy = value => JSON.parse(JSON.stringify(value));
function rich(level = 16, diamonds = 1000) {
  const data = new FarmState(epoch, 10000, 100, 20).exportState();
  data.xp = xpForLevel(level); data.wallet.diamonds = diamonds;
  return FarmState.importState(data);
}
function stateWithPosts() {
  const state = new TeleportState(), farm = rich();
  state.buy(farm, 2, 2); state.buy(farm, 8, 8);
  return state;
}
function scene() {
  const state = stateWithPosts(), farm = rich(), blocked = new Set(), planted = new Set();
  const objects = state.list().map(p => ({ ...p, item: { id: TELEPORT_POST.id }, mesh: { position: { x: p.c + .5, y: 0, z: p.r + .5 } } }));
  const td = { NX: 20, NY: 20, N: 400, MIN_H: -10, X0: 0, Y0: 0,
    H: new Float32Array(400), ZN: new Uint8Array(400), HOLE: new Uint8Array(400),
    idx: (c, r) => r * 20 + c, inside: (c, r) => c >= 0 && r >= 0 && c < 20 && r < 20,
    cellCenter: (c, r) => [c + .5, r + .5], cellHeights: () => [0, 0, 0, 0],
    zoneAt(x, z) { return this.ZN[this.idx(Math.round(x), Math.round(z))] ?? 9; },
    isHole: () => false, exportEdits: () => ({}), importEdits() {},
  };
  const occupancy = { objects, at: (c, r) => objects.find(o => o.c === c && o.r === r),
    exportState: () => objects.map(o => ({ item: o.item.id, c: o.c, r: o.r, rot: 0 })), importState() {} };
  const tiles = { unlock: 0, get: (c, r) => planted.has(td.idx(c, r)) ? 1 : 0,
    exportState: () => [], importState() {}, syncFarm() {}, refreshG() {} };
  const vehicle = { driving: false, occupiesCell: (c, r) => blocked.has(td.idx(c, r)) };
  const walkables = { groundY: () => 0, isBlocked: (x, z) => !!occupancy.at(Math.floor(x), Math.floor(z)) };
  const water = { surfaceAt: () => null };
  return { state, farm, td, occupancy, tiles, vehicle, walkables, water, blocked, planted };
}
function controller(delay) {
  const w = scene(), messages = [], fades = [], trips = [], input = { enabled: true, get requested() { return this.enabled; } };
  const player = { controllable: true, position: { x: 3.5, y: 0, z: 2.5 }, act() {},
    teleport(x, z) { this.position = { x, y: 0, z }; trips.push([x, z]); } };
  const panel = { show(source, posts, select, cancel) { Object.assign(this, { source, posts, select, cancel }); },
    hide() {}, fade: on => fades.push(on) };
  let cameraMoved = 0;
  const api = createTeleport({ getState: () => w.state, getWorld: () => w, player, vehicle: w.vehicle, input,
    panel, toast: msg => messages.push(msg), onTravel: () => cameraMoved++, delay: delay ?? (async () => {}) });
  return { w, messages, fades, trips, input, player, panel, api, get cameraMoved() { return cameraMoved; } };
}

test('U đi qua bindings và không trùng cả phím cũ lẫn phím dự phòng', () => {
  assert.deepEqual(defaultBindings().teleport, ['KeyU']);
  assert.ok(ACTIONS.filter(a => a.id !== 'teleport').every(a => !a.keys.includes('KeyU')));
});

test('trụ cấp 16, giá 20 kim cương, tối đa 10; lỗi mua giữ nguyên ví và trụ', () => {
  assert.equal(TELEPORT_POST.requiredLevel, 16); assert.equal(TELEPORT_POST.cost.diamonds, 20); assert.equal(TELEPORT_POST.limit, 10);
  const state = new TeleportState();
  for (const farm of [rich(15), rich(16, 19)]) {
    const before = farm.exportState(); assert.equal(state.buy(farm, 2, 2).ok, false);
    assert.deepEqual(farm.exportState(), before); assert.equal(state.list().length, 0);
  }
  const farm = rich();
  for (const [c, r] of [[-1, 0], [0, NaN], [1.5, 2]]) assert.equal(state.buy(farm, c, r).ok, false);
  for (let i = 0; i < 10; i++) assert.equal(state.buy(farm, i, 0).ok, true);
  assert.equal(farm.wallet.get('diamonds'), 800);
  assert.equal(state.buy(farm, 0, 0).ok, false); assert.equal(state.buy(farm, 11, 0).ok, false);
  assert.equal(farm.wallet.get('diamonds'), 800);
  assert.deepEqual(state.list().map(p => p.name), Array.from({ length: 10 }, (_, i) => `Trụ ${i + 1}`));
});

test('dỡ không hoàn tiền; tên trụ còn lại giữ nguyên, đặt lại dùng tên trống không trùng', () => {
  const state = stateWithPosts(), farm = rich(), before = farm.wallet.exportState();
  assert.equal(state.remove(2, 2), true); assert.equal(state.remove(2, 2), false);
  assert.deepEqual(farm.wallet.exportState(), before);
  assert.equal(state.get(8, 8).name, 'Trụ 2');
  state.buy(farm, 3, 3); assert.equal(state.get(3, 3).name, 'Trụ 1');
  const exported = state.exportState(); exported.posts[0].name = 'Sửa';
  assert.equal(state.get(8, 8).name, 'Trụ 2');
  const restored = TeleportState.importState(copy(state.exportState()));
  assert.deepEqual(restored.exportState(), state.exportState());
  const post = restored.get(8, 8); post.name = 'Sửa'; assert.equal(restored.get(8, 8).name, 'Trụ 2');
});

test('dịch trong biên 2 m theo 3D; không tới cùng trụ, trụ đã dỡ hoặc khi lái xe', () => {
  const state = stateWithPosts(), [a, b] = state.list(), origin = { x: 0, y: 0, z: 0 };
  assert.equal(state.canTravel(a, b, { x: 2, y: 0, z: 0 }, origin, false), true);
  for (const from of [{ x: 2.001, y: 0, z: 0 }, { x: 0, y: 2.001, z: 0 }, { x: NaN, y: 0, z: 0 }]) {
    assert.match(state.canTravel(a, b, from, origin, false), /2 m/);
  }
  assert.match(state.canTravel(a, a, origin, origin, false), /trụ khác/);
  assert.match(state.canTravel(a, b, origin, origin, true), /xuống máy kéo/);
  state.remove(b.c, b.r); assert.match(state.canTravel(a, b, origin, origin, false), /tồn tại/);
});

test('tìm ô cạnh gần nhất theo khoảng cách, không quấn biên; chắn kín trả null', () => {
  assert.deepEqual(nearestLanding(8, 8, () => true), { c: 8, r: 7 });
  assert.deepEqual(nearestLanding(0, 0, () => true), { c: 1, r: 0 });
  assert.deepEqual(nearestLanding(8, 8, (c, r) => c === 9 && r === 9 || c === 10 && r === 8), { c: 9, r: 9 });
  assert.equal(nearestLanding(8, 8, () => false), null);
});

test('ô đáp loại bỏ cây/luống/vòi/đồ/xe/vùng khóa/nước/lỗ/vách dốc; sàn Walkables khô dùng được', () => {
  const w = scene(), dest = w.occupancy.objects[1], id = w.td.idx(8, 7);
  assert.deepEqual(findTeleportLanding(w, dest), { c: 8, r: 7 });
  for (const change of [
    () => w.planted.add(id), () => w.blocked.add(id), () => w.td.ZN[id] = 1,
    () => w.farm.setTilled(id), () => w.occupancy.objects.push({ c: 8, r: 7, item: { id: 'other' } }),
  ]) {
    const fresh = scene();
    // Apply one mutable world check at a time below.
    change(); assert.notDeepEqual(findTeleportLanding(w, dest), { c: 8, r: 7 });
    w.planted.clear(); w.blocked.clear(); w.td.ZN[id] = 0; w.farm = fresh.farm;
    w.occupancy.objects.splice(2);
  }
  for (const tile of [{ perennial: {} }, { animal: {} }, { sprinkler: {} }, { crop: {} }]) {
    w.farm = { getTile: n => n === id ? tile : {} };
    assert.notDeepEqual(findTeleportLanding(w, dest), { c: 8, r: 7 });
  }
  w.farm = rich();
  w.water.surfaceAt = () => 1; assert.equal(findTeleportLanding(w, dest), null);
  w.water.surfaceAt = () => null; w.td.isHole = () => true; w.walkables.groundY = () => w.td.MIN_H;
  assert.equal(findTeleportLanding(w, dest), null);
  w.walkables.groundY = () => .3; assert.deepEqual(findTeleportLanding(w, dest), { c: 8, r: 7 });
  w.walkables.groundY = () => .8; assert.equal(findTeleportLanding(w, dest), null);
});

test('bảng chỉ liệt kê trụ khác; chọn qua lại di chuyển nhân vật/camera, fade và trả điều khiển', async () => {
  const c = controller(); c.api.open();
  assert.equal(c.api.active, true); assert.equal(c.input.enabled, false); assert.equal(c.player.controllable, false);
  assert.equal(c.panel.source.name, 'Trụ 1'); assert.deepEqual(c.panel.posts.map(p => p.name), ['Trụ 2']);
  await c.panel.select(c.panel.posts[0]);
  assert.deepEqual(c.trips, [[8.5, 7.5]]); assert.equal(c.cameraMoved, 1);
  assert.ok(c.fades.includes(true)); assert.equal(c.fades.at(-1), false);
  assert.equal(c.api.active, false); assert.equal(c.input.enabled, true); assert.equal(c.player.controllable, true);
  c.api.open(); assert.equal(c.panel.source.name, 'Trụ 2');
  await c.panel.select(c.panel.posts[0]); assert.equal(c.trips.length, 2);
  assert.equal(c.cameraMoved, 2);
});

test('đáp lên sàn Walkables trên lỗ giữ cao độ đã kiểm tra khi Player.teleport dùng cao độ mặc định', async () => {
  const c = controller();
  c.w.td.isHole = () => true;
  c.w.walkables.groundY = (x, z, fromY) => Number.isFinite(fromY) ? .3 : c.w.td.MIN_H;
  c.api.open(); await c.panel.select(c.panel.posts[0]);
  assert.equal(c.trips.length, 1); assert.equal(c.player.position.y, .3);
});

test('T-023 sửa 1: Player chọn bãi khác thì lấy cao độ tại vị trí thực sau teleport', async () => {
  const c = controller();
  c.w.walkables.groundY = (x, z, fromY) => x > 9 ? (fromY === .45 ? .45 : -1) : .2;
  c.player.teleport = function(x, z, facing, fromY) {
    assert.equal(fromY, .2);
    this.position = { x: x + 1, y: .45, z }; return true;
  };
  c.api.open(); await c.panel.select(c.panel.posts[0]);
  assert.equal(c.cameraMoved, 1); assert.equal(c.player.position.x, 9.5); assert.equal(c.player.position.y, .45);
});

test('đang lái báo xuống xe trước; xa trụ / chỉ một trụ không mở bảng; hủy trả quyền điều khiển', () => {
  const c = controller(); c.w.vehicle.driving = true; c.api.open();
  assert.match(c.messages.at(-1), /xuống máy kéo/); assert.equal(c.api.active, false);
  c.w.vehicle.driving = false; c.player.position.x = 100; c.api.open(); assert.match(c.messages.at(-1), /2 m/);
  c.player.position.x = 3.5; c.w.occupancy.objects.pop(); c.api.open(); assert.match(c.messages.at(-1), /ít nhất 2/);
  const d = controller(); d.api.open(); d.panel.cancel();
  assert.equal(d.api.active, false); assert.equal(d.input.enabled, true); assert.equal(d.player.controllable, true);
});

test('chắn kín đích hoặc đích biến mất trong fade không di chuyển và luôn mở khóa điều khiển', async () => {
  const c = controller(); c.w.water.surfaceAt = () => 1; c.api.open();
  await c.panel.select(c.panel.posts[0]);
  assert.equal(c.trips.length, 0); assert.match(c.messages.at(-1), /ô trống/); assert.equal(c.input.enabled, true);
  const d = controller(async () => { d.w.occupancy.objects.pop(); }); d.api.open();
  await d.panel.select(d.panel.posts[0]); assert.equal(d.trips.length, 0); assert.equal(d.api.active, false);
});

test('đang fade: tải/reset hủy callback cũ; kiểm tra lại nguồn và trạng thái lái trước dịch', async () => {
  for (const mutate of [c => c.api.reset(), c => c.player.position.x = 100, c => c.w.vehicle.driving = true]) {
    let resume;
    const c = controller(() => new Promise(resolve => resume = resolve)); c.api.open();
    const work = c.panel.select(c.panel.posts[0]); mutate(c); resume(); await work;
    assert.equal(c.trips.length, 0); assert.equal(c.api.active, false); assert.equal(c.input.enabled, true);
  }
});

test('snapshot trụ sai version/tên/ô/trùng bị từ chối thay vì reset', () => {
  const valid = stateWithPosts().exportState();
  for (const mutate of [
    d => d.version++, d => d.posts = null, d => d.posts[0].c = -1, d => d.posts[0].r = .5,
    d => d.posts[0].name = '', d => d.posts[0].name = ' '.repeat(4), d => d.posts[0].name = 'a'.repeat(81),
    d => d.posts.push({ ...d.posts[0] }), d => d.posts[1].name = d.posts[0].name,
  ]) { const bad = copy(valid); mutate(bad); assert.throws(() => TeleportState.importState(bad)); }
});

function snapshot(w, version = SAVE_VERSION) {
  return { version, terrain: {}, ponds: [], tiles: [], objects: w.occupancy.exportState(), unlock: 0,
    farm: w.farm.exportState(), tractor: new TractorState(epoch).exportState(), teleport: w.state.exportState() };
}

test('v9 → v12 giữ mọi dữ liệu/xăng/chu kỳ, gán tên cho trụ cũ, không thu tiền; migration lặp ổn định', () => {
  const w = scene(); w.farm.buyBuilding('bld_gieng_1x1', 12, 12, epoch);
  w.occupancy.objects.push({ c: 12, r: 12, rot: 0, item: { id: 'bld_gieng_1x1' } });
  const raw = snapshot(w, 9); raw.farm.version = 6; delete raw.farm.processing; delete raw.teleport;
  raw.savedAt = new Date(epoch).toISOString(); raw.hour = 21; raw.weather = 'rain';
  const before = copy(raw), migrated = migrateSave(raw, epoch + 99999);
  assert.equal(migrated.version, 15); assert.equal(migrated.farm.version, 8);
  for (const field of Object.keys(raw).filter(k => k !== 'version' && k !== 'farm')) assert.deepEqual(migrated[field], raw[field]);
  assert.deepEqual(migrated.farm, { ...raw.farm, version: 8, processing: [], wildTrees: null, treeStorage: [], guide: { step: 8, progress: [] } });
  assert.deepEqual(migrated.teleport, w.state.exportState()); assert.deepEqual(raw, before);
  assert.deepEqual(migrateSave(copy(migrated), epoch + 999999), migrated);
});

test('SaveGame JSON round-trip giữ tên/đồ/ví; lỗi tên/object/footprint bị chặn trước mutation', () => {
  const w = scene(); let farm = w.farm, state = w.state;
  const writes = [], world = {
    ...w, now: () => epoch, getFarm: () => farm, setFarm: value => { farm = value; },
    getTeleport: () => state, setTeleport: value => { state = value; },
    ponds: { exportState: () => [], importState() {} }, terraform: { soil: 0 }, sky: {}, weather: {},
    getUnlock: () => 0, setUnlock() {},
    td: { ...w.td, importEdits: () => writes.push('terrain') },
  };
  const save = createSaveGame(world), raw = copy(save.serialize());
  save.load(raw); assert.deepEqual(state.exportState(), raw.teleport); assert.deepEqual(farm.exportState(), raw.farm);
  assert.equal(save.serialize().version, 15);
  for (const mutate of [
    d => delete d.teleport, d => d.teleport.posts.pop(), d => d.objects.pop(), d => d.teleport.posts[0].name = '',
    d => { d.objects[0].c = 19; d.teleport.posts[0].c = 19; },
    d => { d.objects[1].c = 2; d.objects[1].r = 2; d.teleport.posts[1].c = 2; d.teleport.posts[1].r = 2; },
    d => d.objects[0].rot = 4,
  ]) {
    const bad = copy(raw); mutate(bad); const count = writes.length, before = state.exportState();
    assert.throws(() => save.load(bad)); assert.equal(writes.length, count); assert.deepEqual(state.exportState(), before);
  }
});

test('đặt đồ kiểm tra toàn footprint xe qua callback, khôi phục save vẫn giữ đồ hợp lệ', () => {
  const w = scene(), occupied = new Int32Array(400), deps = { ...w, blocksPlacement: (c, r) => c === 6 && r === 5 };
  const item = { footprint: [2, 1], kind: 'building' };
  assert.match(checkPlacement(w.td, deps, occupied, item, 5, 5, 0), /máy kéo/);
  assert.equal(checkPlacement(w.td, deps, occupied, item, 5, 5, 0, true), true);
  assert.equal(checkPlacement(w.td, deps, occupied, item, 4, 5, 0), true);
  assert.match(checkPlacement(w.td, deps, occupied, { ...item, footprint: [1, 2] }, 5, 5, 1), /máy kéo/);
});


test('T-021: đến đúng trụ được nhấp khi có trụ khác gần hơn; vẫn kiểm lại tầm và trụ còn tồn tại', () => {
  const c = controller();
  c.w.state.buy(c.w.farm, 4, 2);
  const chosen = { c: 4, r: 2, item: { id: TELEPORT_POST.id }, mesh: { position: { x: 4.5, y: 0, z: 2.5 } } };
  c.w.occupancy.objects.push(chosen); c.player.position.x = 3;
  c.api.open(chosen); assert.equal(c.panel.source.c, 4); assert.equal(c.panel.source.r, 2);
  c.api.reset(); c.player.position.x = 1; c.api.open(chosen); assert.equal(c.api.active, false);
  c.player.position.x = 3; c.w.occupancy.objects.pop(); c.api.open(chosen); assert.equal(c.api.active, false);
});

test('T-023: đáp không chồng lan can và kiểm vùng khóa cả bán kính; Player từ chối không báo đã tới', async () => {
  const w=scene(), dest=w.occupancy.objects[1];
  w.walkables.bodyOverlap=()=>.1; assert.equal(findTeleportLanding(w,dest),null);
  w.walkables.bodyOverlap=()=>0; w.td.zoneAt=()=>1; assert.equal(findTeleportLanding(w,dest),null);
  const c=controller(); c.player.teleport=()=>false; c.api.open(); await c.panel.select(c.panel.posts[0]);
  assert.equal(c.cameraMoved,0); assert.equal(c.trips.length,0); assert.match(c.messages.at(-1),/an toàn/);
  assert.equal(c.input.enabled,true);
});
