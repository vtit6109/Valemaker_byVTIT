// Shared mutation guard for auth and saves; count actual streamed bytes.
export function jsonGuard(options, { methods, maxBytes, bodyKey, emptyBody = () => false }) {
  let loopbackAppOrigin;
  if (!options.production && options.publicAppOrigin) {
    const appUrl = new URL(options.publicAppOrigin);
    if (['localhost', '127.0.0.1'].includes(appUrl.hostname)) {
      appUrl.hostname = appUrl.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
      loopbackAppOrigin = appUrl.origin;
    }
  }
  return async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (!methods.includes(c.req.method)) return next();
    const contentType = c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return c.json({ error: 'Cần gửi dữ liệu JSON.' }, 415);
    const origin = c.req.header('Origin');
    const allowedOrigin = origin === options.publicAppOrigin || (!options.production
      && (origin === new URL(c.req.url).origin || origin === loopbackAppOrigin));
    if (origin !== undefined && !allowedOrigin) {
      return c.json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' }, 403);
    }
    const reader = c.req.raw.body?.getReader();
    let size = 0;
    const chunks = [];
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) {
            void reader.cancel().catch(() => {});
            return c.json({ error: `Dữ liệu vượt quá ${maxBytes / 1024} KB.` }, 413);
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
    }
    const text = Buffer.concat(chunks, size).toString('utf8');
    let depth = 0, inString = false, escaped = false;
    for (const char of text) {
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === '{' || char === '[') {
        if (++depth > 64) return c.json({ error: 'Dữ liệu lồng quá sâu.' }, 400);
      } else if (char === '}' || char === ']') depth--;
    }
    let body;
    try {
      body = size === 0 && emptyBody(c) ? {} : JSON.parse(text);
    } catch { return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'Dữ liệu JSON cần là một đối tượng.' }, 400);
    }
    c.set(bodyKey, body);
    return next();
  };
}
