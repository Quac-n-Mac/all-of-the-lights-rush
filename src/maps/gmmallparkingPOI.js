// GM MALLPARKING gameplay placement: rooms, lockers, spawns, Nextbot spawns, powerups and signs.
//
// Authored in the base GLB frame (scale 1, x east, z south, y up, main floor y = 0) and converted
// to the final map frame by buildMallPOIs({ scale, floorAt }). Every point is validated against the
// live collision module (solidBoxes + floorLevelsAt/floorAt): y is snapped to the floor of the level
// under its hint, points that land in a wall/void are relocated to the nearest free floor cell on
// the same level, and lockers are anchored against a real wall face with free space in front.
//
// Storeys (base y, see src/maps/gmmallparkingCollision.js for the live floorAt):
//   main       y =  0      garage, mall concourse, east wing, south wing
//   upper east y =  2.54   central ramp x -1.4..1.1, z 12.5..17.6; SE ramps x 46..50, z 13..28
//   upper west y =  3.18   ramp x -24..-40, z 7..12 (via landing at y 1.9)
//   lower      y = -2.58   ramps x 13..21, z 0..7 and x -16..-15, z 13..19
//
// The glTF was exported with node scale 0.01 (Source units -> "centimetres"). MALL_SCALE converts
// base units to final game metres (1.75 since the scale rebalance: 251 x 137 m, garage ceiling ~3.3 m).
// BASE_* coordinates and storey hints below are authored in the base frame; buildMallPOIs multiplies
// them by the live SCALE and snaps everything to the generated floor grid.
import {
  SCALE as LIVE_SCALE,
  solidBoxes as LIVE_BOXES,
  floorAt as liveFloorAt,
  floorLevelsAt as liveFloorLevels,
  GX0 as LIVE_GX0, GZ0 as LIVE_GZ0, GNX as LIVE_GNX, GNZ as LIVE_GNZ,
} from './gmmallparkingCollision.js';

export const MALL_SCALE = LIVE_SCALE;
export const LEVELS = { main: 0, upperEast: 2.54, upperWest: 3.18, lower: -2.58 };

// Main-floor rooms (2D rects, non-overlapping). Every room has one locker and gameplay POIs.
const BASE_ROOMS = [
  // West garage block floor spans base x -63..-40, z -18..19: split into north and south rooms (the
  // old parking_north rect at z -29..-19 was void in the rip and left its locker with no walkable cell).
  { id: 'parking_west', name: 'PARKING WEST', x1: -64, x2: -42, z1: 0, z2: 19.2, floor: 'asphalt', tag: 'M1', accent: '#ffb347', fill: '#1e1b16' },
  { id: 'parking_north', name: 'NORTH PARKING', x1: -64, x2: -42, z1: -18.2, z2: 0, floor: 'asphalt', tag: 'M2', accent: '#ffcf5a', fill: '#1d1c18' },
  { id: 'garage_core', name: 'GARAGE CENTRE', x1: -42, x2: 3, z1: -19, z2: 20, floor: 'asphalt', tag: 'M3', accent: '#ffd06a', fill: '#1c1d1f' },
  { id: 'east_north', name: 'EAST WING', x1: 26, x2: 48, z1: -31, z2: -11, floor: 'concrete', tag: 'M4', accent: '#6fe0d2', fill: '#14212a' },
  { id: 'centre_hall', name: 'CENTRE HALL', x1: 4, x2: 33, z1: -11, z2: 2, floor: 'mallTile', tag: 'M5', accent: '#ffe2a8', fill: '#262218' },
  { id: 'east_mid', name: 'EAST ARCADE', x1: 33, x2: 48, z1: -11, z2: 13, floor: 'mallTile', tag: 'M6', accent: '#63c9ff', fill: '#14202b' },
  { id: 'south_wing', name: 'SOUTH CONCOURSE', x1: 3, x2: 32, z1: 2, z2: 34, floor: 'tile', tag: 'M7', accent: '#ff8f6b', fill: '#261a16' },
  { id: 'southeast_hall', name: 'SOUTH EAST DECK', x1: 32, x2: 41, z1: 23, z2: 39, floor: 'concrete', tag: 'M8', accent: '#ff6b8a', fill: '#261420' },
];

// Floor-plan hints for the menu preview and HUD (2D, main level).
const BASE_CORRIDOR = [
  { x1: -42, x2: 4, z1: -4, z2: 2 },
  { x1: 4, x2: 26, z1: -6, z2: -1 },
  { x1: 22, x2: 47, z1: -8, z2: 4 },
  { x1: 6, x2: 22, z1: 6, z2: 20 },
];

// Lockers: hint cell = main-floor 1 m cell centre (base frame), f = desired facing. buildMallPOIs
// ignores the hint offset and anchors each locker against the nearest valid wall face inside its
// room at the room's floor level, with the locker back on the wall and free space in front.
const BASE_LOCKERS = [
  { room: 'parking_west', cx: -61.5, cz: 9.5, f: [1, 0], y: 0 },
  { room: 'parking_north', cx: -56.5, cz: -9.5, f: [1, 0], y: 0 },
  { room: 'garage_core', cx: -41.5, cz: -7.5, f: [0, 1], y: 0 },
  { room: 'east_north', cx: 38.5, cz: -19.5, f: [-1, 0], y: 0 },
  { room: 'centre_hall', cx: 18.5, cz: -9.5, f: [0, 1], y: 0 },
  { room: 'east_mid', cx: 40.5, cz: 11.5, f: [0, -1], y: 0 },
  { room: 'south_wing', cx: 20.5, cz: 26.5, f: [1, 0], y: 0 },
  { room: 'southeast_hall', cx: 36.5, cz: 26.5, f: [-1, 0], y: 0 },
];

// Player spawns on every level: garage + mall concourse (main), upper east mall, upper west deck,
// and the lower level. All sit on open floor with clearance for the 0.55 m spawn disc.
const BASE_SPAWNS = [
  { x: -53.5, z: -8.5, y: 0 },
  { x: -30.5, z: -6.5, y: 0 },
  { x: -16.5, z: 1.5, y: 0 },
  { x: -7.5, z: 10.5, y: 0 },
  { x: 9.5, z: 11.5, y: 0 },
  { x: 11.5, z: 26.5, y: 0 },
  { x: 27.5, z: 19.5, y: 0 },
  { x: 17.5, z: -8.5, y: 0 },
  { x: 34.5, z: 2.5, y: 0 },
  { x: 42.5, z: -28.5, y: 0 },
  { x: 38.5, z: 33.5, y: 0 },
  { x: -61.5, z: -10.5, y: 0 },
  { x: 31.25, z: 8.75, y: 2.54 },
  { x: 40.25, z: 4.25, y: 2.54 },
  { x: -55.25, z: 4.75, y: 3.18 },
  { x: -58.75, z: 1.25, y: 3.18 },
  { x: -48.23, z: -7.68, y: 3.18 },
  { x: 15.16, z: 10.04, y: -2.58 },
  { x: -12.8, z: 25.79, y: -2.58 },
];

// Nextbot spawns: garage, east wing, south wing, north parking, both upper decks and the lower level.
const BASE_NEXTBOTS = [
  { x: 23.5, z: -26.5, y: 0 },
  { x: -52.5, z: -5.5, y: 0 },
  { x: 23.5, z: 8.5, y: 0 },
  { x: -43.5, z: -6.5, y: 0 },
  { x: 39.25, z: -6.75, y: 2.54 },
  { x: -54.75, z: 10.75, y: 3.18 },
  { x: -43.9, z: 7.28, y: 3.18 },
  { x: 7.28, z: 23.82, y: -2.58 },
];

// Powerups: main floor plus both upper decks and the lower level.
const BASE_POWERUPS = [
  { x: 42.5, z: -28.5, y: 0 },
  { x: -53.5, z: 16.5, y: 0 },
  { x: -20.5, z: 17.5, y: 0 },
  { x: -59.5, z: -12.5, y: 0 },
  { x: -27.5, z: 4.5, y: 0 },
  { x: -0.5, z: 1.5, y: 0 },
  { x: 34.5, z: -15.5, y: 0 },
  { x: 36.25, z: 26.25, y: 0 },
  { x: 31.25, z: 10.75, y: 2.54 },
  { x: 37.25, z: 7.25, y: 2.54 },
  { x: -54.75, z: 13.75, y: 3.18 },
  { x: 13.75, z: 16.75, y: -2.58 },
  { x: -50.98, z: 6.89, y: 3.18 },
  { x: -49.41, z: 13.98, y: 3.18 },
  { x: -6.1, z: 22.64, y: -2.58 },
  { x: 19.9, z: 23.4, y: -2.58 },
];

// Signs: authored in the base frame (sign y hints scale with the map) and each sign is snapped onto the
// nearest wall face at sign height so it does not float in a room.
const BASE_SIGNS = [
  { title: 'GM MALLPARKING', sub: 'PARKING · MALL · UPPER DECKS', accent: '#ffb347', x: -26, z: -4, ry: 0, w: 2.4 },
  { title: 'PARKING GARAGE', sub: 'LEVEL P1', accent: '#ffd06a', x: -53, z: 5, ry: 0, w: 2.2 },
  { title: 'NORTH PARKING', sub: 'LEVEL P1', accent: '#ffcf5a', x: -53, z: -9, ry: 0, w: 2.2 },
  { title: 'GARAGE CENTRE', sub: 'RAMP TO UPPER DECKS', accent: '#ffd06a', x: -20, z: -10, ry: 0, w: 2.4 },
  { title: 'EAST WING', sub: 'SHOPS · LOWER LEVEL', accent: '#6fe0d2', x: 36, z: -18, ry: 0, w: 2.2 },
  { title: 'CENTRE HALL', sub: 'RAMP TO UPPER EAST', accent: '#ffe2a8', x: 16, z: -5, ry: 0, w: 2.2 },
  { title: 'SOUTH CONCOURSE', sub: 'LOWER LEVEL ENTRANCE', accent: '#ff8f6b', x: 16, z: 10, ry: 0, w: 2.4 },
  { title: 'SOUTH EAST DECK', sub: 'UPPER DECK', accent: '#ff6b8a', x: 36, z: 31, ry: 0, w: 2.2 },
];

const BASE_HANGING = [
  { title: 'UPPER EAST ↑', sub: 'RAMP', accent: '#ffe2a8', x: 0.5, z: 12.1, ry: 0, w: 2.2 },
  { title: 'UPPER WEST ↑', sub: 'RAMP', accent: '#ffd06a', x: -26.0, z: 9.6, ry: Math.PI / 2, w: 2.2 },
  { title: 'LOWER LEVEL ↓', sub: 'RAMP', accent: '#63c9ff', x: 15.2, z: 9.4, ry: Math.PI / 2, w: 2.2 },
];

// The imported GLB already contains the map's own props (cars, shelves, pallets, lights), so
// no extra game furniture is placed here (it would duplicate collision and visuals).
const BASE_FURNITURE = [];

// Sign heights are base-frame values (3.05 / 3.25 at the old 2.54 scale), scaled with the map so they
// stay below the lower of the two ceilings (garage ~3.3 m at SCALE 1.75). Widths are player-scale.
const SIGN_Y_BASE = 3.05;
const HANGING_Y_BASE = 3.25;
const SIGN_W = 2.3;         // sign width in metres (player-scale, not model-scaled)
const HANGING_W = 2.4;
const HANGING_H = 0.56;

const BODY_LO = 0.25, BODY_HI = 1.75;
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function circleHitsBox(cx, cz, r, b) {
  const dx = cx < b.x1 ? b.x1 - cx : cx > b.x2 ? cx - b.x2 : 0;
  const dz = cz < b.z1 ? b.z1 - cz : cz > b.z2 ? cz - b.z2 : 0;
  return dx * dx + dz * dz < r * r;
}

// Uniform 8 m grid over collision boxes so placement does not scan all 5452 boxes per check.
function buildIndex(boxes) {
  const CELL = 8, maps = new Map();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const gx0 = Math.floor(b.x1 / CELL), gx1 = Math.floor(b.x2 / CELL);
    const gz0 = Math.floor(b.z1 / CELL), gz1 = Math.floor(b.z2 / CELL);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const key = (gx + 512) * 2048 + (gz + 512);
      let list = maps.get(key); if (!list) { list = []; maps.set(key, list); }
      list.push(b);
    }
  }
  return {
    each(x, z, r, fn) {
      const gx0 = Math.floor((x - r) / CELL), gx1 = Math.floor((x + r) / CELL);
      const gz0 = Math.floor((z - r) / CELL), gz1 = Math.floor((z + r) / CELL);
      const seen = new Set();
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
        const list = maps.get((gx + 512) * 2048 + (gz + 512));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (seen.has(b)) continue;
          seen.add(b);
          if (fn(b) === false) return false;
        }
      }
      return true;
    },
  };
}

// Convert the base POIs to the final map frame. scale = base -> metres (MALL_SCALE for the
// imported model); floorAt/floorLevelsAt/solidBoxes default to the generated collision module.
export function buildMallPOIs({
  scale = MALL_SCALE,
  floorAt = null,
  floorLevelsAt = null,
  solidBoxes = null,
} = {}) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  // Base-frame heights authored at the old 2.54 scale (ceiling-relative) scale with the live map.
  const k = s / 2.54;
  const SIGN_Y = SIGN_Y_BASE * k;
  const HANGING_Y = HANGING_Y_BASE * k;
  const fa = typeof floorAt === 'function' ? floorAt : liveFloorAt;
  const flv = typeof floorLevelsAt === 'function' ? floorLevelsAt : liveFloorLevels;
  const boxes = Array.isArray(solidBoxes) ? solidBoxes : LIVE_BOXES;
  const index = buildIndex(boxes);

  const boxBlocks = (b, feet) => (b.y1 === undefined ? true : b.y1 < feet + BODY_HI && b.y2 > feet + BODY_LO);
  const circleFree = (x, z, r, feet) => index.each(x, z, r, (b) => {
    if (b.x1 > x + r || b.x2 < x - r || b.z1 > z + r || b.z2 < z - r) return true;
    if (!boxBlocks(b, feet)) return true;
    return !circleHitsBox(x, z, r, b);
  });
  const floorHas = (x, z, y) => {
    // includeHelpers: near-wall floor helper cells count too, so wall-anchored lockers/signs are valid.
    const lv = flv(x, z, true);
    for (let i = 0; i < lv.length; i++) if (Math.abs(lv[i] - y) <= 0.22) return true;
    return false;
  };
  // Floor nearest the level hint at (x, z), or null when the hint level is not present there.
  const levelAt = (x, z, hintY, tol = 1.4) => {
    const y = +fa(x, z, hintY);
    if (!Number.isFinite(y) || Math.abs(y - hintY) > tol) return null;
    return floorHas(x, z, y) ? y : null;
  };
  // Strict variant for nav cells: the engine nav grid (map.js) only marks cells that floorLevelsAt
  // lists (hidden near-wall helper cells are not walk cells), so reach checks must use the same rule.
  const navLevelAt = (x, z, hintY, tol = 0.9) => {
    const y = +fa(x, z, hintY);
    if (!Number.isFinite(y) || Math.abs(y - hintY) > tol) return null;
    const lv = flv(x, z);
    for (let i = 0; i < lv.length; i++) if (Math.abs(lv[i] - y) <= 0.22) return y;
    return null;
  };

  // Snap a point to the floor under its level hint; if it lands in a wall or void, search 1 m cell
  // centres in growing rings for the nearest free floor cell on the same level.
  const placePoint = (p, r) => {
    const hx = p.x * s, hz = p.z * s, hy = (p.y || 0) * s;
    let y = levelAt(hx, hz, hy);
    if (y !== null && circleFree(hx, hz, r, y)) return { x: r2(hx), z: r2(hz), y: r2(y) };
    // ring search on the 1 m grid around the hint cell
    const cx0 = Math.floor(hx), cz0 = Math.floor(hz);
    for (let rad = 1; rad <= 36; rad++) {
      let best = null, bestD = 1e9;
      for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
        const gx = cx0 + dx, gz = cz0 + dz;
        const x = gx + 0.5, z = gz + 0.5;
        const d = Math.hypot(x - hx, z - hz);
        if (d >= bestD) continue;
        const yy = levelAt(x, z, hy);
        if (yy === null) continue;
        if (!circleFree(x, z, r, yy)) continue;
        best = { x, z, y: yy }; bestD = d;
      }
      if (best) return { x: r2(best.x), z: r2(best.z), y: r2(best.y) };
    }
    // no cell on this level: fall back to the nearest free floor cell on any level
    for (let rad = 1; rad <= 64; rad++) {
      for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
        const x = cx0 + dx + 0.5, z = cz0 + dz + 0.5;
        const lv = flv(x, z);
        for (const yy of lv) {
          if (!circleFree(x, z, r, yy)) continue;
          return { x: r2(x), z: r2(z), y: r2(yy) };
        }
      }
    }
    return { x: r2(hx), z: r2(hz), y: r2(y !== null ? y : hy) };
  };

  const rooms = BASE_ROOMS.map((r) => ({
    ...r, x1: r2(r.x1 * s), x2: r2(r.x2 * s), z1: r2(r.z1 * s), z2: r2(r.z2 * s),
  }));
  const corridor = BASE_CORRIDOR.map((c) => ({
    x1: r2(c.x1 * s), x2: r2(c.x2 * s), z1: r2(c.z1 * s), z2: r2(c.z2 * s),
  }));

  // ---- Lockers: anchor the back of the locker to a real wall face inside the room. ----
  const FACINGS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const HALF_W = 0.58, HALF_D = 0.36, BACK_OFF = 0.38; // back edge sits 0.02 m off the wall face
  const lockerBox = (x, z, f) => (f[0] !== 0
    ? { x1: x - HALF_D, x2: x + HALF_D, z1: z - HALF_W, z2: z + HALF_W }
    : { x1: x - HALF_W, x2: x + HALF_W, z1: z - HALF_D, z2: z + HALF_D });

  const boxHitsSolids = (lb, yLo, yHi) => {
    const cx = (lb.x1 + lb.x2) / 2, cz = (lb.z1 + lb.z2) / 2;
    const rad = Math.hypot(lb.x2 - lb.x1, lb.z2 - lb.z1) / 2 + 0.05;
    return !index.each(cx, cz, rad, (b) => {
      if (b.y1 !== undefined && (b.y1 >= yHi || b.y2 <= yLo)) return true;
      if (lb.x2 <= b.x1 + 0.01 || lb.x1 >= b.x2 - 0.01 || lb.z2 <= b.z1 + 0.01 || lb.z1 >= b.z2 - 0.01) return true;
      return false;
    });
  };

  // Wall boxes (wall/outer) that contain the 5 sample points along the locker's back edge.
  const wallBacking = (x, z, f, y) => {
    let hit = 0;
    for (let k = -2; k <= 2; k++) {
      const off = k * 0.25; // along the locker width
      // Sample 0.04 m behind the wall face (the exact wall boxes are only 0.06 m thick).
      const sx = x + (f[0] !== 0 ? 0 : off) - f[0] * 0.42;
      const sz = z + (f[0] !== 0 ? off : 0) - f[1] * 0.42;
      const backed = !index.each(sx, sz, 0.06, (b) => {
        if (b.kind !== 'wall' && b.kind !== 'outer') return true;
        if (b.y1 !== undefined && (b.y1 >= y + 2.0 || b.y2 <= y + 0.15)) return true;
        return !(sx >= b.x1 - 0.03 && sx <= b.x2 + 0.03 && sz >= b.z1 - 0.03 && sz <= b.z2 + 0.03);
      });
      if (backed) hit++;
    }
    return hit;
  };

  // Nearest free 1 m floor cell centre on the same level (the collision grid and the engine nav grid
  // share the same half-integer lattice). With skipBox set, the cell must also clear that box (the
  // locker's own collider is added to the engine nav grid, so the cell in front must not overlap it).
  const cellHitsBox = (cx, cz, r, b) => {
    const dx = cx < b.x1 ? b.x1 - cx : cx > b.x2 ? cx - b.x2 : 0;
    const dz = cz < b.z1 ? b.z1 - cz : cz > b.z2 ? cz - b.z2 : 0;
    return dx * dx + dz * dz < r * r;
  };
  const nearestFreeCell = (x, z, y, skipBox, maxD) => {
    let best = Infinity;
    const cx0 = Math.floor(x), cz0 = Math.floor(z);
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const cx = cx0 + dx + 0.5, cz = cz0 + dz + 0.5;
      const d = Math.hypot(cx - x, cz - z);
      if (d >= best || d > maxD) continue;
      if (Math.abs(cx) > 191 || Math.abs(cz) > 191) continue;
      const yy = navLevelAt(cx, cz, y, 0.9);
      if (yy === null || Math.abs(yy - y) > 0.25) continue;
      if (!circleFree(cx, cz, 0.62, y)) continue;
      if (skipBox && cellHitsBox(cx, cz, 0.62, skipBox)) continue;
      best = d;
    }
    return best;
  };
  // Engine nav grid nearest walk cell, mirroring map.js walkNearest's ring scan order: the cell must
  // be free at 0.62 at this level and clear the locker's own collider box.
  const cellWalk = (ix, iz, y, skipBox) => {
    const cx = ix + 0.5, cz = iz + 0.5;
    const yy = navLevelAt(cx, cz, y, 0.9);
    if (yy === null || Math.abs(yy - y) > 0.25) return false;
    if (!circleFree(cx, cz, 0.62, y)) return false;
    if (skipBox && cellHitsBox(cx, cz, 0.62, skipBox)) return false;
    return true;
  };
  const nearestNavCell = (x, z, y, skipBox) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    if (cellWalk(ix, iz, y, skipBox)) return Math.hypot(ix + 0.5 - x, iz + 0.5 - z);
    for (let rad = 1; rad <= 3; rad++) {
      let bd = Infinity, bx = 0, bz = 0;
      for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
        if (!cellWalk(ix + dx, iz + dz, y, skipBox)) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; bx = ix + dx + 0.5; bz = iz + dz + 0.5; }
      }
      if (bd < Infinity) return Math.hypot(bx - x, bz - z);
    }
    return Infinity;
  };

  const pointInWall = (px, pz, y) => {
    let hit = false;
    index.each(px, pz, 0.04, (b) => {
      if (b.kind !== 'wall' && b.kind !== 'outer') return true;
      if (b.y1 !== undefined && !(b.y1 < y + 1.75 && b.y2 > y + 0.25)) return true;
      if (px >= b.x1 && px <= b.x2 && pz >= b.z1 && pz <= b.z2) { hit = true; return false; }
      return true;
    });
    return hit;
  };

  const lockerValid = (room, x, z, y, f) => {
    if (!room) return false;
    if (x < room.x1 + 0.05 || x > room.x2 - 0.05 || z < room.z1 + 0.05 || z > room.z2 - 0.05) return false;
    if (!floorHas(x, z, y)) return false;
    const fx = x + f[0] * 0.95, fz = z + f[1] * 0.95;
    const ox = x + f[0] * 1.05, oz = z + f[1] * 1.05;
    if (!floorHas(fx, fz, y) || !floorHas(ox, oz, y)) return false;
    const lb = lockerBox(x, z, f);
    if (boxHitsSolids(lb, y + 0.05, y + 2.2)) return false;
    if (!circleFree(fx, fz, 0.5, y)) return false;
    if (!circleFree(ox, oz, 0.45, y)) return false;
    // Wall segments are rasterised in 0.25 m pieces, so at the tighter 1.75 scale a wall behind a
    // 1.16 m locker may only back part of its width: 2 of 5 samples + the centre check below is enough.
    if (wallBacking(x, z, f, y) < 2) return false;
    // A wall must sit directly behind the locker centre (within 0.75 m), not just its corners.
    const rx = r2(x), rz = r2(z);
    let wallHit = false;
    for (let d = 0.02; d <= 0.75; d += 0.02) if (pointInWall(rx - f[0] * d, rz - f[1] * d, y)) { wallHit = true; break; }
    if (!wallHit) return false;
    return true;
  };

  // ---- 3D walk graph (r 0.62) over the collision floor grid: nodes are free floor cells on each
  // level, edges connect 8-neighbours when the floor step is <= 0.56 m (0.78 m diagonal). This is
  // the same graph the import test uses. It lets POIs on a disconnected storey (for example an
  // upper mall or lower level whose ramp is still blocked) fall back to the nearest reachable
  // cell instead of leaving unreachable pickups/spawns, while staying on their level whenever
  // that level is connected to the main spawn.
  const reach = (() => {
    if (!Number.isFinite(LIVE_GX0) || !Number.isFinite(LIVE_GNX)) return null;
    const gx0 = LIVE_GX0, gz0 = LIVE_GZ0, gnx = LIVE_GNX, gnz = LIVE_GNZ;
    const cells = new Array(gnx * gnz);
    const nodeY = [], parent = [];
    for (let iz = 0; iz < gnz; iz++) for (let ix = 0; ix < gnx; ix++) {
      const cx = gx0 + ix + 0.5, cz = gz0 + iz + 0.5;
      const ls = flv(cx, cz);
      if (!ls.length) continue;
      let arr = null;
      for (let k = 0; k < ls.length; k++) {
        const y = ls[k];
        if (!circleFree(cx, cz, 0.62, y)) continue;
        const id = nodeY.length;
        nodeY.push(y); parent.push(id);
        if (!arr) { arr = []; cells[iz * gnx + ix] = arr; }
        arr.push(id);
      }
    }
    const findN = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const unionN = (a, b) => { a = findN(a); b = findN(b); if (a !== b) parent[b] = a; };
    for (let iz = 0; iz < gnz; iz++) for (let ix = 0; ix < gnx; ix++) {
      const arr = cells[iz * gnx + ix];
      if (!arr) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const jx = ix + dx, jz = iz + dz;
        if (jx < 0 || jz < 0 || jx >= gnx || jz >= gnz) continue;
        const brr = cells[jz * gnx + jx];
        if (!brr) continue;
        const lim = dx && dz ? 0.78 : 0.56;
        for (let a = 0; a < arr.length; a++) for (let b = 0; b < brr.length; b++) {
          if (Math.abs(nodeY[arr[a]] - nodeY[brr[b]]) <= lim) unionN(arr[a], brr[b]);
        }
      }
    }
    // Nearest node (same level, <= 1.0 m) and whether it sits in the main component.
    const nearNode = (x, z, y) => {
      const ix0 = Math.floor(x - gx0), iz0 = Math.floor(z - gz0);
      let best = -1, bd = 1e9;
      for (let rad = 0; rad <= 3 && best < 0; rad++) {
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
          const ix = ix0 + dx, iz = iz0 + dz;
          if (ix < 0 || iz < 0 || ix >= gnx || iz >= gnz) continue;
          const arr = cells[iz * gnx + ix]; if (!arr) continue;
          const cx = gx0 + ix + 0.5, cz = gz0 + iz + 0.5;
          for (let k = 0; k < arr.length; k++) {
            const id = arr[k];
            if (Math.abs(nodeY[id] - y) > 0.65) continue;
            const d = Math.hypot(cx - x, cz - z);
            if (d < bd) { bd = d; best = id; }
          }
        }
      }
      return { id: best, d: bd };
    };
    let mainRoot = -1;
    const setMain = (p) => { const n = nearNode(p.x, p.z, p.y); mainRoot = n.id >= 0 ? findN(n.id) : -1; };
    const reachable = (p) => {
      if (mainRoot < 0) return true;
      const n = nearNode(p.x, p.z, p.y);
      return n.id >= 0 && n.d <= 1.0 && findN(n.id) === mainRoot;
    };
    // Relocate to the nearest free main-component cell. Cells on the POI's own level are preferred
    // (an 8 m penalty for another storey), so a connected deck keeps its POIs but a disconnected
    // deck drops them onto the nearest reachable floor instead of a stray ramp-tip cell.
    const fix = (p, r, avoid = null) => {
      if (reachable(p) && !(avoid && avoid(p))) return p;
      const ix0 = Math.floor(p.x - gx0), iz0 = Math.floor(p.z - gz0);
      for (let rad = 1; rad <= 90; rad++) {
        let best = null, bestScore = 1e9;
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
          const ix = ix0 + dx, iz = iz0 + dz;
          if (ix < 0 || iz < 0 || ix >= gnx || iz >= gnz) continue;
          const arr = cells[iz * gnx + ix]; if (!arr) continue;
          const x = gx0 + ix + 0.5, z = gz0 + iz + 0.5;
          for (let k = 0; k < arr.length; k++) {
            const id = arr[k];
            if (mainRoot >= 0 && findN(id) !== mainRoot) continue;
            const y = nodeY[id];
            const d = Math.hypot(x - p.x, z - p.z);
            const score = d + (Math.abs(y - p.y) > 1.4 ? 8 : 0);
            if (score >= bestScore) continue;
            if (!circleFree(x, z, r, y)) continue;
            if (avoid && avoid({ x, z, y })) continue;
            bestScore = score; best = { x, z, y };
          }
        }
        if (best) return { x: r2(best.x), z: r2(best.z), y: r2(best.y) };
      }
      return p;
    };
    const inMain = (x, z, y) => {
      if (mainRoot < 0) return true;
      const n = nearNode(x, z, y);
      return n.id >= 0 && n.d <= 1.0 && findN(n.id) === mainRoot;
    };
    return { setMain, fix, reachable, inMain };
  })();
  // Main component = component of the first spawn (the round start).
  if (reach) reach.setMain(placePoint(BASE_SPAWNS[0], 0.55));


  const placedLockers = [];
  const placeLocker = (spec) => {
    const room = rooms.find((r) => r.id === spec.room) || null;
    const hintX = spec.cx * s, hintZ = spec.cz * s, hintY = (spec.y || 0) * s;
    const facings = [spec.f, ...FACINGS.filter((f) => f[0] !== spec.f[0] || f[1] !== spec.f[1])];
    // Collect wall boxes around the room (indexed, de-duplicated).
    const near = [];
    const seen = new Set();
    if (room) {
      const x0 = room.x1 - 2, x1 = room.x2 + 2, z0 = room.z1 - 2, z1 = room.z2 + 2;
      for (let gx = Math.floor(x0 / 8); gx <= Math.floor(x1 / 8); gx++) {
        for (let gz = Math.floor(z0 / 8); gz <= Math.floor(z1 / 8); gz++) {
          index.each((gx + 0.5) * 8, (gz + 0.5) * 8, 5.7, (b) => {
            if (seen.has(b)) return true; seen.add(b);
            if (b.kind !== 'wall' && b.kind !== 'outer') return true;
            if (b.x2 < x0 || b.x1 > x1 || b.z2 < z0 || b.z1 > z1) return true;
            near.push(b); return true;
          });
        }
      }
    }
    // Candidate anchors: every wall face in the room, every facing, sampled along the face within
    // 18 m of the hint plus the clamped hint projection; sorted by hint distance + facing/outer
    // penalty. The first valid candidate is the nearest good locker wall to the hint.
    const cands = [];
    for (const f of facings) {
      const facingPenalty = (f[0] === spec.f[0] && f[1] === spec.f[1]) ? 0 : 9;
      const alongHint = f[0] !== 0 ? hintZ : hintX;
      for (const b of near) {
        let face, lo, hi;
        if (f[0] === 1) { face = b.x2; lo = b.z1 + HALF_W * 0.5; hi = b.z2 - HALF_W * 0.5; }
        else if (f[0] === -1) { face = b.x1; lo = b.z1 + HALF_W * 0.5; hi = b.z2 - HALF_W * 0.5; }
        else if (f[1] === 1) { face = b.z2; lo = b.x1 + HALF_W * 0.5; hi = b.x2 - HALF_W * 0.5; }
        else { face = b.z1; lo = b.x1 + HALF_W * 0.5; hi = b.x2 - HALF_W * 0.5; }
        if (lo > hi) { const m = (lo + hi) / 2; lo = hi = m; }
        const a0 = Math.max(lo - 0.45, alongHint - 18), a1 = Math.min(hi + 0.45, alongHint + 18);
        if (a0 > a1) continue;
        const samples = [clamp(alongHint, lo - 0.45, hi + 0.45)];
        for (let a = a0; a <= a1 + 1e-6; a += 0.45) samples.push(clamp(a, lo - 0.45, hi + 0.45));
        for (const along of samples) {
          const x = f[0] !== 0 ? face + f[0] * BACK_OFF : along;
          const z = f[0] !== 0 ? along : face + f[1] * BACK_OFF;
          const d = Math.hypot(x - hintX, z - hintZ);
          cands.push({ f, b, x, z, score: d + facingPenalty + (b.kind === 'outer' ? 6 : 0) });
        }
      }
    }
    cands.sort((p1, p2) => p1.score - p2.score);
    let fallback = null, tested = 0, afterFallback = 0;
    for (const c of cands) {
      if (tested++ > 80000) break;
      if (fallback && afterFallback++ > 220) break;
      const f = c.f, b = c.b, x = c.x, z = c.z;
      const y = levelAt(x, z, hintY, 2.2);
      if (y === null) continue;
      if (Math.abs(y - hintY) > 1.0) continue;
      if (b.y1 !== undefined && !(b.y1 < y + 2.0 && b.y2 > y + 0.15)) continue;
      if (!lockerValid(room, x, z, y, f)) continue;
      // The locker must have a free floor node nearby (<= 1.0 m for the node graph) and a nav
      // cell that clears the locker's own collider (<= 1.3 m for the engine nav grid).
      const rx = r2(x), rz = r2(z);
      if (nearestFreeCell(rx, rz, y, null, 1.35) > 1.35) continue;
      // 1 m nav grid + 0.62 m clearance: a wall-anchored locker's nearest free cell can be up to ~1.5 m away.
      const navCellD = nearestNavCell(rx, rz, y, lockerBox(rx, rz, f));
      if (navCellD > 1.55) continue;
      if (placedLockers.some((l) => Math.hypot(l.x - x, l.z - z) < 2.6)) continue;
      if (placedLockers.some((l) => Math.hypot(l.frontX - (x + f[0] * 0.95), l.frontZ - (z + f[1] * 0.95)) < 1.9)) continue;
      const out = { room: spec.room, x: rx, z: rz, y: r2(y), f: [f[0], f[1]], frontX: x + f[0] * 0.95, frontZ: z + f[1] * 0.95 };
      // Prefer a locker on a floor connected to the main spawn; keep the best disconnected one as fallback.
      if (!reach || reach.inMain(rx, rz, y)) {
        placedLockers.push(out);
        return { room: out.room, x: out.x, z: out.z, y: out.y, f: out.f };
      }
      if (!fallback) fallback = out;
    }
    if (fallback) {
      placedLockers.push(fallback);
      return { room: fallback.room, x: fallback.x, z: fallback.z, y: fallback.y, f: fallback.f };
    }
    // Last resort: keep the hint on the floor (should not happen with real wall geometry).
    const y0 = levelAt(hintX, hintZ, hintY, 3) ?? (fa(hintX, hintZ, hintY) || 0);
    return { room: spec.room, x: r2(hintX), z: r2(hintZ), y: r2(y0), f: [spec.f[0], spec.f[1]] };
  };
  const lockers = BASE_LOCKERS.map(placeLocker);

  // ---- Signs: snap each wall sign onto the nearest wall face at sign height. ----
  function wallSign(sx, sz, y, w) {
    const r = 18;
    let best = null, bestD = 1e9;
    index.each(sx, sz, r, (b) => {
      if (b.kind !== 'wall' && b.kind !== 'outer') return true;
      if (b.y1 !== undefined && !(b.y1 < y + 0.5 && b.y2 > y - 0.5)) return true;
      if (b.x1 > sx + r || b.x2 < sx - r || b.z1 > sz + r || b.z2 < sz - r) return true;
      // faces: [x, z, ry, wall length along the face, along-test]
      const half = w * 0.3;
      const faces = [
        { x: b.x2 + 0.07, z: clamp(sz, b.z1 + half, b.z2 - half), ry: Math.PI / 2, len: b.z2 - b.z1, inRange: sz >= b.z1 - 0.5 && sz <= b.z2 + 0.5 && sx <= b.x2 + 0.8 },
        { x: b.x1 - 0.07, z: clamp(sz, b.z1 + half, b.z2 - half), ry: -Math.PI / 2, len: b.z2 - b.z1, inRange: sz >= b.z1 - 0.5 && sz <= b.z2 + 0.5 && sx >= b.x1 - 0.8 },
        { x: clamp(sx, b.x1 + half, b.x2 - half), z: b.z2 + 0.07, ry: 0, len: b.x2 - b.x1, inRange: sx >= b.x1 - 0.5 && sx <= b.x2 + 0.5 && sz <= b.z2 + 0.8 },
        { x: clamp(sx, b.x1 + half, b.x2 - half), z: b.z1 - 0.07, ry: Math.PI, len: b.x2 - b.x1, inRange: sx >= b.x1 - 0.5 && sx <= b.x2 + 0.5 && sz >= b.z1 - 0.8 },
      ];
      for (const f of faces) {
        if (!f.inRange || f.len < w * 0.85) continue;
        const d = Math.hypot(f.x - sx, f.z - sz);
        if (d < bestD) { bestD = d; best = f; }
      }
      return true;
    });
    return best ? { x: best.x, z: best.z, ry: best.ry } : { x: sx, z: sz, ry: 0 };
  }

  const signs = BASE_SIGNS.map((p) => {
    const sx = p.x * s, sz = p.z * s;
    const face = wallSign(sx, sz, SIGN_Y, SIGN_W);
    return { ...p, x: r2(face.x), y: SIGN_Y, z: r2(face.z), ry: face.ry, w: SIGN_W };
  });
  const hangingSigns = BASE_HANGING.map((p) => ({
    ...p, x: r2(p.x * s), y: HANGING_Y, z: r2(p.z * s), w: HANGING_W, h: HANGING_H,
  }));

  const spawns = BASE_SPAWNS.map((p) => placePoint(p, 0.55));
  const nextbots = BASE_NEXTBOTS.map((p) => placePoint(p, 0.66));
  const powerups = BASE_POWERUPS.map((p) => placePoint(p, 0.8));
  if (reach) {
    for (let i = 1; i < spawns.length; i++) spawns[i] = reach.fix(spawns[i], 0.55);
    for (let i = 0; i < nextbots.length; i++) nextbots[i] = reach.fix(nextbots[i], 0.66);
    const placedPups = [];
    for (let i = 0; i < powerups.length; i++) {
      const tooClose = (cand) => placedPups.some((q) => Math.abs(q.y - cand.y) < 1 && Math.hypot(q.x - cand.x, q.z - cand.z) < 2.0);
      powerups[i] = reach.fix(powerups[i], 0.8, tooClose);
      placedPups.push(powerups[i]);
    }
  } else {
    // Keep powerups clear of each other on the same level.
    for (let i = 0; i < powerups.length; i++) {
      const a = powerups[i];
      for (let j = 0; j < i; j++) {
        const b = powerups[j];
        if (Math.abs(a.y - b.y) < 1 && Math.hypot(a.x - b.x, a.z - b.z) < 2.0) {
          powerups[i] = placePoint({ x: a.x / s + 1.5, z: a.z / s, y: a.y / s }, 0.8);
          break;
        }
      }
    }
  }

  return {
    rooms,
    corridor,
    lockers,
    spawnPoints: spawns,
    nextbotSpawns: nextbots,
    powerupSpots: powerups,
    signs,
    hangingSigns,
    furniture: BASE_FURNITURE.map((f) => ({ ...f })),
  };
}

// Default POI set at the real map scale (2.54), validated against the live collision module.
export const POI = buildMallPOIs({ scale: MALL_SCALE });
export const rooms = POI.rooms;
export const corridor = POI.corridor;
export const lockers = POI.lockers;
export const spawnPoints = POI.spawnPoints;
export const nextbotSpawns = POI.nextbotSpawns;
export const powerupSpots = POI.powerupSpots;
export const signs = POI.signs;
export const hangingSigns = POI.hangingSigns;
export const furniture = POI.furniture;

export default POI;
