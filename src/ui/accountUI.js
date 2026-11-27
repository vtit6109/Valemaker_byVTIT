import { validateUsername, validatePassword, validateEmail } from '../../server/auth/rules.js';
import { createAccountState, transitionAccount } from '../systems/account/accountState.ts';
import { pickFarm, rememberFarm, choiceKey } from '../systems/account/farmChoice.ts';
import { createGuestFarmsApi, pickGuestFarm, lastGuestFarm, rememberGuestFarm } from '../systems/account/guestFarms.ts';

const offlineMessage = 'Chưa kết nối được máy chủ – bạn vẫn chơi khách được';
const errorMessage = error => error.retryAfter > 0
  ? `${error.message} Vui lòng chờ ${error.retryAfter} giây.` : error.message;

const memoryStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const VIEWS = ['startFarms', 'startSettings', 'startHelp', 'startAccount'];

/**
 * T-064: menu chính ở màn ngoài – Chơi / Nông trại / Cài đặt / Hướng dẫn / Tài khoản.
 * Khách là mặc định (nông trại lưu trên máy); đăng nhập trong mục Tài khoản thì menu đổi sang nông trại của tài khoản.
 * /me chạy ngay; T-065: nút Chơi chỉ mở khi đã kiểm tra xong phiên và tải xong danh sách nông trại của chế độ đó.
 */
export function createWelcome(api, { farmsApi = null, guestFarmsApi = null, storage = globalThis.localStorage } = {}) {
  const $ = id => document.getElementById(id);
  const root = $('loading'), form = $('authForm');
  storage ??= memoryStore();
  const guestApi = guestFarmsApi ?? createGuestFarmsApi(storage);
  let state = createAccountState(), user = null, registering = false, busy = false, checking = false, offline = false, chosen = false;
  let view = 'menu', opener = null, offSettings = null, statusScope = null;
  let persistentStatus = { message: '', error: false };
  let resolveChoice;
  const choice = new Promise(resolve => { resolveChoice = resolve; });

  function status(message, error = false, scope = null) {
    statusScope = scope;
    if (scope !== 'farm') persistentStatus = { message, error };
    $('authStatus').textContent = message;
    $('authStatus').dataset.error = String(error);
  }
  function setBusy(value, isChecking = false) {
    busy = value; checking = value && isChecking;
    $('welcome').setAttribute('aria-busy', String(value));
    $('authFields').disabled = value;
    for (const id of ['authRetry', 'authLogout', 'startCreateFarm', 'startNewFarm']) $(id).disabled = value;
    updatePlay();
    if (farms) renderFarms();
  }
  function clearPasswords() {
    $('authPassword').value = $('authRepeat').value = '';
    $('authPassword').type = $('authRepeat').type = 'password';
    $('authShowPassword').textContent = 'Hiện mật khẩu';
    $('authShowPassword').setAttribute('aria-pressed', 'false');
  }
  function selectTab(value, focus = true) {
    registering = value;
    const selected = value ? 'authRegisterTab' : 'authLoginTab';
    for (const id of ['authLoginTab', 'authRegisterTab']) {
      $(id).setAttribute('aria-selected', String(id === selected));
      $(id).tabIndex = id === selected ? 0 : -1;
    }
    $('authFormBody').setAttribute('aria-labelledby', selected);
    $('authRegisterFields').hidden = !value;
    $('authRepeat').disabled = $('authEmail').disabled = !value;
    $('authRepeat').required = value;
    $('authPassword').autocomplete = value ? 'new-password' : 'current-password';
    $('authSubmit').textContent = value ? 'Đăng ký' : 'Đăng nhập';
    clearPasswords(); status('');
    if (focus) $('authUsername').focus();
  }
  function finish(action) {
    if (chosen) return;
    chosen = true;
    state = transitionAccount(state, action);
    clearPasswords();
    $('welcome').hidden = true;
    root.focus();
    resolveChoice(state);
  }

  // ---- điều hướng menu ⇄ các mục ----
  function showView(name) {
    if (name !== view && statusScope === 'farm') status(persistentStatus.message, persistentStatus.error);
    if (name !== 'menu' && view === 'menu') opener = document.activeElement;
    view = name;
    $('startMenu').hidden = name !== 'menu';
    for (const id of VIEWS) $(id).hidden = id !== name;
    if (name === 'menu') { (opener?.getClientRects?.().length ? opener : $('authEnter')).focus(); opener = null; }
    else if (name === 'startAccount' && !form.hidden) $('authUsername').focus();
    else $(name).querySelector?.('.startBack')?.focus();
  }
  function onClick(event) {
    const target = event.target?.closest?.('[data-start-view], .startBack');
    if (!target || target.disabled) return;
    showView(target.dataset?.startView || 'menu');
  }

  // T-065: chỉ vào game khi đã biết tài khoản và đã tải xong danh sách nông trại của chế độ đó.
  const canPlay = () => !busy && !chosen && farmsReady;
  function updatePlay() {
    const wasDisabled = $('authEnter').disabled;
    $('authEnter').disabled = !canPlay();
    // Nút vừa mở khóa khi đang ở menu và chưa có gì được focus: đưa focus về Chơi.
    const active = document.activeElement;
    if (wasDisabled && canPlay() && view === 'menu' && (!active || active === root || active === document.body)) $('authEnter').focus();
  }

  // ---- menu + mục Tài khoản theo trạng thái ----
  function render() {
    $('startWho').textContent = user ? `Tài khoản: ${user.username}` : 'Đang chơi: Khách · lưu trên máy này';
    $('startAccountLabel').textContent = user ? `${user.username} · Đăng xuất` : checking ? 'Đang kiểm tra…' : 'Đăng nhập / Đăng ký';
    $('startPlayName').textContent = farmsError ? 'Chưa tải được danh sách nông trại' : !farmsReady || checking ? 'Đang tải danh sách…' : selected?.name ?? 'Nông trại 1';
    $('startFarmsLabel').textContent = farms ? `${farms.length}/${limit} · chọn hoặc tạo mới` : 'Đang tải danh sách…';
    $('startFarmsNote').textContent = user ? 'Nông trại lưu trên máy chủ. Mỗi nông trại có tiền, kho, cấp và bản đồ riêng.'
      : 'Nông trại khách lưu trên máy này. Mỗi nông trại có tiền, kho, cấp và bản đồ riêng.';
    $('authAccount').hidden = !user;
    form.hidden = !!user || checking || offline;
    $('authOffline').hidden = !offline || !!user;
    if (user) $('authGreeting').textContent = `Chào ${user.username}!`;
  }

  // ---- danh sách nông trại (khách: trên máy; tài khoản: máy chủ) ----
  let farms = null, limit = 5, selected = null, lastPlayed = null, loadToken = 0, farmsReady = false, farmsError = false;
  const remember = id => {
    try { if (user) rememberFarm(storage, user.id, id); else rememberGuestFarm(storage, id); } catch { /* localStorage bị chặn */ }
  };
  async function loadFarms() {
    const token = ++loadToken, account = user, source = account ? farmsApi : guestApi, hadError = farmsError;
    farms = null; selected = null; lastPlayed = null; farmsReady = false; farmsError = false;
    $('authRetry').hidden = true; renderFarms(); render(); updatePlay();
    if (!source) { farmsReady = true; render(); updatePlay(); return; } // không có API danh sách (test cũ): vào như trước
    try {
      const listed = await source.list();
      if (chosen || token !== loadToken) return;
      farms = listed.farms; limit = listed.limit ?? limit;
      if (account) {
        selected = pickFarm(farms, storage, account.id);
        let saved = null; try { saved = storage.getItem(choiceKey(account.id)); } catch { /* bị chặn */ }
        lastPlayed = saved === null ? null : farms.find(f => f.id === Number(saved)) ?? null;
      } else {
        selected = pickGuestFarm(storage); lastPlayed = lastGuestFarm(storage);
        selected = farms.find(f => f.id === selected.id) ?? farms[0];
      }
      farmsReady = true;
      if (hadError) status(''); // Thử lại thành công: bỏ dòng lỗi cũ (giữ "Đã đăng nhập…" khi không có lỗi)
      renderFarms(); render(); updatePlay();
    } catch (error) {
      // T-065: không vào game khi chưa có danh sách – báo lỗi, cho tải lại (hoặc đăng xuất để chơi khách).
      if (chosen || token !== loadToken) return;
      farmsError = true; render(); updatePlay();
      status(`Chưa tải được danh sách nông trại${error?.message ? `: ${error.message.replace(/[.\s]+$/, '')}` : ''}. Bấm Thử lại${account ? ' hoặc đăng xuất để chơi khách' : ''}.`, true);
      $('authRetry').hidden = false;
    }
  }
  function renderFarms() {
    $('startFarmCount').textContent = farms ? `${farms.length}/${limit}` : '';
    const full = !farms || farms.length >= limit;
    $('startNewFarm').disabled = full || busy; $('startCreateFarm').disabled = full || busy;
    $('startNewFarm').placeholder = farms && full ? `Đã đủ ${limit} nông trại` : 'Tên nông trại mới';
    $('startFarmList').replaceChildren(...(farms ?? []).map(farm => {
      const row = document.createElement('li'), name = document.createElement('b'), info = document.createElement('small'), play = document.createElement('button');
      name.textContent = farm.name;
      info.textContent = farm.id === lastPlayed?.id ? 'Chơi lần trước' : farm.updatedAt ? `Lưu ${new Date(farm.updatedAt).toLocaleString('vi-VN')}` : 'Chưa chơi';
      play.type = 'button'; play.textContent = '▶ Chơi'; play.className = farm.id === selected?.id ? 'primary' : '';
      row.setAttribute?.('aria-current', String(farm.id === selected?.id));
      play.disabled = !canPlay(); play.onclick = () => playFarm(farm);
      row.append(name, info, play);
      return row;
    }));
  }
  function playFarm(farm) {
    if (!canPlay()) return;
    if (farm) remember(farm.id);
    finish(user ? { type: 'login', user } : { type: 'guest' });
  }
  $('startCreateFarm').onclick = async () => {
    const source = user ? farmsApi : guestApi;
    if (busy || !farms || !source) return;
    const name = $('startNewFarm').value.trim();
    if (!name) { status('Nhập tên cho nông trại mới (1–40 ký tự).', true, 'farm'); $('startNewFarm').focus(); return; }
    const token = loadToken;
    setBusy(true); status('Đang tạo nông trại…', false, 'farm');
    try {
      const { farm } = await source.create(name);
      if (token !== loadToken) return;
      farms = [...farms, farm]; selected = farm; $('startNewFarm').value = '';
      if (view === 'startFarms') status(`Đã tạo “${farm.name}” – bấm Chơi để vào.`, false, 'farm');
    } catch (error) { if (view === 'startFarms') status(error.message, true, 'farm'); }
    finally { setBusy(false); if (farms) renderFarms(); render(); }
  };
  $('startNewFarm').onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); $('startCreateFarm').click(); } };
  $('authEnter').onclick = () => playFarm(selected);

  // ---- phiên + đăng nhập / đăng ký / đăng xuất ----
  async function checkSession() {
    if (busy || chosen) return;
    offline = false; $('authRetry').hidden = true;
    setBusy(true, true); render();
    status('Đang kiểm tra tài khoản…');
    try {
      const found = await api.me();
      if (chosen) return;
      // Gán tài khoản + bắt đầu tải danh sách trước khi mở khóa, để Chơi không thoáng mở với danh sách khách.
      if (found) { user = found; void loadFarms(); }
      setBusy(false); status('');
      if (!found) selectTab(false, false);
      if (!found && farmsError) { $('authRetry').hidden = false; status('Chưa tải được danh sách nông trại. Bấm Thử lại.', true); }
      render();
    } catch {
      if (chosen) return;
      setBusy(false); offline = true; render();
      status(offlineMessage, true);
      $('authRetry').hidden = false;
    }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || chosen) return;
    const username = $('authUsername').value, password = $('authPassword').value, email = $('authEmail').value;
    const invalid = [
      ['authUsername', validateUsername(username)],
      ['authPassword', validatePassword(password, username)],
      ['authRepeat', registering && password !== $('authRepeat').value ? 'Mật khẩu nhập lại chưa khớp.' : null],
      ['authEmail', registering ? validateEmail(email) : null],
    ].find(([, message]) => message);
    if (invalid) { status(invalid[1], true); $(invalid[0]).focus(); return; }
    setBusy(true); status(registering ? 'Đang đăng ký…' : 'Đang đăng nhập…');
    let ok = false;
    try {
      const result = await (registering ? api.register({ username, password, email }) : api.login({ username, password }));
      user = result; ok = true; clearPasswords();
      void loadFarms();
      status(`Đã đăng nhập: ${result.username}`);
    } catch (error) {
      status(errorMessage(error), true);
    } finally {
      setBusy(false);
      if (chosen) return;
      if (ok) { render(); showView('menu'); $('authEnter').focus(); }
      else $('authPassword').focus();
    }
  };
  $('authLoginTab').onclick = () => { if (!busy) selectTab(false); };
  $('authRegisterTab').onclick = () => { if (!busy) selectTab(true); };
  for (const id of ['authLoginTab', 'authRegisterTab']) {
    $(id).onkeydown = event => {
      if (busy || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      selectTab(event.key === 'Home' ? false : event.key === 'End' ? true : !registering, false);
      $(registering ? 'authRegisterTab' : 'authLoginTab').focus();
    };
  }
  $('authShowPassword').onclick = () => {
    const showing = $('authPassword').type === 'password';
    $('authPassword').type = $('authRepeat').type = showing ? 'text' : 'password';
    $('authShowPassword').textContent = showing ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';
    $('authShowPassword').setAttribute('aria-pressed', String(showing));
  };
  // Thử lại: chưa kết nối được /me thì kiểm tra phiên lại; còn lại là tải lại danh sách nông trại.
  $('authRetry').onclick = async () => {
    if (farmsError) { status('Đang tải danh sách nông trại…'); await loadFarms(); }
    if (offline) await checkSession();
  };
  $('authLogout').onclick = async () => {
    if (busy || chosen || !user) return;
    setBusy(true); status('Đang đăng xuất…');
    try {
      await api.logout(); user = null;
      state = transitionAccount(state, { type: 'logout' });
      setBusy(false); selectTab(false, false); render(); void loadFarms();
      status('Đã đăng xuất – đang chơi khách.');
      $('authUsername').focus();
    } catch (error) {
      setBusy(false); status(errorMessage(error), true); $('authLogout').focus();
    }
  };

  // Keep Tab in the loading dialog. Escape quay lại menu (không xóa nội dung đang nhập), không truyền phím cho game.
  function keydown(event) {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); if (view !== 'menu' && (!busy || checking)) showView('menu'); return; }
    if (event.key !== 'Tab') return;
    const nodes = [...root.querySelectorAll('button, input, select, summary')]
      .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length);
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (!first) { event.preventDefault(); root.focus(); return; }
    if (!nodes.includes(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  const keyup = event => event.stopPropagation();
  const preventZoom = event => {
    if (globalThis.window?.matchMedia?.('(pointer: coarse)').matches &&
        !event.target.closest('input, textarea, [contenteditable]')) event.preventDefault();
  };
  // iOS không hỗ trợ interactive-widget: dùng vùng nhìn thực khi bàn phím mở.
  const viewport = globalThis.window?.visualViewport;
  const resizeWelcome = () => { root.style.setProperty('--welcome-height', `${viewport.height}px`); };
  viewport?.addEventListener('resize', resizeWelcome);
  if (viewport) resizeWelcome();
  root.addEventListener('keydown', keydown);
  root.addEventListener('keyup', keyup);
  root.addEventListener('dblclick', preventZoom);
  root.addEventListener('click', onClick);
  showView('menu');
  void loadFarms();
  void checkSession();
  return {
    choice,
    /** T-065: danh sách đã tải ở menu – game dùng luôn, không tải lại (lần tải thứ hai có thể lỗi). */
    loadedFarms: () => (farmsReady && farms ? { farms, limit } : null),
    showView,
    /** T-064: Cài đặt ở menu chính (cả khách) – ghi thẳng vào Settings, game áp dụng như khi đổi trong bảng Cài đặt. */
    attachSettings(settings, bus) {
      const nodes = [...$('startSettings').querySelectorAll('[data-setting]')];
      const refresh = () => {
        $('startBrightnessValue').textContent = `${Math.round(settings.data.graphics.brightness * 100)}%`;
        for (const node of nodes) {
          const value = settings.get(node.dataset.setting);
          if (node.type === 'checkbox') node.checked = !!value;
          else node.value = String(value);
        }
      };
      for (const node of nodes) {
        const path = node.dataset.setting;
        const apply = () => {
          if (path === 'graphics.preset') { if (node.value !== 'custom') settings.applyPreset(node.value); }
          else settings.set(path, node.type === 'checkbox' ? node.checked : node.type === 'range' ? +node.value : node.value);
        };
        if (node.type === 'range') node.oninput = apply; else node.onchange = apply;
      }
      $('startBrightnessReset').onclick = () => settings.set('graphics.brightness', 1);
      offSettings = bus?.on('settings:change', refresh) ?? null;
      refresh();
    },
    dispose() {
      root.removeEventListener('keydown', keydown); root.removeEventListener('keyup', keyup);
      root.removeEventListener('dblclick', preventZoom); root.removeEventListener('click', onClick);
      offSettings?.(); offSettings = null;
      viewport?.removeEventListener('resize', resizeWelcome);
      if (viewport) root.style.removeProperty('--welcome-height');
    },
  };
}

export function setupAccountSettings(account, api, reload = () => window.location.reload()) {
  const $ = id => document.getElementById(id);
  const action = $('accountAction');
  $('accountPlaying').textContent = `Đang chơi: ${account.mode === 'account' ? account.user.username : 'Khách'}`;
  action.textContent = account.mode === 'account' ? 'Đăng xuất' : 'Đăng nhập';
  action.onclick = async () => {
    if (action.disabled) return;
    action.disabled = true; $('accountStatus').textContent = '';
    try {
      if (account.mode === 'account') await api.logout();
      reload();
    } catch (error) {
      $('accountStatus').textContent = errorMessage(error);
    } finally { action.disabled = false; }
  };
}
