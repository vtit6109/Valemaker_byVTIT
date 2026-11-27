import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { TerrainData } from '../src/world/terrain/TerrainData.js';
import { createTerraform } from '../src/world/terrain/Terraform.js';
import { canEditTerrainVertex, checkTerrainChanges, foundationPlan } from '../src/world/terrain/editRules.js';

const occupancyUrl = new URL('../src/world/Occupancy.js?terrain-test', import.meta.url).href;
const tilesUrl = new URL('../src/world/Tiles.js?terrain-test', import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  let source;
  if ([occupancyUrl, tilesUrl].includes(context.parentURL)) source = specifier === '../core/props.js'
    ? 'export const propVCMaterial = () => ({});'
    : specifier === '../engine/babylon.ts'
      ? 'export const B = { RawTexture: class { update() {} }, Engine: {}, Texture: class {} };' : null;
  return source ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true } : next(specifier, context);
} });
let createOccupancy, createTiles;
try {
  ({ createOccupancy } = await import(occupancyUrl));
  ({ createTiles } = await import(tilesUrl));
} finally { hooks.deregister(); }

function terrain() {
  const td = Object.assign(Object.create(TerrainData.prototype), {
    NX: 16, NY: 16, N: 256, X0: 0, Y0: 0, MIN_H: -4, MAX_RAISE: 4, pathScale: 1,
    H: new Float32Array(256), BASE_H: new Float32Array(256), DIRT: new Uint8Array(256),
    HOLE: new Uint8Array(256), ZN: new Uint8Array(256), PD: new Uint8Array(256).fill(255), _listeners: [],
  });
  return td;
}
function setup() {
  const td = terrain(), farmTiles = new Map();
  const tiles = createTiles({}, td, { setUnlock() {} }, null);
  const source = { setEnabled() {}, clone() {
    const vector = () => ({ set(x, y, z) { Object.assign(this, { x, y, z }); } });
    return { setEnabled() {}, scaling: vector(), rotation: vector(), position: vector(), dispose() {} };
  } };
  const house = { id: 'bld_nha_go_4x4', mesh: 'house', kind: 'building', footprint: [4, 4], blocking: true };
  const well = { id: 'bld_gieng_1x1', mesh: 'well', kind: 'building', footprint: [1, 1], blocking: true };
  const box = { id: 'prop_thung_go_1x1', mesh: 'box', kind: 'decor', footprint: [1, 1], blocking: false };
  const deps = { tiles, water: { surfaceAt: () => null } };
  const occupancy = createOccupancy({}, {}, td, deps, { items: [house, well, box] }, { house: source, well: source, box: source });
  let purchases = 0, clears = 0, notices = 0;
  const farm = { getTile: i => farmTiles.get(i) ?? {}, tileIds: () => [...farmTiles.keys()],
    isWetAt: () => false, canBuyBuilding: () => true, buyBuilding() { purchases++; return { ok: true }; } };
  occupancy.linkFarm({ getFarm: () => farm, now: () => 1_800_000_000_000 });
  tiles.link({ occupancy, onClear() { clears++; return true; } });
  td.onChange(() => notices++);
  const rules = { occupiedAt: (c, r) => occupancy.at(c, r), tileAt: i => farm.getTile(i),
    hasSoil: (c, r) => !!tiles.get(c, r), get unlock() { return tiles.unlock; } };
  const terraform = createTerraform(td, {
    startSoil: 100, canEditVertex: (c, r) => canEditTerrainVertex(td, c, r, rules),
    validateChanges: changes => checkTerrainChanges(td, changes, rules),
  });
  const snapshot = () => ({ heights: [...td.H], dirt: [...td.DIRT], holes: [...td.HOLE],
    soil: terraform.soil, tiles: tiles.exportState(), farmTiles: structuredClone(farmTiles),
    objects: occupancy.exportState(), purchases, clears, notices });
  return { td, tiles, occupancy, terraform, farmTiles, farm, rules, snapshot };
}

test('luật thuần: cả bốn đỉnh dưới vật nuôi/vòi/cây lâu năm/cây hoang/đồ đặt đều bị chặn', () => {
  for (const tile of [{ animal: {} }, { sprinkler: {} }, { perennial: {} }, { perennial: { wild: true } }]) {
    const s = setup(); s.farmTiles.set(s.td.idx(4, 4), tile);
    for (const [c, r] of [[4, 4], [5, 4], [4, 5], [5, 5]]) assert.equal(typeof canEditTerrainVertex(s.td, c, r, s.rules), 'string');
    assert.equal(canEditTerrainVertex(s.td, 6, 6, s.rules), true);
  }
  const s = setup(); assert.equal(s.occupancy.place('prop_thung_go_1x1', 4, 4).ok, true);
  for (const [c, r] of [[4, 4], [5, 4], [4, 5], [5, 5]]) assert.match(canEditTerrainVertex(s.td, c, r, s.rules), /đồ đặt/);
  // Map edges must not alias a cell on the previous row.
  s.farmTiles.set(s.td.idx(15, 2), { perennial: {} });
  assert.equal(canEditTerrainVertex(s.td, 0, 3, s.rules), true);
  s.td.ZN[s.td.idx(7, 7)] = 1;
  assert.match(canEditTerrainVertex(s.td, 7, 7, s.rules), /mở khóa/);
});

test('đào/đắp/san/làm mịn cọ lớn: từ chối nguyên lượt, giữ đất/texture/logic, không notify', () => {
  for (const method of ['dig', 'raise', 'flatten', 'smooth']) {
    for (const kind of ['building', 'animal', 'sprinkler', 'perennial', 'wild']) {
      const s = setup();
      if (kind === 'building') assert.equal(s.occupancy.place('bld_gieng_1x1', 4, 4).ok, true);
      else s.farmTiles.set(s.td.idx(4, 4), kind === 'wild' ? { perennial: { wild: true } } : { [kind]: {} });
      s.td.H[s.td.idx(4, 4)] = .2;
      const before = s.snapshot();
      const result = s.terraform[method](4, 4, { radius: 4, target: 1 });
      assert.equal(result.ok, false, `${method}/${kind}`); assert.ok(result.reason);
      assert.deepEqual(s.snapshot(), before, `${method}/${kind}`);
    }
  }
});

test('cây ngắn ngày/hoa/luống trống: chặn dốc >0,35 hoặc chìm, sửa nhẹ và san đồng loạt vẫn được', () => {
  for (const crop of [null, { plantId: 'cai_ngot' }, { plantId: 'hoa_cuc' }]) {
    const s = setup(), id = s.td.idx(4, 4);
    s.td.BASE_H.fill(1); // T-068: mặt đất ban đầu cao hơn (đã đào) → còn chỗ để đắp lại
    s.farmTiles.set(id, { tilled: true, crop }); s.tiles.syncFarm(s.farm, 0);
    const before = s.snapshot();
    const rejected = s.terraform.raise(4, 4, { radius: .5, amount: .36 });
    assert.equal(rejected.ok, false); assert.match(rejected.reason, /quá dốc.*dỡ luống trước/); assert.deepEqual(s.snapshot(), before);
    const dug = s.terraform.dig(4, 4, { radius: .5, depth: .1 });
    assert.equal(dug.ok, false); assert.equal(dug.reason, 'Không đào sát luống được; hãy dỡ luống trước'); assert.deepEqual(s.snapshot(), before);
    assert.equal(s.terraform.raise(4, 4, { radius: .5, amount: .1 }).ok, true);
    assert.equal(s.tiles.get(4, 4), crop ? 3 : 1); assert.deepEqual(s.farmTiles, before.farmTiles);
  }
  const s = setup(), i = s.td.idx(4, 4); s.farmTiles.set(i, { crop: {} });
  const wholeCell = new Map([i, i + 1, i + s.td.NX, i + s.td.NX + 1].map(v => [v, 2]));
  assert.equal(checkTerrainChanges(s.td, wholeCell, s.rules), true);
  assert.equal(checkTerrainChanges(s.td, new Map([[i, .35]]), s.rules), true);
  assert.match(checkTerrainChanges(s.td, new Map([[i, .350001]]), s.rules), /quá dốc/);
});

test('luống chỉ có ở texture vẫn được bảo vệ; mở lỗ dưới luống/tài sản bị chặn', () => {
  const s = setup(); s.tiles.set(4, 4, 3);
  let before = s.snapshot();
  assert.equal(s.terraform.raise(4, 4, { radius: .5, amount: .5 }).ok, false);
  assert.deepEqual(s.terraform.setHole(4, 4), { ok: false, reason: 'Có ô đất trồng ở đây' }); assert.deepEqual(s.snapshot(), before);
  s.tiles.set(4, 4, 0); s.farmTiles.set(s.td.idx(4, 4), { sprinkler: {} }); before = s.snapshot();
  assert.equal(s.terraform.setHole(4, 4).ok, false); assert.deepEqual(s.snapshot(), before);
  assert.equal(s.terraform.setHole(10, 10).ok, true); assert.equal(s.td.HOLE[s.td.idx(10, 10)], 1);
  assert.equal(s.terraform.setHole(10, 10, false).ok, true); assert.equal(s.td.HOLE[s.td.idx(10, 10)], 0);
});

test('mở lỗ dưới luống logic/cây/hoa trả lý do riêng, không sửa độ cao/đất/ô hoặc notify', () => {
  for (const tile of [{ tilled: true }, { crop: { plantId: 'cai_ngot' } }, { crop: { plantId: 'hoa_cuc' } }]) {
    const s = setup(); s.farmTiles.set(s.td.idx(4, 4), tile);
    const before = s.snapshot();
    assert.deepEqual(s.terraform.setHole(4, 4), { ok: false, reason: 'Có ô đất trồng ở đây' });
    assert.deepEqual(s.snapshot(), before);
  }
});

test('san móng xem trước và đặt thật đều chặn luống/tài sản ở mép ngoài; không thu tiền hoặc sửa state', () => {
  for (const kind of ['crop', 'flower', 'animal', 'sprinkler', 'perennial', 'object']) {
    const s = setup(), id = s.td.idx(9, 4);
    if (kind === 'object') assert.equal(s.occupancy.place('prop_thung_go_1x1', 9, 4).ok, true);
    else s.farmTiles.set(id, kind === 'crop' || kind === 'flower' ? { tilled: true, crop: { plantId: kind } } : { [kind]: {} });
    s.tiles.syncFarm(s.farm, 0);
    // Place at (4,4)..(8,8): smoothing changes vertex x=9, outside its footprint.
    for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = 1;
    const before = s.snapshot();
    assert.equal(typeof s.occupancy.canPlace('bld_nha_go_4x4', 4, 4), 'string', kind);
    const result = s.occupancy.place('bld_nha_go_4x4', 4, 4);
    assert.equal(result.ok, false, kind); assert.ok(result.reason); assert.deepEqual(s.snapshot(), before, kind);
  }
});

test('san móng an toàn vẫn đặt được cạnh luống; preview thuần khớp độ cao Float32 đã áp dụng', () => {
  const s = setup(), id = s.td.idx(9, 4);
  s.farmTiles.set(id, { tilled: true, crop: {} }); s.tiles.syncFarm(s.farm, 0);
  for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = .2;
  const before = s.snapshot(), plan = foundationPlan(s.td, 4, 4, 4, 4);
  assert.deepEqual(s.snapshot(), before);
  assert.equal(s.occupancy.canPlace('bld_nha_go_4x4', 4, 4), true);
  assert.equal(s.occupancy.place('bld_nha_go_4x4', 4, 4).ok, true);
  for (const [i, height] of plan.changes) assert.equal(s.td.H[i], height);
  assert.equal(s.occupancy.at(4, 4).mesh.position.y, plan.base);
  assert.equal(s.tiles.get(9, 4), 3); assert.deepEqual(s.farmTiles, before.farmTiles);
  assert.equal(s.snapshot().clears, 0);
});

test('san móng: chỉ vòng đỉnh ngoài được lệch <0,05 m cạnh tài sản, preview khớp đặt thật', () => {
  for (const kind of ['animal', 'sprinkler', 'perennial', 'wild', 'object']) for (const sign of [-1, 1]) {
    const s = setup(), id = s.td.idx(9, 4);
    if (kind === 'object') assert.equal(s.occupancy.place('prop_thung_go_1x1', 9, 4).ok, true);
    else s.farmTiles.set(id, kind === 'wild' ? { perennial: { wild: true } } : { [kind]: {} });
    s.tiles.syncFarm(s.farm, 0);
    for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = sign * .08;
    const before = s.snapshot(), plan = foundationPlan(s.td, 4, 4, 4, 4);
    assert.ok(plan.outerVertices.has(id)); assert.equal(plan.outerVertices.has(s.td.idx(8, 4)), false);
    assert.equal(s.occupancy.canPlace('bld_nha_go_4x4', 4, 4), true, `${kind}/${sign}`);
    assert.deepEqual(s.snapshot(), before, 'preview không sửa state');
    assert.equal(s.occupancy.place('bld_nha_go_4x4', 4, 4).ok, true, `${kind}/${sign}`);
    for (const [i, height] of plan.changes) assert.equal(s.td.H[i], height);
    assert.deepEqual(s.farmTiles, before.farmTiles); assert.equal(s.snapshot().clears, 0);
    if (kind === 'object') assert.equal(s.occupancy.at(9, 4).mesh.position.y, plan.changes.get(id) / 2);
  }
});

test('san móng: vòng ngoài chặn tài sản ở biên ±0,05 m và lớn hơn; đỉnh thuộc móng vẫn chặn sửa rất nhỏ', () => {
  for (const kind of ['animal', 'sprinkler', 'perennial', 'object']) for (const height of [-.102, -.1, .1, .102]) {
    const s = setup();
    if (kind === 'object') assert.equal(s.occupancy.place('prop_thung_go_1x1', 9, 4).ok, true);
    else s.farmTiles.set(s.td.idx(9, 4), { [kind]: {} });
    s.tiles.syncFarm(s.farm, 0);
    for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = height;
    const before = s.snapshot();
    assert.equal(typeof s.occupancy.canPlace('bld_nha_go_4x4', 4, 4), 'string', `${kind}/${height}`);
    assert.equal(s.occupancy.place('bld_nha_go_4x4', 4, 4).ok, false);
    assert.deepEqual(s.snapshot(), before);
  }
  for (const kind of ['animal', 'sprinkler', 'perennial', 'object']) {
    const s = setup();
    if (kind === 'object') assert.equal(s.occupancy.place('prop_thung_go_1x1', 8, 4).ok, true);
    else s.farmTiles.set(s.td.idx(8, 4), { [kind]: {} });
    s.tiles.syncFarm(s.farm, 0);
    for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = .04;
    s.td.H[s.td.idx(8, 4)] = .02;
    const before = s.snapshot();
    assert.equal(typeof s.occupancy.canPlace('bld_nha_go_4x4', 4, 4), 'string', kind);
    assert.equal(s.occupancy.place('bld_nha_go_4x4', 4, 4).ok, false);
    assert.deepEqual(s.snapshot(), before);
  }
});

test('nới vòng ngoài không bỏ bảo vệ luống/cây/hoa/texture hoặc khu khóa; cọ tay không được nới', () => {
  for (const tile of [{ tilled: true }, { crop: {} }, { crop: { plantId: 'hoa_cuc' } }, null]) {
    const s = setup(), id = s.td.idx(9, 4);
    if (tile) s.farmTiles.set(id, tile);
    else s.tiles.set(9, 4, 1);
    // A tiny outer-ring change can still tip an already sloping/submerged plot over its limit.
    for (const submerged of [false, true]) {
      s.td.H.fill(0);
      for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = submerged ? -.08 : .08;
      s.td.H[s.td.idx(10, 4)] = submerged ? -.06 : .4;
      const before = s.snapshot();
      const reason = s.occupancy.canPlace('bld_nha_go_4x4', 4, 4);
      assert.match(reason, /dỡ luống trước/);
      assert.equal(s.occupancy.place('bld_nha_go_4x4', 4, 4).ok, false); assert.deepEqual(s.snapshot(), before);
    }
  }
  const s = setup(); s.farmTiles.set(s.td.idx(9, 4), { perennial: {} });
  for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) s.td.H[s.td.idx(x, y)] = .08;
  const plan = foundationPlan(s.td, 4, 4, 4, 4); s.td.ZN[s.td.idx(9, 4)] = 1;
  assert.match(checkTerrainChanges(s.td, plan.changes, { ...s.rules, foundationOuterVertices: plan.outerVertices }), /mở khóa/);
  for (const method of ['dig', 'raise', 'flatten', 'smooth']) for (const kind of ['animal', 'sprinkler', 'perennial', 'object']) {
    const s = setup();
    if (kind === 'object') assert.equal(s.occupancy.place('prop_thung_go_1x1', 4, 4).ok, true);
    else s.farmTiles.set(s.td.idx(4, 4), { [kind]: {} });
    s.td.H[s.td.idx(4, 4)] = .02;
    const before = s.snapshot();
    assert.equal(s.terraform[method](4, 4, { radius: .5, depth: .001, amount: .001, target: .021 }).ok, false, `${method}/${kind}`);
    assert.deepEqual(s.snapshot(), before);
  }
});

test('san móng công trình có giá kiểm tra trước buyBuilding; thất bại giữ nguyên ví', () => {
  const s = setup(), id = s.td.idx(6, 4);
  s.farmTiles.set(id, { tilled: true, crop: {} }); s.tiles.syncFarm(s.farm, 0);
  for (let y = 4; y <= 5; y++) for (let x = 4; x <= 5; x++) s.td.H[s.td.idx(x, y)] = 1;
  const before = s.snapshot();
  assert.equal(s.occupancy.place('bld_gieng_1x1', 4, 4).ok, false); assert.deepEqual(s.snapshot(), before);
  for (let y = 4; y <= 5; y++) for (let x = 4; x <= 5; x++) s.td.H[s.td.idx(x, y)] = .2;
  assert.equal(s.occupancy.place('bld_gieng_1x1', 4, 4).ok, true);
  assert.equal(s.snapshot().purchases, 1); assert.equal(s.tiles.get(6, 4), 3);
});

test('notify/refreshG/link/sync/import địa hình không tự xóa cây/hoa/vật nuôi/vòi/cây lâu năm', () => {
  const s = setup();
  [{ tilled: true, crop: {} }, { tilled: true, crop: { plantId: 'flower' } }, { perennial: {} }, { animal: {} }, { sprinkler: {} }]
    .forEach((tile, n) => s.farmTiles.set(s.td.idx(3 + n, 5), tile));
  s.tiles.syncFarm(s.farm, 0);
  const before = s.tiles.exportState(), logic = structuredClone(s.farmTiles);
  for (let c = 3; c <= 8; c++) { s.td.H[s.td.idx(c, 5)] = 2; s.td.DIRT[s.td.idx(c, 5)] = 255; }
  s.td.HOLE[s.td.idx(3, 5)] = 1;
  const rect = { c0: 0, r0: 0, c1: 15, r1: 15 };
  s.td.notify(rect); s.tiles.refreshG(rect); s.tiles.link({}); s.tiles.syncFarm(s.farm, 0);
  assert.deepEqual(s.tiles.exportState(), before); assert.deepEqual(s.farmTiles, logic);
  assert.equal(s.snapshot().clears, 0);
});

test('đồ đặt và đồ restore theo độ cao nền khi notify; thay đổi xa không cập nhật mesh', () => {
  const s = setup(); assert.equal(s.occupancy.place('prop_thung_go_1x1', 4, 4).ok, true);
  const obj = s.occupancy.at(4, 4);
  for (const height of [1.5, -.5, 0]) {
    for (let y = 4; y <= 5; y++) for (let x = 4; x <= 5; x++) s.td.H[s.td.idx(x, y)] = height;
    s.td.notify({ c0: 4, r0: 4, c1: 5, r1: 5 });
    assert.equal(obj.mesh.position.y, height); assert.equal(obj.base, height);
  }
  let writes = 0, base = obj.mesh.position.y;
  Object.defineProperty(obj.mesh.position, 'y', { get: () => base, set(v) { writes++; base = v; }, configurable: true });
  s.td.notify({ c0: 10, r0: 10, c1: 12, r1: 12 }); assert.equal(writes, 0);
  const saved = s.occupancy.exportState(); s.td.H.fill(.25); s.occupancy.importState(saved);
  assert.deepEqual(s.occupancy.exportState(), saved); assert.equal(s.occupancy.at(4, 4).mesh.position.y, .25);
});

test('đất trống đào/đắp/san vẫn chạy, hạch toán đất đúng, công cụ cũ nhận predicate boolean', () => {
  const s = setup();
  const dug = s.terraform.dig(8, 8); assert.equal(dug.ok, true); assert.ok(dug.moved > 0);
  assert.ok(Math.abs(dug.soil - 100 - dug.moved) < 1e-6);
  const raised = s.terraform.raise(8, 8); assert.equal(raised.ok, true);
  assert.ok(Math.abs(dug.soil - raised.soil - raised.moved) < 1e-6);
  assert.equal(s.terraform.flatten(8, 8, { target: .2 }).ok, true);
  const legacy = createTerraform(s.td, { canEditVertex: () => false });
  const before = s.snapshot(); assert.equal(legacy.dig(8, 8).ok, false); assert.deepEqual(s.snapshot(), before);
});

test('T-068: Đắp/San phẳng chỉ đưa đất về mặt đất ban đầu – tới nơi thì tự ngưng, không cao/thấp hơn', () => {
  const s = setup();
  const i = s.td.idx(8, 8), base = s.td.BASE_H[i];
  // Đắp trên đất nguyên: không làm gì, báo lý do, không tốn đất.
  const soil0 = s.terraform.soil;
  const flat = s.terraform.raise(8, 8);
  assert.equal(flat.ok, false); assert.equal(flat.reason, 'Đã bằng mặt đất ban đầu'); assert.equal(flat.info, true, 'tự ngưng, không phải lỗi'); assert.equal(s.terraform.soil, soil0);
  // Đào rồi đắp lại: đầy tới mặt đất ban đầu thì dừng.
  s.terraform.dig(8, 8, { depth: 0.4 });
  for (let k = 0; k < 20; k++) s.terraform.raise(8, 8);
  for (let r = 5; r <= 11; r++) for (let c = 5; c <= 11; c++) {
    const j = s.td.idx(c, r); assert.ok(s.td.H[j] <= s.td.BASE_H[j] + 1e-4, `đắp vượt mặt đất ban đầu ở ${c},${r}`);
  }
  assert.ok(Math.abs(s.td.H[i] - base) < 1e-3, 'lấp đầy lại tâm');
  assert.equal(s.terraform.raise(8, 8).reason, 'Đã bằng mặt đất ban đầu');
  // San phẳng nhắm cao hơn mặt đất: chỉ lấp chỗ trũng tới mặt đất ban đầu, không đội lên.
  s.terraform.dig(8, 8, { depth: 0.4 });
  for (let k = 0; k < 30; k++) s.terraform.flatten(8, 8, { target: base + 1 });
  for (let r = 5; r <= 11; r++) for (let c = 5; c <= 11; c++) {
    const j = s.td.idx(c, r); assert.ok(s.td.H[j] <= s.td.BASE_H[j] + 1e-4, `san vượt lên ở ${c},${r}`);
  }
  // San phẳng nhắm thấp hơn: không gọt đất nguyên xuống dưới mặt đất ban đầu (muốn hạ thì dùng Đào).
  const before = s.td.H[i];
  const low = s.terraform.flatten(8, 8, { target: base - 1 });
  assert.ok(s.td.H[i] >= base - 1e-4 && s.td.H[i] >= Math.min(before, base) - 1e-4);
  if (!low.ok) assert.equal(low.reason, 'Đã bằng mặt đất ban đầu');
});

test('T-068 sửa: San phẳng hết đất báo "Hết đất"; đứng dưới đáy hố phẳng không báo nhầm "bằng mặt đất ban đầu"', () => {
  const s = setup();
  s.terraform.dig(8, 8, { depth: 0.4 }); s.terraform.soil = 0;
  const base = s.td.BASE_H[s.td.idx(8, 8)];
  const starved = s.terraform.flatten(8, 8, { target: base });
  assert.equal(starved.ok, false); assert.equal(starved.reason, 'Hết đất, hãy đào trước');
  const t = createTerraform(s.td, { useSoil: false });
  for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) s.td.H[s.td.idx(c, r)] = s.td.BASE_H[s.td.idx(c, r)] - 0.5;
  const flatPit = t.flatten(8, 8, { target: base - 0.5 });
  assert.equal(flatPit.ok, false); assert.equal(flatPit.info, true);
  assert.notEqual(flatPit.reason, 'Đã bằng mặt đất ban đầu');
});

test('T-070: San phẳng lấp hố về mặt đất ban đầu trong ít lượt (bước tối thiểu, không lấp mãi không đầy)', () => {
  const s = setup(), i = s.td.idx(8, 8), base = s.td.BASE_H[i];
  s.terraform.dig(8, 8, { depth: 0.2 });
  assert.ok(s.td.H[i] < base - 0.15);
  let passes = 0;
  while (passes < 20 && s.terraform.flatten(8, 8, { target: base }).ok) passes++;
  assert.ok(Math.abs(s.td.H[i] - base) < 1e-3, `tâm hố về mặt đất ban đầu (còn ${s.td.H[i]})`);
  assert.ok(passes <= 6, `cần ${passes} lượt`);
  for (let r = 5; r <= 11; r++) for (let c = 5; c <= 11; c++) {
    const j = s.td.idx(c, r); assert.ok(s.td.H[j] <= s.td.BASE_H[j] + 1e-4, `san vượt lên ở ${c},${r}`);
  }
});

test('T-071: tưới ô chưa cuốc trả lý do và không đổi ô đất', () => {
  const { tiles } = setup();
  assert.equal(tiles.useTool(2, 4, 4), 'Chỉ tưới được ô đã cuốc');
  assert.equal(tiles.get(4, 4), 0);
});
