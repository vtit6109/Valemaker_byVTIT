import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readConfig, assertTestDatabaseUrl } from './config.js';
import { createDatabase } from './db.js';

const migrationDirectory = new URL('./migrations/', import.meta.url);
const migrationLock = 8040001;

export async function runMigrations(db, { production = false, prodFlag = false } = {}) {
  if (production !== prodFlag) throw new Error('Migration production yêu cầu NODE_ENV=production và cờ --prod cùng lúc.');
  const expected = production ? 'myfarm_prod' : 'myfarm_test';
  const names = (await readdir(migrationDirectory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  const client = await db.pool.connect();
  const applied = [];
  let migrationFile;
  try {
    // Kiểm tra DB thực tế trước mọi DDL, kể cả khi caller không dùng readConfig.
    const result = await client.query('SELECT current_database() AS name', []);
    if (result.rows[0]?.name !== expected) {
      throw new Error(`Migration chỉ được phép dùng database ${expected}.`);
    }
    await client.query('BEGIN', []);
    await client.query('SELECT pg_advisory_xact_lock($1)', [migrationLock]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`, []);
    await client.query('COMMIT', []);
    for (const name of names) {
      migrationFile = name;
      const sql = await readFile(new URL(name, migrationDirectory), 'utf8');
      await client.query('BEGIN', []);
      // Cùng lock cho mọi process: hai lần migrate đồng thời không chạy trùng file.
      await client.query('SELECT pg_advisory_xact_lock($1)', [migrationLock]);
      const existing = await client.query('SELECT name FROM schema_migrations WHERE name = $1', [name]);
      if (existing.rows.length === 0) {
        // Chỉ SQL tĩnh từ file migration trong repo; mọi giá trị động đều qua params.
        await client.query(sql, []);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        applied.push(name);
      }
      await client.query('COMMIT', []);
    }
    return applied;
  } catch (error) {
    await client.query('ROLLBACK', []).catch(() => {});
    error.migrationFile = migrationFile;
    throw error;
  } finally {
    client.release();
  }
}

export function migrationFailureMessage(error, production = false) {
  const code = typeof error?.code === 'string' && /^(?:[0-9A-Z]{5}|E[A-Z_]{2,30})$/.test(error.code)
    ? error.code : 'UNKNOWN';
  const file = typeof error?.migrationFile === 'string' && /^\d+_[a-z0-9_]+\.sql$/.test(error.migrationFile)
    ? error.migrationFile : 'chưa bắt đầu file SQL';
  return `Migration thất bại. Mã lỗi: ${code}; file: ${file}. Kiểm tra kết nối/quyền trên ${production ? 'myfarm_prod' : 'myfarm_test'} và file SQL.`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let db;
  const production = process.env.NODE_ENV === 'production';
  const prodFlag = process.argv.slice(2).includes('--prod');
  try {
    const config = readConfig();
    assertTestDatabaseUrl(config.databaseUrl, production, prodFlag);
    db = createDatabase(config);
    const applied = await runMigrations(db, { production, prodFlag });
    console.log(`Migration ${production ? 'myfarm_prod' : 'myfarm_test'} hoàn tất: ${applied.length} migration mới.`);
  } catch (error) {
    // Không in lỗi từ pg vì có thể chứa thông tin kết nối hoặc dữ liệu.
    try {
      assertTestDatabaseUrl(readConfig().databaseUrl, production, prodFlag);
    } catch (configError) { console.error(configError.message); }
    console.error(migrationFailureMessage(error, production));
    process.exitCode = 1;
  } finally {
    if (db) await db.close();
  }
}
