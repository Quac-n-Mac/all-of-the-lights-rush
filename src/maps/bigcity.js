// BIG CITY — a 336 x 336 m Manhattan-style night-time downtown (gm_bigcity scale).
// Five by five city blocks (52 m wide) split by six avenues (13 m) and six streets (11 m), plus a
// 12 m ring road around the outside. 24 blocks are packed with ~120 tall buildings (24 m to 170 m
// skyscrapers, glass / concrete / brick), one block is CENTRAL PARK. Every building is solid.
// Coordinates: x = east, z = south.

const SIZE = 336;
const H = SIZE / 2;             // 168
const OUTER_H = 26;
const RING = 12;                // outer perimeter road
const INR = H - RING;           // 156 — inner street grid extent
const COLS = 5, ROWS = 5;
const AW = 13, SW = 11;         // avenue (north-south) and street (east-west) widths
const BW = (INR * 2 - (COLS - 1) * AW) / COLS; // 52
const BH = (INR * 2 - (ROWS - 1) * SW) / ROWS; // 53.6
const WALK_W = 3.4;             // sidewalk ring around each block
const PARK_INDEX = 2 * COLS + 2; // block (col 2, row 2) = CENTRAL PARK

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------
// Street grid
// ---------------------------------------------------------------------------
const blocks = [];
for (let j = 0; j < ROWS; j++) {
  for (let i = 0; i < COLS; i++) {
    const x1 = -INR + i * (BW + AW), x2 = x1 + BW;
    const z1 = -INR + j * (BH + SW), z2 = z1 + BH;
    blocks.push({ i, j, x1: r2(x1), x2: r2(x2), z1: r2(z1), z2: r2(z2) });
  }
}

// Roads: outer ring + the gaps between blocks. roadsX run north-south, roadsZ run east-west.
const roadsX = [[-H, -INR]];
for (let i = 0; i < COLS - 1; i++) roadsX.push([r2(blocks[i].x2), r2(blocks[i + 1].x1)]);
roadsX.push([INR, H]);
const roadsZ = [[-H, -INR]];
for (let j = 0; j < ROWS - 1; j++) roadsZ.push([r2(blocks[j * COLS].z2), r2(blocks[(j + 1) * COLS].z1)]);
roadsZ.push([INR, H]);

const corridor = [];
for (const [x1, x2] of roadsX) corridor.push({ x1, x2, z1: -H, z2: H });
for (const [z1, z2] of roadsZ) corridor.push({ x1: -H, x2: H, z1, z2 });

const roadXCenter = roadsX.map(([a, b]) => (a + b) / 2);
const roadZCenter = roadsZ.map(([a, b]) => (a + b) / 2);
const nearRoad = (v, strips, pad) => strips.some(([a, b]) => v > a - pad && v < b + pad);

// ---------------------------------------------------------------------------
// Districts (one room per block)
// ---------------------------------------------------------------------------
const DISTRICT_NAMES = [
  'HARLEM', 'MORNINGSIDE HEIGHTS', 'UPPER WEST SIDE', 'UPPER EAST SIDE', 'EAST HARLEM',
  "HELL'S KITCHEN", 'THEATER DISTRICT', 'MIDTOWN', 'MURRAY HILL', 'TURTLE BAY',
  'CHELSEA', 'GARMENT DISTRICT', 'CENTRAL PARK', 'TIMES SQUARE', 'KIPS BAY',
  'WEST VILLAGE', 'GREENWICH VILLAGE', 'FLATIRON', 'GRAMERCY', 'EAST VILLAGE',
  'TRIBECA', 'SOHO', 'LITTLE ITALY', 'CHINATOWN', 'FINANCIAL DISTRICT',
];
const DISTRICT_ACCENTS = ['#ffd24a', '#63c9ff', '#ff8f6b', '#7bf0b0', '#b48cff', '#ff6b8a'];

const rooms = blocks.map((b, k) => ({
  id: 'd' + (b.j * COLS + b.i),
  name: DISTRICT_NAMES[k],
  x1: b.x1, x2: b.x2, z1: b.z1, z2: b.z2,
  floor: k === PARK_INDEX ? 'plaza' : 'concrete',
  tag: 'C' + (k + 1),
  accent: DISTRICT_ACCENTS[k % DISTRICT_ACCENTS.length],
  fill: k === PARK_INDEX ? '#14281c' : ['#1c222b', '#232028', '#1a2630', '#272118'][k % 4],
}));
const roomOfBlock = (k) => rooms[k].id;

// ---------------------------------------------------------------------------
// Buildings — ~5 towers per block, generated deterministically
// ---------------------------------------------------------------------------
const buildings = [];
const solidBoxes = [];
const wallDefs = [];
const signs = [];
const rnd = rng(0xB16C17);

const SIGN_NAMES = [
  'LIBERTY ONE', 'HUDSON TOWER', 'MIDTOWN SPIRE', 'PARK AVENUE BANK', 'METRO NEWS',
  'GRAND HOTEL', 'BROADWAY THEATRE', 'CITY HALL', 'THE OBSERVATORY', 'ATLAS BANK',
  'TIMES TOWER', 'ROCKWELL CENTER', 'COLUMBUS HOUSE', 'MADISON SQUARE', 'HARBOR POINT',
  'EMPIRE PLAZA', 'MERCURY BUILDING', 'THE STANLEY', 'REGENT HOTEL', 'HELIX TOWER',
  'SUMMIT ONE', 'UNITED PRESS', 'ORION TOWER', 'BEACON HOUSE', 'CENTRAL BANK',
  'THE EXCHANGE', 'SOVEREIGN TOWER', 'HERALD SQUARE',
];
let signCursor = 0;

for (let k = 0; k < blocks.length; k++) {
  if (k === PARK_INDEX) continue;
  const b = blocks[k];
  const cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
  const centrality = 1 - Math.min(1, Math.hypot(cx, cz) / 150); // 1 = centre, 0 = edge
  const bx1 = b.x1 + WALK_W, bx2 = b.x2 - WALK_W, bz1 = b.z1 + WALK_W, bz2 = b.z2 - WALK_W;
  const nx = 2;
  const nz = rnd() < 0.45 ? 3 : 2;
  const gap = 1.9;
  const lotW = (bx2 - bx1 - gap * (nx - 1)) / nx;
  const lotD = (bz2 - bz1 - gap * (nz - 1)) / nz;
  for (let lz = 0; lz < nz; lz++) {
    for (let lx = 0; lx < nx; lx++) {
      if (rnd() < 0.045) continue; // a few pocket plazas / gaps between towers
      const lx1 = bx1 + lx * (lotW + gap), lx2 = lx1 + lotW;
      const lz1 = bz1 + lz * (lotD + gap), lz2 = lz1 + lotD;
      const mW = 0.7 + rnd() * 0.9, mE = 0.7 + rnd() * 0.9, mN = 0.7 + rnd() * 0.9, mS = 0.7 + rnd() * 0.9;
      const x1 = lx1 + mW, x2 = lx2 - mE, z1 = lz1 + mN, z2 = lz2 - mS;
      const tower = rnd() < 0.2 + centrality * 0.42;
      let h = tower
        ? 80 + rnd() * 56 + centrality * 32
        : 25 + rnd() * 28 + centrality * 24;
      h = Math.min(172, h);
      let style;
      const sr = rnd();
      if (h > 96) style = sr < 0.64 ? 'glass' : 'concrete';
      else style = sr < 0.36 ? 'glass' : sr < 0.68 ? 'brick' : 'concrete';
      const bld = { x1: r2(x1), z1: r2(z1), x2: r2(x2), z2: r2(z2), h: r2(h), style };
      if (h > 62) bld.tier = { inset: r2(2.0 + rnd() * 1.9), dh: r2(h * (0.1 + rnd() * 0.16)) };
      if (h > 112) bld.spire = r2(11 + rnd() * 16);
      // Landmark sign on a street-facing side.
      const face = lx === 0 ? 'w' : lx === nx - 1 ? 'e' : lz === 0 ? 'n' : 's';
      if (h > 70 && signCursor < SIGN_NAMES.length && rnd() < 0.82) {
        const w = Math.min(10.5, Math.max(6.5, (face === 'w' || face === 'e' ? z2 - z1 : x2 - x1) * 0.52));
        bld.name = SIGN_NAMES[signCursor++];
        bld.sign = { face, y: r2(Math.min(h * 0.6, 54) + 4), w: r2(w) };
        const accent = DISTRICT_ACCENTS[(k + signCursor) % DISTRICT_ACCENTS.length];
        const scx = (bld.x1 + bld.x2) / 2, scz = (bld.z1 + bld.z2) / 2;
        const off = 0.06;
        if (face === 'w') signs.push({ title: bld.name, sub: DISTRICT_NAMES[k] + ' // BIG CITY', accent, x: bld.x1 - off, y: bld.sign.y, z: scz, ry: -Math.PI / 2, w: bld.sign.w });
        else if (face === 'e') signs.push({ title: bld.name, sub: DISTRICT_NAMES[k] + ' // BIG CITY', accent, x: bld.x2 + off, y: bld.sign.y, z: scz, ry: Math.PI / 2, w: bld.sign.w });
        else if (face === 'n') signs.push({ title: bld.name, sub: DISTRICT_NAMES[k] + ' // BIG CITY', accent, x: scx, y: bld.sign.y, z: bld.z1 - off, ry: Math.PI, w: bld.sign.w });
        else signs.push({ title: bld.name, sub: DISTRICT_NAMES[k] + ' // BIG CITY', accent, x: scx, y: bld.sign.y, z: bld.z2 + off, ry: 0, w: bld.sign.w });
      }
      buildings.push(bld);
      solidBoxes.push({ x1: bld.x1, z1: bld.z1, x2: bld.x2, z2: bld.z2 });
      wallDefs.push(
        { axis: 'x', at: bld.z1, from: bld.x1, to: bld.x2, t: 0.5, h: bld.h },
        { axis: 'x', at: bld.z2, from: bld.x1, to: bld.x2, t: 0.5, h: bld.h },
        { axis: 'z', at: bld.x1, from: bld.z1, to: bld.z2, t: 0.5, h: bld.h },
        { axis: 'z', at: bld.x2, from: bld.z1, to: bld.z2, t: 0.5, h: bld.h },
      );
    }
  }
}

// CENTRAL PARK at the heart of the city: a solid fountain and a brick park pavilion
// (gives the park room its own wall to hold a locker, like every other block).
const FOUNTAIN = { x1: -2, z1: -2, x2: 2, z2: 2 };
solidBoxes.push({ ...FOUNTAIN });
const PAVILION = { x1: 11.5, z1: 12.5, x2: 18.5, z2: 17, h: 15.5, style: 'concrete', tier: { inset: 1.1, dh: 4.6 } };
{
  const bld = PAVILION;
  buildings.push(bld);
  solidBoxes.push({ x1: bld.x1, z1: bld.z1, x2: bld.x2, z2: bld.z2 });
  wallDefs.push(
    { axis: 'x', at: bld.z1, from: bld.x1, to: bld.x2, t: 0.5, h: bld.h },
    { axis: 'x', at: bld.z2, from: bld.x1, to: bld.x2, t: 0.5, h: bld.h },
    { axis: 'z', at: bld.x1, from: bld.z1, to: bld.z2, t: 0.5, h: bld.h },
    { axis: 'z', at: bld.x2, from: bld.z1, to: bld.z2, t: 0.5, h: bld.h },
  );
}

// Tall perimeter facades closing the horizon at the edge of the ring road.
const P = H - 0.5;
wallDefs.push(
  { axis: 'x', at: -P, from: -H, to: H, t: 1.0, h: OUTER_H, outer: true },
  { axis: 'x', at: P, from: -H, to: H, t: 1.0, h: OUTER_H, outer: true },
  { axis: 'z', at: -P, from: -H, to: H, t: 1.0, h: OUTER_H, outer: true },
  { axis: 'z', at: P, from: -H, to: H, t: 1.0, h: OUTER_H, outer: true },
);

// ---------------------------------------------------------------------------
// Lockers: backed against a block-edge building on the sidewalk ring
// ---------------------------------------------------------------------------
// Along-face coordinates are snapped to x.3 (mod 1): the cell in front of the locker
// (front = +0.95 m) then sits clearly in front of the locker body and stays walkable.
function snapAlong(v, lo, hi) {
  const base = Math.round(v - 0.3) + 0.3;
  return r2(Math.min(hi, Math.max(lo, base)));
}
const lockers = [];
{
  const faces = ['w', 'e', 'n', 's'];
  // CENTRAL PARK: locker on the north wall of the park pavilion.
  lockers.push({ room: roomOfBlock(PARK_INDEX), x: snapAlong((PAVILION.x1 + PAVILION.x2) / 2, PAVILION.x1 + 1.5, PAVILION.x2 - 1.5), z: r2(PAVILION.z1 - 0.38), f: [0, -1] });
  for (let k = 0; k < blocks.length; k++) {
    if (k === PARK_INDEX) continue;
    const b = blocks[k];
    const face = faces[k % 4];
    const inBlock = buildings.filter((q) => q.x1 >= b.x1 && q.x2 <= b.x2 && q.z1 >= b.z1 && q.z2 <= b.z2);
    if (!inBlock.length) continue;
    let best = null;
    if (face === 'w') best = inBlock.reduce((a, q) => (q.x1 < a.x1 ? q : a));
    else if (face === 'e') best = inBlock.reduce((a, q) => (q.x2 > a.x2 ? q : a));
    else if (face === 'n') best = inBlock.reduce((a, q) => (q.z1 < a.z1 ? q : a));
    else best = inBlock.reduce((a, q) => (q.z2 > a.z2 ? q : a));
    const room = roomOfBlock(k);
    let l;
    if (face === 'w') l = { room, x: r2(best.x1 - 0.38), z: snapAlong((best.z1 + best.z2) / 2, best.z1 + 1.5, best.z2 - 1.5), f: [-1, 0] };
    else if (face === 'e') l = { room, x: r2(best.x2 + 0.38), z: snapAlong((best.z1 + best.z2) / 2, best.z1 + 1.5, best.z2 - 1.5), f: [1, 0] };
    else if (face === 'n') l = { room, x: snapAlong((best.x1 + best.x2) / 2, best.x1 + 1.5, best.x2 - 1.5), z: r2(best.z1 - 0.38), f: [0, -1] };
    else l = { room, x: snapAlong((best.x1 + best.x2) / 2, best.x1 + 1.5, best.x2 - 1.5), z: r2(best.z2 + 0.38), f: [0, 1] };
    lockers.push(l);
  }
}

// ---------------------------------------------------------------------------
// Furniture: traffic (yellow cabs!), roadworks, and CENTRAL PARK
// ---------------------------------------------------------------------------
const furniture = [];
const fRnd = rng(0xC17A);
function furnitureBox(f) {
  const ca = Math.abs(Math.cos(f.ry || 0)), sa = Math.abs(Math.sin(f.ry || 0));
  const hw = (f.w * ca + f.d * sa) / 2, hd = (f.w * sa + f.d * ca) / 2;
  return { x1: f.x - hw, z1: f.z - hd, x2: f.x + hw, z2: f.z + hd };
}
function spotFree(x, z, w, d, pad = 0.7, ry = 0) {
  const box = furnitureBox({ x, z, w, d, ry });
  const grown = { x1: box.x1 - pad, z1: box.z1 - pad, x2: box.x2 + pad, z2: box.z2 + pad };
  for (const f of furniture) {
    if (f.noBlock) continue;
    const o = furnitureBox(f);
    if (grown.x1 < o.x2 && grown.x2 > o.x1 && grown.z1 < o.z2 && grown.z2 > o.z1) return false;
  }
  for (const l of lockers) {
    const lx1 = l.x - 0.7, lx2 = l.x + 0.7, lz1 = l.z - 0.7, lz2 = l.z + 0.7;
    if (grown.x1 < lx2 && grown.x2 > lx1 && grown.z1 < lz2 && grown.z2 > lz1) return false;
  }
  for (const b of buildings) {
    if (grown.x1 < b.x2 && grown.x2 > b.x1 && grown.z1 < b.z2 && grown.z2 > b.z1) return false;
  }
  return Math.abs(x) + w / 2 + d / 2 <= H - 1.5 && Math.abs(z) + w / 2 + d / 2 <= H - 1.5;
}

// Construction corners first (they are obstacles the cars must avoid).
for (const [rx, rz] of [[roadXCenter[1], -126], [roadXCenter[4], 126], [roadXCenter[1], 126]]) {
  const x = rx + 4.2;
  if (spotFree(x, rz, 0.6, 2.6, 0.4)) furniture.push({ t: 'barrier', x: r2(x), z: r2(rz), w: 0.6, d: 2.6, ry: 0 });
  for (const dz of [-2.1, 2.1]) if (spotFree(x - 0.5, rz + dz, 0.45, 0.45, 0.2)) furniture.push({ t: 'cone', x: r2(x - 0.5), z: r2(rz + dz), w: 0.45, d: 0.45, collide: false, noBlock: true });
}
// Shipping containers parked on the ring road.
for (const [x, z] of [[-161.4, -44], [161.4, 44], [-30, -161.4]]) {
  if (spotFree(x, z, 2.4, 5.2, 0.5)) furniture.push({ t: 'container', x, z, w: 2.4, d: 5.2, ry: 0, color: 0x9a4a2a });
}

// Parked cars + yellow cabs along every road.
const CAR_COLORS = [0xf2c21b, 0xf2c21b, 0xf2c21b, 0xf2c21b, 0x9c2f2a, 0x304a6e, 0x6e6e72, 0x2f6e4e, 0x8a6a2a, 0x5a5a66, 0x2a2f3a, 0xdfe1e4, 0x1b1d22];
let carCount = 0;
let colorCursor = 0;
function addCar(x, z, ry) {
  if (carCount >= 62) return;
  if (ry === 0 && nearRoad(z, roadsZ, 8.5)) return;      // keep intersections clear
  if (ry !== 0 && nearRoad(x, roadsX, 8.5)) return;
  if (Math.abs(x) > INR - 5 && ry === 0) return;         // no cars in the outer ring
  if (Math.abs(z) > INR - 5 && ry !== 0) return;
  if (!spotFree(x, z, 2.05, 4.6, 0.7, ry)) return;
  const color = CAR_COLORS[colorCursor++ % CAR_COLORS.length];
  furniture.push({ t: 'car', x: r2(x), z: r2(z), w: 2.05, d: 4.6, ry, color });
  carCount++;
}
for (let vi = 0; vi < roadsX.length; vi++) {
  const [x1, x2] = roadsX[vi];
  if (x2 - x1 > 13) continue; // skip the 12 m ring, keep its inner lane for running
  for (let z = -INR + 7; z < INR - 6; z += 9.5 + fRnd() * 4.5) {
    if (fRnd() > 0.6) continue;
    const side = fRnd() < 0.5 ? 0 : 1;
    addCar(side ? x2 - 1.3 : x1 + 1.3, z, 0);
  }
}
for (let hi = 0; hi < roadsZ.length; hi++) {
  const [z1, z2] = roadsZ[hi];
  if (z2 - z1 > 11) continue;
  for (let x = -INR + 7; x < INR - 6; x += 10.5 + fRnd() * 5) {
    if (fRnd() > 0.55) continue;
    const side = fRnd() < 0.5 ? 0 : 1;
    addCar(x, side ? z2 - 1.3 : z1 + 1.3, Math.PI / 2);
  }
}

// CENTRAL PARK: fountain, benches, planters, bins, a few crates.
{
  const room = roomOfBlock(PARK_INDEX);
  furniture.push({ t: 'fountain', x: 0, z: 0, w: 4, d: 4, collide: false, noBlock: true, room });
  const benchSpots = [[-6.4, 0, Math.PI / 2], [6.4, 0, -Math.PI / 2], [0, -6.4, 0], [0, 6.4, Math.PI], [-7, -7, Math.PI / 4], [7, 7, -Math.PI * 0.75]];
  for (const [x, z, ry] of benchSpots) if (spotFree(x, z, 2.2, 0.8, 0.4, ry)) furniture.push({ t: 'bench', x, z, w: 2.2, d: 0.8, ry, room });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 11.5, z = sz * 12.5;
    if (spotFree(x, z, 1.3, 1.3, 0.4)) furniture.push({ t: 'planter', x, z, w: 1.3, d: 1.3, ry: 0, room });
  }
  for (const [x, z] of [[-15, 0], [15, 0], [0, -16], [0, 16], [-14, -15], [-14, 15]]) {
    if (spotFree(x, z, 0.7, 0.7, 0.4)) furniture.push({ t: 'trashCan', x, z, w: 0.7, d: 0.7, ry: 0, room });
  }
  for (const [x, z] of [[-17.5, 17.5], [17.5, -17.5]]) {
    if (spotFree(x, z, 1.8, 1.6, 0.4)) furniture.push({ t: 'crateStack', x, z, w: 1.8, d: 1.6, ry: 0, room });
  }
}

// ---------------------------------------------------------------------------
// Points of interest
// ---------------------------------------------------------------------------
const spawnPoints = [];
for (const x of roadXCenter) for (const z of roadZCenter) spawnPoints.push({ x: r2(x), z: r2(z) });
for (const [x, z] of [[-10, 0], [10, 0], [0, -10], [0, 10]]) spawnPoints.push({ x, z });

const nextbotSpawns = [
  [0, 0], [5, 0], [0, 5], [5, 5],
  [2, 0], [3, 0], [0, 2], [5, 2], [2, 5], [3, 5], [0, 3], [5, 3],
].map(([ix, iz]) => ({ x: r2(roadXCenter[ix]), z: r2(roadZCenter[iz]) }));

const blockRowCenterZ = (j) => (blocks[j * COLS].z1 + blocks[j * COLS].z2) / 2;
const blockColCenterX = (i) => (blocks[i].x1 + blocks[i].x2) / 2;
const powerupSpots = [];
for (const [x, z] of [[-10.5, -10.5], [10.5, -10.5], [-10.5, 10.5], [10.5, 10.5], [-13, 0], [13, 0], [0, -13], [0, 13]]) powerupSpots.push({ x, z });
for (const ix of [1, 2, 3, 4]) for (const j of [1, 3]) powerupSpots.push({ x: r2(roadXCenter[ix]), z: r2(blockRowCenterZ(j)) });
for (const iz of [1, 2, 3, 4]) for (const i of [1, 3]) powerupSpots.push({ x: r2(blockColCenterX(i)), z: r2(roadZCenter[iz]) });

const bigCity = {
  id: 'bigcity',
  name: 'BIG CITY',
  shortName: 'BIG CITY',
  tagline: 'OPEN WORLD · MANHATTAN AFTER DARK',
  subtitle: 'INSPIRED BY GM_BIGCITY',
  blurb: `A ${SIZE}-metre Manhattan-style grid: ${buildings.length} skyscrapers and towers up to 170 m, six avenues, six streets, a ring road and CENTRAL PARK. Buildings are solid; the streets are wide open and the Nextbots hunt you across the whole city.`,
  theme: 'bigcity',
  accent: '#ffd24a',
  category: 'featured',
  navmap: false,
  proceduralPOI: false,
  featured: 'bigcity',
  size: SIZE,
  corridorFloor: 'asphalt',
  palette: {
    bgTop: '#081226', bgBottom: '#22314e', corridor: '#3a3f46', hatchLine: '#ffd24a',
    wall: '#8a8f99', wallOuter: '#59606b', wallHighlight: '#ffe6ad', label: '#f2ead9',
    locker: '#8a98a6', accent: '#ffd24a',
  },
  rooms,
  corridor,
  wallDefs,
  solidBoxes,
  signs,
  hangingSigns: [],
  lockers,
  furniture,
  spawnPoints,
  nextbotSpawns,
  powerupSpots,
  // Data used by the bespoke big city scene builder (src/bigCity.js).
  city: {
    size: SIZE, outerH: OUTER_H, ring: RING, blocks, roadsX, roadsZ, buildings,
    fountain: FOUNTAIN, parkIndex: PARK_INDEX, walkW: WALK_W, carCount,
  },
  decor: null,
};

export default bigCity;
