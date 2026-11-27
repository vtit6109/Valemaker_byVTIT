import { getTimeOffset } from '../core/gameTime.js';
import { MAX_LEVEL } from '../systems/progression/levels.ts';

export function createDebugPanel({ run, refresh, toast, canOpen, onOpen, onClose, toggleButton }) {
  const make = (tag, parent, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.appendChild(node); return node;
  };
  toggleButton ??= make('button', document.body, '🛠 Test');
  toggleButton.id = 'debugToggle'; toggleButton.type = 'button';
  toggleButton.setAttribute('aria-controls', 'debugPanel'); toggleButton.setAttribute('aria-expanded', 'false');
  const panel = make('dialog', document.body);
  panel.className = 'panel';
  panel.id = 'debugPanel'; panel.setAttribute('aria-labelledby', 'debugTitle');
  const header = make('header', panel); header.className = 'panelHeader';
  make('h2', header, 'Bảng thử nghiệm').id = 'debugTitle';
  const closeButton = make('button', header, '✕'); closeButton.className = 'iconButton';
  closeButton.setAttribute('aria-label', 'Đóng bảng thử nghiệm (F9 / Esc)');
  const body = make('div', panel); body.className = 'panelBody';
  const offset = make('div', body);
  const status = make('p', body, 'Thao tác chỉ dành cho kiểm tra phát triển.');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const section = label => {
    const field = make('fieldset', body); make('legend', field, label);
    const row = make('div', field); row.className = 'debugRow'; return row;
  };
  const update = () => {
    const ms = getTimeOffset();
    offset.textContent = `Offset: +${ms.toLocaleString('vi-VN')} ms (${(ms / 3_600_000).toFixed(2)} giờ)`;
  };
  function execute(action, value) {
    try {
      const message = run(action, value, { size: +size.value, free: free.checked });
      refresh(); update(); status.textContent = message; toast(message);
    } catch (error) {
      // Some batch cells may have succeeded before a later cell failed.
      refresh(); update(); status.textContent = error.message; toast(error.message, 'error');
    }
  }
  const button = (parent, label, action, value) => {
    const node = make('button', parent, label); node.type = 'button';
    node.onclick = () => execute(action, typeof value === 'function' ? value() : value);
    return node;
  };
  const time = section('Thời gian game');
  for (const [label, ms] of [['+1 phút', 60_000], ['+10 phút', 600_000], ['+1 giờ', 3_600_000], ['+1 ngày', 86_400_000]]) button(time, label, 'time', ms);
  button(time, 'Sang mùa kế tiếp', 'season');
  const sky = section('Giờ bầu trời');
  for (const hour of [6, 12, 19, 0]) button(sky, `${hour}h`, 'hour', hour);
  const money = section('Tiền');
  for (const [key, name, amounts] of [['coins', 'xu', [1000, 100_000]], ['diamonds', 'kim cương', [100, 10_000]], ['medals', 'huy chương', [10, 1000]]]) {
    for (const amount of amounts) button(money, `+${amount.toLocaleString('vi-VN')} ${name}`, 'money', { [key]: amount });
  }
  button(money, 'Full tiền', 'fullMoney');
  const level = section('Cấp nông trại');
  button(level, '+1 cấp', 'level', 'next');
  const levelLabel = make('label', level, 'Cấp đích ');
  const target = make('input', levelLabel); target.type = 'number'; target.min = '1'; target.max = String(MAX_LEVEL); target.step = '1'; target.value = '16';
  button(level, 'Đặt cấp', 'level', () => Number(target.value));
  button(level, 'Cấp tối đa', 'level', MAX_LEVEL);
  const inventory = section('Kho');
  button(inventory, 'Đầy kho', 'inventory', 'fill'); button(inventory, 'Xóa kho', 'inventory', 'clear');
  const land = section('Đất và sản xuất');
  const sizeLabel = make('label', land, 'Vùng quanh nhân vật '), size = make('select', sizeLabel);
  for (const n of [5, 9, 15]) { const option = make('option', size, `${n}×${n}`); option.value = String(n); }
  const freeLabel = make('label', land), free = make('input', freeLabel);
  free.type = 'checkbox'; freeLabel.appendChild(document.createTextNode(' Gieo miễn phí'));
  for (const [label, action] of [['Mở hết vùng', 'unlock'], ['Tự cày', 'hoe'], ['Tự gieo giống đang chọn', 'sow'], ['Tưới hết', 'water'], ['Chín ngay', 'ripen'], ['Thu hết quanh nhân vật', 'harvest']]) button(land, label, action);
  make('small', land, 'Cày/gieo bỏ qua ô bị chặn. Chín ngay có thể tăng offset; cây ăn quả vẫn theo mùa.');
  const other = section('Khác');
  button(other, 'Đầy xăng máy kéo + trạm', 'fuel'); button(other, 'Đầy sức mua chợ', 'market');
  button(other, 'Hoàn thành nhiệm vụ đang mở', 'quests'); button(other, 'Lưu ngay', 'save');
  const remove = button(other, 'Xóa save và offset…', 'delete');
  remove.className = 'danger';
  remove.onclick = () => {
    if (confirm('Xóa bản lưu nông trại hiện tại, bản sao lưu dự phòng và offset thời gian? Trang sẽ tải lại.')) execute('delete');
  };
  function close() {
    if (!panel.open) return;
    panel.close(); toggleButton.setAttribute('aria-expanded', 'false');
    document.activeElement?.blur(); onClose();
  }
  function toggle() {
    if (panel.open) return close();
    if (!canOpen()) return;
    update(); onOpen(); panel.showModal(); toggleButton.setAttribute('aria-expanded', 'true'); closeButton.focus();
  }
  toggleButton.onclick = toggle; closeButton.onclick = close;
  panel.addEventListener('cancel', event => { event.preventDefault(); close(); });
  return { toggle, close, update, get open() { return panel.open; }, dispose() { close(); panel.remove(); toggleButton.remove(); } };
}
