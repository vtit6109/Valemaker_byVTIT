import { createHash, randomBytes } from 'node:crypto';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { authSql } from './queries.js';

export const hashToken = token => createHash('sha256').update(token).digest('hex');
export const publicUser = row => ({ id: row.id, username: row.username, email: row.email });

export function createSessions(db, { production = false, sessionTtlDays = 30, now = Date.now } = {}) {
  const cookieName = production ? '__Host-myfarm_session' : 'myfarm_session';
  const maxAge = sessionTtlDays * 86400;
  const cookieOptions = { httpOnly: true, sameSite: 'Lax', path: '/', secure: production };
  const readToken = c => {
    const token = getCookie(c, cookieName);
    return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  };
  const clearCookie = c => deleteCookie(c, cookieName, cookieOptions);
  return {
    newSession() {
      const token = randomBytes(32).toString('base64url');
      return { token, idHash: hashToken(token), expiresAt: new Date(now() + maxAge * 1000) };
    },
    setCookie(c, token) { setCookie(c, cookieName, token, { ...cookieOptions, maxAge }); },
    async logout(c) {
      const token = readToken(c);
      if (token) await db.query(authSql.deleteSession, [hashToken(token)]);
      clearCookie(c);
    },
    async requireUser(c, next) {
      const token = readToken(c);
      if (token) {
        const params = [hashToken(token), new Date(now())];
        await db.query(authSql.deleteExpired, params);
        const result = await db.query(authSql.sessionUser, params);
        if (result.rows[0]) {
          c.set('user', publicUser(result.rows[0]));
          return next();
        }
      }
      if (getCookie(c, cookieName) !== undefined) clearCookie(c);
      return c.json({ error: 'Bạn chưa đăng nhập.' }, 401);
    },
  };
}

export function requireUser(db, options) {
  return createSessions(db, options).requireUser;
}
