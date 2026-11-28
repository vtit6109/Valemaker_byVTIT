import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import { readConfig, DatabaseGuardError } from './config.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';

export function getClientIp(socketIp, headers, trustProxy = '') {
  const forwarded = headers.get('CF-Connecting-IP');
  return trustProxy === 'cloudflare' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socketIp)
    && forwarded && isIP(forwarded) ? forwarded : socketIp;
}

export async function startApi(config, { db = createDatabase(config), serveApi = serve } = {}) {
  try {
    // Phải xác nhận DB thực tế trước khi mở cổng hoặc nhận request.
    await db.verifyDatabase();
    const app = createApp(db, { ...config, getClientIp: c => getClientIp(getConnInfo(c).remote.address, c.req.raw.headers, config.trustProxy) });
    const server = serveApi({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, () => {
      console.log(`API ValeMaker đang chạy tại http://127.0.0.1:${config.port}`);
    });
    server.on('error', async () => {
      console.error('Không thể mở API ValeMaker. Kiểm tra PORT và quyền mở cổng.');
      await db.close();
      process.exitCode = 1;
    });
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      server.close(async () => { await db.close(); });
      server.closeIdleConnections();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return server;
  } catch (error) {
    await db.close();
    throw error;
  }
}

export function startupFailureMessage(error) {
  return error instanceof DatabaseGuardError ? error.message
    : 'Không thể khởi động API ValeMaker. Kiểm tra kết nối và quyền trên database ValeMaker đã cấu hình.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let config;
  try { config = readConfig(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  if (config) {
    try { await startApi(config); }
    catch (error) {
      console.error(startupFailureMessage(error));
      process.exitCode = 1;
    }
  }
}
