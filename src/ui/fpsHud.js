import { FrameStats } from '../core/frameStats.ts';
import { setDomValue } from './dom.js';

export function createFpsHud(settings, bus, onSample = null) {
  const label = document.getElementById('fpsHud');
  const checkbox = document.getElementById('showFps');
  const stats = new FrameStats();
  let nextUpdate = 0;
  function reset() { stats.reset(); nextUpdate = 0; }
  function sync() {
    setDomValue(label, 'hidden', !settings.data.showFps);
    setDomValue(checkbox, 'checked', settings.data.showFps);
    reset();
    setDomValue(label, 'textContent', 'Đang đo FPS…');
    setDomValue(label.dataset, 'level', 'pending');
  }
  checkbox.onchange = () => settings.set('showFps', checkbox.checked);
  const off = bus.on('settings:change', ({ path }) => {
    if (path === 'showFps' || path === '*') sync();
  });
  sync();
  return {
    reset,
    update(now, hidden) {
      if (hidden || (!settings.data.showFps && (!onSample || !settings.data.autoReduceGraphics))) return;
      if (!stats.record(now)) { nextUpdate = now + 500; return; }
      if (now < nextUpdate) return;
      nextUpdate = now + 500;
      const { fps, frameMs, minFps } = stats.read();
      onSample?.(now, fps);
      if (!settings.data.showFps) return;
      const rounded = Math.round(fps);
      const text = `${rounded} FPS · ${frameMs.toFixed(1).replace('.', ',')} ms · thấp nhất ${Math.round(minFps)}`;
      setDomValue(label, 'textContent', text);
      setDomValue(label.dataset, 'level', rounded >= 50 ? 'good' : rounded >= 30 ? 'fair' : 'poor');
    },
    dispose() { off(); checkbox.onchange = null; },
  };
}
