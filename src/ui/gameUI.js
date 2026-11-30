import { FEATURES, isBuyable } from '../systems/features.ts';
import { keyLabel } from '../input/bindings.ts';
import { SPRINKLER_COST } from '../systems/quests/data.ts';
import { getDecor, decorRefund } from '../systems/decor/data.ts';
import { canBuyDecor } from '../systems/decor/decor.ts';
import { setDomValue } from './dom.js';
import { getBuilding } from '../systems/buildings/data.ts';
import { getProcessingBuilding } from '../systems/processing/data.ts';
import { FUEL_STATION } from '../systems/tractor/data.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { iconText, currencyIcon } from './assetIcons.js';
import { createCardDetails } from './cardDetails.js';

/** Presentation of existing controls. No gameplay or persistence rules live here. */
export function createGameUI(panels, input = null) {
  const $ = id => document.getElementById(id);
  const key = (action, fallback) => keyLabel(input ? input.keysOf(action)[0] : fallback);
  let selectedTool = 1;
  $('settingsToggle').onclick = () => panels.toggle('settingsPanel');
  $('hintClose').onclick = () => { $('keyHint').hidden = true; };
  $('itemToggle').onclick = () => panels.toggle('itemPanel');
  $('helpToggle').onclick = () => panels.toggle('helpPanel');
  $('settingsHelp').onclick = () => panels.open('helpPanel');
  const tabs = [...document.querySelectorAll('[data-tab]')];
  function selectTab(button) {
    for (const tab of tabs) {
      const active = tab === button;
      tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
      $(tab.dataset.tab).hidden = !active;
    }
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => selectTab(tab);
    tab.onkeydown = event => {
      let next;
      if (event.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      if (event.key === 'ArrowLeft') next = tabs[(i + tabs.length - 1) % tabs.length];
      if (event.key === 'Home') next = tabs[0];
      if (event.key === 'End') next = tabs[tabs.length - 1];
      if (next) { event.preventDefault(); selectTab(next); next.focus(); }
    };
  });
  const names = {
    0: 'Tay không · nhấp / chạm đất để đi',
    1: 'Cuốc đất', 2: 'Tưới nước', 3: 'Gieo hạt · chọn giống', 4: 'Thu hoạch / trả ô trống về cỏ',
    get 5() { return `Đào đất · giữ ${key('useToolHold', 'KeyE')}`; },
    get 6() { return `Đắp đất · giữ ${key('useToolHold', 'KeyE')}`; },
    get 7() { return `San phẳng · giữ ${key('useToolHold', 'KeyE')}`; }, 8: 'Đổ nước',
    9: 'Sơn nền',
    get 10() { const item = itemButtons.get($('itemSel').value)?.item; return item ? `Đặt ${item.name} · nhấp ô (hoặc giữ ${key('useToolHold', 'KeyE')} trước mặt) · ${key('rotate', 'KeyR')} xoay · ${key('pause', 'Escape')} hủy` : 'Đặt đồ · chọn món trong bảng'; },
    11: 'Dỡ bỏ', 12: 'Cho vật nuôi ăn', 13: `Vòi tưới · ${SPRINKLER_COST} huy chương · vùng 3×3`,
    get 14() { return `Di chuyển · chọn trang trí / nội thất đã mua · ${key('pause', 'Escape')} hủy`; },
  };
  const sprinkler = document.querySelector('#tools button[data-t="13"]');
  sprinkler.title = `Đặt vòi tưới · ${SPRINKLER_COST} huy chương · giữ ướt 3×3 cả khi offline · X dỡ`;
  $('sprinklerCost').textContent = String(SPRINKLER_COST);
  const itemButtons = new Map();
  const itemDetails = createCardDetails($('itemDetail'));
  const itemTabs = new Map();
  const itemGroup = item => item.kind === 'furniture' ? 'furniture' : ['decor', 'fence'].includes(item.kind) ? 'decor' : 'building';
  let itemGroupSelected = 'building';
  function selectItemGroup(group) {
    itemGroupSelected = group;
    for (const [key, tab] of itemTabs) {
      const active = key === group;
      tab.classList.toggle('on', active); tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
    }
    for (const { item, button, option } of itemButtons.values()) {
      button.hidden = option.hidden = itemGroup(item) !== group;
    }
    $('itemGrid').setAttribute('aria-labelledby', `itemTab-${group}`);
    itemDetails.refresh();
  }
  const ITEM_GLYPHS = { bld_gieng_1x1: '🪣' };
  const itemIcons = new Set(['bld_coi_xay_gio_2x2', 'bld_silo_2x1', 'bld_mang_an_1x1', 'bld_tru_dich_chuyen_1x1', 'bld_tram_xang_1x1']);
  return {
    refreshKeyHints() {
      $('toolName').textContent = names[selectedTool];
      sprinkler.title = `Đặt vòi tưới · ${SPRINKLER_COST} huy chương · giữ ướt 3×3 cả khi offline · ${key('hotbar11', 'KeyX')} dỡ`;
    },
    selectTool(tool, openPicker = false) {
      selectedTool = tool;
      $('toolName').textContent = names[tool];
      $('seedToggle').hidden = tool !== 3; $('itemToggle').hidden = tool !== 10;
      // T-063: chọn nền / cỡ cọ ngay trên thanh công cụ khi cầm Sơn; đất còn lại khi Đào/Đắp/San.
      $('paintControls').hidden = tool !== 9; $('soilInfo').hidden = tool < 5 || tool > 7;
      for (const button of document.querySelectorAll('#tools button[data-t]')) {
        const active = +button.dataset.t === tool;
        button.classList.toggle('on', active); button.setAttribute('aria-pressed', String(active));
      }
      if (tool === 3 && openPicker) panels.open('seedPanel');
      else if (tool === 10 && openPicker) panels.open('itemPanel');
      else if (panels.current === 'seedPanel' || panels.current === 'itemPanel') panels.close(false);
    },
    buildItems(items) {
      const groups = [['building', 'Công trình'], ...(FEATURES.decor ? [['decor', 'Trang trí'], ['furniture', 'Nội thất']] : [])];
      groups.forEach(([key, label], index) => {
        const tab = document.createElement('button'); tab.id = `itemTab-${key}`;
        tab.textContent = label; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', 'itemGrid');
        tab.onclick = () => selectItemGroup(key);
        tab.onkeydown = event => {
          const next = event.key === 'ArrowRight' ? (index + 1) % groups.length : event.key === 'ArrowLeft' ? (index + groups.length - 1) % groups.length : event.key === 'Home' ? 0 : event.key === 'End' ? groups.length - 1 : null;
          if (next === null) return;
          event.preventDefault(); selectItemGroup(groups[next][0]); itemTabs.get(groups[next][0]).focus();
        };
        itemTabs.set(key, tab); $('itemTabs').appendChild(tab);
      });
      // These local icons exist in the current asset set; older sets fall back to a glyph.
      for (const item of items.filter(item => isBuyable(item.kind, item.id))) {
        const option = [...$('itemSel').options].find(option => option.value === item.id);
        if (!option) continue;
        const button = document.createElement('button'); button.className = 'itemCard';
        const path = item.icon || (itemIcons.has(item.id) ? `icons/${item.id}.png` : null);
        const fallback = () => {
          const glyph = document.createElement('span'); glyph.className = 'itemEmoji';
          // PLACEHOLDER tới khi có icon Blender; Giếng không dùng chung hình nhà với Nhà gỗ.
          glyph.textContent = ITEM_GLYPHS[item.id] ?? (item.kind === 'building' ? '🏡' : '🪵'); return glyph;
        };
        const icon = path ? document.createElement('img') : fallback();
        if (path) {
          icon.className = 'assetIcon'; icon.src = `assets/${path}`; icon.alt = '';
          icon.loading = 'lazy'; icon.decoding = 'async';
          icon.onerror = () => icon.replaceWith(fallback());
        }
        const def = getDecor(item.id) ?? getBuilding(item.id) ?? getProcessingBuilding(item.id)
          ?? (item.id === FUEL_STATION.id ? FUEL_STATION : item.id === TELEPORT_POST.id ? TELEPORT_POST : null);
        const label = document.createElement('strong'); label.className = 'cardName'; label.textContent = item.name;
        const price = document.createElement('span'); price.className = 'cardPrice';
        iconText(price, Object.entries(def?.cost ?? { coins: 0 }).flatMap(([currency, value]) =>
          [currencyIcon(currency, currency === 'coins' ? 'xu' : 'kim cương'), ` ${value} `]));
        const badge = document.createElement('span'); badge.className = 'cardBadges';
        const details = document.createElement('span'); details.className = 'seedDetails'; details.append(label, price);
        button.append(icon, details, badge);
        const row = { item, button, option, badge, def, reason: '', unavailable: false };
        itemDetails.add(button, () => `${option.textContent} · ${option.title || (item.blocking ? 'Chặn đường' : 'Đi xuyên được')}${row.reason ? ` · ${row.reason}` : ''}`);
        button.onclick = () => {
          if (row.unavailable) { button.focus(); return; }
          $('itemSel').value = item.id; $('itemSel').dispatchEvent(new Event('change'));
          panels.close();
        };
        itemButtons.set(item.id, row); $('itemGrid').appendChild(button);
      }
      selectItemGroup(itemGroupSelected);
    },
    updateItems(farm) {
      const feed = document.querySelector('#tools button[data-t="12"]');
      if (feed) {
        setDomValue(feed, 'disabled', !farm.canFeed);
        setDomValue(feed, 'title', farm.canFeed ? `Cho vật nuôi ăn · ${key('feed', 'KeyF')}` : 'Sắp có · chờ mô hình vật nuôi');
        const label = feed.querySelector('small');
        if (label) setDomValue(label, 'textContent', farm.canFeed ? 'Cho ăn' : 'Sắp có');
      }
      for (const row of itemButtons.values()) {
        const { item, button, option, badge, def: definition } = row;
        const reason = farm.featureReason(item.id);
        const def = getDecor(item.id);
        const check = def ? canBuyDecor(farm, item.id) : true;
        row.reason = reason || (def ? item.modelAvailable === false ? 'Chưa có mô hình' : check !== true ? check : `Bán lại: ${decorRefund(item.id)} xu` : '');
        row.unavailable = !!reason || !!def && (item.modelAvailable === false || check !== true);
        button.setAttribute('aria-disabled', String(row.unavailable));
        button.setAttribute('aria-label', `${item.name}${row.reason ? ` · ${row.reason}` : ''}`);
        setDomValue(option, 'disabled', row.unavailable);
        setDomValue(badge, 'textContent', definition?.requiredLevel > farm.level ? `🔒 ${definition.requiredLevel}` : '');
      }
      itemDetails.refresh();
    },
    selectItem() {
      for (const [id, { button }] of itemButtons) {
        button.classList.toggle('on', $('itemSel').value === id);
        button.setAttribute('aria-pressed', String($('itemSel').value === id));
      }
      const selected = itemButtons.get($('itemSel').value);
      itemDetails.select(selected?.button);
      if (selected) selectItemGroup(itemGroup(selected.item));
      const label = $('itemSel').selectedOptions[0]?.textContent ?? 'Chọn đồ đặt';
      $('itemToggle').textContent = label.split(' (')[0];
      if (selectedTool === 10) $('toolName').textContent = names[10];
    },
  };
}
