import { CROPS, TREES, FLOWERS } from '../systems/farming/data.ts';
import { plantGroup, plantTrait } from '../systems/farming/catalogFull.ts';
import { itemsWithAssets } from '../systems/farming/availability.ts';
import { FEATURES } from '../systems/features.ts';
import { ANIMALS } from '../systems/animals/data.ts';
import { iconText, currencyIcon } from './assetIcons.js';
import { setDomValue } from './dom.js';
import { createCardDetails } from './cardDetails.js';

const SEASONS = ['Xuân', 'Hạ', 'Thu', 'Đông'];
const GROUPS = [['all', 'Tất cả'], ['crop', 'Rau củ'], ['flower', 'Hoa'], ['herb', 'Thảo mộc'],
  ['mushroom', 'Nấm'], ['tree', 'Cây ăn quả'], ['animal', 'Vật nuôi']];
export const normalizePlantName = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const durationLabel = seconds => seconds >= 3600
  ? `${+(seconds / 3600).toFixed(1)} giờ` : `${+(seconds / 60).toFixed(1)} phút`;

// Built once; filtering toggles existing cards so typing/season refreshes don't
// recreate 203 images or reset the scroll position. Uses the shared seedPanel.
export function createSeedPicker(assets, onSelect, panels) {
  const $ = id => document.getElementById(id);
  const rows = [], tabs = [];
  const details = createCardDetails($('seedDetail'));
  let selected = '', group = 'all', search = '', signature = '';
  const definitions = [...CROPS, ...FLOWERS, ...TREES, ...(FEATURES.animals ? ANIMALS : [])];
  function select(id) {
    selected = id;
    for (const row of rows) {
      row.button.classList.toggle('on', row.def.id === id);
      row.button.setAttribute('aria-pressed', String(row.def.id === id));
    }
    details.select(rows.find(row => row.def.id === id)?.button);
    const def = definitions.find(plant => plant.id === id), asset = assets.definition(id);
    iconText($('seedToggle'), def && asset
      ? [{ src: `assets/${asset.icon}`, alt: def.name }, ` ${def.name}`] : ['Chưa có giống phù hợp']);
  }
  function filter() {
    let count = 0;
    for (const row of rows) {
      const hidden = (group !== 'all' && row.group !== group) || !row.search.includes(search);
      setDomValue(row.button, 'hidden', hidden);
      if (!hidden) count++;
    }
    for (const tab of tabs) {
      const active = group === tab.group;
      tab.button.setAttribute('aria-pressed', String(active));
      tab.button.classList.toggle('on', active);
    }
    setDomValue($('seedCount'), 'textContent', `${count} giống`);
    setDomValue($('seedEmpty'), 'hidden', count !== 0);
    details.refresh();
  }
  for (const [key, label] of GROUPS) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.onclick = () => { group = key; filter(); };
    $('seedTabs').appendChild(button); tabs.push({ group: key, button });
  }
  $('seedSearch').oninput = () => { search = normalizePlantName($('seedSearch').value); filter(); };
  const assetIds = assets.assetIds?.() ?? definitions.filter(def => assets.hasAsset(def.id)).map(def => def.id);
  for (const def of itemsWithAssets(definitions, assetIds)) {
    const asset = assets.definition(def.id), button = document.createElement('button'); button.type = 'button';
    button.className = 'seedCard';
    const image = document.createElement('img');
    image.className = 'assetIcon'; image.src = `assets/${asset.icon}`; image.alt = '';
    image.width = image.height = 40; image.loading = 'lazy'; image.decoding = 'async';
    const body = document.createElement('span'); body.className = 'seedDetails';
    const name = document.createElement('strong');
    name.className = 'cardName'; name.textContent = def.name;
    const price = document.createElement('span');
    iconText(price, [`${def.seedCost ?? def.cost} `, currencyIcon('coins', 'xu')]);
    let timing = 'food' in def ? `${durationLabel(def.cycleSeconds)}/lứa · Cho ăn`
      : def.kind === 'tree' ? `Vụ từ mùa kế tiếp · ${def.reward.coins} xu · ${def.reward.xp} XP/vụ` : `${durationLabel(def.growthSeconds ?? def.cycleSeconds)} · ${def.kind === 'flower' ? 'Tưới tăng xu' : 'Cần cuốc đất'}`;
    const trait = plantTrait(def.id);
    if (trait) timing += ` · ${trait.label}`;
    if (plantGroup(def.id) === 'crop') {
      const seconds = def.growthSeconds;
      const role = seconds <= 600 ? 'Nhiều XP' : seconds >= 1800 ? 'Nhiều xu' : '';
      if (role && role !== trait?.label) timing += ` · ${role}`;
    }
    const seasons = def.seasons ? `Mùa: ${def.seasons.map(s => SEASONS[s]).join(', ')}` : 'Nuôi quanh năm';
    const status = document.createElement('span');
    price.className = 'cardPrice'; status.className = 'cardBadges';
    for (const node of [name, price]) body.appendChild(node);
    button.appendChild(image); button.appendChild(body); button.appendChild(status);
    button.onclick = () => {
      // Safari does not always focus a tapped button automatically.
      if (row.unavailable) { button.focus(); return; }
      select(def.id); void assets.ensure(def.id);
      onSelect(def.id); panels.close();
    };
    const row = { def, button, status, unavailable: false, reason: '', needed: false,
      group: 'food' in def ? 'animal' : def.kind === 'tree' ? 'tree' : plantGroup(def.id), search: normalizePlantName(def.name) };
    details.add(button, () => `${def.name} · ${def.seedCost ?? def.cost} xu · Cấp ${def.requiredLevel} · ${timing} · ${seasons}${row.reason ? ` · ${row.reason}` : ''}${row.needed ? ' · ★ Nhiệm vụ đang cần' : ''}`);
    rows.push(row); $('seedGrid').appendChild(button);
  }
  $('seedToggle').onclick = () => panels.toggle('seedPanel');
  // Only expose groups with actual model-backed cards (trees/animals may have
  // gameplay definitions before their models are supplied).
  for (const tab of tabs) tab.button.hidden = tab.group !== 'all' && !rows.some(row => row.group === tab.group);
  return {
    selectedSeed: () => selected,
    update(farm, currentSeason, questItems) {
      const next = `${farm.level}:${currentSeason}:${[...questItems].sort().join(',')}`;
      if (signature === next) return;
      for (const row of rows) {
        const locked = row.def.requiredLevel > farm.level;
        // Flowers/trees retain their existing purchase/cycle rules in every season.
        const offSeason = !('kind' in row.def) && !!row.def.seasons && !row.def.seasons.includes(currentSeason);
        row.unavailable = locked || offSeason;
        row.button.setAttribute('aria-disabled', String(row.unavailable));
        row.button.classList.toggle('outOfSeason', !!offSeason);
        row.needed = questItems.has(row.def.id);
        row.reason = locked ? `Cần cấp ${row.def.requiredLevel}` : offSeason ? 'Trái mùa' : '';
        setDomValue(row.status, 'textContent', `${locked ? `🔒 ${row.def.requiredLevel}` : ''}${row.needed ? ' ★' : ''}`.trim());
        row.button.setAttribute('aria-label', `${row.def.name}${row.reason ? ` · ${row.reason}` : ''}`);
      }
      // Filtering and level changes preserve the selected type, even if its card
      // is hidden; gameplay still checks its level/season on each sow action.
      if (!selected) select(rows.find(row => !row.unavailable)?.def.id ?? '');
      filter(); signature = next;
    },
  };
}
