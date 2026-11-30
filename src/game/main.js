import { weatherAt } from "../systems/progression/weather.ts";
import { FEATURES, isBuyable } from '../systems/features.ts';
import { generateWildTrees } from '../systems/farming/wildTrees.ts';
import { collectWildTreeSites } from '../world/wildTreeSites.js';
import { QUEUE_CAPACITY, getProcessingBuilding } from '../systems/processing/data.ts';
import { processingDistance, nearbyProcessing } from './processingInteraction.js';
import { gameNow, clearDebugTime } from "../core/gameTime.js";
// Offline farm entry point: connects the world to the DOM interface.
import { createEnv, applyEnv } from "../core/env.js";
import { loadGlb, fixGlbRoot } from "../core/assets.js";
import { propVCMaterial } from "../core/props.js";
import { TerrainData } from "../world/terrain/TerrainData.js";
import { createTerrainMesh } from "../world/terrain/TerrainMesh.js";
import { createFarRing } from "../world/FarRing.js";
import { createLockedFog } from "../world/LockedFog.js";
import { createLockedBoundary } from "../world/LockedBoundary.js";
import { createTerraform } from "../world/terrain/Terraform.js";
import { canEditTerrainVertex, checkTerrainChanges } from '../world/terrain/editRules.js';
import { createWaterMaterial } from "../world/water/WaterMaterial.js";
import { createRiverWater } from "../world/water/RiverWater.js";
import { createPondWater } from "../world/water/PondWater.js";
import { createWalkables } from "../world/Walkables.js";
import { createTiles, TOOLS } from "../world/Tiles.js";
import { createGrass } from "../world/Grass.js";
import { createFineGrass } from "../world/FineGrass.js";
import { createAmbience } from "../sky/Ambience.js";
import { createSky } from "../sky/Sky.js";
import { regrowthDays } from "../sky/skyClock.js";
import { createWeather } from "../sky/Weather.js";
import { createPlayer } from "./Player.js";
import { createSurface, SURFACES } from "../world/Surface.js";
import { createOccupancy } from "../world/Occupancy.js";
import { createSaveGame } from "./SaveGame.js";
import { createRegrowth } from "../world/Regrowth.js";
import { B } from "../engine/babylon.ts";
import { simplifyAsset } from '../core/simplifyAssets.js';
import { EventBus } from "../core/eventBus.ts";
import { Settings, prefersLowGraphics } from "../core/settings.ts";
import { createCameraFollow, createCursorMode } from "./cameraFollow.ts";
import { cursorHint } from "./cursorHint.ts";
import { createAim, rayGroundT } from "./aimCell.ts";
import { setupBindingsUI } from "../input/bindingsUI.js";
import { InputManager } from "../input/inputManager.ts";
import { setupMobileScreen } from "../ui/mobileScreen.js";
import { configureTouchCamera } from "../input/touchCamera.js";
import { FarmState } from "../systems/farming/farmState.ts";
import { getAnimal } from "../systems/animals/data.ts";
import { createAnimalView } from "../world/AnimalView.js";
import { createCropView, createSprinklerView } from "../world/CropView.js";
import { createFarmHud } from "../ui/farmHud.js";
import { createQuestPanel } from "../ui/questPanel.js";
import { mapZones } from "../systems/progression/expansion.ts";
import { loadFarmProps, loadPlantAssets } from "../core/farmAssets.js";
import { animalStatus } from "../systems/animals/animals.ts";
import { getPlant } from "../systems/farming/data.ts";
import { ripenessSeconds, ripenessStatus } from '../systems/farming/ripeness.ts';
import { createPanelManager, toast, loadingProgress, createStartupProgress } from "../ui/panel.js";
import { createGameUI } from "../ui/gameUI.js";
import { createTouchHUD } from '../ui/touchHUD.js';
import { createToolWheel } from '../ui/toolWheel.js';
import { AutoQuality, DynamicResolution } from "../core/frameStats.ts";
import { GRASS_DETAIL } from "../world/grassChunks.js";
import { createFpsHud } from "../ui/fpsHud.js";
import { createMinimap } from "../ui/minimap.js";
import { SPRINKLER_COST } from "../systems/quests/data.ts";
import { getBuilding } from "../systems/buildings/data.ts";
import { createBuildingLabels } from "../ui/buildingLabels.js";
import { TractorState } from '../systems/tractor/tractor.ts';
import { TRACTOR, FUEL_STATION } from '../systems/tractor/data.ts';
import { createTractor } from './Tractor.js';
import { workTractorCell } from './tractorWork.js';
import { TeleportState } from '../systems/teleport/teleport.ts';
import { TELEPORT_POST } from '../systems/teleport/data.ts';
import { createTeleport } from './Teleport.js';
import { createTeleportPanel } from '../ui/teleportPanel.js';
import { keyLabel } from '../input/bindings.ts';
import { setDomValue } from '../ui/dom.js';
import { getDecor, decorRefund } from '../systems/decor/data.ts';
import { WORK_REACH, edgeDistance, HeldWorkPointer, walkDestination } from './workQueue.ts';
import { TouchPlacement } from './touchPlacement.ts';
import { createWorkNavigation, createWorkMarkers, objectBounds } from './workNavigation.js';
import { observeAssetLoading, readAssetJSON, prioritizeAsset, setAssetConcurrency } from '../core/assetLoading.js';
import { createAuthApi } from '../net/authApi.js';
import { createWelcome, setupAccountSettings } from '../ui/accountUI.js';
import { createSaveApi } from '../net/saveApi.js';
import { createAccountSave } from './accountSave.js';
import { createFarmsApi } from '../net/farmsApi.js';
import { pickFarm, rememberFarm, migrateLegacySlot, farmSlot, legacySlot, choiceKey } from '../systems/account/farmChoice.ts';
import { setupFarmsUI } from '../ui/farmsUI.js';
import { createGuestFarmsApi, pickGuestFarm, rememberGuestFarm, guestSlot, touchGuestFarm } from '../systems/account/guestFarms.ts';
import { resetFarmSave } from '../save/resetFarm.ts';
import { audio } from '../audio/AudioManager.js';
import { SFX, ANIMAL_CALL } from '../audio/sfxKeys.ts';
import { createGameAudio, setupUiSounds, setupAudioSettings } from './gameAudio.js';
const $ = id => document.getElementById(id);

async function main() {
  window.__myfarmStarted = true; // index.html: tắt thông báo "tải lâu" khi mã game đã chạy
  const mobileScreen = setupMobileScreen();
  const authApi = createAuthApi();
  const welcome = createWelcome(authApi, { farmsApi: createFarmsApi() });
  let startupReady = false;
  let farmWorldRevision = 0;
  const bootStarted = performance.now();
  const progress = createStartupProgress();
  setAssetConcurrency(6); // khởi động: tải song song nhiều hơn để vào game nhanh
  observeAssetLoading(progress.transfer);
  performance.mark('myfarm:boot');
  const canvas = $("c");
  const bus = new EventBus();
  const settings = new Settings(bus);
  welcome.attachSettings(settings, bus); // T-064: Cài đặt ở menu chính
  // T-061: âm thanh – engine + manifest khởi động song song với map; âm tải dần sau khi chơi được.
  void audio.init(settings, bus);
  setupUiSounds();
  setupAudioSettings(settings, bus);
  // Geometry quality is fixed for this load, including plants loaded lazily later.
  // Reload after changing the preset to restore originals at High (or reduce them).
  const modelQuality = settings.data.graphics.preset;
  const input = new InputManager(bus, settings, canvas);
  mobileScreen.attachInput(input);
  let debugPanel = null, teleport = null;
  let toggleDebugPanel = null, debugToggle = null, sceneDisposed = false;
  let inputBeforePanel = true;
  let cancelBinding = () => {};
  let cancelItemMove = () => {};
  let cancelWork = () => {};
  let cancelTouchPlacement = () => {};
  const panels = createPanelManager(open => {
    if (open) { cancelTouchPlacement(); cancelWork(); inputBeforePanel = input.requested; input.enabled = false; }
    else { cancelBinding(); input.enabled = inputBeforePanel; }
  }, () => startupReady && !sceneDisposed && !debugPanel?.open && !teleport?.active, {
    isRebinding: () => input.isRebinding,
    isCloseEvent: event => input.keysOf('pause').includes(event.code),
  });
  const ui = createGameUI(panels, input);
  input.enabled = false;
  // T-056: MSAA trên máy tính (canvas khi tắt hậu kỳ, pipe.samples khi bật); điện thoại giữ như T-054.
  const lowGpu = prefersLowGraphics();
  const engine = new B.Engine(canvas, !lowGpu, { stencil: false });
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.56, 0.74, 0.95, 1);
  scene.skipPointerMovePicking = true;
  const env = createEnv();
  // Standard/PBR materials use their own exposure so the shared post-process
  // does not brighten ENV shaders a second time.
  const materialExposure = new B.ImageProcessingConfiguration();
  materialExposure.exposure = settings.data.graphics.brightness;
  scene.onNewMaterialAddedObservable.add(material => {
    queueMicrotask(() => {
      if (material instanceof B.StandardMaterial || material instanceof B.PBRMaterial) {
        material.imageProcessingConfiguration = materialExposure;
      }
    });
  });

  progress.phase(5, 55, 'Đang tải bản đồ và mô hình chính…');
  // Only inspect IDs for loading priority. SaveGame remains the sole validator/migrator.
  let startupItems = [];
  try {
    const raw = JSON.parse(localStorage.getItem(guestSlot(pickGuestFarm(localStorage).id))); // T-064: nông trại khách chọn lần trước
    if (raw) startupItems = Array.isArray(raw.objects) ? raw.objects.map(obj => obj?.item) : null;
  } catch { startupItems = null; } // Unknown/invalid legacy data: load all, then keep the old error handling.
  const [data, bushGlb, props, bridgeGlb, plantAssets] = await Promise.all([
    readAssetJSON('assets/data/map_v2_data.json'), loadGlb(scene, 'grass_bushes.glb'),
    loadFarmProps(scene, undefined, startupItems), loadGlb(scene, 'bridge.glb'),
    loadPlantAssets(scene, () => { if (!scene.isDisposed) { farmWorldRevision++; refreshFarm(gameNow()); } }, modelQuality),
  ]);

  progress.phase(55, 70, 'Đang dựng địa hình, nước và nông trại…');
  const { catalog } = props;

  // ---------------- world ----------------
  const td = new TerrainData(data);
  td.onChange(rect => { if (!rect.regrow) farmWorldRevision++; });
  const lockedFog = createLockedFog(scene, td, env);
  const terrainMesh = createTerrainMesh(scene, td, env);
  const farRing = createFarRing(scene, td, env, plantAssets, data.water);
  const waterMat = createWaterMaterial(scene, env, td, terrainMesh.hTex);
  const river = createRiverWater(scene, data, waterMat);
  const ponds = createPondWater(scene, td, river, waterMat);
  const water = {
    river: river.mesh, materials: [waterMat],
    surfaceAt(x, z) { const a = river.surfaceAt(x, z), b = ponds.surfaceAt(x, z); return a === null ? b : b === null ? a : Math.max(a, b); },
  };
  const lockedBoundary = createLockedBoundary(scene, td, water, env, props);
  const setTerrainUnlock = terrainMesh.setUnlock;
  terrainMesh.setUnlock = value => { setTerrainUnlock(value); lockedFog.setUnlock(value); lockedBoundary.setUnlock(value); };
  // Arched bridge: only the hidden deck is walkable, never the railings.
  fixGlbRoot(bridgeGlb.root);
  const bridge = bridgeGlb.meshes["Bridge_V2"], bridgeWalk = bridgeGlb.meshes["Bridge_Walk"];
  await simplifyAsset(bridge, modelQuality);
  bridge.material = propVCMaterial(scene, env, "bridgeMat", { emissive: false });
  bridge.isPickable = false;
  bridgeWalk.isVisible = false; bridgeWalk.isPickable = false;
  const walkables = createWalkables(td);
  walkables.add(bridgeWalk, { bridge: true });

  const surface = createSurface(scene, td);
  const tiles = createTiles(scene, td, terrainMesh, ponds);
  let farm = new FarmState(gameNow(), undefined, 100, td.NX, plantAssets.assetIds());
  let tractor = new TractorState(gameNow());
  let teleportState = new TeleportState();
  const hasRemovable = tile => tile.perennial || tile.animal || tile.sprinkler;
  tiles.link({ onClear: id => {
    const tile = farm.getTile(id);
    // A crop harvest has already removed its logic tile; clearing that soil is still valid.
    return tile.tilled || tile.crop || hasRemovable(tile)
      ? farm.removeTile(id, gameNow()) : true;
  } });
  let farmViewsReady = false;
  // Before the first frame, draw only the models explicitly prepared below.
  // Distant wild types can request their GLB after the loading overlay is gone.
  const viewAssets = { ...plantAssets, ensure: id => farmViewsReady ? plantAssets.ensure(id) : Promise.resolve(null) };
  // T-053: chỉ tải mô hình cây trong tầm camera (gán sau khi có camera); thu nhỏ ra thì tầm rộng theo.
  let nearCamera = null;
  const cropView = createCropView(scene, td, env, viewAssets, (x, z) => !nearCamera || nearCamera(x, z));
  const sprinklerView = createSprinklerView(scene, td, env, props);
  const animalView = createAnimalView(scene, td, env, viewAssets);
  let storedTreeIndex = null;
  const farmHud = createFarmHud(plantAssets, id => {
    storedTreeIndex = null;
    setTool(T.SEED);
    prioritizeAsset(`assets/models/${plantAssets.definition(id)?.model}`);
    void plantAssets.ensure(id).then(asset => {
      if (!asset && !scene.isDisposed && farmHud.selectedSeed() === id) toast('Chưa có mô hình cho giống này', 'error');
    });
  }, panels, index => {
    cancelWork(); setTool(T.SEED); storedTreeIndex = index;
    const plantId = farm.treeStorage()[index].plantId;
    $('toolName').textContent = `Đặt cây từ kho · ${getPlant(plantId).name}`;
    prioritizeAsset(`assets/models/${plantAssets.definition(plantId)?.model}`);
    void plantAssets.ensure(plantId);
    panels.close();
  });
  const buildingLabels = createBuildingLabels(scene, canvas, td);
  let marketPanel = null, marketLoading = null, processingPanel = null, processingTarget = null;
  function loadMarket() {
    return marketLoading ??= import('../ui/marketPanel.js').then(({ createMarketPanel }) => {
      if (sceneDisposed) return;
      marketPanel = createMarketPanel({
        getFarm: () => farm, getUnlock: () => tiles.unlock, setUnlock: value => tiles.setUnlock(value),
        zones: mapZones(td.ZN), onChange: refreshFarm, toast, panels,
      });
    }).catch(error => { marketLoading = null; throw error; });
  }
  for (const id of ['marketPanel', 'inventoryPanel']) panels.prepare(id, loadMarket, () => marketPanel?.update(farm, gameNow()));
  $('marketToggle').onclick = () => panels.toggle('marketPanel');
  panels.prepare('processingPanel', async () => {
    const { createProcessingPanel } = await import('../ui/processingPanel.js');
    if (!sceneDisposed) processingPanel = createProcessingPanel({ getFarm: () => farm, panels, onChange: refreshFarm, toast });
  }, () => {
    const obj = processingTarget;
    if (sceneDisposed || !obj || occupancy.at(obj.c, obj.r)?.id !== obj.id || processingDistance(obj, actorPosition()) > 2) {
      panels.close(); return;
    }
    processingPanel?.open(obj);
  });
  const questPanel = createQuestPanel({ assets: plantAssets, getFarm: () => farm, onChange: refreshFarm, toast, panels });
  function interactionObject(predicate, preferred = hover && occupancy.at(hover.c, hover.r)) {
    if (preferred?.mesh && predicate(preferred)) return preferred;
    return occupancy.objects.filter(obj => obj.mesh && predicate(obj)).reduce((best, obj) =>
      !best || processingDistance(obj, actorPosition()) < processingDistance(best, actorPosition()) ? obj : best, null);
  }
  function approachObject(obj, kind, execute) {
    if (!obj) { toast('Không có công trình để tương tác.', 'error'); return; }
    if (vehicle.driving) { execute(); return; } // Máy kéo giữ luồng tương tác cũ.
    const bounds = objectBounds(td, occupancy, obj);
    const center = { x: (bounds.x0 + bounds.x1) / 2, z: (bounds.z0 + bounds.z1) / 2 };
    // Dịch chuyển/nạp xăng kiểm khoảng cách tới tâm bằng luật cũ; đứng <=1,8 m đảm bảo trong 2 m.
    const target = kind === 'processing' ? bounds : { x0: center.x, x1: center.x, z0: center.z, z1: center.z };
    work.enqueue({ key: `${kind}:${obj.id}`, ...center, bounds: target, footprint: bounds, range: kind === 'processing' ? 2 : 1.8,
      canApproach: p => kind === 'processing' || Math.hypot(p.x - center.x, p.z - center.z,
        walkables.groundY(p.x, p.z, player.position.y) - obj.mesh.position.y) <= 2,
      valid: () => occupancy.at(obj.c, obj.r)?.id === obj.id && !!obj.mesh,
      execute: () => { cancelWork(); execute(); },
    });
  }
  function openProcessing(obj = vehicle.driving ? nearbyProcessing(occupancy, actorPosition(), hover && occupancy.at(hover.c, hover.r)) : interactionObject(o => !!getProcessingBuilding(o.item.id))) {
    approachObject(obj, 'processing', () => {
      if (processingDistance(obj, actorPosition()) > 2) return toast('Lại gần công trình chế biến trong 2 m.', 'error');
      processingTarget = obj; void panels.open('processingPanel');
    });
  }
  function openTeleport(obj = interactionObject(o => o.item.id === TELEPORT_POST.id)) {
    if (vehicle.driving) return teleport.open();
    approachObject(obj, 'teleport', () => teleport.open(obj));
  }
  let lastFarm = null, lastRevision = -1, lastWorldRevision = -1, lastFarmTime = -Infinity;
  function refreshFarm(now) {
    farm.refreshQuests(now);
    const changed = lastFarm !== farm || lastRevision !== farm.revision || lastWorldRevision !== farmWorldRevision;
    // Growth/moisture/seasons, production, quest cooldowns and HUD remain live at 1 Hz.
    if (!changed && now >= lastFarmTime && now - lastFarmTime < 1000) return;
    lastFarm = farm; lastRevision = farm.revision; lastWorldRevision = farmWorldRevision; lastFarmTime = now;
    tiles.syncFarm(farm, now);
    cropView.update(farm, now, farmWorldRevision, tiles.unlock);
    if (changed) sprinklerView.update(farm);
    animalView.update(farm, now);
    farmHud.update(farm, now);
    if (changed) ui.updateItems(farm);
    marketPanel?.update(farm, now);
    questPanel.update(farm);
    processingPanel?.update(farm, now);
    buildingLabels.update(occupancy, farm, now);
    updateTileStatus(now);
    updateTractorHud(now);
  }
  const occDeps = { tiles, water, regrowth: null };
  const occupancy = createOccupancy(scene, env, td, occDeps, catalog, props.meshes);
  terrainMesh.material.setTexture("surfTex", surface.tex);
  terrainMesh.material.setTexture("atlasTex", surface.atlas);
  terrainMesh.material.setTexture("occTex", occupancy.occTex);
  tiles.link({ surface, occupancy });
  surface.onChange(rect => tiles.refreshG(rect));
  surface.canPaint = (c, r) => {
    const i = td.idx(c, r);
    if (td.ZN[i] > tiles.unlock) return "Khu này chưa mở khóa";
    if (occupancy.at(c, r)) return "Chỗ này đã có đồ";
    if (tiles.get(c, r)) return "Đang có ô đất trồng";
    const [x, z] = td.cellCenter(c, r); if (water.surfaceAt(x, z) !== null) return "Không sơn được trên nước";
    return true;
  };
  walkables.addBlocker((x, z) => {
    if (occupancy.blocks(x, z)) return true;
    const c = Math.floor(x - td.X0), r = Math.floor(z - td.Y0); // không cấp phát mảng (gọi nhiều lần mỗi frame)
    return td.inside(c, r) && farm.treeBlocksAt(td.idx(c, r));
  });
  function seedWildTrees(targetFarm, now) {
    if (!targetFarm.needsWildTrees) return;
    const replace = new Set(targetFarm.wildTreeReplacementIds());
    const occupiedTiles = new Set(targetFarm.tileIds());
    const sites = collectWildTreeSites(td, data.water, {
      blocked: (c, r) => !!occupancy.at(c, r) || (!replace.has(td.idx(c, r)) &&
        (!!tiles.get(c, r) || occupiedTiles.has(td.idx(c, r)))),
      extraWater: (x, z) => ponds.surfaceAt(x, z), deck: (x, z) => walkables.isDeck(x, z),
    });
    targetFarm.initializeWildTrees(generateWildTrees(sites), now);
    for (const id of replace) tiles.set(id % td.NX, Math.floor(id / td.NX), 0);
  }
  const regrowth = createRegrowth(td, { tiles, ponds, occupancy, surface });
  tiles.link({ regrowth });
  occDeps.regrowth = regrowth;
  const terrainEditDeps = {
    occupiedAt: (c, r) => occupancy.at(c, r), tileAt: id => farm.getTile(id),
    hasSoil: (c, r) => !!tiles.get(c, r), get unlock() { return tiles.unlock; },
  };
  const terraform = createTerraform(td, {
    canEditVertex: (c, r) => canEditTerrainVertex(td, c, r, terrainEditDeps),
    validateChanges: changes => checkTerrainChanges(td, changes, terrainEditDeps), startSoil: 0,
  });
  let quality = GRASS_DETAIL[settings.data.graphics.grass];
  const grass = createGrass(scene, td, tiles, env, bushGlb.meshes);
  grass.build(quality.bush * settings.data.graphics.grassDensity);
  const fineGrass = createFineGrass(scene, td, tiles, terrainMesh, env, bushGlb.meshes, { count: quality.fine });
  fineGrass.linkSurface(surface);
  const sky = createSky(scene, env, () => ({ now: gameNow(), epoch: farm.epoch }));
  let rainClockWarning = false;
  const weather = createWeather(scene, env, { td, material: terrainMesh.material }, tiles, water, {
    onRain() {
      const now = gameNow();
      const result = farm.waterAll(now);
      if (!result.ok) {
        // waterAll is atomic: do not wet the texture when any crop rejects this time.
        if (!rainClockWarning) toast('Chưa tưới mưa: ' + result.reason);
        rainClockWarning = true;
        return;
      }
      rainClockWarning = false;
      tiles.waterAll();
      tiles.syncFarm(farm, now);
    },
  });
  const player = createPlayer(scene, env, td, water, walkables, tiles, weather, toast, input);
  const vehicle = await createTractor(scene, env, td, water, walkables, tiles, input, player);
  occDeps.blocksPlacement = (c, r) => vehicle.occupiesCell(c, r);
  walkables.addBlocker((x, z) => vehicle.blocks(x, z));
  const work = createWorkNavigation({ td, walkables, water, tiles, player, vehicle }, () => toast('Không đến được chỗ này', 'error'));
  const workMarkers = createWorkMarkers(scene, td, work);
  const heldCells = new Set();
  const heldPointer = new HeldWorkPointer();
  const manualMove = { x: 0, y: 0 };
  let suppressHeld = false;
  cancelWork = () => { work.cancel(); heldCells.clear(); heldPointer.reset(); suppressHeld ||= input.down('useToolHold'); workMarkers.update(); };
  const actorPosition = () => vehicle.driving ? vehicle.position : player.position;
  const setTooltip = (element, value) => {
    if (element.dataset.tooltip !== value) element.dataset.tooltip = value;
    if (element.getAttribute('aria-label') !== value) element.setAttribute('aria-label', value);
  };
  function updateTractorHud(now) {
    const toggleKey = keyLabel(input.keysOf('tractorToggle')[0]), refillKey = keyLabel(input.keysOf('tractorRefuel')[0]);
    setDomValue($('tractorToggle'), 'textContent', vehicle.driving ? '🚜 Xuống xe' : '🚜 Máy kéo');
    setTooltip($('tractorToggle'), `${vehicle.driving ? 'Xuống máy kéo' : 'Gọi / lên máy kéo (cấp 2)'} · ${toggleKey}`);
    setTooltip($('tractorRefuel'), `Nạp xăng tại trạm trong ${FUEL_STATION.reach} m · ${refillKey}`);
    setDomValue($('tractorFuel'), 'hidden', !vehicle.driving);
    setDomValue($('tractorHint'), 'hidden', !vehicle.driving);
    setDomValue($('normalKeyHint'), 'hidden', vehicle.driving);
    if (vehicle.driving) {
      try {
        const fuel = tractor.fuelAt(now);
        setDomValue($('fuelProgress'), 'max', TRACTOR.capacity); setDomValue($('fuelProgress'), 'value', fuel);
        setDomValue($('fuelLabel'), 'textContent', `Xăng ${fuel}/${TRACTOR.capacity}`);
      } catch (error) { setDomValue($('fuelLabel'), 'textContent', error.message); }
    }
  }
  function toggleTractor() {
    if (teleport.active) return;
    cancelWork();
    const result = vehicle.toggle(farm.level);
    if (!result.ok) toast(result.reason, 'error');
    else aim.reset(); // lên/xuống xe: tính lại ô đứng + hướng từ đầu
    updateTractorHud(gameNow()); updateHover();
  }
  // Bảng nhỏ dùng panel manager chung, chỉ xác nhận nạp khi đã đứng cạnh trạm.
  const fuelPanel = document.createElement('section');
  fuelPanel.id = 'fuelPanel'; fuelPanel.className = 'panel'; fuelPanel.hidden = true; fuelPanel.tabIndex = -1;
  fuelPanel.setAttribute('role', 'dialog'); fuelPanel.setAttribute('aria-modal', 'true'); fuelPanel.setAttribute('aria-label', 'Trạm xăng');
  fuelPanel.innerHTML = '<header class="panelHeader"><h2>Trạm xăng</h2><button type="button" class="iconButton" aria-label="Đóng">✕</button></header><div class="panelBody"><p></p><button type="button" class="primary" data-fuel-transfer>Nạp xăng</button></div>';
  document.body.appendChild(fuelPanel);
  fuelPanel.querySelector('button').onclick = () => panels.close();
  let fuelStation = null;
  function transferFuel(station) {
    if (!station || occupancy.at(station.c, station.r)?.id !== station.id) return toast('Trạm xăng không còn ở đây.', 'error');
    try {
      const result = tractor.refuel(station.c, station.r, actorPosition(), station.mesh.position, gameNow());
      toast(result.ok ? `Đã nạp ${result.transferred} xăng` : result.reason, result.ok ? 'success' : 'error');
    } catch (error) { toast(error.message, 'error'); }
    refreshFarm(gameNow());
  }
  fuelPanel.querySelector('[data-fuel-transfer]').onclick = () => {
    if (fuelStation && B.Vector3.Distance(actorPosition(), fuelStation.mesh.position) <= FUEL_STATION.reach) transferFuel(fuelStation);
    else toast(`Lại gần trạm xăng trong ${FUEL_STATION.reach} m.`, 'error');
    panels.close();
  };
  function refuelTractor(station = null) {
    if (teleport.active) return;
    if (!station) station = vehicle.driving
      ? occupancy.objects.filter(obj => obj.item.id === FUEL_STATION.id && obj.mesh).reduce((best, obj) =>
        !best || B.Vector3.Distance(actorPosition(), obj.mesh.position) < B.Vector3.Distance(actorPosition(), best.mesh.position) ? obj : best, null)
      : interactionObject(o => o.item.id === FUEL_STATION.id);
    if (!station) return toast('Chưa có trạm xăng; đặt bằng 0 · Đặt đồ (cấp 2, 150 xu).', 'error');
    if (vehicle.driving) { transferFuel(station); return; }
    approachObject(station, 'fuel', () => {
      if (B.Vector3.Distance(player.position, station.mesh.position) > FUEL_STATION.reach) return toast(`Lại gần trạm xăng trong ${FUEL_STATION.reach} m.`, 'error');
      fuelStation = station;
      fuelPanel.querySelector('p').textContent = `Trạm có ${tractor.stationAt(station.c, station.r, gameNow())}/${FUEL_STATION.capacity} xăng`;
      panels.open('fuelPanel');
    });
  }
  $('tractorToggle').onclick = () => { toggleTractor(); document.activeElement?.blur(); };
  $('tractorRefuel').onclick = () => { refuelTractor(); document.activeElement?.blur(); };
  function handleInputAction({ action }) {
    // Phím khác (M/H/J/số…) khi vòng công cụ đang mở: đóng vòng trước để trả input, tránh bảng ghi nhớ input đang khóa.
    if (toolWheel.open && action !== 'toolWheel') { toolWheel.close(); if (action === 'pause') return; }
    if (action === 'testPanel' && toggleDebugPanel) { void toggleDebugPanel(); return; }
    if (action === 'quickSave') { persist(true); return; }
    if (action === 'cursorToggle') { dismissCursorIntro(); if (!input.lockDeferredMouseLook()) cursorMode.toggle(); return; }
    if (action === 'muteToggle') { toast(audio.toggleMute() ? 'Đã tắt tiếng' : 'Đã bật tiếng'); return; }
    if (action === 'pause') cancelWork();
    if (action === 'pause' && debugPanel?.open) { debugPanel.close(); return; }
    if (action === 'pause' && teleport?.active) { teleport.reset(); return; }
    if (!debugPanel?.open && !teleport?.active) {
      if (action === 'help') { panels.toggle('helpPanel'); return; }
      if (action === 'map') { panels.toggle('mapPanel'); return; }
      if (action === 'inventory') { void panels.toggle('inventoryPanel'); return; }
      if (action === 'market') { void panels.toggle('marketPanel'); return; }
      if (action === 'quests') { questPanel.toggle(); return; }
    }
    const pickerOpen = panels.current === 'seedPanel' || panels.current === 'itemPanel';
    if (!input.enabled && !pickerOpen) return;
    const slot = /^hotbar([1-9]|10)$/.exec(action);
    if (slot) { chooseTool(Number(slot[1])); return; }
    if (!input.enabled) return;
    if (action === 'pause' && (movingObject || tool === T.MOVE)) { cancelItemMove(); updateHover(); return; }
    // Esc hủy chế độ Đặt đồ (như hướng dẫn "R xoay · Esc hủy"): về tay không, không đặt thêm món trả phí.
    if (action === 'pause' && tool === T.PLACE) { setTool(0); updateHover(); toast('Đã thoát Đặt đồ.'); return; }
    if (action === 'pause') { $('farmMenuToggle').click(); return; }
    if (action === 'hotbar11') { setTool(T.REMOVE); return; }
    if (action === 'feed' && FEATURES.animals) { setTool(T.FEED); return; }
    if (action === 'rotate') { rotatePlacement(); return; }
    // Ngồi máy kéo: player.controllable = false nhưng vẫn đổi công cụ được (cuốc/tưới/gieo/thu).
    if (action === 'toolWheel') { if ((player.controllable || vehicle.driving) && !teleport.active) toolWheel.openFromKey(); return; }
    if (action === 'processingInteract' && FEATURES.processing) return openProcessing();
    if (action === 'teleport') return openTeleport();
    if (action === 'tractorToggle') return toggleTractor();
    if (action === 'tractorRefuel') return refuelTractor();
    if (!player.controllable) return;
    if (action === 'sit') { cancelWork(); player.toggleSit(); }
    if (action === 'wave') { cancelWork(); player.wave(); }
  }
  const ambience = createAmbience(scene, env, td, water);
  player.speedAt = (x, z) => surface.typeAt(x, z).speed;
  let regrowAt = gameNow();
  function syncRegrowth(now = gameNow()) {
    regrowth.grow(regrowthDays(now, regrowAt));
    regrowAt = Math.max(regrowAt, now);
    return regrowAt;
  }
  const save = createSaveGame({ syncRegrowth, restoreRegrowth: (last, now) => { regrowAt = Number.isFinite(last) ? last : now; syncRegrowth(now); }, plantAssets, td, ponds, tiles, occupancy, terraform, sky, weather,
    seedWildTrees, now: () => gameNow(), getFarm: () => farm, setFarm: value => { cancelWork(); cancelItemMove(); if (panels.current === 'processingPanel') panels.close(); value.setGridWidth(td.NX); farm = value; storedTreeIndex = null; rainClockWarning = false; },
    getTractor: () => tractor, setTractor: value => { tractor = value; vehicle.reset(); },
    getTeleport: () => teleportState, setTeleport: value => { teleport.reset(); teleportState = value; },
    getUnlock: () => tiles.unlock,
    setUnlock: v => tiles.setUnlock(v) });

  // ---------------- camera ----------------
  const cam = new B.ArcRotateCamera("cam", -Math.PI / 2 - 0.3, 1.05, 16, new B.Vector3(-8, 1, 10), scene);
  const gameAudio = createGameAudio({ env, td, data, player, vehicle, weather, sky, ponds, cam });
  // setTarget retains its argument; keep the desired and smoothed positions separate.
  const followTarget = new B.Vector3(), cameraTarget = new B.Vector3();
  // T-057: camera xoay theo hướng đi; vận tốc lấy từ vị trí thật giữa hai frame.
  const cameraFollow = createCameraFollow(), followPrev = new B.Vector3(NaN, 0, 0);
  let followDriving = false;
  // T-058: chuột ẩn = rê để xoay camera (như game góc nhìn thứ 3); Alt bật/tắt, tự đổi theo việc đang làm.
  const cursorMode = createCursorMode();
  const lookDelta = { x: 0, y: 0 };
  input.onLockLost = () => { cursorMode.released(); };
  document.addEventListener('pointerlockchange', () => {
    // Babylon xoay khi kéo chuột: lúc chuột khóa thì tự xoay bằng rê chuột, tắt kéo để không xoay đôi.
    const pointers = cam.inputs.attached.pointers;
    if (input.mouseLook) {
      pointers?.detachControl();
    } else { pointers?.detachControl(); pointers?.attachControl(true); }
    hover = null; hoverCamPos.x = NaN;
  });
  // Công cụ cần chọn ô bằng chuột (đặt/dời/sơn/dỡ, đào đắp san, đổ nước): mặc định hiện chuột.
  const aimTool = () => tool === T.PLACE || tool === T.MOVE || tool === T.PAINT || tool === T.REMOVE || tool === T.FILL || isShape(tool);
  // T-073: ☰ Menu đang mở cũng là ngữ cảnh bảng → nhả khóa chuột để bấm được các nút trong menu.
  const cursorContext = () => !input.enabled || teleport.active || document.body.classList.contains('touch-menu-open') ? 'panel'
    : !vehicle.driving && (aimTool() || movingObject) ? 'aim' : 'play';
  const cursorChip = $('cursorChip'), cursorIntro = $('cursorIntro');
  let cursorChipId = '', cursorChipText = '', chipAnimation = false;
  let introSeen = false, introDeadline = 0;
  function dismissCursorIntro() { introSeen = true; cursorIntro.hidden = true; }
  function updateCursorHint(context) {
    const key = keyLabel(input.keysOf('cursorToggle')[0]);
    const state = cursorHint({ touch: input.mode === 'touch', panel: context === 'panel', locked: input.mouseLook,
      pending: input.lockPending, aimTool: context === 'aim', driving: vehicle.driving, key });
    if (state.id !== cursorChipId || state.text !== cursorChipText) {
      cursorChipId = state.id; cursorChipText = state.text;
      cursorChip.hidden = state.id === 'hidden';
      cursorChip.dataset.state = state.id;
      cursorChip.className = (chipAnimation = !chipAnimation) ? 'cursor-change-a' : 'cursor-change-b';
      cursorChip.replaceChildren();
      if (state.id !== 'hidden') {
        const icon = document.createElement('span'), full = document.createElement('span'), short = document.createElement('span');
        icon.textContent = state.icon; full.textContent = state.text; short.textContent = `[${key}]`;
        full.className = 'cursor-full'; short.className = 'cursor-short';
        cursorChip.append(icon, full, short);
        cursorChip.setAttribute('aria-label', state.text);
      }
    }
    if (!introSeen && state.id === 'pending') {
      introSeen = true; introDeadline = performance.now() + 12000;
      $('cursorIntroKey').textContent = `[${key}]`;
      cursorIntro.hidden = false;
    }
    if (!cursorIntro.hidden && (state.id !== 'pending' || performance.now() >= introDeadline)) cursorIntro.hidden = true;
  }
  /** Ô trước mặt nhân vật/máy kéo khi chuột đang ẩn. */
  // T-066: chuột ẩn – ô trước mặt khớp lưới (ô đứng + 1 bước theo 8 hướng, máy kéo 2 bước), có trễ để không nhảy ô.
  const aim = createAim();
  function frontCellPoint() {
    const p = actorPosition(), face = vehicle.driving ? vehicle.root.rotation.y : player.facing;
    // Đang làm việc / giữ E đứng yên: nhân vật tự quay về tâm ô việc → khóa hướng để ô sáng không nhảy sang ô chéo.
    const working = !vehicle.driving && (work.current || work.pending.length || (input.down('useToolHold') && !manualMove.x && !manualMove.y));
    const cell = aim.update(p.x, p.z, face, td.X0, td.Y0, vehicle.driving ? 2 : 1, !!working, vehicle.driving ? 0.04 : 0.18);
    groundPoint.set(td.X0 + cell.c + 0.5, 0, td.Y0 + cell.r + 0.5);
    groundPoint.y = td.hAt(groundPoint.x, groundPoint.z);
    return groundPoint;
  }
  function frontPoint() {
    const p = actorPosition(), face = vehicle.driving ? vehicle.root.rotation.y : player.facing;
    const d = vehicle.driving ? 2.6 : 1;
    groundPoint.set(p.x + Math.sin(face) * d, 0, p.z + Math.cos(face) * d);
    groundPoint.y = td.hAt(groundPoint.x, groundPoint.z);
    return groundPoint;
  }
  cam.lowerRadiusLimit = 4; cam.upperRadiusLimit = 90; cam.upperBetaLimit = 2.05; cam.wheelDeltaPercentage = 0.01;
  cam.minZ = 0.1; cam.maxZ = 2000; cam.panningSensibility = 0;
  // T-054: tầm tải/vẽ cây theo mức đồ họa; Cao giữ như cũ (vẽ hết).
  const treeReach = () => {
    // Tùy chỉnh: suy theo chất lượng cỏ đang chọn.
    const g = settings.data.graphics, level = g.preset === 'custom' ? g.grass : g.preset;
    return level === 'high' ? Infinity : level === 'low' ? 50 + cam.radius * 1.3 : 70 + cam.radius * 1.6;
  };
  nearCamera = (x, z) => Math.hypot(x - cam.target.x, z - cam.target.z) < treeReach();
  const lastCull = { x: Infinity, z: Infinity, radius: 0, preset: '', grass: '' };
  cam.inputs.removeByType("ArcRotateCameraKeyboardMoveInput"); cam.attachControl(canvas, true);
  input.attachTouchControls(configureTouchCamera(cam));

  teleport = createTeleport({
    getState: () => teleportState,
    getWorld: () => ({ td, tiles, farm, occupancy, walkables, water, vehicle }),
    player, vehicle, input, panel: createTeleportPanel(), toast,
    onTravel() {
      aim.reset();
      const want = followTarget.copyFrom(player.position); want.y += 1.1;
      const cx = want.x + cam.radius * Math.cos(cam.alpha) * Math.sin(cam.beta);
      const cz = want.z + cam.radius * Math.sin(cam.alpha) * Math.sin(cam.beta);
      want.y = Math.max(want.y, td.hAt(cx, cz) + 0.6 - cam.radius * Math.cos(cam.beta));
      cam.inertialAlphaOffset = 0; cam.inertialBetaOffset = 0; cam.inertialRadiusOffset = 0;
      followPrev.x = NaN; cameraFollow.reset(); // bước nhảy dịch chuyển không phải vận tốc đi
      cameraTarget.copyFrom(want);
      cam.setTarget(cameraTarget, false, false, true);
      refreshFarm(gameNow()); updateHover();
    },
  });
  $('teleportToggle').onclick = () => { panels.close(false); openTeleport(); };

  // ---------------- post-processing (soft glow + film tone); can be turned off for weak GPUs ----------------
  const pipe = new B.DefaultRenderingPipeline("post", true, scene, [cam]);
  pipe.fxaaEnabled = true;
  // T-056: MSAA 4x cho ảnh hậu kỳ – FXAA một mình làm lá/thân cây ở xa vỡ nét, nhấp nháy.
  pipe.samples = lowGpu ? 1 : 4;
  pipe.bloomEnabled = true; pipe.bloomThreshold = 0.8; pipe.bloomWeight = 0.28; pipe.bloomKernel = 64; pipe.bloomScale = 0.5;
  pipe.imageProcessingEnabled = true;
  const ip = pipe.imageProcessing;
  ip.toneMappingEnabled = true; ip.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 0.98; ip.contrast = 1.06;
  ip.vignetteEnabled = true; ip.vignetteWeight = 1.4; ip.vignetteStretch = 0.4; ip.vignetteColor = new B.Color4(0.08, 0.06, 0.12, 0);
  ip.colorCurvesEnabled = true;
  const curves = new B.ColorCurves(); curves.globalSaturation = 8; curves.highlightsHue = 40; curves.highlightsDensity = 12; curves.highlightsSaturation = 18;
  curves.shadowsHue = 230; curves.shadowsDensity = 10; curves.shadowsSaturation = 14; ip.colorCurves = curves;
  pipe.grainEnabled = true; pipe.grain.intensity = 4; pipe.grain.animated = true;
  const autoQuality = new AutoQuality();
  const dynamicResolution = new DynamicResolution();
  let appliedGrass = settings.data.graphics.grass, appliedDensity = settings.data.graphics.grassDensity;
  function applyGraphics() {
    const g = settings.data.graphics;
    quality = GRASS_DETAIL[g.grass];
    // Tắt "Tự giảm đồ họa" (fpsHud không còn gọi mẫu) → về độ phân giải đầy đủ ngay.
    if (!settings.data.autoReduceGraphics) dynamicResolution.reset(performance.now());
    // Sàn độ phân giải thực: máy tính 0,75 (cây xa không vỡ nét), điện thoại 0,5 (T-054/T-056).
    dynamicResolution.min = Math.min(1, Math.max(DynamicResolution.MIN, (lowGpu ? 0.5 : 0.75) / g.renderScale));
    if (dynamicResolution.scale < dynamicResolution.min) dynamicResolution.scale = dynamicResolution.min;
    engine.setHardwareScalingLevel(1 / (g.renderScale * dynamicResolution.scale));
    dynamicResolution.hold(performance.now());
    if (appliedGrass !== g.grass || appliedDensity !== g.grassDensity) {
      grass.build(quality.bush * g.grassDensity);
    }
    if (appliedGrass !== g.grass) fineGrass.build(quality.fine);
    appliedGrass = g.grass; appliedDensity = g.grassDensity;
    grass.setDistance(quality.distance);
    const on = g.postFx !== 'off', high = g.postFx === 'high';
    pipe.bloomEnabled = high; pipe.grainEnabled = high;
    pipe.imageProcessingEnabled = on; pipe.fxaaEnabled = on;
    ip.vignetteEnabled = high; ip.colorCurvesEnabled = high;
    $('quality').value = g.grass;
    $('post').checked = on; $('dens').value = String(g.grassDensity);
    $('autoGraphics').checked = settings.data.autoReduceGraphics;
    autoQuality.reset(performance.now());
  }
  function applyBrightness() {
    const value = settings.data.graphics.brightness;
    env.brightness = value; materialExposure.exposure = value;
    $("brightness").value = String(value); $("brightnessValue").textContent = `${Math.round(value * 100)}%`;
  }
  applyGraphics(); applyBrightness();
  const updateFarForestQuality = () => {
    const g = settings.data.graphics;
    const level = g.preset === 'custom' ? g.grass : g.preset;
    farRing.setQuality(level); lockedBoundary.setQuality(level);
  };
  updateFarForestQuality();
  void farRing.loadForest().catch(error => console.warn('Không thể tải rừng xa:', error));

  // ---------------- tools ----------------
  const T = { ...TOOLS, DIG: 5, RAISE: 6, FLATTEN: 7, FILL: 8, PAINT: 9, PLACE: 10, REMOVE: 11, FEED: 12, SPRINKLER: 13, MOVE: 14 };
  /** T-061: âm khi máy kéo làm xong một vùng (cuốc/tưới/gieo/thu). */
  const TOOL_SFX = { [T.HOE]: SFX.hoe, [T.WATER]: SFX.water, [T.SEED]: SFX.seed, [T.CLEAR]: SFX.harvest };
  const isShape = t => t >= 5 && t <= 7;
  // which character animation each tool plays (see Player.js ACTION_TOOL for the hand-held tool)
  const TOOL_ANIM = { [T.HOE]: "Hoe", [T.WATER]: "Water", [T.SEED]: "Plant", [T.CLEAR]: "Harvest", [T.DIG]: "Dig", [T.RAISE]: "Dig",
    [T.FLATTEN]: "Dig", [T.FILL]: "Water", [T.PAINT]: "Paint", [T.PLACE]: "Build", [T.REMOVE]: "Build", [T.FEED]: "Plant", [T.SPRINKLER]: "Build" };
  let tool = T.HOE, flatTarget = null, movingObject = null;
  // T-070: độ cao San phẳng = chỗ đang đứng; đứng sát hố (mặt đất bị hố kéo trũng chút ít) thì lấy mặt đất ban đầu.
  function flattenTarget() {
    const p = actorPosition(), stand = td.hAt(p.x, p.z), [vc, vr] = td.vertexOf(p.x, p.z);
    const base = td.inside(vc, vr) ? td.BASE_H[td.idx(vc, vr)] : stand;
    return Math.abs(stand - base) < 0.15 ? base : stand;
  }
  const placement = new TouchPlacement();
  let draggingGhost = false, ghostDragC = 0, ghostDragR = 0;
  const setTool = (t, openPicker = false) => {
    if (t === T.FEED && (!FEATURES.animals || !farm.canFeed)) { toast('Sắp có · chờ mô hình vật nuôi', 'error'); return; }
    cancelTouchPlacement(); placement.selectTool(t);
    const changed = t !== tool && t !== 0; // chỉ khi cầm công cụ khác thật (không kêu khi chọn lại / buông tay)
    storedTreeIndex = null; cancelWork(); movingObject = null; tool = t; flatTarget = null;
    ui.selectTool(t, openPicker); updateGhost(); updateTouchActions();
    if (changed) audio.play(SFX.toolEquip);
  };
  cancelItemMove = () => { if (movingObject || tool === T.MOVE) setTool(T.HOE); };
  const chooseTool = (t, toggle = false) => {
    if (toggle && t === tool) { panels.close(); setTool(0); document.activeElement?.blur(); return; }
    // Đặt đồ luôn mở bảng chọn món (hướng dẫn "0 mở Đồ đặt"); Gieo chỉ mở khi chưa chọn giống.
    const openPicker = t === tool || (t === T.SEED && !farmHud.selectedSeed()) || t === T.PLACE;
    panels.close();
    setTool(t, openPicker);
    if (!panels.current) document.activeElement?.blur();
  };
  // surface + item pickers
  for (const s of SURFACES) { const o = document.createElement("option"); o.value = s.id; o.textContent = s.name; $("surfSel").appendChild(o); }
  function itemTitle(it, def) {
    if (getDecor(it.id)) return `${it.blocking ? 'Chặn đường' : 'Đi xuyên được'} · Di chuyển miễn phí · X bán lại ${decorRefund(it.id)} xu (50%)`;
    if (getProcessingBuilding(it.id)) return `${QUEUE_CAPACITY} mẻ chờ · ${keyLabel(input.keysOf('processingInteract')[0])} tương tác trong 2 m · dỡ mất hàng chờ`;
    if (it.id === TELEPORT_POST.id) return `Tối đa ${TELEPORT_POST.limit} trụ · ${keyLabel(input.keysOf('teleport')[0])} tương tác trong 2 m · dỡ không hoàn tiền`;
    if (it.id === FUEL_STATION.id) return `Tích ${FUEL_STATION.capacity} xăng · 1 mỗi ${FUEL_STATION.refillSeconds} giây · dỡ không hoàn tiền`;
    return `${def.cycleSeconds / 60} phút/lượt · tối đa ${def.limit} · dỡ không hoàn tiền`;
  }
  for (const it of catalog.items.filter(it => it.placementEnabled !== false && isBuyable(it.kind, it.id))) {
    const o = document.createElement("option"), def = getDecor(it.id) ?? getBuilding(it.id) ?? getProcessingBuilding(it.id) ?? (it.id === FUEL_STATION.id ? FUEL_STATION : it.id === TELEPORT_POST.id ? TELEPORT_POST : null);
    o.value = it.id;
    const price = def ? Object.entries(def.cost).map(([key, value]) => `${value} ${key === 'coins' ? 'xu' : 'kim cương'}`).join(' + ') : '';
    o.textContent = `${it.name} (${it.footprint[0]}×${it.footprint[1]})${def ? ` · cấp ${def.requiredLevel} · ${price}` : ''}`;
    if (def) o.title = itemTitle(it, def);
    $("itemSel").appendChild(o);
  }
  $("surfSel").value = "1";
  let rot = 0, ghost = null, ghostItem = null;
  function updateGhost() {
    const want = tool === T.PLACE ? (movingObject?.item.id ?? $("itemSel").value) : null;
    if (ghostItem !== want) {
      ghost?.dispose(); ghost = null; ghostItem = want;
      if (want) { try { ghost = occupancy.makeGhost(want); } catch { toast('Chưa có mô hình đồ đặt.', 'error'); } }
    }
    if (ghost) ghost.setEnabled(!!hover);
  }
  panels.prepare('itemPanel', () => props.loadRemaining(), () => {
    ui.updateItems(farm); ghostItem = null; updateGhost();
  });
  ui.buildItems(catalog.items); ui.selectItem();
  $("itemSel").onchange = () => { setTool(T.PLACE); ui.selectItem(); panels.close(); };
  $('itemMove').hidden = !FEATURES.decor;
  document.querySelector('#tools button[data-t="12"]').hidden = !FEATURES.animals;
  $("itemMove").onclick = () => { panels.close(); setTool(T.MOVE); };
  // T-063: hai ô chọn nằm trên thanh công cụ – chọn xong trả focus để WASD/phím số không bị ô SELECT nuốt.
  $("surfSel").onchange = e => { setTool(T.PAINT); e.target.blur(); };
  $("brush").addEventListener("change", e => { cancelWork(); e.target.blur(); });
  // T-050: thanh công cụ thành vòng chọn kiểu GTA (giữ Tab / nút công cụ cảm ứng); ✋ giữa vòng = tay không.
  let wheelInputBefore = true;
  const toolWheel = createToolWheel({ root: $('tools'), center: $('toolWheelCenter'), label: $('toolWheelLabel'),
    keysOf: () => input.keysOf('toolWheel'),
    onOpen: () => { cancelTouchPlacement(); cancelWork(); wheelInputBefore = input.requested; input.enabled = false; },
    onClose: () => { if (!panels.current) input.enabled = wheelInputBefore; },
    onSelect: t => chooseTool(t),
  });
  document.querySelectorAll("#tools button[data-t]").forEach(b => (b.onclick = () => { toolWheel.close(); chooseTool(+b.dataset.t); }));
  // Thanh xác nhận đặt đồ (T-046) + nút chọn công cụ (T-050) trong dock cảm ứng; chạm ô đất để làm.
  const touchActions = document.createElement('div'); touchActions.id = 'touchWorkActions';
  const toolButton = document.createElement('button'); toolButton.id = 'touchTool'; toolButton.type = 'button';
  toolButton.setAttribute('aria-label', 'Chọn công cụ'); toolButton.setAttribute('aria-controls', 'tools');
  const placementBar = document.createElement('div'); placementBar.className = 'touch-placement-actions';
  const confirmButton = document.createElement('button'); confirmButton.textContent = '✓ Đặt';
  const rotateButton = document.createElement('button'); rotateButton.textContent = '⟳ Xoay';
  const cancelButton = document.createElement('button'); cancelButton.textContent = '✕ Hủy';
  placementBar.append(confirmButton, rotateButton, cancelButton); touchActions.append(placementBar, toolButton);
  $('gameUI').appendChild(touchActions);
  // Vòng công cụ khóa input nhưng không được ẩn nút đang giữ: trình duyệt sẽ hủy (pointercancel) thao tác kéo-chọn.
  const touchActionsHidden = () => input.mode !== 'touch' || (!input.enabled && !toolWheel.open);
  function updateTouchActions() {
    touchActions.hidden = touchActionsHidden();
    placementBar.hidden = !placement.preview;
    const icon = document.querySelector?.(`#tools button[data-t="${movingObject ? T.PLACE : tool}"] span`)?.textContent ?? '';
    const toolIcon = icon || '✋';
    if (toolButton.textContent !== toolIcon) toolButton.textContent = toolIcon;
  }
  cancelTouchPlacement = () => {
    placement.cancel(); draggingGhost = false;
    ghost?.setEnabled(false); updateTouchActions();
  };
  function rotatePlacement() {
    audio.play(SFX.rotate);
    if (placement.preview) { placement.rotate(); rot = placement.preview.rot; }
    else rot = (rot + 1) % 4;
    updateHover();
  }
  rotateButton.onclick = rotatePlacement;
  cancelButton.onclick = () => { cancelTouchPlacement(); if (movingObject) setTool(T.MOVE); };
  confirmButton.onclick = () => {
    if (!input.enabled || !placement.preview) return;
    updateHover();
    if (!hover) return;
    // Chụp đích trước khi bỏ preview: dùng nguyên đường hàng việc/occupancy hiện tại.
    const target = { ...hover };
    placement.confirm(); ghost?.setEnabled(false); updateTouchActions(); apply(target);
  };
  toolButton.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (input.mode === 'touch' && (input.enabled || toolWheel.open)) toolWheel.openFromTouch(event);
  });
  toolButton.addEventListener('contextmenu', event => event.preventDefault());
  const offTouchMode = bus.on('input:mode', () => { cancelTouchPlacement(); updateGhost(); updateDebugToggleLocation(); });
  updateTouchActions();
  // Ô đất sáng hình vuông (khớp lưới); cọ nắn đất (vùng tròn) dùng đĩa tròn.
  const hl = B.MeshBuilder.CreatePlane("hl", { size: 0.96 }, scene); hl.rotation.x = Math.PI / 2;
  const hlRound = B.MeshBuilder.CreateDisc("hlRound", { radius: 0.5, tessellation: 32 }, scene); hlRound.rotation.x = Math.PI / 2;
  const hlm = new B.StandardMaterial("hlm", scene); hlm.disableLighting = true; hlm.alpha = 0.3; hlm.emissiveColor = new B.Color3(1, 1, 0.6);
  for (const mark of [hl, hlRound]) { mark.material = hlm; mark.isPickable = false; mark.isVisible = false; }
  const pickIdentity = B.Matrix.Identity();
  const groundRay = new B.Ray(new B.Vector3(), new B.Vector3());
  const groundPoint = new B.Vector3();
  const hoverCell = { c: 0, r: 0, x: 0, z: 0 };
  const hoverGood = new B.Color3(0.7, 1, 0.5), hoverBad = new B.Color3(1, 0.45, 0.35);
  const ghostGood = new B.Color3(0.4, 1, 0.5), ghostBad = new B.Color3(1, 0.35, 0.3);
  let hover = null, hoverC = NaN, hoverR = NaN, hoverTool = null, hoverRot = -1, hoverBrush = -1;
  let hoverFarm = null, hoverRevision = -1, hoverWorldRevision = -1, hoverDriving = false, hoverItem = null;
  function rayBelowGround(t) {
    groundPoint.copyFrom(groundRay.origin);
    groundRay.direction.scaleAndAddToRef(t, groundPoint);
    return groundPoint.y < td.hAt(groundPoint.x, groundPoint.z);
  }
  function pickGround(pointer = input.mode === 'touch' ? input.pointer : null) {
    // pointerup cảm ứng được phân loại trước handler Babylon, dùng đúng vị trí vừa thả.
    const p = pointer;
    scene.createPickingRayToRef(p ? p.x : scene.pointerX, p ? p.y : scene.pointerY, pickIdentity, groundRay, cam);
    // T-066: dò thô rồi chia đôi đoạn cuối → điểm chạm thật, không vượt sang ô phía sau khi camera nghiêng thấp.
    let t = rayGroundT(rayBelowGround);
    const ground = Number.isFinite(t);
    if (ground) rayBelowGround(t); // để groundPoint = điểm chạm
    // Công trình/đồ đặt cao hơn mặt đất: tia trúng thân mô hình thì chọn ô chân gần nhất của nó,
    // không xuyên qua trúng ô đất phía sau (dỡ/thu/mở máy bằng cách nhấp lên mô hình).
    if (tool !== 0 && tool !== T.PLACE && !isShape(tool)) {
      const hit = pickObject(ground ? t : Infinity);
      if (hit) return hit;
    }
    return ground ? groundPoint : null;
  }
  // mesh → đồ đặt; chỉ dựng lại khi thế giới đổi (đặt/dỡ/di chuyển tăng farmWorldRevision) hoặc có mesh đã hủy.
  const objectOwners = new Map();
  let ownersRevision = -1;
  function pickObject(maxDistance) {
    let stale = ownersRevision !== farmWorldRevision;
    if (!stale) for (const mesh of objectOwners.keys()) if (mesh.isDisposed()) { stale = true; break; }
    if (stale) {
      objectOwners.clear(); ownersRevision = farmWorldRevision;
      for (const obj of occupancy.objects) {
        if (!obj.mesh) continue;
        objectOwners.set(obj.mesh, obj);
        for (const child of obj.mesh.getChildMeshes(false)) objectOwners.set(child, obj);
      }
    }
    if (!objectOwners.size) return null;
    const pick = scene.pickWithRay(groundRay, mesh => mesh.isEnabled() && objectOwners.has(mesh), false);
    if (!pick?.hit || pick.distance >= maxDistance) return null;
    const obj = objectOwners.get(pick.pickedMesh), [w, h] = occupancy.footprint(obj.item, obj.rot);
    const c = Math.max(obj.c, Math.min(obj.c + w - 1, Math.floor(pick.pickedPoint.x - td.X0)));
    const r = Math.max(obj.r, Math.min(obj.r + h - 1, Math.floor(pick.pickedPoint.z - td.Y0)));
    groundPoint.set(td.X0 + c + 0.5, 0, td.Y0 + r + 0.5);
    groundPoint.y = td.hAt(groundPoint.x, groundPoint.z);
    return groundPoint;
  }
  // Máy kéo giữ tầm thao tác cũ. Đi bộ đo tới mép ô, không tác động xa.
  const near = (x, z) => vehicle.driving ? Math.hypot(x - actorPosition().x, z - actorPosition().z) < 7
    : edgeDistance(player.position, { x0: x - 0.5, x1: x + 0.5, z0: z - 0.5, z1: z + 0.5 }) <= WORK_REACH;
  function updateHover() {
    const preview = input.mode === 'touch' && tool === T.PLACE ? placement.preview : null;
    // Chuột đang ở trên khung HUD/bảng (rời canvas): không chọn ô đất nằm dưới UI.
    const offCanvas = input.mode !== 'touch' && !input.mouseLook && !input.lockPending && !input.pointer.overCanvas;
    const p = preview ? { x: td.X0 + preview.c + 0.5, z: td.Y0 + preview.r + 0.5 } : offCanvas ? null : (input.mouseLook || input.lockPending) ? (isShape(tool) ? frontPoint() : frontCellPoint()) : pickGround();
    if (!p) { hl.isVisible = hlRound.isVisible = false; hover = null; ghost?.setEnabled(false); updateTileStatus(gameNow()); return; }
    const c = Math.floor(p.x - td.X0), r = Math.floor(p.z - td.Y0);
    const brush = +$("brush").value, selectedItem = movingObject?.item.id ?? $("itemSel").value;
    // The marker is cell-based; validate placement/status once per changed cell/state.
    if (!isShape(tool) && hover && hoverC === c && hoverR === r && hoverTool === tool && hoverRot === rot &&
      hoverBrush === brush && hoverFarm === farm && hoverRevision === farm.revision && hoverWorldRevision === farmWorldRevision &&
      hoverDriving === vehicle.driving && hoverItem === selectedItem && tool !== T.CLEAR && !getProcessingBuilding(occupancy.at(c, r)?.item.id)) return;
    hoverC = c; hoverR = r; hoverTool = tool; hoverRot = rot; hoverBrush = brush;
    hoverFarm = farm; hoverRevision = farm.revision; hoverWorldRevision = farmWorldRevision; hoverDriving = vehicle.driving; hoverItem = selectedItem;
    hover = hoverCell;
    hover.c = c; hover.r = r;
    hover.x = isShape(tool) ? p.x : td.X0 + c + 0.5;
    hover.z = isShape(tool) ? p.z : td.Y0 + r + 0.5;
    let size = isShape(tool) ? 2.6 : tool === T.PAINT ? brush * 2 + 1 : vehicle.driving && walkHoldTool(tool) ? 3 : 1, ok;
    if (tool === T.PLACE) {
      const item = movingObject?.item ?? occupancy.items[$("itemSel").value];
      if (!item) { hl.isVisible = hlRound.isVisible = false; return; }
      const w = item.footprint[rot % 2 ? 1 : 0], h = item.footprint[rot % 2 ? 0 : 1];
      // footprint centred on the cursor cell
      hover.c = c - Math.floor((w - 1) / 2); hover.r = r - Math.floor((h - 1) / 2);
      hover.x = td.X0 + hover.c + w / 2; hover.z = td.Y0 + hover.r + h / 2;
      ok = occupancy.canPlace(item.id, hover.c, hover.r, rot, { movingId: movingObject?.id ?? 0 }) === true;
      updateGhost();
      if (ghost) { ghost.position.set(hover.x, td.hAt(hover.x, hover.z), hover.z); ghost.rotation.set(0, -rot * Math.PI / 2, 0); ghost.material.setColor3("tint", ok ? ghostGood : ghostBad); }
      hl.isVisible = hlRound.isVisible = false;
    } else {
      const mark = isShape(tool) ? hlRound : hl;
      (mark === hl ? hlRound : hl).isVisible = false;
      mark.scaling.set(size, size, 1);
      mark.position.set(hover.x, td.hAt(hover.x, hover.z) + 0.05, hover.z); mark.isVisible = true;
      if (tool === T.PAINT) ok = surface.canPaint(c, r) === true;
      else if (tool === T.REMOVE) ok = !!occupancy.at(c, r) || (td.inside(c, r) && !!hasRemovable(farm.getTile(r * td.NX + c)));
      else if (tool === T.MOVE) ok = !!getDecor(occupancy.at(c, r)?.item.id);
      else if (tool === T.SPRINKLER) ok = tiles.canFarm(c, r) === true && tiles.get(c, r) < 3 && farm.wallet.get('medals') >= SPRINKLER_COST;
      else if (tool === T.CLEAR && getBuilding(occupancy.at(c, r)?.item.id)) {
        const obj = occupancy.at(c, r);
        ok = !!farm.buildingStatus(obj.c, obj.r, gameNow())?.ready;
      }
      else if (tool === 0) ok = td.inside(c, r) && td.zoneAt(hover.x, hover.z) <= tiles.unlock;
      else ok = (isShape(tool) || tool === T.FILL ? td.zoneAt(hover.x, hover.z) <= tiles.unlock : tiles.canFarm(c, r) === true);
    }
    const processor = occupancy.at(c, r);
    if (processor && getProcessingBuilding(processor.item.id) && tool !== T.REMOVE && tool !== T.PLACE && tool !== T.MOVE) ok = processingDistance(processor, actorPosition()) <= 2;
    updateTileStatus(gameNow());
    hlm.emissiveColor.copyFrom(ok ? hoverGood : hoverBad);
  }
  let statusC = NaN, statusR = NaN, statusFarm = null, statusRevision = -1, statusWorld = -1, statusTime = -Infinity;
  function updateTileStatus(now) {
    const label = $("tileStatus");
    const hint = (mouse, touch) => input.mode === 'touch' ? touch : mouse;
    if (!hover || !td.inside(hover.c, hover.r)) { statusC = NaN; setDomValue(label, 'textContent', ''); return; }
    if (statusFarm === farm && statusC === hover.c && statusR === hover.r && statusRevision === farm.revision &&
      statusWorld === farmWorldRevision && now >= statusTime && now - statusTime < 1000) return;
    statusFarm = farm; statusC = hover.c; statusR = hover.r; statusRevision = farm.revision; statusWorld = farmWorldRevision; statusTime = now;
    const id = hover.r * td.NX + hover.c, tile = farm.getTile(id);
    const obj = occupancy.at(hover.c, hover.r), def = obj && getBuilding(obj.item.id);
    if (obj && getDecor(obj.item.id)) {
      setDomValue(label, 'textContent', `${obj.item.name ?? obj.item.id} · ${obj.item.blocking ? 'Chặn đường' : 'Đi xuyên được'} · ${FEATURES.decor ? 'Đặt đồ → Di chuyển · ' : ''}${hint('X bán', 'Dỡ bán')} +${decorRefund(obj.item.id)} xu (50%)`);
      return;
    }
    if (obj?.item.id === TELEPORT_POST.id) {
      setDomValue(label, 'textContent', `${teleportState.get(obj.c, obj.r)?.name ?? TELEPORT_POST.name} · ${hint(keyLabel(input.keysOf('teleport')[0]), 'Menu →')} dịch chuyển trong 2 m · ${hint('X dỡ', 'Dỡ')} (không hoàn tiền)`);
      return;
    }
    if (obj?.item.id === FUEL_STATION.id) {
      try {
        setDomValue(label, 'textContent', `Trạm xăng · ${tractor.stationAt(obj.c, obj.r, now)}/${FUEL_STATION.capacity} xăng · ${hint(keyLabel(input.keysOf('tractorRefuel')[0]), 'Nạp xăng')} để nạp trong ${FUEL_STATION.reach} m · ${hint('X dỡ', 'Dỡ')} (không hoàn tiền)`);
      } catch (error) { setDomValue(label, 'textContent', error.message); }
      return;
    }
    if (obj && getProcessingBuilding(obj.item.id) && !FEATURES.processing) {
      setDomValue(label, 'textContent', `${obj.item.name} · ${hint('X dỡ', 'Dỡ')} mất hàng chờ`); return;
    }
    if (obj && getProcessingBuilding(obj.item.id)) {
      const processor = getProcessingBuilding(obj.item.id), status = farm.processingStatus(obj.c, obj.r, now);
      const ready = status?.jobs.filter(job => job.ready).length ?? 0;
      setDomValue(label, 'textContent', `${processor.name} · ${ready ? `${ready} mẻ chờ lấy` : `${status?.jobs.length ?? 0}/${QUEUE_CAPACITY} mẻ`} · ${hint(`Nhấp / ${keyLabel(input.keysOf('processingInteract')[0])}`, 'Chế biến')} trong 2 m · ${hint('X dỡ', 'Dỡ')} mất hàng chờ`);
      return;
    }
    if (def) {
      const status = farm.buildingStatus(obj.c, obj.r, now);
      const seconds = Math.ceil((status?.msLeft ?? 0) / 1000);
      setDomValue(label, 'textContent', `${def.name} · ${status?.ready ? hint('Sẵn sàng thu · 4 để thu', 'Sẵn sàng · dùng Thu') : `Còn ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`} · ${hint('X để dỡ', 'Dỡ')} (không hoàn tiền)`);
      return;
    }
    const plantId = tile.crop?.cropId ?? tile.perennial?.plantId;
    let text = '';
    if (tile.animal && !FEATURES.animals) {
      text = `Vật nuôi (tạm ẩn) · ${hint('X để dỡ', 'Dỡ')}`;
    } else if (tile.animal) {
      const def = getAnimal(tile.animal.animalId), status = animalStatus(tile.animal, now);
      text = `${def.name} · ${status.ready ? hint('Có sản phẩm · 4 để thu', 'Có sản phẩm · dùng Thu') : status.hungry ? (FEATURES.animals ? hint('Đói · F để cho ăn', 'Đói · Cho ăn') : 'Đói') : `Đang nuôi ${Math.floor(status.progress * 100)}%`} · Thức ăn ${Math.round(status.feedRatio * 100)}% · ${hint('X để dỡ', 'Dỡ')}`;
    } else if (plantId) {
      const progress = farm.growthAt(id, now);
      const seconds = ripenessSeconds(farm, id, now);
      const maturity = ripenessStatus(progress, seconds);
      text = `${getPlant(plantId).name} · ${maturity}${tile.perennial ? hint(' · X để dỡ', ' · Dỡ') : ''}`;
    } else if (tile.sprinkler) text = `Vòi tưới · Giữ ướt vùng 3×3 · ${hint('X để dỡ', 'Dỡ')}`;
    if (farm.isWildTree(id)) {
      const def = getPlant(plantId);
      // T-075: khóa (cấp/khu) nói trước, không nói "thu hoạch được"; có quả thì nhắc phím hái.
      const fruit = farm.growthAt(id, now) >= 1, seconds = ripenessSeconds(farm, id, now);
      const state = farm.level < def.requiredLevel ? `🔒 Cần cấp ${def.requiredLevel}` : td.ZN[id] > tiles.unlock ? '🔒 Khu chưa mở khóa'
        : fruit ? hint('Đã chín · 4 để hái', 'Đã chín · dùng Thu') : ripenessStatus(farm.growthAt(id, now), seconds);
      text = `${def.name} · Cây hoang · ${state} · ${hint('5 hoặc X', 'Đào hoặc Dỡ')} đào vào kho`;
    }
    if (text && ((plantId && !plantAssets.hasAsset(plantId)) || (FEATURES.animals && tile.animal && !plantAssets.hasAsset(tile.animal.animalId)))) text += ' · Chưa có mô hình';
    if (label.textContent !== text) label.textContent = text;
  }
  const walkHoldTool = t => t >= T.HOE && t <= T.CLEAR;
  let walkHeldWarned = false;
  const normalToast = toast;
  function walkToast(message, type, key) {
    // Câu rỗng (vd Tưới thành công gọi toast(waterReason='')) không được "dùng mất" lượt báo lỗi.
    if (type === 'error' && message) {
      if (walkHeldWarned) return;
      walkHeldWarned = true;
    }
    normalToast(message, type, key);
  }
  function apply(target = hover, walkingHold = false) {
    const toast = walkingHold ? walkToast : normalToast;
    const hover = target;
    if (teleport.active || !input.enabled || !hover) return;
    if (tool === 0 && input.mouseLook) {
      // Chuột ẩn: tay không chỉ tương tác vật trước mặt (máy chế biến, cột dịch chuyển, trạm xăng), không đi tới ô.
      const obj = occupancy.at(hover.c, hover.r);
      if (FEATURES.processing && getProcessingBuilding(obj?.item.id)) return openProcessing(obj);
      if (!vehicle.driving && obj?.item.id === TELEPORT_POST.id) return openTeleport(obj);
      if (!vehicle.driving && obj?.item.id === FUEL_STATION.id) return refuelTractor(obj);
      return;
    }
    if (tool === 0) {
      if (vehicle.driving) return toast('Xuống xe để đi tới ô.', 'error');
      cancelWork();
      if (!td.inside(hover.c, hover.r) || td.zoneAt(hover.x, hover.z) > tiles.unlock) return toast('Không đến được chỗ này', 'error');
      work.enqueue(walkDestination(hover.x, hover.z));
      if (input.mode === 'mouse' && Math.hypot(player.position.x - hover.x, player.position.z - hover.z) > 3) toast('Đang đi tới…');
      workMarkers.update(); return;
    }
    const id = td.idx(hover.c, hover.r);
    if (farm.isWildTree(id)) {
      const def = getPlant(farm.getTile(id).perennial.plantId);
      if (td.ZN[id] > tiles.unlock) return toast('Khu này chưa mở khóa', 'error');
      if (farm.level < def.requiredLevel) return toast(`Cần cấp ${def.requiredLevel}`, 'error');
    }
    const obj = occupancy.at(hover.c, hover.r);
    if (tool !== T.REMOVE && tool !== T.PLACE && tool !== T.MOVE) {
      if (FEATURES.processing && getProcessingBuilding(obj?.item.id)) return openProcessing(obj);
      if (!vehicle.driving && obj?.item.id === TELEPORT_POST.id) return openTeleport(obj);
      if (!vehicle.driving && obj?.item.id === FUEL_STATION.id) return refuelTractor(obj);
    }
    if (tool === T.PLACE) {
      // Kiểm tra trước khi đi: ô xa bị chặn/chưa mở/thiếu tiền thì báo ngay, không đi tới rồi im lặng.
      const item = movingObject?.item ?? occupancy.items[$('itemSel').value];
      if (!item) { void panels.open('itemPanel'); return; }
      const ok = occupancy.canPlace(item.id, hover.c, hover.r, rot, { movingId: movingObject?.id ?? 0 });
      if (ok !== true) return toast(ok, 'error');
    }
    const storedTree = storedTreeIndex === null ? null : farm.treeStorage()[storedTreeIndex];
    const snapshot = { storedTree, storedIndex: storedTreeIndex, tool, hover: { ...hover }, seed: farmHud.selectedSeed(), item: $('itemSel').value,
      surface: +$('surfSel').value, brush: +$('brush').value, rot, movingObject };
    if (vehicle.driving) { if (near(hover.x, hover.z)) executeTool(snapshot); return; }
    // Sơn cỡ 3×3/5×5 tách từng ô; mỗi ô tự kiểm luật và có mốc hoạt ảnh riêng.
    const radius = tool === T.PAINT ? snapshot.brush : 0;
    let distantWork = false;
    for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
      const h = { ...hover, c: hover.c + dc, r: hover.r + dr };
      if (radius) { [h.x, h.z] = td.cellCenter(h.c, h.r); }
      const targetObject = occupancy.at(h.c, h.r);
      let bounds = { x0: td.X0 + h.c, z0: td.Y0 + h.r, x1: td.X0 + h.c + 1, z1: td.Y0 + h.r + 1 };
      if (tool === T.PLACE) {
        const item = movingObject?.item ?? occupancy.items[snapshot.item];
        if (!item) return;
        const [w, height] = occupancy.footprint(item, rot);
        bounds.x1 = bounds.x0 + w; bounds.z1 = bounds.z0 + height;
      } else if (targetObject) bounds = objectBounds(td, occupancy, targetObject);
      const key = `${tool}:${h.c},${h.r}`;
      if (!isShape(tool) && input.down('useToolHold') && heldCells.has(key)) continue;
      if (walkingHold) {
        if (td.inside(h.c, h.r) && td.zoneAt(h.x, h.z) <= tiles.unlock && edgeDistance(player.position, bounds) <= WORK_REACH) {
          heldCells.add(key);
          if (tool === T.SEED && (snapshot.storedTree || snapshot.seed)) void plantAssets.ensure(snapshot.storedTree?.plantId ?? snapshot.seed);
          executeTool({ ...snapshot, hover: h, brush: 0 }, true);
        }
        continue;
      }
      const accepted = work.enqueue({ key, x: h.x, z: h.z, bounds, animation: TOOL_ANIM[tool] ?? 'Build',
        valid: () => td.inside(h.c, h.r) && td.zoneAt(h.x, h.z) <= tiles.unlock &&
          (!targetObject || occupancy.at(h.c, h.r)?.id === targetObject.id),
        execute: () => executeTool({ ...snapshot, hover: h, brush: 0 }),
        // Giữ E/chuột rê qua nhiều ô: việc trùng vật sau khi dỡ xong là bình thường, không báo.
        skipped: () => { if (!input.down('useToolHold')) toast('Chỗ này đã thay đổi, bỏ qua việc.', 'error'); },
      });
      if (accepted && tool === T.SEED && (snapshot.storedTree || snapshot.seed)) void plantAssets.ensure(snapshot.storedTree?.plantId ?? snapshot.seed);
      if (accepted && !isShape(tool) && input.down('useToolHold')) heldCells.add(key);
      if (accepted && !input.down('useToolHold') && input.mode === 'mouse' && edgeDistance(player.position, bounds) > 3) distantWork = true;
    }
    if (distantWork) toast('Đang đi tới…');
    workMarkers.update();
  }
  function executeTool({ storedTree, storedIndex, tool, hover, seed, item, surface: surfaceId, brush, rot: rotation, movingObject: moving }, walkingHold = false) {
    const toast = walkingHold ? walkToast : normalToast;
    if (teleport.active || !input.enabled) return;
    if (!hover) return;
    if (tool === T.MOVE) {
      const obj = occupancy.at(hover.c, hover.r);
      if (!obj || !getDecor(obj.item.id) || !obj.mesh) { toast('Chọn trang trí / nội thất đã mua và có mô hình.', 'error'); return; }
      setTool(T.PLACE); movingObject = obj; rot = obj.rot;
      ui.selectTool(T.PLACE); $('toolName').textContent = 'Di chuyển · chọn chỗ mới · R xoay · Esc hủy';
      if (input.mode === 'touch') {
        const [w, h] = occupancy.footprint(obj.item, rot);
        placement.begin(obj.c + Math.floor((w - 1) / 2), obj.r + Math.floor((h - 1) / 2), rot);
        updateTouchActions();
      }
      updateGhost(); updateHover(); toast('Chọn chỗ mới · R xoay · Esc hủy.'); return;
    }
    if (tool === T.SEED && !storedTree) {
      if (seed && (!plantAssets.hasAsset(seed) || plantAssets.failed(seed))) { toast('Chưa có mô hình cho giống này', 'error'); return; }
      // Wait for validation of all stages before spending coins or tractor fuel.
      if (seed && !plantAssets.get(seed)) {
        void plantAssets.ensure(seed).then(asset => {
          if (!asset && !scene.isDisposed && farmHud.selectedSeed() === seed) toast('Chưa có mô hình cho giống này', 'error');
        });
        toast('Đang tải mô hình giống…'); return;
      }
    }
    if (storedTree && vehicle.driving) return toast('Xuống xe để đặt cây từ kho.', 'error');
    if (vehicle.driving && walkHoldTool(tool)) {
      const now = gameNow(), beforeLevel = farm.level;
      const total = { coins: 0, diamonds: 0, xp: 0, qty: 0, lost: 0 };
      try {
        const result = tractor.workArea(farm.level, hover.c, hover.r, now, (c, r) => {
          const cell = workTractorCell({ td, tiles, farm, occupancy, plantAssets, near }, c, r, tool, seed, now);
          if (cell.ok) farm.recordGuide({ type: 'tractor', id: r * td.NX + c });
          if (cell.ok && cell.reward) {
            total.coins += cell.reward.coins ?? cell.reward.money?.coins ?? 0;
            total.diamonds += cell.reward.money?.diamonds ?? 0;
            total.xp += cell.reward.xp ?? 0;
            total.qty += cell.reward.resource?.qty ?? 0;
            total.lost += cell.reward.resource?.lost ?? 0;
          }
          return cell;
        });
        let message = result.ok ? `Đã làm ${result.count} ô · −${result.count} xăng${result.fuel === 0 ? ' · Hết xăng' : ''}` : result.reason;
        if (result.ok && tool === T.CLEAR) {
          message += ` · +${total.coins} xu · +${total.xp} XP`;
          if (total.diamonds) message += ` · +${total.diamonds} kim cương`;
          if (total.qty) message += ` · +${total.qty} vào kho`;
          if (total.lost) message += ` · Kho đầy, mất ${total.lost}`;
          if (farm.level > beforeLevel) message += ` · Lên cấp ${farm.level}!`;
        }
        if (result.ok) audio.play(TOOL_SFX[tool]);
        if (!tractorHolding) toast(message, result.ok ? 'success' : 'error');
        // Giữ E chạy xe: gộp thông báo tổng và chỉ báo lỗi một lần mỗi lượt giữ.
        else if (result.ok) {
          tractorHeld.count += result.count;
          toast(`Đã làm ${tractorHeld.count} ô · −${tractorHeld.count} xăng${result.fuel === 0 ? ' · Hết xăng' : ''}`, 'success', 'tractorHold');
          if (result.fuel === 0) tractorHeld.warned = true;
        } else if (!tractorHeld.warned) { tractorHeld.warned = true; toast(message, 'error'); }
      } catch (error) { toast(error.message, 'error'); }
      refreshFarm(now); updateHover(); return;
    }
    // T-061: vị trí ô đang làm cho âm 3D (tiếng vật nuôi…).
    const here = () => ({ x: hover.x, y: td.hAt(hover.x, hover.z) + 0.5, z: hover.z });
    const targetId = td.idx(hover.c, hover.r);
    if (farm.isWildTree(targetId) && (tool === T.DIG || tool === T.REMOVE)) {
      if (td.ZN[targetId] > tiles.unlock) return toast('Khu này chưa mở khóa', 'error');
      if (vehicle.driving) return toast('Xuống xe để đào cây hoang.', 'error');
      const result = farm.digWildTree(targetId, gameNow());
      if (result.ok) { tiles.set(hover.c, hover.r, 0); audio.play(SFX.shovel); toast(`Đã cất ${getPlant(result.reward.plantId).name} vào kho · Mở Kho để đặt lại`, 'success'); }
      else toast(result.reason, 'error');
      refreshFarm(gameNow()); updateHover(); return;
    }
    let res;
    if (tool === T.DIG) res = terraform.dig(hover.x, hover.z);
    else if (tool === T.RAISE) res = terraform.raise(hover.x, hover.z);
    else if (tool === T.FLATTEN) { flatTarget ??= flattenTarget(); res = terraform.flatten(hover.x, hover.z, { target: flatTarget }); }
    else if (tool === T.FILL) {
      const r = ponds.fill(hover.c, hover.r);
      if (r.ok) { farmWorldRevision++; refreshFarm(gameNow()); updateHover(); audio.playAt(SFX.splashSmall, here()); }
      toast(r.ok ? `Hồ ${r.cells} ô` : r.reason, r.ok ? 'success' : 'error'); return;
    }
    else if (tool === T.PAINT) { const r = surface.paint(hover.c, hover.r, surfaceId, brush); if (!r.ok) toast(r.reason, 'error'); return; }
    else if (tool === T.PLACE) {
      const r = moving ? occupancy.move(moving.id, hover.c, hover.r, rotation) : occupancy.place(item, hover.c, hover.r, rotation);
      if (r.ok) audio.play(!moving && (getBuilding(item) || getProcessingBuilding(item)) ? SFX.buildComplete : SFX.place);
      if (!r.ok) toast(r.reason, 'error');
      else if (moving) { setTool(T.HOE); toast('Đã di chuyển, không tốn xu.', 'success'); }
      farmWorldRevision++; refreshFarm(gameNow()); updateHover(); return;
    }
    else if (tool === T.REMOVE) {
      const id = hover.r * td.NX + hover.c;
      if (td.inside(hover.c, hover.r) && hasRemovable(farm.getTile(id))) {
        if (!farm.removeTile(id, gameNow())) { toast('Chưa dỡ được: đồng hồ đang lùi.', 'error'); return; }
        tiles.set(hover.c, hover.r, 0); audio.play(SFX.demolish);
      } else {
        const obj = occupancy.at(hover.c, hover.r), refund = obj && decorRefund(obj.item.id);
        const removed = occupancy.removeAt(hover.c, hover.r);
        if (removed) { audio.play(SFX.demolish); if (refund) audio.play(SFX.coinSingle); }
        if (!removed) toast(obj && refund ? 'Ví xu đã đầy; chưa thể bán đồ.' : 'Không có gì để dỡ', 'error');
        else if (refund) toast(`Đã bán ${obj.item.name ?? 'đồ'} · +${refund} xu (50%)`, 'success');
      }
      farmWorldRevision++; refreshFarm(gameNow()); updateHover(); return;
    }
    else {
      const { c, r } = hover, id = r * td.NX + c, now = gameNow();
      if (tool === T.CLEAR && getBuilding(occupancy.at(c, r)?.item.id)) {
        const result = occupancy.harvestAt(c, r, now);
        if (!result.ok) { toast(result.reason, 'error'); return; }
        audio.play(SFX.harvest);
        const { money, xp, resource } = result.reward;
        let message = Object.entries(money).map(([key, qty]) => `+${qty} ${key === 'coins' ? 'xu' : 'kim cương'}`).join(' · ');
        message += ` · +${xp} XP`;
        if (resource) message += ` · +${resource.qty} ngũ cốc${resource.lost ? ` · Kho đầy, mất ${resource.lost}` : ''}`;
        toast(message); refreshFarm(now); updateHover(); return;
      }
      const allowed = tiles.canFarm(c, r);
      if (allowed !== true) { toast(allowed, 'error'); return; }
      if (tool === T.SPRINKLER) {
        if (vehicle.occupiesCell(c, r)) { toast('Chỗ này có máy kéo; hãy di chuyển xe trước.', 'error'); return; }
        const result = farm.placeSprinklerAt(id, now);
        if (!result.ok) { toast(result.reason, 'error'); return; }
        audio.play(SFX.place);
        toast(`Đã đặt vòi tưới · −${SPRINKLER_COST} huy chương · Giữ ướt vùng 3×3`);
      } else if (farm.getTile(id).sprinkler) {
        toast('Ô này có vòi tưới; dùng X để dỡ.', 'error'); return;
      } else if (tool === T.HOE) {
        const reason = tiles.useTool(tool, c, r);
        if (reason) { toast(reason, 'error'); return; }
        farm.setTilled(id); audio.play(SFX.hoe);
      } else if (tool === T.SEED) {
        const selected = storedTree?.plantId ?? seed;
        if (!selected) { toast("Chưa chọn giống", 'error'); return; }
        if (!plantAssets.hasAsset(selected) || plantAssets.failed(selected)) { toast('Chưa có mô hình cho giống này', 'error'); return; }
        if (storedTree) {
          const current = farm.treeStorage()[storedIndex];
          if (!current || JSON.stringify(current) !== JSON.stringify(storedTree)) return toast('Kho cây đã thay đổi; chọn lại cây trong Kho.', 'error');
          if (vehicle.occupiesCell(c, r)) return toast('Chỗ này có máy kéo.', 'error');
          const result = farm.placeStoredTree(id, storedIndex, now);
          if (!result.ok) return toast(result.reason, 'error');
          audio.play(SFX.seed);
          storedTreeIndex = null; $('toolName').textContent = 'Gieo hạt';
          toast('Đã đặt cây trưởng thành từ kho, không tốn xu.', 'success');
          refreshFarm(now); updateHover(); return;
        }
        const result = getAnimal(selected) ? farm.buyAnimalAt(id, selected, now) : farm.plantAt(id, selected, now);
        if (!result.ok) { toast(result.reason, 'error'); return; }
        if (getAnimal(selected)) { audio.play(SFX.purchase); audio.playAt(ANIMAL_CALL[selected], here()); }
        else audio.play(SFX.seed);
      } else if (tool === T.FEED) {
        const result = farm.feedAt(id, now);
        if (!result.ok) { toast(result.reason, 'error'); return; }
        audio.playAt(SFX.animalEat, here()); audio.playAt(ANIMAL_CALL[farm.getTile(id).animal?.animalId], here());
        toast(`Đã cho ăn ${result.reward.used} phần từ kho`);
      } else if (tool === T.WATER) {
        if (farm.getTile(id).animal) { toast("Dùng F · Cho ăn để chăm vật nuôi", 'error'); return; }
        if (farm.getTile(id).crop || farm.getTile(id).perennial) {
          const result = farm.waterAt(id, now);
          if (!result.ok) { toast(result.reason, 'error'); return; }
        }
        const waterReason = tiles.useTool(tool, c, r);
        if (!waterReason) audio.play(SFX.water);
        toast(waterReason, 'error');
      } else if (tool === T.CLEAR) {
        if (farm.getTile(id).crop || farm.getTile(id).perennial || farm.getTile(id).animal) {
          const beforeLevel = farm.level, harvested = farm.getTile(id);
          const animalId = harvested.animal?.animalId, perennial = !!harvested.perennial;
          const result = farm.harvestAt(id, now);
          if (!result.ok) { toast(result.reason, 'error'); return; }
          audio.play(perennial ? SFX.fruitPick : SFX.harvest);
          if (animalId) { audio.play(SFX.animalHappy); audio.playAt(ANIMAL_CALL[animalId], here()); }
          const reward = result.reward;
          let message = `+${reward.coins} xu · +${reward.xp} XP · +${reward.resource.qty} vào kho`;
          if (reward.resource.lost) message += ` · Kho đầy, mất ${reward.resource.lost}`;
          if (farm.level > beforeLevel) message += ` · Lên cấp ${farm.level}!`;
          toast(message);
        }
        if (!farm.getTile(id).perennial && !farm.getTile(id).animal) tiles.useTool(T.CLEAR, c, r);
      }
      refreshFarm(now);
      return;
    }
    if (res?.ok) { refreshFarm(gameNow()); updateHover(); audio.play(SFX.shovel); }
    else if (res) toast(res.reason || "Không làm được ở đây", res.info ? 'info' : 'error'); // T-068: tự ngưng, không báo lỗi
    $("soil").textContent = terraform.soil.toFixed(1);
  }
  scene.onPointerObservable.add(pi => {
    if (pi.type === B.PointerEventTypes.POINTERMOVE && !input.mouseLook) updateHover(); // chuột ẩn: ô trước mặt, cập nhật mỗi frame
    if (pi.type === B.PointerEventTypes.POINTERTAP && pi.event.pointerType !== 'touch' && pi.event.pointerType !== 'pen' && pi.event.target === canvas && pi.event.button === 0 && !input.lockClick) { updateHover(); apply(); }
  });
  const previewAtPointer = (offsetC = 0, offsetR = 0) => {
    if (!movingObject && !occupancy.items[$('itemSel').value]) {
      cancelTouchPlacement(); void panels.open('itemPanel'); return;
    }
    const p = pickGround(); if (!p) return;
    const c = Math.floor(p.x - td.X0) - offsetC, r = Math.floor(p.z - td.Y0) - offsetR;
    if (placement.preview) placement.move(c, r); else placement.begin(c, r, rot);
    hoverTool = null; updateHover(); updateTouchActions();
  };
  const offTouchTap = bus.on('input:tap', ({ fromStick }) => {
    if (!input.enabled) return;
    if (fromStick && tool !== 0) return;
    if (tool === T.PLACE) { previewAtPointer(); return; }
    updateHover(); apply();
  });
  input.setTouchInteraction({
    wants(x, y, stickArea) {
      if (stickArea) return false;
      if (!placement.preview || !ghost?.isEnabled() || !hover) return false;
      // Bắt cả thân/mái mô hình nhô lên khỏi footprint khi nhìn nghiêng.
      if (scene.pick(x, y, mesh => mesh === ghost, true, cam)?.hit) return true;
      const p = pickGround({ x, y }); if (!p) return false;
      const item = movingObject?.item ?? occupancy.items[$('itemSel').value];
      if (!item) return false;
      const [w, h] = occupancy.footprint(item, rot);
      return p.x >= td.X0 + hover.c && p.x <= td.X0 + hover.c + w &&
        p.z >= td.Y0 + hover.r && p.z <= td.Y0 + hover.r + h;
    },
    start() {
      draggingGhost = !!placement.preview;
      if (!draggingGhost) return;
      const p = pickGround();
      ghostDragC = p ? Math.floor(p.x - td.X0) - placement.preview.c : 0;
      ghostDragR = p ? Math.floor(p.z - td.Y0) - placement.preview.r : 0;
    },
    move() { if (draggingGhost) previewAtPointer(ghostDragC, ghostDragR); },
    end() { draggingGhost = false; },
  });
  // T-070: nhấn E làm ngay rồi lặp mỗi HOLD_REPEAT s. Giữ E khi lái: nhớ tâm 3×3 vừa làm để không làm lại.
  const HOLD_REPEAT = 0.12;
  let holdT = HOLD_REPEAT, tractorHeldKey = null, tractorHolding = false;
  const tractorHeld = { count: 0, warned: false }; // tổng ô đã làm + đã báo lỗi trong lần giữ E này

  // Chỉ đọc trạng thái để hiện nút; thao tác dùng các handler/select có sẵn.
  let feedTarget = null, processingNear = null, fuelNear = null;
  function readTouchContext() {
    const now = gameNow(), actor = actorPosition();
    feedTarget = null; processingNear = null; fuelNear = null;
    for (const obj of occupancy.objects) {
      if (!obj.mesh) continue;
      if (getProcessingBuilding(obj.item.id) && processingDistance(obj, actor) <= 2) processingNear = obj;
      if (obj.item.id === FUEL_STATION.id && B.Vector3.Distance(actor, obj.mesh.position) <= FUEL_STATION.reach) fuelNear = obj;
    }
    if (farm.canFeed && !vehicle.driving) {
      const c0 = Math.floor(actor.x - td.X0), r0 = Math.floor(actor.z - td.Y0);
      let nearest = Infinity;
      for (let r = r0 - 3; r <= r0 + 3; r++) for (let c = c0 - 3; c <= c0 + 3; c++) {
        if (!td.inside(c, r)) continue;
        if (!farm.canFeedAt(td.idx(c, r), now)) continue;
        const x = td.X0 + c + .5, z = td.Y0 + r + .5, distance = Math.hypot(x - actor.x, z - actor.z);
        if (distance <= WORK_REACH && distance < nearest) {
          feedTarget = { c, r, x, z }; nearest = distance;
        }
      }
    }
    return { tool, preview: !!placement.preview, canRotate: !!(movingObject || occupancy.items[$('itemSel').value]), driving: vehicle.driving, tractor: farm.level >= TRACTOR.requiredLevel,
      feed: FEATURES.animals && !!feedTarget, processing: FEATURES.processing && !!processingNear, fuel: !!fuelNear, emotes: player.controllable && !vehicle.driving };
  }
  const touchHUD = createTouchHUD({ input, bus, readContext: readTouchContext,
    onMenu: () => { cancelTouchPlacement(); cancelWork(); input.resetTouch(); },
    feed: () => { readTouchContext(); if (feedTarget) { const target = feedTarget; setTool(T.FEED); apply(target); } },
    processing: () => { readTouchContext(); if (processingNear) openProcessing(processingNear); },
    fuel: () => { readTouchContext(); if (fuelNear) refuelTractor(fuelNear); },
  });

  // ---------------- options / save ----------------
  $("brightness").oninput = e => settings.set("graphics.brightness", +e.target.value);
  $("brightnessReset").onclick = () => settings.set("graphics.brightness", 1);
  $("dens").onchange = e => settings.set('graphics.grassDensity', +e.target.value);
  $("quality").onchange = e => settings.applyPreset(e.target.value);
  $("post").onchange = e => settings.set('graphics.postFx', e.target.checked ? (settings.data.graphics.grass === 'high' ? 'high' : 'low') : 'off');
  $('autoGraphics').onchange = e => settings.set('autoReduceGraphics', e.target.checked);
  $('cameraFollow').checked = settings.data.cameraFollow;
  $('cameraFollow').onchange = e => settings.set('cameraFollow', e.target.checked);
  $('touchStick').checked = settings.data.touchStick;
  $('touchStick').onchange = e => settings.set('touchStick', e.target.checked);
  bus.on('settings:change', ({ path }) => {
    if (path === '*' || path === 'touchStick') $('touchStick').checked = settings.data.touchStick;
    if (path === '*' || path === 'graphics' || path === 'graphics.brightness') applyBrightness();
    if (path === '*' || path === 'autoReduceGraphics' || path === 'graphics' || (path.startsWith('graphics.') && path !== 'graphics.brightness')) { applyGraphics(); updateFarForestQuality(); }
  });
  $("lowg").oninput = e => terrainMesh.setLowGrass(+e.target.value);
  function applyWeatherEffects() {
    weather.set(settings.data.weatherEffects);
    document.querySelectorAll("#weather button").forEach(b => b.classList.toggle("on", b.dataset.w === settings.data.weatherEffects));
  }
  applyWeatherEffects();
  bus.on('settings:change', ({ path }) => { if (path === 'weatherEffects' || path === '*') applyWeatherEffects(); });
  document.querySelectorAll("#weather button").forEach(b => (b.onclick = () => settings.set('weatherEffects', b.dataset.w)));
  // T-062: bỏ điều khiển thử nghiệm bầu trời (kéo giờ, dừng, qua ngày, độ dài ngày, gió) – chỉ còn đồng hồ.
  const clockLabel = $("clock");
  let clockMinute = -1, hudWeatherTick = 0;
  const account = await welcome.choice;
  setupAccountSettings(account, authApi);
  progress.phase(70, 78, 'Đang khôi phục bản lưu và mùa vụ…');
  let canAutoSave = true, deletingSave = false;
  // T-060: tài khoản có nhiều nông trại – chọn nông trại đang chơi, mỗi nông trại một bản lưu + ô dự phòng riêng.
  const farmsApi = account.mode === 'account' ? createFarmsApi() : null;
  let farmList = null, currentFarm = null;
  // T-064: khách cũng có tới 5 nông trại trên máy này; nông trại 1 dùng ô lưu khách cũ "myfarm_save".
  let guestFarm = null, localSlot = 'myfarm_save';
  if (!farmsApi) {
    const guestApi = createGuestFarmsApi(localStorage);
    try {
      guestFarm = pickGuestFarm(localStorage); localSlot = guestSlot(guestFarm.id);
      const listed = await guestApi.list();
      setupFarmsUI({ api: guestApi, current: { ...guestFarm }, farms: listed.farms, limit: listed.limit, toast, onSwitch: switchFarm });
    } catch (error) { toast(`Chưa đọc được danh sách nông trại trên máy: ${error.message}`, 'error'); }
  }
  if (farmsApi) {
    try {
      // T-065: menu chính đã tải danh sách trước khi cho vào game – dùng luôn, chỉ tải lại khi thiếu.
      const listed = welcome.loadedFarms() ?? await farmsApi.list();
      farmList = listed.farms;
      migrateLegacySlot(farmList, localStorage, account.user.id);
      currentFarm = pickFarm(farmList, localStorage, account.user.id);
      if (currentFarm) rememberFarm(localStorage, account.user.id, currentFarm.id);
      if (farmList) setupFarmsUI({ api: farmsApi, current: currentFarm, farms: farmList, limit: listed.limit, toast, onSwitch: switchFarm });
    } catch (error) {
      // Ngoại tuyến: dùng nông trại đã chọn lần trước (bản dự phòng trên máy), không thì nông trại đầu tiên như cũ.
      const saved = Number(localStorage.getItem(choiceKey(account.user.id)));
      if (Number.isSafeInteger(saved) && saved > 0) currentFarm = { id: saved, name: '' };
      toast(`Chưa tải được danh sách nông trại: ${error.message}`, 'error');
    }
  }
  async function switchFarm(farm) {
    persist(true);
    // Chờ bản lưu lên máy chủ xong (persist đã gửi một lần) – tải lại giữa chừng sẽ thành "Xung đột".
    for (let waited = 0; accountSave && (accountSave.sync.inFlight || accountSave.sync.pending) && waited < 8000; waited += 100) {
      if (accountSave.sync.status === 'conflict' || accountSave.sync.status === 'blocked' || accountSave.sync.status === 'offline') break; // vẫn còn bản trên máy
      await accountSave.flush();
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (account.mode === 'account') rememberFarm(localStorage, account.user.id, farm.id);
    else try { rememberGuestFarm(localStorage, farm.id); } catch (error) { toast(error.message, 'error'); return; }
    window.location.reload();
  }
  const accountSave = account.mode === 'account' ? createAccountSave({
    user: account.user, save, api: createSaveApi(undefined, { farmId: currentFarm?.id ?? null }), storage: localStorage,
    slot: currentFarm ? farmSlot(account.user.id, currentFarm.id) : legacySlot(account.user.id),
    allowImport: farmList ? currentFarm?.id === farmList[0]?.id : currentFarm === null,
    chooseImport: message => confirm(message),
    onStatus: message => setDomValue($("saveStatus"), 'textContent', message),
    onConflict: active => { $('saveConflict').hidden = !active; },
  }) : null;
  function persist(manual = false, keepalive = false) {
    if (deletingSave) return false;
    if (accountSave) {
      try {
        const saved = accountSave.persist({ keepalive });
        if (manual && !saved) toast('Chưa lưu được. Hãy kiểm tra trạng thái lưu và tải lại bản lưu.');
        return saved;
      } catch (error) { $("saveStatus").textContent = 'Lưu thất bại'; if (manual) toast(error.message); return false; }
    }
    if (!canAutoSave && (!manual || !confirm('Bản lưu cũ chưa tải được. Sao lưu bản cũ và lưu nông trại hiện tại?'))) return false;
    try {
      if (!canAutoSave) {
        const oldSave = localStorage.getItem(localSlot);
        if (oldSave !== null) localStorage.setItem(`${localSlot}_backup`, oldSave);
      }
      save.toLocal(localSlot); canAutoSave = true;
      if (guestFarm) try { touchGuestFarm(localStorage, guestFarm.id); } catch { /* chỉ để hiện giờ lưu */ }
      setDomValue($("saveStatus"), 'textContent', 'Đã lưu'); if (manual) toast('Đã lưu nông trại');
      return true;
    }
    catch (e) { $("saveStatus").textContent = 'Lưu thất bại'; if (manual) toast('Không lưu được: ' + e.message); return false; }
  }
  async function restore(latest = false) {
    const data = accountSave ? await accountSave.restore({ latest }) : save.fromLocal(localSlot);
    // Guest IDs only guide initial asset priority; account farms (và nông trại khách vừa chọn khác lần trước) can contain other models.
    // Finish loading before gameplay/autosave, then rebuild the reserved, hidden objects.
    if (occupancy.objects.length < occupancy.exportState().length) {
      await props.loadRemaining();
      occupancy.importState(occupancy.exportState());
      farmWorldRevision++;
    }
    canAutoSave = true;
    $("soil").textContent = terraform.soil.toFixed(1);
    refreshFarm(gameNow());
    if (accountSave) void accountSave.flush();
    return data;
  }
  function restoreError(error) {
    // Account mode: accountSave already reports a precise status and guards writes itself.
    if (!accountSave) { canAutoSave = false; $("saveStatus").textContent = 'Bản lưu chưa tải được'; }
    toast('Không tải được bản lưu: ' + error.message);
  }
  $("save").onclick = () => persist(true);
  $("load").onclick = async () => {
    if (accountSave && !confirm('Tải bản mới nhất từ máy chủ? Thay đổi chưa lưu trên máy sẽ được thay thế.')) return;
    try { const d = await restore(!!accountSave); if (!d) return toast("Chưa có bản lưu"); toast("Đã tải nông trại"); }
    catch (error) { restoreError(error); }
  };
  // T-060: Reset nông trại – dọn sạch bản đồ, hoàn 50%; giữ cấp/tiền/kho/khu đất.
  $('resetFarm').onclick = () => {
    if (accountSave?.sync.status === 'conflict') return toast('Đang xung đột bản lưu – hãy tải bản mới nhất trước khi reset.', 'error');
    // Bản lưu chưa tải được: không reset trên nền trống rồi ghi đè mất nông trại thật.
    if (accountSave ? accountSave.sync.status === 'blocked' : !canAutoSave) return toast('Bản lưu chưa tải được – chưa thể reset.', 'error');
    const before = save.serialize(), { save: next, receipt } = resetFarmSave(before);
    const money = [['coins', 'xu'], ['diamonds', 'kim cương'], ['medals', 'huy chương']]
      .filter(([k]) => receipt.money[k]).map(([k, n]) => `${receipt.money[k]} ${n}`).join(', ') || 'không có';
    const lost = (Object.keys(receipt.lostResources).length ? '\nMột phần nguyên liệu hoàn lại không vừa kho sẽ mất.' : '')
      + (receipt.storedTrees ? `\n${receipt.storedTrees} cây hoang đã đặt lại được trả về kho cây.` : '');
    if (!confirm(`Reset ${currentFarm?.name || guestFarm?.name || 'nông trại'}?\nDọn ${receipt.removed} món/cây trên bản đồ, địa hình về như ban đầu.\nHoàn lại 50%: ${money}.${lost}\nKhông hoàn tác được.`)) return;
    try { localStorage.setItem(`${accountSave?.slot ?? localSlot}_reset_backup`, JSON.stringify(before)); } catch { /* bản sao chỉ để phòng hờ; quota có thể đầy */ }
    cancelWork(); cancelItemMove(); if (vehicle.driving) vehicle.reset();
    try { save.load(next); }
    catch (error) { toast('Không reset được: ' + error.message, 'error'); return; }
    farmWorldRevision++; storedTreeIndex = null;
    $("soil").textContent = terraform.soil.toFixed(1);
    refreshFarm(gameNow()); updateHover();
    persist(true);
    panels.close();
    toast(`Đã reset nông trại · hoàn ${money}`, 'success');
  };
  $('saveLatest').onclick = async () => {
    try { await restore(true); toast('Đã tải bản mới nhất'); }
    catch (error) { restoreError(error); }
  };
  $('saveOverwrite').onclick = () => {
    if (confirm('Ghi đè nông trại trên máy chủ bằng bản đang chơi?')) accountSave?.overwrite();
  };
  try { if (await restore()) toast('Đã tiếp tục nông trại'); }
  catch (error) { restoreError(error); }
  seedWildTrees(farm, gameNow());
  progress.phase(78, 95, 'Đang tải nhân vật và cây trong nông trại…');
  const foregroundPlants = new Set(), plantDistances = new Map();
  for (const id of farm.tileIds()) {
    const tile = farm.getTile(id), plant = tile.crop ?? tile.perennial;
    const [x, z] = td.cellCenter(id % td.NX, Math.floor(id / td.NX));
    const distance = Math.hypot(x - player.position.x, z - player.position.z);
    const type = plant?.cropId ?? plant?.plantId ?? tile.animal?.animalId;
    if (type) plantDistances.set(type, Math.min(plantDistances.get(type) ?? Infinity, distance));
    if (farm.isWildTree(id) && distance > 32) continue;
    if (plant) foregroundPlants.add(plant.cropId ?? plant.plantId);
    if (tile.animal) foregroundPlants.add(tile.animal.animalId);
  }
  await Promise.all([player.loaded, ...[...foregroundPlants].map(id => plantAssets.ensure(id))]);
  refreshFarm(gameNow());
  function updateDebugToggleLocation() {
    if (!debugToggle) return;
    // T-050: nút Test nằm trong ☰ Menu ở cả PC và cảm ứng.
    const parent = $('panelActions');
    if (debugToggle.parentNode !== parent) parent.appendChild(debugToggle);
  }
  // T-062: bảng thử nghiệm chỉ khi chạy dev VÀ mở với ?debug=1 – bản build cho người chơi không có.
  if (import.meta.env.MODE === 'development' && new URLSearchParams(window.location.search).get('debug') === '1') {
    // Keep the launcher available without fetching either debug module at startup.
    debugToggle = document.createElement('button');
    debugToggle.id = 'debugToggle'; debugToggle.type = 'button'; debugToggle.textContent = '🛠 Test';
    debugToggle.setAttribute('aria-controls', 'debugPanel'); debugToggle.setAttribute('aria-expanded', 'false');
    updateDebugToggleLocation();
    let loadingDebug = false;
    toggleDebugPanel = async () => {
      if (sceneDisposed || loadingDebug || teleport.active) return;
      if (debugPanel) { debugPanel.toggle(); return; }
      loadingDebug = true; debugToggle.disabled = true; debugToggle.setAttribute('aria-busy', 'true');
      try {
        const [{ createDebugActions }, { createDebugPanel }] = await Promise.all([
          import('./debugActions.js'), import('../ui/debugPanel.js'),
        ]);
        if (sceneDisposed) return;
        let previousControl;
        const run = createDebugActions({
          getWorld: () => ({ td, tiles, farm, tractor, occupancy, plantAssets, vehicle, regrowth }),
          onWorldChange: () => { farmWorldRevision++; },
          selectedSeed: () => farmHud.selectedSeed(), actorPosition,
          setHour: hour => sky.setHour(hour),
          saveNow: () => { if (!persist(true)) throw new Error('Chưa lưu được nông trại.'); },
          clearSave: () => {
            if (accountSave) throw new Error('Xóa save thử nghiệm chỉ dành cho chế độ Khách.');
            deletingSave = true; // Suppress autosave/pagehide from recreating the deleted save.
            try {
              localStorage.removeItem(localSlot); localStorage.removeItem(`${localSlot}_backup`);
              clearDebugTime(); window.location.reload();
              return 'Đã xóa save và offset; đang tải lại trang';
            } catch (error) { deletingSave = false; throw error; }
          },
        });
        debugPanel = createDebugPanel({
          toggleButton: debugToggle,
          run, refresh: () => { refreshFarm(gameNow()); updateHover(); }, toast,
          canOpen: () => {
            if (teleport.active) return false;
            panels.close(false); return input.enabled;
          },
          onOpen: () => {
            cancelWork();
            previousControl = { input: input.enabled, player: player.controllable };
            input.enabled = false; player.controllable = false;
          },
          onClose: () => { input.enabled = previousControl.input; player.controllable = previousControl.player; },
        });
        debugPanel.toggle();
      } catch (error) {
        if (!sceneDisposed) toast('Chưa tải được bảng thử nghiệm: ' + error.message, 'error');
      } finally {
        loadingDebug = false; debugToggle.disabled = false; debugToggle.removeAttribute('aria-busy');
      }
    };
    debugToggle.onclick = () => { void toggleDebugPanel(); };
  }
  const autoSaveTimer = setInterval(() => persist(), 30_000);
  const saveRetryTimer = accountSave ? setInterval(() => { void accountSave.flush(); }, 1000) : null;
  let autoQualityNotified = false;
  const fpsHud = createFpsHud(settings, bus, (now, fps) => {
    // T-054: hạ/nâng độ phân giải trước; cỏ chỉ giảm khi đã thấp nhất mà vẫn chậm.
    const scale = dynamicResolution.update(now, fps, settings.data.autoReduceGraphics, document.hidden);
    if (scale !== null) { engine.setHardwareScalingLevel(1 / (settings.data.graphics.renderScale * scale)); fpsHud.reset(); return; }
    if (dynamicResolution.scale > dynamicResolution.min && settings.data.autoReduceGraphics) return;
    const level = autoQuality.update(now, fps, settings.data.graphics.grass, settings.data.autoReduceGraphics, document.hidden);
    if (!level) return;
    settings.applyPreset(level);
    fpsHud.reset();
    if (!autoQualityNotified) { toast('Đã giảm đồ họa để mượt hơn'); autoQualityNotified = true; }
  });
  let weatherResync = true;
  const visibilityChanged = () => {
    fpsHud.reset(); autoQuality.reset(performance.now()); dynamicResolution.hold(performance.now());
    if (document.hidden) persist(false, true);
    else { syncRegrowth(); refreshFarm(gameNow()); weatherResync = true; }
  };
  document.addEventListener('visibilitychange', visibilityChanged);
  const pageHidden = () => persist(false, true);
  window.addEventListener('pagehide', pageHidden);

  // ---------------- frame ----------------
  const t0 = performance.now();
  let farmTick = 0, regrowTick = 0;
  const hoverCamPos = new B.Vector3(NaN, 0, 0), hoverCamTarget = new B.Vector3();
  const compass = createMinimap({ td, river, ponds, tiles, settings, bus, onOpenMap: () => panels.toggle('mapPanel'), getMarkers: () => [
    { x: vehicle.position.x, z: vehicle.position.z, icon: '🚜' },
    ...occupancy.objects.filter(o => o.item.id === FUEL_STATION.id || o.item.id === TELEPORT_POST.id)
      .map(o => ({ x: td.X0 + o.c + .5, z: td.Y0 + o.r + .5, icon: o.item.id === FUEL_STATION.id ? '⛽' : '◆' })),
  ] });
  compass.refreshFarm(farm, gameNow());
  let touchHudTick = 0, minimapWarned = false;
  scene.onBeforeRenderObservable.add(() => {
    const realDt = engine.getDeltaTime() / 1000;
    const dt = Math.min(realDt, 0.05);
    env.time = (performance.now() - t0) / 1000;
    // Thu dần góc nhìn khi zoom xa; ở gần giữ nguyên giới hạn cũ.
    cam.upperBetaLimit = 2.05 - 0.8 * Math.min(1, Math.max(0, (cam.radius - 60) / 5));
    cam.beta = Math.min(cam.beta, cam.upperBetaLimit);
    // InputManager bỏ qua phím khi gõ và xóa phím giữ lúc focus ô nhập; giữ controllable cho chế độ chơi.
    input.pollGamepad();
    touchHudTick -= dt;
    if (touchHudTick <= 0) { touchHUD.update(); touchHudTick = .2; }
    if (!input.enabled && placement.preview) cancelTouchPlacement();
    if (touchActions.hidden !== touchActionsHidden()) updateTouchActions();
    const context = cursorContext();
    const wantMouseLook = cursorMode.update(context);
    input.setMouseLook(input.mode !== 'touch' && wantMouseLook, cursorMode.takeDeferredLock());
    updateCursorHint(context);
    if (input.mouseLook || input.lockPending) {
      // Rê chuột xoay camera trực tiếp, không quán tính; ô chọn là ô trước mặt.
      if (!input.mouseLook) { lookDelta.x = 0; lookDelta.y = 0; }
      const look = input.mouseLook ? input.lookDelta(lookDelta) : lookDelta, c = settings.data.controls, k = 0.0024 * (c.cameraSensitivity || 1);
      cam.alpha -= look.x * k * (c.invertX ? -1 : 1);
      cam.beta = Math.min(cam.upperBetaLimit, Math.max(0.2, cam.beta - look.y * k * (c.invertY ? -1 : 1)));
      if (input.enabled) updateHover();
    } else if (input.mode === 'touch' && input.enabled && input.pointer.moved) updateHover();
    else if (input.mode !== 'touch') {
      // Chuột trên khung HUD/bảng: không vẽ ô sáng dưới UI. Chuột đứng yên mà camera chạy theo
      // nhân vật: chọn lại ô dưới con trỏ (chỉ khi camera thật sự đổi, không mỗi frame).
      if (!input.pointer.overCanvas) {
        if (hover) { hl.isVisible = hlRound.isVisible = false; ghost?.setEnabled(false); hover = null; updateTileStatus(gameNow()); }
      } else if (!cam.position.equalsWithEpsilon(hoverCamPos, 0.002) || !cam.target.equalsWithEpsilon(hoverCamTarget, 0.002)) {
        // Đang mở bảng: giữ mốc cũ để đóng bảng xong vẫn chọn lại ô theo camera mới.
        if (input.enabled) { hoverCamPos.copyFrom(cam.position); hoverCamTarget.copyFrom(cam.target); updateHover(); }
      }
    }
    input.setTouchStick((settings.data.touchStick || vehicle.driving) && input.enabled && !document.body.classList.contains('touch-menu-open'));
    input.moveVector(manualMove);
    if ((manualMove.x || manualMove.y || !input.enabled || !player.controllable || vehicle.driving) && (work.current || work.pending.length)) {
      if ((manualMove.x || manualMove.y) && input.enabled && player.controllable && !vehicle.driving && input.down('useToolHold') && walkHoldTool(tool)) {
        // Giữ ô hiện tại: hoạt ảnh có thể đã chạm; chỉ cho chọn lại việc đang chờ.
        for (const job of work.pending) heldCells.delete(job.key);
        work.cancel(); heldPointer.reset();
      }
      else cancelWork();
    }
    work.update(dt);
    if (vehicle.driving) vehicle.update(dt, cam);
    else player.update(dt, cam);
    if (!input.enabled) { holdT = 0; }
    // T-070: holdT bắt đầu "đã đủ" → nhấn E là làm ngay (nhấp nhanh vẫn ăn), giữ thì lặp mỗi 0,12 s.
    // Nhấn rồi thả trong cùng 1 khung hình (máy yếu) vẫn tính là 1 lần nhấn.
    else if (!input.down('useToolHold') && !input.pressed('useToolHold')) {
      holdT = HOLD_REPEAT; heldCells.clear(); heldPointer.reset(); suppressHeld = false;
      tractorHeldKey = null; tractorHeld.count = 0; tractorHeld.warned = false; walkHeldWarned = false;
    }
    else if (!suppressHeld && (vehicle.driving ? isShape(tool) || walkHoldTool(tool) : !(manualMove.x || manualMove.y) || walkHoldTool(tool))) {
      holdT += dt;
      if (holdT >= HOLD_REPEAT) {
        holdT = 0; updateHover();
        if (vehicle.driving && !isShape(tool)) {
          // T-070: giữ E khi lái = làm 3×3 mỗi khi vùng trước mũi xe sang chỗ mới (không lặp lại chỗ vừa làm).
          const key = hover ? `${hover.c},${hover.r}` : null;
          if (key && key !== tractorHeldKey) { tractorHeldKey = key; tractorHolding = true; try { apply(); } finally { tractorHolding = false; } }
        } else if (vehicle.driving) apply();
        else {
          const p = input.pointer;
          // Chuột ẩn: con trỏ đứng yên. Đưa toạ độ ô (×10 để đổi ô ≥ 3 "px") làm con trỏ giả,
          // nên mỗi lần ô trước mặt đổi (nhân vật xoay/dời chỗ khi làm) là một đích mới.
          const target = input.mouseLook ? heldPointer.sample(hover ? hover.c * 10 : 0, hover ? hover.r * 10 : 0, hover ? { ...hover } : null, isShape(tool))
            : heldPointer.sample(p.x, p.y, p.overCanvas && hover ? { ...hover } : null, isShape(tool));
          if (target) apply(target, !!(manualMove.x || manualMove.y));
        }
      }
    }
    workMarkers.update();
    // follow the player; when pulled below the horizon the camera slides up and the view tilts to the sky
    const position = actorPosition();
    // Lên/xuống máy kéo đổi nguồn vị trí: bước nhảy đó không phải vận tốc đi.
    if (followDriving !== vehicle.driving) { followDriving = vehicle.driving; followPrev.x = NaN; }
    if (dt > 0 && Number.isFinite(followPrev.x)) {
      const steering = input.enabled && (manualMove.x !== 0 || manualMove.y !== 0); // manualMove đọc ở đầu frame
      cam.alpha = cameraFollow.step(cam.alpha, performance.now(), dt, (position.x - followPrev.x) / dt, (position.z - followPrev.z) / dt,
        settings.data.cameraFollow, steering);
    }
    followPrev.copyFrom(position);
    const want = followTarget.copyFrom(position); want.y += 1.1;
    const cx = want.x + cam.radius * Math.cos(cam.alpha) * Math.sin(cam.beta);
    const cz = want.z + cam.radius * Math.sin(cam.alpha) * Math.sin(cam.beta);
    const minY = td.hAt(cx, cz) + 0.6 - cam.radius * Math.cos(cam.beta);
    want.y = Math.max(want.y, minY);
    B.Vector3.LerpToRef(cam.target, want, Math.min(dt * 12, 1), cameraTarget); // T-058: bám sát hơn, không trễ sau lưng
    if (cameraTarget.y < minY) cameraTarget.y = minY;   // never let the camera dip under the ground
    // cloneAlphaBetaRadius = true: giữ góc xoay + khoảng cách, dời cả camera theo nhân vật.
    // (Gán cam.target = ... ở Babylon 9 giữ nguyên vị trí camera, chỉ xoay nhìn theo.)
    cam.setTarget(cameraTarget, false, false, true);
    // Cây xa: xét lại khi camera đi > 6 m, thu phóng > 10% hoặc đổi mức đồ họa (không phải mỗi frame).
    if (Math.hypot(cameraTarget.x - lastCull.x, cameraTarget.z - lastCull.z) > 6 || Math.abs(cam.radius - lastCull.radius) > Math.max(3, lastCull.radius * 0.1) ||
      (lastCull.preset !== settings.data.graphics.preset || lastCull.grass !== settings.data.graphics.grass)) {
      lastCull.x = cameraTarget.x; lastCull.z = cameraTarget.z; lastCull.radius = cam.radius; lastCull.preset = settings.data.graphics.preset; lastCull.grass = settings.data.graphics.grass;
      cropView.cull();
    }
    env.camPos.copyFrom(cam.position);
    try { compass.update(cam.alpha, position, vehicle.driving ? vehicle.root.rotation.y : player.facing, performance.now()); }
    catch (error) { if (!minimapWarned) { minimapWarned = true; console.warn('[minimap] Không thể vẽ bản đồ', error); } }
    weather.update(dt, cam, position, gameNow(), farm.epoch, weatherResync, realDt);
    weatherResync = false;
    gameAudio.update(dt, position);
    // Real elapsed time, independent of the sky slider, pause and sleep controls.
    const frameTime = performance.now();
    if (frameTime >= farmTick) { farmTick = frameTime + 1000; const now = gameNow(); refreshFarm(now); try { compass.refreshFarm(farm, now); } catch (error) { if (!minimapWarned) { minimapWarned = true; console.warn('[minimap] Không thể vẽ bản đồ', error); } } }
    sky.update(dt);
    if (frameTime >= regrowTick) { regrowTick = frameTime + 500; syncRegrowth(); }
    tiles.update();
    grass.update(position);
    fineGrass.update(position);
    ambience.update(position);
    for (const m of env.materials) applyEnv(m, env);
    const h = sky.hour, minute = Math.floor(h) * 60 + Math.floor((h % 1) * 60);
    if (minute !== clockMinute) {
      clockLabel.textContent = String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
      $("hudClock").textContent = clockLabel.textContent;
      clockMinute = minute;
    }
    if (frameTime >= hudWeatherTick) {
      hudWeatherTick = frameTime + 1000;
      const hudWeatherName = weatherAt(gameNow(), farm.epoch);
      setDomValue($("hudWeather"), "textContent", { sunny: "☀", cloudy: "☁", rain: "🌧", storm: "⛈", snow: "❄" }[hudWeatherName]);
      setDomValue($("hudWeather"), "title", hudWeatherName === "rain" || hudWeatherName === "storm" ? "Mưa: cây ngoài trời tự được tưới" : "Thời tiết");
    }
    input.endFrame();
  });
  progress.phase(95, 99, 'Đang chuẩn bị khung hình đầu…');
  scene.onAfterRenderObservable.addOnce(() => {
    observeAssetLoading(null);
    loadingProgress(100, 'Nông trại đã sẵn sàng');
    $('loading').style.display = 'none';
    welcome.dispose();
    canvas.inert = false;
    $('gameUI').inert = false;
    startupReady = true;
    bus.on('input:action', handleInputAction);
    input.quickSaveReady = true;
    cancelBinding = setupBindingsUI(input, bus);
    ui.refreshKeyHints();
    bus.on('settings:change', ({ path }) => {
      if (path.startsWith('controls') || path === '*') { ui.refreshKeyHints(); ui.updateItems(farm); }
    });
    input.enabled = true;
    autoQuality.reset(performance.now());
    performance.mark('myfarm:controllable');
    performance.measure('myfarm:startup', 'myfarm:boot', 'myfarm:controllable');
    if (import.meta.env.MODE === 'development' || new URLSearchParams(location.search).get('debug') === '1') console.info('[ValeMaker tải]', {
      navigationToControlMs: Math.round(performance.now()),
      bootToControlMs: Math.round(performance.now() - bootStarted),
      foregroundPlantTypes: foregroundPlants.size,
      resources: performance.getEntriesByType('resource').map(({ name, transferSize, encodedBodySize, duration }) =>
        ({ name, transferSize, encodedBodySize, duration })),
    });
    // Start optional models on the next task, after the first frame can be painted.
    setTimeout(() => {
      if (sceneDisposed) return;
      setAssetConcurrency(2); // tải nền: ít song song để không giật FPS
      void audio.preloadAll();
      // Queue the closest wild types first; selecting a seed can promote its queued GLB.
      // T-053: loại chỉ có cây ngoài tầm camera để CropView xin tải khi camera tới gần.
      const reach = treeReach();
      for (const [id, distance] of [...plantDistances].sort((a, b) => a[1] - b[1])) if (distance < reach) void plantAssets.ensure(id);
      farmViewsReady = true;
      farmWorldRevision++;
      refreshFarm(gameNow());
      void props.loadRemaining().then(() => {
        if (!sceneDisposed) { farmWorldRevision++; ui.updateItems(farm); ghostItem = null; updateGhost(); }
      }).catch(error => { if (!sceneDisposed) toast('Chưa tải được mô hình phụ: ' + error.message, 'error'); });
    }, 0);
  });
  engine.runRenderLoop(() => {
    lockedBoundary.update(cam.position);
    fpsHud.update(performance.now(), document.hidden);
    scene.render();
  });
  scene.onAfterRenderObservable.add(() => buildingLabels.project(cam, actorPosition(), hover));
  scene.onDisposeObservable.add(() => {
    sceneDisposed = true;
    touchHUD.dispose(); offTouchTap(); offTouchMode(); input.dispose(); touchActions.remove();
    fpsHud.dispose();
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('pagehide', pageHidden);
    clearInterval(autoSaveTimer);
    if (saveRetryTimer !== null) clearInterval(saveRetryTimer);
    cancelWork(); workMarkers.dispose();
    debugPanel?.dispose(); debugToggle?.remove(); toolWheel.dispose(); panels.dispose(); fuelPanel.remove(); buildingLabels.dispose(); teleport.reset();
  });
  window.addEventListener("resize", () => engine.resize());
  window.__map = { audio, vehicle, get tractor() { return tractor; }, get teleportState() { return teleportState; }, teleport, animalView, scene, env, pipe, fineGrass, surface, occupancy, save, regrowth, td, terrainMesh, terraform, ponds, river, tiles, grass, sky, weather, player, cam, walkables, get farm() { return farm; } };
}
main().catch(error => {
  observeAssetLoading(null);
  console.error('Không khởi động được nông trại', error);
  loadingProgress(0, 'Chưa tải được nông trại. Hãy tải lại trang và kiểm tra dữ liệu game.');
});
