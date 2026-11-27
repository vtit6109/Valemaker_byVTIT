// SQL tĩnh; mọi giá trị từ request/session đều truyền riêng qua params.
export const authSql = {
  register: `WITH new_user AS (
    INSERT INTO users (username, password_hash, email) VALUES ($1, $2, $3)
    RETURNING id, username, email
  ), new_session AS (
    INSERT INTO sessions (id_hash, user_id, expires_at)
    SELECT $4, id, $5 FROM new_user RETURNING user_id
  ) SELECT id, username, email FROM new_user JOIN new_session ON id = user_id`,
  findUser: 'SELECT id, username, email, password_hash FROM users WHERE lower(username) = $1',
  insertSession: 'INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1, $2, $3)',
  deleteSession: 'DELETE FROM sessions WHERE id_hash = $1',
  deleteExpired: 'DELETE FROM sessions WHERE id_hash = $1 AND expires_at <= $2',
  sessionUser: `SELECT users.id, users.username, users.email FROM sessions
    JOIN users ON users.id = sessions.user_id WHERE sessions.id_hash = $1 AND sessions.expires_at > $2`,
};
