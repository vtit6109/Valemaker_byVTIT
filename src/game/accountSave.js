import { SaveSync, retryableSaveError } from '../systems/account/saveSync.ts';

// randomUUID needs a secure context (https/localhost); http over a LAN IP still has getRandomValues.
function syncId() {
  const c = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  return Array.from(c.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}

/** Account storage boundary. Inject browser/network hooks so recovery paths run in Node tests. */
export function createAccountSave({ user, save, api, storage, chooseImport, onStatus = () => {},
  onConflict = () => {}, now = Date.now, slot = `myfarm_save_u${user.id}`, allowImport = true }) {
  // T-060: slot riêng từng nông trại; nông trại mới tạo không hỏi đưa bản khách lên.
  const sync = new SaveSync();
  let loading = false, writable = false, localError = null;
  let blockedMessage = 'Bản lưu chưa tải được', conflictMessage = 'Xung đột';
  const messages = {
    ready: 'Đang lưu…', saving: 'Đang lưu…', saved: 'Đã lưu lên máy chủ',
    offline: 'Ngoại tuyến – đã lưu trên máy',
  };
  function report(detail) {
    onStatus(sync.status === 'conflict' ? conflictMessage
      : localError ? 'Không lưu được bản dự phòng trên máy'
      : (detail || (sync.status === 'blocked' ? blockedMessage : messages[sync.status])));
    onConflict(sync.status === 'conflict');
  }
  // Transport metadata lives in the JSONB save, so no schema/version migration is needed.
  // Keep it with the exact queued snapshot across retries and page unloads.
  const snapshot = () => ({ ...save.serialize(), clientSyncId: syncId() });
  const cachedSnapshot = saved => typeof saved.clientSyncId === 'string' && saved.clientSyncId
    ? saved : { ...saved, clientSyncId: syncId() };
  function readCache() {
    const text = storage.getItem(slot);
    if (text === null) return null;
    const value = JSON.parse(text);
    if (!value || !value.save || typeof value.save !== 'object' || Array.isArray(value.save)
        || (value.revision !== null && (!Number.isSafeInteger(value.revision) || value.revision < 1))
        || typeof value.pending !== 'boolean') throw new Error('Bản dự phòng tài khoản không hợp lệ.');
    save.validate(value.save);
    return value;
  }
  function cache(snapshot, pending) {
    try {
      storage.setItem(slot, JSON.stringify({ save: snapshot, revision: sync.revision, pending,
        inFlightSyncId: sync.inFlight?.save.clientSyncId ?? null }));
      localError = null;
    } catch (error) { localError = error; }
  }
  async function flush({ keepalive = false } = {}) {
    if (loading || !writable || sync.inFlight || !sync.pending
        || sync.status === 'conflict' || sync.status === 'blocked') return;
    // Browsers share a small keepalive quota. Large farms are already cached locally.
    if (keepalive && sync.pending && new TextEncoder().encode(JSON.stringify({
      save: sync.pending, baseRevision: sync.revision,
    })).byteLength > 64 * 1024) { report('Ngoại tuyến – đã lưu trên máy'); return; }
    const job = sync.begin(now());
    if (!job) return;
    report();
    try {
      const result = await api.put(job.save, job.baseRevision, { keepalive });
      if (!sync.succeed(job, result.revision)) return;
      cache(sync.pending ?? job.save, !!sync.pending);
    } catch (error) {
      if (!sync.fail(job, error, now())) return;
      if (sync.status === 'blocked') blockedMessage = error.status === 401
        ? 'Phiên đăng nhập hết hạn – đã lưu trên máy' : `Chưa tải bản lưu lên máy chủ: ${error.message} – đã lưu trên máy`;
      if (sync.status === 'conflict') conflictMessage = 'Xung đột – máy chủ có bản mới. Hãy tải bản mới nhất hoặc xác nhận ghi đè lại.';
      report();
      return;
    }
    report();
    if (sync.pending && !keepalive) await flush();
  }
  function persist({ keepalive = false } = {}) {
    if (loading || !writable) return false;
    const current = snapshot();
    // Even conflicts/expired sessions keep this account's local changes, without uploading.
    sync.enqueue(current);
    cache(current, true);
    report();
    void flush({ keepalive });
    return !localError;
  }
  async function restore({ latest = false } = {}) {
    if (loading || sync.inFlight) throw new Error('Đang lưu hoặc tải nông trại. Hãy chờ một chút.');
    loading = true;
    writable = false;
    blockedMessage = 'Bản lưu chưa tải được';
    conflictMessage = 'Xung đột';
    sync.block();
    report('Đang tải bản lưu từ máy chủ…');
    try {
      let remote;
      try { remote = await api.load(); }
      catch (error) {
        // Only transport/server failures permit an offline fallback. Never hide bad save data or 401.
        if (latest || !retryableSaveError(error)) throw error;
        const backup = readCache();
        if (!backup) throw new Error('Chưa tải được bản lưu máy chủ và chưa có bản dự phòng cho tài khoản này.');
        const data = save.load(backup.save);
        sync.reset(backup.revision);
        sync.status = 'offline';
        sync.retryAt = now() + 1000;
        sync.enqueue(cachedSnapshot(backup.save));
        cache(sync.pending, true);
        writable = true;
        report();
        return data;
      }
      let data = remote ? save.load(remote.save) : null;
      let backup = null;
      if (!latest) {
        // Preserve corrupt local bytes before replacing them with a readable server copy.
        try { backup = readCache(); }
        catch (error) {
          if (!remote) throw error;
          const old = storage.getItem(slot);
          let key = `${slot}_backup`, suffix = 0;
          while (storage.getItem(key) !== null) key = `${slot}_backup_${now()}_${suffix++}`;
          storage.setItem(key, old);
        }
      }
      // pagehide may have uploaded successfully after the old page stopped receiving acks.
      // JSONB can reorder keys: identity, never JSON text equality, acknowledges that snapshot.
      const uploaded = remote && typeof backup?.save.clientSyncId === 'string'
        && backup.save.clientSyncId.length > 0 && backup.save.clientSyncId === remote.save.clientSyncId;
      // A second lifecycle save can queue a newer snapshot while the first PUT is in flight.
      // Acknowledge our own predecessor, then upload the remaining changes against its revision.
      const predecessorUploaded = remote && typeof backup?.inFlightSyncId === 'string'
        && backup.inFlightSyncId.length > 0 && backup.inFlightSyncId === remote.save.clientSyncId
        && remote.revision === (backup.revision ?? 0) + 1;
      if (!latest && backup && (backup.pending || !remote) && !uploaded) {
        data = save.load(backup.save);
        sync.reset(predecessorUploaded ? remote.revision : backup.revision);
        sync.enqueue(cachedSnapshot(backup.save));
        if ((remote?.revision ?? null) !== sync.revision) {
          sync.status = 'conflict';
          sync.conflictRevision = remote?.revision ?? null;
        }
      } else {
        sync.reset(remote?.revision ?? null);
        if (!remote && !latest) {
          const guest = storage.getItem('myfarm_save');
          if (allowImport && guest !== null && await chooseImport(`Đưa nông trại trên máy này lên tài khoản ${user.username}?`)) {
            data = save.load(JSON.parse(guest));
          }
        }
        if (!remote) sync.enqueue(snapshot());
        else sync.status = 'saved';
      }
      writable = true;
      cache(sync.pending ?? remote.save, !!sync.pending);
      report();
      return data;
    } catch (error) {
      sync.block();
      report(`Bản lưu chưa tải được: ${error.message}`);
      throw error;
    } finally { loading = false; }
  }
  function overwrite() {
    if (!sync.overwrite()) return false;
    // Cache the explicitly chosen new base before sending, for recovery after reload.
    return persist();
  }
  return { slot, sync, restore, persist, flush, overwrite };
}
