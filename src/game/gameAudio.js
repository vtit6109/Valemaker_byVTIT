// T-061: nối AudioManager vào thế giới đang chạy – rơi/xuống nước (không có tiếng bước chân), âm nền ngày/đêm/mưa/gió,
// suối/ao 3D ở chỗ nước gần nhất, sấm khi giông, nhạc ngắn lúc bình minh/chập tối, âm nút bấm của giao diện.
import { audio } from "../audio/AudioManager.js";
import { SFX } from "../audio/sfxKeys.ts";
import { ambienceMix, baseUnderRain, heightLevel, nearestPoint, quantile, thunderDelay } from "../audio/audioLogic.ts";

/** Nguồn suối/ao chỉ phát khi người chơi trong tầm này (m); xa hơn thì tắt hẳn để đỡ tốn. */
const WATER_RANGE = 34;

export function createGameAudio({ env, td, data, player, vehicle, weather, sky, ponds, cam }) {
  // ---- điểm nước: tâm dải sông (từng cặp đỉnh trái/phải) + tâm 2 hồ tự nhiên; hồ đào thêm tính lại khi đổi ----
  const W = data.water, nv = W.v.length / 3, ribbonN = nv - 192; // xem RiverWater.js: 2 hồ tự nhiên × 96 đỉnh ở cuối
  const river = [];
  for (let i = 0; i + 1 < ribbonN; i += 2) river.push((W.v[i * 3] + W.v[i * 3 + 3]) / 2, (W.v[i * 3 + 1] + W.v[i * 3 + 4]) / 2);
  const naturalPonds = [];
  for (let p = 0; p < 2; p++) {
    let x = 0, z = 0;
    for (let i = ribbonN + p * 96; i < ribbonN + (p + 1) * 96; i++) { x += W.v[i * 3]; z += W.v[i * 3 + 1]; }
    naturalPonds.push(x / 96, z / 96);
  }
  let pondPoints = naturalPonds, pondKey = "", pondTick = 0;
  /** Hồ đào thêm: xét lại mỗi 2 s (hiếm đổi; tránh tạo mảng/chuỗi mỗi lần cập nhật nước). */
  function refreshPonds(dt) {
    pondTick -= dt;
    if (pondTick > 0) return;
    pondTick = 2;
    const list = ponds.ponds, key = list.map(p => `${p.id}:${p.cells.length}`).join(",");
    if (key === pondKey) return;
    pondKey = key; pondPoints = naturalPonds.slice();
    for (const p of list) {
      let x = 0, z = 0;
      for (const i of p.cells) { const [cx, cz] = td.cellCenter(i % td.NX, (i / td.NX) | 0); x += cx; z += cz; }
      if (p.cells.length) pondPoints.push(x / p.cells.length, z / p.cells.length);
    }
  }

  // "Vùng cao" của bản đồ: trên 75% độ cao gốc bắt đầu có gió, tới 97% là gió mạnh nhất.
  const low = quantile(td.BASE_H, 0.75, 7), high = quantile(td.BASE_H, 0.97, 7);

  const nearest = { x: 0, z: 0, d: Infinity };
  const waterLoops = [[SFX.ambStream, river], [SFX.ambPond, null]];
  let lastX = NaN, lastZ = NaN, fallTop = NaN, prevY = NaN, wasInWater = false, splashAt = -Infinity;
  let tick = 0, waterTick = 0, thunderIn = thunderDelay(false), prevHour = NaN, base = null;


  function updatePlayerSounds(dt) {
    const p = player.position;
    if (vehicle.driving) { lastX = NaN; fallTop = prevY = NaN; return; } // TODO(tractor): chưa có tiếng máy kéo trong bộ âm
    const moved = Number.isFinite(lastX) ? Math.hypot(p.x - lastX, p.z - lastZ) : 0;
    lastX = p.x; lastZ = p.z;
    // Tiếng bước chân đã bỏ theo yêu cầu (nghe chưa thật). Dịch chuyển/nạp save: không tính là rơi.
    if (moved > 3) fallTop = prevY = NaN;
    // Rơi khỏi mép/bậc: nhớ điểm cao nhất, chạm đất (hoặc nước) thì phát tiếng theo độ cao rơi.
    // TODO(jump): game chưa có nút nhảy – khi có thì gọi audio.play(SFX.jump) lúc bật nhảy.
    // player.falling chỉ bật khi rời mép thật (bám dốc đi xuống không tính) – không suy từ vận tốc dọc.
    if (Number.isFinite(prevY) && dt > 0) {
      if (player.falling) { if (!Number.isFinite(fallTop)) fallTop = prevY; }
      else if (Number.isFinite(fallTop)) {
        const drop = fallTop - p.y;
        if (drop > 0.5) audio.play(player.inWater ? SFX.splashBig : SFX.land, { volume: Math.min(1, 0.5 + drop / 3) });
        fallTop = NaN;
      }
    }
    // Lội xuống nước (không rơi): một tiếng té nước nhỏ; đứng ở mép nước (bật/tắt liên tục) thì cách nhau ≥ 1 s.
    const now = performance.now();
    if (player.inWater && !wasInWater && !Number.isFinite(fallTop) && now - splashAt > 1000) { audio.play(SFX.splashSmall); splashAt = now; }
    wasInWater = player.inWater;
    prevY = p.y;
  }

  function updateAmbience(position) {
    const mix = ambienceMix({ sunElevation: env.sunElevation ?? 0, rain: env.rainAmt ?? 0, height: heightLevel(position.y, low, high), wind: env.wind ?? 1 }, base);
    base = mix.base;
    audio.setAmbience(mix.base, { level: baseUnderRain(mix.rain) });
    audio.setLoopLevel(SFX.ambRain, mix.rain);
    audio.setLoopLevel(SFX.ambWind, mix.wind);
  }

  function updateWater(position, dt) {
    refreshPonds(dt);
    waterLoops[1][1] = pondPoints;
    for (const [key, points] of waterLoops) {
      nearestPoint(points, position.x, position.z, nearest);
      if (nearest.d > WATER_RANGE) { audio.setLoopLevel(key, 0, 1.5); continue; }
      audio.setLoopLevel(key, 1, 1.5);
      audio.setLoopPosition(key, nearest.x, td.hAt(nearest.x, nearest.z), nearest.z);
    }
  }

  function updateWeatherAndTime(dt) {
    // Sấm: chỉ khi giông hoặc mưa rất to, cách nhau ngẫu nhiên.
    const storm = weather.name === "storm";
    if ((storm || (env.rainAmt ?? 0) > 0.85)) {
      thunderIn -= dt;
      if (thunderIn <= 0) { audio.play(SFX.thunder, { volume: 0.6 + Math.random() * 0.4 }); thunderIn = thunderDelay(storm); }
    } else thunderIn = Math.max(thunderIn, 6);
    // Nhạc ngắn: bình minh 6h, chập tối 19h (bỏ qua khi kéo thanh giờ nhảy cóc).
    const h = sky.hour;
    if (Number.isFinite(prevHour) && h - prevHour > 0 && h - prevHour < 0.5) {
      if (prevHour < 6 && h >= 6) audio.play(SFX.stingerMorning);
      if (prevHour < 19 && h >= 19) audio.play(SFX.stingerNight);
    }
    prevHour = h;
  }

  return {
    update(dt, position) {
      // Tai người nghe ở nhân vật, quay theo hướng camera nhìn.
      const yaw = Math.atan2(cam.target.x - cam.position.x, cam.target.z - cam.position.z);
      audio.setListener(position.x, position.y + 1.2, position.z, yaw);
      updatePlayerSounds(dt);
      updateWeatherAndTime(dt);
      tick -= dt; waterTick -= dt;
      if (tick <= 0) { tick = 0.25; updateAmbience(position); }
      if (waterTick <= 0) { waterTick = 0.2; updateWater(position, 0.2); }
    },
  };
}

/** Âm cho nút bấm, rê chuột, đổi tab trên toàn bộ giao diện DOM (một bộ nghe chung, không sửa từng nút). */
export function setupUiSounds(root = document) {
  let hovered = null, hoverAt = 0;
  const control = target => target?.closest?.('button, [role="tab"], select, input[type="checkbox"], summary');
  root.addEventListener("click", event => {
    const node = control(event.target);
    if (!node || node.disabled) return;
    // Nút mở/đóng bảng, nhận thưởng… đã phát âm riêng trong cùng cú bấm: không chồng thêm "click".
    if (audio.uiPlayedWithin(40)) return;
    audio.play(node.getAttribute("role") === "tab" ? SFX.tab : SFX.click);
  });
  root.addEventListener("pointerover", event => {
    if (event.pointerType !== "mouse") return;
    const node = control(event.target);
    if (!node || node === hovered || node.disabled) { if (!node) hovered = null; return; }
    hovered = node;
    const now = performance.now();
    if (now - hoverAt > 60) { hoverAt = now; audio.play(SFX.hover); }
  });
}

/** Thanh trượt âm lượng + ô tắt tiếng trong Cài đặt › Âm thanh. */
export function setupAudioSettings(settings, bus) {
  const $ = id => document.getElementById(id);
  const sliders = [...document.querySelectorAll("#settingsAudio input[data-bus]")];
  function refresh() {
    const v = audio.volumes;
    for (const node of sliders) node.value = String(v[node.dataset.bus]);
    $("audioMuted").checked = v.muted;
  }
  for (const node of sliders) node.oninput = () => audio.setVolume(node.dataset.bus, +node.value);
  $("audioMuted").onchange = event => settings.set("audio.muted", event.target.checked);
  bus.on("settings:change", ({ path }) => { if (path.startsWith("audio") || path === "*") refresh(); });
  refresh();
}
