// Epoch time for game state. Animation/frame timers continue to use performance.now().
export const DEBUG_TIME_KEY = 'myfarm_debug_time_offset';
let offsetMs = 0;

function parseOffset(raw) {
  const saved = raw === null ? 0 : Number(raw);
  if ((raw !== null && raw.trim() === '') || !Number.isSafeInteger(saved) || saved < 0) {
    throw new RangeError('Offset thời gian không hợp lệ.');
  }
  return saved;
}

function recoverOffset(error) {
  offsetMs = 0;
  console.warn('Không đọc được offset thời gian; dùng 0 trong RAM.', error);
  try { globalThis.localStorage?.removeItem(DEBUG_TIME_KEY); } catch { /* Storage may be blocked. */ }
}

// Read once at startup: rendering/gameplay must never depend on storage access.
try {
  if (!globalThis.localStorage) throw new Error('Không có bộ nhớ để giữ mốc thời gian.');
  offsetMs = parseOffset(globalThis.localStorage.getItem(DEBUG_TIME_KEY));
} catch (error) { recoverOffset(error); }

globalThis.addEventListener?.('storage', event => {
  if (event.key !== DEBUG_TIME_KEY && event.key !== null) return;
  try {
    if (event.storageArea && event.storageArea !== globalThis.localStorage) return;
    // Valid changes/deletion in another tab must not rewind this session.
    offsetMs = Math.max(offsetMs, parseOffset(event.newValue));
  } catch (error) {
    console.warn('Không đọc được offset thời gian từ tab khác; giữ nguyên offset hiện tại.', error);
  }
});

export function getTimeOffset() { return offsetMs; }

export function gameNow() { return Date.now() + offsetMs; }

export function advanceGameTime(ms) {
  if (!Number.isSafeInteger(ms) || ms <= 0) throw new RangeError('Chỉ được tua thời gian về phía trước.');
  const next = getTimeOffset() + ms;
  if (!Number.isSafeInteger(next) || !Number.isSafeInteger(gameNow() + ms)) throw new RangeError('Thời gian vượt giới hạn lưu trữ.');
  if (!globalThis.localStorage) throw new Error('Không có bộ nhớ để giữ mốc thời gian.');
  // Persist first: a storage failure must not create game timestamps lost on reload.
  globalThis.localStorage.setItem(DEBUG_TIME_KEY, String(next));
  offsetMs = next;
  return gameNow();
}

// Call only after deleting the save, then reload. Keep this session's clock monotone.
export function clearDebugTime() { globalThis.localStorage.removeItem(DEBUG_TIME_KEY); }
