import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSeedPicker, normalizePlantName } from '../src/ui/seedPicker.js';
import { createPlantAssets } from '../src/core/plantAssets.js';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { getPlant } from '../src/systems/farming/data.ts';
import { RESOURCES } from '../src/ui/farmHud.js';
import { resourceIcon } from '../src/ui/assetIcons.js';

const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8'));
const epoch = 1800000000000;
function dom() {
  const nodes = new Map(), doc = {};
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.attributes = {}; this.value = ''; this.hidden = false; this.disabled = false; this.classes = new Set();
      this.classList = { toggle: (name, on) => { if (on) this.classes.add(name); else this.classes.delete(name); } }; }
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() { doc.activeElement?.onblur?.(); doc.activeElement = this; this.onfocus?.(); }
    blur() { if (doc.activeElement === this) { doc.activeElement = null; this.onblur?.(); } }
  }
  doc.createElement = tag => new Node(tag); doc.createTextNode = text => ({ textContent: text });
  doc.getElementById = id => { if (!nodes.has(id)) nodes.set(id, new Node('div')); return nodes.get(id); };
  return doc;
}
function setup(run) {
  const previous = globalThis.document, doc = dom(); globalThis.document = doc;
  try {
    const assets = createPlantAssets(read('plant_models.json'), read('plant_models_full.json'), assert.fail, assert.fail);
    const ensured = []; assets.ensure = id => { ensured.push(id); return Promise.resolve(null); };
    let closed = 0, toggled = '', selected = '';
    const picker = createSeedPicker(assets, id => { selected = id; }, {
      close() { closed++; }, toggle(id) { toggled = id; },
    });
    const farm = new FarmState(epoch, 1000000);
    const $ = id => doc.getElementById(id);
    const visible = () => $('seedGrid').children.filter(node => !node.hidden);
    const tab = name => $('seedTabs').children.find(node => node.textContent === name).onclick();
    const search = value => { $('seedSearch').value = value; $('seedSearch').oninput(); };
    const card = name => $('seedGrid').children.find(node => node.children[1].children[0].textContent?.replace('★ ', '') === name);
    run({ doc, $, picker, farm, ensured, visible, tab, search, card,
      state: () => ({ closed, toggled, selected }) });
  } finally {
    if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
  }
}

test('bảng chung: 203 icon lazy (17 cây lâu năm), đủ nhóm, khóa/cấp/giá/thời gian/mùa và không tải GLB khi lọc', () => setup(env => {
  const { $, picker, farm, ensured, visible, tab, search, card } = env;
  picker.update(farm, 0, new Set(['cai_ngot']));
  assert.equal(visible().length, 203); assert.deepEqual(ensured, []);
  assert.equal(picker.selectedSeed(), 'cai_ngot');
  for (const button of visible()) {
    assert.equal(button.children[0].loading, 'lazy');
    assert.equal(button.children[0].decoding, 'async');
    assert.ok(button.children[1].children[1].children.length);
    assert.equal(button.children[1].children.length, 2);
    button.onpointerenter();
    assert.match($('seedDetail').textContent, /Mùa/);
    button.onpointerleave();
  }
  assert.equal(card('Cải ngọt').attributes['aria-disabled'], 'false');
  assert.match(card('Cải ngọt').children[2].textContent, /★/);
  assert.equal(card('Bạc hà').attributes['aria-disabled'], 'true');
  assert.equal(card('Bạc hà').children[2].textContent, '🔒 25');
  card('Bạc hà').focus(); assert.match($('seedDetail').textContent, /Cần cấp 25/); card('Bạc hà').blur();
  for (const [label, count] of [['Rau củ', 103], ['Hoa', 59], ['Thảo mộc', 16], ['Nấm', 8], ['Cây ăn quả', 17]]) {
    tab(label); assert.equal(visible().length, count);
    assert.equal($('seedCount').textContent, `${count} giống`);
  }
  assert.equal($('seedTabs').children.find(n => n.textContent === 'Vật nuôi').hidden, true);
  for (const label of ['Tất cả', 'Rau củ', 'Hoa', 'Thảo mộc', 'Nấm', 'Cây ăn quả']) assert.equal($('seedTabs').children.find(n => n.textContent === label).hidden, false);
  tab('Tất cả'); search('cA cHuA'); assert.ok(visible().length > 1);
  search('NAM THONG DO'); assert.equal(visible().length, 1);
  assert.equal(visible()[0], card('Nấm thông đỏ'));
  search('khong co giong nay'); assert.equal(visible().length, 0); assert.equal($('seedEmpty').hidden, false);
  search(''); assert.equal(visible().length, 203); assert.equal($('seedEmpty').hidden, true);
  assert.deepEqual(ensured, []); // Includes all icons, tabs and searches.
}));

test('T-026/T-048 nhãn vai nằm trong dải chi tiết, giá khớp cân bằng và giữ node khi lọc', () => setup(env => {
  const { $, picker, farm, card, search } = env;
  picker.update(farm, 0, new Set());
  const nodes = $('seedGrid').children.slice();
  for (const [id, role] of [
    ['cai_ngot', 'Tiết kiệm'], ['cu_cai', 'Lời'], ['khoai_tay', 'Nhiều XP'],
    ['dau_xanh', 'Lời'], ['ca_rot', 'Tiết kiệm'], ['dau_tay', 'Lời'], ['hanh_tim', 'Tiết kiệm'],
    ['cuc_suong', 'Tiết kiệm'], ['hoa_chuong', 'Lời'], ['cuc', 'Nhiều XP'],
  ]) {
    const def = getPlant(id), body = card(def.name).children[1];
    assert.equal(body.children.length, 2);
    card(def.name).onpointerenter();
    assert.ok($('seedDetail').textContent.includes(` · ${role}`), id);
    card(def.name).onpointerleave();
    assert.equal(body.children[1].children[0].textContent, `${def.seedCost} `);
  }
  card('Lúa nếp thơm').onpointerenter();
  assert.match($('seedDetail').textContent, /8 phút · Cần cuốc đất/);
  assert.match($('seedDetail').textContent, /Nhiều XP/);
  card('Lúa nếp thơm').onpointerleave();
  card(getPlant('ca_rot').name).onpointerenter();
  assert.match($('seedDetail').textContent, /Nhiều xu/);
  card(getPlant('ca_rot').name).onpointerleave();
  search('cai'); search(''); picker.update(farm, 2, new Set(['cai_ngot']));
  assert.deepEqual($('seedGrid').children, nodes);
  card('Cải ngọt').focus(); assert.match($('seedDetail').textContent, /Tiết kiệm/);
}));

test('T-027 tab 17 cây: cấp/giá/mùa/thưởng đúng, mua trái mùa và chỉ tải cây đã chọn', () => setup(env => {
  const { $, picker, farm, ensured, visible, tab, card, state } = env;
  const trees = Object.entries(read('plant_models_full.json').plants).filter(([, p]) => p.kind === 'tree')
    .sort(([a], [b]) => getPlant(a).requiredLevel - getPlant(b).requiredLevel);
  assert.equal(trees.length, 17);
  picker.update(farm, 3, new Set()); tab('Cây ăn quả');
  assert.equal(visible().length, 17);
  assert.equal(card('Táo').attributes['aria-disabled'], 'true');
  card('Táo').onclick(); assert.deepEqual(ensured, []);
  const nodes = $('seedGrid').children.slice();
  for (const [id] of trees) {
    const def = getPlant(id);
    farm.debugSetLevel(def.requiredLevel); picker.update(farm, 3, new Set());
    const button = card(def.name), body = button.children[1];
    assert.equal(button.attributes['aria-disabled'], 'false');
    assert.equal(button.classes.has('outOfSeason'), false);
    assert.equal(button.children[0].src, `assets/icons/seed_${id}.png`);
    assert.equal(body.children[1].children[0].textContent, `${def.seedCost} `);
    button.focus();
    assert.ok($('seedDetail').textContent.includes(`Vụ từ mùa kế tiếp · ${def.reward.coins} xu · ${def.reward.xp} XP/vụ`));
    assert.ok($('seedDetail').textContent.includes(`Mùa: ${def.seasons.map(s => ['Xuân', 'Hạ', 'Thu', 'Đông'][s]).join(', ')}`));
    button.onclick();
    assert.equal(picker.selectedSeed(), id); assert.equal(ensured.at(-1), id);
  }
  assert.equal(ensured.length, 17); assert.equal(state().closed, 17);
  assert.deepEqual($('seedGrid').children, nodes);
}));

test('đủ cấp chọn từng nhóm mới tải đúng cây/đóng bảng; trái mùa mờ; lọc/refresh giữ node và lựa chọn', () => setup(env => {
  const { $, picker, farm, ensured, tab, search, card, state } = env;
  farm.debugSetLevel(1000); picker.update(farm, 1, new Set());
  const allNodes = $('seedGrid').children.slice();
  const canGrow = ['Bí acorn', 'Anh túc', 'Bạc hà', 'Nấm cây dương'];
  for (const name of canGrow) {
    const def = getPlant(Object.entries(read('plant_models_full.json').plants).find(([, p]) => p.name === name)[0]);
    picker.update(farm, def.seasons[0], new Set());
    card(name).onclick(); assert.equal(picker.selectedSeed(), def.id);
    assert.equal(state().selected, def.id); assert.equal(ensured.at(-1), def.id);
  }
  assert.equal(state().closed, 4); assert.equal(ensured.length, 4);
  tab('Hoa'); search('tulip'); assert.equal(picker.selectedSeed(), 'nam_cay_duong');
  picker.update(farm, 1, new Set());
  const mushroom = card('Nấm cây dương');
  assert.equal(mushroom.attributes['aria-disabled'], 'true'); assert.ok(mushroom.classes.has('outOfSeason'));
  tab('Tất cả'); search(''); mushroom.focus(); assert.match($('seedDetail').textContent, /Trái mùa/);
  assert.equal(mushroom.children[2].textContent, '');
  mushroom.onclick(); assert.equal(ensured.length, 4); assert.equal(state().closed, 4);
  assert.deepEqual($('seedGrid').children, allNodes, 'filter và mùa không dựng lại thẻ/icon');
  $('seedToggle').onclick(); assert.equal(state().toggled, 'seedPanel');
}));

test('tìm không dấu/đ/hoa thường và icon tài nguyên mới có file thật', () => {
  assert.equal(normalizePlantName('  NẤM THÔNG ĐỎ '), 'nam thong do');
  assert.equal(normalizePlantName('Bạc hà sô-cô-la'), 'bac ha so-co-la');
  for (const key of ['thao_moc', 'nam']) {
    assert.ok(RESOURCES[key]);
    const icon = resourceIcon(key, RESOURCES[key]);
    assert.equal(readFileSync(new URL(`../public/${icon.src}`, import.meta.url)).toString('ascii', 1, 4), 'PNG');
  }
});

test('T-048: rê/focus và mũi tên đổi chi tiết; rời thẻ trở về giống chọn, khóa không mua', () => setup(env => {
  const { $, picker, farm, card, ensured, search, visible } = env;
  picker.update(farm, 0, new Set());
  const initial = $('seedDetail').textContent, locked = card('Bạc hà');
  locked.onpointerenter(); assert.match($('seedDetail').textContent, /Bạc hà.*Cần cấp 25/);
  locked.onpointerleave(); assert.equal($('seedDetail').textContent, initial);
  locked.onclick(); assert.equal(env.doc.activeElement, locked, 'tap thẻ khóa chủ động focus để đọc chi tiết'); assert.deepEqual(ensured, []);
  assert.equal(picker.selectedSeed(), 'cai_ngot');
  assert.match($('seedDetail').textContent, /Bạc hà/);
  locked.blur(); assert.equal($('seedDetail').textContent, initial);
  const cards = visible(); cards.forEach((button, index) => { button.offsetTop = Math.floor(index / 3) * 120; });
  const arrow = (button, key) => button.onkeydown({ key, preventDefault() {} });
  cards[0].focus(); arrow(cards[0], 'ArrowDown'); assert.equal(env.doc.activeElement, cards[3]);
  assert.ok($('seedDetail').textContent.startsWith(cards[3].children[1].children[0].textContent));
  arrow(cards[3], 'ArrowRight'); assert.equal(env.doc.activeElement, cards[4]);
  arrow(cards[4], 'Home'); assert.equal(env.doc.activeElement, cards[0]);
  arrow(cards[0], 'End'); assert.equal(env.doc.activeElement, cards.at(-1));
  search('Bạc hà');
  visible()[0].focus(); arrow(visible()[0], 'ArrowRight');
  assert.ok(visible().includes(env.doc.activeElement), 'mũi tên bỏ qua thẻ bị lọc');
  assert.deepEqual(ensured, [], 'focus/rê/điều hướng không tải mô hình');
}));
