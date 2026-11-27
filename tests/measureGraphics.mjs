// Run: node --experimental-strip-types tests/measureGraphics.mjs [--baseline]
// No server, browser, network, GPU or installation.
// Prepare the baseline from T-036 before --baseline:
// mkdir -p .t037-baseline/src/world
// git show b957c52:src/world/Grass.js > .t037-baseline/src/world/Grass.js
// git show b957c52:src/world/FineGrass.js > .t037-baseline/src/world/FineGrass.js
import { graphicsScene } from './helpers/graphicsScene.mjs';
const baseline = process.argv.includes('--baseline');
const world = await graphicsScene(baseline);
try {
  const rows = {};
  for (const level of ['low', 'medium', 'high']) rows[level] = await world.measure(level);
  console.log(JSON.stringify({ baseline, viewport: '1920x1080', spawn: world.playerPos.asArray(), rows,
    note: 'NullEngine submissions: terrain, river, bridge, generated wild trees, idle farmer, grass, sky. Excludes particle/postprocess passes; does not measure GPU FPS.' }, null, 2));
} finally { world.dispose(); }
