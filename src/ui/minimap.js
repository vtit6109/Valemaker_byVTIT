import { headingDeg } from '../sky/celestial.ts';
import { mapZones, nextExpansion } from '../systems/progression/expansion.ts';
import { mapOffset, farmColor, needsRedraw } from './minimapView.ts';

export function createMinimap({ td, river, ponds, tiles, settings, bus, getMarkers, onOpenMap }) {
  const root = document.getElementById('minimap'), canvas = root.querySelector('canvas'), ctx = canvas.getContext('2d');
  const terrain = document.createElement('canvas'), crops = document.createElement('canvas');
  terrain.width = crops.width = td.NX; terrain.height = crops.height = td.NY;
  const tc = terrain.getContext('2d'), fc = crops.getContext('2d');
  const riverMask = new Uint8Array(td.NX * td.NY);
  for (let r = 0; r < td.NY; r++) for (let c = 0; c < td.NX; c++) {
    riverMask[r * td.NX + c] = river.surfaceAt(td.X0 + c + .5, td.Y0 + r + .5) !== null ? 1 : 0;
  }
  const large = document.getElementById('largeMap'), largeCtx = large.getContext('2d'), mapPanel = document.getElementById('mapPanel');
  const zones = mapZones(td.ZN), zonePoints = new Map();
  // Chọn ô gần tâm mỗi vùng nhưng vẫn thuộc vùng đó, kể cả vành khuyên.
  const sums = new Map(zones.map(zone => [zone, { x: 0, y: 0, n: 0 }]));
  for (let i = 0; i < td.ZN.length; i++) { const s = sums.get(td.ZN[i]); s.x += i % td.NX; s.y += Math.floor(i / td.NX); s.n++; }
  for (let i = 0; i < td.ZN.length; i++) { const zone = td.ZN[i], s = sums.get(zone), x = i % td.NX, y = Math.floor(i / td.NX), d = (x - s.x / s.n) ** 2 + (y - s.y / s.n) ** 2; if (!zonePoints.has(zone) || d < zonePoints.get(zone).d) zonePoints.set(zone, { x: x + .5, y: y + .5, d }); }
  let dirty = true, lastTerrain = -Infinity, lastUnlock = -1, last = null, lastDraw = -Infinity, lastName = '', force = true;
  td.onChange(() => { dirty = true; });
  const zoom = document.getElementById('minimapZoom');
  function sync() {
    root.classList.toggle('compass-only', !settings.data.showMinimap);
    for (const key of ['showMinimap', 'minimapRotate']) document.getElementById(key).checked = settings.data[key];
    zoom.value = settings.data.minimapZoom;
    root.querySelectorAll('[data-zoom]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.zoom === settings.data.minimapZoom)));
    force = true;
  }
  for (const key of ['showMinimap', 'minimapRotate']) document.getElementById(key).onchange = e => settings.set(key, e.target.checked);
  zoom.onchange = e => settings.set('minimapZoom', e.target.value);
  root.querySelectorAll('[data-zoom]').forEach(button => button.onclick = () => settings.set('minimapZoom', button.dataset.zoom));
  canvas.onclick = onOpenMap;
  canvas.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenMap(); } };
  bus.on('settings:change', ({ path }) => { if (path === '*' || ['showMinimap', 'minimapRotate', 'minimapZoom'].includes(path)) sync(); });
  sync();
  function rebuild(now) {
    if (tiles.unlock !== lastUnlock) { dirty = true; lastUnlock = tiles.unlock; }
    if (!dirty || now - lastTerrain < 1000) return;
    const image = tc.createImageData(td.NX, td.NY), a = image.data;
    for (let r = 0; r < td.NY; r++) for (let c = 0; c < td.NX; c++) {
      const i = r * td.NX + c, p = i * 4, x = td.X0 + c + .5, z = td.Y0 + r + .5;
      let red = td.C[i * 3], green = td.C[i * 3 + 1], blue = td.C[i * 3 + 2];
      if (riverMask[i] || ponds.surfaceAt(x, z) !== null) [red, green, blue] = [72, 145, 178];
      else if (td.SURF[i] === 2) [red, green, blue] = [201, 184, 145];
      if (td.ZN[i] > tiles.unlock) { const gray = (red + green + blue) / 3; red = (red + gray) / 4; green = (green + gray) / 4; blue = (blue + gray) / 4; }
      else if ((c && td.ZN[i - 1] > tiles.unlock) || (r && td.ZN[i - td.NX] > tiles.unlock) || (c + 1 < td.NX && td.ZN[i + 1] > tiles.unlock) || (r + 1 < td.NY && td.ZN[i + td.NX] > tiles.unlock)) [red, green, blue] = [245, 205, 72];
      a[p] = red; a[p + 1] = green; a[p + 2] = blue; a[p + 3] = 255;
    }
    tc.putImageData(image, 0, 0); dirty = false; lastTerrain = now; force = true;
  }
  function refreshFarm(farm, now) {
    fc.clearRect(0, 0, td.NX, td.NY);
    for (const id of farm.tileIds()) { const color = farmColor(farm.getTile(id), farm.growthAt(id, now)); if (color) { fc.fillStyle = color; fc.fillRect(id % td.NX, Math.floor(id / td.NX), 1, 1); } }
    force = true;
  }
  function drawLarge(position, facing) {
    const size = large.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1), pixels = Math.round(size * dpr);
    if (size < 32 || !pixels) return;
    if (large.width !== pixels || large.height !== pixels) large.width = large.height = pixels;
    const c = largeCtx, scale = size / Math.max(td.NX, td.NY), ox = (size - td.NX * scale) / 2, oy = (size - td.NY * scale) / 2;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, size, size);
    c.fillStyle = '#e4e0ca'; c.fillRect(0, 0, size, size);
    c.save(); c.translate(ox, oy + td.NY * scale); c.scale(scale, -scale); c.imageSmoothingEnabled = false;
    c.drawImage(terrain, 0, 0); c.drawImage(crops, 0, 0); c.restore();
    const project = (x, z) => ({ x: ox + (x - td.X0) * scale, y: oy + (td.NY - (z - td.Y0)) * scale });
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 12px sans-serif';
    for (const [index, zone] of zones.entries()) { const p = zonePoints.get(zone); c.fillStyle = '#fff'; c.strokeStyle = '#302b20'; c.lineWidth = 3; const x = ox + p.x * scale, y = oy + (td.NY - p.y) * scale; c.strokeText(String(index + 1), x, y); c.fillText(String(index + 1), x, y); }
    c.font = '14px sans-serif'; for (const marker of getMarkers()) { const p = project(marker.x, marker.z); c.fillText(marker.icon, p.x, p.y); }
    const p = project(position.x, position.z); c.save(); c.translate(p.x, p.y); c.rotate(facing); c.fillStyle = '#df4535'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 4); c.lineTo(-6, 7); c.closePath(); c.fill(); c.restore();
    const next = nextExpansion(tiles.unlock, zones);
    document.getElementById('mapExpansion').textContent = next ? `Vùng ${next.number} · cần cấp ${next.requiredLevel} · ${next.diamonds} kim cương` : 'Đã mở toàn bộ vùng';
  }
  return { refreshFarm, update(alpha, position, facing, now) {
    rebuild(now);
    if (!mapPanel.hidden && now - lastDraw >= 100) drawLarge(position, facing);
    const heading = headingDeg(alpha), mapHeading = settings.data.minimapRotate ? heading : 0;
    const name = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'][Math.round(heading / 45) % 8];
    if (name !== lastName) { root.setAttribute('aria-label', `La bàn: đang nhìn hướng ${name}`); lastName = name; }
    if (now - lastDraw < 100 || (!force && !needsRedraw(last, position.x, position.z, heading, now))) return;
    const size = canvas.clientWidth;
    if (size < 32) return;
    last = { x: position.x, z: position.z, heading, time: now }; lastDraw = now; force = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1), pixels = Math.round(size * dpr);
    if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size, size);
    const mid = size / 2, radius = mid - 4, k = settings.data.minimapZoom === 'near' ? 2.4 : 1.2;
    ctx.save(); ctx.beginPath(); ctx.arc(mid, mid, radius, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = '#e4e0ca'; ctx.fillRect(0, 0, size, size);
    if (settings.data.showMinimap) {
      ctx.save(); ctx.translate(mid, mid); ctx.rotate(-mapHeading * Math.PI / 180); ctx.scale(k, -k); ctx.translate(td.X0 - position.x, td.Y0 - position.z); ctx.imageSmoothingEnabled = false; ctx.drawImage(terrain, 0, 0); ctx.drawImage(crops, 0, 0); ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.moveTo(mid, mid); ctx.arc(mid, mid, radius - 12, (-90 + heading - mapHeading - 30) * Math.PI / 180, (-90 + heading - mapHeading + 30) * Math.PI / 180); ctx.closePath(); ctx.fill();
      ctx.font = '14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const m of getMarkers()) { const p = mapOffset(m.x - position.x, m.z - position.z, mapHeading, k); if (Math.hypot(p.x, p.y) < radius - 12) ctx.fillText(m.icon, mid + p.x, mid + p.y); }
    }
    ctx.save(); ctx.translate(mid, mid); ctx.rotate(facing - mapHeading * Math.PI / 180); ctx.fillStyle = '#df4535'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 4); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.restore(); ctx.restore();
    ctx.strokeStyle = '#745b39'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(mid, mid, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `bold ${size < 100 ? 10 : 12}px sans-serif`;
    for (let i = 0; i < 8; i++) { const a = (i * 45 - mapHeading) * Math.PI / 180, x = mid + Math.sin(a) * (radius - 10), y = mid - Math.cos(a) * (radius - 10); ctx.fillStyle = i === 0 ? '#c52f2f' : '#302b20'; ctx.fillText(i % 2 ? '·' : ['B', 'Đ', 'N', 'T'][i / 2], x, y); }
  } };
}
