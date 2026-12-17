// Independent collision + level verification for GM MALLPARKING (imported gm_mallparking, 256 m arena, 1.75x).
// Checks the generated collision module (src/maps/gmmallparkingCollision.js), the gameplay placement
// (src/maps/gmmallparkingPOI.js) and the live map through map.js / sim.js.
// Run: node tests/gmmallparking-import-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { gmodMaterial } from '../src/gmodLook.js';
import * as C from '../src/maps/gmmallparkingCollision.js';
import { buildMallPOIs, MALL_SCALE } from '../src/maps/gmmallparkingPOI.js';
import gmmallparkingDef from '../src/maps/gmmallparking.js';
import { getMap, setActiveMap, isFree as mapIsFree, lineClear } from '../src/map.js';
import { stepHuman, SV_STEP_HEIGHT } from '../src/sim.js';

const { solidBoxes: BOX, RAMPS, SCALE, SIZE, BOUNDS, LEVELS, STEP_UP, GX0, GZ0, GNX, GNZ, floorAt, floorLevelsAt } = C;
const BOUND = SIZE / 2 - 0.75;
// Reference points below were authored at the old 2.54 scale; K maps them to the live 1.75 scale.
const K = SCALE / 2.54;

let passed = 0, failed = 0;
const failures = [];
function check(ok, msg) {
  if (ok) { passed++; return true; }
  failed++; failures.push(msg);
  return false;
}
function section(name) { console.log('\n== ' + name + ' =='); }

// ---------------------------------------------------------------------------
// Spatial hash over the collision boxes (same body-band rule as src/map.js)
// ---------------------------------------------------------------------------
const HC = 8;
const hcells = new Map();
for (let i = 0; i < BOX.length; i++) {
  const b = BOX[i];
  const x0 = Math.floor((b.x1 - 1.3) / HC), x1 = Math.floor((b.x2 + 1.3) / HC);
  const z0 = Math.floor((b.z1 - 1.3) / HC), z1 = Math.floor((b.z2 + 1.3) / HC);
  for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
    const k = gx * 10000 + gz;
    let l = hcells.get(k); if (!l) { l = []; hcells.set(k, l); }
    l.push(i);
  }
}
const marks = new Int32Array(BOX.length);
let stamp = 0;
function nearBoxes(x, z, r) {
  stamp++;
  const out = [];
  const x0 = Math.floor((x - r) / HC), x1 = Math.floor((x + r) / HC);
  const z0 = Math.floor((z - r) / HC), z1 = Math.floor((z + r) / HC);
  for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
    const l = hcells.get(gx * 10000 + gz);
    if (!l) continue;
    for (let k = 0; k < l.length; k++) { const i = l[k]; if (marks[i] !== stamp) { marks[i] = stamp; out.push(i); } }
  }
  return out;
}
function boxBlocks(b, feet) {
  if (b.y1 === undefined || b.y2 === undefined) return true;
  return b.y1 < feet + 1.75 && b.y2 > feet + 0.25;
}
function circleHitsBox(x, z, r, b) {
  const cx = Math.max(b.x1, Math.min(x, b.x2)), cz = Math.max(b.z1, Math.min(z, b.z2));
  const dx = x - cx, dz = z - cz;
  return dx * dx + dz * dz < r * r;
}
function freeAt(x, z, r, feet) {
  if (x < -BOUND + r || x > BOUND - r || z < -BOUND + r || z > BOUND - r) return false;
  const list = nearBoxes(x, z, r);
  for (let k = 0; k < list.length; k++) {
    const b = BOX[list[k]];
    if (!boxBlocks(b, feet)) continue;
    if (circleHitsBox(x, z, r, b)) return false;
  }
  return true;
}
function blockersAt(x, z, r, feet) {
  const out = [];
  for (const i of nearBoxes(x, z, r)) {
    const b = BOX[i];
    if (!boxBlocks(b, feet)) continue;
    if (circleHitsBox(x, z, r, b)) out.push(b);
  }
  return out;
}

const poi = buildMallPOIs({ scale: SCALE, floorAt });

// ===========================================================================
section('1. Scale, bounds and collision box integrity');
check(SCALE === 1.75 && MALL_SCALE === 1.75, `scale is 1.75 (collision ${SCALE}, POI ${MALL_SCALE})`);
check(SIZE === 256, `collision grid is 256 m (got ${SIZE})`);
const map = getMap('gmmallparking');
check(map.size === 256, `map def size is 256 m (got ${map.size})`);
check(map.floorAt === floorAt && map.floorLevelsAt === floorLevelsAt, 'map def exports floorAt / floorLevelsAt');
check(gmmallparkingDef.solidBoxes === BOX, `map def carries all solidBoxes (${BOX.length})`);
const boundsW = BOUNDS.maxX - BOUNDS.minX, boundsD = BOUNDS.maxZ - BOUNDS.minZ;
check(boundsW > 235 && boundsW < 265 && boundsD > 125 && boundsD < 150, `model footprint is ~251 x 137 m (got ${boundsW.toFixed(1)} x ${boundsD.toFixed(1)})`);
check(BOUNDS.minX >= -SIZE / 2 && BOUNDS.maxX <= SIZE / 2 && BOUNDS.minZ >= -SIZE / 2 && BOUNDS.maxZ <= SIZE / 2, 'model bounds fit inside the 256 m arena');
let badBox = 0, outBox = 0;
for (const b of BOX) {
  if (!(b.x1 < b.x2 && b.z1 < b.z2 && b.y1 < b.y2)) badBox++;
  if (b.x1 < -SIZE / 2 - 0.01 || b.x2 > SIZE / 2 + 0.01 || b.z1 < -SIZE / 2 - 0.01 || b.z2 > SIZE / 2 + 0.01) outBox++;
}
check(badBox === 0, `all ${BOX.length} solidBoxes are valid volumes (bad ${badBox})`);
check(outBox === 0, `all solidBoxes stay inside the 256 m arena (outside ${outBox})`);
const outer = BOX.filter((b) => b.kind === 'outer');
check(outer.length === 4, `4 outer boundary walls (got ${outer.length})`);
const outerCover = outer.some((b) => b.x1 <= -SIZE / 2 && b.x2 >= SIZE / 2 && b.z1 <= -SIZE / 2 && b.z2 >= BOUNDS.minZ - 0.5) &&
  outer.some((b) => b.x1 <= -SIZE / 2 && b.x2 >= SIZE / 2 && b.z1 <= BOUNDS.maxZ + 0.5 && b.z2 >= SIZE / 2) &&
  outer.some((b) => b.x1 <= -SIZE / 2 && b.x2 >= BOUNDS.minX - 0.5 && b.z1 <= BOUNDS.minZ && b.z2 >= BOUNDS.maxZ) &&
  outer.some((b) => b.x1 <= BOUNDS.maxX + 0.5 && b.x2 >= SIZE / 2 && b.z1 <= BOUNDS.minZ && b.z2 >= BOUNDS.maxZ);
check(outerCover, 'outer walls cover all four arena edges');
const kinds = {};
for (const b of BOX) kinds[b.kind || 'block'] = (kinds[b.kind || 'block'] || 0) + 1;
console.log(`  solidBoxes ${BOX.length}:`, JSON.stringify(kinds));
check((kinds.wall || 0) > 1000 && (kinds.prop || 0) > 100, `wall (${kinds.wall}) and prop (${kinds.prop}) collision boxes exist`);

// ===========================================================================
section('2. Floor grid and floorAt');
check(LEVELS.main === 0 && Math.abs(LEVELS.lower - -4.51) <= 0.02 && Math.abs(LEVELS.upperMall - 4.44) <= 0.02 && Math.abs(LEVELS.upperDeck - 5.55) <= 0.02, `storey heights match the 1.75 scale (${JSON.stringify(LEVELS)})`);
check(Math.abs(floorAt(-140.5 * K, 12.5 * K, 0) - 0) <= 0.02, `main floor height (got ${floorAt(-140.5 * K, 12.5 * K, 0)})`);
check(Math.abs(floorAt(-54.5, 14.5, 0) - 2.7) <= 0.15, `garage ramp mid height (got ${floorAt(-54.5, 14.5, 0)})`);
check(Math.abs(floorAt(0.5 * K, 46.5 * K, 0) - 4.4) <= 0.15, `upper mall floor height (got ${floorAt(0.5 * K, 46.5 * K, 0)})`);
check(Math.abs(floorAt(-140.5 * K, 12.5 * K, 8.1 * K) - 5.6) <= 0.15, `upper deck height (got ${floorAt(-140.5 * K, 12.5 * K, 8.1 * K)})`);
check(Math.abs(floorAt(24.5, 12.5, -6.55 * K) - -4.3) <= 0.15, `lower level height (got ${floorAt(24.5, 12.5, -6.55 * K)})`);
const stacked = floorLevelsAt(-14.5, 3.5);
check(stacked.length === 3, `stacked cell (-14.5, 3.5) has 3 floor levels (got ${stacked.join(', ')})`);
check(Math.abs(floorAt(-140.5 * K, 12.5 * K, 0) - 0) <= 0.05, 'floorAt resolves the main floor under the upper deck');
check(Math.abs(floorAt(-140.5 * K, 12.5 * K, 8.1 * K) - 5.6) <= 0.05, 'floorAt resolves the upper deck above the main floor');
// floor grid totals
let floorCells = 0, multi = 0;
for (let iz = 0; iz < GNZ; iz++) for (let ix = 0; ix < GNX; ix++) {
  const ls = floorLevelsAt(GX0 + ix + 0.5, GZ0 + iz + 0.5);
  if (ls.length) { floorCells++; if (ls.length > 1) multi++; }
}
check(floorCells > 8000, `floor grid has > 8k walkable cells (got ${floorCells}, ${multi} stacked)`);
console.log(`  floor cells ${floorCells} (stacked ${multi}), levels ${JSON.stringify(LEVELS)}`);

// ===========================================================================
section('3. Ramp regions');
check(RAMPS.length >= 10, `ramp regions detected (${RAMPS.length})`);
let deadRamps = 0, halfBlocked = 0;
for (const r of RAMPS) {
  let cells = 0, free = 0;
  for (let z = Math.ceil(r.z1); z < r.z2; z++) for (let x = Math.ceil(r.x1); x < r.x2; x++) {
    for (const y of floorLevelsAt(x + 0.5, z + 0.5)) {
      if (y < -4.8 || y > 5.9) continue;
      cells++;
      if (freeAt(x + 0.5, z + 0.5, 0.62, y)) free++;
    }
  }
  if (cells > 0 && free === 0) {
    deadRamps++;
    check(false, `ramp x${r.x1}..${r.x2} z${r.z1}..${r.z2} y${r.y1}..${r.y2} has 0 free cells (${cells} blocked)`);
  } else if (cells >= 20 && free < cells * 0.5) {
    halfBlocked++;
    check(false, `ramp x${r.x1}..${r.x2} z${r.z1}..${r.z2} y${r.y1}..${r.y2} is <50% free (${free}/${cells})`);
  }
}
check(deadRamps <= 0, `every ramp region has at least one free cell (${deadRamps} dead)`);
check(halfBlocked <= 6, `most ramps are mostly free (${halfBlocked} ramps <50% free)`);
console.log(`  ramps ${RAMPS.length}: ${deadRamps} dead, ${halfBlocked} less than half free`);

// ===========================================================================
section('4. Level connectivity (3D walk graph, r = 0.62)');
const NCELL = GNX * GNZ;
const nodes = [];
const nodeAt = new Map();
const cellFree = new Map(); // ci -> [{y, free}]
for (let iz = 0; iz < GNZ; iz++) for (let ix = 0; ix < GNX; ix++) {
  const ci = iz * GNX + ix;
  const ls = floorLevelsAt(GX0 + ix + 0.5, GZ0 + iz + 0.5);
  if (!ls.length) continue;
  const arr = [];
  for (const y of ls) {
    const f = freeAt(GX0 + ix + 0.5, GZ0 + iz + 0.5, 0.62, y);
    arr.push({ y, free: f });
    if (f) {
      const id = nodes.length;
      nodes.push({ ci, ix, iz, y });
      let a = nodeAt.get(ci); if (!a) { a = []; nodeAt.set(ci, a); }
      a.push(id);
    }
  }
  cellFree.set(ci, arr);
}
const parent = new Int32Array(nodes.length);
for (let i = 0; i < nodes.length; i++) parent[i] = i;
function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const ix = n.ix + dx, iz = n.iz + dz;
    if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) continue;
    const arr = nodeAt.get(iz * GNX + ix);
    if (!arr) continue;
    const lim = dx && dz ? 0.78 : 0.56;
    for (const j of arr) {
      if (j <= i) continue;
      if (Math.abs(nodes[j].y - n.y) <= lim) union(i, j);
    }
  }
}
const compSize = new Map();
const compLevels = new Map();
for (let i = 0; i < nodes.length; i++) {
  const r = find(i);
  compSize.set(r, (compSize.get(r) || 0) + 1);
  let e = compLevels.get(r); if (!e) { e = {}; compLevels.set(r, e); }
  const k = Math.round(nodes[i].y * 2) / 2;
  e[k] = (e[k] || 0) + 1;
}
function nearestNode(x, z, y, maxR = 8) {
  let best = -1, bd = 1e9;
  const ix0 = Math.floor(x - GX0), iz0 = Math.floor(z - GZ0);
  for (let r = 0; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const ix = ix0 + dx, iz = iz0 + dz;
      if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) continue;
      const arr = nodeAt.get(iz * GNX + ix);
      if (!arr) continue;
      for (const id of arr) {
        const n = nodes[id];
        if (Math.abs(n.y - y) > 0.65) continue;
        const d = Math.hypot(GX0 + ix + 0.5 - x, GZ0 + iz + 0.5 - z);
        if (d < bd) { bd = d; best = id; }
      }
    }
    if (best >= 0) return { id: best, d: bd };
  }
  return { id: -1, d: bd };
}
const s0 = poi.spawnPoints[0];
const s0n = nearestNode(s0.x, s0.z, s0.y);
check(s0n.id >= 0, 'first spawn has a free floor node nearby');
const mainRoot = s0n.id >= 0 ? find(s0n.id) : -1;
const mainSize = mainRoot >= 0 ? compSize.get(mainRoot) : 0;
console.log(`  free floor nodes ${nodes.length} in ${compSize.size} components; main component ${mainSize} nodes (${(100 * mainSize / nodes.length).toFixed(1)}%)`);
const topComps = [...compSize.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('  largest components:', topComps.map(([r, s]) => `${s}[${Object.entries(compLevels.get(r)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ':' + v).join('/')}]`).join(' '));
check(mainSize >= nodes.length * 0.92, `main walk component covers >= 92% of free floor nodes (${mainSize}/${nodes.length} = ${(100 * mainSize / nodes.length).toFixed(1)}%)`);
const mainLv = mainRoot >= 0 ? compLevels.get(mainRoot) : {};
const anyMainAt = (lo, hi) => Object.entries(mainLv).some(([k, v]) => +k >= lo && +k <= hi && v > 0);
check(anyMainAt(6.2 * K, 6.8 * K), 'upper mall floor (y ~4.4) is reachable from the main floor');
check(anyMainAt(7.8 * K, 8.3 * K), 'upper parking deck (y ~5.6) is reachable from the main floor');
check(anyMainAt(-4.7, -4.1), 'lower level (y ~-4.3) is reachable from the main floor');

const poiReach = [];
for (const [key, label] of [['spawnPoints', 'spawn'], ['nextbotSpawns', 'nextbot'], ['powerupSpots', 'powerup'], ['lockers', 'locker']]) {
  let bad = 0;
  for (const p of poi[key]) {
    const nn = nearestNode(p.x, p.z, p.y);
    const ok = nn.id >= 0 && find(nn.id) === mainRoot && nn.d <= 1.0;
    if (!ok) {
      bad++;
      const comp = nn.id >= 0 ? compSize.get(find(nn.id)) : 0;
      poiReach.push(`${label} (${p.x},${p.z},${p.y})${p.room ? ' [' + p.room + ']' : ''}: nearest free node ${nn.d.toFixed(2)} m, component ${comp} nodes`);
    }
  }
  check(bad === 0, `all ${poi[key].length} ${label} POIs are reachable from the main spawn (${bad} unreachable)`);
}
for (const line of poiReach) console.log('  UNREACHABLE', line);

// ===========================================================================
section('5. POI placement (free, floor-snapped, lockers, rooms)');
for (const [key, label] of [['spawnPoints', 'spawn'], ['nextbotSpawns', 'nextbot'], ['powerupSpots', 'powerup']]) {
  for (const p of poi[key]) {
    const lv = floorLevelsAt(p.x, p.z);
    const hasFloor = lv.some((y) => Math.abs(y - p.y) <= 0.2);
    const fa = floorAt(p.x, p.z, p.y);
    const okY = Math.abs(fa - p.y) <= 0.2;
    const free = freeAt(p.x, p.z, 0.62, p.y);
    const free42 = freeAt(p.x, p.z, 0.42, p.y);
    const tag = `${label} (${p.x},${p.z},${p.y})`;
    check(hasFloor, `${tag} sits on a floor cell (levels ${lv.map((v) => v.toFixed(1)).join(',') || 'none'})`);
    check(okY, `${tag} y matches floorAt (${fa.toFixed(2)})`);
    check(free42, `${tag} is free at r=0.42`);
    check(free, `${tag} is free at r=0.62`);
  }
}
for (const l of poi.lockers) {
  const fx = l.f[0], fz = l.f[1];
  let wallD = Infinity, wallBox = null;
  for (let d = 0.02; d <= 3.5; d += 0.02) {
    const px = l.x - fx * d, pz = l.z - fz * d;
    for (const b of BOX) {
      if (b.kind !== 'wall' && b.kind !== 'outer') continue;
      if (!(b.y1 < l.y + 1.75 && b.y2 > l.y + 0.25)) continue;
      if (px >= b.x1 && px <= b.x2 && pz >= b.z1 && pz <= b.z2) { wallD = d; wallBox = b; break; }
    }
    if (wallBox) break;
  }
  const front = freeAt(l.x + fx * 0.95, l.z + fz * 0.95, 0.45, l.y);
  const out = freeAt(l.x + fx * 1.05, l.z + fz * 1.05, 0.45, l.y);
  const room = poi.rooms.find((r) => r.id === l.room);
  const inRoom = !!room && l.x >= room.x1 - 1.2 && l.x <= room.x2 + 1.2 && l.z >= room.z1 - 1.2 && l.z <= room.z2 + 1.2;
  const tag = `locker ${l.room} (${l.x},${l.z},${l.y}) f=${l.f}`;
  check(!!room, `${tag} room exists`);
  check(inRoom, `${tag} is inside its room`);
  check(wallD <= 0.75, `${tag} is against a wall (nearest wall behind ${Number.isFinite(wallD) ? wallD.toFixed(2) + ' m' : 'none'})`);
  check(front && out, `${tag} front and exit are free (front ${front}, out ${out})`);
}
for (let i = 0; i < poi.rooms.length; i++) for (let j = i + 1; j < poi.rooms.length; j++) {
  const a = poi.rooms[i], b = poi.rooms[j];
  const ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const oz = Math.min(a.z2, b.z2) - Math.max(a.z1, b.z1);
  check(!(ox > 0.01 && oz > 0.01), `rooms ${a.id} and ${b.id} do not overlap (${ox.toFixed(1)} x ${oz.toFixed(1)} m)`);
}
for (const r of poi.rooms) {
  check(poi.lockers.some((l) => l.room === r.id), `room ${r.id} has a locker`);
}
check(poi.rooms.length >= 6, `at least 6 rooms (${poi.rooms.length})`);
check(poi.lockers.length === poi.rooms.length, `one locker per room (${poi.lockers.length}/${poi.rooms.length})`);
const allPoi = [...poi.spawnPoints, ...poi.nextbotSpawns, ...poi.powerupSpots];
check(poi.spawnPoints.length >= 10, `at least 10 player spawns (${poi.spawnPoints.length})`);
check(poi.nextbotSpawns.length >= 3, `at least 3 Nextbot spawns (${poi.nextbotSpawns.length})`);
check(poi.powerupSpots.length >= 8, `at least 8 powerup spots (${poi.powerupSpots.length})`);

// ===========================================================================
section('6. Player steps and Escalators (stepHuman on the live map)');
check(SV_STEP_HEIGHT >= STEP_UP - 1e-6, `SV_STEP_HEIGHT (${SV_STEP_HEIGHT}) covers the floor-grid step-up (${STEP_UP})`);
let steepPairs = 0;
for (let iz = 0; iz < GNZ; iz++) for (let ix = 0; ix < GNX; ix++) {
  const ci = iz * GNX + ix;
  const a = cellFree.get(ci); if (!a) continue;
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const nx = ix + dx, nz = iz + dz;
    if (nx >= GNX || nz >= GNZ) continue;
    const b = cellFree.get(nz * GNX + nx); if (!b) continue;
    for (const ea of a) { if (!ea.free) continue; for (const eb of b) {
      if (!eb.free) continue;
      const d = Math.abs(ea.y - eb.y);
      if (d > SV_STEP_HEIGHT + 1e-6 && d <= STEP_UP + 0.01) steepPairs++;
    } }
  }
}
check(steepPairs === 0, `no walkable ramp steps exceed SV_STEP_HEIGHT (${steepPairs} cell steps of 0.45..${STEP_UP} m)`);

setActiveMap('gmmallparking');
function walkSim(x0, z0, y0, dx, dz, secs, jump = false) {
  const body = { x: x0, z: z0, y: y0, vx: 0, vz: 0, vy: 0, onGround: true };
  const dt = 1 / 60;
  for (let i = 0; i < secs * 60; i++) stepHuman(body, dt, dx, dz, { jump, walk: false });
  return body;
}
const rampUp = walkSim(-40, 15, floorAt(-40, 15, 0), -1, 0, 6, false);
check(rampUp.y >= 5.5 && rampUp.x < -60, `garage ramp is walkable from main to the upper deck (ended ${rampUp.x.toFixed(1)},${rampUp.z.toFixed(1)} y${rampUp.y.toFixed(2)})`);
const esc = walkSim(-2, 22, floorAt(-2, 22, 0), 0, 1, 6, false);
check(esc.y >= 4.3, `central escalator x-2..1 z21..32 is walkable without jumping (ended z${esc.z.toFixed(1)} y${esc.y.toFixed(2)})`);
const lowRamp = walkSim(26, 2, floorAt(26, 2, 0), 1, 0, 5, false);
check(lowRamp.y >= -0.1 && lowRamp.x > 40, `lower-level ramp x23..39 z-2..14 climbs to the main floor (ended x${lowRamp.x.toFixed(1)},${lowRamp.z.toFixed(1)} y${lowRamp.y.toFixed(2)})`);
// Switchback stairwell x -89.7..-86.8, z -31.5..-28.1: ground -> landing 3.3 -> upper deck 5.57.
{
  const body = { x: -90.5, z: -28.5, y: floorAt(-90.5, -28.5, 0), vx: 0, vz: 0, vy: 0, onGround: true };
  const dt = 1 / 60;
  const climb = (dx, dz, done, maxSec = 4) => {
    for (let i = 0; i < maxSec * 60 && !done(body); i++) stepHuman(body, dt, dx, dz, { jump: false, walk: false });
  };
  climb(1, 0, (b) => b.x >= -86.45);
  climb(0, -1, (b) => b.z <= -30.45);
  climb(-1, 0, (b) => b.x <= -89.45);
  const landingMid = body.y;
  climb(0, 1, (b) => b.z >= -28.55);
  climb(1, 0, (b) => b.x >= -86.45);
  climb(0, -1, (b) => b.z <= -30.45);
  climb(-1, 0, (b) => b.x <= -89.45);
  check(landingMid >= 3.1 && landingMid <= 3.6, `stairwell first flight reaches the 3.3 m landing (y${landingMid.toFixed(2)} at x${body.x.toFixed(1)})`);
  check(body.y >= 5.4, `stairwell climbs ground -> 3.3 m landing -> 5.57 m upper deck without jumping (ended x${body.x.toFixed(1)},z${body.z.toFixed(1)} y${body.y.toFixed(2)})`);
}

// ===========================================================================
section('7. Open edges into void');
let voidEdges = 0;
const voidByLevel = {};
const voidEx = [];
for (let iz = 0; iz < GNZ; iz++) for (let ix = 0; ix < GNX; ix++) {
  const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
  const ls = floorLevelsAt(x, z);
  if (!ls.length) continue;
  for (const y of ls) {
    if (!freeAt(x, z, 0.42, y)) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= GNX || nz >= GNZ) continue;
      if (floorLevelsAt(GX0 + nx + 0.5, GZ0 + nz + 0.5).length) continue;
      if (freeAt(x + dx * 0.65, z + dz * 0.65, 0.42, y)) {
        voidEdges++;
        const k = Math.round(y * 2) / 2;
        voidByLevel[k] = (voidByLevel[k] || 0) + 1;
        if (voidEx.length < 8) voidEx.push(`(${Math.round(x)},${Math.round(z)},y${y.toFixed(1)})`);
      }
    }
  }
}
check(voidEdges === 0, `${voidEdges} free floor edges open into void (no wall or rail): ${voidEx.join(' ')}`);
console.log('  open void edges by level:', JSON.stringify(voidByLevel));

// ===========================================================================
section('8. Engine nav grid (map.js)');
const gn = map.gridN, origin = map.origin, bound = map.bound;
let walkN = 0;
for (let i = 0; i < map.walk.length; i++) if (map.walk[i]) walkN++;
function walkNearest(x, z, maxR = 9) {
  let ix = Math.floor(x - origin), iz = Math.floor(z - origin);
  if (ix < 0 || iz < 0 || ix >= gn || iz >= gn) return null;
  if (map.walk[iz * gn + ix]) return [ix, iz];
  for (let r = 1; r <= maxR; r++) {
    let best = null, bd = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
      if (!map.walk[nz * gn + nx]) continue;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = [nx, nz]; }
    }
    if (best) return best;
  }
  return null;
}
const startCell = walkNearest(s0.x, s0.z);
const seenW = new Uint8Array(gn * gn);
const qW = new Int32Array(gn * gn);
let qh = 0, qt = 0;
if (startCell) { seenW[startCell[1] * gn + startCell[0]] = 1; qW[qt++] = startCell[1] * gn + startCell[0]; }
while (qh < qt) {
  const cur = qW[qh++];
  const cx = cur % gn, cz = (cur / gn) | 0;
  for (let d = 0; d < 4; d++) {
    const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
    if (nx < 0 || nz < 0 || nx >= gn || nz >= gn) continue;
    const ni = nz * gn + nx;
    if (!map.walk[ni] || seenW[ni]) continue;
    seenW[ni] = 1; qW[qt++] = ni;
  }
}
check(walkN > 6000, `nav grid has > 6k walkable cells (${walkN})`);
check(qt >= walkN * 0.92, `nav main component covers >= 92% of walk cells (${qt}/${walkN} = ${(100 * qt / Math.max(1, walkN)).toFixed(1)}%)`);
let poFar = 0;
for (const p of [...allPoi, ...poi.lockers]) {
  // Wall-anchored lockers sit against geometry, so their nearest 1 m nav cell can be up to 1.6 m away.
  const maxD = p.room ? 1.6 : 1.3;
  const c = walkNearest(p.x, p.z, 12);
  const d = c ? Math.hypot(origin + c[0] + 0.5 - p.x, origin + c[1] + 0.5 - p.z) : 99;
  if (!c || d > maxD) { poFar++; check(false, `nav: POI (${p.x},${p.z},${p.y}) has no nav cell within ${maxD} m (nearest ${d.toFixed(2)} m)`); }
}
check(poFar === 0, `every POI has a nav walk cell within reach (${poFar} too far)`);
console.log(`  nav walkable ${walkN}, main component ${qt} (${(100 * qt / Math.max(1, walkN)).toFixed(1)}%), openCells ${map.openCells.length}`);

// ===========================================================================
section('9. Material audit (GLB textures, placeholder remaps, shared gmodLook pass)');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const glb = fs.readFileSync(path.join(ROOT, 'public/models/mallparking.glb'));
const gjson = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const gmats = gjson.materials || [];
const usedIdx = new Set();
for (const mesh of gjson.meshes || []) for (const prim of mesh.primitives || []) if (prim.material != null) usedIdx.add(prim.material);
check(usedIdx.size === gmats.length && gmats.length > 200, `all ${gmats.length} GLB materials are used (${usedIdx.size})`);
let matNoTex = 0, matMissingFile = 0, matBadEmissive = 0;
const matNames = [];
for (const m of gmats) {
  matNames.push(m.name);
  const p = m.pbrMetallicRoughness || {};
  const bt = p.baseColorTexture;
  if (!bt || bt.index == null) { matNoTex++; continue; }
  const tex = gjson.textures[bt.index];
  const img = tex && gjson.images[tex.source];
  const uri = img && img.uri;
  if (!uri || !fs.existsSync(path.join(ROOT, 'public/models', uri))) matMissingFile++;
  if (m.emissiveTexture && !(m.emissiveFactor && m.emissiveFactor.some((v) => v > 0.01))) matBadEmissive++;
}
check(matNoTex === 0, `every GLB material has a base-color texture (${matNoTex} without)`);
check(matMissingFile === 0, `every GLB texture file exists on disk (${matMissingFile} missing)`);
check(matBadEmissive === 0, `every emissive-texture material carries an emissiveFactor (${matBadEmissive} without)`);
// Placeholder / dev materials in the rip must be remapped at runtime by src/mallParking.js onto real GLB materials.
const PLACEHOLDERS = { 'props/generic': 'props/metalpanel013b', 'dev/dev_measurecolorscale01': 'concrete/concretewall008a' };
const mallSrc = fs.readFileSync(path.join(ROOT, 'src/mallParking.js'), 'utf8');
for (const [bad, good] of Object.entries(PLACEHOLDERS)) {
  check(matNames.includes(bad), `placeholder material ${bad} is present in the GLB`);
  check(matNames.includes(good), `remap target ${good} exists in the GLB`);
  check(mallSrc.includes(`'${bad}': '${good}'`), `mallParking.js remaps ${bad} -> ${good}`);
}
check(/ceiling_fluorescent/.test(mallSrc) && /ceilingtilea_light\|ceiling_fluorescent/.test(mallSrc), 'mallParking.js treats lights/ceiling_fluorescent as a glowing fixture');
// Shared Source-style material pass (src/gmodLook.js) checks on synthetic materials.
const mkMat = (name, o = {}) => new THREE.MeshStandardMaterial({ name, ...o });
const matte = mkMat('concrete/concretewall008a');
check(gmodMaterial(matte) && matte.metalness === 0 && matte.roughness === 0.9 && matte.envMapIntensity === 0.04, 'gmodLook: matte concrete loses chrome');
const metal = mkMat('parking_lot/escallatorstep');
check(gmodMaterial(metal) && metal.userData.gmodClass === 'metal' && metal.roughness === 0.6, 'gmodLook: escalator (double-l spelling) is classed as metal');
const cutout = mkMat('props/metalpanel010a', { transparent: true, opacity: 0.99 });
check(gmodMaterial(cutout) && cutout.transparent === false && cutout.alphaTest >= 0.5 && cutout.depthWrite === true, 'gmodLook: nearly opaque BLEND cut-out becomes alpha-tested opaque');
const glass = mkMat('glass/glasswindow031b', { transparent: true, opacity: 0.42 });
check(gmodMaterial(glass) && glass.userData.gmodClass === 'glass' && glass.transparent === true, 'gmodLook: real glass keeps alpha blending');
const shield = mkMat('custommat/powershields', { transparent: true, opacity: 1, emissive: new THREE.Color(0x3aa8ff), emissiveMap: new THREE.Texture() });
check(gmodMaterial(shield) && shield.userData.gmodClass === 'emissive' && shield.transparent === true, 'gmodLook: emissive energy shield stays blended');
const lamp = mkMat('lights/ceiling_fluorescent', { emissive: new THREE.Color(0xffffff), emissiveMap: new THREE.Texture(), transparent: true, opacity: 1 });
check(gmodMaterial(lamp) && lamp.userData.gmodClass === 'emissive' && lamp.envMapIntensity === 0.06, 'gmodLook: fluorescent fixture is emissive and matte');
console.log(`  materials ${gmats.length}, placeholder remaps ${Object.keys(PLACEHOLDERS).length}, textures checked ${gmats.length}`);

// ===========================================================================
section('Result');
console.log(`\ngmmallparking import test: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log('\nFailures:');
  for (const f of failures) console.log(' - ' + f);
  process.exitCode = 1;
}
