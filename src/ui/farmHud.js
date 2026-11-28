import { getPlant } from '../systems/farming/data.ts';
import { PRODUCTS } from '../systems/processing/data.ts';
import { FEATURES } from '../systems/features.ts';
import { resourceIcon, iconText, currencyIcon } from './assetIcons.js';
import { setDomValue } from './dom.js';
import { createSeedPicker } from './seedPicker.js';
import { seasonAt } from '../systems/progression/season.ts';
import { MAX_LEVEL, xpForLevel, progressInLevel } from '../systems/progression/levels.ts';
import { STALLS } from '../systems/economy/data.ts';
import { createCardDetails } from './cardDetails.js';
import { audio } from '../audio/AudioManager.js';
import { SFX } from '../audio/sfxKeys.ts';

const SEASONS = ['🌱 Xuân', '☀️ Hạ', '🍂 Thu', '❄️ Đông'];
const RESOURCE_OFFERS = new Map(STALLS.flatMap(stall => stall.offers).map(offer => [offer.resource, offer]));
export const RESOURCES = { rau: 'Rau củ', ngu_coc: 'Ngũ cốc', ca_chua: 'Cà chua', dau: 'Đậu', hat: 'Hạt', mang: 'Măng', qua_mong: 'Quả mọng', trai_cay: 'Trái cây', hoa: 'Hoa cắt cành', thao_moc: 'Thảo mộc', nam: 'Nấm', trung: 'Trứng', sua: 'Sữa', len: 'Len', long_vu: 'Lông vũ', ...Object.fromEntries(Object.entries(PRODUCTS).map(([id, p]) => [id, p.name])) };

const ANIMAL_RESOURCES = new Set(['trung', 'sua', 'len', 'long_vu']);
/** T-095: tài nguyên của tính năng đang ẩn chỉ hiện khi save cũ còn hàng. */
export const resourceVisible = (type, amount) => amount > 0 ||
  !((ANIMAL_RESOURCES.has(type) && !FEATURES.animals) || (type in PRODUCTS && !FEATURES.processing));

export function createFarmHud(assets, onSelect = () => {}, panels, onStoredTree = () => {}) {
  const $ = id => document.getElementById(id);
  const picker = createSeedPicker(assets, onSelect, panels);
  const inventoryDetails = createCardDetails($('inventoryDetail'));
  let selectedResource = null;
  let inventoryFarm = null, inventoryRevision = -1, storageRevision = -1;
  let pickerFarm = null, pickerRevision = -1, pickerSeason = -1;
  $('inventoryToggle').onclick = () => panels.toggle('inventoryPanel');

  let heardLevel = null, heardFarm = null;
  function update(farm, now) {
    // T-061: lên cấp (mọi nguồn XP: thu hoạch, nhiệm vụ, máy kéo…). Lần đầu/đổi bản lưu chỉ ghi nhận.
    if (heardFarm === farm && farm.level > heardLevel) audio.play(SFX.levelUp);
    heardFarm = farm; heardLevel = farm.level;
    const season = seasonAt(now, farm.epoch);
    for (const currency of ['coins', 'diamonds', 'medals']) {
      const amount = farm.wallet.get(currency);
      const [scale, suffix] = amount >= 1e9 ? [1e9, ' tỷ'] : amount >= 1e6 ? [1e6, 'tr'] : amount >= 1e4 ? [1e3, 'k'] : [1, ''];
      setDomValue($(currency), 'textContent', (amount / scale).toLocaleString('vi-VN', { maximumFractionDigits: scale === 1 ? 0 : 1 }) + suffix);
      setDomValue($(currency), 'title', amount.toLocaleString('vi-VN'));
    }
    setDomValue($('farmLevel'), 'textContent', String(farm.level));
    if ($('farmLevel').classList.contains('levelLarge') !== (farm.level >= 100)) $('farmLevel').classList.toggle('levelLarge', farm.level >= 100);
    setDomValue($('xpProgress'), 'value', progressInLevel(farm.xp));
    setDomValue($('xpLabel'), 'textContent', farm.level === MAX_LEVEL ? `${farm.xp} XP · Cấp tối đa` : `${farm.xp} / ${xpForLevel(farm.level + 1)} XP`);
    setDomValue($('seasonName'), 'textContent', SEASONS[season.season]);
    setDomValue($('seasonProgress'), 'value', season.progress);
    const seconds = Math.ceil(season.msLeft / 1000);
    setDomValue($('seasonTime'), 'textContent', seconds >= 3600
      ? `${Math.floor(seconds / 3600)} giờ ${Math.floor(seconds % 3600 / 60)} phút còn lại`
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} còn lại`);
    if (pickerFarm !== farm || pickerRevision !== farm.revision || pickerSeason !== season.season) {
      const needed = new Set(farm.questList().flatMap(q => q.goals.filter(g => g.done < g.target).map(g => g.itemId)));
      picker.update(farm, season.season, needed);
      pickerFarm = farm; pickerRevision = farm.revision; pickerSeason = season.season;
    }
    if (inventoryFarm !== farm || inventoryRevision !== farm.inventory.revision || storageRevision !== farm.treeStorageRevision) {
      const inventory = farm.inventory.exportState(), trees = farm.treeStorage();
      inventoryDetails.clear();
      $('inventoryList').replaceChildren();
      for (const [type, name] of Object.entries(RESOURCES)) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'resourceCard compactCard';
        const amount = inventory.resources[type] ?? 0, capacity = farm.inventory.capacity(type);
        if (!resourceVisible(type, amount)) continue;
        const offer = RESOURCE_OFFERS.get(type);
        const icon = document.createElement('span'); iconText(icon, [resourceIcon(type, '')]);
        const label = document.createElement('strong'); label.className = 'cardName'; label.textContent = name;
        const price = document.createElement('span'); price.className = 'cardPrice';
        if (offer) iconText(price, [currencyIcon('diamonds', 'kim cương'), ` ${offer.diamonds}`]);
        const badge = document.createElement('span'); badge.className = 'cardBadges'; badge.textContent = String(amount);
        row.appendChild(icon); row.appendChild(label); row.appendChild(price); row.appendChild(badge);
        row.setAttribute('aria-label', `${name}: ${amount} / ${capacity}`);
        row.classList.toggle('on', selectedResource === type);
        row.setAttribute('aria-pressed', String(selectedResource === type));
        inventoryDetails.add(row, () => `${name} · Số lượng ${amount} / ${capacity}${offer ? ` · Giá gốc tại Chợ: ${offer.qty} đổi ${offer.diamonds} kim cương; thưởng theo cấp quầy` : ''}`);
        row.onclick = () => {
          selectedResource = type;
          for (const card of $('inventoryList').children) {
            card.classList.toggle('on', card === row);
            card.setAttribute('aria-pressed', String(card === row));
          }
          inventoryDetails.select(row);
        };
        $('inventoryList').appendChild(row);
        if (selectedResource === type) inventoryDetails.select(row);
      }
      trees.forEach((tree, index) => {
        const def = getPlant(tree.plantId), asset = assets.definition(tree.plantId);
        const button = document.createElement('button'); button.type = 'button'; button.className = 'resourceCard compactCard';
        const icon = document.createElement('span');
        iconText(icon, asset ? [{ src: `assets/${asset.icon}`, alt: '' }] : ['🌳']);
        const label = document.createElement('strong'); label.className = 'cardName'; label.textContent = def.name;
        const badge = document.createElement('span'); badge.className = 'cardBadges'; badge.textContent = '1';
        button.appendChild(icon); button.appendChild(label); button.appendChild(badge);
        button.setAttribute('aria-label', `${def.name} · Cây trưởng thành · Đặt lại`);
        inventoryDetails.add(button, () => `${def.name} · Cây trưởng thành · Đặt lại miễn phí`);
        button.onclick = () => onStoredTree(index);
        $('inventoryList').appendChild(button);
      });
      inventoryFarm = farm; inventoryRevision = farm.inventory.revision; storageRevision = farm.treeStorageRevision;
    }
  }

  return { update, selectedSeed: picker.selectedSeed };
}
