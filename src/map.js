// Multi-map layout registry: shared builder for geometry, collision, lockers, navigation and spawns.
// Coordinates: x = east, z = south. Standard arenas are 56 x 56 with a 1 m nav grid; a def can ask
// for a larger square via def.size (even metres, up to MAX_GRID) and gets a grid of that size.
import annexDef from './maps/annex.js';
import foundryDef from './maps/foundry.js';
import atriumDef from './maps/atrium.js';
import { GENERATED_DEFS, ARENA_MANIFEST, ZONE_NAMES } from './maps/generated.js';
import { FEATURED_DEFS, FEATURED_IDS } from './maps/featured.js';
export { ZONE_NAMES };

export const HALF = 28;
export const SIZE = 56;
export const WALL_H = 4.7;
export const DOOR_H = 3.15;
export const FLOOR_Y = 0;
export const ORBS_TO_WIN = 30;
export const ACTIVE_ORBS = 6;
export const GRID_N = 56;
export const MAX_GRID = 384;
const WALK_LV_MAX = 4; // stacked walkable floor heights remembered per nav cell on multi-level maps

export const DEFAULT_MAP_ID = 'annex';
export const MAP_INFO = [];
const MAPS = Object.create(null);
const DEFS = Object.create(null);

// Deterministic POI selection for generated arenas: spread spawns, Nextbots and powerups
// over the open nav cells of whatever floor plan was built.
function seedFrom(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function labelWalk(walk, n = GRID_N) {
  const total = n * n;
  const label = new Int32Array(total).fill(-1);
  const q = new Int32Array(total);
  let mainLabel = -1, bestSize = 0, cid = 0;
  for (let s = 0; s < total; s++) {
    if (!walk[s] || label[s] !== -1) continue;
    let head = 0, tail = 0;
    q[tail++] = s; label[s] = cid;
    while (head < tail) {
      const cur = q[head++], cx = cur % n, cz = (cur / n) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const ni = nz * n + nx;
        if (!walk[ni] || label[ni] !== -1) continue;
        label[ni] = cid; q[tail++] = ni;
      }
    }
    if (tail > bestSize) { bestSize = tail; mainLabel = cid; }
    cid++;
  }
  return { label, mainLabel };
}

function mainWalkMask(walk, n = GRID_N) {
  const { label, mainLabel } = labelWalk(walk, n);
  const mask = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (label[i] === mainLabel) mask[i] = 1;
  return mask;
}

// Same tie-break order as map-test's nearestWalkable: if the containing cell is blocked, scan rings
// z-first / x-second and keep the first closest cell.
function nearestWalkOn(walk, x, z, n = GRID_N, origin = -28) {
  const ix = Math.max(0, Math.min(n - 1, Math.floor(x - origin)));
  const iz = Math.max(0, Math.min(n - 1, Math.floor(z - origin)));
  if (walk[iz * n + ix]) return { ix, iz };
  for (let r = 1; r <= 9; r++) {
    let best = null, bestD = 1e9;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        if (!walk[nz * n + nx]) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = { ix: nx, iz: nz }; }
      }
    }
    if (best) return best;
  }
  return null;
}

function fillProceduralPOIs(def, map) {
  const rng = rngFrom(seedFrom(def.id + ':poi'));
  const gn = map.gridN || GRID_N;
  const mask = mainWalkMask(map.walk, gn);
  const spots = map.floorSpots.filter((c) => mask[c.iz * gn + c.ix]);
  const open = map.openCells.filter((c) => mask[c.iz * gn + c.ix] && !map.lockers.some((l) => Math.hypot(c.x - l.frontX, c.z - l.frontZ) < 2.1));
  const pool = open.length >= 24 ? open : spots;
  const chosen = [];
  const dmin = (p, list) => { let m = 1e9; for (const q of list) m = Math.min(m, Math.hypot(p.x - q.x, p.z - q.z)); return m; };
  const pickSpread = (src, list, count, sample = 42) => {
    if (!src.length) return;
    const first = src[Math.floor(rng() * src.length)];
    list.push({ x: first.x, z: first.z });
    while (list.length < count) {
      let best = null, bestScore = -Infinity;
      for (let k = 0; k < sample; k++) {
        const c = src[Math.floor(rng() * src.length)];
        if (list.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 1.4)) continue;
        const score = dmin(c, list) + rng() * 1.4;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (!best) { best = src[Math.floor(rng() * src.length)]; }
      if (list.some((q) => q.x === best.x && q.z === best.z)) break;
      list.push({ x: best.x, z: best.z });
    }
  };
  const grow = Math.max(1, Math.round((map.size || SIZE) / 56));
  const spawns = [];
  pickSpread(spots, spawns, 14 * grow, 46);
  chosen.push(...spawns);

  const powerups = [];
  const pupPool = pool.filter((c) => !spawns.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 2.2));
  pickSpread(pupPool.length >= 20 ? pupPool : pool, powerups, 12 * grow, 46);
  chosen.push(...powerups);

  const nextbots = [];
  const farFromSpawns = (c) => { let m = 1e9; for (const s of spawns) m = Math.min(m, Math.hypot(s.x - c.x, s.z - c.z)); return m; };
  for (let k = 0; k < 4 * grow; k++) {
    let best = null, bestScore = -Infinity;
    for (let t = 0; t < 60; t++) {
      const c = pool[Math.floor(rng() * pool.length)];
      let score = farFromSpawns(c);
      if (nextbots.length) { for (const q of nextbots) score = Math.min(score, Math.hypot(q.x - c.x, q.z - c.z) * 1.15); }
      if (powerups.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 1.6)) score *= 0.4;
      score += rng() * 0.5;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best) nextbots.push({ x: best.x, z: best.z });
  }
  // Guarantee the minimum counts even on an unusually tight floor plan.
  for (const c of spots) { if (spawns.length >= 10 * grow) break; if (!spawns.some((q) => q.x === c.x && q.z === c.z)) spawns.push(c); }
  for (const c of pool) { if (powerups.length >= 8 * grow) break; if (!powerups.some((q) => q.x === c.x && q.z === c.z)) powerups.push(c); }
  for (const c of pool) { if (nextbots.length >= 3 * grow) break; if (!nextbots.some((q) => q.x === c.x && q.z === c.z)) nextbots.push(c); }
  return { spawns, nextbots, powerups };
}

function previewFromDef(def) {
  const p = def.palette || {};
  const size = Math.min(MAX_GRID, Math.max(GRID_N, Math.round((def.size || SIZE) / 2) * 2));
  return {
    rooms: (def.rooms || []).map((r) => ({ x1: r.x1, x2: r.x2, z1: r.z1, z2: r.z2, accent: r.accent, fill: r.fill })),
    corridor: (def.corridor || []).map((c) => ({ x1: c.x1, x2: c.x2, z1: c.z1, z2: c.z2 })),
    bgTop: p.bgTop || '#070912', bgBottom: p.bgBottom || '#141b3a',
    corridorColor: p.corridor || '#16323a', hatchLine: p.hatchLine || '#ffb23e',
    span: size, min: -size / 2 - 0.25,
  };
}

function registerDef(def) {
  DEFS[def.id] = def;
  const preview = def.preview || previewFromDef(def);
  def.preview = preview;
  MAP_INFO.push({
    id: def.id, name: def.name, shortName: def.shortName || def.name, tagline: def.tagline || '',
    subtitle: def.subtitle || '', blurb: def.blurb || '', theme: def.theme || 'annex', accent: def.accent || '#ff8a5c',
    zone: def.zone || 'MINI ARENAS', zoneIndex: def.zoneIndex == null ? -1 : def.zoneIndex,
    category: def.category === 'featured' ? 'featured' : 'mini',
    navmap: def.navmap !== false,
    preview,
  });
}

// Live facade arrays. They are cleared and repopulated in place on setActiveMap() so every
// module that imported them by reference always sees the active arena's data.
export const ROOMS = [];
export const CORRIDOR = [];
export const WALL_PIECES = [];
export const DOOR_FRAMES = [];
export const FURNITURE = [];
export const LOCKERS = [];
export const COLLIDERS = [];
export const OPEN_CELLS = [];
export const FLOOR_SPOTS = [];
export const SPAWN_POINTS = [];
export const NEXTBOT_SPAWNS = [];
export const POWERUP_SPOTS = [];

const MAX_CELLS = MAX_GRID * MAX_GRID;

function replaceArray(target, source) {
  target.length = 0;
  for (let i = 0; i < source.length; i++) target.push(source[i]);
}

// ---------------------------------------------------------------------------
// Pure collision helpers (operate on an explicit collider list so the builder
// can compute spawn/nav data before the map is registered).
// ---------------------------------------------------------------------------
export function circleHitsBox(x, z, r, b) {
  const cx = Math.max(b.x1, Math.min(x, b.x2));
  const cz = Math.max(b.z1, Math.min(z, b.z2));
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

// Multi-level collision: boxes may carry a y band {y1,y2}. A mover with feet at `feet` has a body band
// [feet + 0.25, feet + 1.75]; it only collides with boxes whose y band overlaps that. Boxes without y1/y2
// (all original flat maps) always block, so their behaviour is unchanged.
const BODY_LO = 0.25, BODY_HI = 1.6;
function boxBlocks(b, feet) {
  if (b.y1 === undefined || b.y2 === undefined) return true;
  const f = feet == null ? 0 : feet;
  return b.y1 < f + BODY_HI && b.y2 > f + BODY_LO;
}
function isFreeOn(colliders, x, z, r = 0.45, bound = 27.25, hash = null, feet = null) {
  if (x < -bound + r || x > bound - r || z < -bound + r || z > bound - r) return false;
  if (hash) {
    gatherCandidates(hash, x, z, r, _cand);
    for (let k = 0; k < _cand.length; k++) {
      const b = colliders[_cand[k]];
      if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
      if (!boxBlocks(b, feet)) continue;
      if (circleHitsBox(x, z, r, b)) return false;
    }
    return true;
  }
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
    if (!boxBlocks(b, feet)) continue;
    if (circleHitsBox(x, z, r, b)) return false;
  }
  return true;
}

// Spatial hash (8 m buckets) over a collider list. Colliders are registered with a 1.25 m
// margin (the largest collision query radius) so ordinary queries only touch a few buckets.
const HASH_CELL = 8, HASH_OFF = 512, HASH_R = 1.25, HASH_STRIDE = 2048;
const _cand = [];
function buildColliderHash(colliders) {
  const cells = new Map();
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const gx0 = Math.floor((b.x1 - HASH_R) / HASH_CELL), gx1 = Math.floor((b.x2 + HASH_R) / HASH_CELL);
    const gz0 = Math.floor((b.z1 - HASH_R) / HASH_CELL), gz1 = Math.floor((b.z2 + HASH_R) / HASH_CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = (gx + HASH_OFF) * HASH_STRIDE + (gz + HASH_OFF);
        let list = cells.get(key);
        if (!list) { list = []; cells.set(key, list); }
        list.push(i);
      }
    }
  }
  return { cells, stamp: 0, marks: new Int32Array(colliders.length) };
}
function gatherCandidates(hash, x, z, r, out) {
  out.length = 0;
  hash.stamp++;
  const st = hash.stamp, marks = hash.marks, cells = hash.cells;
  const gx0 = Math.floor((x - r) / HASH_CELL), gx1 = Math.floor((x + r) / HASH_CELL);
  const gz0 = Math.floor((z - r) / HASH_CELL), gz1 = Math.floor((z + r) / HASH_CELL);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const list = cells.get((gx + HASH_OFF) * HASH_STRIDE + (gz + HASH_OFF));
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const ci = list[k];
        if (marks[ci] === st) continue;
        marks[ci] = st;
        out.push(ci);
      }
    }
  }
  return out;
}

function resolveCircleOn(colliders, x, z, r, bound = 27.25, hash = null, feet = null) {
  const total = colliders.length;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const count = hash ? gatherCandidates(hash, x, z, r, _cand).length : total;
    for (let k = 0; k < count; k++) {
      const b = hash ? colliders[_cand[k]] : colliders[k];
      if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
      if (!boxBlocks(b, feet)) continue;
      const cx = Math.max(b.x1, Math.min(x, b.x2));
      const cz = Math.max(b.z1, Math.min(z, b.z2));
      let dx = x - cx;
      let dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        const push = r - d + 0.0005;
        x += (dx / d) * push;
        z += (dz / d) * push;
      } else {
        const left = x - b.x1;
        const right = b.x2 - x;
        const top = z - b.z1;
        const bottom = b.z2 - z;
        const m = Math.min(left, right, top, bottom);
        if (m === left) x = b.x1 - r - 0.0005;
        else if (m === right) x = b.x2 + r + 0.0005;
        else if (m === top) z = b.z1 - r - 0.0005;
        else z = b.z2 + r + 0.0005;
      }
      moved = true;
    }
    if (!moved) break;
  }
  const lim = bound - r;
  x = Math.max(-lim, Math.min(lim, x));
  z = Math.max(-lim, Math.min(lim, z));
  return [x, z];
}

// ---------------------------------------------------------------------------
// Wall partitioning
// ---------------------------------------------------------------------------
function partitionWall(def) {
  const pieces = [];
  const frames = [];
  const ops = [...(def.openings || [])].sort((a, b) => a[0] - b[0]);
  let cursor = def.from;
  for (const [a, b] of ops) {
    if (a > cursor + 0.001) pieces.push({ ...def, from: cursor, to: a, y1: 0, y2: def.h, solid: true });
    pieces.push({ ...def, from: a, to: b, y1: DOOR_H, y2: def.h, solid: false, lintel: true });
    frames.push({ ...def, from: a, to: b, height: DOOR_H });
    cursor = b;
  }
  if (cursor < def.to - 0.001) pieces.push({ ...def, from: cursor, to: def.to, y1: 0, y2: def.h, solid: true });
  // Collision y band for multi-level walls: def.yBase lifts the wall to its floor level (default 0).
  const yb = Number.isFinite(def.yBase) ? def.yBase : 0;
  for (const p of pieces) { p.cy1 = yb + p.y1; p.cy2 = yb + p.y2; }
  return { pieces, frames };
}

function buildMapFromDef(def) {
  const size = Math.min(MAX_GRID, Math.max(GRID_N, Math.round((def.size || SIZE) / 2) * 2));
  const gridN = size, origin = -size / 2, bound = size / 2 - 0.75, cellN = gridN * gridN;
  const rooms = def.rooms.map((r) => ({ ...r }));
  const corridor = def.corridor.map((c) => ({ ...c }));

  const wallPieces = [];
  const doorFrames = [];
  for (const wd of def.wallDefs) {
    const { pieces, frames } = partitionWall(wd);
    wallPieces.push(...pieces);
    doorFrames.push(...frames);
  }

  const furniture = def.furniture.map((f) => ({ ...f }));
  const lockers = def.lockers.map((l, id) => {
    const out = {
      ...l,
      id,
      f: [l.f[0], l.f[1]],
      yaw: Math.atan2(l.f[0], l.f[1]),
      frontX: l.x + l.f[0] * 0.95,
      frontZ: l.z + l.f[1] * 0.95,
      outX: l.x + l.f[0] * 1.05,
      outZ: l.z + l.f[1] * 1.05,
    };
    const halfW = 0.58;
    const halfD = 0.36;
    out.box = Math.abs(l.f[0]) > 0.5
      ? { x1: l.x - halfD, z1: l.z - halfW, x2: l.x + halfD, z2: l.z + halfW }
      : { x1: l.x - halfW, z1: l.z - halfD, x2: l.x + halfW, z2: l.z + halfD };
    return out;
  });

  const computeNav = () => {
    const colliders = [];
    for (const p of wallPieces) {
      if (!p.solid) continue;
      const yb = { y1: p.cy1, y2: p.cy2 };
      if (p.axis === 'x') colliders.push({ x1: p.from, z1: p.at - p.t / 2, x2: p.to, z2: p.at + p.t / 2, kind: p.outer ? 'outer' : 'wall', ref: null, ...yb });
      else colliders.push({ x1: p.at - p.t / 2, z1: p.from, x2: p.at + p.t / 2, z2: p.to, kind: p.outer ? 'outer' : 'wall', ref: null, ...yb });
    }
    for (let i = 0; i < furniture.length; i++) {
      const f = furniture[i];
      f.collider = false;
      if (f.collide === false) continue;
      // Rotated props collide with their axis-aligned bounding box (visuals use the true ry).
      const ca = Math.abs(Math.cos(f.ry || 0)), sa = Math.abs(Math.sin(f.ry || 0));
      const hw = (f.w * ca + f.d * sa) / 2;
      const hd = (f.w * sa + f.d * ca) / 2;
      const fy = Number.isFinite(f.y) ? { y1: f.y + 0.05, y2: f.y + (f.h || 1.6) } : {};
      colliders.push({ x1: f.x - hw, z1: f.z - hd, x2: f.x + hw, z2: f.z + hd, kind: 'prop', ref: i, ...fy });
      f.collider = true;
    }
    for (const l of lockers) {
      const ly = Number.isFinite(l.y) ? { y1: l.y + 0.05, y2: l.y + 2.2 } : {};
      colliders.push({ x1: l.box.x1, z1: l.box.z1, x2: l.box.x2, z2: l.box.z2, kind: 'locker', ref: l.id, ...ly });
    }
    // Solid boxes: 2D building footprints (flat maps) or y-banded wall / prop boxes (multi-level maps).
    for (const b of def.solidBoxes || []) {
      const yb = b.y1 !== undefined ? { y1: b.y1, y2: b.y2 } : {};
      colliders.push({ x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2, kind: b.kind || 'block', ref: null, ...yb });
    }
    const hash = buildColliderHash(colliders);

    // Navigation grid. Walk cells clear a 0.62 radius; open cells (for orbs/spawns) clear 1.05.
    // Multi-level maps (def.floorLevelsAt) mark a cell walkable when any floor level at that cell is free;
    // ramps and stairs connect the levels in this 2D grid while movers follow map.floorAt for their height.
    const flLevels = typeof def.floorLevelsAt === 'function' ? def.floorLevelsAt : null;
    const walk = new Uint8Array(cellN);
    // Multi-level maps: remember the walkable floor height(s) of every cell so A* only moves
    // between cells that share a floor height (or a ramp step); a 2D-only grid would route
    // through an upper-deck cell as if it were on the main floor.
    const walkLv = flLevels ? new Float32Array(cellN * WALK_LV_MAX).fill(NaN) : null;
    const openCells = [];
    for (let iz = 0; iz < gridN; iz++) {
      const z = origin + iz + 0.5;
      for (let ix = 0; ix < gridN; ix++) {
        const x = origin + ix + 0.5;
        let ok = false, open = false, openY = null;
        if (flLevels) {
          const lv = flLevels(x, z);
          let nLv = 0;
          for (let k = 0; k < lv.length; k++) {
            const fy = lv[k];
            if (isFreeOn(colliders, x, z, 0.62, bound, hash, fy)) {
              ok = true;
              if (nLv < WALK_LV_MAX) walkLv[(iz * gridN + ix) * WALK_LV_MAX + nLv++] = fy;
              if (openY === null && isFreeOn(colliders, x, z, 1.05, bound, hash, fy)) openY = fy;
            }
          }
          // Core/orb spots on multi-level maps stay on the main floor (|y| <= 1 m); upper/lower
          // decks still hold lockers, powerups and Nextbot spawns placed explicitly in the map def.
          if (openY !== null && Math.abs(openY) <= 1.0) open = true;
        } else {
          ok = isFreeOn(colliders, x, z, 0.62, bound, hash, 0);
          if (ok && isFreeOn(colliders, x, z, 1.05, bound, hash, 0)) { open = true; openY = 0; }
        }
        walk[iz * gridN + ix] = ok ? 1 : 0;
        if (open) openCells.push({ x, z, ix, iz, y: openY || 0 });
      }
    }
    // On flat maps, drop spots that sit in a sealed pocket of the nav grid (e.g. closed-off
    // building interiors): cores and bots must never be placed where nobody can walk.
    const reach = walkLv ? null : mainWalkMask(walk, gridN);
    const floorSpots = openCells.filter((c) => {
      if (reach && !reach[c.iz * gridN + c.ix]) return false;
      for (const l of lockers) {
        if (Math.hypot(c.x - l.frontX, c.z - l.frontZ) < 1.9) return false;
      }
      return true;
    });
    return { colliders, walk, walkLv, openCells, floorSpots, hash };
  };
  let nav = computeNav();

  const map = {
    id: def.id,
    name: def.name,
    shortName: def.shortName || def.name,
    tagline: def.tagline || '',
    subtitle: def.subtitle || '',
    blurb: def.blurb || '',
    theme: def.theme || 'annex',
    accent: def.accent || '#ff8a5c',
    corridorFloor: def.corridorFloor || 'terrazzo',
    palette: { ...(def.palette || {}) },
    signs: (def.signs || []).map((s) => ({ ...s })),
    hangingSigns: (def.hangingSigns || []).map((s) => ({ ...s })),
    size, gridN, origin, bound, cellN,
    rooms,
    corridor,
    wallPieces,
    doorFrames,
    furniture,
    lockers,
    featured: def.featured || '',
    city: def.city || null,
    mall: def.mall || null,
    floorAt: typeof def.floorAt === 'function' ? def.floorAt : null,
    floorLevelsAt: typeof def.floorLevelsAt === 'function' ? def.floorLevelsAt : null,
    waterAt: typeof def.waterAt === 'function' ? def.waterAt : null,
    playerRadius: (typeof def.playerRadius === 'number' && Number.isFinite(def.playerRadius) && def.playerRadius > 0) ? def.playerRadius : null,
    nextbotIce: !!def.nextbotIce,
    nextbotRoster: Array.isArray(def.nextbotRoster) ? def.nextbotRoster.slice() : null,
    open: def.open || null,
    category: def.category === 'featured' ? 'featured' : 'mini',
    navmap: def.navmap !== false,
    decor: def.decor || null,
    colliders: nav.colliders,
    hash: nav.hash,
    walk: nav.walk,
    walkLv: nav.walkLv,
    openCells: nav.openCells,
    floorSpots: nav.floorSpots,
    spawnPoints: [],
    nextbotSpawns: [],
    powerupSpots: [],
  };

  if (def.proceduralPOI) {
    // Safety pass: if any locker front/exit ends up cut off by a prop cluster, drop the nearest
    // prop in that room and rebuild nav until every locker is on the main walk component.
    for (let pass = 0; pass < 24; pass++) {
      const { label, mainLabel } = labelWalk(nav.walk, gridN);
      let badLocker = null;
      for (const l of lockers) {
        for (const [px, pz] of [[l.frontX, l.frontZ], [l.outX, l.outZ]]) {
          const c = nearestWalkOn(nav.walk, px, pz, gridN, origin);
          const dist = c ? Math.hypot(origin + c.ix + 0.5 - px, origin + c.iz + 0.5 - pz) : 99;
          if (!c || label[c.iz * gridN + c.ix] !== mainLabel || dist > 1.28) { badLocker = l; break; }
        }
        if (badLocker) break;
      }
      if (!badLocker) break;
      let best = -1, bestD = 1e9;
      for (let i = 0; i < furniture.length; i++) {
        const f = furniture[i];
        if (f.collide === false) continue;
        const sameRoom = f.room && badLocker.room && f.room === badLocker.room;
        const d = Math.hypot(f.x - badLocker.frontX, f.z - badLocker.frontZ) + (sameRoom ? 0 : 12);
        if (d < bestD && d < 18) { bestD = d; best = i; }
      }
      if (best < 0) break;
      furniture.splice(best, 1);
      nav = computeNav();
      map.colliders = nav.colliders;
      map.hash = nav.hash;
      map.walk = nav.walk;
      map.walkLv = nav.walkLv;
      map.openCells = nav.openCells;
      map.floorSpots = nav.floorSpots;
    }
  }

  const pois = def.proceduralPOI ? fillProceduralPOIs(def, map) : null;
  const levelOf = (p) => (Number.isFinite(p.y) ? p.y : 0);
  map.spawnPoints = (pois ? pois.spawns : def.spawnPoints).map((p) => ({
    x: p.x, z: p.z, y: levelOf(p), free: isFreeOn(nav.colliders, p.x, p.z, 0.55, bound, nav.hash, levelOf(p)),
  }));
  map.nextbotSpawns = (pois ? pois.nextbots : def.nextbotSpawns).map((p) => ({
    x: p.x, z: p.z, y: levelOf(p), free: isFreeOn(nav.colliders, p.x, p.z, 0.66, bound, nav.hash, levelOf(p)),
  }));
  map.powerupSpots = (pois ? pois.powerups : def.powerupSpots).map((p) => ({
    x: p.x, z: p.z, y: levelOf(p), free: isFreeOn(nav.colliders, p.x, p.z, 0.8, bound, nav.hash, levelOf(p)),
  }));
  return map;
}

// Register all arena definitions in display order; collision/nav builds are lazy per arena.
registerDef(annexDef);
registerDef(foundryDef);
registerDef(atriumDef);
for (const manifest of ARENA_MANIFEST) {
  const def = GENERATED_DEFS.find((d) => d.id === manifest.id);
  if (def) {
    def.preview = manifest.preview;
    def.zoneIndex = manifest.zoneIndex + 1;
    registerDef(def);
  }
}
// Featured maps are appended after the legacy roster so existing ids stay stable.
for (const def of FEATURED_DEFS) registerDef(def);
export const FEATURED_MAP_IDS = FEATURED_IDS.slice();
export const MAP_IDS = MAP_INFO.map((m) => m.id);
export const MAP_COUNT = MAP_IDS.length;

let activeMap = null;

export function normalizeMapId(id) {
  return typeof id === 'string' && DEFS[id] ? id : DEFAULT_MAP_ID;
}

export function getMap(id) {
  if (id === undefined || id === null) return activeMap || getMap(DEFAULT_MAP_ID);
  const key = typeof id === 'string' && DEFS[id] ? id : DEFAULT_MAP_ID;
  if (!MAPS[key]) MAPS[key] = buildMapFromDef(DEFS[key]);
  return MAPS[key];
}

export function getActiveMap() {
  return activeMap;
}

export function setActiveMap(id) {
  const next = getMap(normalizeMapId(id));
  activeMap = next;
  replaceArray(ROOMS, next.rooms);
  replaceArray(CORRIDOR, next.corridor);
  replaceArray(WALL_PIECES, next.wallPieces);
  replaceArray(DOOR_FRAMES, next.doorFrames);
  replaceArray(FURNITURE, next.furniture);
  replaceArray(LOCKERS, next.lockers);
  replaceArray(COLLIDERS, next.colliders);
  replaceArray(OPEN_CELLS, next.openCells);
  replaceArray(FLOOR_SPOTS, next.floorSpots);
  replaceArray(SPAWN_POINTS, next.spawnPoints);
  replaceArray(NEXTBOT_SPAWNS, next.nextbotSpawns);
  replaceArray(POWERUP_SPOTS, next.powerupSpots);
  return next.id;
}

// ---------------------------------------------------------------------------
// Active-map collision facade
// ---------------------------------------------------------------------------
// isFree without an explicit height checks every walkable floor level of the active map (multi-level maps);
// with `feet` it checks the mover's body band at that height. Flat maps always use y = 0.
export function isFree(x, z, r = 0.45, feet) {
  if (feet !== undefined) return isFreeOn(activeMap.colliders, x, z, r, activeMap.bound, activeMap.hash, feet);
  if (activeMap.floorLevelsAt) {
    const lv = activeMap.floorLevelsAt(x, z);
    if (lv.length) {
      for (let k = 0; k < lv.length; k++) if (isFreeOn(activeMap.colliders, x, z, r, activeMap.bound, activeMap.hash, lv[k])) return true;
      return false;
    }
  }
  return isFreeOn(activeMap.colliders, x, z, r, activeMap.bound, activeMap.hash, 0);
}

export function resolveCircle(x, z, r, feet = 0) {
  return resolveCircleOn(activeMap.colliders, x, z, r, activeMap.bound, activeMap.hash, feet);
}

export function lineClear(x1, z1, x2, z2, r = 0.5, feet) {
  return lineClearOn(activeMap, x1, z1, x2, z2, r, feet);
}

// ---------------------------------------------------------------------------
// Navigation (A* on the active map's walk grid, shared scratch buffers)
// ---------------------------------------------------------------------------
function cellCenter(origin, i) {
  return origin + i + 0.5;
}
function toCell(v, map) {
  const n = (map && map.gridN) || GRID_N, origin = (map && map.origin != null) ? map.origin : -28;
  return Math.max(0, Math.min(n - 1, Math.floor(v - origin)));
}
function idx(ix, iz, n = GRID_N) {
  return iz * n + ix;
}

function nearestWalkableOn(walk, ix, iz, n = GRID_N) {
  ix = Math.max(0, Math.min(n - 1, ix));
  iz = Math.max(0, Math.min(n - 1, iz));
  if (walk[idx(ix, iz, n)]) return [ix, iz];
  for (let r = 1; r <= 9; r++) {
    let best = null;
    let bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        if (!walk[idx(nx, nz, n)]) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = [nx, nz]; }
      }
    }
    if (best) return best;
  }
  return [ix, iz];
}

class MinHeap {
  constructor() { this.a = []; }
  push(node, f, g) {
    const a = this.a;
    a.push({ node, f, g });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    if (!a.length) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

const gScore = new Float32Array(MAX_CELLS);
const cameFrom = new Int32Array(MAX_CELLS);
const seenStamp = new Int32Array(MAX_CELLS);
const doneStamp = new Int32Array(MAX_CELLS);
const fScore = new Float32Array(MAX_CELLS);
const heapPos = new Int32Array(MAX_CELLS);   // node -> heap index + 1 (0 = not queued)
const heapArr = new Int32Array(MAX_CELLS);   // binary min-heap of node ids (indexed by fScore)
let heapSize = 0;
let stampId = 0;
const DIRX = [1, -1, 0, 0, 1, 1, -1, -1];
const DIRZ = [0, 0, 1, -1, 1, -1, 1, -1];
const DIRC = [1, 1, 1, 1, 1.4142, 1.4142, 1.4142, 1.4142];

function heapPush(ni, f) {
  fScore[ni] = f;
  let pos = heapPos[ni] - 1;
  if (pos < 0) { pos = heapSize++; }
  while (pos > 0) {
    const p = (pos - 1) >> 1;
    const pn = heapArr[p];
    if (fScore[pn] <= f) break;
    heapArr[pos] = pn; heapPos[pn] = pos + 1;
    pos = p;
  }
  heapArr[pos] = ni; heapPos[ni] = pos + 1;
}

function heapPop() {
  const top = heapArr[0];
  heapPos[top] = 0;
  heapSize--;
  if (heapSize > 0) {
    const last = heapArr[heapSize];
    const f = fScore[last];
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= heapSize) break;
      let m = l;
      const r = l + 1;
      if (r < heapSize && fScore[heapArr[r]] < fScore[heapArr[l]]) m = r;
      const mn = heapArr[m];
      if (fScore[mn] >= f) break;
      heapArr[i] = mn; heapPos[mn] = i + 1;
      i = m;
    }
    heapArr[i] = last; heapPos[last] = i + 1;
  }
  return top;
}

// Straight-line clearance at one floor level. On multi-level maps the floor height is tracked along the
// segment (so a line up a ramp is tested at the ramp height); a jump of more than 1 m means the line
// crosses a ledge/void and is not walkable.
function segClearAt(map, x1, z1, x2, z2, r, startY) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.ceil(dist / 0.65)); // < 2 * r, so a thin wall can never fit between samples
  const fa = map.floorAt;
  let fy = startY;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x1 + dx * t, pz = z1 + dz * t;
    if (fa && i > 0) {
      const nf = fa(px, pz, fy);
      if (nf - fy > 1.0 || fy - nf > 1.0) return false;
      fy = nf;
    }
    if (!isFreeOn(map.colliders, px, pz, r, map.bound, map.hash, fy)) return false;
  }
  return true;
}
function lineClearOn(map, x1, z1, x2, z2, r, feet) {
  if (!map.floorAt) return segClearAt(map, x1, z1, x2, z2, r, 0);
  if (feet !== undefined && feet !== null) return segClearAt(map, x1, z1, x2, z2, r, feet);
  // No height supplied: clear if the line is walkable from any floor level at the start point.
  let starts = map.floorLevelsAt ? map.floorLevelsAt(x1, z1) : null;
  if (!starts || !starts.length) starts = [0];
  for (let k = 0; k < starts.length; k++) if (segClearAt(map, x1, z1, x2, z2, r, starts[k])) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Level-aware A* for multi-level maps (map.walkLv exists, e.g. gmmallparking).
// The search state is (cell, floor level), so stacked decks never mix: a move
// between neighbours must keep the same deck or step <= 0.8 m (ramps/escalators).
// ---------------------------------------------------------------------------
const ML_N = MAX_CELLS * WALK_LV_MAX;
let mlG = null, mlCame = null, mlSeen = null, mlDone = null, mlF = null, mlHeapPos = null, mlHeap = null;
let mlHeapSize = 0, mlStamp = 0;

function mlInit() {
  if (mlG) return;
  mlG = new Float32Array(ML_N);
  mlCame = new Int32Array(ML_N);
  mlSeen = new Int32Array(ML_N);
  mlDone = new Int32Array(ML_N);
  mlF = new Float32Array(ML_N);
  mlHeapPos = new Int32Array(ML_N);
  mlHeap = new Int32Array(ML_N);
}
function mlPush(s, f) {
  mlF[s] = f;
  let pos = mlHeapPos[s] - 1;
  if (pos < 0) pos = mlHeapSize++;
  while (pos > 0) {
    const p = (pos - 1) >> 1;
    const pn = mlHeap[p];
    if (mlF[pn] <= f) break;
    mlHeap[pos] = pn; mlHeapPos[pn] = pos + 1;
    pos = p;
  }
  mlHeap[pos] = s; mlHeapPos[s] = pos + 1;
}
function mlPop() {
  const top = mlHeap[0];
  mlHeapPos[top] = 0;
  mlHeapSize--;
  if (mlHeapSize > 0) {
    const last = mlHeap[mlHeapSize];
    const f = mlF[last];
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= mlHeapSize) break;
      let m = l;
      const r = l + 1;
      if (r < mlHeapSize && mlF[mlHeap[r]] < mlF[mlHeap[l]]) m = r;
      const mn = mlHeap[m];
      if (mlF[mn] >= f) break;
      mlHeap[i] = mn; mlHeapPos[mn] = i + 1;
      i = m;
    }
    mlHeap[i] = last; mlHeapPos[last] = i + 1;
  }
  return top;
}
// True when cell ci has a walkable floor level within 0.8 m of y0 or y1 (ramp-step tolerance).
function lvNear(walk, walkLv, ci, y0, y1) {
  if (!walk[ci]) return false;
  const base = ci * WALK_LV_MAX;
  for (let l = 0; l < WALK_LV_MAX; l++) {
    const yy = walkLv[base + l];
    if (yy !== yy) break; // NaN terminator
    if (Math.abs(yy - y0) <= 0.8 || Math.abs(yy - y1) <= 0.8) return true;
  }
  return false;
}
// Nearest walkable (cell, level) state to (ix, iz). With a finite yRef, only levels within
// 0.72 m of that height are accepted; without one, any walkable level qualifies.
function nearestStateOn(walk, walkLv, ix, iz, n, yRef) {
  ix = Math.max(0, Math.min(n - 1, ix));
  iz = Math.max(0, Math.min(n - 1, iz));
  let best = -1, bestD = Infinity;
  for (let r = 0; r <= 6; r++) {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const ci = nz * n + nx;
      if (!walk[ci]) continue;
      const base = ci * WALK_LV_MAX;
      for (let li = 0; li < WALK_LV_MAX; li++) {
        const yy = walkLv[base + li];
        if (yy !== yy) break;
        const dy = Number.isFinite(yRef) ? Math.abs(yy - yRef) : 0;
        if (Number.isFinite(yRef) && dy > 0.72) continue;
        const d = Math.hypot(dx, dz) + dy * 3;
        if (d < bestD) { bestD = d; best = base + li; }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

function findPathMultiOn(map, sx, sz, tx, tz, sy, ty) {
  mlInit();
  const walk = map.walk, walkLv = map.walkLv;
  const gn = map.gridN || GRID_N, origin = map.origin != null ? map.origin : -28, cellTotal = gn * gn;
  const startGuess = Number.isFinite(sy) ? sy : (map.floorAt ? map.floorAt(sx, sz, 0) : 0);
  const startY = map.floorAt ? +map.floorAt(sx, sz, startGuess) || 0 : startGuess;
  const sState = nearestStateOn(walk, walkLv, toCell(sx, map), toCell(sz, map), gn, startY);
  const tState = nearestStateOn(walk, walkLv, toCell(tx, map), toCell(tz, map), gn, Number.isFinite(ty) ? ty : null);
  if (sState < 0 || tState < 0) return [{ x: tx, z: tz }];
  const sCell = (sState / WALK_LV_MAX) | 0;
  const tCell = (tState / WALK_LV_MAX) | 0;
  const tY0 = walkLv[tState];
  if (sCell === tCell && Math.abs(walkLv[sState] - tY0) <= 0.8) return [{ x: tx, z: tz }];

  if (mlHeapSize) for (let i = 0; i < mlHeapSize; i++) mlHeapPos[mlHeap[i]] = 0;
  mlHeapSize = 0;
  mlStamp++;
  const six = sCell % gn, siz = (sCell / gn) | 0;
  const tix = tCell % gn, tiz = (tCell / gn) | 0;
  const sdx = Math.abs(tix - six), sdz = Math.abs(tiz - siz);
  mlSeen[sState] = mlStamp; mlDone[sState] = 0; mlG[sState] = 0; mlCame[sState] = -1;
  mlPush(sState, sdx > sdz ? sdx + 0.4142 * sdz : sdz + 0.4142 * sdx);
  let found = -1;
  while (mlHeapSize > 0) {
    const cur = mlPop();
    if (mlDone[cur] === mlStamp) continue;
    mlDone[cur] = mlStamp;
    const curCell = (cur / WALK_LV_MAX) | 0;
    if (curCell === tCell && Math.abs(walkLv[cur] - tY0) <= 0.72) { found = cur; break; }
    const cx = curCell % gn, cz = (curCell / gn) | 0;
    const ya = walkLv[cur];
    const gCur = mlG[cur];
    for (let d = 0; d < 8; d++) {
      const dx = DIRX[d], dz = DIRZ[d];
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
      const ncell = nz * gn + nx;
      if (!walk[ncell]) continue;
      const diagOk = d < 4 || (lvNear(walk, walkLv, cz * gn + nx, ya, ya) && lvNear(walk, walkLv, nz * gn + cx, ya, ya));
      const base = ncell * WALK_LV_MAX;
      for (let li = 0; li < WALK_LV_MAX; li++) {
        const ns = base + li;
        const yb = walkLv[ns];
        if (yb !== yb) break;
        if (Math.abs(ya - yb) > 0.8) continue;
        if (!diagOk && !(lvNear(walk, walkLv, cz * gn + nx, yb, yb) && lvNear(walk, walkLv, nz * gn + cx, yb, yb))) continue;
        if (mlDone[ns] === mlStamp) continue;
        const ng = gCur + DIRC[d];
        if (mlSeen[ns] === mlStamp && ng >= mlG[ns]) continue;
        mlSeen[ns] = mlStamp;
        mlG[ns] = ng;
        mlCame[ns] = cur;
        const hx = tix - nx, hz = tiz - nz;
        const ax = hx < 0 ? -hx : hx, az = hz < 0 ? -hz : hz;
        mlPush(ns, ng + (ax > az ? ax + 0.4142 * az : az + 0.4142 * ax));
      }
    }
  }
  if (found < 0) return [{ x: tx, z: tz }];
  const cells = [];
  let cur = found, guard = 0;
  while (cur !== -1 && guard++ < cellTotal * WALK_LV_MAX) {
    const ci = (cur / WALK_LV_MAX) | 0;
    cells.push({ x: cellCenter(origin, ci % gn), z: cellCenter(origin, (ci / gn) | 0), y: walkLv[cur] });
    if (cur === sState) break;
    cur = mlCame[cur];
  }
  cells.reverse();

  // String-pulling on the deck the route walks on: each segment starts at the anchor's floor height
  // and tracks floorAt along the line, so a shortcut may not climb/deck-hop more than 1 m.
  const out = [];
  let anchorX = sx, anchorZ = sz, anchorY = startY;
  let i = 0;
  while (i < cells.length) {
    let far = i;
    const jMax = Math.min(cells.length - 1, i + 14);
    for (let j = jMax; j > i; j--) {
      if (lineClearOn(map, anchorX, anchorZ, cells[j].x, cells[j].z, 0.58, anchorY)) { far = j; break; }
    }
    out.push(cells[far]);
    anchorX = cells[far].x; anchorZ = cells[far].z; anchorY = cells[far].y;
    i = far + 1;
  }

  // Finish on the real target when it is free on the target's deck: only take a final leg that
  // stays clear at 0.555 m, otherwise insert a short approach waypoint picked around the target.
  const goalY = tY0;
  const txFree = isFreeOn(map.colliders, tx, tz, 0.5, map.bound, map.hash, goalY);
  if (txFree) {
    const R_T = 0.555;
    const lastW = out[out.length - 1];
    const prevW = out.length > 1 ? out[out.length - 2] : { x: sx, z: sz, y: startY };
    const lastY = Number.isFinite(lastW && lastW.y) ? lastW.y : startY;
    const prevY = Number.isFinite(prevW && prevW.y) ? prevW.y : startY;
    if (lineClearOn(map, prevW.x, prevW.z, tx, tz, R_T, prevY)) {
      out[out.length - 1] = { x: tx, z: tz, y: goalY };
    } else if (lineClearOn(map, lastW.x, lastW.z, tx, tz, R_T, lastY)) {
      out.push({ x: tx, z: tz, y: goalY });
    } else {
      let bestA = null, bestD = 1e9;
      for (let pass = 0; pass < 2 && !bestA; pass++) {
        const radii = pass === 0 ? [1.15, 1.6] : [2.1, 2.6];
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          for (const rad of radii) {
            const ax = tx + Math.cos(a) * rad, az = tz + Math.sin(a) * rad;
            if (!isFreeOn(map.colliders, ax, az, 0.56, map.bound, map.hash, goalY)) continue;
            if (!lineClearOn(map, ax, az, tx, tz, R_T, goalY)) continue;
            if (!lineClearOn(map, lastW.x, lastW.z, ax, az, R_T, lastY)) continue;
            const d = Math.hypot(ax - lastW.x, az - lastW.z);
            if (d < bestD) { bestD = d; bestA = { x: ax, z: az, y: goalY }; break; }
          }
        }
      }
      if (bestA) out.push(bestA);
      out.push({ x: tx, z: tz, y: goalY });
    }
  }
  return out;
}

function findPathOn(map, sx, sz, tx, tz, sy, ty) {
  if (map.walkLv) return findPathMultiOn(map, sx, sz, tx, tz, sy, ty);
  const walk = map.walk;
  const walkLv = map.walkLv || null;
  const gn = map.gridN || GRID_N, origin = map.origin != null ? map.origin : -28, cellTotal = gn * gn;
  const [six, siz] = nearestWalkableOn(walk, toCell(sx, map), toCell(sz, map), gn);
  const [tix, tiz] = nearestWalkableOn(walk, toCell(tx, map), toCell(tz, map), gn);
  const si = idx(six, siz, gn);
  const ti = idx(tix, tiz, gn);
  if (si === ti) return [{ x: tx, z: tz }];

  // Reset the heap from the previous search (only entries still queued have heapPos != 0).
  for (let i = 0; i < heapSize; i++) heapPos[heapArr[i]] = 0;
  heapSize = 0;
  stampId++;
  seenStamp[si] = stampId;
  doneStamp[si] = 0;
  gScore[si] = 0;
  cameFrom[si] = -1;
  const h0 = Math.max(Math.abs(tix - six), Math.abs(tiz - siz)) + 0.4142 * Math.min(Math.abs(tix - six), Math.abs(tiz - siz));
  heapPush(si, h0);
  let found = false;
  while (heapSize > 0) {
    const cur = heapPop();
    if (doneStamp[cur] === stampId) continue;
    doneStamp[cur] = stampId;
    if (cur === ti) { found = true; break; }
    const cx = cur % gn;
    const cz = (cur / gn) | 0;
    const gCur = gScore[cur];
    for (let d = 0; d < 8; d++) {
      const dx = DIRX[d], dz = DIRZ[d];
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
      const ni = nz * gn + nx;
      if (!walk[ni] || doneStamp[ni] === stampId) continue;
      if (walkLv) {
        // Multi-level maps: only move between cells that share a walkable floor height (ramps step <= 0.8 m).
        const oa = cur * WALK_LV_MAX, ob = ni * WALK_LV_MAX;
        let shared = false;
        for (let la = 0; la < WALK_LV_MAX && !shared; la++) {
          const ya = walkLv[oa + la]; if (Number.isNaN(ya)) break;
          for (let lb = 0; lb < WALK_LV_MAX; lb++) {
            const yb = walkLv[ob + lb]; if (Number.isNaN(yb)) break;
            if (Math.abs(ya - yb) <= 0.8) { shared = true; break; }
          }
        }
        if (!shared) continue;
      }
      if (d >= 4) {
        if (!walk[cz * gn + nx] || !walk[nz * gn + cx]) continue;
      }
      const ng = gCur + DIRC[d];
      if (seenStamp[ni] === stampId && ng >= gScore[ni]) continue;
      seenStamp[ni] = stampId;
      gScore[ni] = ng;
      cameFrom[ni] = cur;
      const hx = tix - nx, hz = tiz - nz;
      const ax = hx < 0 ? -hx : hx, az = hz < 0 ? -hz : hz;
      heapPush(ni, ng + (ax > az ? ax + 0.4142 * az : az + 0.4142 * ax));
    }
  }
  if (!found) return [{ x: tx, z: tz }];
  const cells = [];
  let cur = ti;
  let guard = 0;
  while (cur !== -1 && guard++ < cellTotal) {
    cells.push({ x: cellCenter(origin, cur % gn), z: cellCenter(origin, (cur / gn) | 0) });
    if (cur === si) break;
    cur = cameFrom[cur];
  }
  cells.reverse();

  // String-pulling: skip ahead to the farthest waypoint with a clear straight line (capped lookahead).
  const out = [];
  let anchorX = sx;
  let anchorZ = sz;
  let i = 0;
  while (i < cells.length) {
    let far = i;
    const jMax = Math.min(cells.length - 1, i + 40);
    for (let j = jMax; j > i; j--) {
      if (lineClearOn(map, anchorX, anchorZ, cells[j].x, cells[j].z, 0.58)) { far = j; break; }
    }
    out.push(cells[far]);
    anchorX = cells[far].x;
    anchorZ = cells[far].z;
    i = far + 1;
  }

  // Finish on the real target when it is free: only take a final leg that stays clear at 0.555 m,
  // otherwise insert a short approach waypoint picked around the target.
  const tyGuess = map.floorAt ? map.floorAt(tx, tz, map.floorAt(sx, sz, 0)) : 0;
  const txFree = isFreeOn(map.colliders, tx, tz, 0.5, map.bound, map.hash, tyGuess);
  if (txFree) {
    const R_T = 0.555;
    const lastW = out[out.length - 1];
    const prevW = out.length > 1 ? out[out.length - 2] : { x: sx, z: sz };
    if (lineClearOn(map, prevW.x, prevW.z, tx, tz, R_T)) {
      out[out.length - 1] = { x: tx, z: tz };
    } else if (lineClearOn(map, lastW.x, lastW.z, tx, tz, R_T)) {
      out.push({ x: tx, z: tz });
    } else {
      let bestA = null, bestD = 1e9;
      for (let pass = 0; pass < 2 && !bestA; pass++) {
        const radii = pass === 0 ? [1.15, 1.6] : [2.1, 2.6];
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          for (const rad of radii) {
            const ax = tx + Math.cos(a) * rad, az = tz + Math.sin(a) * rad;
            if (!isFreeOn(map.colliders, ax, az, 0.56, map.bound, map.hash)) continue;
            if (!lineClearOn(map, ax, az, tx, tz, R_T)) continue;
            if (!lineClearOn(map, lastW.x, lastW.z, ax, az, R_T)) continue;
            const d = Math.hypot(ax - lastW.x, az - lastW.z);
            if (d < bestD) { bestD = d; bestA = { x: ax, z: az }; break; }
          }
        }
      }
      if (bestA) out.push(bestA);
      out.push({ x: tx, z: tz });
    }
  }
  return out;
}

// Returns a smoothed list of world-space waypoints to walk through.
export function findPath(sx, sz, tx, tz, sy, ty) {
  return findPathOn(activeMap, sx, sz, tx, tz, sy, ty);
}

// ---------------------------------------------------------------------------
// Active-map room & locker query helpers
// ---------------------------------------------------------------------------
const CORRIDOR_FALLBACK = { id: 'corridor', name: 'CORRIDOR', tag: 'HUB' };

export function roomAt(x, z) {
  for (const r of activeMap.rooms) {
    if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) return r;
  }
  return CORRIDOR_FALLBACK;
}

export function validLockerFor(x, z, exclude = -1) {
  let best = -1;
  let bestD = 1.85;
  for (const l of activeMap.lockers) {
    if (l.id === exclude) continue;
    const d = Math.hypot(x - l.frontX, z - l.frontZ);
    if (d < bestD) { bestD = d; best = l.id; }
  }
  return best;
}

// Activate the default map so all live exports are populated on import.
setActiveMap(DEFAULT_MAP_ID);
