// Software raster of actual asset geometry and vertex colours. No GPU, shader,
// postprocessing or browser screenshot claim; useful for inspecting simplification.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

function png(path, width, height, pixels) {
  const crc = data => {
    let value = 0xffffffff;
    for (const byte of data) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return (value ^ 0xffffffff) >>> 0;
  };
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  const scanlines = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) scanlines.set(pixels.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  writeFileSync(path, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))]));
}

function project(mesh, azimuth, elevation) {
  const p = mesh.getVerticesData('position'), n = mesh.getVerticesData('normal'), c = mesh.getVerticesData('color');
  const a = Math.sin(azimuth), b = Math.cos(azimuth), s = Math.sin(elevation), t = Math.cos(elevation);
  const result = [];
  for (let i = 0; i < p.length / 3; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    let nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2];
    if (nx * a * t + ny * s + nz * b * t < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const light = .65 + .35 * Math.max(0, nx * .3 + ny * .8 + nz * .52);
    result.push([b * x - a * z, -a * s * x + t * y - b * s * z, a * t * x + s * y + b * t * z,
      ...[0,1,2].map(k => Math.min(255, Math.max(0, c[i * 4 + k]) ** (1 / 2.2) * 255 * light))]);
  }
  return result;
}

export function meshComparison(path, pairs, rear = false) {
  const width = 1440, rowHeight = 350, height = rowHeight * pairs.length, half = width / 2;
  const pixels = new Uint8Array(width * height * 3); pixels.fill(225);
  const depths = new Float64Array(width * height); depths.fill(-Infinity);
  pairs.forEach(([before, after], row) => {
    const azimuth = rear ? 2.6 : .65, elevation = row === 0 ? .55 : .16;
    const original = project(before, azimuth, elevation), reduced = project(after, azimuth, elevation);
    const xs = original.map(v => v[0]), ys = original.map(v => v[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const scale = Math.min((half - 44) / (x1 - x0), (rowHeight - 32) / (y1 - y0));
    for (const [column, vertices, mesh] of [[0, original, before], [1, reduced, after]]) {
      const points = vertices.map(v => [half * column + half / 2 + (v[0] - (x0 + x1) / 2) * scale,
        row * rowHeight + rowHeight / 2 - (v[1] - (y0 + y1) / 2) * scale, ...v.slice(2)]);
      const idx = mesh.getIndices();
      for (let i = 0; i < idx.length; i += 3) {
        const [a, b, c] = [points[idx[i]], points[idx[i + 1]], points[idx[i + 2]]];
        const area = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        if (Math.abs(area) < 1e-9) continue;
        const xmin = Math.max(column * half, Math.floor(Math.min(a[0], b[0], c[0])));
        const xmax = Math.min((column + 1) * half - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
        const ymin = Math.max(row * rowHeight, Math.floor(Math.min(a[1], b[1], c[1])));
        const ymax = Math.min((row + 1) * rowHeight - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
        for (let y = ymin; y <= ymax; y++) for (let x = xmin; x <= xmax; x++) {
          const u = ((b[1] - c[1]) * (x + .5 - c[0]) + (c[0] - b[0]) * (y + .5 - c[1])) / area;
          const v = ((c[1] - a[1]) * (x + .5 - c[0]) + (a[0] - c[0]) * (y + .5 - c[1])) / area;
          const w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const pixel = y * width + x, depth = u * a[2] + v * b[2] + w * c[2];
          if (depth <= depths[pixel]) continue;
          depths[pixel] = depth;
          for (let k = 0; k < 3; k++) pixels[pixel * 3 + k] = Math.round(u * a[k + 3] + v * b[k + 3] + w * c[k + 3]);
        }
      }
    }
  });
  // Dividers: left original, right simplified. Rows: bridge, bamboo s2, bamboo s3.
  for (let y = 0; y < height; y++) pixels.fill(90, (y * width + half) * 3, (y * width + half + 1) * 3);
  for (let row = 1; row < pairs.length; row++) pixels.fill(90, row * rowHeight * width * 3, (row * rowHeight + 1) * width * 3);
  png(path, width, height, pixels);
}
