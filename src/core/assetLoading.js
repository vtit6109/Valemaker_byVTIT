// Shared by JSON and GLB loaders. Keep decoding bursts small, including lazy plants.
const waiting = [];
const priorities = new Map();
let active = 0, observer = null;
// Mặc định 2 lượt song song (tải nền không giật FPS); main.js nâng lên lúc khởi động rồi hạ lại sau khung hình đầu.
let limit = 2;
export function setAssetConcurrency(n) { limit = Math.max(1, n | 0); pump(); }
export function observeAssetLoading(callback) { observer = callback; }
export function assetProgress(path, loaded = 0, total = 0, done = false) {
  observer?.(path, loaded, total, done);
}
export function prioritizeAsset(path) { priorities.set(path, 1); }
export function scheduleAsset(task, path = '', priority = 0) {
  return new Promise((resolve, reject) => {
    waiting.push({ task, resolve, reject, path, priority });
    pump();
  });
}
function pump() {
  while (active < limit && waiting.length) {
    waiting.sort((a, b) => (priorities.get(b.path) ?? b.priority) - (priorities.get(a.path) ?? a.priority));
    const job = waiting.shift(); active++;
    Promise.resolve().then(job.task).then(job.resolve, job.reject).finally(() => {
      active--;
      // Give input/render a turn between downloads and GLB decoding jobs.
      setTimeout(pump, 0);
    });
  }
}
export function readAssetJSON(path) {
  assetProgress(path);
  return scheduleAsset(async () => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Không tải được ${path}: HTTP ${response.status}`);
    const total = response.headers?.get('content-encoding') ? 0 : Number(response.headers?.get('content-length')) || 0;
    if (!response.body?.getReader) {
      const data = await response.json(); assetProgress(path, total, total, true); return data;
    }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let text = '', loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.byteLength; text += decoder.decode(value, { stream: true });
      assetProgress(path, loaded, total);
    }
    text += decoder.decode();
    const data = JSON.parse(text);
    assetProgress(path, loaded, total, true);
    return data;
  });
}
