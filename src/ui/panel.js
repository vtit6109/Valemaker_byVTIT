import { audio } from '../audio/AudioManager.js';
import { SFX } from '../audio/sfxKeys.ts';

/** One large panel at a time; the rest of the HUD never captures the empty canvas. */
export function createPanelManager(onChange = () => {}, canOpen = () => true, controls = {}) {
  let current = null, returnFocus = null, pending = null, request = 0;
  const preparations = new Map();
  const toggles = new Map([
    ['mapPanel', null], ['inventoryPanel', 'inventoryToggle'], ['marketPanel', 'marketToggle'],
    ['questPanel', 'questToggle'], ['seedPanel', 'seedToggle'],
    ['processingPanel', null], ['itemPanel', 'itemToggle'], ['settingsPanel', 'settingsToggle'], ['helpPanel', 'helpToggle'],
  ]);
  const shade = document.getElementById('panelShade');
  function close(restoreFocus = false) {
    request++; pending = null;
    if (!current) return;
    document.getElementById(current).hidden = true;
    if (current === 'mapPanel') document.getElementById(current).removeAttribute('open');
    document.getElementById(toggles.get(current))?.setAttribute('aria-expanded', 'false');
    current = null; shade.hidden = true; onChange(false);
    audio.play(SFX.close);
    if (restoreFocus) returnFocus?.focus();
    else document.activeElement?.blur();
  }
  function open(id) {
    if (current === id || !canOpen()) return;
    const preparation = preparations.get(id);
    if (preparation && !preparation.ready) {
      if (pending === id) return;
      close(false); pending = id;
      const token = ++request;
      preparation.promise ??= Promise.resolve().then(preparation.load).then(() => { preparation.ready = true; });
      return preparation.promise.then(() => {
        if (token !== request) return;
        pending = null;
        if (canOpen()) open(id);
      }).catch(error => {
        preparation.promise = null;
        if (token !== request) return;
        pending = null; toast('Chưa tải được bảng: ' + error.message, 'error');
      });
    }
    close(false);
    returnFocus = document.getElementById(toggles.get(id)) ?? document.activeElement;
    current = id;
    const panel = document.getElementById(id);
    panel.hidden = false; if (id === 'mapPanel') panel.setAttribute('open', ''); shade.hidden = false;
    audio.play(SFX.open);
    document.getElementById(toggles.get(id))?.setAttribute('aria-expanded', 'true');
    onChange(true);
    preparation?.onOpen?.();
    if (current !== id) return;
    // Tabs can hide cards; focus must stay in the visible part of the open panel.
    const focusable = [...panel.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled)')]
      .filter(node => node.getClientRects().length && node.tabIndex >= 0);
    (focusable.find(node => node.classList?.contains('itemCard')) ?? focusable[0] ?? panel).focus();
  }
  const toggle = id => current === id || pending === id ? close() : open(id);
  shade.onclick = () => close();
  for (const id of toggles.keys()) {
    document.getElementById(id).querySelector('[data-panel-close]')?.addEventListener('click', () => close());
  }
  function keydown(event) {
    if (controls.isRebinding?.()) return;
    const closes = !event.ctrlKey && !event.metaKey && !event.altKey &&
      (controls.isCloseEvent ? controls.isCloseEvent(event) : event.key === 'Escape');
    if (pending && closes) { event.preventDefault(); event.stopImmediatePropagation(); close(); return; }
    if (!current) return;
    if (closes) {
      event.preventDefault(); event.stopImmediatePropagation(); close(true); return;
    }
    if (event.key !== 'Tab') return;
    const nodes = [...document.getElementById(current).querySelectorAll('button:not(:disabled), select, input, [tabindex="0"]')]
      .filter(node => node.getClientRects().length && node.tabIndex >= 0);
    if (!nodes.length) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  window.addEventListener('keydown', keydown, true);
  return {
    open, close, toggle,
    prepare(id, load, onOpen) { preparations.set(id, { load, onOpen, ready: false, promise: null }); },
    get current() { return current; },
    dispose() { close(false); window.removeEventListener('keydown', keydown, true); },
  };
}

const toastTimers = new WeakMap();

/** Keep a short readable stack; repeating the last message extends its timeout.
 * `key`: thông báo cùng key thay chữ tại chỗ (vd tổng ô khi giữ E lái máy kéo) thay vì xếp chồng. */
export function toast(message, kind = 'info', key = '') {
  if (!message) return;
  if (kind === 'error') audio.play(SFX.error);
  const stack = document.getElementById('toast');
  const text = `${kind === 'success' ? '✓' : kind === 'error' ? '!' : 'ℹ'}  ${message}`;
  let node = key ? [...stack.children].find(n => n.dataset.key === key) : stack.lastElementChild;
  if (key && node) { node.textContent = text; node.dataset.kind = kind; }
  else if (!node || node.textContent !== text || node.dataset.kind !== kind) {
    node = document.createElement('div');
    node.className = 'toast'; node.dataset.kind = kind; node.textContent = text;
    if (key) node.dataset.key = key;
    stack.appendChild(node);
  }
  clearTimeout(toastTimers.get(node));
  toastTimers.set(node, setTimeout(() => node.remove(), 3600));
  while (stack.children.length > 2) {
    clearTimeout(toastTimers.get(stack.firstElementChild));
    stack.firstElementChild.remove();
  }
}

export function loadingProgress(value, message) {
  document.getElementById('loadingProgress').value = value;
  document.getElementById('loadingStatus').textContent = message;
}

/** Real phase completions and transfer bytes; no timer that invents progress. */
export function createStartupProgress() {
  let start = 5, end = 55, label = 'Đang tải bản đồ và mô hình…', value = 5;
  const transfers = new Map();
  function render() {
    let fraction = 0, loaded = 0, total = 0, completed = 0, unknown = false;
    for (const task of transfers.values()) {
      fraction += task.done ? 1 : task.total ? Math.min(.95, task.loaded / task.total) : 0;
      loaded += task.loaded; total += Math.max(task.total, task.loaded); completed += Number(task.done);
      unknown ||= !task.total && !task.done;
    }
    value = Math.max(value, start + (end - start) * (transfers.size ? fraction / transfers.size : 0));
    const mb = n => (n / 1e6).toFixed(2);
    const detail = transfers.size ? ` · ${completed}/${transfers.size} tệp · ${mb(loaded)}/${mb(total)}${unknown ? '+' : ''} MB` : '';
    loadingProgress(value, label + detail);
  }
  return {
    phase(from, to, message) { start = from; end = to; label = message; transfers.clear(); render(); },
    transfer(path, loaded, total, done) {
      const previous = transfers.get(path);
      transfers.set(path, { loaded: Math.max(previous?.loaded ?? 0, loaded), total: Math.max(previous?.total ?? 0, total), done });
      render();
    },
  };
}
