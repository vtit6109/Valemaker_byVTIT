// Chỉ lỗi do guard tự tạo mới được in khi khởi động; không in lỗi gốc từ pg.
export class DatabaseGuardError extends Error {}

export function assertDatabaseUrl(databaseUrl, production = false) {
  let url;
  try { url = new URL(databaseUrl); } catch {
    throw new DatabaseGuardError('Cần URL PostgreSQL hợp lệ có tên database.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
    throw new DatabaseGuardError('Cần URL PostgreSQL hợp lệ có tên database.');
  }
  const expected = production ? 'myfarm_prod' : 'myfarm_test';
  if (url.pathname !== `/${expected}` || [...url.searchParams.keys()]
    .some(key => ['database', 'dbname'].includes(key.toLowerCase()))) {
    throw new DatabaseGuardError(`Môi trường ${production ? 'production' : 'ngoài production'} chỉ được phép dùng database ${expected}. Kiểm tra lại cấu hình.`);
  }
}

export async function assertConnectedDatabase(db, production = false) {
  const expected = production ? 'myfarm_prod' : 'myfarm_test';
  const result = await db.query('SELECT current_database() AS name', []);
  if (result.rows[0]?.name !== expected) {
    throw new DatabaseGuardError(`Database thực tế không đúng ${expected}. Từ chối khởi động hoặc truy vấn để bảo vệ database dùng chung.`);
  }
}

// Không đọc .env ở đây: entry chạy bằng node --env-file=.env.
// Nhận env riêng để test không phụ thuộc cấu hình thật của máy.
export function readConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const databaseVariable = production ? 'DATABASE_URL_PROD' : 'DATABASE_URL_TEST';
  const databaseUrl = production
    ? env.DATABASE_URL_PROD
    : env.DATABASE_URL_TEST || env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(`Thiếu biến ${databaseVariable}${production ? '' : ' (hoặc DATABASE_URL)'}.`);
  }
  assertDatabaseUrl(databaseUrl, production);
  const port = Number(env.PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || [3000, 3001, 5432].includes(port)) {
    throw new Error('PORT phải là số nguyên từ 1 đến 65535, không dùng 3000, 3001 hoặc 5432.');
  }
  const sessionTtlDays = Number(env.SESSION_TTL_DAYS ?? 30);
  if (!Number.isInteger(sessionTtlDays) || sessionTtlDays < 1 || sessionTtlDays > 400) {
    throw new Error('SESSION_TTL_DAYS phải là số nguyên từ 1 đến 400.');
  }
  let publicAppOrigin;
  if (production && !env.PUBLIC_APP_URL) {
    throw new Error('Thiếu biến PUBLIC_APP_URL khi NODE_ENV=production.');
  }
  if (env.PUBLIC_APP_URL) {
    let appUrl;
    try { appUrl = new URL(env.PUBLIC_APP_URL); } catch {
      throw new Error('PUBLIC_APP_URL phải là URL HTTP hoặc HTTPS hợp lệ.');
    }
    if (!['http:', 'https:'].includes(appUrl.protocol) || appUrl.username || appUrl.password) {
      throw new Error('PUBLIC_APP_URL phải là URL HTTP hoặc HTTPS hợp lệ.');
    }
    publicAppOrigin = appUrl.origin;
  }
  return { production, port, databaseUrl, sessionTtlDays, publicAppOrigin };
}

// Migration của giai đoạn này tuyệt đối chỉ được chạy trên database thử nghiệm.
export function assertTestDatabaseUrl(databaseUrl) {
  let url;
  try { url = new URL(databaseUrl); } catch {
    throw new Error('Migration yêu cầu URL PostgreSQL hợp lệ của myfarm_test.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.pathname !== '/myfarm_test'
      || url.searchParams.has('dbname') || url.searchParams.has('database')) {
    throw new Error('Migration chỉ được phép dùng database myfarm_test.');
  }
}
