import { FEATURES } from '../systems/features.ts';
import { gameNow } from "../core/gameTime.js";
import { STALLS, stallStats, MAX_STALL_LEVEL, STORAGE_PER_UPGRADE } from '../systems/economy/data.ts';
import { nextExpansion } from '../systems/progression/expansion.ts';
import { currencyIcon, resourceIcon, iconText } from './assetIcons.js';
import { RESOURCES } from './farmHud.js';
import { setDomValue } from './dom.js';
import { audio } from '../audio/AudioManager.js';
import { SFX } from '../audio/sfxKeys.ts';

export function createMarketPanel({ getFarm, getUnlock, setUnlock, zones, onChange, toast, panels }) {
  const $ = id => document.getElementById(id);
  const panel = $('marketPanel'), toggleButton = $('marketToggle'), rows = [];
  const add = (parent, tag, text = '') => {
    const element = document.createElement(tag);
    element.textContent = text; parent.appendChild(element); return element;
  };
  const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };
  // Bấm Bán/Nâng cấp: vẽ lại bảng ngay cả khi phần làm mới khác (HUD, cây…) lỗi giữa chừng.
  const changed = now => { try { onChange(now); } finally { update(getFarm(), now); } };
  $('marketList').replaceChildren(); // tạo lại bảng không để lại khối quầy cũ

  function toggle(open = panel.hidden) {
    if (open) panels.open('marketPanel'); else panels.close();
    if (open) { update(getFarm(), gameNow()); $('marketClose').focus(); }
  }
  toggleButton.onclick = () => toggle();
  $('marketClose').onclick = () => toggle(false);

  for (const def of STALLS.filter(stall => (FEATURES.animals || stall.id !== 'dong_co') && (FEATURES.processing || stall.id !== 'che_bien'))) {
    const section = add($('marketList'), 'section');
    const heading = add(section, 'b'), demand = add(section, 'div');
    const offers = def.offers.map(offer => {
      const row = add(section, 'div'); row.className = 'marketOffer';
      const label = add(row, 'span'), one = add(row, 'button', 'Bán 1 lô'), all = add(row, 'button', 'Bán hết');
      const sell = sellAll => {
        const now = gameNow(), result = getFarm().sellAtMarket(def.id, offer.resource, sellAll, now);
        if (result.ok) audio.play(SFX.coinMulti);
        toast(result.ok ? `Bán ${result.reward.lots} lô ${RESOURCES[offer.resource]} · +${result.reward.diamonds} kim cương` : result.reason, result.ok ? 'success' : 'error');
        changed(now);
      };
      one.onclick = () => sell(false); all.onclick = () => sell(true);
      all.title = 'Bán số lô nguyên tối đa của loại này, trong sức mua còn lại của quầy.';
      return { offer, label, one, all };
    });
    const upgradeInfo = add(section, 'div'), upgrade = add(section, 'button', 'Nâng cấp quầy');
    upgrade.onclick = () => {
      const now = gameNow(), result = getFarm().upgradeStall(def.id, now);
      if (result.ok) audio.play(SFX.purchase);
      toast(result.ok ? `${def.name} lên cấp ${result.reward.level} · Kho mỗi loại nhận +${STORAGE_PER_UPGRADE}` : result.reason, result.ok ? 'success' : 'error');
      changed(now);
    };
    rows.push({ def, heading, demand, offers, upgradeInfo, upgrade });
  }

  $('buyExpansion').onclick = () => {
    const result = getFarm().buyExpansion(getUnlock(), zones);
    if (result.ok) { setUnlock(result.reward.unlock); audio.play(SFX.unlock); }
    toast(result.ok ? `Đã mở vùng ${result.reward.number} · −${result.reward.diamonds} kim cương` : result.reason, result.ok ? 'success' : 'error');
    changed(gameNow());
  };

  function update(farm, now) {
    const unlock = getUnlock(), opened = zones.filter(zone => zone <= unlock).length;
    text($('expansionStatus'), `Đã mở ${opened} / ${zones.length} vùng`);
    const next = nextExpansion(unlock, zones), buy = $('buyExpansion');
    setDomValue(buy, 'hidden', !next);
    if (next) {
      iconText(buy, [`Mở vùng ${next.number} · ${next.diamonds} `, currencyIcon('diamonds', 'kim cương'), ` · Cấp ${next.requiredLevel}`]);
      setDomValue(buy, 'disabled', farm.level < next.requiredLevel || farm.wallet.get('diamonds') < next.diamonds);
    }
    if (panel.hidden) return;
    for (const row of rows) {
      const state = farm.marketStatus(row.def.id, now), stats = stallStats(state.level);
      const unavailable = farm.featureReason(row.def.id);
      const backwards = now < state.updatedAt;
      text(row.heading, `${row.def.name} · ${unavailable ?? `Cấp ${state.level}/${MAX_STALL_LEVEL}`}`);
      const recovery = state.lots === stats.capacity ? 'Đã đầy' : `Lô tiếp sau ${Math.ceil((stats.refillMs - state.recoveredMs) / 1000)} giây`;
      text(row.demand, `Sức mua: ${state.lots}/${stats.capacity} lô · Hồi 1 lô/${stats.refillMs / 1000} giây · ${recovery}${backwards ? ' · Đồng hồ đang lùi' : ''}`);
      for (const item of row.offers) {
        const qty = farm.inventory.get(item.offer.resource), price = item.offer.diamonds + stats.bonus;
        iconText(item.label, [resourceIcon(item.offer.resource, RESOURCES[item.offer.resource]), ` ${item.offer.qty} ${RESOURCES[item.offer.resource]} → ${price} `, currencyIcon('diamonds', 'kim cương'), ` (Kho: ${qty}/${farm.inventory.capacity(item.offer.resource)})`]);
        const disabled = !!unavailable || backwards || state.lots < 1 || qty < item.offer.qty;
        setDomValue(item.one, 'disabled', disabled); setDomValue(item.all, 'disabled', disabled);
      }
      const upgradeUnavailable = row.def.id === 'dong_co' && !farm.animalResourceAvailable('long_vu');
      text(row.upgrade, upgradeUnavailable ? 'Sắp có · cần vật nuôi cho lông vũ' : 'Nâng cấp quầy');
      const maxed = state.level === MAX_STALL_LEVEL;
      setDomValue(row.upgrade, 'hidden', maxed);
      iconText(row.upgradeInfo, maxed ? ['Đã đạt cấp tối đa.'] : [`Nâng cấp: ${stats.upgradeCoins} `, currencyIcon('coins', 'xu'), ` + ${stats.upgradeQty} `, resourceIcon(row.def.upgradeResource, RESOURCES[row.def.upgradeResource]), ` ${RESOURCES[row.def.upgradeResource]} → sức mua +2, hồi nhanh hơn, giá +1 `, currencyIcon('diamonds', 'kim cương'), `/lô, kho mỗi loại nhận +${STORAGE_PER_UPGRADE}.`]);
      setDomValue(row.upgrade, 'disabled', !!unavailable || upgradeUnavailable || backwards || !farm.wallet.canAfford({ coins: stats.upgradeCoins }) || farm.inventory.get(row.def.upgradeResource) < stats.upgradeQty);
    }
  }
  return { update, toggle };
}
