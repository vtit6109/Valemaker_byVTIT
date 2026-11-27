import { gameNow } from '../core/gameTime.js';
import { getProcessingBuilding, getRecipe, RECIPES, QUEUE_CAPACITY } from '../systems/processing/data.ts';
import { RESOURCES } from './farmHud.js';
import { setDomValue } from './dom.js';

export function createProcessingPanel({ getFarm, panels, onChange, toast }) {
  const $ = id => document.getElementById(id);
  const panel = $('processingPanel'), select = $('processingRecipe'), count = $('processingCount');
  const rows = [];
  let target = null;
  for (let i = 0; i < QUEUE_CAPACITY; i++) {
    const row = document.createElement('div'); row.className = 'resourceCard';
    const label = document.createElement('span'), meter = document.createElement('progress');
    meter.max = 1; meter.setAttribute('aria-label', `Tiến độ mẻ ${i + 1}`);
    row.append(label, meter); $('processingQueue').appendChild(row); rows.push({ row, label, meter });
  }
  const notify = result => {
    toast(result.ok ? `Đã thêm ${result.reward.count} mẻ vào hàng chờ` : result.reason, result.ok ? 'success' : 'error');
    onChange(gameNow());
  };
  $('processingEnqueue').onclick = () => {
    if (target) notify(getFarm().enqueueProcessing(target.c, target.r, select.value, Number(count.value), gameNow()));
  };
  $('processingCollect').onclick = () => {
    if (!target) return;
    const result = getFarm().collectProcessing(target.c, target.r, gameNow());
    toast(result.ok ? `Đã lấy ${result.reward.count} mẻ · +${result.reward.xp} XP · ${Object.entries(result.reward.resources).map(([id, qty]) => `+${qty} ${RESOURCES[id]}`).join(' · ')}` : result.reason, result.ok ? 'success' : 'error');
    onChange(gameNow());
  };
  select.onchange = count.oninput = () => update(getFarm(), gameNow());

  function update(farm, now) {
    if (panel.hidden || !target) return;
    const status = farm.processingStatus(target.c, target.r, now);
    if (!status) { panels.close(); target = null; return; }
    const recipe = getRecipe(select.value), quantity = Number(count.value);
    const unavailable = farm.featureReason(recipe.id);
    setDomValue($('processingInputs'), 'textContent', (unavailable ? `${unavailable} · ` : '') + recipe.inputs.map(input =>
      `${RESOURCES[input.type]}: ${input.qty} / mẻ (kho ${farm.inventory.get(input.type)})`).join(' + ') +
      ` → ${recipe.output.qty} ${RESOURCES[recipe.output.type]} · ${recipe.seconds / 60} phút · ${recipe.xp} XP / mẻ`);
    // Ô số mẻ giới hạn theo chỗ trống; nút bị khóa thì ghi rõ lý do thay vì chỉ chuyển xám.
    setDomValue(count, 'max', String(Math.max(1, status.slots)));
    const validCount = Number.isInteger(quantity) && quantity >= 1 && quantity <= QUEUE_CAPACITY;
    const blocked = unavailable ? null
      : !status.slots ? 'Hàng chờ đã đầy'
      : !validCount || quantity > status.slots ? `Chọn từ 1 đến ${status.slots} mẻ`
      : recipe.inputs.some(input => farm.inventory.get(input.type) < input.qty * quantity) ? `Không đủ nguyên liệu cho ${quantity} mẻ` : null;
    setDomValue($('processingSlots'), 'textContent', `Hàng chờ ${status.jobs.length}/${QUEUE_CAPACITY} · ${status.slots} chỗ trống${blocked ? ` · ${blocked}` : ''}`);
    setDomValue($('processingEnqueue'), 'disabled', !!unavailable || !!blocked);
    setDomValue($('processingCollect'), 'disabled', !status.jobs.some(job => job.ready));
    status.jobs.forEach((job, i) => {
      const seconds = Math.ceil(job.msLeft / 1000);
      setDomValue(rows[i].label, 'textContent', `${i + 1}. ${getRecipe(job.recipe).name} · ${job.ready ? 'Chờ lấy' : now < job.startedAt ? 'Đang chờ mẻ trước' : `Còn ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}`);
      setDomValue(rows[i].meter, 'value', job.progress);
    });
    rows.forEach(({ row }, i) => setDomValue(row, 'hidden', i >= status.jobs.length));
  }
  return { update, open(obj) {
    const def = getProcessingBuilding(obj.item.id);
    if (!def) return;
    target = { c: obj.c, r: obj.r };
    select.replaceChildren(); count.value = '1';
    for (const recipe of RECIPES.filter(recipe => recipe.building === def.id)) {
      const option = document.createElement('option'); option.value = recipe.id; option.textContent = `${recipe.name}${getFarm().featureReason(recipe.id) ? ' · Sắp có' : ''}`; option.disabled = !!getFarm().featureReason(recipe.id); select.appendChild(option);
    }
    if (!select.value) select.value = RECIPES.find(recipe => recipe.building === def.id).id;
    $('processingTitle').textContent = `${def.name} · ô ${obj.c}, ${obj.r}`;
    panels.open('processingPanel'); update(getFarm(), gameNow());
  } };
}
