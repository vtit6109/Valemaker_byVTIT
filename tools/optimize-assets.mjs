// T-053: nén GLB bằng KHR_mesh_quantization (Babylon đọc sẵn, không cần bộ giải nén).
// Giữ nguyên vị trí (code/test đọc tọa độ thật) và chỉ số; chỉ thu gọn dữ liệu chỉ dùng để vẽ:
//   NORMAL  float×3 (12 B) → int8 chuẩn hóa ×3 + 1 B đệm (4 B)
//   COLOR_0 uint16/float ×3|×4 → uint8 chuẩn hóa (4 B; giữ số kênh, VEC4 mới có alpha đỉnh)
// Chạy lại được sau mỗi lần xuất Blender; file đã nén thì bỏ qua.
// Dùng: node tools/optimize-assets.mjs [thư mục hoặc file .glb ...]   (mặc định public/assets/models)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FLOAT = 5126, BYTE = 5120, UBYTE = 5121, USHORT = 5123;
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const EXT = 'KHR_mesh_quantization';

export function parseGlb(bytes) {
  if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error('Không phải GLB');
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  let bin = Buffer.alloc(0);
  const binHeader = 20 + jsonLength;
  if (binHeader + 8 <= bytes.length && bytes.readUInt32LE(binHeader + 4) === 0x004e4942) {
    bin = bytes.subarray(binHeader + 8, binHeader + 8 + bytes.readUInt32LE(binHeader));
  }
  return { json, bin };
}

export function writeGlb(json, bin) {
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((4 - buffer.length % 4) % 4, fill)]);
  const jsonChunk = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const binChunk = pad(bin, 0);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  const total = 12 + 8 + jsonChunk.length + (binChunk.length ? 8 + binChunk.length : 0);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(total, 8);
  jsonHead.writeUInt32LE(jsonChunk.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4);
  binHead.writeUInt32LE(binChunk.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat(binChunk.length ? [header, jsonHead, jsonChunk, binHead, binChunk] : [header, jsonHead, jsonChunk]);
}

/** Đọc accessor thành mảng số (đã chuẩn hóa nếu normalized), theo byteStride của bufferView. */
function readAccessor(json, bin, accessor) {
  const view = json.bufferViews[accessor.bufferView], n = COMPONENTS[accessor.type], size = SIZE[accessor.componentType];
  const stride = view.byteStride || n * size, start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new Float32Array(accessor.count * n);
  const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[accessor.componentType];
  for (let i = 0; i < accessor.count; i++) for (let k = 0; k < n; k++) {
    const at = start + i * stride + k * size;
    let v;
    switch (accessor.componentType) {
      case FLOAT: v = bin.readFloatLE(at); break;
      case BYTE: v = bin.readInt8(at); break;
      case UBYTE: v = bin.readUInt8(at); break;
      case 5122: v = bin.readInt16LE(at); break;
      case USHORT: v = bin.readUInt16LE(at); break;
      default: v = bin.readUInt32LE(at);
    }
    out[i * n + k] = accessor.normalized && max ? (accessor.componentType === BYTE || accessor.componentType === 5122 ? Math.max(v / max, -1) : v / max) : v;
  }
  return out;
}

function quantizeNormals(values, count) {
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const x = values[i * 3], y = values[i * 3 + 1], z = values[i * 3 + 2], len = Math.hypot(x, y, z) || 1;
    out.writeInt8(Math.round(x / len * 127), i * 4);
    out.writeInt8(Math.round(y / len * 127), i * 4 + 1);
    out.writeInt8(Math.round(z / len * 127), i * 4 + 2);
  }
  return out;
}

function quantizeColors(values, count, components) {
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) for (let k = 0; k < components; k++) {
    const v = values[i * components + k];
    out.writeUInt8(Math.round(Math.min(1, Math.max(0, v)) * 255), i * 4 + k);
  }
  return out;
}

/** Cấu trúc script chưa gom lại an toàn được (sparse, nhiều buffer, buffer ngoài, extension lạ). */
export function unsupportedReason(json) {
  if ((json.buffers?.length ?? 0) > 1 || json.buffers?.[0]?.uri) return 'nhiều buffer / buffer ngoài';
  if ((json.accessors ?? []).some(a => a.sparse)) return 'accessor sparse (shape key)';
  const unknown = (json.extensionsUsed ?? []).filter(e => e !== EXT);
  if (unknown.length) return `extension ${unknown.join(', ')}`;
  return null;
}

/** Trả về { json, bin, changed, skipped } – chỉ đổi accessor NORMAL/COLOR_0 còn dạng rộng. */
export function quantizeGlb({ json, bin }) {
  const skipped = unsupportedReason(json);
  if (skipped) return { json, bin, changed: false, skipped };
  const plan = new Map(); // accessor index → 'normal' | 'color'
  for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives) {
    const normal = prim.attributes.NORMAL, color = prim.attributes.COLOR_0;
    if (normal !== undefined && json.accessors[normal].componentType === FLOAT && json.accessors[normal].type === 'VEC3' && !json.accessors[normal].sparse) plan.set(normal, 'normal');
    if (color !== undefined) {
      const a = json.accessors[color];
      if (!a.sparse && (a.componentType === FLOAT || a.componentType === USHORT) && (a.type === 'VEC4' || a.type === 'VEC3')) plan.set(color, 'color');
    }
    for (const target of prim.targets ?? []) for (const index of Object.values(target)) plan.delete(index); // morph cần cùng kiểu
  }
  if (!plan.size) return { json, bin, changed: false };
  const added = [];
  for (const [index, kind] of plan) {
    const a = json.accessors[index], values = readAccessor(json, bin, a);
    const data = kind === 'normal' ? quantizeNormals(values, a.count) : quantizeColors(values, a.count, COMPONENTS[a.type]);
    added.push({ index, data });
    json.accessors[index] = { ...a, byteOffset: 0, componentType: kind === 'normal' ? BYTE : UBYTE, normalized: true,
      type: a.type, bufferView: -1 };
    delete json.accessors[index].min; delete json.accessors[index].max;
  }
  // Gom lại bufferView còn dùng; bỏ view chỉ thuộc accessor cũ.
  const used = new Set();
  for (const a of json.accessors) if (a.bufferView >= 0) used.add(a.bufferView);
  for (const image of json.images ?? []) if (image.bufferView !== undefined) used.add(image.bufferView);
  const chunks = [], views = [], remap = new Map();
  let offset = 0;
  const push = (data, view) => {
    const padding = (4 - offset % 4) % 4;
    if (padding) { chunks.push(Buffer.alloc(padding)); offset += padding; }
    chunks.push(data); views.push({ ...view, buffer: 0, byteOffset: offset, byteLength: data.length }); offset += data.length;
    return views.length - 1;
  };
  json.bufferViews.forEach((view, i) => {
    if (!used.has(i)) return;
    const start = view.byteOffset ?? 0;
    remap.set(i, push(bin.subarray(start, start + view.byteLength), view));
  });
  for (const a of json.accessors) if (a.bufferView >= 0) a.bufferView = remap.get(a.bufferView);
  for (const image of json.images ?? []) if (image.bufferView !== undefined) image.bufferView = remap.get(image.bufferView);
  for (const { index, data } of added) {
    json.accessors[index].bufferView = push(data, { byteStride: 4, target: 34962 });
  }
  json.bufferViews = views;
  const out = Buffer.concat(chunks);
  json.buffers = [{ ...(json.buffers?.[0] ?? {}), byteLength: out.length }];
  delete json.buffers[0].uri;
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), EXT])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), EXT])];
  return { json, bin: out, changed: true };
}

function glbFiles(paths) {
  const files = [];
  for (const path of paths) {
    if (statSync(path).isDirectory()) files.push(...readdirSync(path).filter(f => f.endsWith('.glb')).map(f => join(path, f)));
    else if (path.endsWith('.glb')) files.push(path);
  }
  return files.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = glbFiles(process.argv.length > 2 ? process.argv.slice(2) : ['public/assets/models']);
  let before = 0, after = 0, changed = 0;
  for (const file of files) {
    const bytes = readFileSync(file);
    const result = quantizeGlb(parseGlb(bytes));
    before += bytes.length;
    if (result.skipped) console.warn(`Bỏ qua ${file}: ${result.skipped} – giữ nguyên file.`);
    if (!result.changed) { after += bytes.length; continue; }
    const out = writeGlb(result.json, result.bin);
    writeFileSync(file, out); after += out.length; changed++;
  }
  const mb = n => (n / 1048576).toFixed(1);
  console.log(`${changed}/${files.length} file đã nén: ${mb(before)} MB → ${mb(after)} MB (−${((1 - after / before) * 100).toFixed(1)}%)`);
}
