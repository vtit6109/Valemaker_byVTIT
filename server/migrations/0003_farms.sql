-- T-060: nhiều nông trại trong 1 tài khoản. Mỗi nông trại một bản lưu riêng.
-- Bảng saves cũ giữ nguyên làm bản sao lưu (không xóa dữ liệu); bản lưu cũ được chép sang nông trại thứ nhất.
CREATE TABLE farms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Ô 1..5: UNIQUE chặn tạo quá giới hạn hoặc tạo trùng nông trại đầu tiên khi hai yêu cầu chạy cùng lúc.
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 5),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, slot)
);
CREATE INDEX farms_user_id_idx ON farms(user_id, id);

CREATE TABLE farm_saves (
  farm_id bigint PRIMARY KEY REFERENCES farms(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version >= 1),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO farms (user_id, slot, name) SELECT user_id, 1, 'Nông trại 1' FROM saves ORDER BY user_id;
INSERT INTO farm_saves (farm_id, version, revision, data, updated_at)
  SELECT f.id, s.version, s.revision, s.data, s.updated_at FROM saves s JOIN farms f ON f.user_id = s.user_id AND f.slot = 1;
