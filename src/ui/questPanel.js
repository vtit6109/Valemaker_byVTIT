import { gameNow } from "../core/gameTime.js";
import { currencyIcon, resourceIcon, iconText } from './assetIcons.js';
import { RESOURCES } from './farmHud.js';
import { QUEST_ITEMS, QUEST_TIERS } from '../systems/quests/data.ts';
import { questReward } from '../systems/quests/quests.ts';
import { setDomValue } from './dom.js';
import { audio } from '../audio/AudioManager.js';
import { SFX } from '../audio/sfxKeys.ts';

export function createQuestPanel({ assets, getFarm, onChange, toast, panels }) {
  const $ = id => document.getElementById(id);
  const panel = $('questPanel'), button = $('questToggle');
  const add = (parent, tag) => {
    const element = document.createElement(tag); parent.appendChild(element); return element;
  };
  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  const guideCard = $('guideCard'), guideHint = $('guideHint');
  let lastStep = null, dismissedStep = null;
  $('guideHintClose').onclick = () => { dismissedStep = lastStep; setDomValue(guideHint, 'hidden', true); };
  $('guideClaim').onclick = () => {
    const result = getFarm().claimGuide();
    toast(result.ok ? 'Đã nhận thưởng sổ tay.' : result.reason, result.ok ? 'success' : 'error');
    onChange(gameNow());
  };
  $('guideHintText').onclick = () => toggle(true);
  const rows = Array.from({ length: 3 }, () => {
    const section = add($('questList'), 'section');
    const heading = add(section, 'b');
    const goals = Array.from({ length: 3 }, () => add(section, 'div'));
    const reward = add(section, 'div'), deadline = add(section, 'div'), claim = add(section, 'button'), change = add(section, 'button');
    claim.textContent = 'Nhận thưởng'; claim.className = 'primary';
    change.className = claim.className;
    const row = { heading, goals, reward, deadline, claim, change, id: 0 };
    change.onclick = () => {
      const now = gameNow(), result = getFarm().changeQuest(row.id, now);
      toast(result.ok ? `Đã đổi nhiệm vụ · ${result.reward.coins ? `−${result.reward.coins} xu` : 'Miễn phí'}` : result.reason, result.ok ? 'success' : 'error');
      change.blur(); onChange(now);
    };
    claim.onclick = () => {
      const farm = getFarm(), beforeLevel = farm.level, result = farm.claimQuest(row.id, gameNow());
      if (result.ok) audio.play(SFX.questComplete);
      toast(result.ok ? `+${result.reward.medals} huy chương · +${result.reward.xp} XP${farm.level > beforeLevel ? ` · Lên cấp ${farm.level}!` : ''}` : result.reason, result.ok ? 'success' : 'error');
      claim.blur(); onChange(gameNow());
    };
    return row;
  });
  function update(farm) {
    const guide = farm.guideCurrent();
    lastStep = guide?.step ?? null;
    setDomValue(guideCard, 'hidden', !guide);
    setDomValue(guideHint, 'hidden', !guide || dismissedStep === guide.step);
    if (guide) {
      text($('guideHintPc'), `Sổ tay ${guide.step}/8 · ${guide.complete ? 'Nhấn J (hoặc chạm vào đây) để nhận thưởng' : guide.hint}`);
      text($('guideHintTouch'), `Sổ tay ${guide.step}/8 · ${guide.complete ? 'Nhấn J (hoặc chạm vào đây) để nhận thưởng' : guide.touchHint}`);
      text($('guideText'), `Bước ${guide.step}/8 · ${guide.hint}`);
      text($('guideTouchText'), `Bước ${guide.step}/8 · ${guide.touchHint}`);
      text($('guideProgress'), `Tiến độ ${guide.progress}/${guide.target}`);
      setDomValue($('guideProgressBar'), 'max', guide.target);
      setDomValue($('guideProgressBar'), 'value', guide.progress);
      const names = { coins: 'xu', medals: 'huy chương', diamonds: 'kim cương' };
      const [key, value] = Object.entries(guide.reward)[0];
      iconText($('guideReward'), key === 'xp' ? [`Thưởng ${value} XP`] : [`Thưởng ${value} `, currencyIcon(key, names[key])]);
      setDomValue($('guideClaim'), 'disabled', !guide.complete);
    }
    const quests = farm.questList();
    setDomValue($('questReady'), 'hidden', !(guide?.complete || quests.some(q => q.goals.every(g => g.done === g.target))));
    if (panel.hidden) return;
    quests.forEach((quest, i) => {
      const row = rows[i], tier = QUEST_TIERS[quest.tier];
      row.id = quest.id;
      const now = gameNow(), price = farm.questChangePrice(quest.id, now);
      const completed = quest.goals.every(g => g.done === g.target);
      const minutes = Math.max(0, Math.ceil((quest.expiresAt - now) / 60000));
      text(row.deadline, completed ? 'Đã xong · phần thưởng được giữ' : `Còn ${minutes} phút · hết hạn tự đổi`);
      text(row.change, completed ? 'Nhận thưởng trước' : !price ? 'Đổi · chưa khả dụng' : price.coins ? `Đổi · ${price.coins} xu (miễn phí sau ${Math.ceil(price.freeInMs / 60000)} phút)` : 'Đổi · Miễn phí');
      setDomValue(row.change, 'disabled', completed || !price || farm.wallet.get('coins') < price.coins);
      text(row.heading, `${tier.name} · Bậc ${quest.tier + 1}/4`);
      row.goals.forEach((el, n) => {
        const goal = quest.goals[n]; setDomValue(el, 'hidden', !goal);
        if (goal) {
          const item = QUEST_ITEMS.find(item => item.id === goal.itemId), asset = assets.definition(item.id);
          const icon = asset?.icon ? { src: `assets/${asset.icon}`, alt: item.name }
            : resourceIcon(item.reward.resource.type, RESOURCES[item.reward.resource.type]);
          iconText(el, [icon, ` Thu ${item.name}: ${goal.done}/${goal.target} lần`]);
        }
      });
      iconText(row.reward, [`Thưởng ${tier.medals} `, currencyIcon('medals', 'huy chương'), ` + ${questReward(quest).xp} XP`]);
      setDomValue(row.claim, 'disabled', !completed);
    });
  }
  function toggle(open = panel.hidden) {
    if (open) panels.open('questPanel'); else panels.close();
    if (open) { update(getFarm()); $('questClose').focus(); }
  }
  button.onclick = () => toggle();
  $('questClose').onclick = () => toggle(false);
  return { update, toggle };
}
