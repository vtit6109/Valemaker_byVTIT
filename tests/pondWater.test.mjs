import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const hook = registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('@babylonjs/') && !specifier.endsWith('.js') ? specifier + '.js' : specifier, context);
} });
let B, NullEngine, createPondWater;
try {
  ({ B, NullEngine } = await import('../src/engine/babylon.ts'));
  ({ createPondWater } = await import('../src/world/water/PondWater.js'));
} finally { hook.deregister(); }

// Lưới 12×12 đỉnh (11×11 ô), đất ở 0. Sông: ô cột 0–2 (đáy −1), mặt sông −0,3; ô cột 3 là bờ (0).
const RL = -0.3;
function setup() {
  const NX = 12, NY = 12, N = NX * NY, listeners = [];
  const td = {
    NX, NY, N, X0: 0, Y0: 0, H: new Float32Array(N), HOLE: new Uint8Array(N),
    idx: (c, r) => r * NX + c, inside: (c, r) => c >= 0 && r >= 0 && c < NX - 1 && r < NY - 1,
    cellCenter: (c, r) => [c + 0.5, r + 0.5], cellOf: (x, z) => [Math.floor(x), Math.floor(z)],
    cellMin(c, r) { const i = r * NX + c, H = this.H; return Math.min(H[i], H[i + 1], H[i + NX], H[i + NX + 1]); },
    onChange: fn => listeners.push(fn),
  };
  for (let r = 0; r < NY; r++) for (let c = 0; c <= 2; c++) td.H[r * NX + c] = -1;
  const river = { surfaceAt: x => (x < 3 ? RL : null) };
  const engine = new NullEngine(), scene = new B.Scene(engine);
  const ponds = createPondWater(scene, td, river, null);
  /** Hạ 4 đỉnh của ô (c, r) xuống h rồi báo đổi địa hình như khi đào. */
  const dig = (c, r, h) => {
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) td.H[(r + dr) * NX + c + dc] = h;
    for (const fn of listeners) fn({ c0: c, r0: r, c1: c + 1, r1: r + 1 });
  };
  return { td, ponds, dig, dispose: () => engine.dispose() };
}

test('T-069: đào sát sông thấp hơn mặt sông 6 cm → nước sông chảy vào ngay, cùng mực sông', () => {
  const s = setup();
  try {
    s.dig(3, 5, RL - 0.06);
    const p = s.ponds.pondAtCell(3, 5);
    assert.ok(p, 'có nước'); assert.equal(p.level, RL); assert.equal(p.river, true);
    // Đào nối tiếp kênh: nước sông theo tới (ngưỡng 5 cm của sông).
    s.dig(5, 5, RL - 0.06);
    assert.equal(s.ponds.pondAtCell(5, 5)?.river, true, 'kênh nối dài có nước sông');
  } finally { s.dispose(); }
});

test('T-069: đáy hố sát sông còn cao hơn mặt sông thì chưa có nước', () => {
  const s = setup();
  try { s.dig(3, 5, RL + 0.05); assert.equal(s.ponds.pondAtCell(3, 5), null); } finally { s.dispose(); }
});

test('T-069: hố xa sông không tự có nước; Đổ nước cần sâu ≥ 15 cm, mực = mép − 5 cm, không phải sông', () => {
  const s = setup();
  try {
    s.dig(8, 8, -0.1);
    assert.equal(s.ponds.pondAtCell(8, 8), null);
    assert.equal(s.ponds.fill(8, 8).ok, false, 'nông quá');
    s.dig(8, 8, -0.5);
    assert.equal(s.ponds.pondAtCell(8, 8), null, 'đào sâu vẫn không tự có nước');
    const filled = s.ponds.fill(8, 8);
    assert.equal(filled.ok, true); assert.ok(Math.abs(filled.level + 0.05) < 1e-6);
    assert.equal(s.ponds.pondAtCell(8, 8).river, false);
  } finally { s.dispose(); }
});

test('T-069 sửa: hố sau bờ cao hơn mặt sông (đáy thấp hơn sông) vẫn là hồ kín – Đổ nước ra mép − 5 cm, không thành nhánh sông', () => {
  const s = setup();
  try {
    s.dig(5, 5, -0.5);   // ô 3 (bờ, cao 0) ngăn với sông
    assert.equal(s.ponds.pondAtCell(5, 5), null, 'không tự có nước qua bờ cao');
    const filled = s.ponds.fill(5, 5);
    assert.equal(filled.ok, true); assert.ok(Math.abs(filled.level + 0.05) < 1e-6, `mực ${filled.level}`);
    assert.equal(s.ponds.pondAtCell(5, 5).river, false);
  } finally { s.dispose(); }
});

test('T-069: lưu/tải giữ cờ sông; bản lưu cũ không có cờ thì là hồ thường', () => {
  const s = setup();
  try {
    s.dig(3, 5, RL - 0.06);
    const saved = s.ponds.exportState();
    assert.equal(saved[0].river, true);
    s.ponds.importState(saved); assert.equal(s.ponds.pondAtCell(3, 5).river, true);
    s.ponds.importState(saved.map(({ level, cells }) => ({ level, cells })));
    assert.equal(s.ponds.pondAtCell(3, 5).river, false);
  } finally { s.dispose(); }
});
