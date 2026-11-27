const windowMs = 15 * 60 * 1000;
const maxKeys = 10_000;
const maxKeysPerIp = 100;

// Đếm mọi yêu cầu đăng ký trước đọc body/hash/SQL, không reset khi thành công.
export function createRegisterLimiter(now = Date.now) {
  const attempts = new Map();
  const registerWindowMs = 60 * 60 * 1000;
  let nextSweep = 0;
  return {
    take(ip) {
      const time = now();
      if (time >= nextSweep) {
        for (const [key, value] of attempts) if (value.until <= time) attempts.delete(key);
        nextSweep = time + 60_000;
      }
      let entry = attempts.get(ip);
      if (entry && entry.until <= time) { attempts.delete(ip); entry = undefined; }
      if (!entry) {
        if (attempts.size >= maxKeys) attempts.delete(attempts.keys().next().value);
        entry = { count: 0, until: time + registerWindowMs };
        attempts.set(ip, entry);
      }
      if (entry.count >= 5) return Math.max(1, Math.ceil((entry.until - time) / 1000));
      entry.count++;
      return 0;
    },
  };
}

export function createLoginLimiter(now = Date.now) {
  const attempts = new Map();
  const keysByIp = new Map();
  let nextSweep = 0;
  function remove(key) {
    const entry = attempts.get(key);
    if (!entry) return;
    attempts.delete(key);
    const keys = keysByIp.get(entry.ip);
    keys.delete(key);
    if (!keys.size) keysByIp.delete(entry.ip);
  }
  function sweep() {
    if (now() < nextSweep) return;
    for (const [key, value] of attempts) if (value.until <= now()) remove(key);
    nextSweep = now() + 60_000;
  }
  function get(key) {
    sweep();
    const entry = attempts.get(key);
    if (entry && entry.until <= now()) { remove(key); return undefined; }
    return entry;
  }
  // One IP that fills its own quota waits; evicting its keys would let it reset its own lockouts.
  function ipWait(ip) {
    const ipKeys = keysByIp.get(ip);
    if (!(ipKeys?.size >= maxKeysPerIp)) return 0;
    return Math.max(1, Math.ceil((attempts.get(ipKeys.values().next().value).until - now()) / 1000));
  }
  return {
    wait(ip, username) {
      const key = JSON.stringify([ip, username]);
      const entry = get(key);
      if (entry?.count >= 5) return Math.max(1, Math.ceil((entry.until - now()) / 1000));
      return entry ? 0 : ipWait(ip);
    },
    fail(ip, username) {
      const key = JSON.stringify([ip, username]);
      let entry = get(key);
      if (!entry) {
        // Đầy toàn cục: loại khóa cũ nhất, không chặn người mới. Đầy theo IP: chỉ IP đó chờ.
        const blocked = ipWait(ip);
        if (blocked) return blocked;
        if (attempts.size >= maxKeys) remove(attempts.keys().next().value);
        entry = { ip, count: 0, until: now() + windowMs };
        attempts.set(key, entry);
        if (!keysByIp.has(ip)) keysByIp.set(ip, new Set());
        keysByIp.get(ip).add(key);
      }
      entry.count++;
      return entry.count > 5 ? Math.max(1, Math.ceil((entry.until - now()) / 1000)) : 0;
    },
    reset(ip, username) { remove(JSON.stringify([ip, username])); },
  };
}
