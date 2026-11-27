const reserved = new Set(['admin', 'administrator', 'root', 'system', 'myfarm', 'support', 'moderator', 'api']);

export function normalizeUsername(value) {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

export function validateUsername(value) {
  if (typeof value !== 'string' || !/^[a-z0-9_.]{3,20}$/i.test(value)) {
    return 'Tên đăng nhập cần 3–20 ký tự: chữ, số, _ hoặc dấu chấm.';
  }
  if (reserved.has(normalizeUsername(value))) return 'Tên đăng nhập này được dành riêng.';
  return null;
}

export function validatePassword(value, username) {
  if (typeof value !== 'string' || [...value].length < 8 || [...value].length > 72 || !value.trim()) {
    return 'Mật khẩu cần 8–72 ký tự và không toàn khoảng trắng.';
  }
  if (value.toLowerCase() === normalizeUsername(username)) return 'Mật khẩu không được trùng tên đăng nhập.';
  return null;
}

export function normalizeEmail(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;
}

export function validateEmail(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    return 'Email chưa đúng định dạng.';
  }
  return null;
}
