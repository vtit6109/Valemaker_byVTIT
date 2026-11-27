export class SaveApiError extends Error {
  constructor(message, { status = 0, code = 'http', revision, updatedAt } = {}) {
    super(message);
    this.name = 'SaveApiError';
    Object.assign(this, { status, code, revision, updatedAt });
  }
}

export function createSaveApi(fetchImpl = globalThis.fetch, { timeoutMs = 10000, farmId = null } = {}) {
  // T-060: mỗi nông trại một bản lưu; không có farmId → máy chủ dùng nông trại đầu tiên.
  const url = farmId === null ? '/api/save' : `/api/save?farm=${encodeURIComponent(farmId)}`;
  async function request(body, keepalive = false) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, {
            method: body === undefined ? 'GET' : 'PUT', credentials: 'same-origin', cache: 'no-store',
            signal: controller.signal,
            ...(body === undefined ? {} : {
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive,
            }),
          });
          if (body === undefined && response.status === 404) return null;
          let data;
          try { data = await response.json(); } catch { /* Proxy or invalid response. */ }
          const validMeta = data && Number.isSafeInteger(data.revision) && data.revision >= 1
            && typeof data.updatedAt === 'string' && Number.isFinite(Date.parse(data.updatedAt));
          if (response.status === 409) {
            if (!validMeta && !(data?.revision === null && data?.updatedAt === null)) {
              throw new SaveApiError('Phản hồi máy chủ không hợp lệ.', { code: 'response' });
            }
            throw new SaveApiError('Nông trại đã được lưu ở nơi khác', { status: 409, revision: data.revision, updatedAt: data.updatedAt });
          }
          if (!response.ok) throw new SaveApiError(data?.error || 'Chưa lưu được lên máy chủ.', { status: response.status });
          if (!validMeta || (body === undefined && (!data.save || typeof data.save !== 'object' || Array.isArray(data.save)))) {
            throw new SaveApiError('Bản lưu hoặc phản hồi máy chủ không hợp lệ.', { code: 'response' });
          }
          return data;
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new SaveApiError('Máy chủ phản hồi quá lâu.', { code: 'timeout' }));
            controller.abort();
          }, timeoutMs);
        }),
      ]);
    } catch (error) {
      if (error instanceof SaveApiError) throw error;
      throw new SaveApiError('Chưa kết nối được máy chủ.', { code: 'network' });
    } finally { clearTimeout(timer); }
  }
  return {
    load: () => request(),
    put: (save, baseRevision, { keepalive = false } = {}) => request({ save, baseRevision }, keepalive),
  };
}
