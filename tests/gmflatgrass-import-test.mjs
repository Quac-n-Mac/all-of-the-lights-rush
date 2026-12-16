// Independent checks for the imported bonus map GM_FLATGRASS (gm_flatgrass.glb + src/maps/gmflatgrass.js).
// Run: node tests/gmflatgrass-import-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAP_IDS, MAP_INFO, FEATURED_MAP_IDS, getMap, setActiveMap, isFree, findPath, validLockerFor,
  circleHitsBox, roomAt, SPAWN_POINTS, NEXTBOT_SPAWNS, POWERUP_SPOTS, LOCKERS,
} from '../src/map.js';
import def, { FLATGRASS_SCALE, FLATGRASS_WATER_Y, FLATGRASS_SHORE } from '../src/maps/gmflatgrass.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
const failures = [];
function check(cond, msg) { if (cond) { passed++; return; } failed++; failures.push(msg); console.error('  FAIL:', msg); }
function section(name) { console.log('\n== ' + name + ' =='); }

section('Registry');
check(MAP_IDS.includes('gmflatgrass'), 'gmflatgrass registered in MAP_IDS');
check(FEATURED_MAP_IDS.includes('gmflatgrass'), 'gmflatgrass is a featured map');
check(MAP_INFO.some((m) => m.id === 'gmflatgrass' && m.category === 'featured'), 'MAP_INFO entry is featured');
check(def.id === 'gmflatgrass' && def.featured === 'gmflatgrass' && def.navmap === false, 'def id/featured/navmap');
check(def.theme === 'gmflatgrass' && def.size === 384 && def.category === 'featured', 'def theme/size/category');
check(FLATGRASS_SCALE === 0.8 && def.flatgrass.scale === FLATGRASS_SCALE, 'GLB drawn at 0.8 scale');
check(def.flatgrass.waterSurface === FLATGRASS_WATER_Y && FLATGRASS_SHORE === 155.2, 'water surface/shore constants');

section('Map data');
const m = getMap('gmflatgrass');
setActiveMap('gmflatgrass');
const half = m.size / 2;
check(m.rooms.length >= 6, `rooms >= 6 (${m.rooms.length})`);
check(m.lockers.length >= 6, `lockers >= 6 (${m.lockers.length})`);
check(m.spawnPoints.length >= 10, `spawns >= 10 (${m.spawnPoints.length})`);
check(m.nextbotSpawns.length >= 3, `nextbotSpawns >= 3 (${m.nextbotSpawns.length})`);
check(m.powerupSpots.length >= 8, `powerups >= 8 (${m.powerupSpots.length})`);
check(m.rooms.every((r) => r.x1 < r.x2 && r.z1 < r.z2 && r.x1 >= -half && r.x2 <= half && r.z1 >= -half && r.z2 <= half), 'rooms inside arena');
check(m.rooms.every((r) => /^#[0-9a-f]{6}$/i.test(r.accent) && /^#[0-9a-f]{6}$/i.test(r.fill) && typeof r.name === 'string' && typeof r.tag === 'string' && typeof r.floor === 'string'), 'room fields (accent/fill/name/tag/floor)');
for (const r of m.rooms) {
  const inside = (p) => p.x >= r.x1 && p.x <= r.x2 && p.z >= r.z1 && p.z <= r.z2;
  check(m.lockers.some(inside), `room ${r.id} has a locker`);
  const hit = roomAt((r.x1 + r.x2) / 2, (r.z1 + r.z2) / 2);
  check(hit && hit.id === r.id, `roomAt(center of ${r.id}) -> ${hit && hit.id}`);
}
// Non-overlapping rooms.
for (let i = 0; i < m.rooms.length; i++) for (let j = i + 1; j < m.rooms.length; j++) {
  const a = m.rooms[i], b = m.rooms[j];
  const overlap = a.x1 < b.x2 && a.x2 > b.x1 && a.z1 < b.z2 && a.z2 > b.z1;
  check(!overlap, `rooms ${a.id}/${b.id} do not overlap`);
}

section('Collision & solidBoxes');
check(Array.isArray(def.solidBoxes) && def.solidBoxes.length >= 20, `solidBoxes present (${def.solidBoxes.length})`);
check(def.solidBoxes.every((b) => b.x1 < b.x2 && b.z1 < b.z2), 'solidBoxes are valid rects');
check(def.solidBoxes.every((b) => b.x1 >= -half && b.x2 <= half && b.z1 >= -half && b.z2 <= half), 'solidBoxes inside arena');
const area = def.solidBoxes.reduce((s, b) => s + (b.x2 - b.x1) * (b.z2 - b.z1), 0);
const arenaArea = m.size * m.size;
check(area / arenaArea > 0.001 && area / arenaArea < 0.5, `solidBoxes cover a sensible area (${(100 * area / arenaArea).toFixed(2)}%)`);
const K = def.flatgrass.scale;
check(isFree(K * -24, 0, 0.8) === true || !circleHitsBox(K * -24, 0, 0.8, def.solidBoxes[0]), 'open field probe');
// The building walls block: probes inside the wall ring must not be free at 0.5 m.
check(!isFree(K * -20.62, 0, 0.5), 'west hall outer wall blocks (scaled)');
check(!isFree(K * 7.88, 0, 0.5), 'east hall inner wall blocks (scaled)');
check(!isFree(K * 14, 0, 0.5), 'raised annex block blocks (scaled)');
check(isFree(0, 0, 0.62), 'centre passage (0, 0) is free');

section('Water ring & lake bed');
const halfBound = m.bound;
check(typeof def.waterAt === 'function' && typeof def.floorAt === 'function', 'def exports waterAt and floorAt');
check(typeof m.floorAt === 'function', 'map facade exposes floorAt');
check(def.waterAt(0, 0) === null && def.waterAt(120, 0) === null && def.waterAt(0, -150) === null, 'waterAt is null on the grass island');
check(def.waterAt(FLATGRASS_SHORE + 2, 0) === FLATGRASS_WATER_Y, 'waterAt reports the surface just off the shore');
check(def.waterAt(0, 170) === FLATGRASS_WATER_Y && def.waterAt(-180, 180) === FLATGRASS_WATER_Y, 'water ring exists on every side and in the corners');
check(def.waterAt(halfBound - 1, 0) === FLATGRASS_WATER_Y, 'water reaches the arena bound (swimmable, not cut off by an invisible wall on the beach)');
check(def.floorAt(0, 0) === 0 && def.floorAt(150, 150) === 0, 'island floor is y = 0');
const wadeY = def.floorAt(FLATGRASS_SHORE + 1, 0);
check(wadeY < FLATGRASS_WATER_Y && FLATGRASS_WATER_Y - wadeY < 1.0, `shore slope gives a wading zone (depth ${(FLATGRASS_WATER_Y - wadeY).toFixed(2)} m)`);
const swimFloor = def.floorAt(170, 0);
check(FLATGRASS_WATER_Y - swimFloor >= 1.0, `water is swimmable beyond the wade zone (depth ${(FLATGRASS_WATER_Y - swimFloor).toFixed(2)} m)`);
check(Math.abs(def.floorAt(191, 0) - (FLATGRASS_WATER_Y - def.flatgrass.waterMaxDepth)) < 1e-6, 'lake bed caps at max depth');
check(def.flatgrass.shore === FLATGRASS_SHORE && def.floorAt(FLATGRASS_SHORE - 0.5, 0) === 0, 'shore edge matches the floor function');
for (const [x, z] of [[170, 0], [0, -170], [-175, 175], [160, -160]]) {
  const fy = def.floorAt(x, z);
  check(Number.isFinite(fy) && fy < FLATGRASS_WATER_Y && isFree(x, z, 0.5), `water cell (${x},${z}) is walkable lake bed at y=${fy.toFixed(2)}`);
}
// POIs stay on dry land: no orb/spawn point may sit in the lake.
for (const p of [...m.spawnPoints, ...m.nextbotSpawns, ...m.powerupSpots]) {
  check(def.waterAt(p.x, p.z) === null, `POI (${p.x},${p.z}) on dry land`);
}

section('Lockers');
for (const [i, l] of m.lockers.entries()) {
  const nearWall = m.colliders.some((c) => {
    if (c.kind !== 'wall' && c.kind !== 'outer') return false;
    const dx = l.x < c.x1 ? c.x1 - l.x : l.x > c.x2 ? l.x - c.x2 : 0;
    const dz = l.z < c.z1 ? c.z1 - l.z : l.z > c.z2 ? l.z - c.z2 : 0;
    return Math.hypot(dx, dz) <= 0.45;
  });
  check(nearWall, `locker ${i} (${l.room}) sits against a wall`);
  check(isFree(l.frontX, l.frontZ, 0.5), `locker ${i} front free at 0.5`);
  check(isFree(l.outX, l.outZ, 0.45), `locker ${i} out free at 0.45`);
  check(validLockerFor(l.frontX, l.frontZ) === l.id, `validLockerFor finds locker ${i}`);
  check(l.room && m.rooms.some((r) => r.id === l.room), `locker ${i} room ${l.room} exists`);
}
for (let i = 0; i < m.lockers.length; i++) for (let j = i + 1; j < m.lockers.length; j++) {
  check(!circleHitsBox(m.lockers[i].x, m.lockers[i].z, 0.5, m.lockers[j].box), `lockers ${i}/${j} do not overlap`);
}

section('POIs free');
for (const [i, p] of SPAWN_POINTS.entries()) check(p.free === true && isFree(p.x, p.z, 0.5), `spawn ${i} free`);
for (const [i, p] of NEXTBOT_SPAWNS.entries()) check(p.free === true && isFree(p.x, p.z, 0.66), `nextbotSpawn ${i} free at 0.66`);
for (const [i, p] of POWERUP_SPOTS.entries()) check(p.free === true && isFree(p.x, p.z, 0.8), `powerup ${i} free at 0.8`);
check(LOCKERS.length === m.lockers.length, 'live LOCKERS updated');

section('Reachability & A*');
const pois = [];
for (const p of m.spawnPoints) pois.push({ label: `spawn(${p.x},${p.z})`, x: p.x, z: p.z });
for (const l of m.lockers) { pois.push({ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ }); pois.push({ label: `locker${l.id}.out`, x: l.outX, z: l.outZ }); }
for (const p of m.nextbotSpawns) pois.push({ label: `nextbot(${p.x},${p.z})`, x: p.x, z: p.z });
for (const p of m.powerupSpots) pois.push({ label: `powerup(${p.x},${p.z})`, x: p.x, z: p.z, r: 0.8 });
const gn = m.gridN, org = m.origin;
function nearestWalk(x, z) {
  const ix = Math.floor(x - org), iz = Math.floor(z - org);
  for (let r = 0; r <= 9; r++) {
    let best = null, bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
      if (!m.walk[nz * gn + nx]) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = [nx, nz]; }
    }
    if (best) return best;
  }
  return null;
}
let walkTotal = 0; for (const v of m.walk) if (v) walkTotal++;
let seen = null, mainCount = 0;
for (const p of pois) {
  const c = nearestWalk(p.x, p.z);
  check(c !== null, `${p.label} has a nearby walkable cell`);
  if (!c) continue;
  const d = Math.hypot(org + c[0] + 0.5 - p.x, org + c[1] + 0.5 - p.z);
  check(d <= 1.3, `${p.label} nearest walk cell within 1.3 m (${d.toFixed(2)})`);
  if (!seen) {
    seen = new Uint8Array(gn * gn);
    const q = new Int32Array(gn * gn); let head = 0, tail = 0;
    const s = c[1] * gn + c[0]; seen[s] = 1; q[tail++] = s;
    while (head < tail) {
      const cur = q[head++], cx = cur % gn, cz = (cur / gn) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0), nz = cz + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
        const ni = nz * gn + nx;
        if (!m.walk[ni] || seen[ni]) continue;
        seen[ni] = 1; q[tail++] = ni;
      }
    }
    for (let i = 0; i < seen.length; i++) if (seen[i]) mainCount++;
  } else check(seen[c[1] * gn + c[0]] === 1, `${p.label} reachable from main walk component`);
}
check(mainCount >= walkTotal * 0.92, `main walk component covers >= 92% (${mainCount}/${walkTotal})`);
console.log(`  walkable cells ${walkTotal}, main component ${mainCount} (${((mainCount / walkTotal) * 100).toFixed(1)}%)`);
const o = m.spawnPoints[0];
const targets = [...m.lockers.flatMap((l) => [{ label: `locker${l.id}.front`, x: l.frontX, z: l.frontZ }, { label: `locker${l.id}.out`, x: l.outX, z: l.outZ }]), ...m.nextbotSpawns.map((p) => ({ label: 'nextbot', x: p.x, z: p.z })), ...m.powerupSpots.slice(0, 4).map((p) => ({ label: 'powerup', x: p.x, z: p.z }))];
const t0 = performance.now();
for (const t of targets) {
  const path = findPath(o.x, o.z, t.x, t.z);
  const last = path[path.length - 1];
  check(path.length > 0 && Math.hypot(last.x - t.x, last.z - t.z) < 0.85, `findPath to ${t.label} ends near target`);
}
const ms = performance.now() - t0;
console.log(`  ${targets.length} A* routes in ${ms.toFixed(1)} ms`);
check(ms < 250, `A* routes fast (${ms.toFixed(0)} ms)`);

section('GLB assets');
const glbPath = path.join(ROOT, 'public/models/gm_flatgrass.glb');
check(fs.existsSync(glbPath), 'public/models/gm_flatgrass.glb exists');
if (fs.existsSync(glbPath)) {
  const buf = fs.readFileSync(glbPath);
  check(buf.readUInt32LE(0) === 0x46546c67, 'GLB magic');
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const mats = new Set((j.materials || []).map((x) => x.name));
  for (const n of ['grass', 'brick', 'concrete', 'annex', 'sand', 'water']) check(mats.has(n), `GLB material ${n}`);
  check((j.images || []).length >= 4, `GLB embedded textures (${(j.images || []).length})`);
  const mesh = j.meshes && j.meshes[0];
  check(mesh && mesh.primitives && mesh.primitives.length >= 6, 'GLB mesh primitives');
  check(buf.length < 3 * 1024 * 1024, `GLB size reasonable (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}
const skyPng = path.join(ROOT, 'public/models/gm_flatgrass/sky_gradient.png');
check(fs.existsSync(skyPng), 'sky gradient reference exists');

section('Builder static checks');
const builder = fs.readFileSync(path.join(ROOT, 'src/gmFlatgrass.js'), 'utf8');
check(/GLTFLoader/.test(builder), 'builder uses GLTFLoader');
check(/gm_flatgrass\.glb/.test(builder), 'builder loads models/gm_flatgrass.glb');
check(/configureSunShadow/.test(builder), 'builder configures sun shadow');
check(/gmodMaterial/.test(builder), 'builder applies gmodMaterial');
check(/requestShadowBake/.test(builder), 'builder re-bakes shadows after load');
check(/root\.parent/.test(builder), 'builder guards late GLB load after map switch');
check(/HemisphereLight/.test(builder) && /DirectionalLight/.test(builder), 'builder adds daylight lights');
check(/fog/i.test(builder), 'builder sets fog');
check(/model\.scale\.setScalar\(modelScale\)/.test(builder), 'builder scales the GLB to the 0.8 game scale');
check(/waterSurface \/ modelScale/.test(builder), 'builder lifts the water plane to the water surface height');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.error('\nFailures:'); for (const f of failures) console.error(' - ' + f); process.exit(1); }
process.exit(0);
