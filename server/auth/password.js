import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
export const MAX_CONCURRENT_SCRYPT = 6;
let activeScrypt = 0;
export class ScryptBusyError extends Error {}
export function activeScryptCount() { return activeScrypt; }
async function derive(...args) {
  if (activeScrypt >= MAX_CONCURRENT_SCRYPT) throw new ScryptBusyError();
  activeScrypt++;
  try { return await scryptAsync(...args); } finally { activeScrypt--; }
}
const defaults = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, defaults);
  return `scrypt$${defaults.N}$${defaults.r}$${defaults.p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltHex, keyHex] = parts;
  const N = Number(n), R = Number(r), P = Number(p);
  // Giới hạn cả tham số từ DB để chuỗi hỏng không cấp phát tùy ý.
  if (![16384, 32768, 65536].includes(N) || !Number.isInteger(R) || R < 1 || R > 8
      || !Number.isInteger(P) || P < 1 || P > 2 || !/^[a-f0-9]{32}$/.test(saltHex)
      || !/^[a-f0-9]{128}$/.test(keyHex)) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await derive(password, Buffer.from(saltHex, 'hex'), expected.length,
    { N, r: R, p: P, maxmem: defaults.maxmem });
  return timingSafeEqual(actual, expected);
}
