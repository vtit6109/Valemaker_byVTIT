import assert from 'node:assert/strict';
import { SAVE_VERSION } from '../../src/save/saveVersion.js';

export async function assertSaveFlow(app, prefix) {
  const register = async suffix => {
    const response = await app.request('/api/auth/register', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: prefix + suffix, password: 'Lua chin vang 42!' }),
    });
    assert.equal(response.status, 201);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const a = await register('a'), b = await register('b');
  const read = cookie => app.request('/api/save', { headers: cookie ? { Cookie: cookie } : {} });
  const put = (cookie, save, baseRevision) => app.request('/api/save', { method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ save, baseRevision }),
  });
  assert.equal((await read()).status, 401);
  assert.equal((await put(null, { version: 1 }, null)).status, 401);
  assert.equal((await read(a)).status, 404);
  assert.equal((await put(a, { version: 1 }, 9)).status, 409); // update must not create
  const initial = { version: SAVE_VERSION, soil: 33, marker: 'only A', clientSyncId: 't043-snapshot-a' };
  const createRace = await Promise.all([put(a, initial, null), put(a, initial, null)]);
  assert.deepEqual(createRace.map(r => r.status).sort(), [200, 409]);
  const created = createRace.find(r => r.status === 200);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  const meta = await created.json();
  assert.equal(meta.revision, 1);
  assert.ok(Number.isFinite(Date.parse(meta.updatedAt)));
  assert.deepEqual(await (await read(a)).json(), { save: initial, ...meta });
  assert.equal((await read(b)).status, 404);
  const other = { version: 1, marker: 'only B' };
  assert.equal((await put(b, other, null)).status, 200);
  assert.deepEqual((await (await read(b)).json()).save, other);
  const duplicate = await put(a, { version: 1, marker: 'bad' }, null);
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), meta);
  const changed = { ...initial, soil: 99, clientSyncId: 't043-snapshot-b' };
  const results = await Promise.all([put(a, changed, 1), put(a, { ...initial, soil: 100 }, 1)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const latest = await (await read(a)).json();
  assert.equal(latest.revision, 2);
  assert.ok([99, 100].includes(latest.save.soil));
  assert.deepEqual(await results.find(r => r.status === 409).json(), { revision: 2, updatedAt: latest.updatedAt });
  assert.equal((await put(a, { version: 1 }, 1)).status, 409);
  assert.deepEqual((await (await read(b)).json()).save, other);
  const tooLarge = await put(a, { version: 1, text: 'x'.repeat(1024 * 1024) }, 2);
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(await (await read(a)).json(), latest);
  return { a, b, read, put };
}
