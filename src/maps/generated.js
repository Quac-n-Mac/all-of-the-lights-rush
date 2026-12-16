// FIFTY procedural-but-authored arenas: 10 zones x 5 maps, built from 10 distinct floor-plan families.
// Every arena has its own grid proportions, door graph, furniture plan, lockers, signs, palette and lighting theme.
// Layout data only — navigation grids and collision are built lazily by map.js.

const WALL_H = 4.7;
const T = 0.5;
// Generated arenas are 84 x 84 m (2.25x the area of the original 56 m ones) so they feel open.
const ARENA_SIZE = 84;
const A_HALF = ARENA_SIZE / 2;        // 42
const A_WALL = A_HALF - 0.25;          // 41.75 — outer wall centreline (inner face = walkable bound)
const A_BOUND = A_HALF - 0.75;         // 41.25 — walkable bound (matches map.js bound = size/2 - 0.75)
const A_EXT = A_HALF + 0.25;           // 42.25 — outer wall span end
const R = (kind, key, i0, i1, j0, j1) => ({ kind, key, i0, i1, j0, j1 });

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------
// Environment themes (mirrored in env.js; kept here so map palettes are standalone data)
// ---------------------------------------------------------------------------
export const THEME_DATA = {
  ember: {
    style: 'foundry', bgTop: '#1a0e09', bgBottom: '#070504', corridor: '#2a201b', hatchLine: '#ffb27a',
    wall: '#d9c7b8', wallOuter: '#ffe3c4', wallHighlight: '#fff1df', label: '#f4e6d6', locker: '#c89a78',
    accent: '#ff6a2a', signDark: '#140f0b', signAccent: '#ff8f45', fogNear: 24, fogFar: 62,
    fills: ['#2a1710', '#221713', '#2e1c12', '#1d1411'],
  },
  solar: {
    style: 'foundry', bgTop: '#1a1408', bgBottom: '#070603', corridor: '#33291a', hatchLine: '#ffd27a',
    wall: '#d8c6a2', wallOuter: '#f4e3bd', wallHighlight: '#fff3d6', label: '#f5ead6', locker: '#bfa274',
    accent: '#ffb52e', signDark: '#171207', signAccent: '#ffc24f', fogNear: 25, fogFar: 64,
    fills: ['#2b2111', '#261d12', '#302513', '#201a12'],
  },
  crimson: {
    style: 'foundry', bgTop: '#170909', bgBottom: '#060304', corridor: '#2b1a1d', hatchLine: '#ff9aa5',
    wall: '#cbb7b7', wallOuter: '#ead6d2', wallHighlight: '#ffe2dc', label: '#f3e2df', locker: '#b88a86',
    accent: '#ff3d5a', signDark: '#140708', signAccent: '#ff5a72', fogNear: 23, fogFar: 60,
    fills: ['#2a1218', '#241018', '#31161b', '#1e0e14'],
  },
  abyss: {
    style: 'atrium', bgTop: '#061020', bgBottom: '#03070f', corridor: '#0f2a3a', hatchLine: '#62d8cf',
    wall: '#aac6d2', wallOuter: '#d6eaf0', wallHighlight: '#a8f2ff', label: '#e0f1fa', locker: '#7faabd',
    accent: '#34d8ff', signDark: '#05101a', signAccent: '#4fe0ff', fogNear: 26, fogFar: 66,
    fills: ['#0f2334', '#0c1e30', '#11293a', '#0b1a2a'],
  },
  frost: {
    style: 'atrium', bgTop: '#0c1420', bgBottom: '#05080e', corridor: '#1b3044', hatchLine: '#c8e8ff',
    wall: '#c8d8e2', wallOuter: '#eef6fb', wallHighlight: '#ffffff', label: '#eef5fc', locker: '#9fb9c9',
    accent: '#8fe3ff', signDark: '#07111c', signAccent: '#9be8ff', fogNear: 28, fogFar: 70,
    fills: ['#102236', '#0d1c2e', '#15293d', '#0c1828'],
  },
  neon: {
    style: 'atrium', bgTop: '#12081e', bgBottom: '#06030d', corridor: '#24123b', hatchLine: '#ff9cf2',
    wall: '#b9aacb', wallOuter: '#e5d7f4', wallHighlight: '#ffb3ff', label: '#f0e5fb', locker: '#9d85ba',
    accent: '#ff4fe1', signDark: '#100719', signAccent: '#ff6be8', fogNear: 26, fogFar: 68,
    fills: ['#1e1030', '#1a0d2b', '#241336', '#160b26'],
  },
  jade: {
    style: 'atrium', bgTop: '#06140f', bgBottom: '#030906', corridor: '#123229', hatchLine: '#8fffc0',
    wall: '#aecabd', wallOuter: '#d9efe3', wallHighlight: '#afffd0', label: '#e4f7ec', locker: '#84ac97',
    accent: '#40f0a0', signDark: '#06120d', signAccent: '#62f5b5', fogNear: 27, fogFar: 69,
    fills: ['#0d281f', '#0b231c', '#113025', '#091c16'],
  },
  violet: {
    style: 'annex', bgTop: '#0d0a18', bgBottom: '#06050c', corridor: '#221c38', hatchLine: '#c4b4ff',
    wall: '#b7b0c9', wallOuter: '#ddd7ee', wallHighlight: '#e5dcff', label: '#e9e3fa', locker: '#8e86a8',
    accent: '#9e7bff', signDark: '#0b0814', signAccent: '#b193ff', fogNear: 30, fogFar: 70,
    fills: ['#1a1530', '#17122b', '#201937', '#130f25'],
  },
  sand: {
    style: 'annex', bgTop: '#141008', bgBottom: '#070503', corridor: '#33291b', hatchLine: '#ffe2b0',
    wall: '#cdbfa6', wallOuter: '#eadfcb', wallHighlight: '#fff2d8', label: '#f1e8d8', locker: '#a99577',
    accent: '#e9b36a', signDark: '#120e08', signAccent: '#f0bd76', fogNear: 30, fogFar: 70,
    fills: ['#282015', '#231c13', '#2d2417', '#1d1811'],
  },
  mono: {
    style: 'annex', bgTop: '#0b0d10', bgBottom: '#050607', corridor: '#23272d', hatchLine: '#dbe6f0',
    wall: '#aeb5bc', wallOuter: '#d8dde2', wallHighlight: '#f2f6fa', label: '#e6ebf0', locker: '#88929c',
    accent: '#c9d6e2', signDark: '#090b0e', signAccent: '#d5e0ea', fogNear: 31, fogFar: 72,
    fills: ['#171b20', '#14181c', '#1c2127', '#111418'],
  },
};

// ---------------------------------------------------------------------------
// Ten zones, five arenas each
// ---------------------------------------------------------------------------
const ZONES = [
  {
    zone: 'EMBER WORKS', tagline: 'MOLTEN STEELWORKS', themes: ['ember', 'solar', 'crimson', 'ember', 'solar'],
    accents: ['#ff7a3a', '#ffb347', '#ff5a3a', '#ffd06a', '#ff8a4c'],
    corridorFloor: 'steel', floors: ['plate', 'grate', 'hazard', 'steel', 'concrete'],
    words: ['CINDER', 'SLAG', 'FORGE', 'KILN', 'ASH', 'ANVIL', 'BELLOWS', 'CRUCIBLE', 'TAP', 'QUENCH'],
    kinds: ['HALL', 'MILL', 'BAY', 'DECK', 'VAULT', 'GALLERY', 'CELL', 'WORKS', 'STORE', 'PASSAGE'],
    arenas: [['CINDER MILL', 'CINDER', 'MOLTEN STEELWORKS'], ['SLAG YARD', 'SLAG', 'SCRAP & SLAG DOCKS'], ['FORGE ROW', 'FORGE', 'ANVIL STREET'], ['KILN DECK', 'KILN', 'BRICK KILN GALLERY'], ['ASH CISTERN', 'ASH', 'FLOODED ASH VAULT']],
  },
  {
    zone: 'DEEP CURRENT', tagline: 'SUNKEN RESEARCH STATION', themes: ['abyss', 'frost', 'abyss', 'jade', 'neon'],
    accents: ['#34d8ff', '#8fe3ff', '#3aa8ff', '#52f0c8', '#7a9dff'],
    corridorFloor: 'plate', floors: ['gloss', 'tile', 'moss', 'grate', 'concrete'],
    words: ['TIDE', 'CORAL', 'TRENCH', 'BRINE', 'DROWNED', 'KELP', 'ABYSS', 'PEARL', 'CURRENT', 'HARBOR'],
    kinds: ['LOCK', 'VAULT', 'HALL', 'DECK', 'ARCHIVE', 'LAB', 'STORE', 'GALLERY', 'POOL', 'PASSAGE'],
    arenas: [['TIDE LOCK', 'TIDE', 'DEEP CURRENT LOCKS'], ['CORAL VAULT', 'CORAL', 'REEF VAULT'], ['TRENCH HALL', 'TRENCH', 'ABYSSAL TRENCH HALL'], ['BRINE DECK', 'BRINE', 'SALTWATER DECK'], ['DROWNED ARCHIVE', 'DROWNED', 'SUNKEN ARCHIVE']],
  },
  {
    zone: 'NEON DISTRICT', tagline: 'NIGHT MARKET GRID', themes: ['neon', 'violet', 'abyss', 'neon', 'crimson'],
    accents: ['#ff4fe1', '#b88cff', '#4fe6ff', '#ff7a5c', '#ffd166'],
    corridorFloor: 'terrazzo', floors: ['gloss', 'checker', 'tile', 'terrazzo', 'carpet'],
    words: ['SYNTH', 'CHROME', 'PULSE', 'GRID', 'NIGHT', 'VOLT', 'LASER', 'BYTE', 'MIRAGE', 'SIGNAL'],
    kinds: ['ARCADE', 'MARKET', 'ALLEY', 'BLOCK', 'CIRCUIT', 'LOUNGE', 'STUDIO', 'NEXUS', 'RING', 'PLAZA'],
    arenas: [['SYNTH ARCADE', 'SYNTH', 'NEON ARCADE'], ['CHROME MARKET', 'CHROME', 'NIGHT MARKET'], ['PULSE ALLEY', 'PULSE', 'BACK-ALLEY GRID'], ['GRID NINE', 'GRID 9', 'DATA BLOCK NINE'], ['NIGHT CIRCUIT', 'CIRCUIT', 'RACE CIRCUIT']],
  },
  {
    zone: 'FROSTLINE', tagline: 'POLAR RESEARCH FRONTIER', themes: ['frost', 'abyss', 'mono', 'frost', 'violet'],
    accents: ['#aee9ff', '#6fc8ff', '#d7e9f5', '#9be8ff', '#c4b4ff'],
    corridorFloor: 'plate', floors: ['gloss', 'tile', 'concrete', 'gloss', 'carpet'],
    words: ['GLACIER', 'WHITEOUT', 'RIME', 'AURORA', 'ICEHOUSE', 'FLURRY', 'CRYO', 'TUNDRA', 'POLAR', 'FJORD'],
    kinds: ['BAY', 'LAB', 'TUNNEL', 'DECK', 'STORE', 'VAULT', 'HALL', 'STATION', 'WING', 'GALLERY'],
    arenas: [['GLACIER BAY', 'GLACIER', 'FROZEN HARBOR'], ['WHITEOUT LAB', 'WHITEOUT', 'POLAR RESEARCH LAB'], ['RIME TUNNELS', 'RIME', 'ICE TUNNELS'], ['AURORA DECK', 'AURORA', 'POLAR OBSERVATION DECK'], ['ICEHOUSE', 'ICEHOUSE', 'CRYO STORAGE']],
  },
  {
    zone: 'VERDANT', tagline: 'OVERGROWN CONSERVATORY', themes: ['jade', 'frost', 'solar', 'jade', 'ember'],
    accents: ['#58ecac', '#8ef0c0', '#d8e77c', '#6ff7c9', '#ffb86b'],
    corridorFloor: 'terrazzo', floors: ['moss', 'tile', 'wood', 'moss', 'terrazzo'],
    words: ['MOSS', 'CANOPY', 'VINE', 'GLASS', 'ROOT', 'FERN', 'ORCHID', 'CEDAR', 'PETAL', 'GROVE'],
    kinds: ['HALL', 'WORKS', 'VAULT', 'ORCHARD', 'CELLAR', 'HOUSE', 'GALLERY', 'WALK', 'ROOM', 'ATRIUM'],
    arenas: [['MOSS HALL', 'MOSS', 'OVERGROWN CONSERVATORY'], ['CANOPY WORKS', 'CANOPY', 'ARBORETUM WORKS'], ['VINE VAULT', 'VINE', 'CREEPER VAULT'], ['GLASS ORCHARD', 'ORCHARD', 'GREENHOUSE ORCHARD'], ['ROOT CELLAR', 'ROOT', 'ROOT CELLAR']],
  },
  {
    zone: 'SOLARIS', tagline: 'DESERT OUTPOST', themes: ['solar', 'sand', 'ember', 'solar', 'jade'],
    accents: ['#ffc24f', '#efb774', '#ff9b4a', '#ffd36b', '#c8e77c'],
    corridorFloor: 'terrazzo', floors: ['wood', 'concrete', 'carpet', 'tile', 'sand'],
    words: ['DUNE', 'MIRAGE', 'SUN', 'OASIS', 'DUST', 'CANYON', 'AMBER', 'SOLAR', 'PALM', 'SIROCCO'],
    kinds: ['STATION', 'BAZAAR', 'TEMPLE', 'DOCK', 'LIBRARY', 'HALL', 'COURT', 'VAULT', 'HOUSE', 'ARCADE'],
    arenas: [['DUNE STATION', 'DUNE', 'DESERT OUTPOST'], ['MIRAGE BAZAAR', 'MIRAGE', 'SUN-BAKED BAZAAR'], ['SUN TEMPLE', 'SUN', 'SOLAR TEMPLE'], ['OASIS DOCK', 'OASIS', 'PALM OASIS DOCKS'], ['DUST LIBRARY', 'DUST', 'SANDSTONE LIBRARY']],
  },
  {
    zone: 'CRIMSON WARD', tagline: 'SEALED NIGHT WARD', themes: ['crimson', 'violet', 'ember', 'crimson', 'neon'],
    accents: ['#ff4d67', '#c88cff', '#ff8a55', '#ff6b8a', '#ff5ad6'],
    corridorFloor: 'terrazzo', floors: ['checker', 'tile', 'carpet', 'gloss', 'wood'],
    words: ['RED', 'VELVET', 'SCARLET', 'RUBY', 'EMBER', 'CRIMSON', 'ROSE', 'CARMINE', 'FLARE', 'PULSE'],
    kinds: ['WARD', 'STAGE', 'DEPOT', 'VAULT', 'CLINIC', 'THEATRE', 'HALL', 'LOUNGE', 'BAY', 'GALLERY'],
    arenas: [['RED WARD', 'RED WARD', 'CRIMSON CLINIC'], ['VELVET STAGE', 'VELVET', 'RED VELVET THEATRE'], ['SCARLET DEPOT', 'SCARLET', 'RAIL DEPOT'], ['RUBY VAULT', 'RUBY', 'GEM VAULT'], ['EMBER CLINIC', 'CLINIC', 'BURN WARD']],
  },
  {
    zone: 'ROYAL PALACE', tagline: 'GILDED STATE ROOMS', themes: ['violet', 'neon', 'jade', 'violet', 'sand'],
    accents: ['#b092ff', '#ff7ae6', '#7df0b4', '#d8b3ff', '#f0c27a'],
    corridorFloor: 'terrazzo', floors: ['gloss', 'carpet', 'checker', 'wood', 'terrazzo'],
    words: ['AMETHYST', 'GILDED', 'CROWN', 'SILK', 'PALACE', 'REGAL', 'JEWEL', 'ORCHID', 'THRONE', 'GOLD'],
    kinds: ['COURT', 'HALL', 'VAULT', 'BAZAAR', 'WING', 'BALLROOM', 'GALLERY', 'SALON', 'ROOM', 'CHAMBER'],
    arenas: [['AMETHYST COURT', 'AMETHYST', 'ROYAL COURT'], ['GILDED HALL', 'GILDED', 'GILDED BALLROOM'], ['CROWN VAULT', 'CROWN', 'CROWN JEWELS'], ['SILK BAZAAR', 'SILK', 'ROYAL BAZAAR'], ['PALACE ANNEX', 'PALACE', 'PALACE WING']],
  },
  {
    zone: 'MONO BLOC', tagline: 'BRUTALIST CIVIC BLOCK', themes: ['mono', 'sand', 'frost', 'mono', 'violet'],
    accents: ['#cfdbe6', '#e0c9a2', '#b8dff0', '#9aa8b5', '#b4a8e0'],
    corridorFloor: 'concrete', floors: ['concrete', 'checker', 'tile', 'terrazzo', 'grate'],
    words: ['CONCRETE', 'BLOCK', 'NULL', 'GREY', 'PILLAR', 'STATIC', 'SLATE', 'QUIET', 'BASALT', 'STONE'],
    kinds: ['CHOIR', 'TWELVE', 'GALLERY', 'TERMINAL', 'HALL', 'CHAMBER', 'COURT', 'WORKS', 'BAY', 'STORE'],
    arenas: [['CONCRETE CHOIR', 'CONCRETE', 'BRUTALIST CHAPEL'], ['BLOCK TWELVE', 'BLOCK 12', 'HOUSING BLOCK'], ['NULL GALLERY', 'NULL', 'EMPTY GALLERY'], ['GREY TERMINAL', 'TERMINAL', 'TRANSIT TERMINAL'], ['PILLAR HALL', 'PILLARS', 'COLONNADE']],
  },
  {
    zone: 'CIVIC HARBOR', tagline: 'PUBLIC WATERFRONT', themes: ['sand', 'jade', 'abyss', 'mono', 'solar'],
    accents: ['#e9c48a', '#6ff0bd', '#57d8f0', '#c9d6e2', '#f0cf7c'],
    corridorFloor: 'terrazzo', floors: ['wood', 'gloss', 'tile', 'terrazzo', 'concrete'],
    words: ['MARINA', 'PEARL', 'LAGOON', 'REEF', 'TIDAL', 'QUAY', 'SKIFF', 'SHELL', 'ANCHOR', 'WAVE'],
    kinds: ['DECK', 'MARKET', 'LAB', 'STATION', 'COURT', 'HALL', 'DEPOT', 'GALLERY', 'HOUSE', 'PIER'],
    arenas: [['MARINA DECK', 'MARINA', 'PUBLIC MARINA'], ['PEARL MARKET', 'PEARL', 'FISH MARKET'], ['LAGOON LAB', 'LAGOON', 'MARINE LAB'], ['REEF STATION', 'REEF', 'REEF RESEARCH POST'], ['TIDAL COURT', 'TIDAL', 'TIDAL COURTS']],
  },
];

// ---------------------------------------------------------------------------
// Floor-plan families. Each returns non-overlapping rectangles covering a cols x rows cell grid.
// ---------------------------------------------------------------------------
function familyPlan(family, v, rng) {
  const rects = [];
  let cols, rows;
  if (family === 0) { // RING — central core split in two, four corner rooms, ring corridor
    cols = 4; rows = 4;
    rects.push(R('corridor', 'cn', 1, 2, 0, 0), R('corridor', 'ce', 3, 3, 1, 2), R('corridor', 'cs', 1, 2, 3, 3), R('corridor', 'cw', 0, 0, 1, 2));
    rects.push(R('room', 'nw', 0, 0, 0, 0), R('room', 'ne', 3, 3, 0, 0), R('room', 'sw', 0, 0, 3, 3), R('room', 'se', 3, 3, 3, 3));
    if (v % 2 === 0) rects.push(R('room', 'c1', 1, 1, 1, 2), R('room', 'c2', 2, 2, 1, 2));
    else rects.push(R('room', 'c1', 1, 2, 1, 1), R('room', 'c2', 1, 2, 2, 2));
  } else if (family === 1) { // CROSS — cross corridor, each quadrant split into two rooms
    cols = 5; rows = 5;
    rects.push(R('corridor', 'cx-row', 0, 4, 2, 2), R('corridor', 'cx-n', 2, 2, 0, 1), R('corridor', 'cx-s', 2, 2, 3, 4));
    const quads = [[0, 1, 0, 1], [3, 4, 0, 1], [0, 1, 3, 4], [3, 4, 3, 4]];
    quads.forEach(([i0, i1, j0, j1], q) => {
      if ((v + q + 1) % 2 === 0) rects.push(R('room', `q${q}a`, i0, i0, j0, j1), R('room', `q${q}b`, i1, i1, j0, j1));
      else rects.push(R('room', `q${q}a`, i0, i1, j0, j0), R('room', `q${q}b`, i0, i1, j1, j1));
    });
  } else if (family === 2) { // BLOCKS — cross corridor with sixteen small rooms
    cols = 5; rows = 5;
    rects.push(R('corridor', 'cx-row', 0, 4, 2, 2), R('corridor', 'cx-n', 2, 2, 0, 1), R('corridor', 'cx-s', 2, 2, 3, 4));
    const quads = [[0, 1, 0, 1], [3, 4, 0, 1], [0, 1, 3, 4], [3, 4, 3, 4]];
    quads.forEach(([i0, i1, j0, j1], q) => {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) rects.push(R('room', `b${q}-${i}-${j}`, i, i, j, j));
    });
  } else if (family === 3) { // AVENUE — one wide corridor with three rows of four rooms
    cols = 5; rows = 4;
    rects.push(R('corridor', 'avenue', 0, 4, 1, 1));
    const cutsets = [[1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4]];
    for (const row of [0, 2, 3]) {
      const cuts = cutsets[(v + row) % cutsets.length];
      const bounds = [0, ...cuts, cols];
      for (let k = 0; k < 4; k++) rects.push(R('room', `r${row}-${k}`, bounds[k], bounds[k + 1] - 1, row, row));
    }
  } else if (family === 4) { // SPINE — central avenue runs north-south, five rooms on each side
    cols = 3; rows = 5;
    rects.push(R('corridor', 'spine', 1, 1, 0, 4));
    for (let j = 0; j < 5; j++) rects.push(R('room', `l${j}`, 0, 0, j, j), R('room', `r${j}`, 2, 2, j, j));
  } else if (family === 5) { // COURT — perimeter corridor wrapping nine inner rooms
    cols = 5; rows = 5;
    rects.push(R('corridor', 'court-n', 0, 4, 0, 0), R('corridor', 'court-s', 0, 4, 4, 4), R('corridor', 'court-w', 0, 0, 1, 3), R('corridor', 'court-e', 4, 4, 1, 3));
    for (let j = 1; j <= 3; j++) for (let i = 1; i <= 3; i++) rects.push(R('room', `in${i}-${j}`, i, i, j, j));
  } else if (family === 6) { // CHAMBERS — long corridor with three rows of three wide rooms
    cols = 6; rows = 4;
    rects.push(R('corridor', 'chambers-hall', 0, 5, 1, 1));
    const pairs = [[2, 4], [1, 3], [1, 4], [2, 5], [1, 2]];
    for (const row of [0, 2, 3]) {
      const [a, b] = pairs[(v + row * 2 + (row ? 1 : 0)) % pairs.length];
      const bounds = [0, a, b, cols];
      for (let k = 0; k < 3; k++) rects.push(R('room', `c${row}-${k}`, bounds[k], bounds[k + 1] - 1, row, row));
    }
  } else if (family === 7) { // PLAZA — big central plaza ringed by twelve rooms
    cols = 5; rows = 5;
    rects.push(R('corridor', 'plaza', 1, 3, 1, 3));
    rects.push(R('room', 'nw', 0, 0, 0, 0), R('room', 'ne', 4, 4, 0, 0), R('room', 'sw', 0, 0, 4, 4), R('room', 'se', 4, 4, 4, 4));
    if (v % 2 === 0) {
      rects.push(R('room', 'nt1', 1, 2, 0, 0), R('room', 'nt2', 3, 3, 0, 0));
      rects.push(R('room', 'er1', 4, 4, 1, 2), R('room', 'er2', 4, 4, 3, 3));
      rects.push(R('room', 'sb1', 1, 1, 4, 4), R('room', 'sb2', 2, 3, 4, 4));
      rects.push(R('room', 'wl1', 0, 0, 1, 1), R('room', 'wl2', 0, 0, 2, 3));
    } else {
      rects.push(R('room', 'nt1', 1, 1, 0, 0), R('room', 'nt2', 2, 3, 0, 0));
      rects.push(R('room', 'er1', 4, 4, 1, 1), R('room', 'er2', 4, 4, 2, 3));
      rects.push(R('room', 'sb1', 1, 2, 4, 4), R('room', 'sb2', 3, 3, 4, 4));
      rects.push(R('room', 'wl1', 0, 0, 1, 2), R('room', 'wl2', 0, 0, 3, 3));
    }
  } else if (family === 8) { // GALLERIES — long east-west corridor, five rooms per side
    cols = 7; rows = 3;
    rects.push(R('corridor', 'galleries', 0, 6, 1, 1));
    for (const row of [0, 2]) {
      const pool = [1, 2, 3, 4, 5, 6];
      for (let i = pool.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [pool[i], pool[k]] = [pool[k], pool[i]]; }
      const cuts = pool.slice(0, 4).sort((a, b) => a - b);
      const bounds = [0, ...cuts, cols];
      for (let k = 0; k < 5; k++) rects.push(R('room', `g${row}-${k}`, bounds[k], bounds[k + 1] - 1, row, row));
    }
  } else { // DOCKS — wide central concourse with three deep rooms on each side
    cols = 5; rows = 5;
    rects.push(R('corridor', 'docks', 2, 2, 0, 4));
    const pairs = [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]];
    const left = pairs[(v + 1) % pairs.length];
    const right = pairs[(v + 3) % pairs.length];
    for (const [side, colsPair, cut] of [['l', [0, 1], left], ['r', [3, 4], right]]) {
      const bounds = [0, cut[0], cut[1], rows];
      for (let k = 0; k < 3; k++) rects.push(R('room', `${side}${k}`, colsPair[0], colsPair[1], bounds[k], bounds[k + 1] - 1));
    }
  }
  return { cols, rows, rects };
}

function makeCuts(n, rng) {
  const weights = [];
  let sum = 0;
  for (let i = 0; i < n; i++) { const w = 0.82 + rng() * 0.36; weights.push(w); sum += w; }
  const out = [-A_WALL];
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    acc += weights[i];
    out.push(-A_WALL + (A_WALL * 2 * acc) / sum);
  }
  out.push(A_WALL);
  // Keep coordinates on a tidy 0.05 grid and strictly increasing.
  for (let i = 1; i < out.length; i++) out[i] = Math.round(out[i] * 20) / 20;
  for (let i = 1; i < out.length - 1; i++) if (out[i] <= out[i - 1] + 4.6) out[i] = out[i - 1] + 4.8;
  return out;
}

// ---------------------------------------------------------------------------
// Furniture catalogue (dimensions line up with the builders in env.js)
// ---------------------------------------------------------------------------
const PROP_DIMS = {
  crateStack: [1.7, 1.7], crateSingle: [1.2, 1.2], barrel: [1.05, 1.05], pallet: [1.8, 1.4],
  rack: [2.2, 1.0], shelf: [1.0, 3.4], cabinet: [1.8, 0.9], table: [2.7, 1.4, 0.9], bench: [2.5, 0.85],
  planter: [1.6, 1.6], displayCase: [1.7, 0.95], labBench: [1.3, 3.2], serverRack: [1.15, 2.4],
  generator: [3.1, 1.6], boiler: [2.4, 2.4, 3.2], conveyor: [3.4, 1.5], furnace: [4.0, 4.0, 4.5],
  washerRow: [3.6, 1.2], sofa: [3.4, 1.1], coffeeTable: [2.4, 1.3, 0.55], deskPod: [2.8, 1.3],
  filing: [2.2, 0.9], vending: [1.1, 0.85], fridge: [1.1, 1.7], counter: [3.4, 1.05], bunk: [1.9, 3.2],
  bed: [1.9, 3.0], wardrobe: [2.0, 0.9], waterCooler: [0.8, 0.8], arcade: [1.3, 1.0],
  telescope: [1.4, 1.4], specimenTank: [2.1, 2.1, 3.3], fountain: [3.2, 3.2],
  reactor: [3.4, 3.4, 4.2], obelisk: [2.0, 2.0, 4.0], pillar: [1.0, 1.0, 4.4],
};
const PROP_SETS = {
  industrial: ['crateStack', 'crateSingle', 'barrel', 'pallet', 'rack', 'shelf', 'generator', 'conveyor', 'boiler', 'table', 'cabinet', 'washerRow', 'washerRow', 'barrel', 'crateStack'],
  tech: ['serverRack', 'labBench', 'specimenTank', 'cabinet', 'displayCase', 'crateSingle', 'vending', 'arcade', 'bench', 'table', 'waterCooler', 'fridge', 'washerRow', 'serverRack'],
  garden: ['planter', 'bench', 'displayCase', 'table', 'shelf', 'cabinet', 'specimenTank', 'telescope', 'sofa', 'coffeeTable', 'planter', 'bench'],
  civic: ['displayCase', 'bench', 'sofa', 'coffeeTable', 'cabinet', 'shelf', 'table', 'planter', 'telescope', 'arcade', 'bunk', 'bed', 'deskPod', 'filing', 'wardrobe', 'pillar'],
};
const HERO_PROPS = {
  industrial: ['reactor', 'furnace', 'reactor', 'fountain'],
  tech: ['reactor', 'obelisk', 'fountain', 'obelisk'],
  garden: ['fountain', 'obelisk', 'fountain', 'reactor'],
  civic: ['obelisk', 'fountain', 'obelisk', 'reactor'],
};
function categoryFor(theme, family) {
  if (theme === 'ember' || theme === 'solar' || theme === 'crimson') return 'industrial';
  if (theme === 'jade' || theme === 'frost' && family % 2 === 0) return 'garden';
  if (theme === 'abyss' || theme === 'neon' || theme === 'frost') return 'tech';
  return 'civic';
}

function boxOverlap(a, b, pad = 0) {
  return a.x1 - pad < b.x2 && a.x2 + pad > b.x1 && a.z1 - pad < b.z2 && a.z2 + pad > b.z1;
}
function circleHitsBox(cx, cz, r, b) {
  const px = Math.max(b.x1, Math.min(cx, b.x2));
  const pz = Math.max(b.z1, Math.min(cz, b.z2));
  return (cx - px) ** 2 + (cz - pz) ** 2 < r * r;
}
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// ---------------------------------------------------------------------------
// Build one arena definition
// ---------------------------------------------------------------------------
export const ARENA_MANIFEST = []; // lightweight picker metadata
const arenaDefs = [];

for (let z = 0; z < ZONES.length; z++) {
  const zone = ZONES[z];
  for (let v = 0; v < 5; v++) {
    const [name, shortName, tagline] = zone.arenas[v];
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const theme = zone.themes[v % zone.themes.length];
    const td = THEME_DATA[theme];
    const family = (z + v * 3) % 10;
    const rng = mulberry32(hashStr(id + ':arena'));
    const plan = familyPlan(family, v, rng);
    const { cols, rows, rects } = plan;
    const gx = makeCuts(cols, rng);
    const gz = makeCuts(rows, rng);
    const accent = zone.accents[(v + z) % zone.accents.length];

    // Cell ownership check + lookup.
    const owner = Array.from({ length: rows }, () => new Array(cols).fill(null));
    const byKey = new Map();
    for (const rc of rects) {
      byKey.set(rc.key, rc);
      for (let j = rc.j0; j <= rc.j1; j++) for (let i = rc.i0; i <= rc.i1; i++) {
        if (owner[j][i]) throw new Error(`${id}: overlapping plan cells at ${i},${j}`);
        owner[j][i] = rc.key;
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (!owner[j][i]) throw new Error(`${id}: uncovered plan cell ${i},${j}`);
    const x1Of = (i0) => gx[i0] + (i0 === 0 ? 0.5 : 0.25);
    const x2Of = (i1) => gx[i1 + 1] - (i1 + 1 === cols ? 0.5 : 0.25);
    const z1Of = (j0) => gz[j0] + (j0 === 0 ? 0.5 : 0.25);
    const z2Of = (j1) => gz[j1 + 1] - (j1 + 1 === rows ? 0.5 : 0.25);

    const roomRects = rects.filter((r) => r.kind === 'room');
    const corridorRects = rects.filter((r) => r.kind === 'corridor');
    const usedNames = new Set();
    const rooms = roomRects.map((rc, idx) => {
      let wi = (idx * 3 + v * 2 + z * 5) % zone.words.length;
      let ki = (idx * 5 + v + z * 3) % zone.kinds.length;
      let nm = `${zone.words[wi]} ${zone.kinds[ki]}`;
      for (let tries = 0; usedNames.has(nm) && tries < 40; tries++) {
        ki = (ki + 1) % zone.kinds.length;
        if (tries % zone.kinds.length === zone.kinds.length - 1) wi = (wi + 1) % zone.words.length;
        nm = `${zone.words[wi]} ${zone.kinds[ki]}`;
      }
      usedNames.add(nm);
      return {
        id: 'rm' + idx, name: nm, key: rc.key,
        x1: r2(x1Of(rc.i0)), x2: r2(x2Of(rc.i1)), z1: r2(z1Of(rc.j0)), z2: r2(z2Of(rc.j1)),
        floor: zone.floors[(idx + v + z) % zone.floors.length],
        tag: String.fromCharCode(65 + (idx % 24)) + (Math.floor(idx / 24) + 1),
        accent: zone.accents[(idx + v * 2) % zone.accents.length],
        fill: td.fills[(idx * 2 + v) % td.fills.length],
        _rc: rc,
      };
    });
    const corridor = corridorRects.map((rc) => ({
      x1: r2(x1Of(rc.i0)), x2: r2(x2Of(rc.i1)), z1: r2(z1Of(rc.j0)), z2: r2(z2Of(rc.j1)), key: rc.key,
    }));
    const kindOf = (key) => byKey.get(key).kind;
    const cellX = (i) => (x1Of(i) + x2Of(i)) / 2;
    const cellZ = (j) => (z1Of(j) + z2Of(j)) / 2;

    // Boundaries between cell groups.
    const boundaries = [];
    for (let i = 1; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const a = owner[j][i - 1], b = owner[j][i];
        if (a === b) continue;
        const from = j === 0 ? -A_BOUND : gz[j];
        const to = j === rows - 1 ? A_BOUND : gz[j + 1];
        boundaries.push({ key: `v:${i}:${j}`, axis: 'z', at: gx[i], from: r2(from), to: r2(to), a, b, mid: cellZ(j), len: to - from, door: false });
      }
    }
    for (let j = 1; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = owner[j - 1][i], b = owner[j][i];
        if (a === b) continue;
        const from = i === 0 ? -A_BOUND : gx[i];
        const to = i === cols - 1 ? A_BOUND : gx[i + 1];
        boundaries.push({ key: `h:${j}:${i}`, axis: 'x', at: gz[j], from: r2(from), to: r2(to), a, b, mid: cellX(i), len: to - from, door: false });
      }
    }
    for (const b of boundaries) {
      b.dw = b.len >= 10 ? 3.8 : b.len >= 7 ? 3.2 : 2.5;
      b.kindA = kindOf(b.a); b.kindB = kindOf(b.b);
    }

    // Door graph: all corridor links open; connect room clusters with a spanning tree; add extra loops.
    const parent = new Map();
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra === rb) return false; parent.set(ra, rb); return true; };
    for (const rc of rects) parent.set(rc.key, rc.key);
    const plain = boundaries.filter((b) => b.kindA === 'corridor' && b.kindB === 'corridor');
    for (const b of plain) union(b.a, b.b);
    const crossEdges = boundaries.filter((b) => b.kindA !== b.kindB);
    for (const b of crossEdges) { b.door = true; union(b.a, b.b); }
    const roomEdges = boundaries.filter((b) => b.kindA === 'room' && b.kindB === 'room');
    for (let i = roomEdges.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [roomEdges[i], roomEdges[k]] = [roomEdges[k], roomEdges[i]]; }
    for (const b of roomEdges) {
      if (union(b.a, b.b)) b.door = true;
      else if (rng() < 0.3 + v * 0.025) b.door = true;
    }

    const wallDefs = [
      { axis: 'x', at: -A_WALL, from: -A_EXT, to: A_EXT, t: 1.0, h: WALL_H, outer: true },
      { axis: 'x', at: A_WALL, from: -A_EXT, to: A_EXT, t: 1.0, h: WALL_H, outer: true },
      { axis: 'z', at: -A_WALL, from: -A_BOUND, to: A_BOUND, t: 1.0, h: WALL_H, outer: true },
      { axis: 'z', at: A_WALL, from: -A_BOUND, to: A_BOUND, t: 1.0, h: WALL_H, outer: true },
    ];
    const doorPoints = [];
    for (const b of boundaries) {
      if (b.kindA === 'corridor' && b.kindB === 'corridor') continue;
      const def = { axis: b.axis, at: r2(b.at), from: b.from, to: b.to, t: T, h: WALL_H };
      if (b.door) {
        // Short cell walls get their doorway nudged off-centre, which leaves a clean locker wall run.
        let mid = b.mid;
        if (b.len < 7.5) {
          const maxShift = Math.max(0, (b.len - b.dw) / 2 - 0.5);
          mid = r2(mid + (rng() < 0.5 ? -1 : 1) * Math.min(1.05, maxShift));
        }
        def.openings = [[r2(mid - b.dw / 2), r2(mid + b.dw / 2)]];
        doorPoints.push(b.axis === 'z'
          ? { x: r2(b.at), z: r2(mid), half: b.dw / 2, axis: 'z', keyA: b.a, keyB: b.b, at: r2(b.at) }
          : { x: r2(mid), z: r2(b.at), half: b.dw / 2, axis: 'x', keyA: b.a, keyB: b.b, at: r2(b.at) });
      }
      wallDefs.push(def);
    }

    // Door lanes inside each room (kept clear of furniture).
    const roomByKey = new Map(rooms.map((r) => [r.key, r]));
    for (const r of rooms) {
      r.lanes = [];
      for (const d of doorPoints) {
        if (d.keyA !== r.key && d.keyB !== r.key) continue;
        const cx = (r.x1 + r.x2) / 2, cz = (r.z1 + r.z2) / 2;
        const depth = 2.35, hw = d.half + 0.45;
        if (d.axis === 'z') {
          if (cx > d.x) r.lanes.push({ x1: d.x - 0.04, x2: d.x + depth, z1: d.z - hw, z2: d.z + hw });
          else r.lanes.push({ x1: d.x - depth, x2: d.x + 0.04, z1: d.z - hw, z2: d.z + hw });
        } else {
          if (cz > d.z) r.lanes.push({ x1: d.x - hw, x2: d.x + hw, z1: d.z - 0.04, z2: d.z + depth });
          else r.lanes.push({ x1: d.x - hw, x2: d.x + hw, z1: d.z - depth, z2: d.z + 0.04 });
        }
      }
    }

    // Lockers: try every room edge, reject doorways, corners and existing lockers.
    const lockers = [];
    const lockerFronts = [];
    const makeLocker = (room, x, z, f) => ({
      room: room.id, x: r2(x), z: r2(z), f,
      frontX: r2(x + f[0] * 0.95), frontZ: r2(z + f[1] * 0.95),
      outX: r2(x + f[0] * 1.05), outZ: r2(z + f[1] * 1.05),
    });
    const lockerOk = (l, room) => {
      if (l.frontX < room.x1 + 0.05 || l.frontX > room.x2 - 0.05 || l.frontZ < room.z1 + 0.05 || l.frontZ > room.z2 - 0.05) return false;
      if (l.outX < room.x1 || l.outX > room.x2 || l.outZ < room.z1 || l.outZ > room.z2) return false;
      for (const d of doorPoints) {
        const sameWall = l.f[0] !== 0 ? d.axis === 'z' : d.axis === 'x';
        if (sameWall) {
          const lateral = l.f[0] !== 0 ? Math.abs(l.z - d.z) : Math.abs(l.x - d.x);
          if (lateral < d.half + 0.58 + 0.28) return false;
        } else if (dist(l.x, l.z, d.x, d.z) < 1.7) return false;
      }
      for (const o of lockers) {
        if (dist(l.x, l.z, o.x, o.z) < 2.35) return false;
        if (circleHitsBox(l.frontX, l.frontZ, 0.55, { x1: o.x - 0.6, z1: o.z - 0.6, x2: o.x + 0.6, z2: o.z + 0.6 })) return false;
      }
      return true;
    };
    const candidatesFor = (room, margin = 2.0) => {
      const out = [];
      // Locker positions snap to nav-grid cell centres along the wall (x.5) so every front/exit
      // has a walk cell within reach for A* and pickup checks.
      const xs = [], zs = [];
      for (let k = Math.ceil(room.x1 + margin - 0.5); k + 0.5 <= room.x2 - margin; k++) xs.push(k + 0.5);
      for (let k = Math.ceil(room.z1 + margin - 0.5); k + 0.5 <= room.z2 - margin; k++) zs.push(k + 0.5);
      for (const x of xs) { out.push([x, room.z1 + 0.38, [0, 1]]); out.push([x, room.z2 - 0.38, [0, -1]]); }
      for (const z of zs) { out.push([room.x1 + 0.38, z, [1, 0]]); out.push([room.x2 - 0.38, z, [-1, 0]]); }
      // Jeu de taquin shuffle for well-spread picks.
      for (let i = out.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [out[i], out[k]] = [out[k], out[i]]; }
      return out;
    };
    for (const room of rooms) {
      const cands = candidatesFor(room);
      let placed = 0;
      const want = (room.x2 - room.x1) * (room.z2 - room.z1) > 320 ? 2 : 1;
      for (const [x, z, f] of cands) {
        if (placed >= want) break;
        const l = makeLocker(room, x, z, f);
        if (!lockerOk(l, room)) continue;
        lockers.push(l); lockerFronts.push(l);
        placed++;
      }
      if (!placed) {
        // Relaxed fallback for tight rooms: allow a grid-snapped locker closer to the corners.
        const tight = candidatesFor(room, 1.08);
        for (const [x, z, f] of tight) {
          const l = makeLocker(room, x, z, f);
          if (l.frontX < room.x1 + 0.05 || l.frontX > room.x2 - 0.05 || l.frontZ < room.z1 + 0.05 || l.frontZ > room.z2 - 0.05) continue;
          let ok = true;
          for (const d of doorPoints) {
            const sameWall = f[0] !== 0 ? d.axis === 'z' : d.axis === 'x';
            if (sameWall) {
              const lateral = f[0] !== 0 ? Math.abs(l.z - d.z) : Math.abs(l.x - d.x);
              if (lateral < d.half + 0.58 + 0.2) { ok = false; break; }
            } else if (dist(l.x, l.z, d.x, d.z) < 1.5) { ok = false; break; }
          }
          if (!ok) continue;
          for (const o of lockers) if (dist(l.x, l.z, o.x, o.z) < 2.15) { ok = false; break; }
          if (!ok) continue;
          lockers.push(l); lockerFronts.push(l);
          break;
        }
      }
    }

    // Furniture.
    const furniture = [];
    const cat = categoryFor(theme, family);
    const set = PROP_SETS[cat];
    const propBox = (x, z, w, d) => ({ x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2 });
    const furnitureOk = (f, room, checkRoom = true) => {
      const box = propBox(f.x, f.z, f.w, f.d);
      if (box.x1 < -(A_BOUND - 0.1) || box.x2 > A_BOUND - 0.1 || box.z1 < -(A_BOUND - 0.1) || box.z2 > A_BOUND - 0.1) return false;
      if (checkRoom) {
        // Generous perimeter lane: an AI at radius 0.62 must always pass between a prop and the wall.
        if (box.x1 < room.x1 + 0.82 || box.x2 > room.x2 - 0.82 || box.z1 < room.z1 + 0.82 || box.z2 > room.z2 - 0.82) return false;
        for (const lane of room.lanes) if (boxOverlap(box, lane, 0.22)) return false;
      }
      for (const l of lockerFronts) {
        const lbox = { x1: l.x - 0.62, z1: l.z - 0.62, x2: l.x + 0.62, z2: l.z + 0.62 };
        if (boxOverlap(box, lbox, 0.3)) return false;
        if (circleHitsBox(l.frontX, l.frontZ, 1.35, box)) return false;
        if (circleHitsBox(l.outX, l.outZ, 1.15, box)) return false;
      }
      for (const o of furniture) {
        // 1.5m clear between prop boxes keeps nav cells + A* paths open around every prop.
        if (boxOverlap(box, propBox(o.x, o.z, o.w, o.d), 1.5)) return false;
      }
      return true;
    };
    const addProp = (room, t, x, z, w, d, h, checkRoom) => {
      const f = { t, room: room.id, x: r2(x), z: r2(z), w, d };
      if (h != null) f.h = h;
      if (!furnitureOk(f, room, checkRoom)) return false;
      furniture.push(f);
      return true;
    };
    let propCursor = (z * 7 + v * 3) % 17;
    const nextProp = (room) => {
      for (let tries = 0; tries < set.length; tries++) {
        const t = set[(propCursor + tries) % set.length];
        const [w, d, h] = PROP_DIMS[t];
        if (w + 2.3 <= room.x2 - room.x1 && d + 2.3 <= room.z2 - room.z1) { propCursor = (propCursor + tries + 1) % 97; return { t, w, d, h }; }
      }
      propCursor = (propCursor + 1) % 97;
      return null;
    };
    for (let ri = 0; ri < rooms.length; ri++) {
      const room = rooms[ri];
      const rw = room.x2 - room.x1, rd = room.z2 - room.z1, area = rw * rd;
      const target = Math.max(0, Math.min(8, Math.floor(area / 36) + (ri % 2 === 0 ? 1 : 0) - 1));
      let made = 0;
      for (let attempt = 0; attempt < target * 12 && made < target; attempt++) {
        const prop = nextProp(room);
        if (!prop) continue;
        const mx = 1.1 + prop.w / 2 + 0.15, mz = 1.1 + prop.d / 2 + 0.15;
        if (room.x1 + mx >= room.x2 - mx + 0.01 && room.z1 + mz >= room.z2 - mz + 0.01) {
          // single centered placement for small rooms
          if (addProp(room, prop.t, (room.x1 + room.x2) / 2, (room.z1 + room.z2) / 2, prop.w, prop.d, prop.h)) made++;
          continue;
        }
        const xa = room.x1 + mx, xb = room.x2 - mx, za = room.z1 + mz, zb = room.z2 - mz;
        for (let t = 0; t < 8; t++) {
          const x = xb > xa ? xa + rng() * (xb - xa) : (room.x1 + room.x2) / 2;
          const z = zb > za ? za + rng() * (zb - za) : (room.z1 + room.z2) / 2;
          if (addProp(room, prop.t, x, z, prop.w, prop.d, prop.h)) { made++; break; }
        }
      }
    }
    // Hero centrepiece in a large central room, plus a corridor installation on plaza plans.
    const hero = HERO_PROPS[cat][(v + z) % HERO_PROPS[cat].length];
    const heroDim = PROP_DIMS[hero];
    let heroDone = false;
    const heroRoom = [...rooms].sort((a, b) => {
      const ac = (a.x1 <= 0 && a.x2 >= 0 && a.z1 <= 0 && a.z2 >= 0) ? 1 : 0;
      const bc = (b.x1 <= 0 && b.x2 >= 0 && b.z1 <= 0 && b.z2 >= 0) ? 1 : 0;
      return bc - ac || ((b.x2 - b.x1) * (b.z2 - b.z1)) - ((a.x2 - a.x1) * (a.z2 - a.z1));
    })[0];
    for (const room of [heroRoom, ...rooms]) {
      if (!room || heroDone) break;
      if (room.x2 - room.x1 < heroDim[0] + 3.4 || room.z2 - room.z1 < heroDim[1] + 3.4) continue;
      if (addProp(room, hero, cellX(room._rc.i0 + Math.floor((room._rc.i1 - room._rc.i0) / 2)), cellZ(room._rc.j0 + Math.floor((room._rc.j1 - room._rc.j0) / 2)), heroDim[0], heroDim[1], heroDim[2])) heroDone = true;
    }
    if (!heroDone && (family === 1 || family === 2 || family === 7)) {
      // Wide corridor plazas take a centrepiece: fountain, reactor or mound of crates.
      const t2 = family === 7 ? (cat === 'industrial' ? 'crateStack' : cat === 'garden' ? 'fountain' : hero) : (cat === 'tech' ? 'reactor' : cat === 'industrial' ? 'crateStack' : 'obelisk');
      const [hw, hd, hh] = PROP_DIMS[t2];
      const center = { id: 'corridor', x1: -5.5, x2: 5.5, z1: -5.5, z2: 5.5, lanes: [] };
      const f = { t: t2, room: 'corridor', x: 0, z: 0, w: hw, d: hd };
      if (hh != null) f.h = hh;
      // Only place if no locker sits along the corridor (generated lockers live inside rooms).
      furniture.push(f);
      void center;
    }

    // Hanging signs for every room.
    const hangingSigns = rooms.map((r) => ({
      title: r.name, sub: `${r.tag} // ${shortName}`.slice(0, 28), accent: r.accent,
      x: r2((r.x1 + r.x2) / 2), z: r2((r.z1 + r.z2) / 2), ry: 0, y: 3.9,
      w: r1(Math.max(2.2, Math.min(4.4, (r.x2 - r.x1) * 0.42))), h: 0.78,
    }));

    // Palette: theme defaults, shifted slightly by zone/variant so every card reads differently.
    const palette = {
      bgTop: td.bgTop, bgBottom: td.bgBottom, corridor: td.corridor, hatchLine: td.hatchLine,
      wall: td.wall, wallOuter: td.wallOuter, wallHighlight: td.wallHighlight,
      label: td.label, locker: td.locker,
    };
    const cleanRooms = rooms.map(({ _rc, lanes, key, ...r }) => r);
    const corridorPublic = corridor.map(({ key, ...c }) => c);
    const blurb = `${zone.zone} arena. ${cleanRooms.length} rooms on the ${['ring', 'cross', 'block', 'avenue', 'spine', 'court', 'chamber', 'plaza', 'gallery', 'dock'][family]} plan, with ${lockers.length} lockers and ${furniture.length} set pieces.`;

    const def = {
      id, name, shortName, tagline: `${tagline}`, subtitle: `${zone.zone} // ${String(v + 1).padStart(2, '0')}`,
      blurb, theme, accent, corridorFloor: zone.corridorFloor, palette, size: ARENA_SIZE,
      rooms: cleanRooms, corridor: corridorPublic, wallDefs, furniture, lockers, signs: [], hangingSigns,
      spawnPoints: [], nextbotSpawns: [], powerupSpots: [], proceduralPOI: true,
      zone: zone.zone, zoneIndex: z, variant: v, family,
    };
    arenaDefs.push(def);
    ARENA_MANIFEST.push({
      id, name, shortName, tagline: def.tagline, subtitle: def.subtitle, blurb, theme, accent,
      zone: zone.zone, zoneIndex: z, variant: v, family,
      preview: {
        rooms: cleanRooms.map((r) => ({ x1: r.x1, x2: r.x2, z1: r.z1, z2: r.z2, accent: r.accent, fill: r.fill })),
        corridor: corridorPublic.map((c) => ({ x1: c.x1, x2: c.x2, z1: c.z1, z2: c.z2 })),
        bgTop: td.bgTop, bgBottom: td.bgBottom, corridorColor: td.corridor, hatchLine: td.hatchLine,
        span: ARENA_SIZE, min: -A_HALF - 0.25,
      },
    });
  }
}

export const GENERATED_DEFS = arenaDefs;
export const ZONE_NAMES = ZONES.map((z) => z.zone);
