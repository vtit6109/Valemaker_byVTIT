import pg from 'pg';
import { assertDatabaseUrl, assertConnectedDatabase } from './config.js';

export function createDatabase(config, Pool = pg.Pool) {
  // Bảo vệ cả caller không đi qua readConfig, trước khi tạo bất kỳ kết nối nào.
  assertDatabaseUrl(config.databaseUrl, config.production);
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10000,
    statement_timeout: 10000,
  });
  // Lỗi từ kết nối nhàn rỗi không làm sập process và không lộ connection string.
  pool.on('error', () => console.error('Kết nối PostgreSQL nhàn rỗi gặp lỗi.'));
  const verified = new WeakSet();
  async function connect() {
    const client = await pool.connect();
    try {
      // Mỗi kết nối mới đều được kiểm, kể cả kết nối thay thế sau khi mất mạng.
      if (!verified.has(client)) {
        await assertConnectedDatabase(client, config.production);
        verified.add(client);
      }
      return client;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }
  async function query(sql, params) {
    const client = await connect();
    try { return await client.query(sql, params); }
    finally { client.release(); }
  }
  return {
    // Migration cũng phải lấy kết nối qua guard, không lộ pool chưa kiểm.
    pool: { connect },
    async verifyDatabase() {
      const client = await connect();
      client.release();
    },
    query(sql, params = []) {
      if (!Array.isArray(params)) throw new TypeError('Tham số truy vấn phải là một mảng.');
      return query(sql, params);
    },
    close: () => pool.end(),
  };
}
