import { shouldBlockPortrait } from '../input/orientationGate.ts';

// Chạy ngay ở màn chào; nhận diện thiết bị độc lập với chế độ input đang dùng.
export function setupMobileScreen() {
  const coarse = window.matchMedia('(pointer: coarse)');
  const installed = window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)');
  const dialog = document.getElementById('orientationGate');
  const fullscreen = document.getElementById('mobileFullscreen');
  let input = null;
  let attempted = false;
  let blocked = false;
  const update = () => {
    const next = shouldBlockPortrait(coarse.matches, window.innerWidth, window.innerHeight);
    if (next !== blocked) {
      blocked = next;
      input?.setOrientationBlocked(blocked);
      if (blocked) dialog.showModal();
      else dialog.close();
    }
    fullscreen.hidden = !coarse.matches || blocked || !attempted || !document.fullscreenEnabled || installed.matches || !!document.fullscreenElement;
  };
  const enterFullscreen = async () => {
    if (!coarse.matches) return;
    attempted = true;
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* Không được trình duyệt hỗ trợ. */ }
    try { await screen.orientation.lock('landscape'); } catch { /* iPhone và một số trình duyệt không hỗ trợ. */ }
    update();
  };
  document.getElementById('authEnter').addEventListener('click', enterFullscreen, { capture: true });
  fullscreen.addEventListener('click', enterFullscreen);
  dialog.addEventListener('cancel', event => event.preventDefault());
  dialog.addEventListener('close', () => { if (blocked && !dialog.open) dialog.showModal(); });
  // Chặn cả các phím hệ thống và handler riêng của game khi dialog đang mở.
  window.addEventListener('keydown', event => {
    if (blocked) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  coarse.addEventListener('change', update);
  installed.addEventListener('change', update);
  document.addEventListener('fullscreenchange', update);
  update();
  return { attachInput(value) { input = value; input.setOrientationBlocked(blocked); } };
}
