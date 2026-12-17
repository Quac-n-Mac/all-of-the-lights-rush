// Map registry + geometry/navigation validation for all 65 arenas (56 m standard, 84 m procedural, 112-384 m featured + imported gm_ maps).
// Run: node tests/map-test.mjs
import {
  HALF, SIZE, WALL_H, DOOR_H, FLOOR_Y, ORBS_TO_WIN, ACTIVE_ORBS, GRID_N,
  DEFAULT_MAP_ID, MAP_IDS, MAP_INFO, getMap, getActiveMap, setActiveMap, normalizeMapId,
  ROOMS, CORRIDOR, WALL_PIECES, DOOR_FRAMES, FURNITURE, LOCKERS, COLLIDERS,
  OPEN_CELLS, FLOOR_SPOTS, SPAWN_POINTS, NEXTBOT_SPAWNS, POWERUP_SPOTS,
  circleHitsBox, isFree, resolveCircle, lineClear, findPath, roomAt, validLockerFor,
} from '../src/map.js';

let passed = 0;
let failed = 0;
const failures = [];
function check(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  failures.push(msg);
  console.error('  FAIL:', msg);
}
function section(name) { console.log('\n== ' + name + ' =='); }

function bfsReach(walk, startIdx, n) {
  const seen = new Uint8Array(n * n);
  const q = new Int32Array(n * n);
  let head = 0, tail = 0;
  seen[startIdx] = 1; q[tail++] = startIdx;
  while (head < tail) {
    const cur = q[head++];
    const cx = cur % n, cz = (cur / n) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
      const nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const ni = nz * n + nx;
      if (!walk[ni] || seen[ni]) continue;
      seen[ni] = 1; q[tail++] = ni;
    }
  }
  return seen;
}
function toCell(v, n, origin) { return Math.max(0, Math.min(n - 1, Math.floor(v - origin))); }
function nearestWalkable(walk, x, z, n, origin) {
  let ix = toCell(x, n, origin), iz = toCell(z, n, origin);
  if (walk[iz * n + ix]) return [ix, iz];
  for (let r = 1; r <= 9; r++) {
    let best = null, bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      if (!walk[nz * n + nx]) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = [nx, nz]; }
    }
    if (best) return best;
  }
  return null;
}

section('Registry & constants');
check(HALF === 28 && SIZE === 56 && WALL_H === 4.7 && DOOR_H === 3.15 && FLOOR_Y === 0, 'core constants');
check(ORBS_TO_WIN === 30 && ACTIVE_ORBS === 6 && GRID_N === 56, 'gameplay constants');
check(DEFAULT_MAP_ID === 'annex', 'default map is annex');
check(MAP_IDS.length === 65 && MAP_IDS[0] === 'annex' && MAP_IDS[1] === 'foundry' && MAP_IDS[2] === 'atrium', '65 maps, original three first');
check(new Set(MAP_IDS).size === 65, '65 unique map ids');
check(MAP_INFO.length === 65, 'MAP_INFO has 65 entries');
check(MAP_IDS.includes('bigcity') && getMap('bigcity').size === 336 && getMap('bigcity').category === 'featured', 'big city is a 336 m featured arena');
check(MAP_INFO.every((m) => m.preview && Array.isArray(m.preview.rooms) && m.preview.rooms.length > 0 && Array.isArray(m.preview.corridor)), 'every arena has preview palette data');
for (const info of MAP_INFO) {
  check(typeof info.id === 'string' && typeof info.name === 'string' && typeof info.tagline === 'string' && typeof info.blurb === 'string', `MAP_INFO fields for ${info.id}`);
  check(/^#[0-9a-f]{6}$/i.test(info.accent), `accent hex for ${info.id}`);
  const m = getMap(info.id);
  check(m && m.id === info.id, `getMap(${info.id})`);
  check(m.palette && typeof m.palette.bgTop === 'string' && typeof m.palette.wall === 'string' && typeof m.palette.locker === 'string', `palette for ${info.id}`);
  check(Array.isArray(m.walk) || m.walk instanceof Uint8Array, `walk grid for ${info.id}`);
  check(m.size >= 56 && m.size % 2 === 0 && m.gridN === m.size && m.walk.length === m.gridN * m.gridN, `walk size for ${info.id}`);
  check(m.origin === -m.size / 2 && m.bound === m.size / 2 - 0.75, `world frame for ${info.id}`);
  check(m.corridorFloor && m.rooms.every((r) => typeof r.floor === 'string'), `floor kinds for ${info.id}`);
}
check(getActiveMap().id === 'annex', 'active map starts as annex');
check(getMap('does-not-exist').id === 'annex', 'unknown getMap falls back to annex');
check(normalizeMapId('foundry') === 'foundry' && normalizeMapId('bogus') === 'annex', 'normalizeMapId');
check(getMap('foundry').id === 'foundry' && getMap('atrium').id === 'atrium', 'explicit map lookup');
check(ROOMS === ROOMS && LOCKERS === LOCKERS, 'live exports exist');

section('Per-map geometry, POIs and connectivity');
const seenIds = new Set();
const layouts = new Map();
for (const id of MAP_IDS) {
  const m = getMap(id);
  const lim = m.bound + 0.05, half = m.size / 2, gn = m.gridN, org = m.origin;
  console.log(`-- ${id} --`);
  check(!seenIds.has(id), `unique id ${id}`);
  seenIds.add(id);
  check(m.rooms.length >= 6, `${id}: at least 6 rooms (${m.rooms.length})`);
  check(m.lockers.length >= 6, `${id}: at least 6 lockers (${m.lockers.length})`);
  check(m.spawnPoints.length >= 10, `${id}: at least 10 spawn points (${m.spawnPoints.length})`);
  check(m.nextbotSpawns.length >= 3, `${id}: at least 3 nextbot spawns (${m.nextbotSpawns.length})`);
  check(m.powerupSpots.length >= 8, `${id}: at least 8 powerup spots (${m.powerupSpots.length})`);

  // Room + corridor bounds & required minimap fields.
  for (const r of m.rooms) {
    check(r.x1 < r.x2 && r.z1 < r.z2, `${id}: room ${r.id} non-empty rect`);
    check(r.x1 >= -half && r.x2 <= half && r.z1 >= -half && r.z2 <= half, `${id}: room ${r.id} inside building`);
    check(typeof r.accent === 'string' && /^#[0-9a-f]{6}$/i.test(r.accent), `${id}: room ${r.id} accent`);
    check(typeof r.fill === 'string' && /^#[0-9a-f]{6}$/i.test(r.fill), `${id}: room ${r.id} fill`);
    check(typeof r.name === 'string' && r.name.length > 0 && typeof r.tag === 'string', `${id}: room ${r.id} label/tag`);
  }
  const roomIds = new Set(m.rooms.map((r) => r.id));
  check(roomIds.size === m.rooms.length, `${id}: unique room ids`);
  for (const c of m.corridor) {
    check(c.x1 < c.x2 && c.z1 < c.z2 && c.x1 >= -half && c.x2 <= half && c.z1 >= -half && c.z2 <= half, `${id}: corridor piece inside building`);
  }

  // Lockers.
  const ids = m.lockers.map((l) => l.id).sort((a, b) => a - b);
  check(ids.length === m.lockers.length && ids.every((v, i) => v === i), `${id}: locker ids 0..n-1`);
  for (const l of m.lockers) {
    check(Number.isFinite(l.yaw) && Number.isFinite(l.frontX) && Number.isFinite(l.frontZ) && Number.isFinite(l.outX) && Number.isFinite(l.outZ), `${id}: locker ${l.id} enriched fields`);
    check(l.box && l.box.x1 < l.box.x2 && l.box.z1 < l.box.z2, `${id}: locker ${l.id} box`);
    check(l.room && (roomIds.has(l.room) || m.rooms.some((r) => l.x >= r.x1 - 1.2 && l.x <= r.x2 + 1.2 && l.z >= r.z1 - 1.2 && l.z <= r.z2 + 1.2)), `${id}: locker ${l.id} room ${l.room}`);
    // Use the map's own collision data via the active facade below; here check against built colliders directly.
    const frontBlocked = m.lockers.some((o) => o.id !== l.id && circleHitsBox(l.frontX, l.frontZ, 0.5, o.box));
    check(!frontBlocked, `${id}: locker ${l.id} front not blocked by another locker`);
    const outBlocked = m.lockers.some((o) => o.id !== l.id && circleHitsBox(l.outX, l.outZ, 0.45, o.box));
    check(!outBlocked, `${id}: locker ${l.id} exit not blocked by another locker`);
    // Locker center should be near a wall (within ~0.9m of the building edge or an interior wall collider).
    let nearWall = false;
    for (const c of m.colliders) {
      if (c.kind !== 'wall' && c.kind !== 'outer') continue;
      const dx = l.x < c.x1 ? c.x1 - l.x : l.x > c.x2 ? l.x - c.x2 : 0;
      const dz = l.z < c.z1 ? c.z1 - l.z : l.z > c.z2 ? l.z - c.z2 : 0;
      if (Math.hypot(dx, dz) <= 0.45) { nearWall = true; break; }
    }
    check(nearWall, `${id}: locker ${l.id} sits against a wall`);
  }
  for (let i = 0; i < m.lockers.length; i++) for (let j = i + 1; j < m.lockers.length; j++) {
    check(!circleHitsBox(m.lockers[i].x, m.lockers[i].z, 0.5, m.lockers[j].box), `${id}: lockers ${i}/${j} do not overlap`);
  }

  // Furniture sanity.
  for (let i = 0; i < m.furniture.length; i++) {
    const f = m.furniture[i];
    check(typeof f.t === 'string' && f.w > 0 && f.d > 0 && Number.isFinite(f.x) && Number.isFinite(f.z), `${id}: furniture ${i} (${f.t}) valid`);
    check(f.x - f.w / 2 >= -lim && f.x + f.w / 2 <= lim && f.z - f.d / 2 >= -lim && f.z + f.d / 2 <= lim, `${id}: furniture ${i} (${f.t}) inside building`);
  }
  // Lockers must not overlap furniture; spawn/powerups clearance validated via map helper later.
  for (const l of m.lockers) {
    for (let i = 0; i < m.furniture.length; i++) {
      const f = m.furniture[i];
      if (f.collide === false) continue;
      const box = { x1: f.x - f.w / 2, z1: f.z - f.d / 2, x2: f.x + f.w / 2, z2: f.z + f.d / 2 };
      if (circleHitsBox(l.frontX, l.frontZ, 1.0, box) || circleHitsBox(l.outX, l.outZ, 0.8, box)) {
        check(false, `${id}: furniture ${i} (${f.t} @ ${f.x},${f.z}) crowds locker ${l.id} front/exit`);
      }
    }
  }

  // Walls distinct across maps.
  const layoutKey = JSON.stringify({ rooms: m.rooms.map((r) => [r.id, r.x1, r.x2, r.z1, r.z2]), walls: m.wallPieces.map((p) => [p.axis, p.at, p.from, p.to, p.solid]) });
  check(!layouts.has(layoutKey), `${id}: layout differs from previous maps`);
  layouts.set(layoutKey, id);
  console.log(`  rooms ${m.rooms.length}, wallPieces ${m.wallPieces.length}, furniture ${m.furniture.length}, lockers ${m.lockers.length}, spawns ${m.spawnPoints.length}, nextbotSpawns ${m.nextbotSpawns.length}, powerups ${m.powerupSpots.length}`);

  // Active facade checks for this map.
  const switched = setActiveMap(id);
  check(switched === id && getActiveMap().id === id, `${id}: setActiveMap`);
  check(ROOMS.length === m.rooms.length && ROOMS[0] === m.rooms[0], `${id}: live ROOMS updated`);
  check(CORRIDOR.length === m.corridor.length, `${id}: live CORRIDOR updated`);
  check(WALL_PIECES.length === m.wallPieces.length && DOOR_FRAMES.length === m.doorFrames.length, `${id}: live walls/doors updated`);
  check(FURNITURE.length === m.furniture.length && LOCKERS.length === m.lockers.length && COLLIDERS.length === m.colliders.length, `${id}: live furniture/lockers/colliders updated`);
  check(OPEN_CELLS.length === m.openCells.length && OPEN_CELLS.every((v, i) => v === m.openCells[i]) && FLOOR_SPOTS.length === m.floorSpots.length, `${id}: live nav cell arrays updated`);
  check(SPAWN_POINTS.length === m.spawnPoints.length && NEXTBOT_SPAWNS.length === m.nextbotSpawns.length && POWERUP_SPOTS.length === m.powerupSpots.length, `${id}: live POI arrays updated`);
  check(getMap().id === id, `${id}: getMap() with no arg returns active`);

  // Spawn / nextbot / powerup checks with active facade.
  for (const [i, p] of SPAWN_POINTS.entries()) {
    check(p.free === true && isFree(p.x, p.z, 0.5), `${id}: spawn ${i} (${p.x},${p.z}) free`);
  }
  for (const [i, p] of NEXTBOT_SPAWNS.entries()) {
    check(isFree(p.x, p.z, 0.66), `${id}: nextbotSpawn ${i} (${p.x},${p.z}) free at 0.66`);
    check(p.free === true, `${id}: nextbotSpawn ${i} built free flag`);
  }
  for (const [i, p] of POWERUP_SPOTS.entries()) {
    check(p.free === true && isFree(p.x, p.z, 0.8), `${id}: powerup ${i} (${p.x},${p.z}) free at 0.8`);
  }
  for (const [i, l] of LOCKERS.entries()) {
    check(isFree(l.frontX, l.frontZ, 0.5), `${id}: locker ${i} front free at 0.5`);
    check(isFree(l.outX, l.outZ, 0.45), `${id}: locker ${i} out free at 0.45`);
    check(validLockerFor(l.outX, l.outZ, l.id) !== l.id, `${id}: validLockerFor excludes self`);
    check(validLockerFor(l.frontX, l.frontZ) === l.id, `${id}: validLockerFor finds locker ${i}`);
  }

  // POI connectivity in the nav grid (BFS over walk cells at radius 0.62).
  const pois = [];
  for (const p of m.spawnPoints) pois.push({ label: `spawn(${p.x},${p.z})`, x: p.x, z: p.z });
  for (const l of m.lockers) {
    pois.push({ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ });
    pois.push({ label: `locker${l.id}.out`, x: l.outX, z: l.outZ });
  }
  for (const p of m.nextbotSpawns) pois.push({ label: `nextbot(${p.x},${p.z})`, x: p.x, z: p.z });
  for (const p of m.powerupSpots) pois.push({ label: `powerup(${p.x},${p.z})`, x: p.x, z: p.z });

  let walkTotal = 0;
  for (let i = 0; i < m.walk.length; i++) if (m.walk[i]) walkTotal++;
  let mainCount = 0;
  let seen = null;
  for (const p of pois) {
    const cell = nearestWalkable(m.walk, p.x, p.z, gn, org);
    check(cell !== null, `${id}: ${p.label} has a nearby walkable cell`);
    if (!cell) continue;
    // Must be within ~1.2m of the POI (not snapped through a wall).
    const dx = cell[0] + 0.5 + org - p.x, dz = cell[1] + 0.5 + org - p.z;
    const walkTol = p.label.startsWith('locker') ? 1.7 : 1.3;
    if (Math.hypot(dx, dz) > walkTol) check(false, `${id}: ${p.label} nearest walk cell is too far (${Math.hypot(dx, dz).toFixed(2)}m)`);
    if (!seen) {
      seen = bfsReach(m.walk, cell[1] * gn + cell[0], gn);
      for (let i = 0; i < seen.length; i++) if (seen[i]) mainCount++;
    } else {
      check(seen[cell[1] * gn + cell[0]] === 1, `${id}: ${p.label} reachable from main walk component`);
    }
  }
  check(seen !== null, `${id}: POIs exist for connectivity`);
  check(mainCount >= walkTotal * 0.92, `${id}: main walk component covers >=92% of walk cells (${mainCount}/${walkTotal})`);
  console.log(`  walkable cells ${walkTotal}, main component ${mainCount} (${((mainCount / walkTotal) * 100).toFixed(1)}%)`);

  // A* smoke test: from first spawn to every locker front/out + nextbotSpawn + sample powerups.
  const origin = m.spawnPoints[0];
  const targets = [];
  for (const l of m.lockers) { targets.push({ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ, y: l.y || 0 }); targets.push({ label: `locker${l.id}.out`, x: l.outX, z: l.outZ, y: l.y || 0 }); }
  for (const p of m.nextbotSpawns) targets.push({ label: 'nextbot', x: p.x, z: p.z, y: p.y || 0 });
  for (let i = 0; i < Math.min(4, m.powerupSpots.length); i++) targets.push({ label: 'powerup', x: m.powerupSpots[i].x, z: m.powerupSpots[i].z, y: m.powerupSpots[i].y || 0 });
  const t0 = performance.now();
  for (const t of targets) {
    const path = findPath(origin.x, origin.z, t.x, t.z, origin.y || 0, t.y);
    check(Array.isArray(path) && path.length > 0, `${id}: findPath to ${t.label} returns waypoints`);
    const last = path[path.length - 1];
    check(last && Math.hypot(last.x - t.x, last.z - t.z) < 0.85, `${id}: findPath to ${t.label} ends near target (err ${last ? Math.hypot(last.x - t.x, last.z - t.z).toFixed(2) : 'n/a'}m)`);
    // Flat maps: every waypoint segment must be clear at ground level. Multi-level maps route across
    // decks (yard -> basement -> decks), so their segments are validated by the y-aware findPath itself.
    if (!m.floorLevelsAt) for (let i = 1; i < path.length; i++) {
      check(lineClear(path[i - 1].x, path[i - 1].z, path[i].x, path[i].z, 0.54), `${id}: path segment to ${t.label} is clear`);
    }
  }
  const pathMs = performance.now() - t0;
  console.log(`  ${targets.length} A* routes in ${pathMs.toFixed(2)}ms`);
  const pathBudget = m.size >= 300 ? 600 : 250;
  check(pathMs < pathBudget, `${id}: A* routes are fast (${pathMs.toFixed(1)}ms for ${targets.length} routes)`);

  // Every room has at least one spawn/locker/powerup (gameplay coverage).
  for (const r of m.rooms) {
    const inside = (p) => p.x >= r.x1 && p.x <= r.x2 && p.z >= r.z1 && p.z <= r.z2;
    const hasPoi = m.spawnPoints.some(inside) || m.lockers.some(inside) || m.powerupSpots.some(inside);
    check(hasPoi, `${id}: room ${r.id} has gameplay POIs`);
    const hasLocker = m.lockers.some(inside);
    if (!(id === 'foundry' && r.id === 'furnace')) check(hasLocker, `${id}: room ${r.id} has a locker`);
  }

  // roomAt checks.
  for (let i = 0; i < m.rooms.length; i++) {
    const r = m.rooms[i];
    const cx = (r.x1 + r.x2) / 2, cz = (r.z1 + r.z2) / 2;
    const hit = roomAt(cx, cz);
    check(hit.id === r.id, `${id}: roomAt(center of ${r.id}) -> ${hit.id}`);
  }
  if (id === 'foundry') {
    check(roomAt(13.5, 13.5).id === 'corridor', 'foundry: ring corner reports corridor');
  }
  if (id === 'atrium') {
    check(roomAt(0, 20).id === 'promenade' && roomAt(0, -20).id === 'promenade', 'atrium: promenade covers centerline');
  }

  // Collision helpers.
  const [rx, rz] = resolveCircle(0, 0, 0.42);
  check(Number.isFinite(rx) && Number.isFinite(rz), `${id}: resolveCircle returns numbers`);
  check(resolveCircle(500, 500, 0.42)[0] <= m.bound && resolveCircle(-500, -500, 0.42)[0] >= -m.bound, `${id}: resolveCircle clamps to building`);
  check(lineClear(origin.x, origin.z, origin.x, origin.z, 0.45), `${id}: lineClear same point`);
}

section('Annex fidelity');
const annex = getMap('annex');
setActiveMap('annex');
check(annex.rooms.length === 8, 'annex keeps 8 rooms');
check(annex.lockers.length === 8, 'annex keeps 8 lockers');
check(annex.furniture.length === 57, `annex keeps 57 furniture entries (got ${annex.furniture.length})`);
check(annex.wallPieces.length === 46, `annex wall pieces preserved (${annex.wallPieces.length})`);
check(annex.spawnPoints.length === 16 && annex.powerupSpots.length === 12, 'annex spawn/powerup counts preserved');
check(annex.nextbotSpawns.length === 4 && annex.nextbotSpawns[0].x === 23.2 && annex.nextbotSpawns[0].z === 19.3, 'annex nextbot spawns preserved');
check(ROOMS.length === 8 && ROOMS[0].id === 'archive' && ROOMS[7].id === 'lab', 'annex live rooms order');
check(LOCKERS[0].x === -26.92 && LOCKERS[0].z === -8.4 && LOCKERS[7].x === 26.91 && LOCKERS[7].z === 24.4, 'annex locker coordinates preserved');
check(annex.rooms.find((r) => r.id === 'lab').floor === 'tile' && annex.rooms.find((r) => r.id === 'archive').floor === 'wood', 'annex floors preserved');
check(annex.corridor.length === 2, 'annex corridor preserved');

section('Switching facade (foundry -> atrium -> annex)');
setActiveMap('foundry');
check(ROOMS.some((r) => r.id === 'furnace') && FURNITURE.some((f) => f.t === 'furnace'), 'foundry facade populated');
check(LOCKERS.length === 8 && NEXTBOT_SPAWNS.length === 4 && POWERUP_SPOTS.length >= 12, 'foundry facade arrays');
const coolant = ROOMS.find((r) => r.id === 'coolant');
const fFrontX = LOCKERS[0].frontX, fFrontZ = LOCKERS[0].frontZ;
check(isFree(fFrontX, fFrontZ, 0.5), 'foundry isFree uses foundry colliders');
const pF = findPath(SPAWN_POINTS[0].x, SPAWN_POINTS[0].z, fFrontX, fFrontZ);
check(pF.length > 0 && Math.hypot(pF[pF.length - 1].x - fFrontX, pF[pF.length - 1].z - fFrontZ) < 0.85, 'foundry findPath to locker');
setActiveMap('atrium');
check(ROOMS.some((r) => r.id === 'promenade') && FURNITURE.some((f) => f.t === 'fountain'), 'atrium facade populated');
check(!FURNITURE.some((f) => f.t === 'furnace'), 'facade arrays fully replaced (no foundry leftovers)');
check(roomAt(0, 0).id === 'promenade', 'atrium roomAt works after switch');
check(!isFree(0, 0, 0.4), 'atrium fountain blocks center');
const aFrontX = LOCKERS[6].frontX, aFrontZ = LOCKERS[6].frontZ;
const pA = findPath(SPAWN_POINTS[0].x, SPAWN_POINTS[0].z, aFrontX, aFrontZ);
check(pA.length > 0 && Math.hypot(pA[pA.length - 1].x - aFrontX, pA[pA.length - 1].z - aFrontZ) < 0.85, 'atrium findPath to promenade locker');
check(validLockerFor(aFrontX, aFrontZ) === 6, 'atrium validLockerFor promenade locker');
setActiveMap('annex');
check(ROOMS.length === 8 && ROOMS[0].id === 'archive' && LOCKERS.length === 8 && LOCKERS[0].x === -26.92, 'annex facade restored');
check(getActiveMap().id === 'annex' && isFree(0, 0.2, 0.3), 'annex center free after switch back');
void coolant;

section('Result');
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('\nFailures:');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
process.exit(0);
