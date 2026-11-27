import test from 'node:test';
import assert from 'node:assert/strict';
import { findWorkPath, WorkQueue, edgeDistance, inWorkRange, WORK_LIMIT } from '../src/game/workQueue.ts';

const job = (x, z, extra = {}) => ({ key: `${x},${z}`, x, z,
  bounds: { x0: x - 0.5, x1: x + 0.5, z0: z - 0.5, z1: z + 0.5 }, execute() {}, ...extra });
function gridFor(blocked = () => false) {
  return {
    cell: p => [Math.floor(p.x), Math.floor(p.z)], center: (c, r) => ({ x: c + 0.5, z: r + 0.5 }),
    walkable: (c, r) => Math.abs(c) < 50 && Math.abs(r) < 50 && !blocked(c, r),
    segment(a, b) {
      const steps = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) * 10));
      for (let i = 1; i <= steps; i++) {
        const c = Math.floor(a.x + (b.x - a.x) * i / steps), r = Math.floor(a.z + (b.z - a.z) * i / steps);
        if (!this.walkable(c, r)) return false;
      }
      return true;
    },
    approach(p, j) { return inWorkRange(p, j) && this.walkable(...this.cell(p)); },
  };
}

test('A*: đi vòng hàng rào, đường nối liên tục không xuyên ô chặn', () => {
  const grid = gridFor((c, r) => c === 3 && r >= -2 && r <= 2), start = { x: 0.5, z: 0.5 }, target = job(8.5, 0.5);
  const path = findWorkPath(grid, start, target);
  assert.ok(path && path.some(p => Math.abs(p.z - 0.5) >= 3));
  assert.ok(grid.approach(path.at(-1), target));
  let previous = start;
  for (const p of path) { assert.ok(grid.segment(previous, p)); previous = p; }
});
test('A*: kín nước/tường, bán kính 40 m và đích ngoài bản đồ → null', () => {
  const start = { x: 0.5, z: 0.5 };
  assert.equal(findWorkPath(gridFor((c, r) => c === 3), start, job(8.5, 0.5)), null);
  assert.equal(findWorkPath(gridFor(), start, job(45.5, 0.5)), null);
  assert.equal(findWorkPath(gridFor(), start, job(100.5, 0.5)), null);
});
test('A*: có thể tới cạnh footprint lớn, không bắt buộc tới tâm ô bị chiếm', () => {
  const g = gridFor((c, r) => c >= 5 && c <= 12 && r >= 0 && r <= 8);
  const target = job(9, 4, { bounds: { x0: 5, x1: 13, z0: 0, z1: 9 } });
  const path = findWorkPath(g, { x: 0.5, z: 0.5 }, target);
  assert.ok(path && inWorkRange(path.at(-1), target));
  assert.ok(path.at(-1).x < 5);
});
test('khoảng thao tác tính tới mép, đã trong tầm không cần tìm đường', () => {
  const target = job(2.5, 0.5), p = { x: 0.6, z: 0.5 };
  assert.equal(edgeDistance(p, target.bounds), 1.4);
  assert.deepEqual(findWorkPath(gridFor(), p, target), []);
});
function queueFixture(grid = gridFor()) {
  const p = { x: 0.5, z: 0.5 }, motion = { x: 0, z: 0 };
  let impact, done, failures = 0, speed = 0, facing = true;
  const q = new WorkQueue({
    position: () => p, speed: () => speed,
    move: (x, z) => Object.assign(motion, { x, z }), face() {}, facing: () => facing,
    perform: (name, hit, end) => { impact = hit; done = end; }, cancel() {},
  }, grid, () => failures++);
  return { q, p, motion, hit: () => impact?.(), end: () => done?.(), failures: () => failures,
    setSpeed: v => { speed = v; }, setFacing: v => { facing = v; } };
}
test('hàng việc chọn gần nhất sau mỗi ô, giới hạn 25 và loại trùng', () => {
  const s = queueFixture(), order = [];
  for (const x of [2.2, 1.5, 0.5]) s.q.enqueue(job(x, 0.5, { execute: () => order.push(x) }));
  assert.equal(s.q.enqueue(job(1.5, 0.5)), false);
  s.q.update(0.02); s.q.update(0.02); s.q.update(0.02);
  assert.deepEqual(order, [0.5, 1.5, 2.2]);
  for (let i = 0; i < 30; i++) s.q.enqueue(job(i, 1));
  assert.equal(s.q.pending.length, WORK_LIMIT);
});
test('hàng việc đợi dừng và quay mặt rồi mới hoạt ảnh, không áp dụng lúc click', () => {
  const s = queueFixture(); let coins = 100;
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', execute: () => coins -= 10 }));
  s.setSpeed(2); s.q.update(0.02); s.hit(); assert.equal(coins, 100);
  s.setSpeed(0); s.setFacing(false); s.q.update(0.02); s.hit(); assert.equal(coins, 100);
  s.setFacing(true); s.q.update(0.02); assert.equal(coins, 100);
  s.hit(); s.hit(); assert.equal(coins, 90); // impact một lần dù callback trùng
  s.end(); assert.equal(s.q.current, null);
});
test('hủy khi đang đi/đang hoạt ảnh bỏ mọi việc, callback cũ không trừ tài nguyên', () => {
  for (const far of [false, true]) {
    const s = queueFixture(); let coins = 100, seeds = 5;
    for (let i = 0; i < 5; i++) s.q.enqueue(job((far ? 10 : 1) + i, 0.5, {
      animation: 'Plant', execute: () => { coins -= 10; seeds--; },
    }));
    s.q.update(0.02); s.q.cancel(); s.hit(); s.end(); s.q.update(1);
    assert.equal(coins, 100); assert.equal(seeds, 5);
    assert.equal(s.q.pending.length, 0); assert.equal(s.q.current, null);
    assert.deepEqual(s.motion, { x: 0, z: 0 });
  }
});
test('tại mốc tác động kiểm lại tiền/ô/vị trí, không giữ điều kiện của lúc click', () => {
  const s = queueFixture(); let coins = 10, valid = true, changed = false;
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', valid: () => valid,
    execute: () => { if (coins >= 10) { coins -= 10; changed = true; } },
  }));
  s.q.update(0.02); coins = 0; s.hit(); s.end(); assert.equal(changed, false);
  coins = 10;
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', valid: () => valid, execute: () => coins -= 10 }));
  s.q.update(0.02); valid = false; s.hit(); s.end(); assert.equal(coins, 10);
  valid = true;
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', execute: () => coins -= 10 }));
  s.q.update(0.02); s.p.x = -20; s.hit(); s.end(); assert.equal(coins, 10);
});
test('không có đường báo lỗi một lần, không chạy hiệu ứng hoặc chi tài nguyên', () => {
  const s = queueFixture(gridFor((c, r) => c === 3)); let count = 0;
  s.q.enqueue(job(10, 0.5, { execute: () => count++ }));
  s.q.update(0.02); s.q.update(0.02);
  assert.equal(s.failures(), 1); assert.equal(count, 0); assert.equal(s.q.current, null);
});
test('vật cản xuất hiện giữa đường: tìm lại có giới hạn, không mắc hàng việc mãi', () => {
  const grid = gridFor(); let blocked = false;
  const original = grid.segment.bind(grid); grid.segment = (a, b) => !blocked && original(a, b);
  const s = queueFixture(grid); s.q.enqueue(job(10, 0.5)); s.q.update(0.02);
  assert.ok(s.motion.x > 0); blocked = true;
  for (let i = 0; i < 10; i++) s.q.update(0.02);
  assert.equal(s.failures(), 1); assert.equal(s.q.current, null);
});

test('A*: cache ô và cạnh trong một lần tìm; lần sau đọc lại vật cản', () => {
  let blocked = true;
  const grid = gridFor((c, r) => blocked && c === 3), cells = new Map(), edges = new Map();
  const walkable = grid.walkable, segment = grid.segment;
  grid.walkable = function(c, r) {
    const key = `${c},${r}`; cells.set(key, (cells.get(key) ?? 0) + 1);
    return walkable.call(this, c, r);
  };
  grid.segment = function(a, b) {
    const ends = [`${a.x},${a.z}`, `${b.x},${b.z}`].sort(), key = ends.join(':');
    edges.set(key, (edges.get(key) ?? 0) + 1);
    return segment.call(this, a, b);
  };
  const start = {x:.5,z:.5}, target = job(10.5,.5);
  assert.equal(findWorkPath(grid, start, target), null);
  assert.ok(cells.size > 100); assert.equal(Math.max(...cells.values()), 1);
  assert.equal(Math.max(...edges.values()), 1);
  cells.clear(); edges.clear(); blocked = false;
  assert.ok(findWorkPath(grid, start, target)); assert.equal(Math.max(...cells.values()), 1);
  assert.equal(Math.max(...edges.values()), 1);
});

test('A*: quanh đích không có ô đứng/tương tác được trả null trước khi quét vùng xuất phát', () => {
  for (const sealed of ['water', 'fence']) {
    const grid = gridFor(), original = grid.walkable; let samples = 0, edges = 0;
    grid.walkable = (c, r) => {
      samples++;
      return original(c,r) && !(sealed === 'water' && c >= 9 && c <= 11 && r >= -1 && r <= 1);
    };
    grid.segment = () => { edges++; return false; }; // rào kín cả mép tương tác
    grid.approach = function(p,j) {
      return inWorkRange(p,j) && this.walkable(...this.cell(p)) &&
        (sealed !== 'fence' || this.segment(p, {x:j.bounds.x0,z:p.z}));
    };
    assert.equal(findWorkPath(grid, {x:.5,z:.5}, job(10.5,.5)), null);
    assert.ok(samples <= 9, `${sealed}: ${samples} mẫu ô`); assert.equal(edges, sealed === 'water' ? 0 : 9);
  }
});

test('25 việc không tới được chỉ báo một lỗi mỗi lượt hàng việc; đổi điều kiện thì bỏ qua im lặng', () => {
  const grid = gridFor(); grid.walkable = () => false;
  const s = queueFixture(grid); let effects = 0;
  for (let i = 0; i < 25; i++) s.q.enqueue(job(10+i,.5,{execute:()=>effects++}));
  for (let i = 0; i < 26; i++) s.q.update(.02);
  assert.equal(s.failures(), 1); assert.equal(effects, 0); assert.equal(s.q.current, null);
  s.q.enqueue(job(10,.5,{valid:()=>false})); s.q.update(.02);
  assert.equal(s.failures(), 1);
  s.q.enqueue(job(10,.5)); s.q.update(.02); assert.equal(s.failures(), 2);
  s.q.enqueue(job(11,.5)); s.q.cancel(); s.q.enqueue(job(12,.5)); s.q.update(.02);
  assert.equal(s.failures(), 3);
});
test('T-055: việc bị bỏ vì đích đổi hoặc bị đẩy khỏi tầm lúc chạm thì gọi skipped (để báo người chơi)', () => {
  const s = queueFixture(); let skipped = 0, done = 0;
  s.q.enqueue(job(1.5, 0.5, { valid: () => false, skipped: () => skipped++, execute: () => done++ }));
  s.q.update(0.02); assert.equal(skipped, 1); assert.equal(s.q.current, null);
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', skipped: () => skipped++, execute: () => done++ }));
  s.q.update(0.02); s.p.x = -20; s.hit(); s.end();
  assert.equal(skipped, 2); assert.equal(done, 0);
  s.p.x = 0;
  s.q.enqueue(job(1.5, 0.5, { animation: 'Plant', skipped: () => skipped++, execute: () => done++ }));
  s.q.update(0.02); s.hit(); s.end();
  assert.equal(skipped, 2); assert.equal(done, 1);
});
