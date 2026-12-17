// Dynamic actors, orb/powerup visuals and pooled FX for ALL OF THE LIGHTS — RUSH.
// Owned by the actor layer: no DOM ids, no network, no input handling.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { nextbotById } from './nextbots.js';
import { characterById, CHARACTER_IDS } from './characters.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { resolveCircle, getActiveMap } from './map.js';
import { disableCastShadow } from './gmodLook.js';

const TAU = Math.PI * 2;
// Multi-level floor support: the active map can expose floorAt(x, z[, refY]) (GM MALLPARKING ramps,
// upper decks and lower levels). Flat maps fall back to y = 0. Entities keep their own y when it is
// already a world height (>= floor), otherwise their y is treated as jump height above the floor.
function floorAtXZ(x, z, refY) {
  try {
    const m = getActiveMap && getActiveMap();
    if (m) {
      const fn = m.floorAt || m.floorYAt || m.groundAt || m.floorHeightAt;
      if (typeof fn === 'function') {
        const y = fn.call(m, x, z, refY);
        if (Number.isFinite(y)) return y;
      }
    }
  } catch { /* ignore: flat fallback */ }
  return 0;
}
// Last synced actor feet heights: lets a death ragdoll spawn on the storey of the actor that
// died when the caller does not pass y (multi-level maps like GM MALLPARKING). Entries stay valid
// for a short grace period after the actor leaves the entity list so a death processed one frame
// after the entity was removed still finds the right storey.
const recentActorY = new Map();
const ACTOR_Y_GRACE = 1.6;
let actorClock = 0; // last actor-layer time, stamped on recentActorY entries
function nearestActorY(x, z) {
  let best = 0, bd = 2.5;
  for (const a of recentActorY.values()) {
    if (actorClock - a.t > ACTOR_Y_GRACE) continue;
    const d = Math.hypot(a.x - x, a.z - z);
    if (d < bd) { bd = d; best = a.y || 0; }
  }
  return best;
}
// Floor height for pooled FX: an explicit y wins, otherwise the storey of the actor standing at
// (x, z) on a multi-level map (slam/lunge FX are emitted at the actor's feet), then the map floor.
function floorForFx(x, z, y) {
  if (Number.isFinite(+y)) return +y;
  const near = nearestActorY(x, z);
  if (near) return near;
  return floorAtXZ(x, z, 0);
}
const DEFAULT_URL = './assets/nextbots/obunga.webp';
const MAX_PARTICLES = 720;
const MAX_RINGS = 12;
const MAX_STREAKS = 28;

// CC0 rigged humans (Grab3D, CC0 1.0) with walk and run clips.
const humanTemplates = new Map();
const HUMAN_MODEL_FILES = { man: 'man.glb', woman: 'woman.glb', businessman: 'businessman.glb' };
export async function preloadHumanModels() {
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(HUMAN_MODEL_FILES).map(([key, file]) => new Promise((resolve) => {
    const url = new URL(`./characters/${file}`, document.baseURI).href;
    loader.load(url, (gltf) => { humanTemplates.set(key, gltf); resolve(); }, undefined, (err) => { console.warn('[human] load failed', key, err && (err.message || err.type || err)); resolve(); });
  })));
}
export function humanModelCount() { return humanTemplates.size; }
function pickHumanModel(charId) {
  if (charId === 'alyx' || charId === 'mossman') return 'woman';
  if (['breen', 'gman', 'metrocop', 'combine', 'elite', 'magnusson', 'odessa'].includes(charId)) return 'businessman';
  return 'man';
}

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function num(v, fallback = 0) { return typeof v === 'number' && Number.isFinite(v) ? v : fallback; }

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.07)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const blobs = [[64, 64, 52], [44, 52, 34], [86, 58, 30], [58, 86, 34], [88, 86, 26]];
  for (const [x, y, r] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBlobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

function makeNameplate(name, kind) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 104;
  const ctx = c.getContext('2d');
  const label = String(name || 'GUEST').slice(0, 16).toUpperCase();
  ctx.clearRect(0, 0, 512, 104);
  ctx.font = '700 46px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  const tw = Math.min(430, ctx.measureText(label).width + 76);
  const x0 = (512 - tw) / 2;
  const accent = kind === 1 ? '#ff4438' : '#ffe5bb';
  // pill background
  ctx.beginPath();
  const r = 22;
  const y0 = 16, h = 70;
  ctx.moveTo(x0 + r, y0);
  ctx.lineTo(x0 + tw - r, y0);
  ctx.quadraticCurveTo(x0 + tw, y0, x0 + tw, y0 + r);
  ctx.lineTo(x0 + tw, y0 + h - r);
  ctx.quadraticCurveTo(x0 + tw, y0 + h, x0 + tw - r, y0 + h);
  ctx.lineTo(x0 + r, y0 + h);
  ctx.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  ctx.lineTo(x0, y0 + r);
  ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
  ctx.closePath();
  ctx.fillStyle = kind === 1 ? 'rgba(34,6,6,0.82)' : 'rgba(8,10,14,0.74)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = kind === 1 ? 'rgba(255,70,56,0.9)' : 'rgba(255,255,255,0.28)';
  ctx.stroke();
  // accent tick
  ctx.fillStyle = accent;
  ctx.fillRect(x0 + 20, y0 + 22, 6, 28);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = kind === 1 ? '#ffe2d8' : '#f6f2e8';
  ctx.fillText(label, 256 + 6, y0 + h / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export function createActors(scene) {
  const root = new THREE.Group();
  root.name = 'actors';
  scene.add(root);

  // Nothing the actors layer adds may cast into the map shadow map: it is baked once per map
  // build (applyGmodRenderer sets shadowMap.autoUpdate = false, see gmodLook.js), so a casting
  // mesh added or moved after a bake would leave a frozen ghost shadow behind on the next bake
  // (mid-game map switch, late GLB load). Humans and Nextbots still show where they stand with
  // their ground blob shadows. Every add goes through addDynamic(), which strips casting from
  // the whole subtree (procedural rig, rigged GLB model, billboards, orbs, powerups, pooled FX).
  function addDynamic(node) {
    disableCastShadow(node);
    root.add(node);
  }

  const glowTex = makeGlowTexture();
  const smokeTex = makeSmokeTexture();
  const blobTex = makeBlobTexture();

  const blobGeo = new THREE.PlaneGeometry(1, 1);
  function makeBlob(w, d, opacity = 0.48) {
    const m = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({
      map: blobTex, transparent: true, opacity, depthWrite: false, toneMapped: false,
    }));
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, d, 1);
    m.renderOrder = 1;
    return m;
  }
  function makeHalo(color, opacity = 0.8, tex = glowTex) {
    const mat = new THREE.SpriteMaterial({
      map: tex, color, transparent: true, opacity, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const s = new THREE.Sprite(mat);
    return s;
  }

  // ==========================================================================
  // ORBS
  // ==========================================================================
  const orbGeo = {
    core: new THREE.IcosahedronGeometry(0.25, 0),
    coreInner: new THREE.IcosahedronGeometry(0.12, 0),
    ringA: new THREE.TorusGeometry(0.46, 0.014, 6, 44),
    ringB: new THREE.TorusGeometry(0.58, 0.009, 5, 44),
    spark: new THREE.OctahedronGeometry(0.045, 0),
    ground: new THREE.RingGeometry(0.56, 0.74, 40, 1),
  };
  orbGeo.ground.rotateX(-Math.PI / 2);
  const orbMat = {
    core: new THREE.MeshStandardMaterial({
      color: 0x3a2200, emissive: new THREE.Color(3.2, 2.05, 0.55), emissiveIntensity: 1.0,
      metalness: 0.65, roughness: 0.18, toneMapped: false,
    }),
    inner: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 2.7, 1.2), toneMapped: false }),
    ring: new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.5, 1.7, 0.5), transparent: true, opacity: 0.82,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }),
    spark: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.2, 0.9), toneMapped: false }),
    ground: new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 0.95, 0.28), transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }),
  };
  const orbHaloMat = () => new THREE.SpriteMaterial({
    map: glowTex, color: 0xffc24a, transparent: true, opacity: 0.75, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });

  const orbs = new Map();
  const orbSeen = new Set();
  function createOrb(id) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(orbGeo.core, orbMat.core);
    const inner = new THREE.Mesh(orbGeo.coreInner, orbMat.inner);
    const ringA = new THREE.Mesh(orbGeo.ringA, orbMat.ring);
    const ringB = new THREE.Mesh(orbGeo.ringB, orbMat.ring);
    const ringC = new THREE.Mesh(orbGeo.ringA, orbMat.ring);
    ringB.rotation.x = Math.PI / 2;
    ringC.scale.setScalar(0.72);
    ringC.rotation.y = Math.PI / 2;
    const halo = new THREE.Sprite(orbHaloMat());
    halo.scale.set(2.2, 2.2, 1);
    const halo2 = new THREE.Sprite(orbHaloMat());
    halo2.scale.set(3.8, 3.8, 1);
    halo2.material.opacity = 0.28;
    const ground = new THREE.Mesh(orbGeo.ground, orbMat.ground);
    ground.position.y = -1.03;
    const sparks = [];
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(orbGeo.spark, orbMat.spark);
      sparks.push(sp);
      g.add(sp);
    }
    g.add(core, inner, ringA, ringB, ringC, halo, halo2, ground);
    g.position.y = 1.05;
    g.userData = { id, core, inner, ringA, ringB, ringC, halo, halo2, sparks, ground, phase: (hashStr(String(id)) % 1000) / 1000 * TAU };
    addDynamic(g);
    orbs.set(id, g);
  }

  function syncOrbs(list) {
    orbSeen.clear();
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (!o || o.id == null) continue;
        orbSeen.add(o.id);
        let g = orbs.get(o.id);
        if (!g) { createOrb(o.id); g = orbs.get(o.id); }
        const ox = num(o.x), oz = num(o.z);
        g.position.x = ox;
        g.position.z = oz;
        g.userData.baseY = Number.isFinite(o.y) ? o.y : floorAtXZ(ox, oz, 0);
      }
    }
    for (const [id, g] of orbs) {
      if (!orbSeen.has(id)) { root.remove(g); orbs.delete(id); }
    }
  }

  function updateOrbs(dt, time) {
    for (const g of orbs.values()) {
      const d = g.userData;
      const t = time + d.phase;
      const orbY = 1.08 + Math.sin(t * 2.1) * 0.1;
      g.position.y = (d.baseY || 0) + orbY;
      d.core.rotation.y += dt * 1.35;
      d.core.rotation.x += dt * 0.7;
      d.inner.rotation.y -= dt * 2.2;
      d.ringA.rotation.x = t * 0.85;
      d.ringA.rotation.y = t * 0.5;
      d.ringB.rotation.z = t * 0.65;
      d.ringB.rotation.y = t * 0.9;
      d.ringC.rotation.x = -t * 0.7;
      d.ringC.rotation.z = t * 0.55;
      const pulse = 1 + Math.sin(t * 3.1) * 0.07;
      d.halo.scale.set(2.15 * pulse, 2.15 * pulse, 1);
      d.halo2.scale.set(3.9 * pulse, 3.9 * pulse, 1);
      d.halo.material.opacity = 0.66 + Math.sin(t * 3.1) * 0.12;
      d.ground.position.y = 0.035 - orbY;
      d.ground.rotation.y = t * 0.35;
      for (let i = 0; i < d.sparks.length; i++) {
        const a = t * (1.2 + i * 0.17) + i * 1.9;
        const rad = 0.62 + Math.sin(t * 2.3 + i) * 0.12;
        d.sparks[i].position.set(Math.cos(a) * rad, Math.sin(a * 1.35 + i) * 0.36, Math.sin(a) * rad);
        d.sparks[i].rotation.y += dt * 3;
      }
    }
  }

  // ==========================================================================
  // POWERUPS
  // ==========================================================================
  const pupGeo = {
    crystalSurge: new THREE.OctahedronGeometry(0.3, 0),
    crystalAegis: new THREE.DodecahedronGeometry(0.28, 0),
    ring: new THREE.TorusGeometry(0.44, 0.015, 6, 40),
    ringOuter: new THREE.TorusGeometry(0.6, 0.008, 5, 40),
    shard: new THREE.TetrahedronGeometry(0.075, 0),
    ground: new THREE.RingGeometry(0.5, 0.7, 36, 1),
  };
  pupGeo.ground.rotateX(-Math.PI / 2);
  const pupMat = {
    core: new THREE.MeshStandardMaterial({
      color: 0x063048, emissive: new THREE.Color(0.25, 1.7, 3.2), emissiveIntensity: 1.0,
      metalness: 0.55, roughness: 0.16, toneMapped: false, flatShading: true,
    }),
    ring: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 1.8, 3.0), transparent: true, opacity: 0.82,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }),
    shard: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.0, 3.3), toneMapped: false }),
    ground: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.18, 1.0, 1.8), transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }),
  };
  const pups = new Map();
  const pupSeen = new Set();
  function createPup(id, type) {
    const g = new THREE.Group();
    const isSurge = type === 'surge';
    const core = new THREE.Mesh(isSurge ? pupGeo.crystalSurge : pupGeo.crystalAegis, pupMat.core);
    if (isSurge) core.scale.set(0.95, 1.45, 0.95);
    const ringA = new THREE.Mesh(pupGeo.ring, pupMat.ring);
    const ringB = new THREE.Mesh(pupGeo.ring, pupMat.ring);
    ringB.rotation.x = Math.PI / 2;
    const ringC = new THREE.Mesh(pupGeo.ringOuter, pupMat.ring);
    ringC.rotation.z = Math.PI / 2;
    if (!isSurge) { ringA.rotation.x = Math.PI / 3; ringB.rotation.y = Math.PI / 3; }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0x48c8ff, transparent: true, opacity: 0.68, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    halo.scale.set(2.1, 2.1, 1);
    const halo2 = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0x1b70ff, transparent: true, opacity: 0.3, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    halo2.scale.set(3.7, 3.7, 1);
    const ground = new THREE.Mesh(pupGeo.ground, pupMat.ground);
    ground.position.y = -1.01;
    const shards = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(pupGeo.shard, pupMat.shard);
      shards.push(s);
      g.add(s);
    }
    g.add(core, ringA, ringB, ringC, halo, halo2, ground);
    g.position.y = 1.08;
    g.userData = { type, core, ringA, ringB, ringC, halo, halo2, ground, shards, phase: (hashStr(String(id)) % 1000) / 1000 * TAU, isSurge };
    addDynamic(g);
    pups.set(id, g);
  }

  function syncPowerups(list) {
    pupSeen.clear();
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p || p.id == null) continue;
        pupSeen.add(p.id);
        let g = pups.get(p.id);
        if (g && g.userData.type !== (p.type === 'aegis' ? 'aegis' : 'surge')) {
          root.remove(g); pups.delete(p.id); g = null;
        }
        if (!g) { createPup(p.id, p.type); g = pups.get(p.id); }
        const px = num(p.x), pz = num(p.z);
        g.position.x = px;
        g.position.z = pz;
        g.userData.baseY = Number.isFinite(p.y) ? p.y : floorAtXZ(px, pz, 0);
      }
    }
    for (const [id, g] of pups) {
      if (!pupSeen.has(id)) { root.remove(g); pups.delete(id); }
    }
  }

  function updatePups(dt, time) {
    for (const g of pups.values()) {
      const d = g.userData;
      const t = time + d.phase;
      const pupY = 1.08 + Math.sin(t * 2.4) * 0.1;
      g.position.y = (d.baseY || 0) + pupY;
      d.core.rotation.y += dt * (d.isSurge ? 1.9 : 1.0);
      d.core.rotation.x += dt * 0.45;
      d.ringA.rotation.y = t * 0.9;
      d.ringA.rotation.z = t * 0.35;
      d.ringB.rotation.z = -t * 0.8;
      d.ringC.rotation.x = t * 0.6;
      const pulse = 1 + Math.sin(t * 3.0) * 0.06;
      d.halo.scale.set(2.05 * pulse, 2.05 * pulse, 1);
      d.halo2.scale.set(3.6 * pulse, 3.6 * pulse, 1);
      d.ground.position.y = 0.035 - pupY;
      d.ground.rotation.y = -t * 0.5;
      for (let i = 0; i < d.shards.length; i++) {
        const a = t * (1.1 + i * 0.21) + i * 1.6;
        const rad = 0.66 + Math.sin(t * 1.9 + i * 2.1) * 0.1;
        d.shards[i].position.set(Math.cos(a) * rad, Math.sin(a * 1.4 + i) * 0.4, Math.sin(a) * rad);
        d.shards[i].rotation.x += dt * 2.5;
        d.shards[i].rotation.y += dt * 3.2;
      }
    }
  }

  // ==========================================================================
  // POOLED PARTICLE BURSTS (one THREE.Points cloud)
  // ==========================================================================
  const pPos = new Float32Array(MAX_PARTICLES * 3);
  const pCol = new Float32Array(MAX_PARTICLES * 3);
  const pVel = new Float32Array(MAX_PARTICLES * 3);
  const pLife = new Float32Array(MAX_PARTICLES);
  const pMax = new Float32Array(MAX_PARTICLES);
  const pBaseR = new Float32Array(MAX_PARTICLES);
  const pBaseG = new Float32Array(MAX_PARTICLES);
  const pBaseB = new Float32Array(MAX_PARTICLES);
  const pFloor = new Uint8Array(MAX_PARTICLES);
  const pFloorY = new Float32Array(MAX_PARTICLES); // absolute floor height under each particle (multi-level maps)
  for (let i = 0; i < MAX_PARTICLES; i++) pPos[i * 3 + 1] = -999;
  let pCursor = 0;

  const pGeo = new THREE.BufferGeometry();
  const pPosAttr = new THREE.BufferAttribute(pPos, 3);
  const pColAttr = new THREE.BufferAttribute(pCol, 3);
  pPosAttr.setUsage(THREE.DynamicDrawUsage);
  pColAttr.setUsage(THREE.DynamicDrawUsage);
  pGeo.setAttribute('position', pPosAttr);
  pGeo.setAttribute('color', pColAttr);
  const pMat = new THREE.PointsMaterial({
    map: glowTex, size: 0.34, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending,
    toneMapped: false, alphaTest: 0.01,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  addDynamic(points);

  const _c = new THREE.Color();
  // Signature matches the game loop callers: burst(x, y, z, color, count, power).
  function burst(x, y, z, color = 0xffd34d, count = 18, power = 1) {
    const n = Math.min(64, Math.max(1, count | 0));
    _c.set(color);
    const bright = 1.55;
    const bx = num(x), bz = num(z), byRaw = num(y, 1);
    // Multi-level maps: keep the burst above the floor under it and bounce particles on that floor.
    const bFloor = floorAtXZ(bx, bz, byRaw);
    const by = Math.max(bFloor + 0.05, byRaw);
    for (let k = 0; k < n; k++) {
      const i = pCursor;
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      const a = Math.random() * TAU;
      const up = 0.25 + Math.random() * 1.6;
      const sp = (1.2 + Math.random() * 3.6) * power;
      const radial = Math.sqrt(Math.random()) * 0.35;
      pPos[i * 3] = bx + Math.cos(a) * radial;
      pPos[i * 3 + 1] = by + Math.sin(a) * radial;
      pPos[i * 3 + 2] = bz + Math.sin(a * 0.7) * radial;
      pVel[i * 3] = Math.cos(a) * sp;
      pVel[i * 3 + 1] = up * sp * 0.85;
      pVel[i * 3 + 2] = Math.sin(a) * sp;
      const life = 0.45 + Math.random() * 0.55;
      pLife[i] = life;
      pMax[i] = life;
      pBaseR[i] = Math.min(4, _c.r * bright + 0.1);
      pBaseG[i] = Math.min(4, _c.g * bright + 0.1);
      pBaseB[i] = Math.min(4, _c.b * bright + 0.1);
      pCol[i * 3] = pBaseR[i];
      pCol[i * 3 + 1] = pBaseG[i];
      pCol[i * 3 + 2] = pBaseB[i];
      pFloor[i] = 1;
      pFloorY[i] = bFloor;
    }
  }

  function updateParticles(dt) {
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      const j = i * 3;
      if (pLife[i] <= 0) {
        pPos[j + 1] = -999;
        pCol[j] = pCol[j + 1] = pCol[j + 2] = 0;
        dirty = true;
        continue;
      }
      const drag = Math.exp(-2.0 * dt);
      pVel[j] *= drag;
      pVel[j + 2] *= drag;
      pVel[j + 1] -= 5.2 * dt;
      pPos[j] += pVel[j] * dt;
      pPos[j + 1] += pVel[j + 1] * dt;
      pPos[j + 2] += pVel[j + 2] * dt;
      const fl = pFloorY[i] + 0.035;
      if (pFloor[i] && pPos[j + 1] < fl && pVel[j + 1] < 0) {
        pPos[j + 1] = fl;
        pVel[j + 1] *= -0.32;
        pVel[j] *= 0.7; pVel[j + 2] *= 0.7;
      }
      const f = clamp(pLife[i] / pMax[i], 0, 1);
      const fade = f * f * (3 - 2 * f);
      pCol[j] = pBaseR[i] * fade;
      pCol[j + 1] = pBaseG[i] * fade;
      pCol[j + 2] = pBaseB[i] * fade;
      dirty = true;
    }
    if (dirty) {
      pPosAttr.needsUpdate = true;
      pColAttr.needsUpdate = true;
    }
  }

  // ==========================================================================
  // SLAM RINGS + LUNGE STREAKS (pools)
  // ==========================================================================
  const ringGeo = new THREE.RingGeometry(0.82, 1.0, 56, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    addDynamic(mesh);
    rings.push({ mesh, mat, life: 0, max: 0.62, radius: 8, delay: 0 });
  }
  let ringCursor = 0;

  function slamFx(x, z, color = 0xff3b2a, y) {
    _c.set(color);
    const px = num(x), pz = num(z);
    const fy = floorForFx(px, pz, y);
    for (let k = 0; k < 2; k++) {
      const r = rings[ringCursor];
      ringCursor = (ringCursor + 1) % MAX_RINGS;
      r.life = r.max = 0.62;
      r.radius = k === 0 ? 8.2 : 5.6;
      r.delay = k === 0 ? 0 : 0.06;
      r.mesh.position.set(px, fy + 0.055 + k * 0.018, pz);
      r.mesh.visible = false;
      r.mat.color.setRGB(Math.min(4, _c.r * 2.2 + 0.15), Math.min(4, _c.g * 2.2 + 0.1), Math.min(4, _c.b * 2.2 + 0.1));
      r.mat.opacity = 0;
    }
    burst(px, fy + 0.25, pz, color, 26, 1.5);
  }

  function updateRings(dt) {
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (r.life <= 0) { if (r.mesh.visible) r.mesh.visible = false; continue; }
      if (r.delay > 0) { r.delay -= dt; continue; }
      r.life -= dt;
      if (r.life <= 0) { r.mesh.visible = false; continue; }
      const t = 1 - r.life / r.max;
      const e = 1 - Math.pow(1 - t, 3);
      const s = 0.55 + e * r.radius;
      r.mesh.visible = true;
      r.mesh.scale.set(s, 1, s);
      r.mat.opacity = Math.pow(1 - t, 1.6) * 0.95;
    }
  }

  const streakGeo = new THREE.BoxGeometry(0.045, 0.045, 1);
  const streaks = [];
  for (let i = 0; i < MAX_STREAKS; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff3b2a, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const mesh = new THREE.Mesh(streakGeo, mat);
    mesh.visible = false;
    addDynamic(mesh);
    streaks.push({ mesh, mat, life: 0, max: 0.3, vx: 0, vz: 0 });
  }
  let streakCursor = 0;

  function lungeFx(x, z, yaw, color = 0xff3b2a, y) {
    _c.set(color);
    const px = num(x), pz = num(z);
    const fy = floorForFx(px, pz, y);
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const pxp = dz, pzp = -dx;
    for (let k = 0; k < 8; k++) {
      const s = streaks[streakCursor];
      streakCursor = (streakCursor + 1) % MAX_STREAKS;
      const back = 0.3 + Math.random() * 1.6;
      const side = (Math.random() - 0.5) * 1.5;
      s.mesh.position.set(px - dx * back + pxp * side, fy + 0.35 + Math.random() * 2.2, pz - dz * back + pzp * side);
      s.mesh.rotation.set(0, yaw, 0);
      const len = 0.8 + Math.random() * 1.3;
      s.mesh.scale.set(1, 1, len);
      s.life = s.max = 0.2 + Math.random() * 0.16;
      s.vx = -dx * (3.5 + Math.random() * 3);
      s.vz = -dz * (3.5 + Math.random() * 3);
      s.mat.color.setRGB(Math.min(4, _c.r * 2.4 + 0.15), Math.min(4, _c.g * 2.4 + 0.1), Math.min(4, _c.b * 2.4 + 0.1));
      s.mat.opacity = 0.9;
      s.mesh.visible = true;
    }
  }

  function updateStreaks(dt) {
    for (let i = 0; i < streaks.length; i++) {
      const s = streaks[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.mesh.visible = false; continue; }
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.z += s.vz * dt;
      const f = s.life / s.max;
      s.mat.opacity = f * 0.85;
      s.mesh.scale.z *= (1 - dt * 1.8);
    }
  }

  // ==========================================================================
  // TEXTURE CACHE FOR NEXTBOT BILLBOARDS
  // ==========================================================================
  const texCache = new Map();
  const TEX_CACHE_MAX = 24;
  const MAX_TEX_DIM = 1024; // Billboard images are capped to this side for bounded GPU memory and fast loads.
  const texLoader = new THREE.TextureLoader();
  function trimTextureCache(keep) {
    if (texCache.size <= TEX_CACHE_MAX) return;
    const removable = [...texCache.entries()]
      .filter(([k, v]) => k !== DEFAULT_URL && v !== keep && v.state !== 'loading')
      .sort((a, b) => (a[1].lastUsed || 0) - (b[1].lastUsed || 0));
    while (texCache.size > TEX_CACHE_MAX && removable.length) {
      const [key, entry] = removable.shift();
      texCache.delete(key);
      try { entry.texture?.dispose?.(); } catch { /* ignore */ }
    }
  }
  function getTexture(url) {
    let e = texCache.get(url);
    if (e) { e.lastUsed = performance.now(); return e; }
    e = { url, state: 'loading', texture: null, aspect: 1, rev: 0, lastUsed: performance.now() };
    texCache.set(url, e);
    texLoader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        const img = tex.image || {};
        const naturalW = img.naturalWidth || img.width || 1;
        const naturalH = img.naturalHeight || img.height || 1;
        const longest = Math.max(naturalW, naturalH);
        if (longest > MAX_TEX_DIM) {
          try {
            const scale = MAX_TEX_DIM / longest;
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(naturalW * scale));
            cv.height = Math.max(1, Math.round(naturalH * scale));
            const c2 = cv.getContext('2d');
            if (c2) {
              c2.imageSmoothingEnabled = true;
              c2.imageSmoothingQuality = 'high';
              c2.drawImage(tex.image, 0, 0, cv.width, cv.height);
              tex.image = cv;
              tex.needsUpdate = true;
            }
          } catch { /* keep the original image if canvas resizing is unavailable */ }
        }
        e.texture = tex;
        e.aspect = naturalW / Math.max(1, naturalH);
        e.rev++;
        e.state = 'ready';
        e.lastUsed = performance.now();
        trimTextureCache(e);
      },
      undefined,
      () => { e.state = 'error'; e.rev++; e.lastUsed = performance.now(); trimTextureCache(e); },
    );
    return e;
  }
  const defaultEntry = getTexture(DEFAULT_URL);

  const nameplateCache = new Map();
  function getNameplateTex(name, kind) {
    const key = kind + '|' + String(name || '').slice(0, 16);
    let e = nameplateCache.get(key);
    if (!e) {
      const tex = makeNameplate(name, kind);
      e = { tex, w: 512, h: 104 };
      nameplateCache.set(key, e);
      if (nameplateCache.size > 96) {
        const first = nameplateCache.keys().next().value;
        if (first !== key) { nameplateCache.delete(first); }
      }
    }
    return e;
  }

  // ==========================================================================
  // SHARED GEOMETRY / MATERIAL HELPERS FOR MODELS
  // ==========================================================================
  const capsuleGeo = new Map();
  function getCapsule(radius, length) {
    const key = radius.toFixed(3) + ':' + length.toFixed(3);
    let g = capsuleGeo.get(key);
    if (!g) { g = new THREE.CapsuleGeometry(radius, length, 6, 12); capsuleGeo.set(key, g); }
    return g;
  }
  const sphereGeo = new Map();
  function getSphere(r, ws = 16, hs = 12, phiLen = TAU, thetaLen = Math.PI) {
    const key = r.toFixed(3) + ':' + ws + ':' + hs + ':' + phiLen.toFixed(2) + ':' + thetaLen.toFixed(2);
    let g = sphereGeo.get(key);
    if (!g) { g = new THREE.SphereGeometry(r, ws, hs, 0, phiLen, 0, thetaLen); sphereGeo.set(key, g); }
    return g;
  }
  const matCache = new Map();
  function mat(key, make) {
    let m = matCache.get(key);
    if (!m) { m = make(); matCache.set(key, m); }
    return m;
  }
  function stdMat(key, opts) {
    return mat(key, () => new THREE.MeshStandardMaterial(opts));
  }

  const humanPalettes = [
    { jacket: 0xf25b3a, trim: 0xffd7a8, pants: 0x1d2530, shoe: 0xf4efe6, pack: 0x2a2e38, hue: 0 },
    { jacket: 0x2f7de1, trim: 0xbfe6ff, pants: 0x1a202b, shoe: 0xe9eef2, pack: 0x202733, hue: 1 },
    { jacket: 0x2fa86b, trim: 0xd8ffe9, pants: 0x242730, shoe: 0xf0ede4, pack: 0x2c312c, hue: 2 },
    { jacket: 0xe0a02c, trim: 0xfff0c4, pants: 0x1e242c, shoe: 0xf4f0e4, pack: 0x342e22, hue: 3 },
    { jacket: 0x8b5cd6, trim: 0xe8dcff, pants: 0x1f2230, shoe: 0xeeeaf6, pack: 0x282338, hue: 4 },
    { jacket: 0xd94b86, trim: 0xffe0ef, pants: 0x24212a, shoe: 0xf5edf0, pack: 0x312631, hue: 5 },
    { jacket: 0x1fa7a0, trim: 0xcffcf7, pants: 0x1c2530, shoe: 0xeaf4f3, pack: 0x1e2e32, hue: 6 },
    { jacket: 0xc9c5b8, trim: 0x383f4a, pants: 0x252a33, shoe: 0x1e2126, pack: 0x3a4049, hue: 7 },
  ];
  const skinTones = [0xf0c3a0, 0xd49a72, 0xb0764f, 0x8a5a3c, 0x6b4229, 0xf6d6bc];
  const hairTones = [0x1b1512, 0x382419, 0x5a3a22, 0x0f0f12, 0x7a5a3c];

  function paletteFor(id, name, charId) {
    const h = hashStr(String(id) + '|' + String(name));
    if (typeof charId === 'string' && CHARACTER_IDS.includes(charId)) {
      const ch = characterById(charId);
      return {
        pal: ch.pal, skin: ch.skin, hair: ch.hair, style: ch.style == null ? 0 : ch.style,
        seed: (h % 1000) / 1000, char: ch,
      };
    }
    return {
      pal: humanPalettes[h % humanPalettes.length],
      skin: skinTones[(h >>> 4) % skinTones.length],
      hair: hairTones[(h >>> 8) % hairTones.length],
      style: (h >>> 12) % 3,
      seed: (h % 1000) / 1000, char: null,
    };
  }
  function jacketMat(pal) {
    return stdMat('j' + pal.hue, { color: pal.jacket, roughness: 0.68, metalness: 0.05 });
  }
  function trimMat(pal) {
    return stdMat('t' + pal.hue, { color: pal.trim, roughness: 0.58, metalness: 0.08 });
  }
  function pantsMat(pal) {
    return stdMat('p' + pal.hue, { color: pal.pants, roughness: 0.86, metalness: 0.02 });
  }
  function skinMat(skin) {
    return stdMat('s' + skin.toString(16), { color: skin, roughness: 0.72, metalness: 0.0 });
  }
  function hairMat(hair) {
    return stdMat('h' + hair.toString(16), { color: hair, roughness: 0.9, metalness: 0.0 });
  }
  function shoeMat(pal) {
    return stdMat('sh' + pal.hue, { color: pal.shoe, roughness: 0.55, metalness: 0.05 });
  }
  function packMat(pal) {
    return stdMat('pk' + pal.hue, { color: pal.pack, roughness: 0.8, metalness: 0.04 });
  }
  const darkMat = () => stdMat('dark', { color: 0x171a20, roughness: 0.75, metalness: 0.08 });
  const whiteMat = () => stdMat('white', { color: 0xf3efe7, roughness: 0.5 });
  const soleMat = () => stdMat('sole', { color: 0xe7e2d6, roughness: 0.65 });
  function accentGlowMat(pal) {
    return mat('glow' + pal.hue, () => new THREE.MeshBasicMaterial({
      color: new THREE.Color(pal.jacket).multiplyScalar(1.7), toneMapped: false,
    }));
  }
  const shieldMat = () => mat('shield', () => new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.45, 1.6, 2.4), transparent: true, opacity: 0.16,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  const shieldWireMat = () => mat('shieldWire', () => new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.7, 2.0, 2.8), transparent: true, opacity: 0.4, wireframe: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  const surgeMat = () => mat('surgeRing', () => new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.4, 1.7, 3.0), transparent: true, opacity: 0.65,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  const gear = {
    torso: null,
    belt: new THREE.TorusGeometry(0.245, 0.035, 8, 24),
    collar: new THREE.TorusGeometry(0.155, 0.05, 8, 20),
    head: getSphere(0.195, 22, 18),
    jaw: getSphere(0.15, 16, 12),
    ear: getSphere(0.042, 10, 8),
    nose: new THREE.ConeGeometry(0.036, 0.09, 8),
    eyeWhite: getSphere(0.036, 10, 8),
    pupil: getSphere(0.019, 8, 6),
    hand: getSphere(0.075, 12, 10),
    shoulder: getSphere(0.135, 14, 10),
    shoe: new RoundedBoxGeometry(0.175, 0.125, 0.34, 3, 0.05),
    sole: new RoundedBoxGeometry(0.185, 0.05, 0.35, 2, 0.025),
    pack: new RoundedBoxGeometry(0.42, 0.5, 0.2, 4, 0.07),
    packPocket: new RoundedBoxGeometry(0.3, 0.22, 0.08, 3, 0.035),
    capDome: getSphere(0.208, 18, 12, TAU, Math.PI * 0.455),
    capBrim: new THREE.CylinderGeometry(0.16, 0.17, 0.035, 18, 1, false, 0, Math.PI),
    hairCap: getSphere(0.207, 18, 12, TAU, Math.PI * 0.44),
    zip: new RoundedBoxGeometry(0.028, 0.46, 0.025, 2, 0.01),
    hem: new THREE.TorusGeometry(0.235, 0.04, 8, 24),
    cuff: new THREE.TorusGeometry(0.086, 0.026, 8, 16),
    emblem: new THREE.CylinderGeometry(0.06, 0.06, 0.022, 6),
    strap: new RoundedBoxGeometry(0.055, 0.42, 0.03, 2, 0.012),
    ring: new THREE.TorusGeometry(0.52, 0.022, 6, 36),
    bubble: new THREE.IcosahedronGeometry(0.95, 2),
    bubbleWire: new THREE.IcosahedronGeometry(0.96, 1),
    lamp: new THREE.SphereGeometry(0.055, 10, 8),
  };
  // Profile for the sculpted torso / jacket (lathe, rotates around Y).
  gear.torso = new THREE.LatheGeometry([
    new THREE.Vector2(0.215, 0.0), new THREE.Vector2(0.245, 0.06), new THREE.Vector2(0.25, 0.16),
    new THREE.Vector2(0.275, 0.3), new THREE.Vector2(0.31, 0.44), new THREE.Vector2(0.285, 0.54),
    new THREE.Vector2(0.2, 0.61), new THREE.Vector2(0.12, 0.64),
  ], 22);

  function createHuman(id, name, charId) {
    const info = paletteFor(id, name, charId);
    const { pal, skin, hair, style, char } = info;
    const group = new THREE.Group();
    const bob = new THREE.Group();
    group.add(bob);

    const jm = jacketMat(pal), tm = trimMat(pal), pm = pantsMat(pal), sm = skinMat(skin), hm = hairMat(hair), shm = shoeMat(pal), pkm = packMat(pal);

    // Hips and belt
    const hips = new THREE.Mesh(getCapsule(0.185, 0.16), pm);
    hips.position.y = 0.92;
    hips.scale.set(1.25, 0.8, 0.82);
    bob.add(hips);
    const belt = new THREE.Mesh(gear.belt, darkMat());
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 1.01;
    belt.scale.set(1.12, 0.92, 1);
    bob.add(belt);
    const buckle = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.065, 0.035, 2, 0.012), trimMat(pal));
    buckle.position.set(0, 1.01, 0.228);
    bob.add(buckle);

    // Sculpted jacket torso
    const torso = new THREE.Mesh(gear.torso, jm);
    torso.position.y = 1.0;
    torso.scale.set(1.0, 1.0, 0.72);
    bob.add(torso);

    // Jacket hem, collar, zipper, lapels and emblem
    const hem = new THREE.Mesh(gear.hem, jm);
    hem.rotation.x = Math.PI / 2;
    hem.position.y = 1.01;
    hem.scale.set(1, 0.72, 1);
    bob.add(hem);
    const collar = new THREE.Mesh(gear.collar, tm);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.62, 0.005);
    collar.scale.set(1.02, 0.8, 1);
    bob.add(collar);
    const zip = new THREE.Mesh(gear.zip, tm);
    zip.position.set(0, 1.33, 0.224);
    bob.add(zip);
    const emblem = new THREE.Mesh(gear.emblem, accentGlowMat(pal));
    emblem.rotation.x = Math.PI / 2;
    emblem.position.set(0.15, 1.44, 0.217);
    emblem.rotation.z = Math.PI / 2;
    bob.add(emblem);
    // Lapels
    for (const s of [-1, 1]) {
      const lap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.02), tm);
      lap.position.set(s * 0.095, 1.47, 0.22);
      lap.rotation.z = s * 0.28;
      lap.rotation.x = -0.06;
      bob.add(lap);
    }
    // Chest lamp
    const lamp = new THREE.Mesh(gear.lamp, accentGlowMat(pal));
    lamp.position.set(-0.13, 1.47, 0.23);
    bob.add(lamp);

    // Backpack (hidden for GMod characters so they read as civilians/scientists/Combine)
    const showPack = !(char && char.noPack);
    const pack = new THREE.Mesh(gear.pack, pkm);
    pack.position.set(0, 1.33, -0.255);
    pack.visible = showPack;
    bob.add(pack);
    const pocket = new THREE.Mesh(gear.packPocket, darkMat());
    pocket.position.set(0, 1.24, -0.37);
    pocket.visible = showPack;
    bob.add(pocket);
    const packStrip = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.04, 0.03, 2, 0.012), accentGlowMat(pal));
    packStrip.position.set(0, 1.5, -0.365);
    packStrip.visible = showPack;
    bob.add(packStrip);
    for (const s of [-1, 1]) {
      const strap = new THREE.Mesh(gear.strap, darkMat());
      strap.position.set(s * 0.15, 1.44, 0.212);
      strap.rotation.x = -0.12;
      strap.visible = showPack;
      bob.add(strap);
    }

    // Shoulders
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(gear.shoulder, jm);
      sh.position.set(s * 0.33, 1.53, 0);
      sh.scale.set(1.05, 0.95, 1);
      bob.add(sh);
    }

    // Neck
    const neck = new THREE.Mesh(getCapsule(0.075, 0.07), sm);
    neck.position.set(0, 1.66, 0.01);
    bob.add(neck);

    // Head group
    const head = new THREE.Group();
    head.position.set(0, 1.82, 0.015);
    bob.add(head);
    const skull = new THREE.Mesh(gear.head, sm);
    skull.scale.set(0.96, 1.12, 1.0);
    head.add(skull);
    const jaw = new THREE.Mesh(gear.jaw, sm);
    jaw.position.set(0, -0.085, 0.045);
    jaw.scale.set(1.02, 0.82, 0.95);
    head.add(jaw);
    const nose = new THREE.Mesh(gear.nose, sm);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.0, 0.2);
    head.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(gear.ear, sm);
      ear.position.set(s * 0.192, 0.01, 0.0);
      ear.scale.set(0.6, 1.15, 0.9);
      head.add(ear);
      const brow = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.02, 0.025, 2, 0.008), hm);
      brow.position.set(s * 0.078, 0.055, 0.176);
      brow.rotation.z = s * -0.12;
      head.add(brow);
      const eyeW = new THREE.Mesh(gear.eyeWhite, whiteMat());
      eyeW.position.set(s * 0.076, 0.018, 0.162);
      eyeW.scale.set(1, 0.82, 0.55);
      head.add(eyeW);
      const pupil = new THREE.Mesh(gear.pupil, darkMat());
      pupil.position.set(s * 0.076, 0.018, 0.185);
      pupil.scale.set(1, 1, 0.5);
      head.add(pupil);
    }

    // Hair / cap variant
    if (char && char.bald) {
      // Intentionally bald (Kleiner-style scientists, Vortigaunt)
    } else if (style === 0) {
      const hairM = new THREE.Mesh(gear.hairCap, hm);
      hairM.position.set(0, 0.028, -0.004);
      hairM.rotation.x = -0.16;
      hairM.scale.set(0.99, 1.12, 1.02);
      head.add(hairM);
      const fringe = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.075, 0.06, 3, 0.028), hm);
      fringe.position.set(0, 0.125, 0.155);
      fringe.rotation.x = 0.25;
      head.add(fringe);
    } else if (style === 1) {
      const dome = new THREE.Mesh(gear.capDome, trimMat(pal));
      dome.position.set(0, 0.035, -0.005);
      dome.scale.set(1.03, 1.05, 1.04);
      head.add(dome);
      const brim = new THREE.Mesh(gear.capBrim, trimMat(pal));
      brim.position.set(0, 0.045, 0.19);
      brim.rotation.x = Math.PI / 2 - 0.12;
      brim.scale.set(1, 1, 0.75);
      head.add(brim);
      const button = new THREE.Mesh(gear.lamp, accentGlowMat(pal));
      button.position.set(0, 0.245, -0.005);
      button.scale.setScalar(0.55);
      head.add(button);
    } else {
      const hairM = new THREE.Mesh(gear.hairCap, hm);
      hairM.position.set(0, 0.025, -0.005);
      hairM.rotation.x = -0.1;
      hairM.scale.set(1.0, 1.08, 1.03);
      head.add(hairM);
      // Headphones
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.022, 8, 24, Math.PI), darkMat());
      band.position.set(0, 0.045, 0);
      band.rotation.y = 0;
      head.add(band);
      for (const s of [-1, 1]) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.055, 16), darkMat());
        cup.rotation.z = Math.PI / 2;
        cup.position.set(s * 0.21, 0.015, 0);
        head.add(cup);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 20), accentGlowMat(pal));
        ring.rotation.y = Math.PI / 2;
        ring.position.set(s * 0.24, 0.015, 0);
        head.add(ring);
      }
    }

    // Character accessories (glasses, beard, lab coat, suit, mask, helmet, Vortigaunt collar)
    if (char) {
      if (char.glasses) {
        for (const s of [-1, 1]) {
          const frame = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.013, 6, 18), darkMat());
          frame.position.set(s * 0.078, 0.02, 0.196);
          head.add(frame);
        }
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.016, 0.02), darkMat());
        bridge.position.set(0, 0.03, 0.2);
        head.add(bridge);
      }
      if (char.beard) {
        const bm = new THREE.Mesh(getSphere(0.14, 14, 10), hm);
        bm.position.set(0, -0.105, 0.07);
        bm.scale.set(1.02, 0.86, 0.72);
        head.add(bm);
        const stache = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.045, 0.24, 10, 1, false, 0, Math.PI), hm);
        stache.rotation.z = Math.PI / 2;
        stache.position.set(0, -0.05, 0.185);
        stache.scale.set(1, 1, 0.35);
        head.add(stache);
      }
      if (char.labcoat) {
        for (const s of [-1, 1]) {
          const tail = new THREE.Mesh(new RoundedBoxGeometry(0.235, 0.64, 0.4, 3, 0.05), jm);
          tail.position.set(s * 0.135, 0.71, 0.02);
          bob.add(tail);
        }
        const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.03), whiteMat());
        shirt.position.set(0, 1.36, 0.224);
        bob.add(shirt);
        const tie = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.34, 0.035), tm);
        tie.position.set(0, 1.34, 0.233);
        bob.add(tie);
      }
      if (char.suit) {
        const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.4, 0.03), whiteMat());
        shirtV.position.set(0, 1.38, 0.223);
        bob.add(shirtV);
        const tie = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.4, 0.035, 2, 0.012), darkMat());
        tie.position.set(0, 1.36, 0.234);
        bob.add(tie);
      }
      if (char.mask) {
        const mm = darkMat();
        const maskM = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.2, 0.16, 3, 0.05), mm);
        maskM.position.set(0, -0.06, 0.15);
        head.add(maskM);
        const lensMat = stdMat('masklens', { color: 0x2b3a44, roughness: 0.2, metalness: 0.65 });
        for (const s of [-1, 1]) {
          const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.03, 12), lensMat);
          lens.rotation.x = Math.PI / 2;
          lens.position.set(s * 0.066, -0.042, 0.24);
          head.add(lens);
        }
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.11, 12), mm);
        can.position.set(0, -0.165, 0.225);
        can.rotation.x = 0.3;
        head.add(can);
      }
      if (char.helmet) {
        const helmMat = char.id === 'elite' ? whiteMat() : darkMat();
        const helm = new THREE.Mesh(getSphere(0.246, 18, 12, TAU, Math.PI * 0.6), helmMat);
        helm.position.set(0, 0.035, -0.005);
        head.add(helm);
      }
      if (char.vort) {
        const necklace = new THREE.Mesh(gear.collar, tm);
        necklace.rotation.x = Math.PI / 2;
        necklace.position.set(0, 1.56, 0.005);
        necklace.scale.set(1.1, 0.9, 1.1);
        bob.add(necklace);
        const crest = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 8), tm);
        crest.position.set(0, 1.74, -0.16);
        crest.rotation.x = -0.5;
        bob.add(crest);
      }
    }

    // Arms
    function makeArm(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.36, 1.52, 0);
      const upper = new THREE.Mesh(getCapsule(0.088, 0.22), jm);
      upper.position.y = -0.16;
      pivot.add(upper);
      const elbow = new THREE.Group();
      elbow.position.y = -0.33;
      pivot.add(elbow);
      const fore = new THREE.Mesh(getCapsule(0.076, 0.19), jm);
      fore.position.y = -0.14;
      elbow.add(fore);
      const cuff = new THREE.Mesh(gear.cuff, tm);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.255;
      elbow.add(cuff);
      const hand = new THREE.Mesh(gear.hand, sm);
      hand.position.y = -0.315;
      hand.scale.set(0.9, 1.05, 0.8);
      elbow.add(hand);
      bob.add(pivot);
      return { pivot, elbow };
    }
    const armL = makeArm(-1);
    const armR = makeArm(1);

    // Legs
    function makeLeg(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.145, 0.92, 0);
      const thigh = new THREE.Mesh(getCapsule(0.112, 0.25), pm);
      thigh.position.y = -0.21;
      pivot.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -0.43;
      pivot.add(knee);
      const shin = new THREE.Mesh(getCapsule(0.094, 0.24), pm);
      shin.position.y = -0.17;
      knee.add(shin);
      const shoe = new THREE.Mesh(gear.shoe, shm);
      shoe.position.set(0, -0.39, 0.06);
      knee.add(shoe);
      const sole = new THREE.Mesh(gear.sole, soleMat());
      sole.position.set(0, -0.452, 0.06);
      knee.add(sole);
      // ankle sock
      const sock = new THREE.Mesh(getCapsule(0.085, 0.05), whiteMat());
      sock.position.set(0, -0.33, 0);
      knee.add(sock);
      bob.add(pivot);
      return { pivot, knee };
    }
    const legL = makeLeg(-1);
    const legR = makeLeg(1);

    // Shield bubble + surge rings
    const shield = new THREE.Group();
    const shieldMesh = new THREE.Mesh(gear.bubble, shieldMat());
    shieldMesh.scale.set(0.78, 1.02, 0.78);
    const shieldWire = new THREE.Mesh(gear.bubbleWire, shieldWireMat());
    shieldWire.scale.set(0.79, 1.03, 0.79);
    shield.add(shieldMesh, shieldWire);
    shield.position.y = 0.98;
    shield.visible = false;
    shield.renderOrder = 4;
    group.add(shield);

    const surge = new THREE.Group();
    const surgeR1 = new THREE.Mesh(gear.ring, surgeMat());
    surgeR1.rotation.x = Math.PI / 2;
    surgeR1.position.y = 0.07;
    const surgeR2 = new THREE.Mesh(gear.ring, surgeMat());
    surgeR2.rotation.x = Math.PI / 2;
    surgeR2.position.y = 0.16;
    surgeR2.scale.setScalar(0.72);
    surge.add(surgeR1, surgeR2);
    surge.visible = false;
    group.add(surge);

    const blob = makeBlob(1.25, 1.45, 0.5);
    group.add(blob);

    const nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getNameplateTex(name, 0).tex, transparent: true, depthWrite: false, toneMapped: false,
    }));
    nameSprite.center.set(0.5, 0);
    nameSprite.scale.set(2.05, 0.416, 1);
    nameSprite.position.y = 2.26;
    nameSprite.renderOrder = 3;
    group.add(nameSprite);

    // Replace the primitive GMod body with a CC0 rigged human when available.
    let humanModel = null, humanMixer = null, walkAction = null, runAction = null;
    const tpl = humanTemplates.get(pickHumanModel(char ? char.id : ''));
    if (tpl) {
      try {
        const model = cloneSkeleton(tpl.scene);
        model.updateMatrixWorld(true);
        // SkinnedMesh needs bone-space bounds: the raw glTF geometry box is in a different unit.
        const bb = new THREE.Box3();
        const wp = new THREE.Vector3();
        model.traverse((o) => {
          if (o.isBone || (o.isSkinnedMesh && o.skeleton)) {
            for (const b of (o.isBone ? [o] : o.skeleton.bones)) {
              b.getWorldPosition(wp); bb.expandByPoint(wp);
            }
          }
        });
        const boneH = Math.max(0.5, (bb.isEmpty() ? 1.8 : bb.max.y - bb.min.y));
        const sc = 1.8 / boneH;
        model.scale.multiplyScalar(sc);
        model.position.y = bb.isEmpty() ? 0 : -bb.min.y * sc;
        model.position.x = 0; model.position.z = 0;
        // The CC0 human GLBs face +Z, the same forward axis as the sim yaw (atan2(vx, vz)),
        // so no extra rotation is needed here.
        model.traverse((o) => {
          if (!o.isMesh) return;
          // Models receive the static map's shadows (walls, sun); they never cast (see addDynamic).
          o.receiveShadow = true; o.frustumCulled = false;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) if (m) m.envMapIntensity = 0.8;
        });
        bob.visible = false;
        group.add(model);
        humanModel = model;
        humanMixer = new THREE.AnimationMixer(model);
        const clips = tpl.animations || [];
        const walkClip = clips.find((c) => /walk/i.test(c.name)) || clips[0];
        const runClip = clips.find((c) => /run/i.test(c.name));
        if (walkClip) { walkAction = humanMixer.clipAction(walkClip); walkAction.play(); }
        if (runClip) { runAction = humanMixer.clipAction(runClip); runAction.play(); runAction.setEffectiveWeight(0); }
      } catch (err) { console.warn('[actors] rigged human failed', err); }
    }

    addDynamic(group);
    return {
      kind: 0, group, bob, humanModel, humanMixer, walkAction, runAction, rig: {
        armL: armL.pivot, armLElbow: armL.elbow, armR: armR.pivot, armRElbow: armR.elbow,
        legL: legL.pivot, legLKnee: legL.knee, legR: legR.pivot, legRKnee: legR.knee,
        torso, head, hips,
      },
      shield, surge, surgeR1, surgeR2, blob, nameSprite, name: name || 'GUEST', phase: info.seed * TAU, walkPhase: 0,
      nameY: 2.26, lungeK: 0, charId: char ? char.id : '',
    };
  }

  // ==========================================================================
  // NEXTBOT BILLBOARD
  // ==========================================================================
  const nextbotGeo = new THREE.PlaneGeometry(1, 1);
  const nextbotBackGeo = new THREE.PlaneGeometry(1, 1);
  const nextbotBackMat = new THREE.MeshBasicMaterial({
    color: 0x2a0705, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const smokeMat = new THREE.SpriteMaterial({
    map: smokeTex, color: 0x240707, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false,
  });

  function createNextbot(id, name) {
    const group = new THREE.Group(); // ground root, rotation.y faces camera
    const billboard = new THREE.Group();
    group.add(billboard);

    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide,
      depthWrite: true, toneMapped: false, map: null,
    });
    const plane = new THREE.Mesh(nextbotGeo, mat);
    plane.renderOrder = 2;
    plane.visible = false; // Hidden until a texture is ready — never show a white placeholder quad.
    billboard.add(plane);

    const backing = new THREE.Mesh(nextbotBackGeo, nextbotBackMat);
    backing.position.z = -0.015;
    backing.scale.set(1.08, 1.045, 1);
    backing.visible = false;
    billboard.add(backing);

    // Layered red aura behind the figure
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xff2418, transparent: true, opacity: 0.42, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    aura.position.z = -0.06;
    billboard.add(aura);
    const auraDark = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xff5a22, transparent: true, opacity: 0.2, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    auraDark.position.z = -0.08;
    billboard.add(auraDark);

    // Smoke wisps orbiting the figure (default image only)
    const smoke = new THREE.Group();
    const puffs = [];
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(smokeMat);
      puffs.push(s);
      smoke.add(s);
    }
    group.add(smoke);

    // Fake shadow
    const blob = makeBlob(2.0, 1.1, 0.56);
    group.add(blob);

    // Ground ember ring
    const emberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.7, 0.28, 0.16), transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const ember = new THREE.Mesh(orbGeo.ground, emberMat);
    ember.position.y = 0.045;
    ember.scale.set(1.35, 1, 1.35);
    group.add(ember);

    const nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getNameplateTex(name, 1).tex, transparent: true, depthWrite: false, toneMapped: false,
    }));
    nameSprite.center.set(0.5, 0);
    nameSprite.scale.set(2.25, 0.457, 1);
    nameSprite.position.y = 3.78;
    nameSprite.renderOrder = 3;
    group.add(nameSprite);

    addDynamic(group);
    return {
      kind: 1, group, billboard, mat, plane, backing, aura, auraDark, smoke, puffs, blob, ember, emberMat, nameSprite,
      name: name || 'NEXTBOT', w: 2.2, h: 3.3, appliedKey: '', isDefault: true, customWanted: '',
      nameY: 3.78, phase: (hashStr(String(id)) % 1000) / 1000 * TAU, lungeK: 0,
      visY: null, visVy: 0, lastX: null, lastZ: null,
    };
  }

  function applyBillboard(inst, entry, key) {
    if (inst.appliedKey === key) return;
    inst.appliedKey = key;
    // Preserve the image's exact ratio at any resolution: fit inside the body box without ever stretching.
    const aspect = Number.isFinite(entry.aspect) && entry.aspect > 0 ? entry.aspect : 1;
    const maxW = 4.3, maxH = 3.3;
    const w = Math.min(maxW, maxH * aspect);
    const h = w / aspect;
    inst.w = w; inst.h = h;
    inst.mat.map = entry.texture;
    inst.mat.needsUpdate = true;
    inst.plane.scale.set(w, h, 1);
    inst.plane.position.set(0, h / 2 + 0.05, 0);
    inst.plane.visible = true;
    inst.backing.scale.set(w + 0.16, h + 0.16, 1);
    inst.backing.position.set(0, h / 2 + 0.05, -0.015);
    inst.aura.position.set(0, h / 2 + 0.05, -0.06);
    inst.auraDark.position.set(0, h / 2 + 0.05, -0.08);
    inst.aura.scale.set(Math.max(2.2, w * 1.7), Math.max(2.6, h * 1.32), 1);
    inst.auraDark.scale.set(Math.max(3.0, w * 2.2), Math.max(3.6, h * 1.7), 1);
    inst.nameY = h + 0.05 + 0.42;
    inst.nameSprite.position.y = inst.nameY;
    inst.blob.scale.set(Math.max(1.4, w * 0.82 + 0.5), 1.15, 1);
    // Custom image look: keep its own colours and alpha, soften the aura.
    inst.isDefault = inst.customWanted === '' || key.startsWith('default:');
    inst.backing.visible = inst.isDefault;
    inst.smoke.visible = inst.isDefault;
    inst.aura.material.opacity = inst.isDefault ? 0.42 : 0.2;
    inst.auraDark.material.opacity = inst.isDefault ? 0.2 : 0.08;
    inst.emberMat.opacity = inst.isDefault ? 0.35 : 0.2;
    inst.mat.color.setRGB(1, 1, 1);
  }

  function refreshNextbotTexture(inst, img, nbId) {
    const custom = typeof img === 'string' ? img.trim().slice(0, 200) : '';
    const nb = nextbotById(nbId);
    // Custom images go through the image proxy; roster nextbots use their local portrait asset.
    const wanted = custom ? ('./api/image-proxy?url=' + encodeURIComponent(custom)) : (nb.img || DEFAULT_URL);
    inst.customWanted = custom ? wanted : '';
    const entry = getTexture(wanted);
    if (entry.state === 'ready') {
      applyBillboard(inst, entry, (custom ? 'custom:' : 'default:') + wanted + ':' + entry.rev);
      return;
    }
    if (entry.state === 'error') {
      // Bad link or missing asset: fall back to the classic face.
      if (defaultEntry.state === 'ready') {
        applyBillboard(inst, defaultEntry, 'default:' + DEFAULT_URL + ':' + defaultEntry.rev);
      }
      return;
    }
    // Loading: show the classic face while the wanted texture is fetched, if available.
    if (defaultEntry.state === 'ready') {
      applyBillboard(inst, defaultEntry, 'default:' + DEFAULT_URL + ':' + defaultEntry.rev);
    } else {
      // Nothing ready yet: keep the placeholder hidden rather than drawing a blank quad.
      inst.plane.visible = false;
      inst.backing.visible = false;
      inst.smoke.visible = false;
    }
  }

  // ==========================================================================
  // GMOD DEATH RAGDOLLS: a throwaway copy of the human model that tumbles away from the hit
  // ==========================================================================
  const ragdolls = [];
  function spawnRagdoll(opts = {}) {
    const dx = num(opts.dirX, 0), dz = num(opts.dirZ, 1);
    const dl = Math.hypot(dx, dz) || 1;
    const power = clamp(num(opts.power, 1), 0.55, 2.4);
    let inst;
    try { inst = createHuman('rag-' + Math.random(), opts.name || 'GUEST', opts.char || ''); } catch { return null; }
    const g = inst.group;
    inst.nameSprite.visible = false;
    inst.shield.visible = false;
    inst.surge.visible = false;
    inst.blob.visible = false;
    // Use the articulated primitive rig for the ragdoll: the GLB skinned model cannot be posed freely,
    // so hide it (and stop its mixer) and show the blocky GMod body whose limbs we fling around.
    if (inst.humanMixer) { try { inst.humanMixer.stopAllAction(); } catch { /* ignore */ } }
    if (inst.humanModel) inst.humanModel.visible = false;
    inst.bob.visible = true;
    inst.bob.position.set(0, 0, 0);
    inst.bob.rotation.set(0, 0, 0);
    const R = inst.rig;
    // Limbs go slack and fling upward.
    R.armL.rotation.set(0.5, 0, -1.45); R.armR.rotation.set(-0.35, 0, 1.45);
    R.armLElbow.rotation.set(-0.5, 0, 0); R.armRElbow.rotation.set(-0.7, 0, 0);
    R.legL.rotation.set(0.55, 0, 0.12); R.legR.rotation.set(-0.4, 0, -0.12);
    R.legLKnee.rotation.set(0.7, 0, 0); R.legRKnee.rotation.set(0.35, 0, 0);
    R.torso.rotation.set(0, 0, 0); R.head.rotation.set(0.25, 0.2, -0.2);

    // Outer pivot sits at the body centre (about 0.95 m up) so tumbling spins around the torso,
    // not around the feet; the human rig is offset down inside it.
    const pivot = new THREE.Group();
    const x0 = num(opts.x, 0), z0 = num(opts.z, 0);
    // Multi-level maps: opts.y is either omitted (infer the storey from the nearest synced actor)
    // or an absolute world height. The pivot sits 0.95 m above the floor of that storey.
    const rawY = Number.isFinite(+opts.y) ? +opts.y : NaN;
    const hintY = Number.isFinite(rawY) ? rawY : nearestActorY(x0, z0);
    const fy0 = floorAtXZ(x0, z0, hintY + 0.05);
    const y0 = fy0 + clamp(Number.isFinite(rawY) && rawY - fy0 > 0.6 ? rawY - fy0 : 0.95, 0.9, 1.4);
    pivot.position.set(x0, y0, z0);
    const yaw0 = num(opts.yaw, Math.atan2(dx, dz));
    pivot.rotation.set(0, yaw0, 0);
    g.position.set(0, -0.92, 0);
    g.rotation.set(0, 0, 0);
    pivot.add(g);
    addDynamic(pivot);

    const dirX = dx / dl, dirZ = dz / dl;
    const r = {
      inst, group: pivot, x: x0, y: y0, z: z0,
      vx: dirX * (7.4 + Math.random() * 2.2) * power, vy: 4.8 + Math.random() * 1.8, vz: dirZ * (7.4 + Math.random() * 2.2) * power,
      wx: (Math.random() < 0.5 ? -1 : 1) * (4.2 + Math.random() * 3.8),
      wy: (Math.random() - 0.5) * 5, wz: (Math.random() - 0.5) * 6,
      floorY: fy0, life: 0, maxLife: 14, hits: 0, grounded: false, flatX: 0, flatSet: false, yaw: yaw0,
      seed: Math.random() * 10, dead: false,
    };
    ragdolls.push(r);
    while (ragdolls.length > 6) {
      const old = ragdolls.shift();
      old.dead = true;
      try { root.remove(old.group); } catch { /* ignore */ }
    }
    return r;
  }

  function poseRagdollLimbs(r, t, airK) {
    const R = r.inst.rig;
    const w = t * (5.2 + airK * 6.5) + r.seed;
    const amp = 0.25 + airK * 0.85;
    R.armL.rotation.x = 0.35 + Math.sin(w * 1.15) * 0.9 * amp;
    R.armL.rotation.z = -1.05 + Math.sin(w * 0.8) * 0.45 * amp;
    R.armR.rotation.x = -0.25 + Math.cos(w * 1.05 + 0.7) * 0.95 * amp;
    R.armR.rotation.z = 1.05 + Math.cos(w * 0.75 + 1.3) * 0.45 * amp;
    R.armLElbow.rotation.x = -0.35 + Math.sin(w * 1.6 + 0.4) * 0.5 * amp;
    R.armRElbow.rotation.x = -0.45 + Math.cos(w * 1.5 + 1.1) * 0.55 * amp;
    R.legL.rotation.x = 0.25 + Math.sin(w * 0.95 + 1.9) * 0.75 * amp;
    R.legR.rotation.x = -0.2 + Math.cos(w * 0.9 + 0.3) * 0.8 * amp;
    R.legLKnee.rotation.x = 0.45 + Math.max(0, Math.sin(w * 1.25)) * 0.85 * amp;
    R.legRKnee.rotation.x = 0.4 + Math.max(0, Math.cos(w * 1.2 + 0.8)) * 0.85 * amp;
    R.torso.rotation.x = Math.sin(w * 0.6) * 0.18 * amp;
    R.torso.rotation.z = Math.cos(w * 0.55) * 0.14 * amp;
    R.head.rotation.x = 0.2 + Math.sin(w * 1.3) * 0.35 * amp;
    R.head.rotation.z = Math.sin(w * 0.9 + 0.5) * 0.3 * amp;
  }

  // Pick the lying-flat roll (odd multiple of 90 degrees) nearest to the current tumble.
  // Even multiples (0, 180) are upright / upside-down and must never be chosen.
  function pickFlatRoll(r) {
    const rx = r.group.rotation.x, half = Math.PI / 2;
    let kFlat = Math.round(rx / half);
    if (kFlat % 2 === 0) kFlat += (rx >= kFlat * half ? 1 : -1);
    r.flatX = kFlat * half;
    r.flatSet = true;
  }

  function updateRagdolls(dt) {
    for (let i = ragdolls.length - 1; i >= 0; i--) {
      const r = ragdolls[i];
      r.life += dt;
      r.floorY = floorAtXZ(r.x, r.z, r.floorY + 0.2);
      const grounded = r.y <= r.floorY + 0.24 && Math.abs(r.vy) < 0.8 && r.hits > 0;
      if (grounded && !r.flatSet) pickFlatRoll(r);
      r.grounded = grounded;
      if (!grounded) {
        r.vy -= 21 * dt;
        const wantX = r.x + r.vx * dt, wantZ = r.z + r.vz * dt;
        const [nx, nz] = resolveCircle(wantX, wantZ, 0.38, r.floorY);
        if (Math.abs(nx - wantX) > 1e-4) { r.vx = -r.vx * 0.42; r.wz *= 0.7; }
        if (Math.abs(nz - wantZ) > 1e-4) { r.vz = -r.vz * 0.42; r.wx *= 0.7; }
        r.x = nx; r.z = nz;
        r.y += r.vy * dt;
        r.group.rotation.x += r.wx * dt;
        r.group.rotation.y += r.wy * dt;
        r.group.rotation.z += r.wz * dt;
        if (r.y <= r.floorY + 0.22) {
          r.y = r.floorY + 0.22;
          r.hits++;
          if (r.vy < -1.6) {
            r.vy = -r.vy * 0.34;
            r.vx *= 0.72; r.vz *= 0.72;
            r.wx *= 0.62; r.wy *= 0.7; r.wz *= 0.62;
          } else {
            r.vy = 0; r.wx = 0; r.wy = 0; r.wz = 0;
            pickFlatRoll(r);
          }
          r.group.position.set(r.x, r.y, r.z);
        } else {
          r.group.position.set(r.x, r.y, r.z);
        }
        // Slide friction while on the floor and still bouncing.
        if (r.y <= r.floorY + 0.221) {
          const damp = Math.exp(-3.2 * dt);
          r.vx *= damp; r.vz *= damp;
        }
      } else {
        // Settled on the floor: limbs loosen, torso rolls flat, slight skid.
        const damp = Math.exp(-6.5 * dt);
        r.vx *= damp; r.vz *= damp;
        const wantX = r.x + r.vx * dt, wantZ = r.z + r.vz * dt;
        const [nx, nz] = resolveCircle(wantX, wantZ, 0.38, r.floorY);
        r.x = nx; r.z = nz;
        const k = Math.min(1, dt * 9);
        r.group.rotation.x += (r.flatX - r.group.rotation.x) * k;
        r.group.rotation.z += (0 - r.group.rotation.z) * k;
        r.wy *= Math.exp(-4 * dt);
        r.group.rotation.y += r.wy * dt;
        r.group.position.set(r.x, r.y, r.z);
      }
      const age = r.life;
      const airK = clamp(1 - age * 0.85, 0, 1) * (grounded ? 0.15 : 1);
      poseRagdollLimbs(r, age, airK);
      // Stay down as a ragdoll for a long while, then fade out over the last 1.5 s and remove.
      if (r.life > r.maxLife) {
        root.remove(r.group);
        r.dead = true;
        ragdolls.splice(i, 1);
      } else if (r.life > r.maxLife - 1.5) {
        const k = Math.max(0.01, (r.maxLife - r.life) / 1.5);
        r.group.scale.setScalar(k);
      }
    }
  }

  // ==========================================================================
  // ENTITY MANAGEMENT + ANIMATION
  // ==========================================================================
  const instances = new Map();
  const seen = new Set();

  function removeInstance(inst) {
    root.remove(inst.group);
    inst.mat && inst.mat.dispose && inst.mat.dispose();
    if (inst.kind === 1) {
      // Aura, halo and ember materials are created per Nextbot instance; dispose them with the actor.
      inst.aura?.material?.dispose?.();
      inst.auraDark?.material?.dispose?.();
      inst.emberMat?.dispose?.();
    }
    inst.nameSprite && inst.nameSprite.material && inst.nameSprite.material.dispose();
  }

  function syncName(inst, name, kind) {
    if (inst.name === name && inst.kind === kind) return;
    inst.name = name;
    const tex = getNameplateTex(name, kind).tex;
    inst.nameSprite.material.map = tex;
    inst.nameSprite.material.needsUpdate = true;
  }

  function updateHuman(inst, e, dt, time) {
    const rig = inst.rig;
    const sp = Math.max(0, num(e.sp, 0));
    if (inst.humanMixer) {
      const moving = sp > 0.2;
      const runK = clamp(sp / 5.0, 0, 1);
      if (inst.walkAction) inst.walkAction.setEffectiveWeight(moving ? 1 - runK * 0.85 : 1);
      if (inst.runAction) inst.runAction.setEffectiveWeight(moving ? runK * 0.85 : 0);
      inst.humanMixer.timeScale = moving ? 0.55 + runK * 1.35 : 0.06;
      inst.humanMixer.update(dt);
    }
    const walk = clamp(sp / 1.0, 0, 1);
    const run = clamp(sp / 5.35, 0, 1.4);
    inst.walkPhase += dt * (3.8 + Math.min(sp, 8) * 1.55);
    const ph = inst.walkPhase;
    const ex = num(e.x, 0), ez = num(e.z, 0);
    const rawHumanY = num(e.y, 0);
    const humanFloorY = floorAtXZ(ex, ez, rawHumanY);
    // Absolute world y when at/above the floor; legacy jump-only y (below the floor) is added to it.
    const humanY = rawHumanY >= humanFloorY - 0.06 ? rawHumanY : humanFloorY + rawHumanY;
    const humanAirH = Math.max(0, humanY - humanFloorY);
    const air = clamp(humanAirH / 0.12, 0, 1);
    const breathe = Math.sin(time * 1.8 + inst.phase) * 0.012;
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const amp = 0.72 * walk * (0.78 + 0.22 * run);
    // legs
    let lL = sw * amp, lR = -sw * amp;
    let kL = Math.max(0, -Math.sin(ph - 0.55)) * 1.15 * walk;
    let kR = Math.max(0, Math.sin(ph - 0.55)) * 1.15 * walk;
    // arms swing opposite the legs
    let aL = -sw * amp * 0.85, aR = sw * amp * 0.85;
    let eL = -0.22 - Math.max(0, Math.sin(ph)) * 0.55 * walk;
    let eR = -0.22 - Math.max(0, -Math.sin(ph)) * 0.55 * walk;
    if (air > 0.05) {
      lL = lL * (1 - air) + -0.4 * air;
      lR = lR * (1 - air) + 0.5 * air;
      kL = kL * (1 - air) + 0.75 * air;
      kR = kR * (1 - air) + 0.35 * air;
      aL = aL * (1 - air) + -0.85 * air;
      aR = aR * (1 - air) + 0.7 * air;
      eL = eL * (1 - air) + -0.9 * air;
      eR = eR * (1 - air) + -0.65 * air;
    }
    rig.legL.rotation.x = lL;
    rig.legR.rotation.x = lR;
    rig.legLKnee.rotation.x = kL;
    rig.legRKnee.rotation.x = kR;
    rig.armL.rotation.x = aL + Math.sin(time * 1.6 + inst.phase) * 0.025;
    rig.armR.rotation.x = aR - Math.sin(time * 1.6 + inst.phase) * 0.025;
    rig.armL.rotation.z = -0.07 - Math.abs(cw) * 0.035 * walk;
    rig.armR.rotation.z = 0.07 + Math.abs(cw) * 0.035 * walk;
    rig.armLElbow.rotation.x = eL;
    rig.armRElbow.rotation.x = eR;
    // torso bob + forward lean + slight sway
    inst.bob.position.y = Math.abs(sw) * 0.048 * walk - breathe + 0.0;
    inst.bob.rotation.x = (0.03 + 0.11 * walk * (0.65 + 0.35 * run)) * (1 - air) - 0.06 * air;
    inst.bob.rotation.z = cw * 0.028 * walk;
    rig.torso.rotation.y = sw * 0.055 * walk;
    rig.head.rotation.y = -sw * 0.035 * walk;
    rig.head.rotation.x = -0.025 + Math.sin(time * 0.9 + inst.phase) * 0.02;
    rig.hips.rotation.y = -sw * 0.045 * walk;
    // The body group sits at its world height; the blob shadow stays on the floor below it.
    inst.group.position.y = humanY;
    inst.blob.position.y = humanFloorY + 0.028 - humanY;
    inst.blob.material.opacity = 0.5 * clamp(1 - humanAirH * 0.35, 0.25, 1);
    inst.blob.scale.set(1.25 + humanAirH * 0.2, 1.45 + humanAirH * 0.2, 1);
    // shield / surge
    const shieldOn = num(e.shield, 0) > 0;
    inst.shield.visible = shieldOn;
    if (shieldOn) {
      rig.shieldSpin = (rig.shieldSpin || 0) + dt;
      inst.shield.rotation.y = rig.shieldSpin * 0.5;
      const pulse = 1 + Math.sin(time * 5.5 + inst.phase) * 0.025;
      inst.shield.scale.setScalar(pulse);
    }
    const surgeOn = num(e.surge, 0) > 0;
    inst.surge.visible = surgeOn;
    if (surgeOn) {
      inst.surgeR1.rotation.z = time * 2.6;
      inst.surgeR2.rotation.z = -time * 3.4;
      const s = 0.86 + Math.sin(time * 7 + inst.phase) * 0.08;
      inst.surge.scale.set(s, 1, s);
    }
  }

  function updateNextbot(inst, e, camera, dt, time) {
    const px = num(e.x), pz = num(e.z, 0);
    // Use the visible world height so a nextbot falling off a deck keeps its fake shadow on the
    // floor below until it lands.
    const worldY = inst.group.position.y;
    const nbFloorY = floorAtXZ(px, pz, worldY);
    const nbAirH = Math.max(0, worldY - nbFloorY);
    inst.phase += dt * 2.0;
    const t = time + inst.phase;
    const lungeTarget = e.lunge ? 1 : 0;
    inst.lungeK += (lungeTarget - inst.lungeK) * Math.min(1, dt * 10);
    const lk = inst.lungeK;
    const bobY = Math.sin(t * 3.2) * 0.055 + Math.abs(Math.sin(t * 6.4)) * 0.025;
    inst.billboard.position.y = bobY + lk * 0.14;
    inst.billboard.rotation.z = Math.sin(t * 2.1) * 0.016;
    const sc = 1 + lk * 0.055;
    inst.billboard.scale.set(sc, sc, 1);
    // face the camera horizontally
    if (camera && camera.position) {
      const ang = Math.atan2(camera.position.x - px, camera.position.z - pz);
      inst.group.rotation.y = ang;
    }
    const isDefault = inst.isDefault;
    inst.aura.material.opacity = (isDefault ? 0.4 : 0.18) + Math.sin(t * 4.2) * 0.08 + lk * 0.35;
    inst.auraDark.material.opacity = (isDefault ? 0.18 : 0.07) + Math.sin(t * 2.7) * 0.05 + lk * 0.2;
    const ap = 1 + Math.sin(t * 3.9) * 0.04 + lk * 0.12;
    inst.aura.scale.set(Math.max(2.2, inst.w * 1.72) * ap, Math.max(2.6, inst.h * 1.34) * ap, 1);
    inst.ember.rotation.y = t * 0.6;
    inst.emberMat.opacity = (isDefault ? 0.3 : 0.16) + lk * 0.35;
    inst.ember.scale.setScalar(1.35 + lk * 0.6 + Math.sin(t * 3.1) * 0.06);
    // billboard gloss / brightness reaction to lunge
    if (isDefault) inst.mat.color.setRGB(1 + lk * 0.25, 1 - lk * 0.08, 1 - lk * 0.08);
    // smoke wisps
    if (isDefault) {
      for (let i = 0; i < inst.puffs.length; i++) {
        const s = inst.puffs[i];
        const a = t * (0.55 + i * 0.07) + i * 1.7;
        const rad = Math.max(0.85, inst.w * 0.55) + Math.sin(t * 1.3 + i) * 0.25;
        s.position.set(Math.cos(a) * rad, 0.35 + ((i * 0.61 + t * 0.22) % 1) * (inst.h * 0.9), Math.sin(a) * rad * 0.55 - 0.15);
        const ss = 0.9 + Math.sin(t * 1.7 + i * 2.2) * 0.25;
        s.scale.set(ss, ss, 1);
      }
    }
    inst.blob.position.y = 0.028 - nbAirH;
    inst.blob.material.opacity = 0.56;
    inst.blob.scale.set(Math.max(1.4, inst.w * 0.82 + 0.5), 1.15, 1);
  }

  function syncEntities(entities, localId, camera, dt) {
    const step = clamp(num(dt, 0.016), 0, 0.06);
    actorClock = timeNow;
    seen.clear();
    if (Array.isArray(entities)) {
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (!e || e.id == null) continue;
        seen.add(e.id);
        const kind = e.kind === 1 ? 1 : 0;
        const charId = kind === 0 ? String(e.char || '') : '';
        let inst = instances.get(e.id);
        if (inst && (inst.kind !== kind || (kind === 0 && inst.charId !== charId))) {
          // role or character changed: rebuild the visual
          removeInstance(inst);
          instances.delete(e.id);
          inst = null;
        }
        if (!inst) {
          inst = kind === 1 ? createNextbot(e.id, e.name || 'NEXTBOT') : createHuman(e.id, e.name || 'GUEST', charId);
          instances.set(e.id, inst);
        }
        const x = num(e.x), z = num(e.z), y = num(e.y, 0), yaw = num(e.yaw, 0);
        const hidden = (e.hiddenLocker != null && e.hiddenLocker >= 0) || !!e.dead;
        inst.group.visible = !hidden;
        inst.group.position.x = x;
        inst.group.position.z = z;
        inst.group.rotation.y = yaw;
        syncName(inst, String(e.name || (kind === 1 ? 'NEXTBOT' : 'GUEST')).slice(0, 16), kind);
        if (kind === 0) {
          updateHuman(inst, e, step, timeNow);
        } else {
          // Follow the active map's floor height (ramps, upper decks, lower levels). The simulation
          // sends the walkable floor height (or an absolute world height while airborne); ease onto
          // ramps and fall with gravity off ledges so a nextbot never pops down a storey in one frame.
          const targetY = y !== 0 ? y : floorAtXZ(x, z, 0);
          let visY = inst.visY;
          const jumped = inst.lastX == null || Math.abs(x - inst.lastX) + Math.abs(z - inst.lastZ) > 3;
          if (visY == null || jumped || targetY - visY > 2.0) {
            visY = targetY; inst.visVy = 0; // spawn, respawn or teleport: snap to the new floor
          } else if (targetY < visY - 0.55) {
            // Walked off a ledge: drop under gravity instead of snapping to the lower deck.
            inst.visVy = (inst.visVy || 0) - 21 * step;
            visY += inst.visVy * step;
            if (visY <= targetY) { visY = targetY; inst.visVy = 0; }
          } else {
            // Ramp / small step: follow the floor quickly.
            inst.visVy = 0;
            visY += (targetY - visY) * Math.min(1, step * 22);
            if (Math.abs(targetY - visY) < 0.002) visY = targetY;
          }
          inst.visY = visY;
          inst.lastX = x; inst.lastZ = z;
          inst.group.position.y = visY;
          refreshNextbotTexture(inst, e.img || '', e.nb || '');
          updateNextbot(inst, e, camera, step, timeNow);
        }
        recentActorY.set(e.id, { x, z, y: inst.group.position.y, t: actorClock });
      }
    }
    for (const [id, inst] of instances) {
      if (!seen.has(id)) {
        removeInstance(inst);
        instances.delete(id);
      }
    }
    // Bound the height cache: drop entries that have been stale for a few seconds.
    if (recentActorY.size > 24) {
      for (const [id, a] of recentActorY) if (actorClock - a.t > 3) recentActorY.delete(id);
    }
  }

  // ==========================================================================
  // PUBLIC UPDATE LOOP
  // ==========================================================================
  let timeNow = 0;
  function update(dt, time) {
    const step = clamp(num(dt, 0.016), 0, 0.06);
    timeNow = num(time, timeNow + step);
    actorClock = timeNow;
    updateOrbs(step, timeNow);
    updatePups(step, timeNow);
    updateParticles(step);
    updateRings(step);
    updateStreaks(step);
    updateRagdolls(step);
    // Gentle idle animation for human instances when syncEntities isn't called every frame.
    for (const inst of instances.values()) {
      if (inst.kind === 0 && inst.group.visible) {
        const shieldOn = inst.shield.visible;
        if (shieldOn) {
          inst.shield.rotation.y += step * 0.5;
        }
      }
    }
  }

  return {
    syncOrbs,
    syncPowerups,
    syncEntities,
    burst,
    slamFx,
    lungeFx,
    spawnRagdoll,
    update,
  };
}
