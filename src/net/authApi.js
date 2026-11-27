export class AuthApiError extends Error {
  constructor(message, { status = 0, retryAfter = 0, code = 'http' } = {}) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.retryAfter = retryAfter;
    this.code = code;
  }
}

/** No browser state: inject fetch for Node tests. Timeouts also cover reading the body. */
export function createAuthApi(fetchImpl = globalThis.fetch, { timeoutMs = 10000, meTimeoutMs = 3000 } = {}) {
  async function request(action, body, timeout) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(`/api/auth/${action}`, {
            method: body === undefined ? 'GET' : 'POST',
            credentials: 'same-origin', cache: 'no-store',
            ...(body === undefined ? {} : {
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            }),
            signal: controller.signal,
          });
          if (action === 'me' && response.status === 401) return null;
          if (response.status === 204 && action === 'logout') return null;
          let data;
          try { data = await response.json(); } catch { /* A stopped API may return an HTML proxy error. */ }
          if (!response.ok) {
            const seconds = Number(data?.retryAfter ?? response.headers.get('Retry-After'));
            throw new AuthApiError(typeof data?.error === 'string' ? data.error : 'Máy chủ chưa xử lý được yêu cầu. Hãy thử lại.', {
              status: response.status, retryAfter: Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0,
            });
          }
          const user = data?.user;
          if (!user || typeof user.id !== 'string' || typeof user.username !== 'string' || !user.username) {
            throw new AuthApiError('Phản hồi máy chủ chưa hợp lệ. Hãy thử lại.', { code: 'response' });
          }
          return { id: user.id, username: user.username, email: user.email ?? null };
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new AuthApiError('Máy chủ phản hồi quá lâu. Hãy thử lại.', { code: 'timeout' }));
            controller.abort();
          }, timeout);
        }),
      ]);
    } catch (error) {
      if (error instanceof AuthApiError) throw error;
      throw new AuthApiError('Chưa kết nối được máy chủ – bạn vẫn chơi khách được', { code: 'network' });
    } finally { clearTimeout(timer); }
  }
  return {
    me: () => request('me', undefined, meTimeoutMs),
    login: ({ username, password }) => request('login', { username, password }, timeoutMs),
    register: ({ username, password, email }) => request('register', { username, password, email }, timeoutMs),
    logout: () => request('logout', {}, timeoutMs),
  };
}
