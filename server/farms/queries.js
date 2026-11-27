// T-060: nông trại của tài khoản (tối đa FARM_LIMIT ô) và bản lưu theo nông trại.
export const FARM_LIMIT = 5;
export const farmSql = {
  list: `SELECT f.id, f.name, f.created_at, s.updated_at FROM farms f
    LEFT JOIN farm_saves s ON s.farm_id = f.id WHERE f.user_id = $1 ORDER BY f.id`,
  // Chỉ khi tài khoản chưa có nông trại nào (ô 1 UNIQUE chặn hai yêu cầu cùng lúc).
  ensureFirst: `INSERT INTO farms (user_id, slot, name) SELECT $1, 1, $2
    WHERE NOT EXISTS (SELECT 1 FROM farms WHERE user_id = $1) ON CONFLICT (user_id, slot) DO NOTHING`,
  create: `INSERT INTO farms (user_id, slot, name)
    SELECT $1, s, $2 FROM generate_series(1, ${FARM_LIMIT}) AS s
    WHERE s NOT IN (SELECT slot FROM farms WHERE user_id = $1) ORDER BY s LIMIT 1
    ON CONFLICT (user_id, slot) DO NOTHING RETURNING id, name, created_at`,
  count: 'SELECT count(*)::int AS count FROM farms WHERE user_id = $1',
  rename: 'UPDATE farms SET name = $3 WHERE id = $2 AND user_id = $1 RETURNING id, name, created_at',
  owned: 'SELECT id, name FROM farms WHERE id = $2 AND user_id = $1',
  first: 'SELECT id, name FROM farms WHERE user_id = $1 ORDER BY id LIMIT 1',
  // Không xóa nông trại cuối cùng; bản lưu xóa theo ON DELETE CASCADE.
  // FOR UPDATE khóa mọi nông trại của tài khoản: hai lệnh xóa cùng lúc chạy lần lượt, cái sau thấy còn 1 và dừng.
  remove: `WITH locked AS (SELECT id FROM farms WHERE user_id = $1 FOR UPDATE)
    DELETE FROM farms WHERE id = $2 AND user_id = $1 AND (SELECT count(*) FROM locked) > 1 RETURNING id`,
};
export const farmSaveSql = {
  read: 'SELECT data, revision, updated_at FROM farm_saves WHERE farm_id = $1',
  // One conditional write, including first-save races. Never update after a prior read.
  write: `WITH updated AS (
    UPDATE farm_saves SET version = $2, data = $3::jsonb, revision = revision + 1,
      updated_at = clock_timestamp()
    WHERE farm_id = $1 AND revision = $4
    RETURNING revision, updated_at
  ), created AS (
    INSERT INTO farm_saves (farm_id, version, data)
    SELECT $1, $2, $3::jsonb WHERE $4::bigint IS NULL
    ON CONFLICT (farm_id) DO NOTHING
    RETURNING revision, updated_at
  ) SELECT * FROM updated UNION ALL SELECT * FROM created`,
};
export const DEFAULT_FARM_NAME = 'Nông trại 1';
