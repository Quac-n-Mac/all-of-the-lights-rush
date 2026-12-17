// All of the Lights — Rush: client entry, input, camera, rendering and HUD glue.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildEnvironment } from './env.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { preloadPH, setPHAnisotropy, phModel, setPHBudget } from './phAssets.js';
import { createFilmPass } from './filmPass.js';
import { applyGmodRenderer } from './gmodLook.js';
import { setPOMEnabled, setPOMPower, makePHMaterial } from './phMaterials.js';
import { createActors, preloadHumanModels, humanModelCount } from './actors.js';
import { AudioEngine } from './audio.js';
import { createMinimap, renderArenaPreview } from './minimap.js';
import { createPhysProps } from './physProps.js';
import { createNet } from './net.js';
import {
  HostSim, packSnapshot, unpackSnapshot, stepHuman, stepNextbot, nextbotLunge, sanitizeName, sanitizeImageUrl,
  CUSTOM_MAX_URL, LUNGE_COOLDOWN, SLAM_COOLDOWN, FRENZY_COOLDOWN, FRENZY_DURATION, DEATH_RESPAWN_SECONDS,
} from './sim.js';
import {
  LOCKERS, ORBS_TO_WIN, validLockerFor, roomAt, isFree, resolveCircle,
  setActiveMap, getActiveMap, getMap, normalizeMapId, MAP_IDS, MAP_INFO, DEFAULT_MAP_ID, ZONE_NAMES,
} from './map.js';
import { NEXTBOTS, nextbotById, sanitizeNextbotId, DEFAULT_NEXTBOT_ID } from './nextbots.js';
import { CHARACTERS, characterById, sanitizeCharacterId, DEFAULT_CHARACTER_ID } from './characters.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, '0');
const TAU = Math.PI * 2;
const nowMs = () => performance.now();
const rndInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
// Floor height on multi-level maps (map.floorAt); flat maps always return 0.
function groundAt(x, z, yRef = 0) {
  const m = getActiveMap();
  if (m && typeof m.floorAt === 'function') { const f = +m.floorAt(x, z, yRef); if (Number.isFinite(f)) return f; }
  return 0;
}

const ui = {
  canvas: $('scene'),
  start: $('start-screen'),
  startBtn: $('start-btn'),
  startPlayers: $('start-players'),
  poster: $('poster-img'),
  hud: $('hud'),
  orbCount: $('orb-count'), orbGoal: $('orb-goal'), orbFill: $('orb-bar-fill'),
  roundLabel: $('round-label'), timer: $('timer-label'), wins: $('wins-label'),
  minimap: $('minimap'), minimapRoom: $('minimap-room'), navmapOff: $('navmap-off'), minimapPanel: document.querySelector('.minimap-panel'),
  netPill: $('net-pill'), netText: $('net-text'),
  roleBanner: $('role-banner'), roleKicker: $('role-kicker'), roleName: $('role-name'), roleSub: $('role-sub'),
  feed: $('feed'),
  playerColor: $('player-color'), playerName: $('player-name'), playerRole: $('player-role'),
  playerStatus: $('player-status'), buffList: $('buff-list'),
  interact: $('interact-prompt'), hintHuman: $('hint-human'), hintNextbot: $('hint-nextbot'),
  humanTools: $('human-tools'), nextbotTools: $('nextbot-tools'),
  musicLabel: $('music-label'), musicText: $('music-text'),
  reticle: $('reticle'), toastLayer: $('toast-layer'), muteBtn: $('mute-btn'),
  lockerOverlay: $('locker-overlay'),
  resultOverlay: $('result-overlay'), resultKicker: $('result-kicker'), resultTitle: $('result-title'),
  resultSub: $('result-sub'), resultStats: $('result-stats'), resultNext: $('result-next'),
  customModal: $('custom-modal'), customForm: $('custom-form'), customUrl: $('custom-url'),
  customSubmit: $('custom-submit'), customError: $('custom-error'), customClear: $('custom-clear'),
  customClose: $('custom-close'),
  musicForm: $('music-form'), musicUrl: $('music-url'), musicLoad: $('music-load'), musicError: $('music-error'),
  musicNow: $('music-now'), musicCover: $('music-cover'), musicNowTitle: $('music-now-title'), musicNowSub: $('music-now-sub'),
  musicPrev: $('music-prev'), musicNext: $('music-next'), musicClear: $('music-clear'),
  abilityLunge: $('ability-lunge'), abilitySlam: $('ability-slam'), abilityFrenzy: $('ability-frenzy'),
  mapBtn: $('map-btn'), mapModal: $('map-modal'), mapClose: $('map-close'), mapCurrent: $('map-current'),
  startMapRail: $('start-map-rail'), startMapAll: $('start-map-all'), startMapRandom: $('start-map-random'),
  startMapCount: $('start-map-count'),
  modalMapGrid: $('map-modal-grid'), modalMapRandom: $('modal-map-random'), mapSearch: $('map-search'),
  mapZones: $('map-zones'), mapCount: $('map-count'), mapTitle: $('map-title'), mapCopy: $('map-copy'), mapFootHint: $('map-foot-hint'),
  startCharRail: $('start-char-rail'), startCharLabel: $('start-char-label'), startCharNext: $('start-char-next'),
  charGrid: $('char-grid'), nextbotGrid: $('nextbot-grid'),
  ghHealth: $('gh-health'), ghHealthFill: $('gh-health-fill'), ghArmor: $('gh-armor'), ghChar: $('gh-char'),
  ghWeaponTag: $('gh-weapon-tag'), ghWeaponName: $('gh-weapon-name'), ghAmmo: $('gh-ammo'), ghWeaponNote: $('gh-weapon-note'),
  ghSpeed: $('gh-speed'), ghSpeedKmh: $('gh-speed-kmh'), ghSpeedState: $('gh-speed-state'),
  deathOverlay: $('death-overlay'), deathKicker: $('death-kicker'), deathSub: $('death-sub'), deathBarFill: $('death-bar-fill'), deathNote: $('death-note'),
};

// Expose a tiny, read-only debug surface for automated tests (no secrets).
window.__AOTL = { ready: false, state: null, local: null, get snapshot() { return state.snap; } };
// Boot/load timings in milliseconds (boot = renderer setup, start = click to in-game, ph = Poly Haven warm-up).
const aotlTimings = {
  bootStart: nowMs(), bootMs: 0, readyMs: 0, startWaitMs: 0, startMapMs: 0, startMs: 0,
  phMs: 0, humanMs: 0, previewBuilds: 0, lastPreviewMs: 0,
};
window.__AOTL.timings = aotlTimings;

// ---------------------------------------------------------------------------
// Identity & state
// ---------------------------------------------------------------------------
const playerId = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
let savedName = '';
try { savedName = sessionStorage.getItem('aotl_name') || ''; } catch { /* ignore */ }
const playerName = sanitizeName(savedName || `RUNNER-${rndInt(10, 99)}`);
try { sessionStorage.setItem('aotl_name', playerName); } catch { /* ignore */ }
let savedCustom = '';
try { savedCustom = sessionStorage.getItem('aotl_custom_img') || ''; } catch { /* ignore */ }
const initialCustom = sanitizeImageUrl(savedCustom) || '';
let savedMap = '';
try { savedMap = sessionStorage.getItem('aotl_map') || ''; } catch { /* ignore */ }
// Default to the imported GM MALLPARKING arena: it needs no Poly Haven preload, so the first START is instant.
const initialMapChoice = MAP_IDS.includes(savedMap) ? savedMap : (MAP_IDS.includes('gmmallparking') ? 'gmmallparking' : DEFAULT_MAP_ID);
let savedChar = '';
try { savedChar = sessionStorage.getItem('aotl_char') || ''; } catch { /* ignore */ }
const initialChar = sanitizeCharacterId(savedChar) || DEFAULT_CHARACTER_ID;
let savedNb = '';
try { savedNb = sessionStorage.getItem('aotl_nextbot') || ''; } catch { /* ignore */ }
const initialNb = sanitizeNextbotId(savedNb) || DEFAULT_NEXTBOT_ID;

const state = {
  started: false, starting: false, engineReady: false, engineError: '', phReady: false,
  mapChoice: initialMapChoice, mapId: DEFAULT_MAP_ID, envMapId: null, modalType: null, bigArena: false,
  lastHostMapAt: -9999, lastMapReqAt: -9999, pendingMapReq: null,
  connected: false, netStatus: 'idle', isHost: false, epoch: 0, peerCount: 1,
  snap: null, snapAt: 0, hasSnap: false,
  phase: 'waiting', winner: '', round: 0, collected: 0, wins: { humans: 0, nextbots: 0 },
  orbs: [], pups: [], events: [],
  role: 0, hidden: -1, buffs: { surge: 0, shield: 0, slow: 0 },
  customImg: initialCustom, modalOpen: false, customBusy: false, musicBusy: false, customLastSent: 0,
  charId: initialChar, nextbotId: initialNb, dead: false, deadAt: 0, deadUntil: 0, deadDur: DEATH_RESPAWN_SECONDS, deadKicker: '', deadDirX: 1, deadDirZ: 0,
  name: playerName,
  stats: { cores: 0, tags: 0, combo: 0, lastCoreAt: 0 },
  roundStartAt: nowMs(), lastEventId: 0, resultShown: false,
  lastLockerReqAt: -9999, lockerReqTarget: -9999, lastExitLocker: -1,
  hostSim: null, hostAcc: 0, lastHostSnapAt: 0, lastFeedAt: -9999,
};
window.__AOTL.state = state;
window.__AOTL.map = () => getActiveMap();

const local = { x: 0, z: 10.5, y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true, lungeT: 0, sp: 0, crouch: 0 };
window.__AOTL.local = local;
// First-person only: yaw + pitch drive the single gameplay camera.
const cam = {
  yaw: 0, fpPitch: 0.0, fpBob: 0, fpSwayX: 0, fpSwayY: 0,
  fpLastYaw: 0, fpLastPitch: 0, locked: false, dragging: false, lastX: 0, lastY: 0, shake: 0, deathDrop: 0, deathBlend: 0, landKick: 0,
  fpPos: new THREE.Vector3(), fpLook: new THREE.Vector3(),
};
window.__AOTL.cam = cam;
const abilities = { lungeReadyAt: 0, slamReadyAt: 0, frenzyReadyAt: 0, frenzyUntil: 0, lungeAnimUntil: 0 };
const keys = new Set();
let jumpQueued = false;
let jumpQueuedAt = -1e9;

const remotes = new Map(); // id -> interpolated render state

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------
const audio = new AudioEngine();
window.__AOTL.audio = audio;

// ---------------------------------------------------------------------------
// Three.js engine
// ---------------------------------------------------------------------------
let renderer, scene, camera, composer, bloom, filmPass, env, actors, minimap;
let fpRig = null, fpHuman = null, fpHumanMats = null, fpCrowbar = null;
let crowbarSwingUntil = 0;
let crowbarHitPending = 0;
let physProps = null;
let envRootCache = null;
let raycaster = null;
const decalPool = [];
let decalIdx = 0;
let decalTex = null;
const fxV1 = new THREE.Vector3(), fxV2 = new THREE.Vector3(), fxV3 = new THREE.Vector3();
let enginePromiseResolve;
const enginePromise = new Promise((res) => { enginePromiseResolve = res; });
let qualityLevel = 0;
let perfFrames = 0, perfAccum = 0;
let bootPerf = { n: 0, sum: 0, done: false };
let lowTier = false; // Chromebook-class device: light assets, no 3D menu arena, 30 fps cap
let glLost = false;

// ---- Adaptive quality controller -------------------------------------------------
// Level 0: full quality. Level 1: POM off. Level 2: bloom + film off, 0.85x render scale.
// Level 3: shadows off, 0.7x render scale. Levels only ever step down.
function setRenderScale(maxScale) {
  if (!renderer) return;
  renderer.setPixelRatio(Math.min(maxScale, window.devicePixelRatio || 1));
  composer.setPixelRatio(renderer.getPixelRatio());
  resize();
}
function applyLiteLevel(level) {
  if (!renderer) return;
  qualityLevel = Math.max(qualityLevel, level);
  setPOMPower(0);
  if (qualityLevel === 1) {
    if (bloom) bloom.strength = 0.28;
    setRenderScale(1);
  } else if (qualityLevel === 2) {
    if (bloom) bloom.enabled = false;
    if (filmPass) filmPass.enabled = false;
    setRenderScale(0.85);
  } else {
    if (bloom) bloom.enabled = false;
    if (filmPass) filmPass.enabled = false;
    renderer.shadowMap.enabled = false;
    scene.traverse((o) => { if (o.isLight) o.castShadow = false; });
    setRenderScale(0.7);
  }
}

function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  if (composer) {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }
  if (bloom) bloom.resolution.set(w, h);
  if (filmPass) filmPass.uniforms.resolution.value = [w, h];
}

// ---------------------------------------------------------------------------
// Background loading: the engine is ready before heavy assets arrive.
// ---------------------------------------------------------------------------
const ARENA_PREFETCH = ['models/gm_construct.glb', 'models/mallparking.glb', 'models/gm_flatgrass.glb'];
let arenaPrefetchStarted = false;
let menuPreviewTimer = 0;
let phWarmDone = false;

// Placeholder environment used until a real arena is built; keeps the frame loop safe.
function createPendingEnv() {
  return { ready: false, mapId: '', theme: '', lightPool: null, update() {}, setLockerOccupied() {}, dispose() {} };
}

// Featured procedural arenas read Poly Haven PBR sets at build time; the three imported GMod maps do not.
function mapNeedsPH(id) {
  const m = getMap(id);
  const feat = m && m.featured;
  if (!feat || !m.open && (feat === 'gmconstruct' || feat === 'gmflatgrass' || feat === 'gmmallparking')) return false;
  return !m.open;
}

// Warm the three imported GMod model files in the background so choosing one later builds from memory.
function prefetchArenaModels() {
  if (arenaPrefetchStarted) return;
  arenaPrefetchStarted = true;
  try { THREE.Cache.enabled = true; } catch { /* ignore */ }
  for (const rel of ARENA_PREFETCH) {
    try {
      // Must be arraybuffer: GLTFLoader reads these URLs from the same THREE.Cache, and a text
      // entry would make GLTFLoader.parse fail (the model would silently never appear).
      const fl = new THREE.FileLoader();
      fl.setResponseType('arraybuffer');
      fl.load(new URL('./' + rel, document.baseURI).href, () => {}, undefined, () => {});
    } catch { /* ignore */ }
  }
}

// Build the menu backdrop for the chosen arena. Called off the click (debounced) and after warm-up.
function buildMenuPreview() {
  if (lowTier) return; // Chromebook-class tier: DOM-only start screen, the arena loads on START
  if (state.started || !scene || !state.engineReady) return;
  const id = state.mapChoice;
  if (state.envMapId === id) return;
  if (mapNeedsPH(id) && !state.phReady) return; // warmAssets() calls back once Poly Haven is in
  const t0 = nowMs();
  try { ensureMap(id); } catch (err) { console.warn('[map] preview swap failed', err); }
  aotlTimings.previewBuilds++;
  aotlTimings.lastPreviewMs = +(nowMs() - t0).toFixed(1);
}

function scheduleMenuPreview() {
  if (menuPreviewTimer) clearTimeout(menuPreviewTimer);
  menuPreviewTimer = setTimeout(() => { menuPreviewTimer = 0; buildMenuPreview(); }, 90);
}

// Viewmodel + physics props: read Poly Haven materials when they are loaded, procedural fallbacks otherwise.
function buildWarmExtras() {
  if (!scene) return;
  if (!fpRig) { try { buildFpViewmodel(); } catch (err) { console.warn('[fp] viewmodel failed', err); } }
  if (physProps) { try { physProps.rebuild(getActiveMap()); } catch { /* ignore */ } }
}

// Runs once Poly Haven assets are in.
function finishPHWarm() {
  if (phWarmDone) return;
  phWarmDone = true;
  state.phReady = true;
  buildWarmExtras();
}

// Loads everything that is not needed to show the menu: fonts, Poly Haven assets, character
// models, the first-person viewmodel and the menu arena preview. START never waits for the menu
// arena unless the player picked a Poly Haven featured arena before this finished.
async function warmAssets() {
  try {
    await Promise.race([
      document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(),
      new Promise((r) => setTimeout(r, 900)),
    ]);
  } catch { /* ignore */ }
  if (lowTier) {
    // Chromebook-class tier: keep the start screen light. No 3D arena behind the menu, no map
    // model prefetch, no Poly Haven preload and no character GLBs until START.
    buildWarmExtras();
    window.__AOTL.humanModels = humanModelCount();
    return;
  }
  prefetchArenaModels();
  buildMenuPreview();
  const t0 = nowMs();
  try { await preloadPH(); } catch { /* ignore */ }
  aotlTimings.phMs = +(nowMs() - t0).toFixed(1);
  finishPHWarm();
  const t1 = nowMs();
  try { await preloadHumanModels(); } catch { /* ignore */ }
  aotlTimings.humanMs = +(nowMs() - t1).toFixed(1);
  window.__AOTL.humanModels = humanModelCount();
  if (!state.started) buildMenuPreview();
}

// Read the GPU name without creating the real renderer, so the renderer can be created
// in the right mode from the start (MSAA off on weak hardware).
function probeGpuName() {
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    if (!gl) return '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return name;
  } catch { return ''; }
}

// Full-screen notice shown when the browser takes the WebGL context away (GPU reset / out of
// memory). The canvas used to stay blank; now the browser is asked to restore it and the card
// offers a reload if the restore does not come.
let glLostEl = null;
function showGlLost(on) {
  if (!on) { if (glLostEl) glLostEl.classList.add('hidden'); return; }
  if (!glLostEl) {
    glLostEl = document.createElement('div');
    glLostEl.id = 'gl-lost';
    glLostEl.setAttribute('role', 'alert');
    glLostEl.innerHTML = '<div class="gl-lost-card"><b>GRAPHICS RESTARTED</b><span>The browser paused the 3D view to free memory. If the screen stays dark, reload the game.</span><button type="button">RELOAD GAME</button></div>';
    const btn = glLostEl.querySelector('button');
    if (btn) btn.addEventListener('click', () => { try { location.reload(); } catch { /* ignore */ } });
    document.body.appendChild(glLostEl);
  }
  glLostEl.classList.remove('hidden');
}

async function initEngine() {
  try {
    const gpuName = probeGpuName();
    const params = new URLSearchParams(location.search);
    const softwareGL = /swiftshader|llvmpipe|software|softpipe/i.test(gpuName);
    // Integrated GPUs share memory with the CPU, so the expensive extras start switched off there.
    const lowPower = softwareGL || /intel|uhd|hd graphics|iris|radeon\(tm\) graphics|radeon \d+m|vega \d+ graphics|apple m\d|mali|adreno|powervr|microsoft basic render/i.test(gpuName);
    // Chromebook-class tier: weak or mobile GPU, 4 GB or less RAM, 2 cores or less, or software GL.
    // ?lite forces it on, ?hq forces it off. It keeps the start screen light, skips the huge
    // Poly Haven preload until a featured arena needs it, and starts at lite level 3.
    const weakGpu = softwareGL || /mali|adreno|powervr|videocore|microsoft basic render|intel.*\b(hd|uhd) graphics|celeron|pentium/i.test(gpuName);
    const devMem = Number(navigator.deviceMemory) || 0;
    const cores = Number(navigator.hardwareConcurrency) || 0;
    lowTier = !params.has('hq') && (params.has('lite') || params.has('low') || weakGpu || (devMem > 0 && devMem <= 4) || (cores > 0 && cores <= 2));
    window.__AOTL.lowTier = lowTier;
    if (lowTier) window.__AOTL.autoLite = true;
    const nopom = params.has('nopom');
    const forcePOM = params.has('pom') && !lowTier;
    window.__AOTL.forcePOM = forcePOM;
    window.__AOTL.gpu = gpuName; window.__AOTL.softwareGL = softwareGL; window.__AOTL.lowPower = lowPower;
    renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: !lowTier, alpha: false, powerPreference: lowTier ? 'default' : 'high-performance' });
    // Render at 1x pixel density (capped): the single biggest fill-rate saving on HiDPI displays.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
    // Parallax occlusion mapping (16 extra texture taps per pixel) is opt-in via ?pom — off by default.
    const wantPOM = forcePOM && !nopom;
    // Asset budget: 2K Poly Haven maps are capped to 1K everywhere (no visible loss at game camera
    // distances, a quarter of the memory); Chromebook-class keeps 512 px and 3 channels.
    setPHBudget(lowTier
      ? { maxTexture: 512, slim: true, concurrency: 4, pom: false }
      : { maxTexture: 1024, slim: false, concurrency: 6, pom: wantPOM });
    setPOMEnabled(wantPOM);
    setPOMPower(wantPOM ? 1 : 0);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.34;
    setPHAnisotropy(Math.min(renderer.capabilities.getMaxAnisotropy(), lowTier ? 1 : lowPower ? 4 : 8));
    // No real-time shadow maps: the sun no longer renders a depth pass every frame.
    renderer.shadowMap.enabled = false;
    ui.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glLost = true; showGlLost(true); }, false);
    ui.canvas.addEventListener('webglcontextrestored', () => { glLost = false; showGlLost(false); }, false);

    scene = new THREE.Scene();
    window.__AOTL.scene = scene; window.__AOTL.renderer = renderer;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      scene.environment = pmrem.fromScene(room, 0.04).texture;
      // Remember the shared studio probe so buildEnvironment() can restore it after a map
      // (GM CONSTRUCT) swapped scene.environment for its own sky PMREM.
      window.__AOTL.baseEnv = scene.environment;
      if (typeof room.dispose === 'function') room.dispose();
      pmrem.dispose();
    } catch (err) { console.warn('[env] reflection probe failed', err); }
    // Source/GMod shading pipeline: linear tone map, one static shadow bake, damped specular, low env reflections.
    applyGmodRenderer(renderer, scene);
    camera = new THREE.PerspectiveCamera(62, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 260);
    camera.position.set(6, 2.8, 8);

    // The engine is ready before any heavy asset arrives: fonts, Poly Haven sets, character
    // models and the menu arena all load in the background (warmAssets) or on START.
    env = createPendingEnv();
    state.envMapId = null;
    actors = createActors(scene);
    window.__AOTL.actors = actors;
    physProps = createPhysProps(scene);
    window.__AOTL.physProps = physProps;
    physProps.setImpactHandler((x, z, strength) => {
      const dx = x - local.x, dz = z - local.z;
      const d = Math.hypot(dx, dz);
      if (d > 30) return;
      const rightX = -Math.cos(cam.yaw), rightZ = Math.sin(cam.yaw);
      const pan = d > 0.01 ? clamp(((dx * rightX + dz * rightZ) / d) * 0.88, -1, 1) : 0;
      audio.sfx('prop-hit', pan);
    });
    initDecalPool();
    scene.add(camera);
    // buildFpViewmodel() reads Poly Haven fabric/crowbar assets, so it runs once they arrive.

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.30, 0.55, 0.92);
    composer.addPass(bloom);
    filmPass = createFilmPass();
    filmPass.uniforms.resolution.value = [window.innerWidth, window.innerHeight];
    composer.addPass(filmPass);
    composer.addPass(new OutputPass());

    minimap = createMinimap(ui.minimap);
    resize();
    window.addEventListener('resize', resize);
    if (lowTier) {
      // Start at the cheapest level at once: no bloom, no film pass, no shadows, 0.7x render scale.
      applyLiteLevel(3);
      bootPerf.done = true;
    }

    aotlTimings.bootMs = +(nowMs() - aotlTimings.bootStart).toFixed(1);
    state.engineReady = true;
    enginePromiseResolve(true);
    aotlTimings.readyMs = +(nowMs() - aotlTimings.bootStart).toFixed(1);
    // Everything heavy (fonts, Poly Haven, character models, menu arena) loads after this point.
    warmAssets();
  } catch (err) {
    console.error('Engine init failed', err);
    state.engineError = String(err?.message || err || 'WebGL unavailable');
    enginePromiseResolve(false);
  }
}

// ---------------------------------------------------------------------------
// First-person viewmodel (owned by the camera; always visible in play)
// ---------------------------------------------------------------------------
function buildFpViewmodel() {
  if (!camera) return;
  fpRig = new THREE.Group();
  fpRig.name = 'fp-viewmodel';
  fpRig.visible = false;
  camera.add(fpRig);
  const std = (color, rough = 0.6, metal = 0.1, emissive = 0x000000, ei = 0) => new THREE.MeshStandardMaterial({
    color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei,
  });
  const mesh = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  const C = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s);

  const addViewClone = (slug, parent, opts) => {
    const src = phModel(slug);
    if (!src) return null;
    const inner = src.clone(true);
    inner.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
      o.userData.phShared = true;
    });
    const b = new THREE.Box3().setFromObject(inner);
    const c = b.getCenter(new THREE.Vector3());
    inner.position.sub(c);
    const wrap = new THREE.Group();
    wrap.add(inner);
    wrap.scale.setScalar(opts.scale || 1);
    wrap.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
    wrap.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    parent.add(wrap);
    return wrap;
  };

  // ---- Survivor (human): right arm + work glove gripping the scanned crowbar. ----
  // Nextbots get no viewmodel at all: as a Nextbot there are no hands on screen.
  fpHuman = new THREE.Group();
  fpRig.add(fpHuman);

  const sleeveFallback = std(0x2c5fa8, 0.86, 0.03);
  const sleeveMat = makePHMaterial('fabric_pattern_05', {
    repeat: [2.4, 2.4], color: 0x2c5fa8, roughness: 0.93, metalness: 0.02, pom: 0.004, envMapIntensity: 0.3,
  }) || sleeveFallback;
  const gloveMat = makePHMaterial('fabric_pattern_07', {
    repeat: [2.2, 2.2], color: 0x363a42, roughness: 0.9, metalness: 0.06, pom: 0.003, envMapIntensity: 0.35,
  }) || std(0x2e3138, 0.84, 0.08);
  fpHumanMats = { sleeve: sleeveMat };

  // Grip (palm) point in camera space: lower right, a little in front of the eye.
  const grip = new THREE.Vector3(0.25, -0.255, -0.62);
  const cbEuler = new THREE.Euler(-0.34, -0.26, 0.5, 'XYZ');

  // Real CC0 crowbar scan, pivoted at the grip so the hooked end rises toward screen centre.
  fpCrowbar = new THREE.Group();
  fpCrowbar.position.copy(grip);
  fpCrowbar.rotation.copy(cbEuler);
  fpHuman.add(fpCrowbar);
  const cbWrap = addViewClone('crowbar_01', fpCrowbar, { scale: 1.3, y: 0.135, ry: -Math.PI / 2 });
  if (!cbWrap) {
    const barMat = std(0xb5221b, 0.36, 0.6);
    mesh(fpCrowbar, C(0.022, 0.024, 0.72, 10), barMat, 0, 0.1, 0);
    mesh(fpCrowbar, new THREE.BoxGeometry(0.05, 0.05, 0.16), barMat, 0, 0.44, -0.05);
  }

  // Glove wrapped round the shaft: four curled fingers, a thumb and the back of the hand.
  const fingerGeo = new THREE.TorusGeometry(0.035, 0.0165, 8, 18, 3.8);
  fingerGeo.rotateX(-Math.PI / 2);
  fingerGeo.rotateY(1.245);
  for (let i = 0; i < 4; i++) {
    const f = mesh(fpCrowbar, fingerGeo, gloveMat, 0, -0.082 + i * 0.03, 0.004);
    f.scale.setScalar(i === 0 || i === 3 ? 0.93 : 1);
  }
  const thumbGeo = new THREE.TorusGeometry(0.034, 0.0175, 8, 14, 2.25);
  thumbGeo.rotateX(-Math.PI / 2);
  thumbGeo.rotateY(0.3);
  mesh(fpCrowbar, thumbGeo, gloveMat, 0.002, -0.094, 0.002);
  mesh(fpCrowbar, new THREE.BoxGeometry(0.064, 0.128, 0.1), gloveMat, 0.06, -0.036, 0.004, 0, 0, 0.05);
  const knuckle = mesh(fpCrowbar, new THREE.SphereGeometry(0.05, 14, 10), gloveMat, 0.082, -0.018, 0);
  knuckle.scale.set(0.78, 1.24, 0.98);

  // Forearm: runs from the glove back toward the bottom-right corner of the screen.
  const wrist = new THREE.Vector3(0.08, -0.132, 0.028).applyEuler(cbEuler).add(grip);
  const elbow = new THREE.Vector3(wrist.x + 0.3, wrist.y - 0.24, wrist.z + 0.44);
  const armDir = elbow.clone().sub(wrist).normalize();
  const armLen = wrist.distanceTo(elbow);
  const armQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir);
  const addArmPart = (geo, mat, offset) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(wrist).addScaledVector(armDir, offset);
    m.quaternion.copy(armQuat);
    m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
    fpHuman.add(m);
    return m;
  };
  // Sleeve (wide at the elbow, narrow at the wrist) + dark glove cuff at the join.
  addArmPart(C(0.1, 0.058, armLen, 16), sleeveMat, armLen * 0.5);
  addArmPart(C(0.066, 0.07, 0.07, 16), gloveMat, 0.03);
}

// ---------------------------------------------------------------------------
// HUD helpers
// ---------------------------------------------------------------------------
const hudCache = {};
function setText(el, key, text) {
  if (!el) return;
  if (hudCache[key] !== text) { hudCache[key] = text; el.textContent = text; }
}
function setClass(el, cls, on) {
  if (!el) return;
  el.classList.toggle(cls, !!on);
}

function addFeed(kind, text) {
  if (!text) return;
  const item = document.createElement('div');
  item.className = `feed-item feed-${kind || 'join'}`;
  const mark = document.createElement('i');
  item.appendChild(mark);
  const span = document.createElement('span');
  span.textContent = text;
  item.appendChild(span);
  ui.feed.prepend(item);
  while (ui.feed.children.length > 5) ui.feed.lastElementChild.remove();
  setTimeout(() => {
    if (!item.isConnected) return;
    item.classList.add('feed-out');
    setTimeout(() => item.remove(), 450);
  }, 7000);
}

let toastTimers = [];
function addToast(text, tone = '') {
  if (!text) return;
  const el = document.createElement('div');
  el.className = 'toast' + (tone ? ' ' + tone : '');
  el.textContent = text;
  ui.toastLayer.appendChild(el);
  while (ui.toastLayer.children.length > 3) ui.toastLayer.firstElementChild.remove();
  const timer = setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 420);
    toastTimers = toastTimers.filter((t) => t !== timer);
  }, 2300);
  toastTimers.push(timer);
}

function refreshRoleUi() {
  const nb = state.role === 1;
  const dead = !!state.dead;
  if (ui.roleBanner) ui.roleBanner.dataset.role = dead ? 'dead' : (nb ? 'nextbot' : 'human');
  setText(ui.roleName, 'roleName', dead ? 'DEAD' : (nb ? 'NEXTBOT' : 'SURVIVOR'));
  setText(ui.roleSub, 'roleSub', dead
    ? `Respawning as ${nextbotById(state.nextbotId).name}…`
    : (nb ? 'Lunge. Slam. Frenzy. Hunt every human.' : 'Collect the cores. Stay out of reach.'));
  setText(ui.roleKicker, 'roleKicker', dead ? 'YOU WERE CAUGHT' : 'YOU ARE');
  setClass(ui.hintHuman, 'hidden', nb || dead);
  setClass(ui.hintNextbot, 'hidden', !nb || dead);
  setClass(ui.humanTools, 'hidden', nb || dead);
  setClass(ui.nextbotTools, 'hidden', !nb || dead);
  setText(ui.playerRole, 'playerRole', dead ? 'DEAD' : (nb ? 'NEXTBOT' : 'SURVIVOR'));
  if (ui.reticle) ui.reticle.dataset.role = nb ? 'nextbot' : 'human';
  if (ui.roleBanner) {
    // Subtle role-change pulse.
    ui.roleBanner.classList.remove('role-pulse');
    void ui.roleBanner.offsetWidth;
    ui.roleBanner.classList.add('role-pulse');
  }
}

function updateMuteUi() {
  setText(ui.muteBtn, 'muteBtn', audio.muted ? 'SOUND OFF' : 'SOUND ON');
}

function formatTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
}

function nearLockerPrompt() {
  if (state.role !== 0 || state.dead || state.hidden >= 0 || !state.started) return -1;
  const idx = validLockerFor(local.x, local.z);
  if (idx < 0) return -1;
  const snap = state.snap;
  if (snap) {
    for (const p of snap.players) {
      if (p.id !== playerId && p.hidden === idx) return -1;
    }
  }
  return idx;
}

// ---------------------------------------------------------------------------
// Toast + feed styling hooks for events
// ---------------------------------------------------------------------------
const _short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// ---------------------------------------------------------------------------
// Arena selection, shared-room sync and environment swaps
// ---------------------------------------------------------------------------
let startMapCards = [];
let modalMapCards = [];
let modalZone = 'ALL';
let modalQuery = '';
let lastStartChoice = '';
const ZONE_FILTERS = ['ALL', 'FEATURED', 'MINI ARENAS', ...ZONE_NAMES];
function arenaHasNavmap(info) { return !!(info && info.category !== 'featured' && info.navmap !== false); }

function makeMapThumb(info) {
  // Every arena card uses the lightweight canvas floor-plan preview (no stale/wrong captures).
  const thumb = document.createElement('canvas');
  thumb.className = 'map-thumb';
  thumb.width = 240; thumb.height = 120;
  thumb.setAttribute('aria-hidden', 'true');
  try { renderArenaPreview(thumb, info); } catch (err) { console.warn('[map] preview render failed', err); }
  return thumb;
}


// ---------------------------------------------------------------------------
// Playable character + Nextbot roster selection (GMod port)
// ---------------------------------------------------------------------------
let charButtons = [];
let charGridButtons = [];
let nextbotButtons = [];
const hexCss = (n) => '#' + (Number(n) >>> 0).toString(16).padStart(6, '0').slice(-6);

function applyFpChar() {
  if (!fpHumanMats) return;
  try {
    const ch = characterById(state.charId);
    fpHumanMats.sleeve.color.setHex(ch.pal.jacket);
  } catch { /* ignore */ }
}

function syncSelectionUi() {
  const ch = characterById(state.charId);
  const nb = nextbotById(state.nextbotId);
  setText(ui.startCharLabel, 'startCharLabel', ch.name);
  for (const b of charButtons.concat(charGridButtons)) {
    const on = b.dataset.char === state.charId;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const b of nextbotButtons) {
    const on = b.dataset.nb === state.nextbotId;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  setText(ui.ghChar, 'ghChar', ch.name);
  if (ui.poster && nb.img) {
    try { ui.poster.src = nb.img; ui.poster.alt = `${nb.name} — Nextbot`; } catch { /* ignore */ }
  }
  applyFpChar();
}

function commitSelection() {
  syncSelectionUi();
  if (state.started) { try { feedLocalState(true); } catch { /* ignore */ } }
}

function selectCharacter(id) {
  const clean = sanitizeCharacterId(id);
  if (state.charId === clean) { audio.sfx('click'); return; }
  state.charId = clean;
  try { sessionStorage.setItem('aotl_char', clean); } catch { /* ignore */ }
  audio.sfx('click');
  if (state.started) addToast(`CHARACTER // ${characterById(clean).name}`, 'gold');
  commitSelection();
}

function selectNextbot(id) {
  const clean = sanitizeNextbotId(id);
  if (state.nextbotId === clean) { audio.sfx('click'); return; }
  state.nextbotId = clean;
  try { sessionStorage.setItem('aotl_nextbot', clean); } catch { /* ignore */ }
  audio.sfx('click');
  const nb = nextbotById(clean);
  // Choosing a roster form clears any custom image so the roster portrait is what actually appears.
  if (state.customImg) {
    state.customImg = '';
    try { sessionStorage.removeItem('aotl_custom_img'); } catch { /* ignore */ }
    if (state.started) {
      if (state.isHost && state.hostSim) state.hostSim.handleCustom(playerId, '');
      else if (net) net.sendCustom('');
    }
  }
  if (state.started) addToast(`NEXTBOT FORM // ${nb.name}`, 'red');
  audio.nextbotVoice(clean, 0.8);
  commitSelection();
}

function makeCharSwatch(ch) {
  const sw = document.createElement('span');
  sw.className = 'char-swatch';
  sw.style.setProperty('--c1', hexCss(ch.pal.jacket));
  sw.style.setProperty('--c2', hexCss(ch.pal.trim));
  sw.style.setProperty('--c3', hexCss(ch.skin));
  sw.style.setProperty('--c4', hexCss(ch.hair));
  return sw;
}

function buildCharRail() {
  if (!ui.startCharRail) return;
  ui.startCharRail.textContent = '';
  charButtons = [];
  for (const ch of CHARACTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-pill';
    btn.dataset.char = ch.id;
    btn.title = `${ch.name} — ${ch.game} · ${ch.tag}`;
    btn.setAttribute('aria-pressed', 'false');
    btn.appendChild(makeCharSwatch(ch));
    const body = document.createElement('span');
    body.className = 'char-pill-body';
    const name = document.createElement('span');
    name.className = 'char-pill-name';
    name.textContent = ch.name;
    const game = document.createElement('span');
    game.className = 'char-pill-game';
    game.textContent = ch.game;
    body.append(name, game);
    btn.appendChild(body);
    btn.addEventListener('click', () => selectCharacter(ch.id));
    ui.startCharRail.appendChild(btn);
    charButtons.push(btn);
  }
}

function buildCharGrid() {
  if (!ui.charGrid) return;
  ui.charGrid.textContent = '';
  charGridButtons = [];
  for (const ch of CHARACTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-card';
    btn.dataset.char = ch.id;
    btn.setAttribute('aria-pressed', 'false');
    btn.appendChild(makeCharSwatch(ch));
    const body = document.createElement('span');
    body.className = 'char-card-body';
    const name = document.createElement('span');
    name.className = 'char-card-name';
    name.textContent = ch.name;
    const meta = document.createElement('span');
    meta.className = 'char-card-meta';
    meta.textContent = `${ch.game} // ${ch.tag}`;
    body.append(name, meta);
    btn.appendChild(body);
    btn.addEventListener('click', () => { selectCharacter(ch.id); closeCustom(); });
    ui.charGrid.appendChild(btn);
    charGridButtons.push(btn);
  }
}

function buildNextbotGrid() {
  if (!ui.nextbotGrid) return;
  ui.nextbotGrid.textContent = '';
  nextbotButtons = [];
  for (const nb of NEXTBOTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nb-card';
    btn.dataset.nb = nb.id;
    btn.title = `${nb.name} — ${nb.tag}`;
    btn.setAttribute('aria-pressed', 'false');
    const img = document.createElement('img');
    img.src = nb.img;
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    const body = document.createElement('span');
    body.className = 'nb-card-body';
    const name = document.createElement('span');
    name.className = 'nb-card-name';
    name.textContent = nb.name;
    const tag = document.createElement('span');
    tag.className = 'nb-card-tag';
    tag.textContent = `${nb.rarity} · ${nb.tag}`;
    body.append(name, tag);
    btn.append(img, body);
    btn.addEventListener('click', () => { selectNextbot(nb.id); closeCustom(); });
    ui.nextbotGrid.appendChild(btn);
    nextbotButtons.push(btn);
  }
}

function initSelectionUi() {
  buildCharRail();
  buildCharGrid();
  buildNextbotGrid();
  if (ui.startCharNext) {
    ui.startCharNext.addEventListener('click', () => {
      const i = CHARACTERS.findIndex((c) => c.id === state.charId);
      selectCharacter(CHARACTERS[(i + 1) % CHARACTERS.length].id);
    });
  }
  syncSelectionUi();
}

function pickStartArena(id) {
  if (state.started || !MAP_IDS.includes(id)) return;
  state.mapChoice = id;
  try { sessionStorage.setItem('aotl_map', id); } catch { /* ignore */ }
  audio.sfx('click');
  updateMapUi();
  // Swap the menu backdrop off the click so the pill reacts at once; the arena builds a beat later.
  scheduleMenuPreview();
}

function buildStartRail() {
  if (!ui.startMapRail) return;
  ui.startMapRail.textContent = '';
  startMapCards = [];
  const featured = MAP_INFO.filter((info) => info.category === 'featured');
  const railList = featured.length ? featured : MAP_INFO;
  for (const info of railList) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'arena-pill';
    btn.dataset.map = info.id;
    btn.style.setProperty('--map-accent', info.accent || '#ff7a4d');
    btn.setAttribute('aria-pressed', 'false');
    btn.title = `${info.name} — ${info.tagline}`;
    const wrap = document.createElement('span');
    wrap.className = 'arena-pill-thumb';
    wrap.appendChild(makeMapThumb(info));
    const body = document.createElement('span');
    body.className = 'arena-pill-body';
    const zone = document.createElement('span');
    zone.className = 'arena-pill-zone';
    zone.textContent = info.category === 'featured' ? 'FEATURED // BIG ARENA · NO NAVMAP' : (info.zone || 'MINI ARENAS');
    const name = document.createElement('span');
    name.className = 'arena-pill-name';
    name.textContent = info.name;
    const tag = document.createElement('span');
    tag.className = 'arena-pill-tag';
    tag.textContent = info.tagline;
    body.append(zone, name, tag);
    btn.append(wrap, body);
    btn.addEventListener('click', () => pickStartArena(info.id));
    ui.startMapRail.appendChild(btn);
    startMapCards.push(btn);
  }
}

function buildModalCards() {
  if (!ui.modalMapGrid) return;
  ui.modalMapGrid.textContent = '';
  modalMapCards = [];
  for (const info of MAP_INFO) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'map-card';
    btn.dataset.map = info.id;
    btn.dataset.zone = info.zone || 'CORE ARENAS';
    btn.dataset.category = info.category || 'mini';
    btn.dataset.search = `${info.name} ${info.shortName || ''} ${info.tagline} ${info.zone || ''} ${info.category === 'featured' ? 'featured big arena nomap' : 'mini arena small'} ${info.id} ${info.subtitle || ''}`.toLowerCase();
    btn._info = info;
    btn.style.setProperty('--map-accent', info.accent || '#ff7a4d');
    btn.setAttribute('aria-pressed', 'false');
    const thumbWrap = document.createElement('span');
    thumbWrap.className = 'map-thumb-wrap';
    thumbWrap.appendChild(makeMapThumb(info));
    const body = document.createElement('span');
    body.className = 'map-card-body';
    const zone = document.createElement('span');
    zone.className = 'map-card-zone';
    zone.textContent = info.category === 'featured' ? `FEATURED // BIG ARENA · NO NAVMAP` : `MINI ARENA // ${info.subtitle || info.tagline}`;
    const name = document.createElement('span');
    name.className = 'map-card-name';
    name.textContent = info.name;
    const tag = document.createElement('span');
    tag.className = 'map-card-tag';
    tag.textContent = info.tagline;
    body.append(zone, name, tag);
    const status = document.createElement('span');
    status.className = 'map-card-state';
    btn.append(thumbWrap, body, status);
    btn.addEventListener('click', () => {
      audio.sfx('click');
      if (!state.started) { pickStartArena(info.id); closeMapModal(); }
      else requestMapChange(info.id);
    });
    ui.modalMapGrid.appendChild(btn);
    modalMapCards.push(btn);
  }
}

function buildZoneChips() {
  if (!ui.mapZones) return;
  ui.mapZones.textContent = '';
  for (const z of ZONE_FILTERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'zone-chip';
    b.dataset.zone = z;
    b.textContent = z;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { modalZone = z; audio.sfx('click'); applyModalFilter(); });
    ui.mapZones.appendChild(b);
  }
}

function applyModalFilter() {
  const q = modalQuery.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  let shown = 0;
  for (const el of modalMapCards) {
    const info = el._info || {};
    let okZone = modalZone === 'ALL';
    if (modalZone === 'FEATURED') okZone = info.category === 'featured';
    else if (modalZone === 'MINI ARENAS') okZone = info.category !== 'featured';
    else if (modalZone !== 'ALL') okZone = (info.zone || 'CORE ARENAS') === modalZone;
    const hay = el.dataset.search || '';
    const okQuery = !tokens.length || tokens.every((t) => hay.includes(t));
    const show = okZone && okQuery;
    el.classList.toggle('hidden', !show);
    if (show) shown++;
  }
  if (ui.mapZones) {
    for (const b of ui.mapZones.querySelectorAll('.zone-chip')) {
      const on = b.dataset.zone === modalZone;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  setText(ui.mapCount, 'mapCount', `${shown} / ${modalMapCards.length}`);
}

function updateMapUi() {
  const active = getActiveMap();
  const activeId = active ? active.id : DEFAULT_MAP_ID;
  const chosenId = state.started ? activeId : state.mapChoice;
  const choiceChanged = lastStartChoice !== state.mapChoice;
  let selectedPill = null;
  for (const el of startMapCards) {
    const on = el.dataset.map === state.mapChoice;
    el.classList.toggle('selected', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) selectedPill = el;
  }
  if (selectedPill && ui.startMapRail && choiceChanged) {
    const rail = ui.startMapRail;
    // offsetLeft is measured against the non-scrolling column, so rebuild the pill's position in rail content space.
    const contentX = selectedPill.offsetLeft - rail.offsetLeft + rail.scrollLeft;
    const left = contentX - rail.clientWidth / 2 + selectedPill.offsetWidth / 2;
    const target = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, left));
    const far = Math.abs(target - rail.scrollLeft) > rail.clientWidth * 2.5;
    try { rail.scrollTo({ left: target, behavior: lastStartChoice && !far ? 'smooth' : 'auto' }); } catch { rail.scrollLeft = target; }
  }
  lastStartChoice = state.mapChoice;
  for (const el of modalMapCards) {
    const on = el.dataset.map === chosenId;
    el.classList.toggle('selected', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    const status = el.querySelector('.map-card-state');
    if (status) status.textContent = state.started ? (on ? 'LIVE NOW' : 'SWITCH') : (on ? 'SELECTED' : 'PICK');
  }
  const short = active?.shortName || active?.name || 'ANNEX';
  const chosen = getMap(state.mapChoice);
  setText(ui.mapBtn, 'mapBtn', `ARENA // ${short.toUpperCase()}`);
  setText(ui.mapCurrent, 'mapCurrent', state.started
    ? `CURRENT ARENA // ${(active?.name || 'THE ANNEX').toUpperCase()}`
    : `STARTING ARENA // ${(chosen?.name || 'THE ANNEX').toUpperCase()}`);
  setText(ui.mapTitle, 'mapTitle', state.started ? 'PICK THE ARENA' : 'SELECT ARENA');
  const featCount = MAP_INFO.filter((m) => m.category === 'featured').length;
  const miniCount = MAP_INFO.length - featCount;
  setText(ui.mapCopy, 'mapCopy', state.started
    ? 'Pick where the room plays next. Every player switches together — a fresh round starts there at once and your Nextbot comes along. Big featured arenas have no minimap at all; mini arenas keep the floor plan.'
    : `${featCount} big featured arenas (no navmap, hand-dressed props, including BIG CITY) plus ${miniCount} mini arenas. Pick one here, then press START RUSH.`);
  setText(ui.mapFootHint, 'mapFootHint', state.started ? 'Press V anytime · changes apply room-wide' : 'Pick a card · then press START RUSH');
  const big = !arenaHasNavmap(active);
  state.bigArena = big;
  // Big arenas have no navmap at all: hide the whole panel, not just the canvas.
  setClass(ui.navmapOff, 'hidden', true);
  if (ui.minimapPanel) { ui.minimapPanel.classList.toggle('no-navmap', big); ui.minimapPanel.hidden = big; }
}

function initMapPickers() {
  if (startMapCards.length || !ui.startMapRail || !ui.modalMapGrid) return;
  buildStartRail();
  buildModalCards();
  buildZoneChips();
  applyModalFilter();
  if (ui.startMapCount) ui.startMapCount.textContent = `${MAP_INFO.length} ARENAS · ${MAP_INFO.filter((m) => m.category === 'featured').length} FEATURED + ${MAP_INFO.filter((m) => m.category !== 'featured').length} MINI`;
  if (ui.mapSearch) ui.mapSearch.addEventListener('input', () => { modalQuery = ui.mapSearch.value || ''; applyModalFilter(); });
  if (ui.startMapAll) ui.startMapAll.addEventListener('click', () => { audio.sfx('click'); openMapModal(); });
  if (ui.startMapRandom) ui.startMapRandom.addEventListener('click', () => {
    const pool = MAP_IDS.filter((id) => id !== state.mapChoice);
    pickStartArena(pool[Math.floor(Math.random() * pool.length)] || MAP_IDS[0]);
  });
  if (ui.modalMapRandom) ui.modalMapRandom.addEventListener('click', () => {
    const pool = modalMapCards.filter((el) => !el.classList.contains('hidden') && el.dataset.map !== chosenArenaId());
    const list = pool.length ? pool : modalMapCards.filter((el) => !el.classList.contains('hidden'));
    if (!list.length) return;
    const id = list[Math.floor(Math.random() * list.length)].dataset.map;
    audio.sfx('click');
    if (!state.started) { pickStartArena(id); closeMapModal(); }
    else requestMapChange(id);
  });
  updateMapUi();
}

function chosenArenaId() {
  return state.started ? (getActiveMap()?.id || DEFAULT_MAP_ID) : state.mapChoice;
}

// Switch the whole client to a map: active facade, environment and minimap.
function ensureMap(mapOrId) {
  const requested = typeof mapOrId === 'string' ? getMap(mapOrId) : getMap(mapOrId && mapOrId.id);
  const id = normalizeMapId(requested.id);
  setActiveMap(id);
  state.mapId = id;
  if (scene && state.envMapId !== id) {
    if (env && typeof env.dispose === 'function') {
      try { env.dispose(); } catch (err) { console.warn('[map] environment dispose failed', err); }
    }
    env = buildEnvironment(scene, getMap(id));
    state.envMapId = id;
  }
  if (camera) {
    // Big maps (BIG CITY is 336 m) need a far plane and sky dome that reach across the whole arena.
    const farNeeded = Math.max(260, getMap(id).size * 1.75 + 46);
    if (camera.far !== farNeeded) { camera.far = farNeeded; camera.updateProjectionMatrix(); }
  }
  envRootCache = null;
  if (physProps) physProps.rebuild(getMap(id));
  clearDecals();
  state.deathRagdoll = null;
  cam.deathBlend = 0;
  if (minimap && typeof minimap.setMap === 'function') minimap.setMap(getMap(id));
  hudCache.promptIdx = undefined;
  updateMapUi();
  const big = !arenaHasNavmap(getMap(id));
  setClass(ui.navmapOff, 'hidden', true);
  if (ui.minimapPanel) { ui.minimapPanel.classList.toggle('no-navmap', big); ui.minimapPanel.hidden = big; }
  return id;
}

function openMapModal() {
  if (state.modalOpen) return;
  if (state.started && !state.engineReady) return;
  state.modalOpen = true;
  state.modalType = 'map';
  keys.clear();
  updateMapUi();
  applyModalFilter();
  ui.mapModal.classList.remove('hidden');
  if (document.pointerLockElement === ui.canvas) { try { document.exitPointerLock(); } catch { /* ignore */ } }
  setTimeout(() => { if (ui.mapSearch) { try { ui.mapSearch.focus({ preventScroll: true }); } catch { /* ignore */ } } }, 40);
}

function closeMapModal() {
  if (state.modalType === 'map') {
    state.modalOpen = false;
    state.modalType = null;
  }
  ui.mapModal.classList.add('hidden');
}

function requestMapChange(mapId) {
  if (!state.started || !MAP_IDS.includes(mapId)) return;
  const now = nowMs();
  closeMapModal();
  const target = getMap(mapId);
  state.mapChoice = mapId;
  try { sessionStorage.setItem('aotl_map', mapId); } catch { /* ignore */ }
  if (state.isHost) {
    if (!state.hostSim) { addToast('ARENA STARTING…', 'blue'); return; }
    if (state.hostSim.mapId === mapId) { addToast(`${target.name} IS ALREADY LIVE`, 'blue'); return; }
    if (now - state.lastMapReqAt < 500) { addToast('ARENA SWITCH BUSY — TRY AGAIN', 'blue'); return; }
    state.pendingMapReq = null;
    state.lastMapReqAt = now;
    state.lastHostMapAt = now;
    if (state.hostSim.changeMap(mapId)) {
      state.lastHostSnapAt = 0;
      updateHost(now, 0);
    }
    return;
  }
  if (!state.connected || !net) { addToast('CONNECTING TO THE ROOM…', 'blue'); return; }
  if (state.hasSnap && state.snap && normalizeMapId(state.snap.mapId) === mapId) {
    addToast(`${target.name} IS ALREADY LIVE`, 'blue');
    return;
  }
  if (state.pendingMapReq && state.pendingMapReq.m === mapId) return;
  if (now - state.lastMapReqAt < 350) { addToast('ARENA SWITCH BUSY — TRY AGAIN', 'blue'); return; }
  state.lastMapReqAt = now;
  state.pendingMapReq = { m: mapId, at: now, tries: 1 };
  net.sendMap(mapId);
  addToast(`ARENA REQUEST SENT // ${target.shortName || target.name}`, 'blue');
}

// ---------------------------------------------------------------------------
// Snapshot handling
// ---------------------------------------------------------------------------
function onRoleChanged(oldRole, sp, now, announce) {
  if (state.dead) {
    state.dead = false;
    cam.deathDrop = 0;
    cam.deathBlend = 0;
    state.deathRagdoll = null;
    hudCache.deathShown = undefined;
    setClass(ui.deathOverlay, 'hidden', true);
    if (ui.hud) ui.hud.classList.remove('dead');
  }
  if (state.role === 1) {
    const forcedNb = getActiveMap().nextbotRoster;
    if (forcedNb && forcedNb.length) state.nextbotId = forcedNb[0];
    local.vx = 0; local.vz = 0; local.vy = 0; local.lungeT = 0;
    if (sp) { local.x = sp.x; local.z = sp.z; }
    local.y = groundAt(local.x, local.z, sp ? sp.y || 0 : 0); local.onGround = true;
    state.hidden = -1;
    abilities.lungeReadyAt = now + (announce ? 700 : 0);
    abilities.slamReadyAt = now + (announce ? 1300 : 0);
    abilities.frenzyReadyAt = now;
    abilities.frenzyUntil = 0;
    abilities.lungeAnimUntil = 0;
    if (announce) {
      const nb = nextbotById(state.nextbotId);
      addToast(oldRole === 0 ? `YOU DIED · RESPAWNED AS ${nb.name}` : `YOU ARE THE NEXTBOT · ${nb.name}`, 'red');
      audio.sfx('infect');
      audio.sfx('respawn');
      cam.shake = Math.max(cam.shake, 0.22);
    }
  } else {
    local.vx = 0; local.vz = 0; local.vy = 0; local.lungeT = 0;
    if (sp) { local.x = sp.x; local.z = sp.z; }
    local.y = groundAt(local.x, local.z, sp ? sp.y || 0 : 0); local.onGround = true;
    local.yaw = cam.yaw;
    abilities.lungeReadyAt = now; abilities.slamReadyAt = now; abilities.frenzyReadyAt = now;
    abilities.frenzyUntil = 0; abilities.lungeAnimUntil = 0;
    state.hidden = sp ? sp.hidden : -1;
    if (announce) addToast('YOU ARE HUMAN AGAIN', 'gold');
  }
  refreshRoleUi();
}


// ---------------------------------------------------------------------------
// GMod death: red tint, ragdoll yeet, death sound, delayed respawn as Nextbot
// ---------------------------------------------------------------------------
function nearestNextbotTo(dec, x, z) {
  let best = null, bd = Infinity;
  if (dec && dec.players) {
    for (const p of dec.players) {
      if (p.kind !== 1) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
  }
  return best ? { p: best, d: bd } : null;
}

function spawnDeathRagdoll(x, z, dirX, dirZ, charId, name, power = 1.1) {
  if (!actors || typeof actors.spawnRagdoll !== 'function') return null;
  try {
    return actors.spawnRagdoll({ x, z, dirX, dirZ, yaw: Math.atan2(dirX, dirZ), char: charId, name, power });
  } catch (err) { console.warn('[death] ragdoll failed', err); return null; }
}

function updateDeathOverlay(now) {
  const showDeath = !!state.dead && state.started && !state.resultShown;
  if (hudCache.deathShown !== showDeath) {
    hudCache.deathShown = showDeath;
    setClass(ui.deathOverlay, 'hidden', !showDeath);
    if (ui.hud) ui.hud.classList.toggle('dead', showDeath);
  }
  if (!showDeath) return;
  const remain = Math.max(0, (state.deadUntil - now) / 1000);
  const nb = nextbotById(state.nextbotId);
  setText(ui.deathSub, 'deathSub', remain > 0.05 ? `RESPAWNING AS ${nb.name} IN ${remain.toFixed(1)}s` : `RESPAWNING AS ${nb.name}…`);
  const k = clamp(1 - remain / Math.max(0.2, state.deadDur || DEATH_RESPAWN_SECONDS), 0, 1);
  const w = `${(k * 100).toFixed(1)}%`;
  if (hudCache.deathBar !== w) { hudCache.deathBar = w; if (ui.deathBarFill) ui.deathBarFill.style.width = w; }
  setText(ui.deathKicker, 'deathKicker', state.deadKicker || 'YOU WERE CAUGHT');
  setText(ui.deathNote, 'deathNote', `${characterById(state.charId).name}  →  ${nb.name}`);
}

function clearLocalDeath() {
  if (!state.dead) return;
  state.dead = false;
  cam.deathDrop = 0;
  cam.deathBlend = 0;
  state.deathRagdoll = null;
  hudCache.deathShown = undefined;
  setClass(ui.deathOverlay, 'hidden', true);
  if (ui.hud) ui.hud.classList.remove('dead');
  refreshRoleUi();
}

function onLocalDeath(meSnap, dec, now) {
  if (state.dead) return;
  state.dead = true;
  state.deadAt = now;
  state.deadDur = Math.max(0.2, +meSnap.deadIn || DEATH_RESPAWN_SECONDS);
  state.deadUntil = now + state.deadDur * 1000;
  if (state.hidden >= 0) state.hidden = -1;
  const ev = dec && dec.events ? dec.events.find((e) => e.fx === 'death' && e.by === playerId) : null;
  const hit = nearestNextbotTo(dec, local.x, local.z);
  let dx, dz;
  if (hit) {
    dx = local.x - hit.p.x; dz = local.z - hit.p.z;
    let dl = Math.hypot(dx, dz);
    if (dl < 0.05) { dx = Math.sin(cam.yaw + Math.PI); dz = Math.cos(cam.yaw + Math.PI); dl = 1; }
    dx /= dl; dz /= dl;
  } else {
    dx = Math.sin(cam.yaw + Math.PI); dz = Math.cos(cam.yaw + Math.PI);
  }
  const killerLabel = String(meSnap.killerName || (hit ? hit.p.name : '')).trim();
  state.deadKicker = killerLabel ? `CAUGHT BY ${killerLabel}` : 'YOU WERE CAUGHT';
  state.deadDirX = dx; state.deadDirZ = dz;
  local.vx = 0; local.vz = 0; local.sp = 0; local.y = groundAt(local.x, local.z, local.y || 0); local.vy = 0; local.onGround = true;
  addFeed('infect', ev && ev.text ? ev.text : `${state.name} was caught`);
  audio.sfx('gmod-death');
  cam.shake = Math.max(cam.shake, 0.5);
  cam.deathDrop = 0;
  cam.deathBlend = 0;
  // The body is flung away from the hit as a tumbling ragdoll; the death camera swings out behind it
  // (third person) and follows the body across the floor.
  state.deathRagdoll = spawnDeathRagdoll(local.x, local.z, dx, dz, state.charId, state.name, 1.18);
  state.deathAnchor = { x: local.x - dx * 2.5 - dz * 0.85, z: local.z - dz * 2.5 + dx * 0.85 };
  refreshRoleUi();
  updateDeathOverlay(now);
}

function maybeSyncCustom(sp, now) {
  if (!state.customImg || !net || state.dead || sp.dead) return;
  if (sp.kind === 0 && now - state.customLastSent > 900) {
    state.customLastSent = now;
    if (state.isHost && state.hostSim) state.hostSim.handleCustom(playerId, state.customImg);
    else if (state.connected) net.sendCustom(state.customImg);
  }
}

function processEvent(ev, now) {
  if (!ev) return;
  const near = Math.hypot(ev.x - local.x, ev.z - local.z);
  const mine = ev.by === playerId;
  if (ev.text && !(ev.fx === 'death' && ev.by === playerId)) addFeed(ev.k, ev.text);

  switch (ev.fx) {
    case 'orb':
      if (actors) actors.burst(ev.x, 1.05, ev.z, 0xffc83a, 20, 1.05);
      if (mine) {
        state.stats.cores++;
        if (now - state.stats.lastCoreAt < 7000) state.stats.combo++; else state.stats.combo = 1;
        state.stats.lastCoreAt = now;
        audio.sfx('orb');
        addToast(`CORE SECURED  +1${state.stats.combo > 1 ? `  ·  STREAK ×${state.stats.combo}` : ''}`, 'gold');
      } else if (near < 13) audio.sfx('orb');
      break;
    case 'power':
      if (actors) actors.burst(ev.x, 1.0, ev.z, 0x54c8ff, 22, 1.15);
      if (mine) {
        audio.sfx('power');
        if (/cleared the custom/i.test(ev.text)) addToast(state.role === 1 ? 'CUSTOM FORM CLEARED  ·  HUMAN NEXT ROUND' : 'CUSTOM FORM CLEARED', 'blue');
        else addToast('POWERUP COLLECTED', 'blue');
      } else if (near < 14) audio.sfx('power');
      break;
    case 'infect': {
      if (actors) actors.burst(ev.x, 1.3, ev.z, 0xff2e3f, 30, 1.35);
      if (near < 20 || mine) audio.sfx('infect');
      if (mine && state.role === 1 && ev.by === playerId) {
        state.stats.tags++;
        audio.sfx('power');
        const who = (ev.text || '').split(' ')[0] || 'HUMAN';
        addToast(`TAG +1  ·  ${_short(who, 12)} TURNED`, 'red');
      }
      break;
    }
    case 'slam':
      if (actors) actors.slamFx(ev.x, ev.z, 0xff3b2a);
      if (near < 24 || mine) audio.sfx('slam');
      if (near < 9.5) cam.shake = Math.max(cam.shake, 0.22);
      if (!mine && near < 34) {
        const nbp = state.snap ? state.snap.players.find((p) => p.id === ev.by) : null;
        audio.nextbotVoice((nbp && nbp.nb) || DEFAULT_NEXTBOT_ID, clamp(1 - near / 34, 0.3, 1), panForPoint(ev.x, ev.z), 'ev');
      }
      break;
    case 'lunge':
      if (actors) actors.lungeFx(ev.x, ev.z, Math.atan2(local.x - ev.x, local.z - ev.z), 0xff3b2a);
      if (near < 13 && ev.by !== playerId) audio.sfx('lunge');
      if (!mine && near < 34) {
        const nbp = state.snap ? state.snap.players.find((p) => p.id === ev.by) : null;
        audio.nextbotVoice((nbp && nbp.nb) || DEFAULT_NEXTBOT_ID, clamp(1 - near / 34, 0.3, 1), panForPoint(ev.x, ev.z), 'ev');
      }
      break;
    case 'shieldbreak':
      if (actors) actors.burst(ev.x, 1.15, ev.z, 0x6fe9ff, 24, 1.25);
      if (near < 16 || mine) audio.sfx('shieldbreak');
      if (mine) addToast('AEGIS ABSORBED THE HIT', 'blue');
      break;
    case 'custom':
      if (actors) actors.burst(ev.x, 1.5, ev.z, 0xff5de1, 26, 1.3);
      if (near < 18 || mine) audio.sfx('custom');
      if (mine) {
        if (state.customImg) addToast('CUSTOM FORM EQUIPPED  ·  YOU ARE THE NEXTBOT', 'red');
        else addToast('CUSTOM FORM CLEARED', 'blue');
      }
      break;
    case 'death': {
      if (ev.by === playerId) break; // own death is handled by onLocalDeath
      if (near < 22) audio.sfx('gmod-death');
      const victim = state.snap ? state.snap.players.find((p) => p.id === ev.by) : null;
      if (victim) {
        const hit = nearestNextbotTo(state.snap, victim.x, victim.z);
        let dx = 1, dz = 0;
        if (hit) {
          const ddx = victim.x - hit.p.x, ddz = victim.z - hit.p.z;
          const dl = Math.hypot(ddx, ddz) || 1;
          dx = ddx / dl; dz = ddz / dl;
        }
        spawnDeathRagdoll(victim.x, victim.z, dx, dz, victim.char, victim.name, 1.0);
      }
      break;
    }
    case 'respawn':
      if (near < 20) audio.sfx('respawn');
      break;
    case 'join':
      if (near < 15) audio.sfx('join');
      break;
    case 'round':
      audio.sfx('round-start');
      addToast(ev.text, 'gold');
      break;
    case 'win-humans':
      break;
    case 'win-nextbots':
      break;
    default:
      break;
  }
  if (ev.k === 'win') {
    audio.sfx(ev.fx === 'win-humans' ? 'win-humans' : 'win-nextbots');
  }
}

function showResult(dec, meSnap) {
  if (state.resultShown) return;
  state.resultShown = true;
  const humanWin = dec.winner === 'humans';
  const arenaName = getActiveMap()?.name || 'THE ARENA';
  ui.resultOverlay.dataset.winner = dec.winner || 'nextbots';
  ui.resultOverlay.classList.remove('hidden');
  setText(ui.resultTitle, 'rt', humanWin ? 'SURVIVORS WIN' : 'NEXTBOTS WIN');
  setText(ui.resultSub, 'rs', humanWin
    ? `All 30 light cores secured. ${arenaName} goes dark again — for now.`
    : `Every human was turned. The infection owns ${arenaName}.`);
  const mineRole = meSnap ? meSnap.kind : state.role;
  const iWon = (humanWin && mineRole === 0) || (!humanWin && mineRole === 1);
  const stats = [
    ['CORES RECOVERED', `${dec.collected} / ${ORBS_TO_WIN}`],
    ['ROUND WINS', `HUMANS ${dec.wins.humans}  ·  NEXTBOTS ${dec.wins.nextbots}`],
    ['YOUR CORES', String(state.stats.cores)],
    ['YOUR TAGS', String(state.stats.tags)],
  ];
  ui.resultStats.innerHTML = '';
  for (const [label, value] of stats) {
    const row = document.createElement('div');
    row.className = 'result-stat';
    const b = document.createElement('b'); b.textContent = value;
    const span = document.createElement('span'); span.textContent = label;
    row.append(b, span);
    ui.resultStats.appendChild(row);
  }
  setText(ui.resultKicker, 'rk', `${iWon ? 'VICTORY' : 'DEFEAT'}  //  ROUND ${pad2(dec.round)} COMPLETE`);
  audio.sfx(humanWin ? 'win-humans' : 'win-nextbots');
  if (document.pointerLockElement === ui.canvas) { try { document.exitPointerLock(); } catch { /* ignore */ } }
}

function hideResult() {
  if (!state.resultShown) return;
  state.resultShown = false;
  ui.resultOverlay.classList.add('hidden');
}

function syncRemotes(dec, now) {
  const seen = new Set();
  for (const sp of dec.players) {
    if (sp.id === playerId) continue;
    seen.add(sp.id);
    let r = remotes.get(sp.id);
    if (!r) {
      r = {
        id: sp.id, curX: sp.x, curZ: sp.z, curY: sp.y, curYaw: sp.yaw,
        tx: sp.x, tz: sp.z, ty: sp.y, tyaw: sp.yaw, vx: sp.vx, vz: sp.vz,
        kind: sp.kind, name: sp.name, isBot: sp.isBot, hidden: sp.hidden,
        surge: sp.surge, shield: sp.shield, slow: sp.slow, img: sp.img, lunge: sp.lunge,
        dead: !!sp.dead, char: sp.char || '', nb: sp.nb || '',
        lastT: now, lastSeen: now,
      };
      remotes.set(sp.id, r);
    } else {
      r.tx = sp.x; r.tz = sp.z; r.ty = sp.y; r.tyaw = sp.yaw; r.vx = sp.vx; r.vz = sp.vz;
      r.kind = sp.kind; r.name = sp.name; r.isBot = sp.isBot; r.hidden = sp.hidden;
      r.surge = sp.surge; r.shield = sp.shield; r.slow = sp.slow; r.img = sp.img; r.lunge = sp.lunge;
      r.dead = !!sp.dead; r.char = sp.char || ''; r.nb = sp.nb || '';
      r.lastT = now; r.lastSeen = now;
    }
  }
  for (const [id, r] of [...remotes]) {
    if (!seen.has(id) && now - r.lastSeen > 1500) remotes.delete(id);
  }
}

function applySnapshot(dec, info = {}) {
  if (!dec) return;
  const now = nowMs();
  const nextMapId = normalizeMapId(dec.mapId);
  const mapChanged = nextMapId !== state.mapId || state.envMapId !== nextMapId;
  if (mapChanged) {
    ensureMap(nextMapId);
    state.mapChoice = nextMapId;
    try { sessionStorage.setItem('aotl_map', nextMapId); } catch { /* ignore */ }
  }
  const firstSnap = !state.hasSnap;
  const prevPhase = state.phase;
  const roundChanged = firstSnap || mapChanged || dec.round !== state.round || (prevPhase !== 'playing' && dec.phase === 'playing');
  if (mapChanged && !firstSnap) {
    remotes.clear();
    state.hidden = -1;
    state.lastExitLocker = -1;
    state.lastLockerReqAt = -9999;
    state.lockerReqTarget = -9999;
    abilities.frenzyUntil = 0;
    abilities.lungeAnimUntil = 0;
    abilities.lungeReadyAt = now;
    abilities.slamReadyAt = now;
    abilities.frenzyReadyAt = now;
    cam.shake = 0;
  }
  const meSnap = dec.players.find((p) => p.id === playerId) || null;
  const prevMeKind = meSnap ? state.role : null;

  state.snap = dec;
  state.snapAt = now;
  state.hasSnap = true;
  state.phase = dec.phase;
  state.winner = dec.winner;
  state.collected = dec.collected;
  state.wins = dec.wins;
  state.orbs = dec.orbs;
  state.pups = dec.pups;
  state.events = dec.events;
  if (firstSnap) {
    state.round = dec.round;
    state.lastEventId = dec.events.reduce((m, e) => Math.max(m, e.id || 0), state.lastEventId);
    state.roundStartAt = now;
    state.stats = { cores: 0, tags: 0, combo: 0, lastCoreAt: 0 };
  }
  if (dec.round !== state.round) {
    state.round = dec.round;
    state.roundStartAt = now;
    state.stats = { cores: 0, tags: 0, combo: 0, lastCoreAt: 0 };
  }
  if (roundChanged && dec.phase === 'playing') {
    state.roundStartAt = now;
    if (!firstSnap) { state.stats = { cores: 0, tags: 0, combo: 0, lastCoreAt: 0 }; }
    if (state.dead) clearLocalDeath();
  }
  if (state.round === 0) state.round = dec.round;

  // ---- Self role / hidden / position ----
  let roleChanged = false;
  if (meSnap) {
    if (meSnap.kind !== state.role) {
      state.role = meSnap.kind;
      roleChanged = true;
      onRoleChanged(prevMeKind, meSnap, now, !firstSnap && dec.phase === 'playing');
    } else if (firstSnap && meSnap.kind === 1 && state.customImg) {
      addToast('CUSTOM NEXTBOT MODE ACTIVE', 'red');
    }
    if (meSnap.dead) {
      if (!state.dead) onLocalDeath(meSnap, dec, now);
      else state.deadUntil = now + Math.max(0, meSnap.deadIn || 0) * 1000;
    } else if (state.dead && meSnap.kind === 0) {
      clearLocalDeath();
    }
    const recentReq = now - state.lastLockerReqAt < 1200;
    // Host says we are not in a locker anymore.
    if (meSnap.hidden < 0 && state.hidden >= 0 && !recentReq) {
      state.hidden = -1;
      const l = state.lastExitLocker >= 0 ? LOCKERS[state.lastExitLocker] : null;
      local.x = l ? l.outX : meSnap.x; local.z = l ? l.outZ : meSnap.z;
      local.y = groundAt(local.x, local.z, meSnap.y || 0); local.vx = 0; local.vz = 0; local.vy = 0; local.onGround = true;
    }
    if (!recentReq) {
      if (meSnap.hidden >= 0) state.hidden = meSnap.hidden;
      else if (state.hidden >= 0) state.hidden = -1;
    }
    if (state.role === 1 && state.hidden >= 0) state.hidden = -1;
    if (state.buffs) {
      state.buffs.surge = meSnap.surge; state.buffs.shield = meSnap.shield; state.buffs.slow = meSnap.slow;
    }
    // Respawn / teleport align for the local body. Do NOT snap on a plain position mismatch:
    // the host's copy of our position is only an echo of our last state packet (10 Hz, and slower
    // in busy rooms), so snapping to it rubber-banded the player back a few steps every second.
    // The local client predicts its own movement and the host accepts it; only real teleports
    // (first spawn, respawn, role change, new round, map change, locker exit) align the body.
    const mustSnap = firstSnap || roleChanged || (roundChanged && dec.phase === 'playing');
    if (mustSnap && state.hidden < 0 && !meSnap.dead) {
      local.x = meSnap.x; local.z = meSnap.z; local.y = meSnap.y || 0;
      local.vx = 0; local.vz = 0; local.vy = 0; local.onGround = true;
    }
    if (state.customImg && meSnap.kind === 0) maybeSyncCustom(meSnap, now);
  } else if (firstSnap) {
    // Not spawned yet; the host will add us on the next hello.
    if (state.connected && net) net.resendHello();
  }

  // ---- Events (after role sync so self-tag / self-catch checks use the right role) ----
  let maxEv = state.lastEventId;
  for (const e of dec.events) maxEv = Math.max(maxEv, e.id || 0);
  if (!firstSnap) {
    for (const e of dec.events) if ((e.id || 0) > state.lastEventId) processEvent(e, now);
  }
  state.lastEventId = maxEv;

  // ---- Result overlay ----
  if (dec.phase === 'ended') {
    if (!state.resultShown) showResult(dec, meSnap);
  } else if (state.resultShown) {
    hideResult();
  }
  // A remote arena request is retried briefly if a host cooldown dropped it, then reported.
  if (state.pendingMapReq && !state.isHost) {
    const pend = state.pendingMapReq;
    if (nextMapId === pend.m) {
      state.pendingMapReq = null;
    } else {
      const age = now - pend.at;
      if (age > 950 && pend.tries < 3) {
        pend.tries++;
        pend.at = now;
        state.lastMapReqAt = now;
        net?.sendMap(pend.m);
        const pm = getMap(pend.m);
        addToast(`ARENA REQUEST RETRY ${pend.tries}/3 // ${(pm.shortName || pm.name).toUpperCase()}`, 'blue');
      } else if (age > 1400) {
        state.pendingMapReq = null;
        addToast('ARENA REQUEST FAILED — PRESS V TO TRY AGAIN', 'red');
      }
    }
  }
  if (mapChanged && !firstSnap && dec.phase === 'playing') {
    addToast(`ENTERING ${getActiveMap().name}`, 'gold');
  } else if (roundChanged && !firstSnap && dec.phase === 'playing') {
    addToast(`ROUND ${pad2(dec.round)}  ·  RUSH`, 'gold');
  }

  syncRemotes(dec, now);
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------
function updateCamera(dt, now) {
  if (!state.started) {
    const t = now / 1000;
    camera.position.set(Math.sin(t * 0.11) * 6.2, 2.6 + Math.sin(t * 0.09) * 0.22, 7.2 + Math.cos(t * 0.13) * 2.8);
    const look = new THREE.Vector3(Math.sin(t * 0.08) * 1.4, 1.9, -1.5);
    camera.lookAt(look);
    if (Math.abs(camera.fov - 62) > 0.01) { camera.fov = 62; camera.updateProjectionMatrix(); }
    if (fpRig) fpRig.visible = false;
    return;
  }

  // ---- first-person eye rig (swings out to a third-person ragdoll camera on death) ----
  if (cam.shake > 0.001) cam.shake = Math.max(0, cam.shake - dt * 1.8);
  if (cam.landKick > 0.0005) cam.landKick *= Math.exp(-dt * 11); else cam.landKick = 0;
  cam.deathDrop += ((state.dead ? 1 : 0) - cam.deathDrop) * (1 - Math.exp(-dt * 8));
  const ragCam = !!(state.dead && state.deathRagdoll && !state.deathRagdoll.dead);
  cam.deathBlend += ((ragCam ? 1 : 0) - cam.deathBlend) * (1 - Math.exp(-dt * 5.2));
  const sh = cam.shake * 0.35;
  const shX = (Math.random() - 0.5) * sh;
  const shY = (Math.random() - 0.5) * sh;

  const eye = local.y + (state.role === 1 ? 1.68 : 1.58) - cam.deathDrop * 0.94 - cam.landKick - (local.crouch || 0) * 0.62;
  const spd = clamp((local.sp || 0) / 6, 0, 1.4);
  const moving = spd > 0.04 && local.onGround && state.hidden < 0;
  cam.fpBob += dt * (moving ? 6.4 + spd * 4.4 : 0.7);
  const bobAmp = Math.min(1, spd);
  const bobY = Math.sin(cam.fpBob * 2) * 0.032 * bobAmp;
  const bobX = Math.cos(cam.fpBob) * 0.024 * bobAmp;
  cam.fpPitch = clamp(cam.fpPitch, -1.05, 1.05);
  const cpp = Math.cos(cam.fpPitch), spp = Math.sin(cam.fpPitch);
  const fwdX = Math.sin(cam.yaw) * cpp, fwdY = spp, fwdZ = Math.cos(cam.yaw) * cpp;
  const rightX = -Math.cos(cam.yaw), rightZ = Math.sin(cam.yaw);
  cam.fpPos.set(local.x + rightX * bobX + shX * 0.6, eye + bobY + shY * 0.6, local.z + rightZ * bobX);
  cam.fpLook.set(cam.fpPos.x + fwdX, cam.fpPos.y + fwdY, cam.fpPos.z + fwdZ);

  if (cam.deathBlend > 0.002 && state.deathRagdoll && !state.deathRagdoll.dead) {
    // Death cam: blend from the first-person eye to a spot behind the death point, aiming at the ragdoll.
    const rag = state.deathRagdoll;
    const anc = state.deathAnchor || { x: local.x, z: local.z };
    const [ax, az] = resolveCircle(anc.x, anc.z, 0.34);
    const k = clamp(cam.deathBlend, 0, 1);
    const rp = rag.group.position;
    fxV1.set(
      cam.fpPos.x + (ax - cam.fpPos.x) * k,
      cam.fpPos.y + (1.72 - cam.fpPos.y) * k,
      cam.fpPos.z + (az - cam.fpPos.z) * k,
    );
    fxV2.set(
      cam.fpLook.x + (rp.x - cam.fpLook.x) * k,
      cam.fpLook.y + ((rp.y + 0.12) - cam.fpLook.y) * k,
      cam.fpLook.z + (rp.z - cam.fpLook.z) * k,
    );
    camera.position.copy(fxV1);
    camera.lookAt(fxV2);
    if (cam.deathDrop > 0.002) camera.rotateZ(cam.deathDrop * 0.05);
  } else {
    camera.position.copy(cam.fpPos);
    camera.lookAt(cam.fpLook);
    if (cam.deathDrop > 0.002) camera.rotateZ(cam.deathDrop * 0.24);
  }
        const fovTarget = 90 + (state.role === 1 ? 2 : 0) + Math.min(34, Math.max(0, ((local.sp || 0) - 8.0) * 1.35));
  if (Math.abs(camera.fov - fovTarget) > 0.02) {
    camera.fov += (fovTarget - camera.fov) * (1 - Math.exp(-dt * 12));
    camera.updateProjectionMatrix();
  }

  // ---- first-person viewmodel (survivor only: the Nextbot has no hands on screen) ----
  if (fpRig) {
    const show = state.hidden < 0 && !state.resultShown && !state.dead && state.role === 0 && !!(fpHuman);
    fpRig.visible = show;
    if (show) {
      // Crowbar swing (F): quick wind-up, hard diagonal chop, recovery; the impact lands mid-swing.
      const sp = clamp(1 - (crowbarSwingUntil - now) / 340, 0, 1);
      let swArc = 0;
      if (sp > 0 && sp < 1) swArc = sp < 0.18 ? -(sp / 0.18) * 0.35 : sp < 0.44 ? -0.35 + ((sp - 0.18) / 0.26) * 1.35 : sp < 0.6 ? 1 : Math.max(0, 1 - (sp - 0.6) / 0.4);
      fpHuman.rotation.set(-swArc * 0.72, swArc * 0.5, swArc * 0.34);
      fpHuman.position.set(swArc * 0.07, swArc * 0.1, -swArc * 0.22);
      let dyaw = cam.yaw - cam.fpLastYaw;
      if (dyaw > Math.PI) dyaw -= TAU; else if (dyaw < -Math.PI) dyaw += TAU;
      cam.fpLastYaw = cam.yaw;
      const dpitch = cam.fpPitch - cam.fpLastPitch;
      cam.fpLastPitch = cam.fpPitch;
      const swayK = 1 - Math.exp(-dt * 9);
      cam.fpSwayX += (clamp(dyaw * 1.35, -0.07, 0.07) - cam.fpSwayX) * swayK;
      cam.fpSwayY += (clamp(dpitch * 1.15, -0.05, 0.05) - cam.fpSwayY) * swayK;
      const idle = Math.sin(now / 1000 * 1.5);
      fpRig.position.set(bobX * 0.5 - cam.fpSwayX * 1.2, -Math.abs(Math.sin(cam.fpBob)) * 0.014 * bobAmp + idle * 0.004, 0);
      fpRig.rotation.set(cam.fpSwayY * 1.4 + idle * 0.006, cam.fpSwayX * 2.4 + idle * 0.012, -cam.fpSwayX * 1.1);
    } else {
      // Keep the sway trackers current so the arm does not jump when it reappears.
      cam.fpLastYaw = cam.yaw;
      cam.fpLastPitch = cam.fpPitch;
    }
  }
}

function updateRemotes(dt, now) {
  for (const r of remotes.values()) {
    const k = 1 - Math.exp(-dt * 15);
    const elapsed = clamp((now - r.lastT) / 1000, 0, 0.06);
    const gx = r.tx + r.vx * elapsed;
    const gz = r.tz + r.vz * elapsed;
    r.curX += (gx - r.curX) * k;
    r.curZ += (gz - r.curZ) * k;
    r.curY += ((r.ty || 0) - r.curY) * Math.min(1, dt * 18);
    let dy = (r.tyaw - r.curYaw + Math.PI) % TAU;
    if (dy < 0) dy += TAU;
    dy -= Math.PI;
    r.curYaw += dy * k;
  }
}

function buildEntities(now) {
  const list = [];
  const localLunge = state.role === 1 && (now < abilities.lungeAnimUntil || (local.lungeT || 0) > 0);
  // The player always looks through first-person eyes, so the local body stays hidden.
  const selfHiddenLocker = state.hidden >= 0 ? state.hidden : 0;
  list.push({
    id: playerId, name: state.name, kind: state.role, isBot: false,
    x: local.x, z: local.z, y: local.y, yaw: state.role === 1 ? cam.yaw : local.yaw,
    sp: local.sp || 0, hiddenLocker: selfHiddenLocker,
    surge: state.buffs.surge, shield: state.buffs.shield, slow: state.buffs.slow,
    img: state.role === 1 ? state.customImg : '', lunge: localLunge,
    char: state.charId, nb: state.nextbotId, dead: state.dead,
  });
  for (const r of remotes.values()) {
    const hidden = r.hidden >= 0 ? r.hidden : -1;
    list.push({
      id: r.id, name: r.name, kind: r.kind, isBot: r.isBot,
      x: r.curX, z: r.curZ, y: r.curY, yaw: r.curYaw, sp: Math.hypot(r.vx, r.vz),
      hiddenLocker: hidden, surge: r.surge, shield: r.shield, slow: r.slow,
      img: r.kind === 1 ? r.img : '', lunge: !!r.lunge,
      char: r.kind === 0 ? (r.char || '') : '', nb: r.kind === 1 ? (r.nb || '') : '', dead: !!r.dead,
    });
  }
  return list;
}

// ---------------------------------------------------------------------------
// Local prediction + input
// ---------------------------------------------------------------------------
function updateLocal(dt, now) {
  if (!state.started) return;

  // Keyboard camera control (mouse/touchpad handled by pointer events).
  if (!state.modalOpen && !state.dead) {
    if (keys.has('ArrowLeft')) cam.yaw += 2.35 * dt;
    if (keys.has('ArrowRight')) cam.yaw -= 2.35 * dt;
    if (keys.has('ArrowUp')) cam.fpPitch += 1.45 * dt;
    if (keys.has('ArrowDown')) cam.fpPitch -= 1.45 * dt;
  }
  cam.fpPitch = clamp(cam.fpPitch, -1.05, 1.05);
  // Wrap yaw to keep numbers small.
  if (Math.abs(cam.yaw) > 40) cam.yaw %= TAU;

  const inputOn = !state.modalOpen && !state.dead && state.hidden < 0 && !state.resultShown;
  let ix = 0, iz = 0;
  if (inputOn) {
    if (keys.has('KeyW')) iz += 1;
    if (keys.has('KeyS')) iz -= 1;
    if (keys.has('KeyD')) ix += 1;
    if (keys.has('KeyA')) ix -= 1;
  }
  const fwdX = Math.sin(cam.yaw), fwdZ = Math.cos(cam.yaw);
  const rightX = -fwdZ, rightZ = fwdX;
  let dx = fwdX * iz + rightX * ix;
  let dz = fwdZ * iz + rightZ * ix;
  const dl = Math.hypot(dx, dz);
  if (dl > 0) { dx /= dl; dz /= dl; }

  if (state.dead) {
    local.vx = 0; local.vz = 0; local.sp = 0; local.vy = 0; local.onGround = true;
    jumpQueued = false;
    return;
  }

  if (state.hidden >= 0) {
    local.vx = 0; local.vz = 0; local.sp = 0; local.y = groundAt(local.x, local.z, local.y || 0); local.vy = 0; local.onGround = true;
    jumpQueued = false;
    return;
  }

  if (state.role === 0) {
    // Garry's Mod movement: running at 320 u/s is the default; SHIFT (+speed) walks at 150 u/s.
    const walk = inputOn && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    // C (crouch) lowers the camera and keeps every bit of momentum: you keep your speed while crouched.
    const crouch = inputOn && keys.has('KeyC');
    local.crouch = (local.crouch || 0) + (((crouch ? 1 : 0) - (local.crouch || 0)) * (1 - Math.exp(-dt * 14)));
    // Source / HL2 / GMod movement: hold SPACE to bunny hop the moment you land; a tap is buffered 160 ms.
    const jump = inputOn && local.onGround && (keys.has('Space') || now - jumpQueuedAt < 160);
    jumpQueued = false;
    const wasGround = local.onGround, fallVy = local.vy;
    stepHuman(local, dt, dx, dz, {
      walk, crouch, jump,
      surge: state.buffs.surge > 0, slow: state.buffs.slow > 0,
      faceYaw: cam.yaw,
    });
    // Landing dip: Source pushes the view down by the fall speed for a moment on touchdown.
    if (!wasGround && local.onGround) cam.landKick = Math.min(0.17, Math.max(cam.landKick, Math.abs(fallVy) * 0.028));
    local.lungeT = 0;
  } else {
    jumpQueued = false;
    local.crouch = (local.crouch || 0) * Math.exp(-dt * 16);
    const frenzy = now < abilities.frenzyUntil;
    stepNextbot(local, dt, dx, dz, { frenzy });
    local.yaw = cam.yaw;
  }
  local.sp = Math.hypot(local.vx, local.vz);
  // Host: keep our own player record current every frame so pickups, tags and snapshots use the
  // predicted position instead of the stale state-packet echo.
  if (state.isHost && state.hostSim) state.hostSim.handleState(statePayload());
}

function statePayload() {
  const now = nowMs();
  return {
    i: playerId, n: state.name, g: state.customImg, ch: state.charId, nb: state.nextbotId,
    x: local.x, z: local.z, y: local.y,
    r: state.role === 1 ? cam.yaw : local.yaw,
    vx: local.vx, vz: local.vz, sp: local.sp,
    a: local.onGround ? 0 : 1,
    l: state.role === 1 && (now < abilities.lungeAnimUntil || (local.lungeT || 0) > 0) ? 1 : 0,
  };
}

function feedIntervalMs() {
  // Each state broadcast is delivered to every connection, so scale the send rate to stay inside the room budget.
  const n = Math.max(1, state.peerCount | 0);
  return 1000 / clamp(260 / (n * n), 1.2, 10);
}

function feedLocalState(force = false) {
  if (!state.started) return;
  const now = nowMs();
  if (!force && now - state.lastFeedAt < feedIntervalMs()) return;
  state.lastFeedAt = now;
  const m = statePayload();
  if (state.isHost && state.hostSim) state.hostSim.handleState(m);
  else if (state.connected && net) net.sendState(m);
}

function interact() {
  if (!state.started || state.modalOpen || state.dead) return;
  // Exit locker.
  if (state.hidden >= 0) {
    const idx = state.hidden;
    const l = LOCKERS[idx];
    state.hidden = -1;
    state.lastExitLocker = idx;
    state.lastLockerReqAt = nowMs();
    state.lockerReqTarget = -1;
    if (l) {
      local.x = l.outX; local.z = l.outZ; local.yaw = l.yaw;
      local.vx = 0; local.vz = 0; local.vy = 0; local.y = groundAt(l.outX, l.outZ, l.outY ?? local.y ?? 0); local.onGround = true;
    }
    audio.sfx('locker-exit');
    if (state.isHost && state.hostSim) state.hostSim.handleLocker(playerId, -1);
    else if (net) net.sendLocker(-1);
    jumpQueued = false;
    return;
  }
  if (state.role !== 0) return;
  const idx = nearLockerPrompt();
  if (idx < 0) return;
  if (state.isHost && state.hostSim) {
    // Sync the predicted position first so the host checks our current spot, not the 10 Hz echo.
    state.hostSim.handleState(statePayload());
    if (!state.hostSim.handleLocker(playerId, idx)) {
      addToast('LOCKER UNAVAILABLE', 'red');
      audio.sfx('error');
      return;
    }
  } else {
    feedLocalState(true);
    if (net) net.sendLocker(idx);
  }
  state.hidden = idx;
  state.lastExitLocker = idx;
  state.lastLockerReqAt = nowMs();
  state.lockerReqTarget = idx;
  local.vx = 0; local.vz = 0; local.sp = 0; local.y = groundAt(local.x, local.z, local.y || 0); local.vy = 0; local.onGround = true;
  jumpQueued = false;
  audio.sfx('locker');
}

// Crowbar (F): visual swing + swish now, impact resolved a moment later in crowbarImpact().
// It never affects the host sim (Nextbots cannot be hurt) but it does dent walls and knock physics props.
function doCrowbar() {
  if (!state.started || state.modalOpen || state.dead || state.hidden >= 0 || state.resultShown) return;
  if (state.role !== 0) return;
  const now = nowMs();
  if (now < crowbarSwingUntil - 110) return;
  crowbarSwingUntil = now + 340;
  crowbarHitPending = now + 120;
  audio.sfx('crowbar-swing');
  cam.shake = Math.max(cam.shake, 0.03);
}

function panForPoint(x, z) {
  const dx = x - local.x, dz = z - local.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return 0;
  const rightX = -Math.cos(cam.yaw), rightZ = Math.sin(cam.yaw);
  return clamp(((dx * rightX + dz * rightZ) / d) * 0.9, -1, 1);
}

// Bullet-hole / crowbar dent decals: a pooled set of small textured quads.
function getDecalTexture() {
  if (decalTex) return decalTex;
  const N = 128, cx = N / 2, cy = N / 2;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  // Scorched halo.
  const gr = g.createRadialGradient(cx, cy, 4, cx, cy, 62);
  gr.addColorStop(0, 'rgba(10,8,7,0.96)');
  gr.addColorStop(0.24, 'rgba(20,16,14,0.86)');
  gr.addColorStop(0.45, 'rgba(48,40,34,0.52)');
  gr.addColorStop(0.74, 'rgba(28,22,18,0.16)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.fill();
  const rnd = (() => { let a = 0xDECA1; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
  // Chipped, bare-metal rim flecks.
  for (let i = 0; i < 30; i++) {
    const a = rnd() * Math.PI * 2, rad = 14 + rnd() * 16;
    g.fillStyle = rnd() > 0.45 ? 'rgba(196,192,184,0.88)' : 'rgba(98,94,88,0.82)';
    g.beginPath(); g.ellipse(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2 + rnd() * 4.6, 1 + rnd() * 2.2, a, 0, Math.PI * 2); g.fill();
  }
  // Radial cracks.
  g.strokeStyle = 'rgba(6,5,4,0.78)';
  for (let i = 0; i < 8; i++) {
    let a = rnd() * Math.PI * 2, r = 12;
    g.lineWidth = 1 + rnd() * 1.1;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    for (let k = 0; k < 4; k++) { a += (rnd() - 0.5) * 0.55; r += 6 + rnd() * 8; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.stroke();
  }
  // The hole itself.
  const hg = g.createRadialGradient(cx, cy, 0, cx, cy, 16);
  hg.addColorStop(0, '#000000'); hg.addColorStop(0.68, '#050505'); hg.addColorStop(1, 'rgba(10,8,7,0.55)');
  g.fillStyle = hg; g.beginPath(); g.arc(cx, cy, 15, 0, Math.PI * 2); g.fill();
  decalTex = new THREE.CanvasTexture(cv);
  decalTex.colorSpace = THREE.SRGBColorSpace;
  return decalTex;
}

function initDecalPool() {
  if (!scene || decalPool.length) return;
  const tex = getDecalTexture();
  const geo = new THREE.PlaneGeometry(0.27, 0.27);
  for (let i = 0; i < 44; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false; m.frustumCulled = false; m.renderOrder = 2;
    scene.add(m);
    decalPool.push(m);
  }
}

function clearDecals() {
  for (const d of decalPool) d.visible = false;
  decalIdx = 0;
}

function placeBulletHole(point, normal) {
  if (!decalPool.length) initDecalPool();
  if (!decalPool.length) return;
  const d = decalPool[decalIdx++ % decalPool.length];
  d.visible = true;
  d.position.set(point.x + normal.x * 0.014, point.y + normal.y * 0.014, point.z + normal.z * 0.014);
  fxV2.set(d.position.x + normal.x, d.position.y + normal.y, d.position.z + normal.z);
  d.up.set(0, 1, 0);
  if (Math.abs(normal.y) > 0.95) d.up.set(1, 0, 0);
  d.lookAt(fxV2);
  d.rotateZ(Math.random() * Math.PI * 2);
  d.scale.setScalar(0.72 + Math.random() * 0.55);
}

function crowbarImpact() {
  if (!camera || !scene) return;
  if (!state.started || state.dead || state.hidden >= 0 || state.role !== 0) return;
  const dir = camera.getWorldDirection(fxV3);
  const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z;
  const range = 2.6;
  // 1) Physics props get whacked first.
  if (physProps) {
    const hit = physProps.crowbarHit(ox, oy, oz, dir.x, dir.y, dir.z, range);
    if (hit) {
      audio.sfx('crowbar-whack', panForPoint(hit.x, hit.z));
      if (actors) actors.burst(hit.x, hit.y + 0.1, hit.z, 0xffd27a, 5, 0.55);
      cam.shake = Math.max(cam.shake, 0.05);
      return;
    }
  }
  // 2) Static arena geometry: raycast the environment meshes and stamp a bullet hole on the hit face.
  const envRoot = envRootCache || (envRootCache = scene.getObjectByName('environment'));
  if (!envRoot) return;
  if (!raycaster) raycaster = new THREE.Raycaster();
  raycaster.set(camera.position, dir);
  raycaster.near = 0.03; raycaster.far = range;
  let hits = [];
  try { hits = raycaster.intersectObjects(envRoot.children, true); } catch { hits = []; }
  for (const h of hits) {
    if (!h.face || h.distance > range) continue;
    const mat = h.object.material;
    // Skip additive glows, light pools, dust and other transparent effects.
    if (mat && mat.transparent && (mat.blending !== THREE.NormalBlending || mat.opacity < 0.55)) continue;
    if (h.object.isPoints || h.object.isSprite) continue;
    const nrm = fxV1.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    if (nrm.dot(dir) > 0) nrm.negate();
    placeBulletHole(h.point, nrm);
    audio.sfx('crowbar-clang', panForPoint(h.point.x, h.point.z));
    if (actors) actors.burst(h.point.x + nrm.x * 0.05, h.point.y + nrm.y * 0.05, h.point.z + nrm.z * 0.05, 0xffe0a0, 7, 0.42);
    cam.shake = Math.max(cam.shake, 0.055);
    return;
  }
}

function doLunge() {
  if (!state.started || state.modalOpen || state.dead || state.hidden >= 0) return;
  if (state.role !== 1) return;
  const now = nowMs();
  if (now < abilities.lungeReadyAt) return;
  abilities.lungeReadyAt = now + LUNGE_COOLDOWN * 1000;
  abilities.lungeAnimUntil = now + 450;
  const dx = Math.sin(cam.yaw), dz = Math.cos(cam.yaw);
  nextbotLunge(local, dx, dz, 9.2, getActiveMap().nextbotIce ? 3.0 : 1.95);
  local.lungeT = 0.42;
  local.yaw = cam.yaw;
  audio.sfx('lunge');
  if (actors) actors.lungeFx(local.x, local.z, cam.yaw, 0xff3b2a);
  cam.shake = Math.max(cam.shake, 0.1);
}

function doSlam() {
  if (!state.started || state.modalOpen || state.dead || state.hidden >= 0) return;
  if (state.role !== 1) return;
  const now = nowMs();
  if (now < abilities.slamReadyAt) return;
  abilities.slamReadyAt = now + SLAM_COOLDOWN * 1000;
  if (state.isHost && state.hostSim) state.hostSim.handleSlam(playerId);
  else if (net) net.sendAct('slam');
}

function doFrenzy() {
  if (!state.started || state.modalOpen || state.dead || state.hidden >= 0) return;
  if (state.role !== 1) return;
  const now = nowMs();
  if (now < abilities.frenzyReadyAt) return;
  abilities.frenzyReadyAt = now + FRENZY_COOLDOWN * 1000;
  abilities.frenzyUntil = now + FRENZY_DURATION * 1000;
  audio.sfx('frenzy');
  addToast('FRENZY  ·  SPEED SURGE', 'red');
  if (actors) actors.burst(local.x, 0.4, local.z, 0xff3b2a, 16, 0.9);
}

// ---------------------------------------------------------------------------
// Network wiring
// ---------------------------------------------------------------------------
let net = null;
let lastUiPillState = '';
let lastStatusLabel = '';

function setNetPill() {
  let st = 'connecting', text = 'CONNECTING';
  if (state.isHost) { st = 'host'; text = net && net.solo ? 'SOLO  ·  LOCAL ROOM' : `LIVE  ·  HOSTING  ·  ${state.peerCount} ONLINE`; }
  else if (state.connected) {
    st = state.hasSnap ? 'live' : 'syncing';
    text = state.hasSnap ? `LIVE  ·  ${state.peerCount} ONLINE` : 'CONNECTED  ·  SYNCING';
  } else if (state.netStatus === 'unauthorized') { st = 'error'; text = 'ROOM UNAVAILABLE'; }
  else if (state.netStatus === 'disconnected') { st = 'disconnected'; text = 'RECONNECTING…'; }
  if (st !== lastUiPillState || text !== lastStatusLabel) {
    lastUiPillState = st; lastStatusLabel = text;
    ui.netPill.dataset.state = st;
    ui.netText.textContent = text;
  }
}

function initNet() {
  net = createNet({
    playerId,
    getMeta: () => ({ name: state.name, img: state.customImg, ch: state.charId, nb: state.nextbotId }),
    getHostSnapshot: () => (state.isHost && state.hostSim ? packSnapshot(state.hostSim, playerId, net.epoch) : null),
    onStatusChange: (status) => {
      state.netStatus = status;
      if (status === 'connected') { state.connected = true; }
      else if (status === 'connecting' || status === 'disconnected' || status === 'unauthorized' || status === 'closed') {
        state.connected = false;
        if (status === 'disconnected') addToast('CONNECTION LOST  ·  RECONNECTING', 'red');
      }
      setNetPill();
    },
    onPeers: (n) => { state.peerCount = n; setNetPill(); },
    onBecomeHost: (epoch) => {
      state.isHost = true;
      state.epoch = epoch;
      // A solo (static host) room has no socket: keep state.connected false so the HUD pill stays honest.
      state.connected = !net || net.connected;
      const adoptSnap = state.hasSnap && state.snap ? state.snap : null;
      const launchMap = adoptSnap ? normalizeMapId(adoptSnap.mapId) : state.mapChoice;
      const pendingMap = state.pendingMapReq && MAP_IDS.includes(state.pendingMapReq.m) && nowMs() - state.pendingMapReq.at < 6000 ? state.pendingMapReq.m : null;
      const sim = new HostSim(launchMap);
      if (adoptSnap) sim.adopt(adoptSnap);
      if (pendingMap && sim.mapId !== pendingMap) sim.changeMap(pendingMap);
      state.pendingMapReq = null;
      const before = sim.players.get(playerId);
      const wasNew = !before;
      sim.ensurePlayer(playerId, state.name, state.customImg, state.charId, state.nextbotId);
      if (!adoptSnap && wasNew) {
        const sp = sim.players.get(playerId);
        if (sp) { local.x = sp.x; local.z = sp.z; local.y = sp.y || groundAt(sp.x, sp.z); local.vx = 0; local.vz = 0; local.onGround = true; }
      }
      state.hostSim = sim;
      state.hostAcc = 0;
      state.lastHostSnapAt = 0;
      state.lastFeedAt = -9999;
      if (state.envMapId !== sim.mapId) ensureMap(sim.mapId);
      feedLocalState(true);
      setNetPill();
      return packSnapshot(sim, playerId, epoch);
    },
    onHostStepDown: () => {
      state.isHost = false;
      state.hostSim = null;
      state.hostAcc = 0;
      state.netStatus = 'connected';
      setNetPill();
    },
    onSnapshot: (raw) => {
      const dec = unpackSnapshot(raw);
      if (!dec) return;
      state.connected = true;
      if (!state.isHost) state.epoch = dec.epoch;
      applySnapshot(dec, { fromHost: true });
      setNetPill();
    },
    onPeer: (peer) => {
      if (state.hostSim) state.hostSim.ensurePlayer(peer.id, peer.n, peer.img);
    },
    onBye: (id) => { if (state.hostSim) state.hostSim.removePlayer(id); },
    onState: (msg) => { if (state.hostSim) state.hostSim.handleState(msg); },
    onLocker: (msg) => { if (state.hostSim) state.hostSim.handleLocker(msg.i, msg.k); },
    onAct: (msg) => { if (state.hostSim && msg.a === 'slam') state.hostSim.handleSlam(msg.i); },
    onCustom: (msg) => { if (state.hostSim) state.hostSim.handleCustom(msg.i, msg.url); },
    onMap: (msg) => {
      if (!state.hostSim || !msg || !MAP_IDS.includes(msg.m)) return;
      const now = nowMs();
      if (now - state.lastHostMapAt < 800) return;
      if (state.hostSim.mapId === msg.m) return;
      state.lastHostMapAt = now;
      if (state.hostSim.changeMap(msg.m)) {
        state.lastHostSnapAt = 0;
        updateHost(now, 0);
      }
    },
  });
}

function updateHost(now, dt) {
  if (!state.isHost || !state.hostSim) return;
  if (now - state.lastFeedAt >= feedIntervalMs()) feedLocalState(true);
  state.hostAcc += Math.min(dt, 0.1);
  let steps = 0;
  while (state.hostAcc >= 1 / 30 && steps < 5) {
    state.hostSim.update(1 / 30);
    state.hostAcc -= 1 / 30;
    steps++;
  }
  if (state.hostAcc > 0.12) state.hostAcc = 0;
  if (now - state.lastHostSnapAt >= 100) {
    state.lastHostSnapAt = now;
    const raw = packSnapshot(state.hostSim, playerId, net.epoch);
    let ok = net.broadcastSnapshot(raw);
    if (!ok) {
      raw.ev = raw.ev.slice(-2);
      ok = net.broadcastSnapshot(raw);
    }
    if (!ok) raw.ev = [];
    const dec = unpackSnapshot(raw);
    if (dec) applySnapshot(dec, { fromHost: true });
  }
}

// ---------------------------------------------------------------------------
// Custom image modal
// ---------------------------------------------------------------------------
function openCustom() {
  if (!state.started || !state.engineReady) return;
  if (state.modalOpen) return;
  state.modalOpen = true;
  state.modalType = 'custom';
  keys.clear();
  ui.customModal.classList.remove('hidden');
  ui.customError.textContent = '';
  if (ui.musicError && !state.musicBusy) ui.musicError.textContent = '';
  ui.customUrl.value = state.customImg || '';
  ui.customSubmit.disabled = false;
  setText(ui.customSubmit, 'customSubmit', 'BECOME NEXTBOT');
  updateMusicUi();
  if (document.pointerLockElement === ui.canvas) { try { document.exitPointerLock(); } catch { /* ignore */ } }
  setTimeout(() => { try { ui.customUrl.focus(); ui.customUrl.select(); } catch { /* ignore */ } }, 30);
}

function closeCustom() {
  if (!state.modalOpen || state.modalType !== 'custom') return;
  state.modalOpen = false;
  state.modalType = null;
  ui.customModal.classList.add('hidden');
  try { ui.customUrl.blur(); } catch { /* ignore */ }
}

function equipCustom(url) {
  state.customImg = url || '';
  try {
    if (state.customImg) sessionStorage.setItem('aotl_custom_img', state.customImg);
    else sessionStorage.removeItem('aotl_custom_img');
  } catch { /* ignore */ }
  state.customLastSent = nowMs();
  closeCustom();
  // Host confirmation arrives as a room event, which drives the toast and sound for every client.
  if (state.isHost && state.hostSim) {
    state.hostSim.handleCustom(playerId, state.customImg);
  } else if (net) {
    net.sendCustom(state.customImg);
  }
}

function submitCustom(e) {
  if (e) e.preventDefault();
  if (state.customBusy) return;
  const raw = String(ui.customUrl.value || '').trim();
  if (!raw) {
    ui.customError.textContent = 'Paste a direct link to an image first.';
    audio.sfx('error');
    return;
  }
  if (raw.length > CUSTOM_MAX_URL) {
    ui.customError.textContent = `That link is too long (max ${CUSTOM_MAX_URL} characters).`;
    audio.sfx('error');
    return;
  }
  const clean = sanitizeImageUrl(raw);
  if (!clean) {
    ui.customError.textContent = 'Use a direct http(s) image link. Data links and other schemes are not allowed.';
    audio.sfx('error');
    return;
  }
  state.customBusy = true;
  ui.customSubmit.disabled = true;
  ui.customError.textContent = 'CHECKING IMAGE…';
  setText(ui.customSubmit, 'customSubmit', 'LOADING…');
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    state.customBusy = false;
    ui.customSubmit.disabled = false;
    setText(ui.customSubmit, 'customSubmit', 'BECOME NEXTBOT');
    if (ok) {
      ui.customError.textContent = '';
      equipCustom(clean);
    } else {
      ui.customError.textContent = net && net.solo
        ? 'Custom images need the room server. This static copy plays solo only.'
        : 'Could not load that image. Use a direct link to a PNG, JPG, WEBP, GIF or AVIF file.';
      audio.sfx('error');
    }
  };
  const img = new Image();
  const timer = setTimeout(() => finish(false), 11000);
  img.onload = () => { clearTimeout(timer); finish(true); };
  img.onerror = () => { clearTimeout(timer); finish(false); };
  img.src = `/api/image-proxy?url=${encodeURIComponent(clean)}`;
}

// ---------------------------------------------------------------------------
// Custom Spotify soundtrack (K modal): 30-second previews on the shared <audio> element
// ---------------------------------------------------------------------------
const MUSIC_STORE_KEY = 'aotl_music';
let lastMusicUiSig = '';

function cleanMusicData(data) {
  if (!data || !Array.isArray(data.tracks)) return null;
  const tracks = [];
  for (const t of data.tracks) {
    if (!t || typeof t.preview !== 'string' || !/^https?:\/\//.test(t.preview)) continue;
    tracks.push({
      title: String(t.title || 'Untitled').slice(0, 140),
      subtitle: String(t.subtitle || '').slice(0, 160),
      preview: t.preview,
    });
    if (tracks.length >= 100) break;
  }
  if (!tracks.length) return null;
  return {
    kind: ['track', 'album', 'playlist'].includes(data.kind) ? data.kind : 'track',
    id: String(data.id || '').slice(0, 40),
    title: String(data.title || 'Spotify').slice(0, 140),
    subtitle: String(data.subtitle || '').slice(0, 160),
    cover: typeof data.cover === 'string' && /^https?:\/\//.test(data.cover) ? data.cover : '',
    tracks,
  };
}

function saveCustomMusic(data) {
  try {
    if (data) sessionStorage.setItem(MUSIC_STORE_KEY, JSON.stringify(data));
    else sessionStorage.removeItem(MUSIC_STORE_KEY);
  } catch { /* ignore */ }
}

function updateMusicUi() {
  const c = audio.getCustom();
  if (!c) {
    if (ui.musicNow) ui.musicNow.classList.add('hidden');
    if (ui.musicPrev) ui.musicPrev.disabled = true;
    if (ui.musicNext) ui.musicNext.disabled = true;
    lastMusicUiSig = '';
    return;
  }
  const track = c.track || c.tracks[0];
  const sig = `${c.title}|${c.id}|${c.index}|${track.title}|${track.preview}`;
  if (sig === lastMusicUiSig) return;
  lastMusicUiSig = sig;
  if (ui.musicNow) ui.musicNow.classList.remove('hidden');
  if (ui.musicCover) {
    if (c.cover) {
      if (ui.musicCover.getAttribute('src') !== c.cover) ui.musicCover.src = c.cover;
      ui.musicCover.hidden = false;
    } else {
      ui.musicCover.hidden = true;
      ui.musicCover.removeAttribute('src');
    }
  }
  const multi = c.tracks.length > 1;
  setText(ui.musicNowTitle, 'musicNowTitle', multi ? `${c.title} · ${track.title}` : track.title);
  setText(ui.musicNowSub, 'musicNowSub', multi
    ? `PREVIEW ${c.index + 1} / ${c.tracks.length}${track.subtitle ? ' · ' + track.subtitle : ''}`
    : `${track.subtitle || c.subtitle || c.kind.toUpperCase()} · 30-SECOND SPOTIFY PREVIEW (LOOPS)`);
  if (ui.musicPrev) ui.musicPrev.disabled = !multi;
  if (ui.musicNext) ui.musicNext.disabled = !multi;
}

function applyCustomMusic(data) {
  const clean = cleanMusicData(data);
  if (!clean) return null;
  const applied = audio.setCustom(clean);
  if (applied) saveCustomMusic(clean);
  lastMusicUiSig = '';
  updateMusicUi();
  return applied;
}

function restoreStoredMusic() {
  let raw = '';
  try { raw = sessionStorage.getItem(MUSIC_STORE_KEY) || ''; } catch { /* ignore */ }
  if (raw) {
    try {
      const clean = cleanMusicData(JSON.parse(raw));
      if (clean) audio.setCustom(clean);
    } catch { /* ignore corrupt session entry */ }
  }
  lastMusicUiSig = '';
  updateMusicUi();
}

function setMusicBusy(busy) {
  state.musicBusy = busy;
  if (ui.musicLoad) ui.musicLoad.disabled = busy;
  setText(ui.musicLoad, 'musicLoad', busy ? 'LOADING…' : 'LOAD MUSIC');
}

async function submitMusic(e) {
  if (e) e.preventDefault();
  if (state.musicBusy) return;
  const raw = String(ui.musicUrl ? ui.musicUrl.value : '').trim();
  if (!raw) {
    ui.musicError.textContent = 'Paste a Spotify track, album or playlist link first.';
    audio.sfx('error');
    return;
  }
  if (raw.length > 500) {
    ui.musicError.textContent = 'That link is too long (max 500 characters).';
    audio.sfx('error');
    return;
  }
  // Unlock the shared <audio> element while the submit click gesture is still active.
  try { audio.unlock(); } catch { /* ignore */ }
  setMusicBusy(true);
  ui.musicError.textContent = 'CONTACTING SPOTIFY…';
  audio.sfx('click');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const res = await fetch(`/api/spotify?url=${encodeURIComponent(raw)}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok || !data || !data.ok) {
      // A static host answers the API path with an HTML error page, so a 404/405/501 with no JSON means "no room server".
      const noApi = !data && (res.status === 404 || res.status === 405 || res.status === 501);
      ui.musicError.textContent = noApi
        ? 'Spotify previews need the room server. This static copy plays solo only.'
        : (data && data.message) || (res.status === 404
          ? 'No playable 30-second previews were found for that Spotify link.'
          : 'Could not load that Spotify link. Try again.');
      audio.sfx('error');
      return;
    }
    const clean = cleanMusicData(data);
    if (!clean) {
      ui.musicError.textContent = 'That Spotify item has no 30-second previews.';
      audio.sfx('error');
      return;
    }
    try { audio.unlock(); } catch { /* ignore */ }
    applyCustomMusic(clean);
    ui.musicError.textContent = '';
    if (ui.musicUrl) ui.musicUrl.value = '';
    const skipped = Number(data.totalTracks) > clean.tracks.length;
    addToast(`SPOTIFY LOADED · ${clean.tracks.length} PREVIEW${clean.tracks.length === 1 ? '' : 'S'}${skipped ? ' · UNAVAILABLE TRACKS SKIPPED' : ''}`, 'gold');
    audio.sfx('power');
  } catch (err) {
    ui.musicError.textContent = err && err.name === 'AbortError'
      ? 'Spotify took too long to answer. Try again.'
      : 'Could not reach Spotify. Check your connection and try again.';
    audio.sfx('error');
  } finally {
    clearTimeout(timer);
    setMusicBusy(false);
  }
}

// ---------------------------------------------------------------------------
// Start flow
// ---------------------------------------------------------------------------
async function startGame() {
  if (state.started || state.starting) return;
  state.starting = true;
  ui.startBtn.disabled = true;
  audio.sfx('click');
  audio.unlock().then(() => { updateMuteUi(); }).catch(() => {});
  setText(ui.startPlayers, 'startPlayers', `LOADING ${getMap(state.mapChoice).name}…`);
  const tStart0 = nowMs();
  try { await enginePromise; } catch { /* handled in init */ }
  aotlTimings.startWaitMs = +(nowMs() - tStart0).toFixed(1);
  if (!state.engineReady) {
    state.starting = false;
    ui.startBtn.disabled = false;
    setText(ui.startPlayers, 'startPlayers', 'WEBGL IS REQUIRED TO ENTER THE ARENA');
    return;
  }
  // A featured arena needs Poly Haven PBR sets at build time: wait for the preload now.
  if (mapNeedsPH(state.mapChoice) && !state.phReady) {
    const mName = getMap(state.mapChoice).name;
    setText(ui.startPlayers, 'startPlayers', `LOADING ${mName} ASSETS 0%`);
    try {
      await preloadPH((done, total) => {
        setText(ui.startPlayers, 'startPlayers', `LOADING ${mName} ASSETS ${Math.round((done / Math.max(1, total)) * 100)}%`);
      });
    } catch { /* ignore */ }
    finishPHWarm();
  }
  // Chromebook-class tier: character GLBs load after START, not on the menu.
  if (lowTier && humanModelCount() === 0) {
    preloadHumanModels().then(() => { window.__AOTL.humanModels = humanModelCount(); }).catch(() => {});
  }
  const tMap0 = nowMs();
  if (state.envMapId !== state.mapChoice) {
    try { ensureMap(state.mapChoice); } catch (err) { console.warn('[map] start build failed', err); }
  }
  aotlTimings.startMapMs = +(nowMs() - tMap0).toFixed(1);
  if (menuPreviewTimer) { clearTimeout(menuPreviewTimer); menuPreviewTimer = 0; }
  state.started = true;
  state.roundStartAt = nowMs();
  ui.start.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  refreshRoleUi();
  updateMuteUi();
  if (state.engineError) console.warn(state.engineError);

  initNet();
  net.start();

  // If this tab already has a custom nextbot image, apply it as soon as we are in the room.
  if (state.customImg) {
    state.customLastSent = nowMs();
  }
  addToast('ENTERING THE ARENA', 'gold');
  aotlTimings.startMs = +(nowMs() - tStart0).toFixed(1);
  // Give the browser a beat, then move focus away from the button.
  try { ui.startBtn.blur(); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Input listeners (mouse buttons are look/capture only — never different actions)
// ---------------------------------------------------------------------------
// Unlock audio on the first menu gesture so the faint menu soundtrack bed (and UI sounds) can start.
(function armMenuAudio() {
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    audio.unlock().then(() => updateMuteUi()).catch(() => {});
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
})();

ui.startBtn.addEventListener('click', startGame);
ui.muteBtn.addEventListener('click', () => {
  audio.toggleMuted();
  updateMuteUi();
  audio.sfx('click');
});

window.addEventListener('keydown', (e) => {
  const code = e.code;
  // Typing inside a modal must never trigger game actions.
  if (state.modalOpen) {
    if (code === 'Escape') {
      e.preventDefault();
      if (state.modalType === 'custom') closeCustom();
      else if (state.modalType === 'map') closeMapModal();
    }
    return;
  }
  if (!state.started) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

  if (code === 'KeyK') { e.preventDefault(); if (!e.repeat) openCustom(); return; }
  if (code === 'KeyV') { e.preventDefault(); if (!e.repeat) openMapModal(); return; }
  if (code === 'KeyM') { if (!e.repeat) { audio.toggleMuted(); updateMuteUi(); audio.sfx('click'); } return; }
  if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();

  if (code === 'Space') { if (!e.repeat) { jumpQueued = true; jumpQueuedAt = nowMs(); } keys.add(code); return; }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    keys.add(code);
    if (!e.repeat && state.role === 1) doLunge();
    return;
  }
  if (code === 'KeyE') { if (!e.repeat) interact(); return; }
  if (code === 'KeyF') { if (!e.repeat) { if (state.role === 1) doSlam(); else doCrowbar(); } return; }
  if (code === 'KeyQ') { if (!e.repeat) doFrenzy(); return; }
  if (code === 'KeyC') { keys.add(code); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code)) {
    keys.add(code);
  }
});

window.addEventListener('keyup', (e) => { keys.delete(e.code); });
window.addEventListener('blur', () => {
  keys.clear(); state.dragLook = false; cam.dragging = false;
});

// Touchpad / mouse camera. Left button captures pointer lock or drags to look.
// Right and middle buttons intentionally do nothing different.
ui.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
ui.canvas.addEventListener('auxclick', (e) => e.preventDefault());
// In-game, no mouse button does anything special: right/middle are swallowed, and browser nav clicks are blocked.
window.addEventListener('contextmenu', (e) => { if (state.started && !state.modalOpen) e.preventDefault(); });
window.addEventListener('auxclick', (e) => { if (state.started && !state.modalOpen) e.preventDefault(); });
window.addEventListener('mousedown', (e) => { if (state.started && !state.modalOpen && e.button !== 0) e.preventDefault(); });
ui.canvas.addEventListener('mousedown', (e) => {
  if (!state.started || state.modalOpen) return;
  if (e.button !== 0) { e.preventDefault(); return; }
  // Left click also swings the crowbar (F still works).
  if (state.role === 0 && !state.dead && state.hidden < 0) doCrowbar();
  cam.dragging = true;
  cam.lastX = e.clientX; cam.lastY = e.clientY;
  if (document.pointerLockElement !== ui.canvas && ui.canvas.requestPointerLock) {
    try {
      const p = ui.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch { /* drag-to-look still works */ }
  }
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) cam.dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (!state.started || state.modalOpen) return;
  let dx = 0, dy = 0;
  if (document.pointerLockElement === ui.canvas) {
    dx = e.movementX || 0; dy = e.movementY || 0;
  } else if (cam.dragging) {
    dx = e.clientX - cam.lastX; dy = e.clientY - cam.lastY;
    cam.lastX = e.clientX; cam.lastY = e.clientY;
  } else return;
  const sens = (document.pointerLockElement === ui.canvas ? 0.0023 : 0.0048) * 0.84;
  cam.yaw -= dx * sens;
  cam.fpPitch = clamp(cam.fpPitch - dy * sens, -1.05, 1.05);
});
document.addEventListener('pointerlockchange', () => { cam.locked = document.pointerLockElement === ui.canvas; });
window.addEventListener('wheel', (e) => { if (state.started && !state.modalOpen) e.preventDefault(); }, { passive: false });

// Custom modal controls
ui.customForm.addEventListener('submit', submitCustom);
ui.customClose.addEventListener('click', () => { audio.sfx('click'); closeCustom(); });
ui.customClear.addEventListener('click', () => {
  audio.sfx('click');
  ui.customUrl.value = '';
  ui.customError.textContent = '';
  equipCustom('');
});
ui.customModal.addEventListener('mousedown', (e) => { if (e.target === ui.customModal) closeCustom(); });

// Spotify controls
if (ui.musicForm) ui.musicForm.addEventListener('submit', submitMusic);
if (ui.musicPrev) ui.musicPrev.addEventListener('click', () => { audio.unlock().catch(() => {}); audio.prevCustom(); updateMusicUi(); audio.sfx('click'); });
if (ui.musicNext) ui.musicNext.addEventListener('click', () => { audio.unlock().catch(() => {}); audio.nextCustom(); updateMusicUi(); audio.sfx('click'); });
if (ui.musicClear) ui.musicClear.addEventListener('click', () => {
  audio.clearCustom();
  saveCustomMusic(null);
  lastMusicUiSig = '';
  updateMusicUi();
  if (ui.musicError) ui.musicError.textContent = '';
  audio.sfx('click');
  addToast('CUSTOM SOUNDTRACK STOPPED', 'blue');
});

// Arena modal controls
if (ui.mapBtn) ui.mapBtn.addEventListener('click', () => { audio.sfx('click'); openMapModal(); });
if (ui.mapClose) ui.mapClose.addEventListener('click', () => { audio.sfx('click'); closeMapModal(); });
if (ui.mapModal) ui.mapModal.addEventListener('mousedown', (e) => { if (e.target === ui.mapModal) closeMapModal(); });

window.addEventListener('pagehide', () => {
  if (net) net.stop();
});

// ---------------------------------------------------------------------------
// HUD update
// ---------------------------------------------------------------------------
let lastHudAt = 0, lastMiniAt = 0;
function updateHud(now) {
  if (now - lastHudAt < 90) return;
  lastHudAt = now;
  const playing = state.phase === 'playing';
  const collected = Math.min(ORBS_TO_WIN, state.collected || 0);
  setText(ui.orbCount, 'orbCount', pad2(collected));
  setText(ui.orbGoal, 'orbGoal', `/${ORBS_TO_WIN}`);
  const fill = `${clamp((collected / ORBS_TO_WIN) * 100, 0, 100)}%`;
  if (hudCache.orbFill !== fill) { hudCache.orbFill = fill; ui.orbFill.style.width = fill; }
  setText(ui.roundLabel, 'roundLabel', state.round > 0 ? `ROUND ${pad2(state.round)}` : 'ROUND --');
  const elapsed = playing && state.hasSnap ? (now - state.roundStartAt) / 1000 : (state.phase === 'ended' ? Math.max(0, state.roundStartAt ? 0 : 0) : 0);
  if (playing) setText(ui.timer, 'timer', formatTime(elapsed));
  setText(ui.wins, 'wins', `HUMANS ${state.wins.humans}  ·  NEXTBOTS ${state.wins.nextbots}`);

  // Self status card.
  setText(ui.playerName, 'playerName', state.name);
  let status = 'IN THE OPEN';
  if (state.dead) status = 'DEAD · RESPAWNING AS NEXTBOT';
  else if (state.hidden >= 0) status = 'HIDDEN IN LOCKER';
  else if (state.role === 1) status = now < abilities.frenzyUntil ? 'FRENZY ACTIVE' : 'HUNTING HUMANS';
  else if (state.buffs.slow > 0) status = 'SLOWED';
  else if (state.buffs.surge > 0) status = 'SURGING';
  else if (state.buffs.shield > 0) status = 'AEGIS ACTIVE';
  else if (!state.hasSnap) status = 'ENTERING THE ROOM';
  setText(ui.playerStatus, 'playerStatus', status);

  // Buff chips.
  let buffHtml = '';
  if (state.role === 0) {
    if (state.buffs.surge > 0) buffHtml += `<span class="buff gold">SURGE ${Math.ceil(state.buffs.surge)}s</span>`;
    if (state.buffs.shield > 0) buffHtml += `<span class="buff">AEGIS ${Math.ceil(state.buffs.shield)}s</span>`;
    if (state.buffs.slow > 0) buffHtml += `<span class="buff red">SLOWED ${Math.ceil(state.buffs.slow)}s</span>`;
  } else {
    if (now < abilities.frenzyUntil) buffHtml += `<span class="buff red">FRENZY ${Math.ceil((abilities.frenzyUntil - now) / 1000)}s</span>`;
    if (state.customImg) buffHtml += `<span class="buff">CUSTOM FORM</span>`;
  }
  if (hudCache.buffHtml !== buffHtml) { hudCache.buffHtml = buffHtml; ui.buffList.innerHTML = buffHtml; }

  // Forced Nextbot roster maps (MUNCI WOODS): every Nextbot form is ANGRY MUNCI.
  if (state.role === 1) {
    const forced = getActiveMap().nextbotRoster;
    if (forced && forced.length && state.nextbotId !== forced[0]) {
      state.nextbotId = sanitizeNextbotId(forced[0]);
      syncSelectionUi();
    }
  }

  // On-screen speed meter (m/s and km/h). No cap: bhop chains read their real speed.
  const spdNow = Math.max(0, +local.sp || 0);
  setText(ui.ghSpeed, 'ghSpeed', spdNow.toFixed(1));
  setText(ui.ghSpeedKmh, 'ghSpeedKmh', `${Math.round(spdNow * 3.6)} KM/H`);
  setText(ui.ghSpeedState, 'ghSpeedState', state.role === 1 ? 'NEXTBOT' : (!local.onGround ? 'AIR · BHOP' : (spdNow > 8.6 ? 'RUNNING' : 'GROUND')));

  // GMod-style bottom HUD: vitals (health/armor + character) and weapon panel.
  const myChar = characterById(state.charId);
  const myNb = nextbotById(state.nextbotId);
  setText(ui.ghHealth, 'ghHealth', state.dead ? '0' : '100');
  const hpW = state.dead ? '0%' : '100%';
  if (hudCache.ghHp !== hpW) { hudCache.ghHp = hpW; if (ui.ghHealthFill) ui.ghHealthFill.style.width = hpW; }
  setText(ui.ghArmor, 'ghArmor', state.buffs.shield > 0 ? '100' : '0');
  if (state.role === 1) {
    setText(ui.ghChar, 'ghCharNow', `NEXTBOT // ${myNb.name}`);
    setText(ui.ghWeaponTag, 'ghWeaponTag', 'NEXTBOT // FORM');
    setText(ui.ghWeaponName, 'ghWeaponName', myNb.name);
    setText(ui.ghAmmo, 'ghAmmo', '∞');
    setText(ui.ghWeaponNote, 'ghWeaponNote', 'SHIFT LUNGE · F SLAM · Q FRENZY');
  } else {
    setText(ui.ghChar, 'ghCharNow', myChar.name);
    setText(ui.ghWeaponTag, 'ghWeaponTag', 'WEAPON // MELEE');
    setText(ui.ghWeaponName, 'ghWeaponName', 'CROWBAR');
    setText(ui.ghAmmo, 'ghAmmo', '—');
    setText(ui.ghWeaponNote, 'ghWeaponNote', 'USELESS · F / CLICK TO SWING');
  }

  // Locker overlay + interact prompt.
  const hiddenNow = state.hidden >= 0;
  if (hudCache.hiddenOverlay !== hiddenNow) {
    hudCache.hiddenOverlay = hiddenNow;
    setClass(ui.lockerOverlay, 'hidden', !hiddenNow);
  }
  const promptIdx = nearLockerPrompt();
  const showPrompt = promptIdx >= 0 && !state.resultShown && !state.dead;
  if (hudCache.promptIdx !== promptIdx) {
    hudCache.promptIdx = promptIdx;
    setClass(ui.interact, 'hidden', !showPrompt);
    if (showPrompt) {
      const l = LOCKERS[promptIdx];
      const roomName = (getActiveMap().rooms.find((r) => r.id === l.room)?.name) || l.room.toUpperCase();
      const span = ui.interact.querySelector('span');
      if (span) span.textContent = `ENTER LOCKER ${l.id + 1} · ${roomName}`;
    }
  }

  // Ability cooldowns.
  if (state.role === 1) {
    const setCd = (el, readyAt) => {
      if (!el) return;
      const total = readyAt === abilities.lungeReadyAt ? LUNGE_COOLDOWN * 1000
        : readyAt === abilities.slamReadyAt ? SLAM_COOLDOWN * 1000 : FRENZY_COOLDOWN * 1000;
      const remain = Math.max(0, readyAt - now);
      const ratio = clamp(remain / total, 0, 1);
      const cd = el.querySelector('.ability-cd');
      if (cd) cd.style.transform = `scaleY(${ratio.toFixed(3)})`;
      el.dataset.ready = remain <= 0 ? '1' : '0';
    };
    setCd(ui.abilityLunge, abilities.lungeReadyAt);
    setCd(ui.abilitySlam, abilities.slamReadyAt);
    setCd(ui.abilityFrenzy, abilities.frenzyReadyAt);
  }

  // Result countdown.
  if (state.resultShown && state.snap) {
    const remain = Math.max(0, (state.snap.endedIn || 0) - (now - state.snapAt) / 1000);
    setText(ui.resultNext, 'resultNext', `NEXT ROUND IN ${pad2(Math.ceil(remain))}`);
  }

  // Minimap room label.
  if (state.hasSnap) setText(ui.minimapRoom, 'minimapRoom', state.bigArena ? 'NO NAVMAP' : roomAt(local.x, local.z).name);
  setNetPill();
}

function updateMusicHud(now) {
  if (!hudCache.musicAt || now - hudCache.musicAt > 180) {
    hudCache.musicAt = now;
    // The OG song.mp3 belongs ONLY to KANYE: find his position (or our own KANYE form).
    let songDist = Infinity;
    let songPan = 0;
    let songSelf = false;
    if (state.started) {
      const rightX = -Math.cos(cam.yaw), rightZ = Math.sin(cam.yaw);
      for (const p of state.snap ? state.snap.players : []) {
        if (p.kind !== 1 || p.hidden >= 0 || p.dead) continue;
        const dx = p.x - local.x, dz = p.z - local.z;
        const d = Math.hypot(dx, dz);
        if ((p.nb || '') === 'kanye') {
          if (p.id === playerId) { songSelf = true; songDist = 0; songPan = 0; }
          else if (!songSelf && d < songDist) {
            songDist = d;
            songPan = d > 0.01 ? clamp(((dx * rightX + dz * rightZ) / d) * 0.88, -1, 1) : 0;
          }
        }
      }
    }
    // Positional Nextbot voices: every Nextbot within earshot (34 m) calls out from its own direction,
    // panned left/right relative to where the camera is facing. Your own Nextbot voice plays centred.
    // KANYE is skipped here: the soundtrack channel is his voice.
    if (state.started && !state.resultShown) {
      const rightX = -Math.cos(cam.yaw), rightZ = Math.sin(cam.yaw);
      const list = [];
      for (const p of state.snap ? state.snap.players : []) {
        if (p.kind !== 1 || p.hidden >= 0 || p.dead) continue;
        if ((p.nb || '') === 'kanye') continue;
        const dx = p.x - local.x, dz = p.z - local.z;
        const d = Math.hypot(dx, dz);
        if (p.id === playerId) { list.push({ p, d: 0, self: true, pan: 0 }); continue; }
        if (d > 34) continue;
        const pan = d > 0.01 ? clamp(((dx * rightX + dz * rightZ) / d) * 0.88, -1, 1) : 0;
        list.push({ p, d, self: false, pan });
      }
      list.sort((a, b) => a.d - b.d);
      const maxVoices = 4;
      let spoken = 0;
      for (const it of list) {
        if (spoken >= maxVoices) break;
        const prox = it.self ? 0.82 : clamp(1 - it.d / 34, 0, 1) ** 1.05;
        if (prox <= 0.03) continue;
        audio.nextbotVoice(it.p.nb || DEFAULT_NEXTBOT_ID, prox, it.self ? 0 : it.pan * 0.92, it.self ? 'self' : it.p.id);
        spoken++;
      }
    }
    audio.setScene({
      active: state.started,
      kind: state.role,
      phase: state.phase === 'ended' ? 'ended' : 'playing',
      songDist, songPan, songSelf,
    });
    const lvl = audio.getLevel();
    if (ui.musicLabel.dataset.level !== lvl) ui.musicLabel.dataset.level = lvl;
    const label = `SOUNDTRACK // ${audio.getMusicLabel()}`;
    if (ui.musicText && ui.musicText.textContent !== label) ui.musicText.textContent = label;
  }
  if (ui.customModal && !ui.customModal.classList.contains('hidden')) updateMusicUi();
}

function drawMinimapNow(now) {
  if (!minimap || !state.started || !arenaHasNavmap(getActiveMap())) return;
  if (now - lastMiniAt < 50) return;
  lastMiniAt = now;
  const entities = [];
  for (const r of remotes.values()) {
    entities.push({ id: r.id, x: r.curX, z: r.curZ, kind: r.kind, hiddenLocker: r.hidden, isSelf: false });
  }
  minimap.draw({
    self: { id: playerId, x: local.x, z: local.z, yaw: state.role === 1 ? cam.yaw : local.yaw, kind: state.role },
    entities,
    orbs: state.orbs || [],
    pups: state.pups || [],
  });
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastFrame = nowMs();
let menuCleared = false;
function frame() {
  requestAnimationFrame(frame);
  const now = nowMs();
  if (!state.engineReady) { lastFrame = now; return; }
  if (lowTier) {
    if (!state.started) {
      // Chromebook-class tier: the start screen is DOM only; clear the canvas once instead of
      // rendering a full arena behind the menu.
      if (!menuCleared) {
        menuCleared = true;
        try { renderer.setRenderTarget(null); renderer.setClearColor(0x06080c, 1); renderer.clear(); } catch { /* ignore */ }
      }
      if (!window.__AOTL.ready) window.__AOTL.ready = true;
      lastFrame = now;
      return;
    }
    // Cap gameplay at about 30 fps so weak CPUs and GPUs stay responsive and cool.
    if (now - lastFrame < 30) return;
  }
  if (glLost) { lastFrame = now; return; }
  const rawDt = (now - lastFrame) / 1000;
  lastFrame = now;
  const dt = clamp(rawDt, 0.001, 0.05);
  const time = now / 1000;

  if (state.started) {
    updateLocal(dt, now);
    updateDeathOverlay(now);
    if (state.isHost) updateHost(now, dt);
    else feedLocalState(false);

    // Pickups/other snapshot events are processed in applySnapshot; keep audio music state fresh.
    updateMusicHud(now);
    updateRemotes(dt, now);
    updateCamera(dt, now);
    if (crowbarHitPending && now >= crowbarHitPending) { crowbarHitPending = 0; crowbarImpact(); }

    // Physics props: Nextbots running through them punt them away.
    if (physProps) {
      const movers = [];
      for (const p of state.snap ? state.snap.players : []) {
        if (p.kind !== 1 || p.hidden >= 0 || p.dead) continue;
        movers.push({ x: p.x, z: p.z, r: 0.64, speed: Math.hypot(p.vx || 0, p.vz || 0), vx: p.vx || 0, vz: p.vz || 0, isNextbot: true });
      }
      physProps.update(dt, movers);
    }

    const entities = buildEntities(now);
    actors.syncOrbs(state.orbs || []);
    actors.syncPowerups(state.pups || []);
    actors.syncEntities(entities, playerId, camera, dt);
    drawMinimapNow(now);
    updateHud(now);
  } else {
    updateMusicHud(now);
    updateCamera(dt, now);
    if (crowbarHitPending) crowbarHitPending = 0;
    if (physProps) physProps.update(dt, null);
    actors.syncOrbs([]);
    actors.syncPowerups([]);
    actors.syncEntities([], playerId, camera, dt);
  }

  env.update(dt, time);
  actors.update(dt, time);
  if (filmPass) filmPass.uniforms.time.value = time;
  renderer.info.autoReset = false;
  renderer.info.reset();
  const _t0 = performance.now();
  // Once bloom and film are disabled (quality level 2+), skip the whole post-processing chain
  // and render straight to the canvas: no intermediate render targets or shader passes.
  const directRender = !!(bloom && !bloom.enabled && filmPass && !filmPass.enabled);
  if (directRender) {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  } else {
    composer.render();
  }
  window.__AOTL.gfx = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ms: +(performance.now() - _t0).toFixed(1), programs: renderer.info.programs.length, direct: directRender };

  // Adaptive quality: step rendering cost down when frames run slow. Measured on the menu
  // and in play so a weak GPU is caught early, before it overheats or crashes the tab.
  if (rawDt <= 0.6) { perfAccum += rawDt; perfFrames++; } else { perfAccum = 0; perfFrames = 0; }
  if (perfFrames >= 20 && perfAccum >= 1.0) {
    const avg = perfAccum / perfFrames;
    perfAccum = 0; perfFrames = 0;
    if (qualityLevel < 3) {
      let target = qualityLevel;
      if (avg > 0.075) target = 3;                                  // under ~13 fps: cheapest level now
      else if (avg > 0.040) target = Math.max(2, qualityLevel + 1); // under ~25 fps: drop post-processing
      else if (avg > 0.026) target = qualityLevel + 1;              // under ~38 fps: one step down
      if (target > qualityLevel) applyLiteLevel(Math.min(3, target));
    }
  }
  if (!bootPerf.done && state.engineReady) {
    bootPerf.n++;
    // Skip the first frames (shader compile + first upload) so they do not skew the average.
    if (bootPerf.n > 4) { bootPerf.sum += rawDt; bootPerf.count = (bootPerf.count || 0) + 1; }
    if ((bootPerf.count || 0) >= 24) {
      bootPerf.done = true;
      const avg = bootPerf.sum / bootPerf.count;
      window.__AOTL.bootAvgMs = +(avg * 1000).toFixed(1);
      if (avg > 0.034 && !window.__AOTL.forcePOM) {
        window.__AOTL.autoLite = true;
        applyLiteLevel(1);
        if (avg > 0.06) applyLiteLevel(2);
        if (avg > 0.14) applyLiteLevel(3);
      }
    }
  }
  if (renderer) window.__AOTL.debug = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs.length, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, decals: decalPool.filter((d) => d.visible).length, props: physProps ? physProps.debugInfo() : null });
  if (renderer) window.__AOTL.bench = (n = 5, mode = 'composer') => {
    const gl = renderer.getContext();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { if (mode === 'plain') { renderer.setRenderTarget(null); renderer.render(scene, camera); } else { composer.render(); } }
    gl.finish();
    return { ms: +((performance.now() - t0) / n).toFixed(1), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, size: [renderer.domElement.width, renderer.domElement.height] };
  };
  window.__AOTL.ready = true;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
setText(ui.playerName, 'playerName', state.name);
setText(ui.playerColor, 'playerColor', '');
if (ui.playerColor) { const c0 = characterById(state.charId); ui.playerColor.style.background = hexCss(c0.pal.jacket); }
(function initPlayerColor() {
  let h = 0;
  for (let i = 0; i < playerId.length; i++) h = (h * 31 + playerId.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  if (ui.playerColor) ui.playerColor.style.background = `hsl(${hue} 82% 62%)`;
})();
if (ui.orbGoal) ui.orbGoal.textContent = `/${ORBS_TO_WIN}`;
updateMuteUi();
restoreStoredMusic();
initSelectionUi();
initMapPickers();
initEngine();
requestAnimationFrame(frame);
