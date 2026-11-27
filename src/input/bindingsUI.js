import { FEATURES } from '../systems/features.ts';
import { keyLabel } from './bindings.ts';
import { getCrop } from '../systems/farming/data.ts';

// Only actions consumed by the running entry/player are offered here.
const LABELS = {
  moveForward: 'Đi tới', moveBack: 'Đi lùi', moveLeft: 'Đi trái', moveRight: 'Đi phải',
  run: 'Chạy', sit: 'Ngồi / đứng', wave: 'Vẫy tay', tractorToggle: 'Lên / xuống máy kéo',
  tractorRefuel: 'Nạp xăng', teleport: 'Dịch chuyển', processingInteract: 'Chế biến',
  cursorToggle: 'Ẩn / hiện chuột (xoay camera)',
  useToolHold: 'Giữ để dùng công cụ', toolWheel: 'Giữ để mở vòng chọn công cụ', rotate: 'Xoay đồ', feed: 'Cho ăn',
  ...Object.fromEntries(['Cuốc', 'Tưới', 'Gieo', 'Thu', 'Đào', 'Đắp', 'San phẳng', 'Đổ nước', 'Sơn nền', 'Đặt đồ', 'Dỡ bỏ']
    .map((name, n) => [`hotbar${n + 1}`, name])),
  inventory: 'Kho', map: 'Bản đồ', market: 'Chợ', quests: 'Nhiệm vụ', help: 'Hướng dẫn', pause: 'Hủy / đóng bảng', quickSave: 'Lưu nhanh', muteToggle: 'Tắt / bật tiếng',
};

export function setupBindingsUI(input, bus) {
  const $ = id => document.getElementById(id);
  const root = $('bindingControls'), status = $('bindingStatus');
  const buttons = [];
  const key = action => keyLabel(input.keysOf(action)[0]);
  // Keep the original descriptions; feed/other stateful tooltips belong to gameUI.
  const toolButtons = [...document.querySelectorAll('#tools button[data-t]')]
    .filter(button => LABELS[`hotbar${button.dataset.t}`])
    .map(button => ({ button, action: `hotbar${button.dataset.t}`, description: button.title.split(' · ')[0] }));
  function refresh() {
    for (const { button, action, slot } of buttons) button.textContent = keyLabel(input.keysOf(action)[slot]);
    for (const node of document.querySelectorAll('[data-key-action]')) node.textContent = key(node.dataset.keyAction);
    for (const node of document.querySelectorAll('[data-key-actions]')) node.textContent = node.dataset.keyActions.split(' ').map(key).join(' ');
    for (const { button, action, description } of toolButtons) {
      button.title = `${description} · ${input.keysOf(action).map(keyLabel).join(' / ') || '—'}${action === 'hotbar10' ? `, ${key('rotate')} xoay` : ''}`;
    }
    for (const [id, action] of [['inventoryToggle', 'inventory'], ['marketToggle', 'market'], ['questToggle', 'quests'], ['settingsToggle', 'pause']]) {
      const button = $(id), label = id === 'settingsToggle' ? 'Cài đặt' : `${LABELS[action]} · ${key(action)}`; // T-073: Esc mở ☰ Menu, không mở Cài đặt
      button.dataset.tooltip = label; button.setAttribute('aria-label', label);
    }
    const teleportLabel = `Dịch chuyển gần trụ trong 2 m · ${key('teleport')}`;
    $('teleportToggle').dataset.tooltip = teleportLabel;
    $('teleportToggle').setAttribute('aria-label', teleportLabel);
    status.textContent = 'Chọn ô phím rồi nhấn phím mới; Esc để hủy. Phím trùng sẽ được gỡ khỏi hành động cũ. F3 và tổ hợp Ctrl/Alt/Meta dành cho trình duyệt.';
  }
  function cancel() { input.cancelRebind(); refresh(); }
  for (const [action, label] of Object.entries(LABELS)) {
    const row = document.createElement('div'); row.className = 'hudRow';
    row.hidden = (action === 'feed' && !FEATURES.animals) || (action === 'processingInteract' && !FEATURES.processing);
    const name = document.createElement('span'); name.textContent = label;
    const choices = document.createElement('div'); choices.className = 'buttonRow';
    for (const slot of [0, 1]) {
      const button = document.createElement('button'); button.type = 'button';
      button.dataset.binding = action; button.dataset.slot = String(slot);
      button.setAttribute('aria-label', `${label} · phím ${slot + 1}`);
      button.onclick = () => {
        cancel(); button.textContent = 'Nhấn phím…';
        status.textContent = `Đang đổi ${label}. Nhấn phím mới hoặc Esc để hủy.`;
        input.startRebind(action, slot, () => refresh());
      };
      buttons.push({ button, action, slot }); choices.appendChild(button);
    }
    row.appendChild(name); row.appendChild(choices); root.appendChild(row);
  }
  $('resetBindings').onclick = () => { cancel(); input.resetBindings(); };
  bus.on('settings:change', ({ path }) => { if (path.startsWith('controls') || path === '*') refresh(); });
  const crop = getCrop('cai_ngot');
  const minutes = seconds => (seconds / 60).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  $('cropTimingHelp').textContent = `${crop.name}: ${minutes(crop.growthSeconds)} phút, tưới liên tục còn khoảng ${minutes(crop.growthSeconds / 2)} phút.`;
  refresh();
  return cancel;
}
