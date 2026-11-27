// Pure geometry preparation for the three T-039 meshes; no rendering or save state.
export function meshReductionRatio(name, quality) {
  if (quality !== 'low' && quality !== 'medium') return null;
  if (name === 'tree_tre_s2' || name === 'tree_tre_s3') return 0.48;
  return name === 'Bridge_V2' ? 0.39 : null;
}

// Blender's flat normals split otherwise identical vertices. Weld topology while
// keeping RGBA seams (including emissive alpha); rebuild flat normals afterwards.
// A hash avoids Babylon optimizeMesh's quadratic search over all vertex pairs.
export function weldColoredMesh(positions, colors, indices) {
  if (!positions?.length || positions.length % 3 || colors?.length !== positions.length / 3 * 4
    || !indices?.length || indices.length % 3
    || !positions.every(Number.isFinite) || !colors.every(Number.isFinite)) throw new Error('Invalid vertex data');
  const vertices = new Map(), remap = new Uint32Array(positions.length / 3);
  const weldedPositions = [], weldedColors = [];
  for (let i = 0; i < remap.length; i++) {
    const p = i * 3, c = i * 4;
    const key = `${Math.round(positions[p] * 1e4)},${Math.round(positions[p + 1] * 1e4)},${Math.round(positions[p + 2] * 1e4)},${colors[c]},${colors[c + 1]},${colors[c + 2]},${colors[c + 3]}`;
    let id = vertices.get(key);
    if (id === undefined) {
      id = vertices.size; vertices.set(key, id);
      weldedPositions.push(positions[p], positions[p + 1], positions[p + 2]);
      weldedColors.push(colors[c], colors[c + 1], colors[c + 2], colors[c + 3]);
    }
    remap[i] = id;
  }
  const faces = new Set(), weldedIndices = [];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [indices[i], indices[i + 1], indices[i + 2]];
    if (triangle.some(v => !Number.isInteger(v) || v < 0 || v >= remap.length)) throw new Error('Invalid index');
    const [a, b, c] = triangle.map(v => remap[v]);
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join(',');
    if (faces.has(key)) continue; // Coincident faces also prevent clean edge collapses.
    faces.add(key); weldedIndices.push(a, b, c);
  }
  return { positions: weldedPositions, colors: weldedColors, indices: weldedIndices };
}

// Find disconnected pieces by position, ignoring colour seams only for grouping.
// Reduction still uses the original RGBA-split vertices.
function meshPieces(data) {
  const parents = Uint32Array.from({ length: data.positions.length / 3 }, (_, i) => i);
  const find = v => parents[v] === v ? v : (parents[v] = find(parents[v]));
  const join = (a, b) => { parents[find(a)] = find(b); };
  const positions = new Map();
  const vertexIds = [];
  for (let i = 0; i < parents.length; i++) {
    const key = data.positions.slice(i * 3, i * 3 + 3).map(v => Math.round(v * 1e4)).join(',');
    if (positions.has(key)) join(i, positions.get(key));
    else positions.set(key, i);
    vertexIds[i] = positions.get(key);
  }
  for (let i = 0; i < data.indices.length; i += 3) {
    join(data.indices[i], data.indices[i + 1]); join(data.indices[i], data.indices[i + 2]);
  }
  const pieces = new Map();
  for (let i = 0; i < data.indices.length; i += 3) {
    const root = find(data.indices[i]);
    if (!pieces.has(root)) pieces.set(root, []);
    pieces.get(root).push(data.indices[i], data.indices[i + 1], data.indices[i + 2]);
  }
  return { pieces: [...pieces.values()], vertexIds };
}

export function prepareMeshReduction(name, data) {
  const { pieces, vertexIds } = meshPieces(data);
  const core = [], details = [];
  for (const piece of pieces) {
    // Paper's alpha drives night glow. Keep its geometry and colours verbatim.
    let keep = name === 'Bridge_V2' && piece.some(i => data.colors[i * 4 + 3] < 1);
    if (name.startsWith('tree_tre_')) {
      // Open components are the thin leaves. QEM can delete entire disconnected
      // leaves, so simplify only the closed stems/joints, then reattach the leaves.
      const edges = new Map();
      for (let j = 0; j < piece.length; j += 3) for (let k = 0; k < 3; k++) {
        const key = [vertexIds[piece[j + k]], vertexIds[piece[j + (k + 1) % 3]]].sort((a, b) => a - b).join(',');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      keep ||= [...edges.values()].some(count => count === 1);
    }
    (keep ? details : core).push(...piece);
  }
  return { core: { ...data, indices: core },
    details: details.length ? weldColoredMesh(data.positions, data.colors, details) : { positions: [], colors: [], indices: [] } };
}
