import { validateUsername, validatePassword, validateEmail, normalizeUsername, normalizeEmail } from './rules.js';
import { hashPassword, verifyPassword } from './password.js';
import { authSql } from './queries.js';
import { createSessions, publicUser } from './session.js';
import { createLoginLimiter, createRegisterLimiter } from './rateLimit.js';
import { jsonGuard } from '../jsonGuard.js';

const loginError = 'Sai tên đăng nhập hoặc mật khẩu';

export function addAuthRoutes(app, db, options = {}) {
  const sessions = createSessions(db, options);
  const limiter = createLoginLimiter(options.now);
  const registerLimiter = createRegisterLimiter(options.now);
  // Hash giả cùng tham số: tên không tồn tại vẫn chạy scrypt, không có đường trả sớm.
  let dummyHash;
  const blocked = (c, seconds) => {
    c.header('Retry-After', String(seconds));
    return c.json({ error: 'Thử đăng nhập quá nhiều lần. Vui lòng chờ.', retryAfter: seconds }, 429);
  };

  app.use('/api/auth/register', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (c.req.method !== 'POST') return next();
    // Chỉ địa chỉ socket; không tin header IP do client tự gửi.
    const seconds = registerLimiter.take(options.getClientIp?.(c) ?? 'unknown');
    if (seconds) {
      c.header('Retry-After', String(seconds));
      return c.json({ error: 'Thử đăng ký quá nhiều lần. Vui lòng chờ.', retryAfter: seconds }, 429);
    }
    return next();
  });

  app.use('/api/auth/*', jsonGuard(options, {
    methods: ['POST'], maxBytes: 16 * 1024, bodyKey: 'authBody',
    emptyBody: c => c.req.path === '/api/auth/logout',
  }));

  app.post('/api/auth/register', async c => {
    const { username, password, email } = c.get('authBody');
    const error = validateUsername(username) || validatePassword(password, username) || validateEmail(email);
    if (error) return c.json({ error }, 400);
    const passwordHash = await hashPassword(password);
    const session = sessions.newSession();
    let result;
    try {
      // User và session được tạo nguyên tử trong một câu SQL.
      result = await db.query(authSql.register, [username, passwordHash, normalizeEmail(email), session.idHash, session.expiresAt]);
    } catch (error) {
      if (error.code === '23505' && ['users_email_lower_unique', 'users_username_lower_unique'].includes(error.constraint)) {
        return c.json({ error: error.constraint === 'users_email_lower_unique'
          ? 'Email đã được sử dụng.' : 'Tên đăng nhập đã được sử dụng.' }, 409);
      }
      throw error;
    }
    sessions.setCookie(c, session.token);
    return c.json({ user: publicUser(result.rows[0]) }, 201);
  });

  app.post('/api/auth/login', async c => {
    const { username, password } = c.get('authBody');
    // Tên sai định dạng không được chiếm chỗ trong bộ đếm.
    if (validateUsername(username)) return c.json({ error: loginError }, 401);
    // Chỉ dùng địa chỉ socket do entry cung cấp, không tin X-Forwarded-For từ client.
    const ip = options.getClientIp?.(c) ?? 'unknown';
    const normalized = normalizeUsername(username);
    const seconds = limiter.wait(ip, normalized);
    if (seconds) return blocked(c, seconds);
    if (typeof password !== 'string' || [...password].length > 72) {
      const wait = limiter.fail(ip, normalized);
      return wait ? blocked(c, wait) : c.json({ error: loginError }, 401);
    }
    const result = await db.query(authSql.findUser, [normalized]);
    const user = result.rows[0];
    dummyHash ??= hashPassword('ValeMaker dummy password for timing').catch(error => {
      dummyHash = undefined;
      throw error;
    });
    const fallbackHash = await dummyHash;
    const valid = await verifyPassword(password, user?.password_hash || fallbackHash);
    if (!user?.password_hash || !valid) {
      const wait = limiter.fail(ip, normalized);
      return wait ? blocked(c, wait) : c.json({ error: loginError }, 401);
    }
    const session = sessions.newSession();
    await db.query(authSql.insertSession, [session.idHash, user.id, session.expiresAt]);
    limiter.reset(ip, normalized);
    sessions.setCookie(c, session.token);
    return c.json({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', async c => {
    await sessions.logout(c);
    return c.body(null, 204);
  });
  app.get('/api/auth/me', sessions.requireUser, c => c.json({ user: c.get('user') }));
}
