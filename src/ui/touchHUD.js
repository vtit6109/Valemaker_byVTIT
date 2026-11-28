import { setDomValue } from './dom.js';

/** HUD cảm ứng chỉ trình bày và gọi lại hành động hiện có của game. */
export function createTouchHUD({ input, bus, readContext, onMenu, feed, processing, fuel }) {
  const $ = id => document.getElementById(id);
  const events = new AbortController(), controls = new Map();
  const make = (parent, label, click, id) => {
    const button = document.createElement('button'); button.type = 'button';
    button.textContent = label; if (id) button.id = id;
    button.onclick = () => { if (input.mode === 'touch' && input.enabled) { click(); update(); } };
    parent.appendChild(button); return button;
  };
  const dock = document.createElement('div'); dock.id = 'touchDock';
  const context = document.createElement('nav'); context.id = 'touchContextActions';
  context.setAttribute('aria-label', 'Hành động đang dùng được');
  // T-050: ☰ Menu dùng cho cả PC và cảm ứng; gom Kho/Chợ/Nhiệm vụ/Cài đặt… cho đỡ rối.
  const menu = document.createElement('button'); menu.type = 'button'; menu.id = 'farmMenuToggle';
  const menuIcon = document.createElement('span'); menuIcon.textContent = '☰';
  const menuLabel = document.createElement('span'); menuLabel.className = 'quickLabel'; menuLabel.textContent = ' Menu';
  menu.append(menuIcon, menuLabel); menu.setAttribute('aria-label', 'Menu');
  menu.onclick = () => {
    if (!input.enabled) return;
    const open = menu.getAttribute('aria-expanded') !== 'true';
    if (open) onMenu();
    setMenu(open);
  };
  ($('hudBR') || $('gameUI')).appendChild(menu);
  for (const button of ($('hudBR')?.querySelectorAll?.('[data-tooltip]') ?? [])) {
    button.addEventListener('click', () => button.classList.add('tooltip-dismissed'), { signal: events.signal });
    button.addEventListener('pointerleave', () => button.classList.remove('tooltip-dismissed'), { signal: events.signal });
    button.addEventListener('keydown', () => button.classList.remove('tooltip-dismissed'), { signal: events.signal });
  }
  menu.setAttribute('aria-controls', 'panelActions'); menu.setAttribute('aria-expanded', 'false');
  const setMenu = open => {
    if (menu.getAttribute('aria-expanded') === String(open)) return;
    menu.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('touch-menu-open', open);
  };
  const add = (id, label, click, parent = context) => {
    const button = make(parent, label, click, `touch-${id}`); controls.set(id, button); return button;
  };
  const action = name => bus.emit('input:action', { action: name });
  add('rotate', '⟳ Xoay', () => action('rotate'));
  const cycle = id => {
    const select = $(id);
    select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  add('surface', 'Đổi nền', () => cycle('surfSel'));
  add('brush', 'Cỡ cọ', () => cycle('brush'));
  add('feed', '🌾 Cho ăn', feed);
  add('processing', '⚒ Chế biến', processing);
  add('tractor', '🚜 Máy kéo', () => action('tractorToggle'));
  add('fuel', '⛽ Nạp xăng', fuel);
  const emotes = document.createElement('div'); emotes.id = 'touchEmotes'; emotes.hidden = true;
  // Cử chỉ nằm trong ☰ Menu; bảng Ngồi/Vẫy vẫn hiện ở dock bên phải.
  const emoteToggle = add('emotes', '☺ Cử chỉ', () => {
    emotes.hidden = !emotes.hidden; emoteToggle.setAttribute('aria-expanded', String(!emotes.hidden));
  }, $('panelActions'));
  emoteToggle.setAttribute('aria-controls', 'touchEmotes'); emoteToggle.setAttribute('aria-expanded', 'false');
  const closeEmotes = () => {
    if (emotes.hidden) return;
    emotes.hidden = true; emoteToggle.setAttribute('aria-expanded', 'false');
  };
  make(emotes, '🪑 Ngồi / Đứng', () => { action('sit'); closeEmotes(); });
  make(emotes, '👋 Vẫy', () => { action('wave'); closeEmotes(); });
  // Cả picker, ✓⟳✕ và Làm liên tục nằm cùng một luồng bố cục, không đè nhau.
  dock.append(emotes, $('toolContext'), $('touchWorkActions'), context);
  $('gameUI').appendChild(dock);
  $('panelActions').addEventListener('click', () => setMenu(false), { signal: events.signal });
  window.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target) && !$('panelActions').contains(event.target)) setMenu(false);
    if (!dock.contains(event.target) && !emoteToggle.contains(event.target)) closeEmotes();
  }, { capture: true, signal: events.signal });
  window.addEventListener('dblclick', event => {
    if (input.mode === 'touch' && !event.target.closest('input, textarea, [contenteditable]')) event.preventDefault();
  }, { signal: events.signal });
  const offMode = bus.on('input:mode', () => { setMenu(false); closeEmotes(); update(); });
  function update() {
    const touch = input.mode === 'touch';
    // Giữ chỗ cho ☰ khi đang mở bảng (chỉ làm mờ + khóa): ẩn hẳn làm Kho/Chợ/Nhiệm vụ trượt, dễ bấm nhầm.
    setDomValue(menu, 'disabled', !input.enabled);
    menu.classList.toggle('menu-inactive', !input.enabled);
    setDomValue(context, 'hidden', !touch || !input.enabled);
    if (!input.enabled) setMenu(false);
    if (!touch || !input.enabled) { closeEmotes(); setDomValue(emoteToggle, 'hidden', true); return; }
    const state = readContext();
    const visible = { rotate: state.tool === 10 && state.canRotate && !state.preview, surface: state.tool === 9,
      brush: state.tool === 9, feed: state.feed, processing: state.processing,
      tractor: state.driving || state.tractor, fuel: state.fuel, emotes: state.emotes };
    for (const [id, button] of controls) setDomValue(button, 'hidden', !visible[id]);
    setDomValue(controls.get('tractor'), 'textContent', state.driving ? '🚜 Xuống xe' : '🚜 Máy kéo');
    setDomValue(controls.get('surface'), 'textContent', `Nền: ${$('surfSel').selectedOptions[0]?.textContent ?? ''}`);
    setDomValue(controls.get('brush'), 'textContent', `Cọ: ${$('brush').selectedOptions[0]?.textContent ?? ''}`);
    if (!state.emotes) closeEmotes();
  }
  update();
  return { update, dispose() {
    events.abort(); offMode(); setMenu(false);
    $('gameUI').append($('toolContext'), $('touchWorkActions'));
    dock.remove(); menu.remove(); emoteToggle.remove();
  } };
}
