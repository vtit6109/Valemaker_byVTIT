import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPlantAssets } from '../src/core/plantAssets.js';
import { getPlant } from '../src/systems/farming/data.ts';

const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8'));
const original = read('plant_models.json'), full = read('plant_models_full.json');
const meshMap = def => Object.fromEntries((def.stages ?? [def.mesh]).map(name => [name, { name }]));
const empty = { plants: {} };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('startup/đọc metadata cả danh mục không tải GLB; đảm bảo từng cây mới khi cần, dùng lại 4 stage', async () => {
  const calls = [], gate = deferred(), def = full.plants.bac_ha;
  const sources = meshMap(def);
  const assets = createPlantAssets(original, full, async file => { calls.push(file); await gate.promise; return sources; }, assert.fail);
  for (const [id, model] of Object.entries(full.plants)) {
    assert.equal(assets.hasAsset(id), model.kind !== 'mineral');
    assert.equal(assets.get(id), undefined);
    if (model.kind !== 'mineral') assert.ok(assets.definition(id).icon);
  }
  assert.deepEqual(calls, []);
  const a = assets.ensure('bac_ha'), b = assets.ensure('bac_ha');
  assert.equal(a, b); await Promise.resolve();
  assert.deepEqual(calls, [def.model]); assert.equal(assets.get('bac_ha'), undefined, 'đang tải thì chưa có hình');
  gate.resolve(); const asset = await a;
  assert.deepEqual(asset.sources, def.stages.map(name => sources[name]));
  assert.equal(assets.get('bac_ha'), asset);
  assert.equal(await assets.ensure('bac_ha'), asset); assert.equal(calls.length, 1);
  assert.equal(await assets.ensure('vang'), null); assert.equal(await assets.ensure('khong_co'), null);
  assert.equal(calls.length, 1);
});

test('trùng ID ưu tiên catalog cũ, trùng file tải một lần, hỗ trợ animal mesh cũ', async () => {
  const def = original.plants.cai_ngot;
  const old = { plants: { a: def, b: { ...def, icon: 'old.png' } }, animals: { animal: { model: def.model, mesh: def.stages[0], icon: 'animal.png' } } };
  const extra = { plants: { a: { ...full.plants.bac_ha, icon: 'new.png' } } };
  const calls = [], sources = meshMap(def);
  const assets = createPlantAssets(old, extra, async file => { calls.push(file); return sources; }, assert.fail);
  assert.equal(assets.definition('a'), def);
  await Promise.all(['a', 'b', 'animal'].map(id => assets.ensure(id)));
  assert.deepEqual(calls, [def.model]);
  assert.equal(assets.get('animal').sources.length, 1);
  assert.equal(assets.get('animal').sources[0], assets.get('a').sources[0]);
});

test('lỗi mạng/thiếu mesh/dispose không reject ra vòng game hoặc lặp request mỗi tick', async () => {
  for (const failure of ['network', 'mesh', 'disposed']) {
    let calls = 0; const warnings = [];
    let notifications = 0;
    const assets = createPlantAssets(empty, { plants: { herb: full.plants.bac_ha } }, async () => {
      calls++; if (failure === 'network') throw new Error('offline');
      return failure === 'mesh' ? {} : null;
    }, name => warnings.push(name), () => { notifications++; });
    assert.equal(assets.failed('herb'), false);
    for (let i = 0; i < 10; i++) assert.equal(await assets.ensure('herb'), null);
    assert.equal(calls, 1); assert.equal(assets.get('herb'), undefined);
    assert.equal(assets.failed('herb'), true); assert.equal(notifications, 0);
    assert.equal(warnings.length, failure === 'mesh' ? 4 : failure === 'network' ? 1 : 0);
  }
});

test('tất cả 203 GLB (gồm 17 cây lâu năm) thật có đủ bốn mesh stage và icon cục bộ, metadata cũ vẫn ưu tiên', () => {
  const assets = createPlantAssets(original, full, assert.fail, assert.fail);
  let count = 0;
  for (const id of Object.keys(full.plants)) {
    if (!getPlant(id)) continue;
    const def = assets.definition(id); count++;
    const file = readFileSync(new URL(`../public/assets/models/${def.model}`, import.meta.url));
    assert.equal(file.toString('ascii', 0, 4), 'glTF');
    const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
    assert.equal(def.stages.length, 4);
    for (const name of def.stages) assert.ok(json.nodes.some(node => node.name === name && node.mesh !== undefined), `${def.model}/${name}`);
    const icon = readFileSync(new URL(`../public/assets/${def.icon}`, import.meta.url));
    assert.equal(icon.toString('ascii', 1, 4), 'PNG');
    if (original.plants[id]) assert.equal(def, original.plants[id]);
  }
  assert.equal(count, 203);
});

// onReady is the render refresh callback supplied by main/loadPlantAssets.
test('ensure gọi refresh ngay khi đủ stage, chỉ một lần dù nhiều ô cùng đợi', async () => {
  const gate = deferred(), sources = meshMap(full.plants.bac_ha), refreshed = [];
  const assets = createPlantAssets(empty, { plants: { bac_ha: full.plants.bac_ha } },
    () => gate.promise, assert.fail, id => {
      assert.ok(assets.get(id), 'refresh đọc được mesh ngay');
      assert.equal(assets.failed(id), false); refreshed.push(id);
    });
  const requests = Array.from({ length: 10 }, () => assets.ensure('bac_ha'));
  assert.deepEqual(refreshed, []);
  gate.resolve(sources); await requests[0];
  assert.deepEqual(refreshed, ['bac_ha'], 'không chờ tick hay timer');
  await Promise.all(requests); await assets.ensure('bac_ha');
  assert.deepEqual(refreshed, ['bac_ha']);
});
