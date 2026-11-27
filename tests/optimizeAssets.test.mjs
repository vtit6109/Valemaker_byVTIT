import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseGlb, writeGlb, quantizeGlb } from '../tools/optimize-assets.mjs';

// GLB tối thiểu: 3 đỉnh, vị trí/pháp tuyến float, màu uint16 chuẩn hóa, chỉ số uint16.
function sample() {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 3]);
  const normals = new Float32Array([0, 1, 0, 0.6, 0.8, 0, 0, 0, -2]); // đỉnh 3 chưa chuẩn hóa
  const colors = new Uint16Array([65535, 0, 32768, 65535, 13107, 26214, 39321, 0, 0, 0, 0, 65535]);
  const indices = new Uint16Array([0, 1, 2, 0]); // đệm 4 byte
  const parts = [positions, normals, colors, indices].map(a => Buffer.from(a.buffer));
  let offset = 0;
  const bufferViews = parts.map(p => { const v = { buffer: 0, byteOffset: offset, byteLength: p.length }; offset += p.length; return v; });
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: offset }], bufferViews,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 3] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, normalized: true, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3 }] }],
    nodes: [{ mesh: 0, name: 'Thu' }], scenes: [{ nodes: [0] }], scene: 0 };
  return writeGlb(json, Buffer.concat(parts));
}

const view = (json, bin, index) => {
  const a = json.accessors[index], v = json.bufferViews[a.bufferView];
  return { a, v, bytes: bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) };
};

test('T-053: nén pháp tuyến int8 + màu uint8, giữ nguyên vị trí và chỉ số; chạy lại không đổi', () => {
  const original = parseGlb(sample());
  const { json, bin, changed } = quantizeGlb({ json: structuredClone(original.json), bin: original.bin });
  assert.equal(changed, true);
  assert.deepEqual(json.extensionsRequired, ['KHR_mesh_quantization']);
  const pos = view(json, bin, 0), idx = view(json, bin, 3);
  assert.deepEqual([...new Float32Array(pos.bytes.buffer.slice(pos.bytes.byteOffset, pos.bytes.byteOffset + 36))], [0, 0, 0, 1, 0, 0, 0, 2, 3]);
  assert.deepEqual([...new Uint16Array(idx.bytes.buffer.slice(idx.bytes.byteOffset, idx.bytes.byteOffset + 6))], [0, 1, 2]);
  assert.deepEqual(pos.a.max, [1, 2, 3]);
  const n = view(json, bin, 1);
  assert.equal(n.a.componentType, 5120); assert.equal(n.a.normalized, true); assert.equal(n.v.byteStride, 4);
  assert.equal(n.v.byteOffset % 4, 0);
  assert.deepEqual([...new Int8Array(n.bytes.buffer, n.bytes.byteOffset, 12)].filter((_, i) => i % 4 < 3), [0, 127, 0, 76, 102, 0, 0, 0, -127]);
  const c = view(json, bin, 2);
  assert.equal(c.a.componentType, 5121); assert.equal(c.a.type, 'VEC4');
  assert.deepEqual([...c.bytes.subarray(0, 12)], [255, 0, 128, 255, 51, 102, 153, 0, 0, 0, 0, 255]);
  const again = quantizeGlb(parseGlb(writeGlb(json, bin)));
  assert.equal(again.changed, false);
});

test('T-053: gặp sparse / nhiều buffer / extension lạ thì bỏ qua, không ghi file hỏng', () => {
  for (const change of [j => { j.accessors[1].sparse = { count: 1 }; }, j => { j.buffers.push({ byteLength: 4 }); },
    j => { j.buffers[0].uri = 'x.bin'; }, j => { j.extensionsUsed = ['KHR_draco_mesh_compression']; }]) {
    const glb = parseGlb(sample()); change(glb.json);
    const result = quantizeGlb(glb);
    assert.equal(result.changed, false); assert.ok(result.skipped);
  }
});

test('T-053: mọi GLB trong public/assets đã nén, vẫn là GLB hợp lệ', () => {
  const dir = new URL('../public/assets/models/', import.meta.url);
  for (const name of readdirSync(dir).filter(f => f.endsWith('.glb'))) {
    const { json, bin } = parseGlb(readFileSync(new URL(name, dir)));
    assert.ok(bin.length >= json.buffers[0].byteLength && bin.length - json.buffers[0].byteLength < 4, name); // chunk BIN đệm tới bội 4
    for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives) {
      if (prim.attributes.NORMAL !== undefined) assert.equal(json.accessors[prim.attributes.NORMAL].componentType, 5120, name);
      if (prim.attributes.COLOR_0 !== undefined) assert.equal(json.accessors[prim.attributes.COLOR_0].componentType, 5121, name);
    }
  }
});
