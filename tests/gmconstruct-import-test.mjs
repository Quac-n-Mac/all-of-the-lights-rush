// Independent verification of the imported GM_CONSTRUCT map (Sketchfab / Models Resource rip).
// Run: node tests/gmconstruct-import-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAP_IDS, MAP_INFO, getMap, setActiveMap,
  ROOMS, CORRIDOR, COLLIDERS, LOCKERS, SPAWN_POINTS, NEXTBOT_SPAWNS, POWERUP_SPOTS, FURNITURE,
  circleHitsBox, isFree, resolveCircle, lineClear, findPath, roomAt, validLockerFor,
} from '../src/map.js';
import { FEATURED_DEFS } from '../src/maps/featured.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
  const ix = toCell(x, n, origin), iz = toCell(z, n, origin);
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

// ---------------------------------------------------------------------------
section('Registry');
const def = FEATURED_DEFS.find((d) => d.id === 'gmconstruct');
check(!!def, 'gmconstruct is in FEATURED_DEFS');
check(MAP_IDS.includes('gmconstruct'), 'gmconstruct is a registered map id');
check(MAP_INFO.some((m) => m.id === 'gmconstruct'), 'gmconstruct appears in MAP_INFO');
if (!def) {
  console.error('\nMap not registered yet. Aborting geometry checks.');
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(1);
}
check(def.name === 'GM CONSTRUCT', `name is GM CONSTRUCT (${def.name})`);
check(def.category === 'featured', 'category is featured');
check(def.navmap === false, 'navmap is false');
check(def.featured === 'gmconstruct', 'featured key is gmconstruct');
check(typeof def.theme === 'string' && def.theme.length > 0, 'theme is set');
check(def.size === 384, `size is 384 (got ${def.size})`);
check(typeof def.accent === 'string' && /^#[0-9a-f]{6}$/i.test(def.accent), 'accent hex');
check(def.palette && typeof def.palette.bgTop === 'string' && typeof def.palette.wall === 'string' && typeof def.palette.locker === 'string', 'palette fields');
check(typeof def.blurb === 'string' && def.blurb.length > 20, 'blurb set');
check(Array.isArray(def.solidBoxes) && def.solidBoxes.length >= 20, `solidBoxes present (${def.solidBoxes ? def.solidBoxes.length : 0})`);
check(def.mall === undefined || def.mall === null || typeof def.mall === 'object', 'no bogus mall field');

// ---------------------------------------------------------------------------
section('Map data (live facade)');
check(setActiveMap('gmconstruct') === 'gmconstruct', 'setActiveMap(gmconstruct)');
const m = getMap('gmconstruct');
const half = m.size / 2, gn = m.gridN, org = m.origin;
check(m.size === 384 && gn === 384 && m.walk.length === 384 * 384, '384 m nav grid');
check(m.origin === -192 && m.bound === 191.25, 'world frame for 384 m');
check(typeof m.floorAt === 'function' && typeof m.floorLevelsAt === 'function', 'multi-level floorAt / floorLevelsAt exported');
check(typeof m.waterAt === 'function' && Math.abs(m.waterAt(0, -60) - (-0.29)) < 0.05 && m.waterAt(0, 12) === null, 'waterAt marks the lake surface');
check(m.rooms.length >= 6, `at least 6 rooms (${m.rooms.length})`);
check(m.lockers.length >= 6, `at least 6 lockers (${m.lockers.length})`);
check(m.spawnPoints.length >= 10, `at least 10 spawn points (${m.spawnPoints.length})`);
check(m.nextbotSpawns.length >= 3, `at least 3 nextbot spawns (${m.nextbotSpawns.length})`);
check(m.powerupSpots.length >= 8, `at least 8 powerup spots (${m.powerupSpots.length})`);
check(ROOMS.length === m.rooms.length && LOCKERS.length === m.lockers.length, 'live arrays updated');

// Scaled model footprint (x2.4): raw bounds + (17.36, 1.48, 9.6), then x2.4 -> x -93.9..93.9, z -133.6..133.6.
const FOOT = { x1: -95, x2: 95, z1: -135, z2: 135 };
const boxBlocks = (b, x, z, r, y) => (b.y1 === undefined || (b.y1 < y + 1.75 && b.y2 > y + 0.25)) && circleHitsBox(x, z, r, b);
const hitsAt = (x, z, r, y) => def.solidBoxes.some((b) => boxBlocks(b, x, z, r, y));

for (const r of m.rooms) {
  check(r.x1 < r.x2 && r.z1 < r.z2, `room ${r.id} non-empty`);
  check(r.x1 >= -half && r.x2 <= half && r.z1 >= -half && r.z2 <= half, `room ${r.id} inside arena`);
  check(r.x1 >= FOOT.x1 && r.x2 <= FOOT.x2 && r.z1 >= FOOT.z1 && r.z2 <= FOOT.z2, `room ${r.id} inside model footprint (${r.x1},${r.z1}..${r.x2},${r.z2})`);
  check(/^#[0-9a-f]{6}$/i.test(r.accent) && /^#[0-9a-f]{6}$/i.test(r.fill), `room ${r.id} colors`);
  check(typeof r.name === 'string' && r.name.length > 0 && typeof r.tag === 'string', `room ${r.id} name/tag`);
}
const roomIds = new Set(m.rooms.map((r) => r.id));
check(roomIds.size === m.rooms.length, 'unique room ids');
for (const c of m.corridor) {
  check(c.x1 < c.x2 && c.z1 < c.z2 && c.x1 >= -half && c.x2 <= half && c.z1 >= -half && c.z2 <= half, 'corridor piece inside arena');
}
for (const r of m.rooms) {
  const inside = (p) => p.x >= r.x1 && p.x <= r.x2 && p.z >= r.z1 && p.z <= r.z2;
  check(m.lockers.some(inside), `room ${r.id} has a locker`);
  const hasPoi = m.spawnPoints.some(inside) || m.lockers.some(inside) || m.powerupSpots.some(inside);
  check(hasPoi, `room ${r.id} has gameplay POIs`);
  const hit = roomAt((r.x1 + r.x2) / 2, (r.z1 + r.z2) / 2);
  check(hit && hit.id === r.id, `roomAt(centre of ${r.id}) -> ${hit && hit.id}`);
}

// ---------------------------------------------------------------------------
section('Collision & solidBoxes');
const lim = m.bound + 0.05;
check(def.solidBoxes.every((b) => b.x1 < b.x2 && b.z1 < b.z2), 'solidBoxes are valid rects');
check(def.solidBoxes.every((b) => b.x1 >= -half - 0.01 && b.x2 <= half + 0.01 && b.z1 >= -half - 0.01 && b.z2 <= half + 0.01), 'solidBoxes inside arena');
const totalArea = def.solidBoxes.reduce((s, b) => s + (b.x2 - b.x1) * (b.z2 - b.z1), 0);
const arenaArea = 384 * 384;
check(totalArea / arenaArea > 0.003 && totalArea / arenaArea < 0.95, `solidBoxes cover a sensible area (${(100 * totalArea / arenaArea).toFixed(2)}%)`);
// Every POI must be outside every def.solidBox at its gameplay clearance.
for (const s of m.spawnPoints) {
  const hit = hitsAt(s.x, s.z, 0.5, s.y || 0);
  check(!hit && s.free === true && isFree(s.x, s.z, 0.5, s.y || 0), `spawn (${s.x.toFixed(1)},${s.z.toFixed(1)},${(s.y || 0).toFixed(2)}) free of solidBoxes`);
}
for (const s of m.nextbotSpawns) {
  const hit = hitsAt(s.x, s.z, 0.66, s.y || 0);
  check(!hit && s.free === true && isFree(s.x, s.z, 0.66, s.y || 0), `nextbotSpawn (${s.x.toFixed(1)},${s.z.toFixed(1)},${(s.y || 0).toFixed(2)}) free of solidBoxes`);
}
for (const s of m.powerupSpots) {
  const hit = hitsAt(s.x, s.z, 0.8, s.y || 0);
  check(!hit && s.free === true && isFree(s.x, s.z, 0.8, s.y || 0), `powerup (${s.x.toFixed(1)},${s.z.toFixed(1)},${(s.y || 0).toFixed(2)}) free of solidBoxes`);
}
check(Number.isFinite(resolveCircle(0, 0, 0.42)[0]), 'resolveCircle(0,0) returns numbers');
check(resolveCircle(500, 500, 0.42)[0] <= m.bound && resolveCircle(-500, -500, 0.42)[0] >= -m.bound, 'resolveCircle clamps to arena');

// ---------------------------------------------------------------------------
section('Lockers');
const lockerIds = m.lockers.map((l) => l.id).sort((a, b) => a - b);
check(lockerIds.every((v, i) => v === i), 'locker ids 0..n-1');
for (const l of m.lockers) {
  check(Number.isFinite(l.yaw) && Number.isFinite(l.frontX) && Number.isFinite(l.frontZ) && Number.isFinite(l.outX) && Number.isFinite(l.outZ), `locker ${l.id} enriched fields`);
  check(l.box && l.box.x1 < l.box.x2 && l.box.z1 < l.box.z2, `locker ${l.id} box`);
  check(l.x >= FOOT.x1 && l.x <= FOOT.x2 && l.z >= FOOT.z1 && l.z <= FOOT.z2, `locker ${l.id} inside model footprint`);
  check(isFree(l.frontX, l.frontZ, 0.5, l.y || 0), `locker ${l.id} front free at 0.5`);
  check(isFree(l.outX, l.outZ, 0.45, l.y || 0), `locker ${l.id} out free at 0.45`);
  check(!m.lockers.some((o) => o.id !== l.id && circleHitsBox(l.frontX, l.frontZ, 0.5, o.box)), `locker ${l.id} front clear of other lockers`);
  check(!m.lockers.some((o) => o.id !== l.id && circleHitsBox(l.outX, l.outZ, 0.45, o.box)), `locker ${l.id} out clear of other lockers`);
  let nearWall = false;
  for (const c of m.colliders) {
    if (c.kind !== 'wall' && c.kind !== 'outer') continue;
    if (c.y1 !== undefined && (c.y1 >= (l.y || 0) + 1.75 || c.y2 <= (l.y || 0) + 0.25)) continue;
    const dx = l.x < c.x1 ? c.x1 - l.x : l.x > c.x2 ? l.x - c.x2 : 0;
    const dz = l.z < c.z1 ? c.z1 - l.z : l.z > c.z2 ? l.z - c.z2 : 0;
    if (Math.hypot(dx, dz) <= 0.45) { nearWall = true; break; }
  }
  check(nearWall, `locker ${l.id} sits against a wall`);
  check(validLockerFor(l.frontX, l.frontZ) === l.id, `validLockerFor finds locker ${l.id}`);
  check(validLockerFor(l.outX, l.outZ, l.id) !== l.id, `validLockerFor excludes self (${l.id})`);
}
for (let i = 0; i < m.lockers.length; i++) for (let j = i + 1; j < m.lockers.length; j++) {
  check(!circleHitsBox(m.lockers[i].x, m.lockers[i].z, 0.5, m.lockers[j].box), `lockers ${i}/${j} do not overlap`);
}

// ---------------------------------------------------------------------------
section('Furniture');
for (let i = 0; i < m.furniture.length; i++) {
  const f = m.furniture[i];
  check(typeof f.t === 'string' && f.w > 0 && f.d > 0 && Number.isFinite(f.x) && Number.isFinite(f.z), `furniture ${i} (${f.t}) valid`);
  check(f.x - f.w / 2 >= -lim && f.x + f.w / 2 <= lim && f.z - f.d / 2 >= -lim && f.z + f.d / 2 <= lim, `furniture ${i} (${f.t}) inside arena`);
}
for (const l of m.lockers) {
  for (let i = 0; i < m.furniture.length; i++) {
    const f = m.furniture[i];
    if (f.collide === false) continue;
    const box = { x1: f.x - f.w / 2, z1: f.z - f.d / 2, x2: f.x + f.w / 2, z2: f.z + f.d / 2 };
    check(!(circleHitsBox(l.frontX, l.frontZ, 1.0, box) || circleHitsBox(l.outX, l.outZ, 0.8, box)), `furniture ${i} (${f.t}) does not crowd locker ${l.id}`);
  }
}

// ---------------------------------------------------------------------------
section('POI reachability');
const pois = [];
for (const [i, p] of m.spawnPoints.entries()) pois.push({ label: `spawn${i}(${p.x.toFixed(1)},${p.z.toFixed(1)})`, x: p.x, z: p.z });
for (const l of m.lockers) {
  pois.push({ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ });
  pois.push({ label: `locker${l.id}.out`, x: l.outX, z: l.outZ });
}
for (const [i, p] of m.nextbotSpawns.entries()) pois.push({ label: `nextbot${i}(${p.x.toFixed(1)},${p.z.toFixed(1)})`, x: p.x, z: p.z });
for (const [i, p] of m.powerupSpots.entries()) pois.push({ label: `powerup${i}(${p.x.toFixed(1)},${p.z.toFixed(1)})`, x: p.x, z: p.z });
let walkTotal = 0;
for (let i = 0; i < m.walk.length; i++) if (m.walk[i]) walkTotal++;
let mainCount = 0, seen = null;
for (const p of pois) {
  const cell = nearestWalkable(m.walk, p.x, p.z, gn, org);
  check(cell !== null, `${p.label} has a nearby walkable cell`);
  if (!cell) continue;
  const dx = cell[0] + 0.5 + org - p.x, dz = cell[1] + 0.5 + org - p.z;
  const maxD = p.label.startsWith('locker') ? 1.7 : 1.3;
  check(Math.hypot(dx, dz) <= maxD, `${p.label} nearest walk cell within ${maxD} m (${Math.hypot(dx, dz).toFixed(2)} m)`);
  if (!seen) {
    seen = bfsReach(m.walk, cell[1] * gn + cell[0], gn);
    for (let i = 0; i < seen.length; i++) if (seen[i]) mainCount++;
  } else {
    check(seen[cell[1] * gn + cell[0]] === 1, `${p.label} reachable from the main walk component`);
  }
}
check(mainCount >= walkTotal * 0.92, `main walk component covers >= 92% of walk cells (${mainCount}/${walkTotal})`);
console.log(`  walkable cells ${walkTotal}, main component ${mainCount} (${((mainCount / walkTotal) * 100).toFixed(1)}%)`);

// A* routes from the first spawn to every locker front/out, nextbot and powerup.
const origin = m.spawnPoints[0];
const targets = [];
for (const l of m.lockers) { targets.push({ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ, y: l.y || 0 }); targets.push({ label: `locker${l.id}.out`, x: l.outX, z: l.outZ, y: l.y || 0 }); }
for (const p of m.nextbotSpawns) targets.push({ label: 'nextbot', x: p.x, z: p.z, y: p.y || 0 });
for (const p of m.powerupSpots) targets.push({ label: 'powerup', x: p.x, z: p.z, y: p.y || 0 });
const t0 = performance.now();
for (const t of targets) {
  const path = findPath(origin.x, origin.z, t.x, t.z, origin.y || 0, t.y);
  check(Array.isArray(path) && path.length > 0, `findPath to ${t.label} returns waypoints`);
  const last = path && path[path.length - 1];
  check(!!last && Math.hypot(last.x - t.x, last.z - t.z) < 0.85, `findPath to ${t.label} ends near target`);
  if (path) for (let i = 0; i < path.length; i++) {
    check(Number.isFinite(path[i].x) && Number.isFinite(path[i].z), `waypoint ${i} to ${t.label} finite`);
  }
}
const pathMs = performance.now() - t0;
console.log(`  ${targets.length} A* routes in ${pathMs.toFixed(2)} ms`);
check(pathMs < 600, `A* routes fast (${pathMs.toFixed(1)} ms)`);

// ---------------------------------------------------------------------------
section('GLB + skybox assets');
const glbPath = path.join(ROOT, 'public/models/gm_construct.glb');
check(fs.existsSync(glbPath), 'public/models/gm_construct.glb exists');
if (fs.existsSync(glbPath)) {
  const buf = fs.readFileSync(glbPath);
  check(buf.readUInt32LE(0) === 0x46546c67, 'GLB magic');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const names = new Set((json.materials || []).map((x) => x.name));
  for (const n of ['water_13', 'reflectiveglass001', 'color_room']) check(names.has(n), `GLB material ${n} present`);
  check(names.has('refinery_skybox') || names.has('sky:refinery_skybox'), 'GLB material refinery_skybox present');
  const nodeNames = new Set((json.nodes || []).map((n) => n.name));
  check(nodeNames.has('map'), 'GLB has map node');
  check(nodeNames.has('skybox'), 'GLB has skybox node');
  const badImg = (json.images || []).filter((im) => im.uri && !/^data:/.test(im.uri));
  check(badImg.length === 0, `GLB has no external image URIs (${badImg.length})`);
  const badBuf = (json.buffers || []).filter((b) => b.uri && !/^data:/.test(b.uri));
  check(badBuf.length === 0, 'GLB has no external buffers');
  const water = (json.materials || []).find((x) => x.name === 'water_13');
  check(water && water.alphaMode === 'BLEND', 'water_13 is alpha blended');
  const mirror = (json.materials || []).find((x) => x.name === 'reflectiveglass001');
  check(mirror && (mirror.pbrMetallicRoughness?.metallicFactor ?? 1) > 0.5, 'reflectiveglass001 is metallic/reflective');
  const white = (json.materials || []).find((x) => x.name === 'color_room');
  check(white && (white.pbrMetallicRoughness?.roughnessFactor ?? 1) > 0.6, 'color_room is matte white');
  const sky = (json.materials || []).find((x) => /(^|:)refinery_skybox$/.test(x.name || ''));
  check(!!sky, 'refinery_skybox material found');
  check((json.extensionsUsed || []).includes('KHR_materials_unlit'), 'GLB uses KHR_materials_unlit');
  const tris = (json.meshes || []).reduce((s, me) => s + (me.primitives || []).reduce((q, pr) => q + ((pr.indices != null ? (json.accessors[pr.indices]?.count || 0) : (json.accessors[pr.attributes?.POSITION]?.count || 0)) / 3), 0), 0);
  console.log(`  GLB ${(buf.length / 1048576).toFixed(2)} MB, ${(json.nodes || []).length} nodes, ${(json.meshes || []).length} meshes, ${names.size} materials, ~${Math.round(tris)} tris`);
  check(buf.length < 24 * 1024 * 1024, `GLB under 24 MB (${(buf.length / 1048576).toFixed(1)} MB)`);
}
const skyDir = path.join(ROOT, 'public/models/gm_construct');
for (const f of ['skybox_px.jpg', 'skybox_nx.jpg', 'skybox_py.jpg', 'skybox_ny.jpg', 'skybox_pz.jpg', 'skybox_nz.jpg', 'sky_gradient.png']) {
  check(fs.existsSync(path.join(skyDir, f)), `skybox file ${f} exists`);
}
for (const f of ['skybox_px.jpg', 'skybox_nx.jpg', 'skybox_py.jpg', 'skybox_ny.jpg', 'skybox_pz.jpg', 'skybox_nz.jpg']) {
  const p = path.join(skyDir, f);
  if (fs.existsSync(p)) check(fs.statSync(p).size > 2000, `skybox face ${f} is non-trivial (${fs.statSync(p).size} B)`);
}
const layout = JSON.parse(fs.readFileSync(path.join(ROOT, 'import/gm_construct/layout.json'), 'utf8'));
check(JSON.stringify(layout.suggestedOffset) === JSON.stringify([17.36, 1.48, 9.6]), 'layout suggestedOffset matches (17.36,1.48,9.6)');
check(layout.special && layout.special.water.material === 'water_13' && layout.special.mirror.material === 'reflectiveglass001' && layout.special.white.material === 'color_room', 'layout special materials');

// ---------------------------------------------------------------------------
section('Builder static checks');
const builderPath = path.join(ROOT, 'src/gmConstruct.js');
check(fs.existsSync(builderPath), 'src/gmConstruct.js exists');
if (fs.existsSync(builderPath)) {
  const src = fs.readFileSync(builderPath, 'utf8');
  check(/GLTFLoader/.test(src), 'builder uses GLTFLoader');
  check(/gm_construct\.glb|models\/gm_construct/.test(src), 'builder loads gm_construct.glb');
  check(/getObjectByName\(\s*['"]skybox['"]\s*\)/.test(src) && /visible\s*=\s*false|remove\(/.test(src), 'builder hides/removes the skybox diorama node');
  check(/17\.36/.test(src) && /1\.48/.test(src) && /9\.6/.test(src), 'builder applies offset (17.36, 1.48, 9.6)');
  check(/CubeTextureLoader|CubeTexture/.test(src) && /skybox_px\.jpg/.test(src), 'builder sets cubemap sky from skybox faces');
  check(/SRGBColorSpace/.test(src), 'cubemap color space set');
  check(/Fog|fog\s*=/.test(src), 'builder sets fog');
  check(/water_13/.test(src), 'builder handles water material');
  check(/reflectiveglass001/.test(src), 'builder handles mirror material');
  check(/color_room/.test(src), 'builder handles white room material');
  check(/requestShadowBake|gmodScene|gmodMaterial|applyGmodRenderer/.test(src), 'builder uses the gmod look pipeline / shadow bake');
  check(/dispose|switched|alive|activeId|epoch|cancelled|canceled|stale|loadToken|mapId/.test(src), 'builder guards against late load after a map switch');
  check(/export\s+function\s+buildGmConstruct\s*\(/.test(src), 'exports buildGmConstruct(root, anim, scene, map, lights)');
}

// Leave the registry in its default state.
setActiveMap('annex');

section('Result');
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('\nFailures:');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
process.exit(0);
