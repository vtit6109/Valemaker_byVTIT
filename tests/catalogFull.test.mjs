import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CROPS, FLOWERS, TREES, LEGACY_CROPS, LEGACY_FLOWERS, getPlant, getCrop } from '../src/systems/farming/data.ts';
import { PLANT_NAMES, PLANT_PRIORITY, plantGroup, plantTrait, createFullCatalog } from '../src/systems/farming/catalogFull.ts';
import { SEASON_MS } from '../src/systems/progression/season.ts';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { STALLS } from '../src/systems/economy/data.ts';
import { SAVE_VERSION, migrateSave } from '../src/save/migrateSave.ts';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const source = read('../public/assets/data/plant_models_full.json').plants;
const epoch = 1_800_000_000_000;
const clone = value => JSON.parse(JSON.stringify(value));
const all = [...CROPS, ...FLOWERS, ...TREES];

test('đúng 203 cây theo JSON (186 cây/hoa + 17 cây lâu năm), khoáng không vào gameplay', () => {
  const entries = Object.entries(source).filter(([, p]) => p.kind !== 'mineral');
  assert.equal(entries.length, 203);
  assert.equal(all.length, 203);
  assert.equal(CROPS.length, 127); assert.equal(FLOWERS.length, 59); assert.equal(TREES.length, 17);
  assert.equal(new Set(all.map(p => p.id)).size, all.length);
  assert.equal(Object.values(PLANT_NAMES).flat().length, 186);
  for (const [id, model] of entries) {
    const def = getPlant(id);
    assert.ok(def, id);
    if (model.kind === 'tree') {
      assert.equal(def.kind, 'tree');
      assert.equal(def.name, model.name);
      assert.equal(plantGroup(id), undefined, 'cây lâu năm không vào cân bằng T-017');
      continue;
    }
    assert.equal(plantGroup(id), model.kind);
    assert.ok(PLANT_NAMES[model.kind].some(([key, name]) => key === id && name === model.name));
    if (![...LEGACY_CROPS, ...LEGACY_FLOWERS].some(p => p.id === id)) assert.equal(def.name, model.name);
    assert.equal('kind' in def, model.kind === 'flower');
  }
  for (const [id, model] of Object.entries(source)) if (model.kind === 'mineral') {
    assert.equal(getPlant(id), undefined); assert.equal(plantGroup(id), undefined);
  }
  const original = read('fixtures/plants_before_T017.json');
  assert.equal(original.length, 16);
  const identity = ({ id, name, seasons, requiredLevel }) => ({ id, name, seasons, requiredLevel });
  for (const def of original) {
    assert.deepEqual(identity(getPlant(def.id)), identity(def), `giữ định danh/mùa/cấp ${def.id}`);
  }
});

test('dữ liệu dương/hợp lệ, mọi tài nguyên bán được, hàm sinh lặp được và không sửa cây cũ', () => {
  const legacy = clone([...LEGACY_CROPS, ...LEGACY_FLOWERS]);
  assert.deepEqual(createFullCatalog(LEGACY_CROPS, LEGACY_FLOWERS), createFullCatalog(LEGACY_CROPS, LEGACY_FLOWERS));
  assert.deepEqual([...LEGACY_CROPS, ...LEGACY_FLOWERS], legacy);
  const offers = new Set(STALLS.flatMap(s => s.offers.map(o => o.resource)));
  for (const def of [...CROPS, ...FLOWERS]) {
    assert.match(def.id, /^[a-z_]+$/);
    for (const number of [def.seedCost, def.growthSeconds ?? def.cycleSeconds, def.requiredLevel,
      def.reward.coins, def.reward.xp, def.reward.resource.qty]) assert.ok(Number.isSafeInteger(number) && number > 0, def.id);
    assert.ok(def.requiredLevel <= 250);
    assert.ok(def.seasons.length && new Set(def.seasons).size === def.seasons.length);
    assert.ok(def.seasons.every(s => Number.isInteger(s) && s >= 0 && s <= 3));
    assert.ok(offers.has(def.reward.resource.type), def.id);
    if (!('kind' in def)) assert.ok(def.reward.coins > def.seedCost);
  }
});

const oldIds = new Set([...LEGACY_CROPS, ...LEGACY_FLOWERS].map(p => p.id));
const added = [...CROPS, ...FLOWERS].filter(p => !oldIds.has(p.id));
const duration = p => p.growthSeconds ?? p.cycleSeconds;
const beforeT026 = read('fixtures/plants_before_T026.json');
const duplicateGroups = [
  ['cai_ngot', 'cu_cai', 'khoai_tay'], ['dau_xanh', 'ca_rot'],
  ['dau_tay', 'hanh_tim'], ['cuc_suong', 'hoa_chuong', 'cuc'],
];
const changedIds = new Set(duplicateGroups.flat());

test('T-091 giữ định danh, thời gian và loại tài nguyên của 186 cây', () => {
  for (const old of beforeT026.filter(p => p.kind !== 'tree')) {
    const current = getPlant(old.id);
    const fixed = ({ seedCost, reward, ...identity }) => ({ ...identity, resource: reward.resource.type });
    assert.deepEqual(fixed(current), fixed(old), old.id);
  }
});

const net = p => p.reward.coins - (p.kind === 'flower' ? 0 : p.seedCost);
const nearby = (a, b) => plantGroup(a.id) === plantGroup(b.id)
  && Math.abs(a.requiredLevel - b.requiredLevel) <= 2 && a.seasons.some(s => b.seasons.includes(s));
const nearValue = (a, b) => Math.max(a, b) / Math.min(a, b) < 1.10;
const pairKey = (a, b) => [a, b].sort().join('/');

test('T-026 rà đủ 186 cây: 4 nhóm/8 cặp cũ đều tách vai, không còn trùng thời gian và thưởng', () => {
  const old = beforeT026.filter(p => p.kind !== 'tree'), found = [];
  assert.equal(old.length, 186);
  for (let i = 0; i < old.length; i++) for (const b of old.slice(i + 1)) {
    const a = old[i];
    if (nearby(a, b) && nearValue(duration(a), duration(b))
      && nearValue(net(a) / duration(a), net(b) / duration(b))
      && nearValue(a.reward.xp / duration(a), b.reward.xp / duration(b))) found.push(pairKey(a.id, b.id));
  }
  const expected = duplicateGroups.flatMap(group => group.flatMap((id, i) => group.slice(i + 1).map(other => pairKey(id, other))));
  assert.deepEqual(found.sort(), expected.sort());
  for (const group of duplicateGroups) {
    assert.equal(new Set(group.map(id => plantTrait(id).label)).size, group.length);
    const plants = group.map(getPlant);
    const frugal = plants.find(p => plantTrait(p.id).label === 'Tiết kiệm');
    const profit = plants.find(p => plantTrait(p.id).label === 'Lời');
    const xp = plants.find(p => plantTrait(p.id).label === 'Nhiều XP');
    for (const peer of plants.filter(p => p !== frugal)) assert.ok(frugal.seedCost < peer.seedCost, frugal.id);
    for (const peer of plants.filter(p => p !== profit)) assert.ok(net(profit) / duration(profit) > net(peer) / duration(peer), profit.id);
    if (xp) for (const peer of plants.filter(p => p !== xp)) assert.ok(xp.reward.xp / duration(xp) > peer.reward.xp / duration(peer), xp.id);
  }
  const current = [...CROPS, ...FLOWERS];
  for (let i = 0; i < current.length; i++) for (const b of current.slice(i + 1)) {
    const a = current[i];
    if (!nearby(a, b) || duration(a) !== duration(b)) continue;
    assert.notDeepEqual([a.reward.coins, a.reward.xp, a.reward.resource.qty],
      [b.reward.coins, b.reward.xp, b.reward.resource.qty], `${a.id}/${b.id}`);
  }
});

test('T-091 áp đúng hệ số thưởng theo nhóm và thời gian', () => {
  for (const p of [...CROPS, ...FLOWERS]) {
    const kind = plantGroup(p.id), seconds = duration(p), trait = plantTrait(p.id);
    const flower = kind === 'flower', short = kind === 'crop' && seconds <= 600;
    const long = kind === 'crop' && seconds >= 1800;
    const scale = 1 + 0.6 * (p.requiredLevel - 1) / 249;
    const baseNet = Math.round(seconds * (flower ? 28 / 600 : 9 / 120) * scale * (seconds <= 3600 ? 1.08 : 1) * (trait?.netCoins ?? 1));
    const baseQty = Math.ceil((flower ? 3 : 2) * Math.sqrt(seconds / (flower ? 600 : 120)) * scale ** 0.25);
    assert.equal(net(p), Math.round(baseNet * (short ? 0.85 : long ? 1.30 : 1)), p.id);
    assert.equal(p.reward.xp, Math.round(seconds * (flower ? 20 / 600 : 12 / 120) * scale * (trait?.xp ?? 1) * (flower ? 1.5 : short ? 1.2 : long ? 0.85 : 1)), p.id);
    assert.equal(p.reward.resource.qty, Math.ceil(baseQty * (long ? 1.25 : 1)), p.id);
  }
});

test('mở dày cấp 2–30, mọi cây trong 1–250, thảo mộc từ 25/nấm từ 40 và rải tới 250', () => {
  for (let level = 2; level <= 30; level++) {
    const count = added.filter(p => p.requiredLevel === level).length;
    assert.ok(count >= 1 && count <= 2, `cấp ${level}: ${count} cây mới`);
  }
  assert.equal(Math.max(...added.map(p => p.requiredLevel)), 250);
  for (const [kind, first] of [['crop', 2], ['flower', 3], ['herb', 25], ['mushroom', 40]]) {
    const plants = added.filter(p => plantGroup(p.id) === kind);
    assert.equal(Math.min(...plants.map(p => p.requiredLevel)), first);
    assert.equal(Math.max(...plants.map(p => p.requiredLevel)), 250);
    const levels = plants.map(p => p.requiredLevel);
    assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
    const lastGaps = levels.slice(-5).slice(1).map((l, i) => l - levels.slice(-5)[i]);
    assert.ok(lastGaps.every(gap => gap > 1), `${kind}: mở thưa dần ở cuối`);
  }
});

test('bảng ưu tiên đủ/duy nhất, cây quen mở sớm và các họ/biến thể được xen kẽ', () => {
  for (const kind of Object.keys(PLANT_PRIORITY)) {
    const expected = PLANT_NAMES[kind].map(([id]) => id).filter(id => !oldIds.has(id)).sort();
    assert.deepEqual([...PLANT_PRIORITY[kind]].sort(), expected);
    const families = PLANT_PRIORITY[kind].map(id => kind === 'mushroom' ? id : kind === 'flower' ? id.split('_')[0]
      : id.startsWith('ca_') ? id.split('_').slice(0, 2).join('_') : id.split('_')[0]);
    for (let i = 1; i < families.length; i++) assert.notEqual(families[i], families[i - 1], `${kind}: ${PLANT_PRIORITY[kind][i]}`);
  }
  for (const id of ['khoai_tay', 'ca_rot', 'xa_lach', 'hanh_tim', 'toi_trang', 'ot_xanh', 'dua_leo', 'lua_mi']) {
    assert.ok(getPlant(id).requiredLevel <= 10, id);
  }
  for (const [base, variant] of [['ca_rot', 'ca_rot_tim'], ['toi_trang', 'toi_den'],
    ['khoai_tay', 'khoai_vitelotte'], ['ca_chua', 'ca_chua_beefsteak_den'], ['bac_ha', 'bac_ha_socola']]) {
    assert.ok(getPlant(variant).requiredLevel > getPlant(base).requiredLevel + 30, variant);
  }
});

test('mỗi dải 50 cấp có cây nhanh ≤60 phút lẫn cây chậm; thời gian tách khỏi cấp', () => {
  for (const p of added) assert.ok(duration(p) >= (p.requiredLevel <= 30 ? 300 : 900) && duration(p) <= (p.requiredLevel <= 30 ? 3600 : 43200), p.id);
  for (let low = 1; low <= 250; low += 50) for (const kind of ['crop', 'flower']) {
    const band = added.filter(p => plantGroup(p.id) === kind && p.requiredLevel >= low && p.requiredLevel < low + 50);
    assert.ok(band.some(p => duration(p) <= 3600), `${kind} ${low}–${low + 49}: cây nhanh`);
    assert.ok(band.some(p => duration(p) >= 7200), `${kind} ${low}–${low + 49}: cây chậm`);
  }
  assert.ok(added.some(p => duration(p) === 43200));
  const sameLevel = added.filter(p => p.requiredLevel === 31);
  assert.ok(new Set(sameLevel.map(duration)).size > 1, 'cùng cấp vẫn có thời gian khác nhau');
});

test('toàn bộ cây: khóa cấp/mùa, gieo–lớn–thu, tưới, offline và round-trip không đổi luật', () => {
  for (const def of [...CROPS, ...FLOWERS]) {
    const farm = new FarmState(epoch, 1_000_000);
    const start = epoch + def.seasons[0] * SEASON_MS;
    if (!('kind' in def)) farm.setTilled(1);
    if (def.requiredLevel > 1) assert.equal(farm.plantAt(1, def.id, start).ok, false);
    farm.debugSetLevel(def.requiredLevel);
    if (!('kind' in def)) {
      const forbidden = [0, 1, 2, 3].find(s => !def.seasons.includes(s));
      if (forbidden !== undefined) {
        const before = farm.exportState();
        assert.equal(farm.plantAt(1, def.id, epoch + forbidden * SEASON_MS).ok, false);
        assert.deepEqual(farm.exportState(), before);
      }
    }
    assert.equal(farm.plantAt(1, def.id, start).ok, true, def.id);
    const duration = (def.growthSeconds ?? def.cycleSeconds) * 1000;
    assert.equal(farm.growthAt(1, start), 0);
    assert.equal(farm.growthAt(1, start + Math.floor(duration / 4)), 0.25);
    assert.equal(farm.growthAt(1, start + Math.floor(duration / 2)), 0.5);
    assert.equal(farm.harvestAt(1, start + duration - 1).ok, false);
    const restored = FarmState.importState(clone(farm.exportState()));
    assert.deepEqual(restored.exportState(), farm.exportState());
    assert.equal(restored.growthAt(1, start + duration), 1);
    const result = restored.harvestAt(1, start + duration);
    assert.equal(result.ok, true, def.id); assert.deepEqual(result.reward.resource, { ...def.reward.resource, lost: 0 });
    assert.equal(result.reward.coins, def.reward.coins); assert.equal(result.reward.xp, def.reward.xp);
    assert.equal(restored.harvestAt(1, start + duration).ok, false);
    if ('kind' in def) {
      assert.equal(restored.getTile(1).perennial.plantId, def.id);
      assert.equal(restored.harvestAt(1, start + 2 * duration).ok, true);
    } else assert.equal(restored.getTile(1).crop, null);
    assert.equal(farm.waterAt(1, start).ok, true);
    assert.ok(farm.growthAt(1, start + 1000) > 0);
  }
});

test('save v10/Farm v6 với đủ 16 cây cũ giữ nguyên cây đang lớn, ví/kho/chợ/tiến độ', () => {
  const before = read('fixtures/save_v10_before_T017.json'), copy = clone(before);
  assert.equal(SAVE_VERSION, 15);
  const loaded = migrateSave(copy, epoch + 10 * SEASON_MS);
  const expected = clone(before);
  expected.version = 15; expected.farm.guide = { step: 8, progress: [] }; expected.farm.version = 8; expected.farm.processing = []; expected.farm.wildTrees = null; expected.farm.treeStorage = [];
  expected.farm.market.che_bien = new FarmState(before.farm.epoch).exportState().market.che_bien;
  expected.farm.quests = FarmState.importState(before.farm, { now: epoch + 10 * SEASON_MS }).exportState().quests;
  assert.deepEqual(loaded, expected); assert.deepEqual(copy, before);
  const farm = FarmState.importState(loaded.farm);
  assert.deepEqual(farm.exportState(), expected.farm);
  for (const [id, tile] of Object.entries(before.farm.tiles)) {
    assert.deepEqual(farm.getTile(+id), tile);
    const def = getPlant(tile.crop?.cropId ?? tile.perennial?.plantId);
    assert.ok(def);
    if (getCrop(def.id)) assert.equal(farm.harvestAt(+id, epoch + 24 * 3600000).ok, true);
  }
});

test('thảo mộc và nấm vào kho, bán đúng quầy, nâng quầy tăng sức chứa mới và save được', () => {
  const farm = new FarmState(epoch, 10000);
  for (const resource of ['thao_moc', 'nam']) {
    farm.inventory.add(resource, 20);
    const result = farm.sellAtMarket('vuon_rau', resource, false, epoch);
    assert.equal(result.ok, true); assert.equal(farm.inventory.get(resource), 10);
  }
  farm.inventory.add('rau', 10);
  assert.equal(farm.upgradeStall('vuon_rau', epoch).ok, true);
  for (const resource of ['thao_moc', 'nam']) assert.equal(farm.inventory.capacity(resource), 150);
  assert.deepEqual(FarmState.importState(clone(farm.exportState())).exportState(), farm.exportState());
});
