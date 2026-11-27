import { authSql } from '../../server/auth/queries.js';

// Adapter mô phỏng trạng thái, không mở port/DB. Test DB thật kiểm SQL/ràng buộc riêng.
export function createAuthMemoryDb() {
  const users = new Map(), sessions = new Map(), calls = [];
  let nextId = 1;
  return {
    users, sessions, calls,
    async query(sql, params) {
      calls.push([sql, params]);
      if (sql === authSql.register) {
        const [username, password_hash, email, hash, expires_at] = params;
        for (const user of users.values()) {
          const duplicateName = user.username.toLowerCase() === username.toLowerCase();
          const duplicateEmail = email && user.email?.toLowerCase() === email.toLowerCase();
          if (duplicateName || duplicateEmail) {
            throw Object.assign(new Error('Trùng dữ liệu giả lập'), {
              code: '23505', constraint: duplicateName ? 'users_username_lower_unique' : 'users_email_lower_unique',
            });
          }
        }
        const user = { id: String(nextId++), username, password_hash, email };
        users.set(user.id, user);
        sessions.set(hash, { user_id: user.id, expires_at });
        return { rows: [{ ...user }] };
      }
      if (sql === authSql.findUser) return { rows: [...users.values()].filter(u => u.username.toLowerCase() === params[0]) };
      if (sql === authSql.insertSession) {
        sessions.set(params[0], { user_id: params[1], expires_at: params[2] });
      } else if (sql === authSql.deleteSession) sessions.delete(params[0]);
      else if (sql === authSql.deleteExpired) {
        if (sessions.get(params[0])?.expires_at <= params[1]) sessions.delete(params[0]);
      } else if (sql === authSql.sessionUser) {
        const session = sessions.get(params[0]);
        return { rows: session?.expires_at > params[1] && users.has(session.user_id) ? [users.get(session.user_id)] : [] };
      } else if (sql !== 'SELECT 1') throw new Error('Test chưa mô phỏng câu SQL này.');
      return { rows: [] };
    },
  };
}
