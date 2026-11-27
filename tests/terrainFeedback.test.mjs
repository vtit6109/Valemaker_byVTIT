import './helpers/audioStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { TerrainData } from '../src/world/terrain/TerrainData.js';
import { createTerraform } from '../src/world/terrain/Terraform.js';
import { createDebugActions } from '../src/game/debugActions.js';

// Execute the entry's actual functions/callbacks, adapting only world/DOM boundaries.
const source = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const ast = ts.createSourceFile('main.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
function find(predicate) {
  let found;
  function visit(node) { if (predicate(node)) found ??= node; ts.forEachChild(node, visit); }
  visit(ast); assert.ok(found, 'entry source node exists'); return found;
}
const fn = name => find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const variable = name => find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(ast) === name)).getText(ast);
const terrainListener = find(node => ts.isCallExpression(node) && node.expression.getText(ast) === 'td.onChange').getText(ast);
const debugOptions = find(node => ts.isCallExpression(node) && node.expression.getText(ast) === 'createDebugActions').arguments[0].getText(ast);

function setup() {
  const td = Object.assign(Object.create(TerrainData.prototype), {
    NX: 16, NY: 16, N: 256, X0: 0, Y0: 0, MIN_H: -4, MAX_RAISE: 4,
    H: new Float32Array(256), BASE_H: new Float32Array(256), DIRT: new Uint8Array(256),
    ZN: new Uint8Array(256), _listeners: [],
  });
  td.H[td.idx(4, 4)] = .2; td.ZN[td.idx(4, 4)] = 2;
  const T = { HOE: 1, WATER: 2, SEED: 3, CLEAR: 4, DIG: 5, RAISE: 6, FLATTEN: 7, FILL: 8, PAINT: 9, PLACE: 10, REMOVE: 11, SPRINKLER: 13, MOVE: 14 };
  const fields = new Map(), calls = [], colors = [];
  const farm = { revision: 0, refreshQuests() {}, isWildTree: () => false, getTile: () => ({}) };
  const tiles = { unlock: 0, setUnlock(value) { this.unlock = value; },
    canFarm: () => tiles.unlock >= 2 && !bindings.wet ? true : 'Bị chặn', syncFarm: () => calls.push('tiles') };
  const terraform = createTerraform(td, { startSoil: 100 });
  const recordView = name => ({ update: (...args) => calls.push({ name, height: td.hAt(4.5, 4.5), world: args[2] }) });
  const bindings = {
    T, td, farm, tiles, terraform, calls, colors,
    input: { enabled: true, pointer: { overCanvas: true } }, teleport: { active: false }, vehicle: { driving: false },
    occupancy: { at: () => null }, isShape: tool => tool >= T.DIG && tool <= T.FLATTEN,
    pickGround: () => ({ x: 4.5, z: 4.5 }), actorPosition: () => ({ x: 1.5, z: 1.5 }),
    gameNow: () => 1800000000000, getProcessingBuilding: () => null,
    $: id => { if (!fields.has(id)) fields.set(id, { value: '0' }); return fields.get(id); },
    hl: { scaling: { set() {} }, position: { set() {} } }, hlRound: { scaling: { set() {} }, position: { set() {} } }, hlm: { emissiveColor: { copyFrom: c => colors.push(c) } },
    hoverCell: {}, hoverGood: 'good', hoverBad: 'bad',
    toast: (...args) => calls.push({ toast: args }), updateTileStatus() {}, updateTractorHud() {},
    cropView: recordView('crop'), sprinklerView: recordView('sprinkler'), animalView: recordView('animal'),
    farmHud: { update() {} }, ui: { updateItems() {} }, marketPanel: null, questPanel: { update() {} },
    processingPanel: null, buildingLabels: { update() {} },
    ponds: { fill() { bindings.wet = true; return { ok: true, cells: 1 }; } },
    createDebugActions,
  };
  const harness = Function('s', `
    const { T, td, tiles, terraform, input, teleport, vehicle, occupancy, isShape, pickGround,
      actorPosition, gameNow, getProcessingBuilding, $, hl, hlRound, hlm, hoverCell, hoverGood, hoverBad,
      toast, updateTileStatus, updateTractorHud, cropView, sprinklerView, animalView, farmHud, ui,
      marketPanel, questPanel, processingPanel, buildingLabels, ponds, createDebugActions } = s;
    let farm = s.farm, farmWorldRevision = 0, tool = T.HOE, movingObject = null, rot = 0, flatTarget;
    const plantAssets = {}, tractor = {}, regrowth = {}, sky = {};
    const normalToast = toast, walkToast = toast;
    ${variable('hasRemovable')}
    ${variable('walkHoldTool')}
    ${variable('lastFarm')}
    ${variable('hover')}
    ${variable('hoverFarm')}
    ${terrainListener};
    ${fn('refreshFarm')}
    ${fn('updateHover')}
    ${fn('flattenTarget')}
    ${fn('executeTool')}
    let tractorHolding = false;
    const runDebug = createDebugActions(${debugOptions});
    return {
      refresh: () => refreshFarm(gameNow()), hover: updateHover, runDebug,
      setFarm: next => { farm = next; },
      setTool: next => { tool = next; },
      get world() { return farmWorldRevision; },
      execute: nextTool => { tool = nextTool; executeTool({ tool, hover: { c: 4, r: 4, x: 4.5, z: 4.5 } }); },
    };
  `)(bindings);
  return { ...bindings, harness };
}

test('T-035 entry: đào/đắp/san cập nhật cả ba farm view ngay trong lượt thành công, không đợi 1 Hz', () => {
  for (const tool of [5, 6, 7]) {
    const s = setup();
    // T-068: Đắp/San chỉ đưa đất về mặt đất ban đầu → tạo chỗ trũng đã đào sẵn để có cái mà lấp.
    if (tool !== 5) for (const [c, r] of [[4, 4], [5, 4], [4, 5], [5, 5]]) s.td.H[s.td.idx(c, r)] -= 0.5;
    s.harness.refresh();
    const before = s.td.hAt(4.5, 4.5); s.calls.length = 0;
    s.harness.execute(tool);
    assert.notEqual(s.td.hAt(4.5, 4.5), before);
    assert.equal(s.harness.world, 1, 'notify địa hình tăng revision trước refresh');
    for (const name of ['crop', 'sprinkler', 'animal']) {
      const updates = s.calls.filter(c => c.name === name);
      assert.equal(updates.length, 1, `${tool}/${name}`);
      assert.equal(updates[0].height, s.td.hAt(4.5, 4.5));
      if (name === 'crop') assert.equal(updates[0].world, 1);
    }
    const calls = s.calls.length; s.harness.refresh(); assert.equal(s.calls.length, calls, 'cache vẫn bỏ lượt trùng');
  }
  for (const tool of [5, 6, 7]) {
    const s = setup(); s.terraform.rules.canEditVertex = () => 'Có vật nuôi ở đây';
    if (tool !== 5) for (const [c, r] of [[4, 4], [5, 4], [4, 5], [5, 5]]) s.td.H[s.td.idx(c, r)] -= 0.5;
    s.harness.refresh(); s.calls.length = 0; s.harness.execute(tool);
    assert.equal(s.harness.world, 0); assert.equal(s.calls.some(c => c.name), false);
    assert.deepEqual(s.calls[0].toast, ['Có vật nuôi ở đây', 'error']);
  }
});

test('T-035 entry: hover đổi farm có cùng revision phải kiểm tra lại, cùng đối tượng vẫn dùng cache', () => {
  const s = setup(); s.tiles.setUnlock(2); s.harness.hover();
  assert.deepEqual(s.colors, ['good']); s.harness.hover(); assert.equal(s.colors.length, 1);
  const replacement = { ...s.farm, getTile: () => ({ sprinkler: {} }) };
  s.harness.setFarm(replacement); s.harness.setTool(s.T.REMOVE);
  s.harness.hover(); assert.equal(s.colors.at(-1), 'good');
  // Same revision, same tool/cell/world, different farm must change remove highlight.
  s.harness.setFarm(s.farm); const before = s.colors.length; s.harness.hover();
  assert.equal(s.colors.length, before + 1); assert.equal(s.colors.at(-1), 'bad');
  s.harness.hover(); assert.equal(s.colors.length, before + 1);
});

test('T-035 entry: debug mở hết vùng tăng world revision, hover và refresh cùng tick nhận vùng mới', () => {
  const s = setup(); s.harness.refresh(); s.harness.hover(); assert.equal(s.colors.at(-1), 'bad');
  const before = s.calls.length;
  assert.equal(s.harness.runDebug('unlock'), 'Đã mở hết vùng');
  assert.equal(s.tiles.unlock, 2); assert.equal(s.harness.world, 1);
  s.harness.hover(); assert.equal(s.colors.at(-1), 'good');
  s.harness.refresh(); assert.ok(s.calls.length > before);
  assert.equal(s.calls.filter(c => c.name === 'sprinkler').length, 2);
});

test('T-035 entry: đổ nước thành công tăng world revision, cập nhật view/hover ngay; lỗi giữ cache', () => {
  const s = setup(); s.tiles.setUnlock(2); s.harness.refresh(); s.harness.setTool(s.T.FILL); s.harness.hover();
  assert.equal(s.colors.at(-1), 'good');
  const colorCount = s.colors.length;
  s.harness.execute(s.T.FILL); assert.equal(s.harness.world, 1);
  assert.equal(s.calls.filter(c => c.name === 'sprinkler').length, 2);
  assert.equal(s.colors.length, colorCount + 1, 'cùng công cụ/ô vẫn cập nhật hover khi nước đổi');
  s.harness.setTool(s.T.HOE); s.harness.hover(); assert.equal(s.colors.at(-1), 'bad');
  s.harness.setTool(s.T.FILL); s.harness.hover();
  const before = s.harness.world;
  s.ponds.fill = () => ({ ok: false, reason: 'Ở đây đã có nước' });
  const viewCount = s.calls.filter(c => c.name).length;
  const hoverCount = s.colors.length;
  s.harness.execute(s.T.FILL); assert.equal(s.harness.world, before);
  assert.equal(s.calls.filter(c => c.name).length, viewCount);
  assert.equal(s.colors.length, hoverCount);
  assert.deepEqual(s.calls.at(-1).toast, ['Ở đây đã có nước', 'error']);
});
