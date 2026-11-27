import test from 'node:test';
import assert from 'node:assert/strict';
import { createFarmHud } from '../src/ui/farmHud.js';
import { createMarketPanel } from '../src/ui/marketPanel.js';
import { createQuestPanel } from '../src/ui/questPanel.js';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { gameNow } from '../src/core/gameTime.js';
import { QUEST_CHANGE_FREE_MS, QUEST_CHANGE_COINS } from '../src/systems/quests/data.ts';
import { STALLS } from '../src/systems/economy/data.ts';

// Count DOM writes, including assigning an unchanged property (MutationObserver
// would still see these). No WebGL or layout is simulated here.
function dom() {
  let writes = 0;
  const nodes = new Map();
  const tracked = new Set(['textContent', 'title', 'value', 'hidden', 'disabled']);
  function make(tag) {
    const classes = new Set();
    return new Proxy({ tagName: tag, children: [], textContent: '', title: '', value: 0, hidden: false, disabled: false,
      appendChild(node) { this.children.push(node); writes++; return node; },
      replaceChildren(...children) { this.children = children; writes++; },
      setAttribute() { writes++; },
      focus() {}, blur() {},
      classList: { contains: name => classes.has(name), toggle(name, on) { writes++; if (on) classes.add(name); else classes.delete(name); } },
    }, { set(target, key, value) { if (tracked.has(key)) writes++; target[key] = value; return true; } });
  }
  return {
    doc: { createElement: make, createTextNode: text => ({ textContent: text }),
      getElementById(id) { if (!nodes.has(id)) nodes.set(id, make('div')); return nodes.get(id); } },
    reset() { writes = 0; }, get writes() { return writes; },
  };
}

test('refresh HUD/Chợ/Nhiệm vụ không ghi DOM khi nội dung giữ nguyên, vẫn cập nhật tiền/kho/mùa/nhiệm vụ', () => {
  const previous = globalThis.document, env = dom(); globalThis.document = env.doc;
  try {
    const now = 1_800_000_000_000, farm = new FarmState(now, 10000), panels = { toggle() {} };
    const assets = { hasAsset: () => false, get: () => null, definition: () => null };
    const hud = createFarmHud(assets, () => {}, panels);
    const market = createMarketPanel({ getFarm: () => farm, getUnlock: () => 0, setUnlock() {}, zones: [0, 1, 2], onChange() {}, toast() {}, panels });
    const quests = createQuestPanel({ assets, getFarm: () => farm, onChange() {}, toast() {}, panels });
    const refresh = time => { hud.update(farm, time); market.update(farm, time); quests.update(farm); };
    refresh(now); env.reset(); refresh(now);
    assert.equal(env.writes, 0, 'bảng ẩn và HUD không ghi lại nội dung cũ');
    // Open both here to exercise each renderer; the real panel manager opens one.
    env.doc.getElementById('marketPanel').hidden = false; env.doc.getElementById('questPanel').hidden = false;
    refresh(now); env.reset(); refresh(now);
    assert.equal(env.writes, 0, 'bảng đang hiện cũng không ghi lại nội dung cũ');
    farm.wallet.add({ coins: 25 }); farm.inventory.add('rau', 10);
    refresh(now);
    assert.equal(env.doc.getElementById('coins').title, '10.025');
    assert.ok(env.writes > 0);
    env.reset(); refresh(now); assert.equal(env.writes, 0);
    const priorProgress = env.doc.getElementById('seasonProgress').value;
    refresh(now + 1000); assert.ok(env.doc.getElementById('seasonProgress').value > priorProgress);
    farm.debugCompleteQuests(); refresh(now + 1000);
    assert.match(env.doc.getElementById('questToggle').textContent, /●/);
    env.reset(); refresh(now + 1000); assert.equal(env.writes, 0);
  } finally {
    if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
  }
});

test('T-048 Kho: huy hiệu số lượng, giá lô trong chi tiết, giữ thẻ chọn khi cập nhật; cây vẫn đặt lại qua callback', () => {
  const previous = globalThis.document, env = dom(); globalThis.document = env.doc;
  try {
    const now = 1_800_000_000_000, farm = new FarmState(now, 10000), placed = [];
    farm.debugSetLevel(250); farm.inventory.add('rau', 7);
    farm.initializeWildTrees([{ id: 1, plantId: 'tao', dug: false }], now);
    assert.equal(farm.digWildTree(1, now).ok, true);
    const hud = createFarmHud({ hasAsset: () => false, definition: () => null }, () => {}, { toggle() {} }, index => placed.push(index));
    const $ = env.doc.getElementById;
    hud.update(farm, now);
    const before = farm.exportState(), cards = $('inventoryList').children;
    const vegetables = cards[0], tree = cards.at(-1);
    assert.equal(vegetables.children[1].textContent, 'Rau củ');
    assert.equal(vegetables.children[3].textContent, '7');
    assert.equal(tree.children.some(node => node.className === 'cardPrice'), false, 'cây đặt lại miễn phí không có nhãn giá');
    assert.equal(tree.children.at(-1).textContent, '1');
    vegetables.onclick(); vegetables.onfocus();
    assert.match($('inventoryDetail').textContent, /Số lượng 7 \/ \d+ · Giá gốc tại Chợ: 10 đổi 5 kim cương/);
    tree.onpointerenter(); assert.match($('inventoryDetail').textContent, /Táo · Cây trưởng thành · Đặt lại miễn phí/);
    tree.onpointerleave(); assert.match($('inventoryDetail').textContent, /^Rau củ/);
    tree.onclick(); assert.deepEqual(placed, [0]);
    assert.deepEqual(farm.exportState(), before, 'đọc chi tiết/chọn thẻ chỉ trình bày, callback giữ đường đặt cây cũ');
    farm.inventory.add('rau', 1); hud.update(farm, now);
    assert.match($('inventoryDetail').textContent, /Số lượng 8/);
  } finally { globalThis.document = previous; }
});

test('T-031 bảng nhiệm vụ: nút Đổi miễn phí/mất xu, thiếu tiền, hết chờ và nhận thưởng qua handler thật', () => {
  const previous = globalThis.document, env = dom(), realNow = Date.now;
  let clock = 1_800_000_000_000; Date.now = () => clock; globalThis.document = env.doc;
  try {
    const farm = new FarmState(gameNow(), 100), notices = [];
    const $ = env.doc.getElementById;
    const panels = { open: id => { $(id).hidden = false; }, close() {} };
    let panel;
    panel = createQuestPanel({ assets: { definition: () => null }, getFarm: () => farm, panels,
      onChange: () => panel.update(farm), toast: message => notices.push(message) });
    panel.toggle(true);
    const sections = $('questList').children.slice();
    const [claim, change] = sections[0].children.filter(node => node.tagName === 'button');
    const secondChange = sections[1].children.filter(node => node.tagName === 'button')[1];
    assert.equal(change.className, claim.className);
    assert.equal(change.className, 'primary');
    assert.match(change.textContent, /Miễn phí/); assert.equal(change.disabled, false);
    assert.equal(claim.disabled, true);
    const oldId = farm.questList()[0].id;
    change.onclick();
    assert.ok(farm.questList()[0].id !== oldId); assert.equal(farm.wallet.get('coins'), 100);
    assert.match(notices.at(-1), /Miễn phí/);
    assert.match(secondChange.textContent, new RegExp(`${QUEST_CHANGE_COINS} xu`));
    secondChange.onclick(); assert.equal(farm.wallet.get('coins'), 100 - QUEST_CHANGE_COINS);
    assert.match(notices.at(-1), new RegExp(`−${QUEST_CHANGE_COINS} xu`));
    farm.wallet.spend({ coins: farm.wallet.get('coins') }); panel.update(farm);
    assert.equal(change.disabled, true);
    clock += QUEST_CHANGE_FREE_MS; panel.update(farm);
    assert.equal(change.disabled, false); assert.match(change.textContent, /Miễn phí/);
    change.onclick(); assert.equal(farm.wallet.get('coins'), 0);
    farm.debugCompleteQuests(); panel.update(farm);
    assert.equal(claim.disabled, false);
    assert.equal(change.disabled, true);
    assert.equal(change.textContent, 'Nhận thưởng trước');
    const completed = farm.exportState();
    change.onclick(); assert.deepEqual(farm.exportState(), completed, 'handler cũng giữ phần thưởng dù bị gọi khi nút khóa');
    const earnedId = farm.questList()[0].id;
    claim.onclick();
    assert.ok(farm.wallet.get('medals') > 0); assert.ok(farm.questList()[0].id !== earnedId);
    assert.equal(claim.disabled, true);
    assert.deepEqual($('questList').children, sections, 'giữ các node khi đổi/nhận');
  } finally { Date.now = realNow; globalThis.document = previous; }
});

test('T-031 Chợ: Đồng cỏ ghi Sắp có và khóa giao dịch/nâng cấp, quầy rau vẫn bán được', () => {
  const previous = globalThis.document, env = dom(); globalThis.document = env.doc;
  try {
    const now = gameNow(), farm = new FarmState(now, 100000);
    farm.inventory.add('sua', 100); farm.inventory.add('long_vu', 100); farm.inventory.add('rau', 100);
    const $ = env.doc.getElementById;
    $('marketPanel').hidden = false;
    const panel = createMarketPanel({ getFarm: () => farm, getUnlock: () => 0, setUnlock() {}, zones: [0, 1, 2],
      onChange() {}, toast() {}, panels: {} });
    panel.update(farm, now);
    const sections = $('marketList').children;
    assert.ok(sections.every(section => !/Đồng cỏ|Thành phẩm/.test(section.children[0].textContent)));
    const vegetables = sections[STALLS.findIndex(stall => stall.id === 'vuon_rau')];
    assert.equal(vegetables.children.find(node => node.className === 'marketOffer').children[1].disabled, false);
  } finally { globalThis.document = previous; }
});

test('sổ tay: nhắc mở Nhiệm vụ, thanh tiến độ và biểu tượng thưởng cập nhật', () => {
  const previous = globalThis.document, env = dom(); globalThis.document = env.doc;
  try {
    const farm = new FarmState(1_800_000_000_000), $ = env.doc.getElementById;
    $('questPanel').hidden = true;
    const panels = { open: id => { $(id).hidden = false; }, close() {} };
    const panel = createQuestPanel({ assets: { definition: () => null }, getFarm: () => farm, panels, onChange() {}, toast() {} });
    panel.update(farm);
    assert.equal($('guideProgressBar').max, 4);
    assert.equal($('guideProgressBar').value, 0);
    assert.match($('guideReward').children[1].src, /cur_coins\.png$/);
    $('guideHintText').onclick();
    assert.equal($('questPanel').hidden, false);
    for (let id = 0; id < 4; id++) farm.recordGuide({ type: 'plant', item: 'cai_ngot', id });
    panel.update(farm);
    assert.equal($('guideProgressBar').value, 4);
    assert.match($('guideHintPc').textContent, /Nhấn J \(hoặc chạm vào đây\)/);
  } finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
});
