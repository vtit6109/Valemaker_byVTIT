import { createAuthMemoryDb } from './authMemoryDb.mjs';
import { farmSql, farmSaveSql, FARM_LIMIT } from '../../server/farms/queries.js';

// T-060: giả lập farms (ô 1..5, UNIQUE user+ô) và farm_saves theo farm_id.
export function createSaveMemoryDb() {
  const db = createAuthMemoryDb(), saves = new Map(), farms = new Map();
  let nextFarm = 1;
  const queryAuth = db.query.bind(db);
  const userFarms = user => [...farms.values()].filter(f => f.user_id === user).sort((a, b) => a.id - b.id);
  const insert = (user, slot, name) => {
    if (userFarms(user).some(f => f.slot === slot)) return null;
    const row = { id: nextFarm++, user_id: user, slot, name, created_at: new Date() };
    farms.set(row.id, row);
    return row;
  };
  const pick = row => ({ id: row.id, name: row.name, created_at: row.created_at });
  return Object.assign(db, {
    saves, farms,
    async query(sql, params) {
      if (sql === farmSql.ensureFirst) { if (!userFarms(params[0]).length) insert(params[0], 1, params[1]); return { rows: [] }; }
      if (sql === farmSql.list) return { rows: userFarms(params[0]).map(f => ({ ...pick(f), updated_at: saves.get(f.id)?.updated_at ?? null })) };
      if (sql === farmSql.first) { const f = userFarms(params[0])[0]; return { rows: f ? [{ id: f.id, name: f.name }] : [] }; }
      if (sql === farmSql.owned) { const f = farms.get(params[1]); return { rows: f && f.user_id === params[0] ? [{ id: f.id, name: f.name }] : [] }; }
      if (sql === farmSql.count) return { rows: [{ count: userFarms(params[0]).length }] };
      if (sql === farmSql.create) {
        const used = new Set(userFarms(params[0]).map(f => f.slot));
        for (let s = 1; s <= FARM_LIMIT; s++) if (!used.has(s)) return { rows: [pick(insert(params[0], s, params[1]))] };
        return { rows: [] };
      }
      if (sql === farmSql.rename) { const f = farms.get(params[1]); if (!f || f.user_id !== params[0]) return { rows: [] }; f.name = params[2]; return { rows: [pick(f)] }; }
      if (sql === farmSql.remove) {
        const f = farms.get(params[1]);
        if (!f || f.user_id !== params[0] || userFarms(params[0]).length <= 1) return { rows: [] };
        farms.delete(f.id); saves.delete(f.id);
        return { rows: [{ id: f.id }] };
      }
      if (sql === farmSaveSql.read) return { rows: saves.has(params[0]) ? [structuredClone(saves.get(params[0]))] : [] };
      if (sql !== farmSaveSql.write) return queryAuth(sql, params);
      db.calls.push([sql, params]);
      const [id, version, json, base] = params, old = saves.get(id);
      if (!farms.has(id)) throw Object.assign(new Error('fk'), { code: '23503' });
      if ((base === null && old) || (base !== null && (!old || old.revision !== base))) return { rows: [] };
      const row = { data: JSON.parse(json), version, revision: (old?.revision ?? 0) + 1, updated_at: new Date() };
      saves.set(id, row);
      return { rows: [structuredClone(row)] };
    },
  });
}
