// Derive multi-level floor heights, ramps and y-aware collision for GM_MALLPARKING from the converted GLB.
//
// The Sketchfab glTF is a 0.01 scale copy of the Source map. Scaling centimetres straight to Source
// metres (x2.54) gave 365 x 198 m with a 4.8 m garage ceiling; players said the mall felt huge.
// SCALE = 1.75 maps the same geometry to a 251 x 137 m footprint with real-world proportions
// (garage clearance ~3.3 m, mall floor-to-floor ~4.4 m, upper deck ~5.6 m, lower floor ~-4.5 m).
// K = SCALE / 2.54 converts the old 2.54x reference numbers (door cuts, level heights, comments).
//
// Outputs:
//   src/maps/gmmallparkingCollision.js  runtime collision boxes {x1,z1,x2,z2,y1,y2} + 1 m floor grid + floorAt()
//   import/mallparking/layout.json      summary (scale, levels, ramps, bounds, spawn candidates) for POI placement
//
// Run: node tools/mallparking/layout.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GLB = path.join(ROOT, 'public/models/mallparking.glb');
const OUT_JS = path.join(ROOT, 'src/maps/gmmallparkingCollision.js');
const OUT_JSON = path.join(ROOT, 'import/mallparking/layout.json');

export const SCALE = 1.75;      // glTF units -> final game metres (was 2.54; see header for why)
const K = SCALE / 2.54;         // converts the 2.54x reference numbers (door cuts, level hints, comments)
export const SIZE = 256;        // 256 m arena; the 251 x 137 m model sits centred inside
// Floor grid (game space, 1 m cells)
const GX0 = -Math.ceil(73 * SCALE), GNX = -2 * GX0;   // x in [GX0, -GX0), covers the model + margin
const GZ0 = -Math.ceil(40 * SCALE), GNZ = -2 * GZ0;   // z in [GZ0, -GZ0), covers the model + margin
const GC = 1;
const STEP_UP = 0.85;           // floorAt step-up tolerance (m) covers multi-flight stair treads
const CLEAR = 1.85;             // headroom needed above a floor to be walkable (m)
const MAXH = 4;                 // max stacked floors kept per cell

// ---------------------------------------------------------------------------
// GLB reader
// ---------------------------------------------------------------------------
const buf = fs.readFileSync(GLB);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jlen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
const binStart = 20 + jlen + 8;
const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jlen));
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function accessor(ai) {
  const a = gltf.accessors[ai];
  const bv = gltf.bufferViews[a.bufferView];
  const Arr = CT[a.componentType];
  const nc = NC[a.type];
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const stride = bv.byteStride && bv.byteStride !== Arr.BYTES_PER_ELEMENT * nc ? bv.byteStride : 0;
  if (!stride) return new Arr(bin.buffer, bin.byteOffset + off, a.count * nc);
  const out = new Arr(a.count * nc);
  const bpe = Arr.BYTES_PER_ELEMENT;
  for (let i = 0; i < a.count; i++) {
    const src = new Arr(bin.buffer, bin.byteOffset + off + i * stride, nc);
    for (let c = 0; c < nc; c++) out[i * nc + c] = src[c];
  }
  return out;
}
function primTriangles(prim) {
  const pos = accessor(prim.attributes.POSITION);
  const idx = prim.indices !== undefined ? accessor(prim.indices) : null;
  const n = idx ? idx.length : pos.length / 3;
  return { pos, idx, n };
}

// ---------------------------------------------------------------------------
// Static mesh (node 0): floor / ceiling / wall triangles in game coordinates
// ---------------------------------------------------------------------------
const floors = [];    // [ax,ay,az, bx,by,bz, cx,cy,cz]
const stairTris = [];  // floor triangles from stair/escalator materials (used for smoothing)
const ceilings = [];
const walls = [];     // [tri..., y0, y1]
const allMin = [1e9, 1e9, 1e9], allMax = [-1e9, -1e9, -1e9];
let staticTris = 0;
// A stair / escalator material: its treads and ramps are walkable floor, its risers and side skirts
// must never become blocking wall cells (Source stairs are 2-4 m wide, a 1 m wall raster seals them).
const STAIR_MAT = /escallator|escalator|concretestair|stair|steps?\b|ramp/i;
// Vertical faces with a floor texture are slab edges / step risers / curbs, not walls.
const FLOOR_FACE_MAT = /floor|asphalt/i;
// Door leafs are passable: the game has no 'use door' key, so closed doors must not seal rooms.
const DOOR_FACE_MAT = /door/i;
for (const prim of gltf.meshes[0].primitives) {
  const matName = (gltf.materials[prim.material] && gltf.materials[prim.material].name) || '';
  const isStair = STAIR_MAT.test(matName);
  const { pos, idx, n } = primTriangles(prim);
  for (let t = 0; t < n; t += 3) {
    const i0 = (idx ? idx[t] : t) * 3, i1 = (idx ? idx[t + 1] : t + 1) * 3, i2 = (idx ? idx[t + 2] : t + 2) * 3;
    const ax = pos[i0] * SCALE, ay = pos[i0 + 1] * SCALE, az = pos[i0 + 2] * SCALE;
    const bx = pos[i1] * SCALE, by = pos[i1 + 1] * SCALE, bz = pos[i1 + 2] * SCALE;
    const cx = pos[i2] * SCALE, cy = pos[i2 + 1] * SCALE, cz = pos[i2 + 2] * SCALE;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ln = Math.hypot(nx, ny, nz);
    if (ln < 1e-6) continue;
    const area = ln * 0.5;
    if (area < 0.03) continue;
    staticTris++;
    for (let k = 0; k < 3; k++) {
      const xs = k === 0 ? ax : k === 1 ? bx : cx, ys = k === 0 ? ay : k === 1 ? by : cy, zs = k === 0 ? az : k === 1 ? bz : cz;
      if (xs < allMin[0]) allMin[0] = xs; if (xs > allMax[0]) allMax[0] = xs;
      if (ys < allMin[1]) allMin[1] = ys; if (ys > allMax[1]) allMax[1] = ys;
      if (zs < allMin[2]) allMin[2] = zs; if (zs > allMax[2]) allMax[2] = zs;
    }
    ny /= ln;
    if (isStair) {
      // Stair / escalator treads (including slightly sloped steps) are floor.
      if (ny > 0.15) {
        if (ay > 20 && by > 20 && cy > 20) continue;
        const tri = [ax, ay, az, bx, by, bz, cx, cy, cz];
        floors.push(tri); stairTris.push(tri);
      }
      continue;
    }
    if (ny > 0.55 && area >= 0.04) {
      if (ay > 20 && by > 20 && cy > 20) continue;
      floors.push([ax, ay, az, bx, by, bz, cx, cy, cz]);
    } else if (ny < -0.55 && area >= 0.04) {
      ceilings.push([ax, ay, az, bx, by, bz, cx, cy, cz]);
    } else if (Math.abs(ny) <= 0.15 && !FLOOR_FACE_MAT.test(matName) && !DOOR_FACE_MAT.test(matName)) {
      // Vertical faces only. Sloped faces (0.15 < |ny| <= 0.55: escalator skirts, ramps, trim) are not walls.
      const y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
      if (y1 < -8.5 || y0 > 19) continue;
      if ((Math.max(ax, bx, cx) - Math.min(ax, bx, cx)) > 90 * K || (Math.max(az, bz, cz) - Math.min(az, bz, cz)) > 90 * K) continue;
      walls.push([ax, ay, az, bx, by, bz, cx, cy, cz, y0, y1]);
    }
  }
}
console.log(`static tris ${staticTris}: floors ${floors.length}, ceilings ${ceilings.length}, walls ${walls.length}`);
console.log('bounds (game m):', allMin.map((v) => +v.toFixed(2)), allMax.map((v) => +v.toFixed(2)));

// ---------------------------------------------------------------------------
// Floor / ceiling height rasterisation (1 m game grid)
// ---------------------------------------------------------------------------
const NCell = GNX * GNZ;
const flMap = new Map();   // cell -> [y...]
const clMap = new Map();
function rasterSurface(tris, map, touchSet = null) {
  for (let ti = 0; ti < tris.length; ti++) {
    const t = tris[ti];
    const ax = t[0], ay = t[1], az = t[2], bx = t[3], by = t[4], bz = t[5], cx = t[6], cy = t[7], cz = t[8];
    const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx), minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
    const ix0 = Math.max(0, Math.floor((minX - GX0) / GC)), ix1 = Math.min(GNX - 1, Math.floor((maxX - GX0) / GC));
    const iz0 = Math.max(0, Math.floor((minZ - GZ0) / GC)), iz1 = Math.min(GNZ - 1, Math.floor((maxZ - GZ0) / GC));
    if (ix1 < ix0 || iz1 < iz0) continue;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-9) continue;
    const inv = 1 / det;
    for (let iz = iz0; iz <= iz1; iz++) {
      const pz = GZ0 + (iz + 0.5) * GC;
      for (let ix = ix0; ix <= ix1; ix++) {
        const px = GX0 + (ix + 0.5) * GC;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) * inv;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) * inv;
        const l3 = 1 - l1 - l2;
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
        const y = l1 * ay + l2 * by + l3 * cy;
        const ci = iz * GNX + ix;
        let a = map.get(ci);
        if (!a) { a = []; map.set(ci, a); }
        a.push(y);
        if (touchSet) touchSet.add(ci);
      }
    }
  }
}
const stairCells = new Set();
rasterSurface(floors, flMap);
rasterSurface(ceilings, clMap);
rasterSurface(stairTris, new Map(), stairCells);
console.log(`surface cells: floor ${flMap.size}, ceiling ${clMap.size}`);

function cluster(ys, tol) {
  if (!ys || !ys.length) return [];
  ys.sort((a, b) => a - b);
  const out = [];
  let s = ys[0], n = 1;
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] - ys[i - 1] <= tol && ys[i] - s / n <= tol * 1.6) { s += ys[i]; n++; }
    else { out.push(s / n); s = ys[i]; n = 1; }
  }
  out.push(s / n);
  return out;
}

// Walkable candidates: floor heights with >= CLEAR headroom below the next floor / ceiling.
const cand = new Map();   // cell -> [y...] sorted
for (const [ci, ys] of flMap) {
  const hs = cluster(ys, 0.22);
  const cs = cluster(clMap.get(ci), 0.3);
  const keep = [];
  const clear = stairCells.has(ci) ? 1.55 : CLEAR;
  for (const y of hs) {
    let next = Infinity;
    for (const c of cs) if (c > y + 1.2 && c < next) next = c; // ceilings flush with a floor are slab artefacts, not ceilings
    for (const h of hs) if (h > y + 0.4 && h < next) next = h;
    if (next === Infinity || next - y >= clear) keep.push(y);
  }
  if (keep.length) cand.set(ci, keep);
}
// ---------------------------------------------------------------------------
// Stair synthesis: Source stair treads are ~0.21 m deep, so a 1 m grid centre test misses most of
// them (and stacked switchback flights in one shaft share the same cells). Collect every stair
// triangle overlapping each 1 m cell and add one averaged height per tread flight cluster.
// ---------------------------------------------------------------------------
{
  const nt = stairTris.length;
  const par = new Int32Array(nt); for (let i = 0; i < nt; i++) par[i] = i;
  const findT = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const bb = stairTris.map((t) => [Math.min(t[0], t[3], t[6]), Math.max(t[0], t[3], t[6]), Math.min(t[2], t[5], t[8]), Math.max(t[2], t[5], t[8])]);
  for (let i = 0; i < nt; i++) {
    for (let j = i + 1; j < nt; j++) {
      if (bb[i][0] > bb[j][1] + 0.45 || bb[j][0] > bb[i][1] + 0.45) continue;
      if (bb[i][2] > bb[j][3] + 0.45 || bb[j][2] > bb[i][3] + 0.45) continue;
      const ra = findT(i), rb = findT(j); if (ra !== rb) par[rb] = ra;
    }
  }
  const cl = new Map();
  for (let i = 0; i < nt; i++) {
    const r = findT(i); let c = cl.get(r); if (!c) { c = { tris: [], x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }; cl.set(r, c); }
    c.tris.push(i);
    c.x0 = Math.min(c.x0, bb[i][0]); c.x1 = Math.max(c.x1, bb[i][1]);
    c.z0 = Math.min(c.z0, bb[i][2]); c.z1 = Math.max(c.z1, bb[i][3]);
  }
  let stairClusters = 0, stairAdded = 0;
  for (const c of cl.values()) {
    if (c.tris.length < 4) continue;
    stairClusters++;
    const ix0 = Math.max(0, Math.floor((c.x0 - 0.65 - GX0) / GC)), ix1 = Math.min(GNX - 1, Math.floor((c.x1 + 0.65 - GX0) / GC));
    const iz0 = Math.max(0, Math.floor((c.z0 - 0.65 - GZ0) / GC)), iz1 = Math.min(GNZ - 1, Math.floor((c.z1 + 0.65 - GZ0) / GC));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const px = GX0 + (ix + 0.5) * GC, pz = GZ0 + (iz + 0.5) * GC;
      if (px < c.x0 - 0.65 || px > c.x1 + 0.65 || pz < c.z0 - 0.65 || pz > c.z1 + 0.65) continue;
      const cx0 = px - 0.5, cx1 = px + 0.5, cz0 = pz - 0.5, cz1 = pz + 0.5;
      const ys = [];
      for (const ti of c.tris) {
        const b = bb[ti];
        if (b[0] >= cx1 || b[1] <= cx0 || b[2] >= cz1 || b[3] <= cz0) continue;
        const t = stairTris[ti];
        ys.push((t[1] + t[4] + t[7]) / 3);
      }
      const ci = iz * GNX + ix;
      if (!ys.length) { if (cand.has(ci)) stairCells.add(ci); continue; }
      ys.sort((a, b) => a - b);
      const groups = []; let s = ys[0], n = 1;
      for (let i = 1; i < ys.length; i++) {
        if (ys[i] - ys[i - 1] <= 0.3) { s += ys[i]; n++; }
        else { groups.push(s / n); s = ys[i]; n = 1; }
      }
      groups.push(s / n);
      let arr = cand.get(ci); if (!arr) { arr = []; cand.set(ci, arr); }
      let addedHere = false;
      for (const y of groups) {
        if (arr.some((v) => Math.abs(v - y) < 0.32)) continue;
        arr.push(y); stairAdded++; addedHere = true;
      }
      stairCells.add(ci);
    }
  }
  console.log(`stair synthesis: clusters ${stairClusters}, heights added ${stairAdded}`);
}
let candCount = 0;
for (const v of cand.values()) candCount += v.length;
console.log(`walkable candidate cells ${cand.size}, heights ${candCount}`);

// ---------------------------------------------------------------------------
// Wall triangles -> per-cell y intervals -> collision boxes.
// Rasterised on a 0.5 m grid so Source walls stay ~0.5 m thick (the old 1 m grid inflated every wall
// to 1-2 m and sealed doorways, stairs and narrow ramps).
const wallBoxesRaw = [];
const obliqueWalls = [];
const WALL_T = 0.06;
let axisWallTris = 0, obliqueWallTris = 0;
for (const t of walls) {
  const ax = t[0], az = t[2], bx = t[3], bz = t[5], cx = t[6], cz = t[8];
  const y0 = Math.max(-9, Math.round(t[9] * 100) / 100), y1 = Math.min(20, Math.round(t[10] * 100) / 100);
  if (y1 - y0 < 0.15) continue;
  const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
  const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
  const ex = maxX - minX, ez = maxZ - minZ;
  if (ex < 0.02 && ez > 0.02) {
    const x = (minX + maxX) / 2;
    wallBoxesRaw.push({ x1: x - WALL_T / 2, x2: x + WALL_T / 2, z1: minZ, z2: maxZ, y1: y0, y2: y1, kind: 'wall' });
    axisWallTris++;
  } else if (ez < 0.02 && ex > 0.02) {
    const z = (minZ + maxZ) / 2;
    wallBoxesRaw.push({ x1: minX, x2: maxX, z1: z - WALL_T / 2, z2: z + WALL_T / 2, y1: y0, y2: y1, kind: 'wall' });
    axisWallTris++;
  } else {
    obliqueWalls.push(t);
    obliqueWallTris++;
  }
}
const WC = 0.2;
const WGNX = GNX * 5, WGNZ = GNZ * 5;
const wMap = new Map();   // oblique wall cell -> [[y0,y1]...]
function distTri2(px, pz, ax, az, bx, bz, cx, cz) {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return 0;
  const seg = (x1, z1, x2, z2) => {
    const dx = x2 - x1, dz = z2 - z1;
    const l2 = dx * dx + dz * dz || 1e-9;
    let t = ((px - x1) * dx + (pz - z1) * dz) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  };
  return Math.min(seg(ax, az, bx, bz), seg(bx, bz, cx, cz), seg(cx, cz, ax, az));
}
const WR = 0.05;
const MIN_WALL_H = 0.95;  // wall spans shorter than this are curbs / thresholds / step edges, not walls
for (const t of obliqueWalls) {
  const ax = t[0], az = t[2], bx = t[3], bz = t[5], cx = t[6], cz = t[8];
  const y0 = Math.max(-9, Math.round(t[9] * 100) / 100), y1 = Math.min(20, Math.round(t[10] * 100) / 100);
  if (y1 - y0 < 0.15) continue;
  const ix0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - WR - GX0) / WC)), ix1 = Math.min(WGNX - 1, Math.floor((Math.max(ax, bx, cx) + WR - GX0) / WC));
  const iz0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - WR - GZ0) / WC)), iz1 = Math.min(WGNZ - 1, Math.floor((Math.max(az, bz, cz) + WR - GZ0) / WC));
  if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > 40000) continue;
  for (let iz = iz0; iz <= iz1; iz++) {
    const pz = GZ0 + (iz + 0.5) * WC;
    for (let ix = ix0; ix <= ix1; ix++) {
      const px = GX0 + (ix + 0.5) * WC;
      if (distTri2(px, pz, ax, az, bx, bz, cx, cz) > WR) continue;
      const ci = iz * WGNX + ix;
      let a = wMap.get(ci);
      if (!a) { a = []; wMap.set(ci, a); }
      a.push([y0, y1]);
    }
  }
}
// Build collision boxes from the oblique raster, then add the exact axis-aligned boxes.
function buildWallBoxes() {
  const wCells = new Map();   // oblique cell -> merged intervals
  for (const [ci, list] of wMap) {
    list.sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [a, b] of list) {
      if (out.length && a <= out[out.length - 1][1] + 0.2) { if (b > out[out.length - 1][1]) out[out.length - 1][1] = b; }
      else out.push([a, b]);
    }
    const f = out.filter(([a, b]) => b - a >= MIN_WALL_H);
    if (f.length) wCells.set(ci, f);
  }
  const sigs = new Map(); // signature -> [ci...]
  const sigLists = new Map(); // signature -> [[a,b]...]
  for (const [ci, list] of wCells) {
    const q = list.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]).filter(([a, b]) => b - a >= MIN_WALL_H);
    if (!q.length) continue;
    const key = q.map(([a, b]) => a + '-' + b).join('|');
    let arr = sigs.get(key); if (!arr) { arr = []; sigs.set(key, arr); sigLists.set(key, q); }
    arr.push(ci);
  }
  const boxes = wallBoxesRaw.slice();
  for (const [key, cells] of sigs) {
    const byRow = new Map();
    for (const ci of cells) {
      const ix = ci % WGNX, iz = (ci / WGNX) | 0;
      let a = byRow.get(iz); if (!a) { a = []; byRow.set(iz, a); }
      a.push(ix);
    }
    const open = new Map();
    const rects = [];
    const zKeys = [...byRow.keys()].sort((a, b) => a - b);
    for (const iz of zKeys) {
      const xs = byRow.get(iz).sort((a, b) => a - b);
      const runs = [];
      let start = xs[0], end = xs[0];
      for (let i = 1; i < xs.length; i++) {
        if (xs[i] === end + 1) end = xs[i];
        else { runs.push([start, end]); start = xs[i]; end = xs[i]; }
      }
      runs.push([start, end]);
      const next = new Map();
      for (const [a, c] of runs) {
        const k = a + ',' + c;
        const prev = open.get(k);
        if (prev && prev.iz1 === iz - 1) { prev.iz1 = iz; next.set(k, prev); }
        else next.set(k, { ix0: a, ix1: c, iz0: iz, iz1: iz });
      }
      for (const [k, r] of open) if (!next.has(k)) rects.push(r);
      open.clear();
      for (const [k, r] of next) open.set(k, r);
    }
    for (const r of open.values()) rects.push(r);
    for (const r of rects) {
      for (const [y1, y2] of sigLists.get(key)) {
        boxes.push({
          x1: GX0 + r.ix0 * WC, z1: GZ0 + r.iz0 * WC,
          x2: GX0 + (r.ix1 + 1) * WC, z2: GZ0 + (r.iz1 + 1) * WC,
          y1, y2, kind: 'wall',
        });
      }
    }
  }
  return { boxes, sigs: sigs.size };
}
const wallOut = buildWallBoxes();
// 1 m wall lookup for bridge checks (derived from the final exact wall boxes).
const wInt = new Map();   // 1 m cell -> [[a,b]...] merged
for (const b of wallOut.boxes) {
  if (b.kind !== 'wall') continue;
  const ix0 = Math.max(0, Math.floor((b.x1 - 0.04 - GX0))), ix1 = Math.min(GNX - 1, Math.floor((b.x2 + 0.04 - GX0)));
  const iz0 = Math.max(0, Math.floor((b.z1 - 0.04 - GZ0))), iz1 = Math.min(GNZ - 1, Math.floor((b.z2 + 0.04 - GZ0)));
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const ci = iz * GNX + ix;
    let a = wInt.get(ci); if (!a) { a = []; wInt.set(ci, a); }
    a.push([b.y1, b.y2]);
  }
}
for (const [ci, list] of wInt) {
  list.sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const [a, b] of list) {
    if (out.length && a <= out[out.length - 1][1] + 0.2) { if (b > out[out.length - 1][1]) out[out.length - 1][1] = b; }
    else out.push([a, b]);
  }
  const f = out.filter(([a, b]) => b - a >= MIN_WALL_H);
  if (f.length) wInt.set(ci, f); else wInt.delete(ci);
}
console.log(`walls: ${axisWallTris} exact axis-aligned triangles, ${obliqueWallTris} oblique -> ${wallOut.boxes.length} wall boxes`);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Instanced props -> y-aware collision from real geometry (0.5 m occupancy)
// The old prop boxes were world AABBs of rotated/sparse meshes (a fence line or an overhead pipe
// became a 100-300 m2 blocker). Here every prop triangle is rasterised on a 0.5 m XZ grid with its
// own y range, so panels stay thin, L-shaped fences keep their gap, overhead pipes float and cars /
// crates / shelves are solid through their tops.
// ---------------------------------------------------------------------------
function qrot(q, v) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}
const PC = 0.25;                // prop occupancy cell size (m)
const PGNX = GNX * 4, PGNZ = GNZ * 4;
const PR = 0.04;                // raster radius around each triangle's 2D footprint
const SKIP_PROP = /toolsnodraw|toolsinvisible|ragdoll|overlay|skybox|light|bulb|lamp|sprite|decal/i;
const SPARSE_PROP = /wire|cable|conduit|pipe(?!.*rail)|truss|sprinkler|antenna|chain|exterior_fence001a/i;
const propSig = new Map();      // y signature -> [cell...]
const propSigList = new Map();  // y signature -> [[y0,y1]...]
let propInstances = 0, propTris = 0;
const pmarks = new Map();       // cell -> [[a,b]...] for the current instance
function addOcc(ci, y0, y1) {
  let a = pmarks.get(ci);
  if (!a) { a = []; pmarks.set(ci, a); }
  a.push([y0, y1]);
}
for (let ni = 1; ni < gltf.nodes.length; ni++) {
  const node = gltf.nodes[ni];
  if (node.mesh === undefined) continue;
  const name = node.name || '';
  if (SKIP_PROP.test(name) || SPARSE_PROP.test(name)) continue;
  const mesh = gltf.meshes[node.mesh];
  const inst = node.extensions && node.extensions.EXT_mesh_gpu_instancing;
  let list;
  if (inst) {
    const tr = accessor(inst.attributes.TRANSLATION);
    const ro = inst.attributes.ROTATION !== undefined ? accessor(inst.attributes.ROTATION) : null;
    const sc = inst.attributes.SCALE !== undefined ? accessor(inst.attributes.SCALE) : null;
    const cnt = tr.length / 3;
    list = [];
    for (let i = 0; i < cnt; i++) {
      list.push({
        t: [tr[i * 3], tr[i * 3 + 1], tr[i * 3 + 2]],
        q: ro ? [ro[i * 4], ro[i * 4 + 1], ro[i * 4 + 2], ro[i * 4 + 3]] : [0, 0, 0, 1],
        s: sc ? [sc[i * 3], sc[i * 3 + 1], sc[i * 3 + 2]] : [1, 1, 1],
      });
    }
  } else {
    list = [{ t: node.translation || [0, 0, 0], q: node.rotation || [0, 0, 0, 1], s: node.scale || [1, 1, 1] }];
  }
  const prims = [];
  for (const pr of mesh.primitives) {
    const pos = accessor(pr.attributes.POSITION);
    const idx = pr.indices !== undefined ? accessor(pr.indices) : null;
    prims.push({ pos, idx, n: idx ? idx.length : pos.length / 3 });
  }
  for (const ins of list) {
    propInstances++;
    pmarks.clear();
    const sx = ins.s[0], sy = ins.s[1], sz = ins.s[2];
    for (const { pos, idx, n } of prims) {
      for (let t = 0; t < n; t += 3) {
        const i0 = (idx ? idx[t] : t) * 3, i1 = (idx ? idx[t + 1] : t + 1) * 3, i2 = (idx ? idx[t + 2] : t + 2) * 3;
        const v0 = qrot(ins.q, [pos[i0] * sx, pos[i0 + 1] * sy, pos[i0 + 2] * sz]);
        const v1 = qrot(ins.q, [pos[i1] * sx, pos[i1 + 1] * sy, pos[i1 + 2] * sz]);
        const v2 = qrot(ins.q, [pos[i2] * sx, pos[i2 + 1] * sy, pos[i2 + 2] * sz]);
        const ax = (v0[0] + ins.t[0]) * SCALE, ay = (v0[1] + ins.t[1]) * SCALE, az = (v0[2] + ins.t[2]) * SCALE;
        const bx = (v1[0] + ins.t[0]) * SCALE, by = (v1[1] + ins.t[1]) * SCALE, bz = (v1[2] + ins.t[2]) * SCALE;
        const cx = (v2[0] + ins.t[0]) * SCALE, cy = (v2[1] + ins.t[1]) * SCALE, cz = (v2[2] + ins.t[2]) * SCALE;
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const ln = Math.hypot(nx, ny, nz);
        if (ln < 1e-6) continue;
        const area = ln * 0.5;
        if (area < 0.01) continue;
        ny /= ln;
        let y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
        if (y1 < -9 || y0 > 18) continue;
        if (Math.abs(ny) > 0.6) { const ym = (y0 + y1) * 0.5; y0 = ym - 0.25; y1 = ym + 0.25; }
        const ya = Math.max(-14, y0), yb = Math.min(20, y1);
        const minX = Math.min(ax, bx, cx) - PR, maxX = Math.max(ax, bx, cx) + PR;
        const minZ = Math.min(az, bz, cz) - PR, maxZ = Math.max(az, bz, cz) + PR;
        const ix0 = Math.max(0, Math.floor((minX - GX0) / PC)), ix1 = Math.min(PGNX - 1, Math.floor((maxX - GX0) / PC));
        const iz0 = Math.max(0, Math.floor((minZ - GZ0) / PC)), iz1 = Math.min(PGNZ - 1, Math.floor((maxZ - GZ0) / PC));
        if (ix1 < ix0 || iz1 < iz0) continue;
        if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > 6000) continue;
        for (let iz = iz0; iz <= iz1; iz++) {
          const pz = GZ0 + (iz + 0.5) * PC;
          for (let ix = ix0; ix <= ix1; ix++) {
            const px = GX0 + (ix + 0.5) * PC;
            if (distTri2(px, pz, ax, az, bx, bz, cx, cz) > PR) continue;
            addOcc(iz * PGNX + ix, ya, yb);
          }
        }
        propTris++;
      }
    }
    for (const [ci, list2] of pmarks) {
      list2.sort((p, q) => p[0] - q[0]);
      const out = [];
      for (const [a, b] of list2) {
        if (out.length && a <= out[out.length - 1][1] + 0.12) { if (b > out[out.length - 1][1]) out[out.length - 1][1] = b; }
        else out.push([a, b]);
      }
      const q = out.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]).filter(([a, b]) => b - a >= 0.35);
      if (!q.length) continue;
      const key = q.map(([a, b]) => a + '-' + b).join('|');
      let arr = propSig.get(key); if (!arr) { arr = []; propSig.set(key, arr); propSigList.set(key, q); }
      arr.push(ci);
    }
  }
}
// merge occupied cells with identical y signatures into rectangles
function mergeCells(cells, sigLists, sigMap, kind) {
  const boxes = [];
  const byRow = new Map();
  for (const ci of cells) {
    const ix = ci % PGNX, iz = (ci / PGNX) | 0;
    let a = byRow.get(iz); if (!a) { a = []; byRow.set(iz, a); }
    a.push(ix);
  }
  const open = new Map();
  const rects = [];
  const zKeys = [...byRow.keys()].sort((a, b) => a - b);
  for (const iz of zKeys) {
    const xs = byRow.get(iz).sort((a, b) => a - b);
    const runs = [];
    let start = xs[0], end = xs[0];
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] <= end + 1) end = Math.max(end, xs[i]);
      else { runs.push([start, end]); start = xs[i]; end = xs[i]; }
    }
    runs.push([start, end]);
    const next = new Map();
    for (const [a, c] of runs) {
      const k = a + ',' + c;
      const prev = open.get(k);
      if (prev && prev.iz1 === iz - 1) { prev.iz1 = iz; next.set(k, prev); }
      else next.set(k, { ix0: a, ix1: c, iz0: iz, iz1: iz });
    }
    for (const [k, r] of open) if (!next.has(k)) rects.push(r);
    open.clear();
    for (const [k, r] of next) open.set(k, r);
  }
  for (const r of open.values()) rects.push(r);
  for (const r of rects) {
    for (const [y1, y2] of sigLists.get(sigMap)) {
      boxes.push({
        x1: GX0 + r.ix0 * PC, z1: GZ0 + r.iz0 * PC,
        x2: GX0 + (r.ix1 + 1) * PC, z2: GZ0 + (r.iz1 + 1) * PC,
        y1, y2, kind,
      });
    }
  }
  return boxes;
}
const propBoxes = [];
for (const [key, cells] of propSig) propBoxes.push(...mergeCells(cells, propSigList, key, 'prop'));
console.log(`prop instances ${propInstances} (${propTris} tris rasterised) -> ${propBoxes.length} prop boxes`);

// Outer boundary walls just outside the model footprint (full height).
const BX = allMax[0] + 0.15, BZ = allMax[2] + 0.15;
const outerBoxes = [
  { x1: -SIZE / 2, z1: -SIZE / 2, x2: SIZE / 2, z2: -BZ, y1: -14, y2: 30, kind: 'outer' },
  { x1: -SIZE / 2, z1: BZ, x2: SIZE / 2, z2: SIZE / 2, y1: -14, y2: 30, kind: 'outer' },
  { x1: -SIZE / 2, z1: -BZ, x2: -BX, z2: BZ, y1: -14, y2: 30, kind: 'outer' },
  { x1: BX, z1: -BZ, x2: SIZE / 2, z2: BZ, y1: -14, y2: 30, kind: 'outer' },
];
// Escalator doorway cuts: the rip closes both escalator exits to the upper mall with parapet walls
// (central landing z 50.25..50.5, upper escalator z 49.75..50.25). Cut a 4 m doorway at each so the
// escalators lead onto the upper mall floor like the real map's openings.
const DOOR_CUTS = [
  { x1: 8.5 * K, z1: 49.6 * K, x2: 13 * K, z2: 51.15 * K, y1: 6.2 * K, y2: 9.3 * K },    // central escalator top -> upper mall south hall
  { x1: 55.9 * K, z1: 49.4 * K, x2: 61.25 * K, z2: 50.65 * K, y1: 6.2 * K, y2: 9.3 * K }, // upper escalator top -> upper mall hall (full 5 m bay)
];
function carveBoxes(list, cuts) {
  let out = list;
  for (const cut of cuts) {
    const next = [];
    for (const b of out) {
      const by1 = b.y1 === undefined ? -1e9 : b.y1, by2 = b.y2 === undefined ? 1e9 : b.y2;
      if (!(by1 < cut.y2 && by2 > cut.y1) || cut.x1 >= b.x2 || cut.x2 <= b.x1 || cut.z1 >= b.z2 || cut.z2 <= b.z1) { next.push(b); continue; }
      next.push(...subtractBox(b, cut));
    }
    out = next;
  }
  return out;
}
const wallBoxesC = carveBoxes(wallOut.boxes, DOOR_CUTS);
const propBoxesC = carveBoxes(propBoxes, DOOR_CUTS);
const solidBoxes = [...wallBoxesC, ...propBoxesC, ...outerBoxes];
console.log(`solidBoxes total ${solidBoxes.length} (wall ${wallBoxesC.length}, prop ${propBoxesC.length}, outer 4)`);

// local y-aware free test for spawn candidates
function boxBlocks(b, feet) {
  return b.y1 < feet + 1.6 && b.y2 > feet + 0.25;
}
function freeAt(x, z, r, feet) {
  if (Math.abs(x) > SIZE / 2 - 0.75 - r || Math.abs(z) > SIZE / 2 - 0.75 - r) return false;
  for (const b of solidBoxes) {
    if (!boxBlocks(b, feet)) continue;
    if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
    const cx = Math.max(b.x1, Math.min(x, b.x2)), cz = Math.max(b.z1, Math.min(z, b.z2));
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Connectivity: main walkable network (main floor + ramps + upper + lower levels)
// ---------------------------------------------------------------------------
const nodes = [];        // {ci, ix, iz, y}
const nodeAt = new Map(); // ci -> [nodeIdx...]
for (const [ci, ys] of cand) {
  const ix = ci % GNX, iz = (ci / GNX) | 0;
  const arr = [];
  for (const y of ys) { const id = nodes.length; nodes.push({ ci, ix, iz, y }); arr.push(id); }
  nodeAt.set(ci, arr);
}
const parent = new Int32Array(nodes.length);
for (let i = 0; i < nodes.length; i++) parent[i] = i;
function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }

// body band blocked by wall intervals at a cell?
function wallBlocksAt(ci, y) {
  const list = wInt.get(ci);
  if (!list) return false;
  const lo = y + 0.3, hi = y + 1.7;
  for (const [a, b] of list) if (a < hi && b > lo) return true;
  return false;
}
// 8-neighbour steps
for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const ix = n.ix + dx, iz = n.iz + dz;
    if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) continue;
    const list = nodeAt.get(iz * GNX + ix);
    if (!list) continue;
    const diag = dx && dz;
    const lim = diag ? 0.85 : 0.7;
    for (const j of list) {
      if (Math.abs(nodes[j].y - n.y) > lim) continue;
      union(i, j);
    }
  }
}
// bridge small gaps (door thresholds / missing floor slivers) at the same level, unless a wall blocks the gap.
// NOTE: this must consider pairs already in the same union-find component too — the adjacency pass
// unions cells across walls, so skipping "already connected" pairs left every door threshold unfilled.
const bridges = [];
{
  const seen = new Set();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
      if (!dx && !dz) continue;
      if (dx * dx + dz * dz > 26) continue;
      const ix = n.ix + dx, iz = n.iz + dz;
      if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) continue;
      const list = nodeAt.get(iz * GNX + ix);
      if (!list) continue;
      for (const j of list) {
        if (j <= i) continue;
        const m = nodes[j];
        if (Math.abs(m.y - n.y) > 0.7) continue;
        const steps = Math.max(Math.abs(dx), Math.abs(dz));
        // Only bridge pairs that actually cross a gap (an intermediate cell with no matching floor).
        let need = false;
        for (let s = 1; s < steps && !need; s++) {
          const t = s / steps;
          const gx = Math.round(n.ix + dx * t), gz = Math.round(n.iz + dz * t);
          if (gx === n.ix && gz === n.iz) continue;
          if (gx === m.ix && gz === m.iz) continue;
          const gl = nodeAt.get(gz * GNX + gx);
          const gy = n.y + (m.y - n.y) * t;
          if (!gl || !gl.some((k) => Math.abs(nodes[k].y - gy) <= 0.45)) need = true;
        }
        if (!need) continue;
        const key = i < j ? i * 1000003 + j : j * 1000003 + i;
        if (seen.has(key)) continue;
        seen.add(key);
        // check gap cells for walls at interpolated heights
        let ok = true;
        for (let s = 1; s < steps && ok; s++) {
          const t = s / steps;
          const gx = Math.round(n.ix + dx * t), gz = Math.round(n.iz + dz * t);
          if (gx === n.ix && gz === n.iz) continue;
          if (gx === m.ix && gz === m.iz) continue;
          if (wallBlocksAt(gz * GNX + gx, n.y + (m.y - n.y) * t)) ok = false;
        }
        if (!ok) continue;
        union(i, j);
        bridges.push({ i, j, dx, dz });
      }
    }
  }
}
console.log('bridges', bridges.length);
// pick the main component: the one with the most nodes near y=0
const compSize = new Map();
for (let i = 0; i < nodes.length; i++) {
  const r = find(i);
  const e = compSize.get(r) || { all: 0, main: 0 };
  e.all++; if (Math.abs(nodes[i].y) < 0.8) e.main++;
  compSize.set(r, e);
}
let mainRoot = -1, bestScore = -1;
for (const [r, e] of compSize) { const sc = e.main * 10 + e.all; if (sc > bestScore) { bestScore = sc; mainRoot = r; } }
const kept = new Uint8Array(nodes.length);
let keptMain = 0, keptAll = 0;
for (let i = 0; i < nodes.length; i++) if (find(i) === mainRoot) { kept[i] = 1; keptAll++; if (Math.abs(nodes[i].y) < 0.8) keptMain++; }
console.log(`components ${compSize.size}; main comp nodes ${keptAll} (main-level ${keptMain})`);

// grid of kept heights (cell -> [y...])
const grid = new Map();
for (let i = 0; i < nodes.length; i++) {
  if (!kept[i]) continue;
  const n = nodes[i];
  let a = grid.get(n.ci); if (!a) { a = []; grid.set(n.ci, a); }
  a.push(n.y);
}
// fill bridge gaps with interpolated heights
let fills = 0;
for (const b of bridges) {
  if (!kept[b.i] || !kept[b.j]) continue;
  const n = nodes[b.i], m = nodes[b.j];
  const steps = Math.max(Math.abs(b.dx), Math.abs(b.dz));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const gx = Math.round(n.ix + b.dx * t), gz = Math.round(n.iz + b.dz * t);
    if ((gx === n.ix && gz === n.iz) || (gx === m.ix && gz === m.iz)) continue;
    const ci = gz * GNX + gx;
    const y = n.y + (m.y - n.y) * t;
    let a = grid.get(ci); if (!a) { a = []; grid.set(ci, a); }
    if (!a.some((v) => Math.abs(v - y) < 0.35)) { a.push(y); fills++; }
  }
}
console.log(`bridge fill heights ${fills}; grid cells ${grid.size}`);

// normalise per cell: sort, merge closer than 0.3, cap MAXH
let maxStack = 0, overCap = 0;
for (const [ci, ys] of grid) {
  ys.sort((a, b) => a - b);
  const out = [];
  let s = ys[0], n = 1;
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] - ys[i - 1] <= 0.3) { s += ys[i]; n++; }
    else { out.push(s / n); s = ys[i]; n = 1; }
  }
  out.push(s / n);
  if (out.length > maxStack) maxStack = out.length;
  if (out.length > MAXH) overCap++;
  grid.set(ci, out.slice(0, MAXH).map((v) => Math.round(v * 10) / 10));
}
console.log(`max stacked floors per cell ${maxStack}, cells over cap ${overCap}`);

// ---------------------------------------------------------------------------
// Runtime nav connectivity + doorway carving.
// map.js marks a 1 m cell walkable when a 0.62 m circle is free at any floor height and connects
// cells with 4-neighbour steps. The wall raster inflates thin Source walls to 1-2 cells, which seals
// some real doorways and splits the walk grid into islands. This pass rebuilds the exact runtime
// walk grid, then carves a 3 m doorway through the blocking interior boxes at the closest approach
// of each island to the main component. Anything still unreachable is dropped from the floor grid
// (and listed in layout.json) so POIs are only placed in the connected world.
// ---------------------------------------------------------------------------
const NAV_R = 0.62, NCELL = 8, NOFF = 512, NSTR = 2048, NHR = 1.4;
let navBoxes = solidBoxes.slice();
let navHash = new Map(), navMarks = new Int32Array(0), navStamp = 0;
function rebuildNavHash() {
  navHash = new Map();
  for (let i = 0; i < navBoxes.length; i++) {
    const b = navBoxes[i];
    if (b.x1 >= b.x2 || b.z1 >= b.z2) continue;
    const x0 = Math.floor((b.x1 - NHR) / NCELL), x1 = Math.floor((b.x2 + NHR) / NCELL);
    const z0 = Math.floor((b.z1 - NHR) / NCELL), z1 = Math.floor((b.z2 + NHR) / NCELL);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = (gx + NOFF) * NSTR + (gz + NOFF);
      let a = navHash.get(k); if (!a) { a = []; navHash.set(k, a); }
      a.push(i);
    }
  }
  navMarks = new Int32Array(navBoxes.length);
  navStamp = 0;
}
function navBlocked(x, z, r, feet) {
  if (Math.abs(x) > SIZE / 2 - 0.75 - r || Math.abs(z) > SIZE / 2 - 0.75 - r) return true;
  const gx = Math.floor(x / NCELL), gz = Math.floor(z / NCELL);
  const a = navHash.get((gx + NOFF) * NSTR + (gz + NOFF));
  if (!a) return false;
  navStamp++;
  for (let k = 0; k < a.length; k++) {
    const i = a[k]; if (navMarks[i] === navStamp) continue; navMarks[i] = navStamp;
    const b = navBoxes[i];
    if (b.y1 !== undefined && !(b.y1 < feet + 1.6 && b.y2 > feet + 0.25)) continue;
    if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
    const cx = Math.max(b.x1, Math.min(x, b.x2)), cz = Math.max(b.z1, Math.min(z, b.z2));
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
function buildNavWalk() {
  const w = new Uint8Array(GNX * GNZ); const lv = new Float32Array(GNX * GNZ);
  for (let iz = 0; iz < GNZ; iz++) for (let ix = 0; ix < GNX; ix++) {
    const ci = iz * GNX + ix; const ys = grid.get(ci); if (!ys) continue;
    const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
    for (let k = 0; k < ys.length; k++) if (!navBlocked(x, z, NAV_R, ys[k])) { w[ci] = 1; lv[ci] = ys[k]; break; }
  }
  return { w, lv };
}
function navComponents(w) {
  const comp = new Int32Array(GNX * GNZ).fill(-1); const q = new Int32Array(GNX * GNZ); const comps = [];
  for (let i = 0; i < w.length; i++) {
    if (!w[i] || comp[i] >= 0) continue;
    const id = comps.length; let h = 0, t = 0; q[t++] = i; comp[i] = id; let n = 0;
    while (h < t) {
      const c = q[h++]; const cx = c % GNX, cz = (c / GNX) | 0; n++;
      for (let d = 0; d < 4; d++) {
        const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= GNX || nz >= GNZ) continue;
        const ni = nz * GNX + nx; if (w[ni] && comp[ni] < 0) { comp[ni] = id; q[t++] = ni; }
      }
    }
    comps.push({ id, n });
  }
  return { comp, comps };
}
function subtractBox(b, cut) {
  if (cut.x1 >= b.x2 || cut.x2 <= b.x1 || cut.z1 >= b.z2 || cut.z2 <= b.z1) return [b];
  const out = [];
  if (cut.x1 > b.x1 + 1e-6) out.push({ ...b, x2: cut.x1 });
  if (cut.x2 < b.x2 - 1e-6) out.push({ ...b, x1: cut.x2 });
  const mx1 = Math.max(b.x1, cut.x1), mx2 = Math.min(b.x2, cut.x2);
  if (cut.z1 > b.z1 + 1e-6) out.push({ ...b, x1: mx1, x2: mx2, z2: cut.z1 });
  if (cut.z2 < b.z2 - 1e-6) out.push({ ...b, x1: mx1, x2: mx2, z1: cut.z2 });
  return out.filter((r) => r.x2 - r.x1 > 0.02 && r.z2 - r.z1 > 0.02);
}
rebuildNavHash();
let { w: navWalk, lv: navLv } = buildNavWalk();
let { comp: navComp, comps: navComps } = navComponents(navWalk);
const navCount = () => { let n = 0; for (let i = 0; i < navWalk.length; i++) if (navWalk[i]) n++; return n; };
console.log(`nav pass: walk cells ${navCount()}, components ${navComps.length}`, navComps.slice().sort((a, b) => b.n - a.n).slice(0, 8).map((c) => c.n).join(','));
const carvedDoors = [];
for (let iter = 0; iter < 80 && navComps.length > 1; iter++) {
  navComps.sort((a, b) => b.n - a.n);
  const mainId = navComps[0].id;
  const c = navComps[1];
  let best = null;
  for (let i = 0; i < navWalk.length; i++) {
    if (!navWalk[i] || navComp[i] !== c.id) continue;
    const cx = i % GNX, cz = (i / GNX) | 0;
    for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
      const dd = dx * dx + dz * dz; if (best && dd >= best.dd) continue;
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= GNX || nz >= GNZ) continue;
      const ni = nz * GNX + nx; if (!navWalk[ni] || navComp[ni] !== mainId) continue;
      best = { dd, cx, cz, dx, dz, ni };
    }
  }
  if (!best) break;
  const yA = navLv[best.cz * GNX + best.cx], yB = navLv[(best.cz + best.dz) * GNX + (best.cx + best.dx)];
  const yLo = Math.min(yA, yB) + 0.2, yHi = Math.max(yA, yB) + 1.8;
  let cut;
  if (Math.abs(best.dx) >= Math.abs(best.dz)) {
    cut = { x1: GX0 + Math.min(best.cx, best.cx + best.dx), x2: GX0 + Math.max(best.cx, best.cx + best.dx) + 1, z1: GZ0 + best.cz - 1, z2: GZ0 + best.cz + 2 };
  } else {
    cut = { x1: GX0 + best.cx - 1, x2: GX0 + best.cx + 2, z1: GZ0 + Math.min(best.cz, best.cz + best.dz), z2: GZ0 + Math.max(best.cz, best.cz + best.dz) + 1 };
  }
  let removed = 0;
  for (let i = navBoxes.length - 1; i >= 0; i--) {
    const b = navBoxes[i]; if (b.kind === 'outer') continue;
    const by1 = b.y1 === undefined ? -1e9 : b.y1, by2 = b.y2 === undefined ? 1e9 : b.y2;
    if (!(by1 < yHi && by2 > yLo)) continue;
    if (cut.x1 >= b.x2 || cut.x2 <= b.x1 || cut.z1 >= b.z2 || cut.z2 <= b.z1) continue;
    const pieces = subtractBox(b, cut);
    navBoxes.splice(i, 1, ...pieces); removed++;
  }
  if (removed === 0) break; // the remaining islands are walled in by void/geometry we cannot open cleanly
  carvedDoors.push({ x1: +cut.x1.toFixed(1), x2: +cut.x2.toFixed(1), z1: +cut.z1.toFixed(1), z2: +cut.z2.toFixed(1), yLo: +yLo.toFixed(1), yHi: +yHi.toFixed(1), boxes: removed });
  rebuildNavHash();
  ({ w: navWalk, lv: navLv } = buildNavWalk());
  ({ comp: navComp, comps: navComps } = navComponents(navWalk));
}
navComps.sort((a, b) => b.n - a.n);
const navDropped = [];
if (navComps.length > 1) {
  const mainId = navComps[0].id;
  for (const c of navComps.slice(1)) {
    let n = 0, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < navWalk.length; i++) {
      if (!navWalk[i] || navComp[i] !== c.id) continue;
      n++; const x = GX0 + (i % GNX) + 0.5, z = GZ0 + ((i / GNX) | 0) + 0.5;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z;
      if (!stairCells.has(i)) grid.delete(i);
    }
    navDropped.push({ n, minX: +minx.toFixed(1), maxX: +maxx.toFixed(1), minZ: +minz.toFixed(1), maxZ: +maxz.toFixed(1) });
  }
}
console.log(`nav pass done: carved ${carvedDoors.length} doorways, dropped ${navDropped.length} islands (${navDropped.reduce((a, b) => a + b.n, 0)} cells), components left ${navComps.length - navDropped.length}`);
solidBoxes.splice(0, solidBoxes.length, ...navBoxes);
const nearFloor = new Set();   // 'ci:y' keys of floor cells kept only so floorAt() works right up to walls

// ---------------------------------------------------------------------------
// 3D island connector: the floor grid still holds sealed-off decks / roofs / store rooms that the rip
// closes with walls and shutters. Build the 3D walk graph (r = 0.62, 8-neighbour, step <= 0.56 m /
// 0.78 m diagonal) and carve a 2.8 m doorway between the main component and any floor area that is
// within 3.6 m at a compatible height, until everything reachable is connected. Remaining far islands
// are dropped from the grid so floorAt()/nav/POIs only see connected space.
// ---------------------------------------------------------------------------
{
  const BH = 8;
  let boxHash = null;
  function rebuildBoxHash() {
    boxHash = new Map();
    for (let i = 0; i < solidBoxes.length; i++) {
      const b = solidBoxes[i];
      if (b.x1 >= b.x2 || b.z1 >= b.z2) continue;
      const x0 = Math.floor((b.x1 - 1.0) / BH), x1 = Math.floor((b.x2 + 1.0) / BH);
      const z0 = Math.floor((b.z1 - 1.0) / BH), z1 = Math.floor((b.z2 + 1.0) / BH);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 10000 + gz;
        let a = boxHash.get(k); if (!a) { a = []; boxHash.set(k, a); }
        a.push(i);
      }
    }
  }
  function freeFast(x, z, r, feet) {
    const gx = Math.floor(x / BH), gz = Math.floor(z / BH);
    const a = boxHash.get(gx * 10000 + gz);
    if (!a) return true;
    for (let k = 0; k < a.length; k++) {
      const b = solidBoxes[a[k]];
      if (!(b.y1 < feet + 1.6 && b.y2 > feet + 0.25)) continue;
      if (x + r < b.x1 || x - r > b.x2 || z + r < b.z1 || z - r > b.z2) continue;
      const cx = Math.max(b.x1, Math.min(x, b.x2)), cz = Math.max(b.z1, Math.min(z, b.z2));
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < r * r) return false;
    }
    return true;
  }
  function graph3D() {
    const nodes = [], at = new Map();
    for (const [ci, ys] of grid) {
      const ix = ci % GNX, iz = (ci / GNX) | 0;
      const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
      const arr = [];
      for (const y of ys) {
        if (!freeFast(x, z, 0.62, y)) continue;
        const id = nodes.length; nodes.push({ ci, ix, iz, x, z, y }); arr.push(id);
      }
      if (arr.length) at.set(ci, arr);
    }
    const parent = new Int32Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) parent[i] = i;
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const a2 = at.get((n.iz + dz) * GNX + (n.ix + dx)); if (!a2) continue;
        const lim = dx && dz ? 0.88 : 0.7;
        for (const j of a2) {
          if (j <= i) continue;
          if (Math.abs(nodes[j].y - n.y) <= lim) { const ra = find(i), rb = find(j); if (ra !== rb) parent[rb] = ra; }
        }
      }
    }
    const comps = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const r = find(i); let e = comps.get(r); if (!e) { e = { n: 0, main: 0, cells: [] }; comps.set(r, e); }
      e.n++; e.cells.push(i); if (Math.abs(nodes[i].y) < 1.0) e.main++;
    }
    let mainRoot = -1, bestScore = -1;
    for (const [r, e] of comps) { const sc = e.main * 10 + e.n; if (sc > bestScore) { bestScore = sc; mainRoot = r; } }
    return { nodes, comps, mainRoot, find };
  }
  let carved = 0, droppedIslands = 0, droppedNodes = 0, kept = 0;
  let g = null;
  for (let iter = 0; iter < 48; iter++) {
    rebuildBoxHash();
    g = graph3D();
    if (g.comps.size <= 1) break;
    const { nodes, comps, mainRoot, find } = g;
    // spatial index of main-component cells
    const mg = new Map();
    for (const i of comps.get(mainRoot).cells) {
      const n = nodes[i];
      const k = Math.floor(n.x / 8) * 1000 + Math.floor(n.z / 8);
      let a = mg.get(k); if (!a) { a = []; mg.set(k, a); }
      a.push(n);
    }
    let best = null;
    for (const [r, e] of comps) {
      if (r === mainRoot || e.n < 12) continue;
      for (const i of e.cells) {
        const a = nodes[i];
        const gx = Math.floor(a.x / 8), gz = Math.floor(a.z / 8);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const arr = mg.get((gx + dx) * 1000 + (gz + dz)); if (!arr) continue;
          for (const b of arr) {
            if (Math.abs(b.y - a.y) > 1.25) continue;
            const d = Math.hypot(b.x - a.x, b.z - a.z);
            if (d > 3.6) continue;
            if (!best || d < best.d - 0.25 || (Math.abs(d - best.d) <= 0.25 && e.n > best.n)) best = { d, a, b, n: e.n };
          }
        }
      }
    }
    if (!best) break;
    const { a, b } = best;
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const y1 = Math.round((Math.min(a.y, b.y) - 0.3) * 10) / 10, y2 = Math.round((Math.max(a.y, b.y) + 2.0) * 10) / 10;
    let cut;
    if (Math.abs(b.x - a.x) >= Math.abs(b.z - a.z)) {
      cut = { x1: Math.min(a.x, b.x) - 0.8, x2: Math.max(a.x, b.x) + 0.8, z1: mz - 1.4, z2: mz + 1.4, y1, y2 };
    } else {
      cut = { x1: mx - 1.4, x2: mx + 1.4, z1: Math.min(a.z, b.z) - 0.8, z2: Math.max(a.z, b.z) + 0.8, y1, y2 };
    }
    let removed = 0;
    for (let i = solidBoxes.length - 1; i >= 0; i--) {
      const box = solidBoxes[i]; if (box.kind === 'outer') continue;
      if (!(box.y1 < cut.y2 && box.y2 > cut.y1)) continue;
      if (cut.x1 >= box.x2 || cut.x2 <= box.x1 || cut.z1 >= box.z2 || cut.z2 <= box.z1) continue;
      solidBoxes.splice(i, 1, ...subtractBox(box, cut));
      removed++;
    }
    if (!removed) break;
    carved++;
  }
  rebuildBoxHash();
  g = graph3D();
  const { nodes, comps, mainRoot, find } = g;
  const keep = new Map();
  for (const [r, e] of comps) {
    if (r === mainRoot) { for (const i of e.cells) { const n = nodes[i]; let set = keep.get(n.ci); if (!set) { set = new Set(); keep.set(n.ci, set); } set.add(n.y); kept++; } }
    else { droppedIslands++; droppedNodes += e.n; }
  }
  // Stairwell treads sit in narrow switchback shafts and can fail the 0.62 m nav probe even though a
  // real 0.34 m player fits. Keep every stair cell's floor so floorAt() never drops a mover there.
  let stairKept = 0;
  for (const ci of stairCells) {
    const ys = grid.get(ci); if (!ys) continue;
    let set = keep.get(ci); if (!set) { set = new Set(); keep.set(ci, set); }
    for (const y of ys) if (!set.has(y)) { set.add(y); stairKept++; kept++; }
  }
  if (stairKept) console.log(`stair floor cells kept: ${stairKept}`);
  // Floor exists right up to walls: a floor cell next to a walkable cell of the same level stays in the
  // grid even when a 0.62 m circle at its centre hits a wall, so floorAt() never drops a mover through
  // the floor near a wall.
  for (const [ci, ys] of [...grid]) {
    const ix = ci % GNX, iz = (ci / GNX) | 0;
    let set = keep.get(ci);
    for (const y of ys) {
      if (set && set.has(y)) continue;
      let near = false;
      for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1 && !near; dx++) {
        if (!dx && !dz) continue;
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= GNX || nz >= GNZ) continue;
        const ns = keep.get(nz * GNX + nx);
        if (!ns) continue;
        for (const v of ns) if (Math.abs(v - y) <= 0.65) { near = true; break; }
      }
      if (near) { if (!set) { set = new Set(); keep.set(ci, set); } if (!set.has(y)) { set.add(y); kept++; nearFloor.add(ci + ':' + y); } }
    }
  }
  for (const [ci, ys] of [...grid]) {
    const set = keep.get(ci);
    if (!set) { grid.delete(ci); continue; }
    const out = ys.filter((y) => set.has(y));
    if (out.length) grid.set(ci, out); else grid.delete(ci);
  }
  // Keep the small upper cinema balcony floor (y ~ 7.8 m) even though its narrow corridor fails
  // the 0.62 m connectivity probe: floorAt() must still report it instead of the deck 2.2 m below.
  let loftKept = 0;
  for (const [ci, ys] of cand) {
    const ix = ci % GNX, iz = (ci / GNX) | 0;
    const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
    if (x < -16 || x > -6 || z < 2 || z > 6) continue;
    const add = ys.filter((y) => y >= 7.5);
    if (!add.length) continue;
    let cur = grid.get(ci); if (!cur) { cur = []; grid.set(ci, cur); }
    for (const y of add) if (!cur.some((v) => Math.abs(v - y) < 0.3)) { cur.push(Math.round(y * 10) / 10); cur.sort((a, b) => a - b); loftKept++; }
  }
  // Candidate extraction sometimes classifies the loft's thin floor plane as a ceiling; add the
  // known balcony cells explicitly from the model footprint (they overlay the deck below).
  for (const [bx, bz] of [[-14.5, 3.5], [-13.5, 3.5], [-12.5, 3.5], [-11.5, 3.5], [-10.5, 3.5], [-9.5, 3.5], [-8.5, 3.5], [-7.5, 3.5], [-14.5, 4.5], [-13.5, 4.5], [-12.5, 4.5], [-11.5, 4.5], [-8.5, 4.5]]) {
    const ci = Math.round(bz - GZ0 - 0.5) * GNX + Math.round(bx - GX0 - 0.5);
    let cur = grid.get(ci); if (!cur) { cur = []; grid.set(ci, cur); }
    if (!cur.some((v) => Math.abs(v - 7.8) < 0.3)) { cur.push(7.8); cur.sort((a, b) => a - b); loftKept++; }
  }
  if (loftKept) console.log(`balcony floor cells kept: ${loftKept}`);
  console.log(`3D connect: carved ${carved} doorways; kept ${kept} walkable floor nodes (main component); dropped ${droppedIslands} sealed islands (${droppedNodes} nodes)`);
}

// ---------------------------------------------------------------------------
// Void-edge rails: every free floor cell next to a cell with no floor at all gets a rail box on the
// shared edge, so movers cannot step off the walkable footprint into the void (floorAt would return
// 0 there and the player would walk on invisible ground). Rails merge along each edge run.
// ---------------------------------------------------------------------------
{
  const railRuns = new Map();
  const addRail = (axis, at, from, y1, y2, sign) => {
    const k = axis + '|' + at.toFixed(1) + '|' + y1.toFixed(1) + '|' + y2.toFixed(1) + '|' + (sign > 0 ? '+' : '-');
    let e = railRuns.get(k);
    if (!e) { e = { axis, at, segs: [], y1, y2, sign }; railRuns.set(k, e); }
    e.segs.push(from);
  };
  // "Visible" floor = levels reported by floorLevelsAt() (near-wall helper cells are hidden from it).
  const vis = new Map();
  for (const [ci, ys] of grid) {
    const v = ys.filter((y) => !nearFloor.has(ci + ':' + y));
    if (v.length) vis.set(ci, v);
  }
  const hasFloor = (ci) => vis.has(ci);
  for (const [ci, ys] of vis) {
    const ix = ci % GNX, iz = (ci / GNX) | 0;
    const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
    for (const y of ys) {
      if (!freeAt(x, z, 0.42, y)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= GNX || nz >= GNZ) continue;
        if (hasFloor(nz * GNX + nx)) continue;
        // Probe slightly inside the circle the tests / movers use, so a rail is still added when a
        // thin wall sits just past the cell edge and rounding leaves the probe technically free.
        if (!freeAt(x + dx * 0.65, z + dz * 0.65, 0.36, y)) continue;
        const y1 = Math.round(y * 10) / 10, y2 = Math.round((y + 2.4) * 10) / 10;
        if (dx === 1) addRail('z', GX0 + ix + 1, GZ0 + iz, y1, y2, 1);
        else if (dx === -1) addRail('z', GX0 + ix, GZ0 + iz, y1, y2, -1);
        else if (dz === 1) addRail('x', GZ0 + iz + 1, GX0 + ix, y1, y2, 1);
        else addRail('x', GZ0 + iz, GX0 + ix, y1, y2, -1);
      }
    }
  }
  let rails = 0;
  for (const e of railRuns.values()) {
    const segs = [...new Set(e.segs)].sort((a, b) => a - b);
    let s0 = segs[0], s1 = segs[0];
    // Rails sit 0.25..0.45 m INSIDE the void cell and are inset 0.2 m along the run: a 0.62 m circle at
    // any floor cell centre (including diagonal neighbours) stays free, while a step 0.65 m across the
    // edge still hits the rail (offset point is 0.15 m into the void, 0.10 m from the rail).
    const flush = () => {
      const sign = e.sign;
      const a0 = e.at + sign * 0.25, a1 = e.at + sign * 0.45;
      const lo = Math.min(a0, a1), hi = Math.max(a0, a1);
      const r0 = s0 + 0.2, r1 = s1 + 0.8;
      if (r1 - r0 < 0.2) return;
      if (e.axis === 'x') solidBoxes.push({ x1: r0, z1: lo, x2: r1, z2: hi, y1: e.y1, y2: e.y2, kind: 'rail' });
      else solidBoxes.push({ x1: lo, z1: r0, x2: hi, z2: r1, y1: e.y1, y2: e.y2, kind: 'rail' });
      rails++;
    };
    for (let i = 1; i < segs.length; i++) {
      if (segs[i] <= s1 + 1.001) s1 = Math.max(s1, segs[i]);
      else { flush(); s0 = segs[i]; s1 = segs[i]; }
    }
    flush();
  }
  console.log(`void-edge rails: ${rails} merged boxes`);
}

// ---------------------------------------------------------------------------
// Levels + ramps summary
// ---------------------------------------------------------------------------
const hHist = new Map();
let totalNodes = 0;
for (const ys of grid.values()) for (const y of ys) { const k = Math.round(y * 2) / 2; hHist.set(k, (hHist.get(k) || 0) + 1); totalNodes++; }
const levels = [...hHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('height histogram (m -> cells):', [...hHist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(' '));

// ramp cells: cells where a 4-neighbour cell has a floor 0.08..0.55 m higher/lower (same chain)
const rampCells = new Set();
const cellKey = (x, z) => `${x},${z}`;
for (const [ci, ys] of grid) {
  const ix = ci % GNX, iz = (ci / GNX) | 0;
  const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
  for (const y of ys) {
    if (!freeAt(x, z, 0.62, y)) continue;
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const nx = ix + dx, nz = iz + dz;
      const nci = nz * GNX + nx;
      const nys = grid.get(nci);
      if (!nys) continue;
      const nxw = GX0 + nx + 0.5, nzw = GZ0 + nz + 0.5;
      for (const ny of nys) {
        const d = Math.abs(ny - y);
        if (d > 0.08 && d <= 0.55 && freeAt(nxw, nzw, 0.62, ny)) { rampCells.add(ci); rampCells.add(nci); }
      }
    }
  }
}
const rs = new Set(rampCells);
const ramps = [];
while (rs.size) {
  const start = rs.values().next().value;
  rs.delete(start);
  const q = [start];
  let x1 = 1e9, z1 = 1e9, x2 = -1e9, z2 = -1e9, yLo = 1e9, yHi = -1e9, cells = 0;
  for (let h = 0; h < q.length; h++) {
    const ci = q[h];
    const ix = ci % GNX, iz = (ci / GNX) | 0;
    const gx = GX0 + ix, gz = GZ0 + iz;
    x1 = Math.min(x1, gx); z1 = Math.min(z1, gz); x2 = Math.max(x2, gx + 1); z2 = Math.max(z2, gz + 1);
    for (const y of grid.get(ci)) { yLo = Math.min(yLo, y); yHi = Math.max(yHi, y); }
    cells++;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const nci = (iz + dz) * GNX + (ix + dx);
      if (rs.has(nci)) { rs.delete(nci); q.push(nci); }
    }
  }
  if (cells >= 6) ramps.push({ x1, z1, x2, z2, y1: Math.round(yLo * 10) / 10, y2: Math.round(yHi * 10) / 10, cells });
}
ramps.sort((a, b) => b.cells - a.cells);
console.log(`ramp regions ${ramps.length}:`, ramps.slice(0, 10).map((r) => `${r.cells}c x${r.x1}..${r.x2} z${r.z1}..${r.z2} y${r.y1}..${r.y2}`).join(' | '));

// store ramps as {x1,z1,x2,z2,y1,y2}
const rampsOut = ramps.map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, y1: r.y1, y2: r.y2 }));

// ---------------------------------------------------------------------------
// Spawn candidates (free cells with a free 8-neighbour ring, per level)
// ---------------------------------------------------------------------------
const spawnCandidates = [];
for (const [ci, ys] of grid) {
  const ix = ci % GNX, iz = (ci / GNX) | 0;
  const x = GX0 + ix + 0.5, z = GZ0 + iz + 0.5;
  for (const y of ys) {
    if (!freeAt(x, z, 0.7, y)) continue;
    let ok = true;
    for (let dz = -1; dz <= 1 && ok; dz++) for (let dx = -1; dx <= 1 && ok; dx++) {
      const nci = (iz + dz) * GNX + (ix + dx);
      const nys = grid.get(nci);
      if (!nys || !nys.some((v) => Math.abs(v - y) < 0.5)) ok = false;
      else if (!freeAt(GX0 + ix + dx + 0.5, GZ0 + iz + dz + 0.5, 0.5, y)) ok = false;
    }
    if (ok) spawnCandidates.push([x, z, y]);
  }
}
console.log('spawnCandidates', spawnCandidates.length);

// ---------------------------------------------------------------------------
// Encode floor grid (sparse) for src/maps/gmmallparkingCollision.js
// ---------------------------------------------------------------------------
const enc = [];
const cellOffsets = [];
const gridSorted = [...grid.keys()].sort((a, b) => a - b);
const blob = [];
for (const ci of gridSorted) {
  const ys = grid.get(ci);
  if (!ys.length) continue;
  cellOffsets.push(ci);
  blob.push(ys.length);
  for (const y of ys) {
    let v = Math.round((y + 20) * 10);
    if (v < 1) v = 1; if (v > 30000) v = 30000;
    if (nearFloor.has(ci + ':' + y)) v |= 0x8000;   // bit 15: floor exists here only for floorAt() near walls
    blob.push(v & 0xff, (v >> 8) & 0xff);
  }
}
// header: u32 count, then for each cell: u32 cell index + the blob bytes follow sequentially
const totalBytes = 4 + cellOffsets.length * 4 + blob.length;
const packed = Buffer.alloc(totalBytes);
packed.writeUInt32LE(cellOffsets.length, 0);
let p = 4;
for (const ci of cellOffsets) { packed.writeUInt32LE(ci, p); p += 4; }
for (const b of blob) packed[p++] = b;
const b64 = packed.toString('base64');
console.log(`floor grid: ${cellOffsets.length} cells, ${totalBytes} bytes, base64 ${b64.length} chars`);

// ---------------------------------------------------------------------------
// Write src/maps/gmmallparkingCollision.js
// ---------------------------------------------------------------------------
const fmtBoxes = solidBoxes.map((b) => {
  const o = { x1: +b.x1.toFixed(2), z1: +b.z1.toFixed(2), x2: +b.x2.toFixed(2), z2: +b.z2.toFixed(2), y1: +b.y1.toFixed(2), y2: +b.y2.toFixed(2) };
  if (b.kind !== 'block') o.kind = b.kind;
  return o;
});
const js = `// GENERATED by tools/mallparking/layout.mjs from public/models/mallparking.glb — do not edit by hand.
// GM MALLPARKING multi-level collision + floor heights (scale ${SCALE}, arena ${SIZE} m).
//
// solidBoxes carry a y band {y1,y2}: a box only blocks a mover whose body band [feet+0.25, feet+1.75] overlaps it.
// floorAt(x, z, yRef) returns the walkable floor height nearest to (and not above) yRef + ${STEP_UP} m;
// it follows ramps/stairs smoothly and lets movers drop to a lower deck when they walk off a ledge.

export const SCALE = ${SCALE};
export const SIZE = ${SIZE};
export const GX0 = ${GX0}, GZ0 = ${GZ0}, GNX = ${GNX}, GNZ = ${GNZ}, CELL = ${GC};
export const STEP_UP = ${STEP_UP};
export const BOUNDS = { minX: ${allMin[0].toFixed(2)}, maxX: ${allMax[0].toFixed(2)}, minZ: ${allMin[2].toFixed(2)}, maxZ: ${allMax[2].toFixed(2)}, minY: ${allMin[1].toFixed(2)}, maxY: ${allMax[1].toFixed(2)} };
export const LEVELS = { lower: ${(-6.55 * K).toFixed(2)}, main: 0, upperMall: ${(6.45 * K).toFixed(2)}, upperDeck: ${(8.05 * K).toFixed(2)} };
export const RAMPS = ${JSON.stringify(rampsOut)};

// Collision boxes with y bands (${fmtBoxes.length} total).
export const solidBoxes = ${JSON.stringify(fmtBoxes)};

// Sparse 1 m floor-height grid: count u32, then per non-empty cell u32 cellIndex followed by the height blob
// (u8 count + count x i16 decimetres, value = (y + 20) * 10).
const FLOOR_B64 = '${b64}';

let cellOff = null;
let floorBlob = null;
function initFloor() {
  if (cellOff) return;
  let raw;
  if (typeof atob === 'function') {
    const s = atob(FLOOR_B64);
    raw = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) raw[i] = s.charCodeAt(i);
  } else {
    raw = new Uint8Array(Buffer.from(FLOOR_B64, 'base64'));
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = dv.getUint32(0, true);
  cellOff = new Int32Array(GNX * GNZ).fill(-1);
  let off = 4 + count * 4;
  for (let k = 0; k < count; k++) {
    const ci = dv.getUint32(4 + k * 4, true);
    cellOff[ci] = off;
    off += 1 + raw[off] * 2;
  }
  floorBlob = raw;
}
function offsetAt(x, z) {
  initFloor();
  const ix = Math.floor(x - GX0), iz = Math.floor(z - GZ0);
  if (ix < 0 || iz < 0 || ix >= GNX || iz >= GNZ) return -1;
  return cellOff[iz * GNX + ix];
}
// Walkable floor heights at (x, z), ascending. Empty array for void cells. Floor cells that only
// exist so floorAt() works right up to walls (bit 15) are reported only when includeHelpers is true
// (POI placement uses that so wall-anchored props can stand next to a wall).
export function floorLevelsAt(x, z, includeHelpers = false) {
  const off = offsetAt(x, z);
  if (off < 0) return [];
  const b = floorBlob, n = b[off], out = [];
  for (let k = 0; k < n; k++) {
    const o = off + 1 + k * 2;
    const raw = b[o] | (b[o + 1] << 8);
    if (!includeHelpers && (raw & 0x8000)) continue;
    out.push(((raw & 0x7fff) << 16 >> 16) / 10 - 20);
  }
  return out;
}
// Walkable floor at (x, z) for a mover whose feet are at yRef: highest floor <= yRef + STEP_UP,
// otherwise the lowest floor above (which blocks a grounded mover from walking into a raised deck).
export const VOID_Y = 60; // void cells are treated as a tall blocker, never as the main floor at y=0
export function floorAt(x, z, yRef = 0) {
  const off = offsetAt(x, z);
  if (off < 0) return VOID_Y;
  const b = floorBlob, n = b[off];
  const lim = (Number.isFinite(yRef) ? yRef : 0) + STEP_UP;
  let best = -Infinity, low = Infinity;
  for (let k = 0; k < n; k++) {
    const o = off + 1 + k * 2;
    const raw = b[o] | (b[o + 1] << 8);
    const y = ((raw & 0x7fff) << 16 >> 16) / 10 - 20;
    if (y <= lim && y > best) best = y;
    if (y < low) low = y;
  }
  return best > -Infinity ? best : low;
}
`;
fs.writeFileSync(OUT_JS, js);
console.log('wrote', path.relative(ROOT, OUT_JS), (js.length / 1024).toFixed(0) + ' KB');

// ---------------------------------------------------------------------------
// Write import/mallparking/layout.json (summary for POI placement)
// ---------------------------------------------------------------------------
// sample spawn candidates: spread across the map per level band
function pickSpread(list, max, minDist) {
  const out = [];
  const shuffled = list.slice().sort(() => Math.random() - 0.5);
  for (const p of shuffled) {
    if (out.length >= max) break;
    if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= minDist || Math.abs(q[2] - p[2]) > 0.8)) out.push(p);
  }
  return out;
}
const summary = {
  mapId: 'gmmallparking',
  generatedBy: 'tools/mallparking/layout.mjs',
  scale: SCALE,
  size: SIZE,
  bounds: { minX: +allMin[0].toFixed(2), maxX: +allMax[0].toFixed(2), minZ: +allMin[2].toFixed(2), maxZ: +allMax[2].toFixed(2), minY: +allMin[1].toFixed(2), maxY: +allMax[1].toFixed(2) },
  levels: { lower: +(-6.55 * K).toFixed(2), main: 0, upperMall: +(6.45 * K).toFixed(2), upperDeck: +(8.05 * K).toFixed(2) },
  heightHistogram: [...hHist.entries()].sort((a, b) => a[0] - b[0]).map(([y, n]) => ({ y, cells: n })),
  ramps: rampsOut,
  collision: { wallBoxes: wallOut.boxes.length, propBoxes: propBoxes.length, outerBoxes: 4, wallSignatures: wallOut.sigs, total: fmtBoxes.length, carvedDoors },
  disconnected: navDropped,
  floorGrid: { gx0: GX0, gz0: GZ0, gnx: GNX, gnz: GNZ, cell: GC, cells: grid.size, stepUp: STEP_UP },
  spawnCandidates: pickSpread(spawnCandidates, 900, 3),
  spawnCandidateCount: spawnCandidates.length,
  note: `Coordinates are final game metres (model x ${SCALE}): main floor y=0, upper mall floor ~${(6.45 * K).toFixed(2)}, upper parking deck ~${(8.05 * K).toFixed(2)}, lower floor ~${(-6.55 * K).toFixed(2)}. Use src/maps/gmmallparkingCollision.js floorAt(x,z,yRef) / floorLevelsAt(x,z) and solidBoxes {x1,z1,x2,z2,y1,y2} for all POI placement.`,
};
fs.writeFileSync(OUT_JSON, JSON.stringify(summary));
console.log('wrote', path.relative(ROOT, OUT_JSON), (fs.statSync(OUT_JSON).size / 1024).toFixed(0) + ' KB');
