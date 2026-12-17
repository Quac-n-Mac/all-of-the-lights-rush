// Big open-space maps: MUNCI WOODS (flat forest, fast ice-sliding ANGRY MUNCI), GREAT PLAINS and
// SALT FLATS. All three are 384 x 384 m flat arenas with only sparse obstacles, so the whole field
// is one long sightline and a clean bhop / weave playground.
//
// Geometry data (props + solidBoxes) is generated deterministically here; src/openEnv.js draws the
// instanced scenery from map.open.

const SIZE = 384;
const HALF = SIZE / 2;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const r2 = (v) => Math.round(v * 100) / 100;

function makeRooms(names, floor, accent, fill) {
  const xs = [[-192, -64], [-64, 64], [64, 192]];
  const zs = [[-192, -64], [-64, 64], [64, 192]];
  const rooms = [];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      rooms.push({
        id: names[j * 3 + i].toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: names[j * 3 + i],
        x1: xs[i][0], x2: xs[i][1], z1: zs[j][0], z2: zs[j][1],
        floor, tag: `O${j * 3 + i + 1}`, accent, fill,
      });
    }
  }
  return rooms;
}
const roomAt = (rooms, x, z) => rooms.find((r) => x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) || rooms[0];

function makeOpenMap(cfg) {
  const rand = rng(cfg.seed);
  const rooms = makeRooms(cfg.roomNames, cfg.floor, cfg.accent, cfg.fill);
  const corridor = [{ x1: -HALF, x2: HALF, z1: -HALF, z2: HALF }];
  const lockers = cfg.lockerSpots.map(([x, z, f]) => ({
    room: roomAt(rooms, x, z).id, x, z, f,
  }));
  const props = [];
  const solidBoxes = [];
  // Each standalone locker leans on a low rock / stump backing: it gives the locker a real wall
  // collider behind it (validation + hiding) and reads naturally in the open landscape.
  for (const l of lockers) {
    const bx = r2(l.x - l.f[0] * 0.40), bz = r2(l.z - l.f[1] * 0.40);
    if (l.f[0] !== 0) {
      const x1 = l.f[0] > 0 ? bx - 0.4 : bx, x2 = l.f[0] > 0 ? bx : bx + 0.4;
      solidBoxes.push({ x1: r2(x1), z1: r2(l.z - 0.65), x2: r2(x2), z2: r2(l.z + 0.65), y1: 0, y2: 2.4, kind: 'wall' });
    } else {
      const z1 = l.f[1] > 0 ? bz - 0.4 : bz, z2 = l.f[1] > 0 ? bz : bz + 0.4;
      solidBoxes.push({ x1: r2(l.x - 0.65), z1: r2(z1), x2: r2(l.x + 0.65), z2: r2(z2), y1: 0, y2: 2.4, kind: 'wall' });
    }
    props.push({ t: 'rock', x: r2(l.x - l.f[0] * 1.75), z: r2(l.z - l.f[1] * 1.75), s: 0.75, ry: 0.4 });
  }
  const nearLocker = (x, z, pad = 5.5) => lockers.some((l) => Math.hypot(x - l.x, z - l.z) < pad || Math.hypot(x - l.x - l.f[0] * 1.75, z - l.z - l.f[1] * 1.75) < pad);
  const nearAny = (x, z, d) => props.some((p) => !p.ring && Math.hypot(p.x - x, p.z - z) < d);
  const addProp = (t, x, z, s, opt = {}) => {
    const ry = opt.ry != null ? opt.ry : rand() * Math.PI * 2;
    const entry = { t, x: r2(x), z: r2(z), s: r2(s), ry: r2(ry) };
    if (opt.ring) entry.ring = true;
    props.push(entry);
    if (!opt.noCollide && opt.half) {
      solidBoxes.push({ x1: r2(x - opt.half), z1: r2(z - opt.half), x2: r2(x + opt.half), z2: r2(z + opt.half), kind: 'prop' });
    }
  };

  // Perimeter scenery ring (visual only): hides the arena edge without narrowing the play space.
  const ringStep = cfg.ring.step;
  const ringInset = HALF - cfg.ring.inset;
  for (let v = -ringInset + 4; v <= ringInset - 4; v += ringStep) {
    for (const side of [-1, 1]) {
      addProp(cfg.ring.type, v + (rand() - 0.5) * 2.2, side * (ringInset + (rand() - 0.5) * 2.5), cfg.ring.s * (0.8 + rand() * 0.45), { ring: true, noCollide: true });
      addProp(cfg.ring.type, side * (ringInset + (rand() - 0.5) * 2.5), v + (rand() - 0.5) * 2.2, cfg.ring.s * (0.8 + rand() * 0.45), { ring: true, noCollide: true });
    }
  }

  // Sparse interior obstacles (spread out, never near lockers or the centre spawn clearing).
  for (const spec of cfg.scatter) {
    let placed = 0;
    for (let tries = 0; tries < spec.count * 60 && placed < spec.count; tries++) {
      const x = (rand() * 2 - 1) * (HALF - 18);
      const z = (rand() * 2 - 1) * (HALF - 18);
      if (Math.hypot(x, z) < 11) continue;
      if (nearLocker(x, z, 6.5) || nearAny(x, z, spec.minDist)) continue;
      const s = spec.sMin + rand() * (spec.sMax - spec.sMin);
      const half = spec.halfBase ? (spec.halfBase * s) : 0;
      addProp(spec.type, x, z, s, { half });
      placed++;
    }
  }

  const signs = [
    { title: cfg.signTitle, sub: cfg.signSub, accent: cfg.accent, x: 0, y: 5.2, z: 0, ry: 0, w: 7.2 },
    { title: cfg.signTitle, sub: cfg.signSub, accent: cfg.accent, x: cfg.signSpots[0].x, y: 4.6, z: cfg.signSpots[0].z, ry: cfg.signSpots[0].ry, w: 6.0 },
    { title: cfg.signTitle, sub: cfg.signSub, accent: cfg.accent, x: cfg.signSpots[1].x, y: 4.6, z: cfg.signSpots[1].z, ry: cfg.signSpots[1].ry, w: 6.0 },
  ];

  return {
    id: cfg.id,
    name: cfg.name,
    shortName: cfg.shortName,
    tagline: cfg.tagline,
    subtitle: cfg.subtitle,
    blurb: cfg.blurb,
    theme: cfg.id,
    accent: cfg.accent,
    category: 'featured',
    navmap: false,
    proceduralPOI: true,
    featured: cfg.id,
    size: SIZE,
    corridorFloor: cfg.floor,
    palette: cfg.palette,
    rooms,
    corridor,
    wallDefs: [],
    solidBoxes,
    lockers,
    signs,
    hangingSigns: [],
    furniture: [],
    nextbotIce: !!cfg.nextbotIce,
    nextbotRoster: cfg.nextbotRoster || null,
    open: {
      kind: cfg.kind,
      floor: cfg.floor,
      ground: cfg.ground,
      groundPatches: cfg.groundPatches,
      sky: cfg.sky,
      fog: cfg.fog,
      props,
    },
    decor: null,
  };
}

export const munciForest = makeOpenMap({
  id: 'munciforest',
  name: 'MUNCI WOODS',
  shortName: 'MUNCI WOODS',
  tagline: 'HUGE FLAT FOREST · ICE ANGRY MUNCI',
  subtitle: 'RUN. WEAVE. WATCH THEM SLIDE PAST.',
  blurb: 'A huge flat 384 m pine forest with wide open lanes between the trees. Every Nextbot here is ANGRY MUNCI: faster than normal and sliding like it is on ice, so when you weave it cannot turn in time and zooms straight past you. No clutter, no rooms, just one endless chase.',
  accent: '#b8e05a',
  floor: 'grass',
  seed: 0x4d554e43,
  roomNames: ['NORTH RIDGE', 'NORTH PINES', 'NORTHEAST TRACK', 'WEST TIMBER', 'CENTRE CLEARING', 'EAST TIMBER', 'SOUTHWEST TRACK', 'SOUTH PINES', 'SOUTH RIDGE'],
  fill: '#17261a',
  signTitle: 'MUNCI WOODS',
  signSub: 'ICE CHASE · 384 M OPEN FOREST',
  signSpots: [{ x: -70, z: 70, ry: Math.PI * 0.25 }, { x: 70, z: -70, ry: -Math.PI * 0.25 }],
  lockerSpots: [
    [-150, -150, [1, 0]], [150, -150, [-1, 0]], [-150, 150, [1, 0]], [150, 150, [-1, 0]],
    [0, -160, [0, 1]], [0, 160, [0, -1]], [-165, 0, [1, 0]], [165, 0, [-1, 0]], [-30, -30, [1, 0]],
  ],
  palette: {
    bgTop: '#173a56', bgBottom: '#9fc37a', corridor: '#3d5a35', hatchLine: '#c8e66b',
    wall: '#6f5a41', wallOuter: '#5c4a35', wallHighlight: '#f2e3bc', label: '#f1ecd9',
    locker: '#7e8c6a', accent: '#b8e05a', signDark: '#101a12', signAccent: '#b8e05a',
    lockerColors: [0x6a7a58, 0x8a7550, 0x4f6650, 0x7a6a4a, 0x5d7050, 0x88725a, 0x62775c, 0x6e664e],
  },
  ground: '#35482c',
  groundPatches: ['#3d5230', '#2f4228', '#473e2b', '#405834'],
  sky: { top: '#1f4f78', mid: '#77a8c9', horizon: '#c7dcb6', bottom: '#a8c592' },
  fog: { color: '#a9c39b', near: 105, far: 360 },
  ring: { type: 'tree', step: 4.4, inset: 4.5, s: 1.15 },
  scatter: [
    { type: 'tree', count: 370, minDist: 8.6, sMin: 0.82, sMax: 1.38, halfBase: 0.4 },
    { type: 'rock', count: 26, minDist: 7.5, sMin: 0.8, sMax: 1.7, halfBase: 0.55 },
  ],
  nextbotIce: true,
  nextbotRoster: ['munci'],
});

export const greatPlains = makeOpenMap({
  id: 'greatplains',
  name: 'GREAT PLAINS',
  shortName: 'PLAINS',
  tagline: 'HUGE OPEN GRASSLAND · SPARSE HAY BALES',
  subtitle: 'ONE WIDE FIELD · LONG BHOP LINES',
  blurb: 'A giant flat 384 m daylight grassland with only scattered hay bales, rocks and a handful of lone trees. Almost nothing blocks a straight line, so it is a pure speed and bhop arena with plenty of room to dodge a whole pack of Nextbots.',
  accent: '#e9b949',
  floor: 'grass',
  seed: 0x504c4149,
  roomNames: ['FAR NORTH', 'NORTH MEADOW', 'NORTHEAST FIELD', 'WEST PASTURE', 'HOME STRAIGHT', 'EAST PASTURE', 'SOUTHWEST FIELD', 'SOUTH MEADOW', 'FAR SOUTH'],
  fill: '#1f2a15',
  signTitle: 'GREAT PLAINS',
  signSub: 'OPEN FIELD · 384 M',
  signSpots: [{ x: -80, z: 80, ry: Math.PI * 0.25 }, { x: 80, z: -80, ry: -Math.PI * 0.25 }],
  lockerSpots: [
    [-150, -150, [1, 0]], [150, -150, [-1, 0]], [-150, 150, [1, 0]], [150, 150, [-1, 0]],
    [0, -160, [0, 1]], [0, 160, [0, -1]], [-165, 0, [1, 0]], [165, 0, [-1, 0]], [-30, -30, [1, 0]],
  ],
  palette: {
    bgTop: '#2d6ab3', bgBottom: '#d8e7b8', corridor: '#6b9145', hatchLine: '#f0c64f',
    wall: '#9a8a62', wallOuter: '#7d6f4e', wallHighlight: '#fff0c6', label: '#f6f1df',
    locker: '#8c9a7c', accent: '#e9b949', signDark: '#1a170d', signAccent: '#f0c64f',
    lockerColors: [0x7e8e68, 0x9a8358, 0x5f7858, 0x8b7a54, 0x6b7f58, 0x967f5c, 0x72845c, 0x7d7354],
  },
  ground: '#6f9443',
  groundPatches: ['#7da24c', '#63883b', '#8a8b45', '#5d8137'],
  sky: { top: '#2a66ad', mid: '#7db3e4', horizon: '#dbe8c4', bottom: '#c9dcae' },
  fog: { color: '#cfe0bd', near: 150, far: 430 },
  ring: { type: 'shrub', step: 5.2, inset: 4.0, s: 1.15 },
  scatter: [
    { type: 'tree', count: 52, minDist: 20, sMin: 0.9, sMax: 1.35, halfBase: 0.4 },
    { type: 'hay', count: 46, minDist: 13, sMin: 0.9, sMax: 1.25, halfBase: 0.82 },
    { type: 'rock', count: 20, minDist: 13, sMin: 0.8, sMax: 1.6, halfBase: 0.55 },
  ],
});

export const saltFlats = makeOpenMap({
  id: 'saltflats',
  name: 'SALT FLATS',
  shortName: 'SALT FLATS',
  tagline: 'HUGE OPEN SALT DESERT · SPARSE ROCK SPIRES',
  subtitle: 'FLAT WHITE HORIZON · NOTHING TO HIDE BEHIND',
  blurb: 'A huge flat 384 m salt-flat desert under a hard sun. Sparse rock spires and cacti dot the pan, leaving giant open runs where speed is everything and a bhop chain can carry you across the whole map.',
  accent: '#ffcf6a',
  floor: 'sand',
  seed: 0x53414c54,
  roomNames: ['NORTH PAN', 'NORTH DRY LAKE', 'NORTHEAST PAN', 'WEST PAN', 'CENTER PAN', 'EAST PAN', 'SOUTHWEST PAN', 'SOUTH DRY LAKE', 'SOUTH PAN'],
  fill: '#2a251b',
  signTitle: 'SALT FLATS',
  signSub: 'OPEN DESERT · 384 M',
  signSpots: [{ x: -80, z: 80, ry: Math.PI * 0.25 }, { x: 80, z: -80, ry: -Math.PI * 0.25 }],
  lockerSpots: [
    [-150, -150, [1, 0]], [150, -150, [-1, 0]], [-150, 150, [1, 0]], [150, 150, [-1, 0]],
    [0, -160, [0, 1]], [0, 160, [0, -1]], [-165, 0, [1, 0]], [165, 0, [-1, 0]], [-30, -30, [1, 0]],
  ],
  palette: {
    bgTop: '#2a74b8', bgBottom: '#ead9b2', corridor: '#c7b48f', hatchLine: '#ffcf6a',
    wall: '#b9a37e', wallOuter: '#9a8765', wallHighlight: '#fff1cc', label: '#fbf3df',
    locker: '#9d937e', accent: '#ffcf6a', signDark: '#1b160d', signAccent: '#ffcf6a',
    lockerColors: [0x8f866e, 0xa38c62, 0x77725f, 0x9b8660, 0x837c68, 0xa59066, 0x8c8268, 0x96825e],
  },
  ground: '#d2bf97',
  groundPatches: ['#dfcda5', '#c4b089', '#e6d6b1', '#bda982'],
  sky: { top: '#2b76bd', mid: '#86bde8', horizon: '#f0e3c4', bottom: '#e2cfa7' },
  fog: { color: '#ead9b6', near: 150, far: 435 },
  ring: { type: 'rock', step: 7.0, inset: 4.0, s: 2.0 },
  scatter: [
    { type: 'rock', count: 42, minDist: 20, sMin: 1.2, sMax: 2.5, halfBase: 0.6 },
    { type: 'cactus', count: 64, minDist: 12, sMin: 0.85, sMax: 1.35, halfBase: 0.3 },
  ],
});

export default [munciForest, greatPlains, saltFlats];
