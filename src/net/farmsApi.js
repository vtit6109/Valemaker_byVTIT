// T-060: danh sách/tạo/đổi tên/xóa nông trại của tài khoản.
export class FarmsApiError extends Error {
  constructor(message, status = 0) { super(message); this.name = 'FarmsApiError'; this.status = status; }
}

export function createFarmsApi(fetchImpl = globalThis.fetch, { timeoutMs = 10000 } = {}) {
  async function request(path, method = 'GET', body) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(path, { method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    } catch { throw new FarmsApiError(controller.signal.aborted ? 'Máy chủ phản hồi quá lâu.' : 'Chưa kết nối được máy chủ.'); }
    finally { clearTimeout(timer); }
    let data = null;
    try { data = await response.json(); } catch { /* proxy hoặc phản hồi lỗi */ }
    if (!response.ok) throw new FarmsApiError(data?.error || 'Máy chủ gặp lỗi.', response.status);
    return data;
  }
  return {
    list: () => request('/api/farms'),
    create: name => request('/api/farms', 'POST', { name }),
    rename: (id, name) => request(`/api/farms/${id}`, 'PATCH', { name }),
    remove: (id, confirmName) => request(`/api/farms/${id}`, 'DELETE', { confirmName }),
  };
}
