// GM MALLPARKING — imported gm_mallparking map (Sketchfab / Source rip) at real-world proportions.
// Coordinates: x = east, z = south, y = up. Arena size 256 m; the 251 x 137 m model sits centred inside
// (garage ceiling ~3.3 m, upper mall floor ~4.44 m, upper deck ~5.6 m, lower floor ~-4.5 m).
// Collision (y-banded solidBoxes), ramps and floor heights come from the generated
// src/maps/gmmallparkingCollision.js (tools/mallparking/layout.mjs reads public/models/mallparking.glb).
// Gameplay placement (rooms, lockers, spawns, Nextbot spawns, powerups) comes from
// src/maps/gmmallparkingPOI.js, authored in the base GLB frame and converted to the final scale here.
import {
  SCALE, SIZE, BOUNDS, LEVELS, RAMPS, STEP_UP,
  solidBoxes, floorAt, floorLevelsAt,
} from './gmmallparkingCollision.js';
import { buildMallPOIs } from './gmmallparkingPOI.js';

// Build the POI set in final map metres, snapping every y to the floor of the level under its hint.
const poi = buildMallPOIs({ scale: SCALE, floorAt });

const gmmallparking = {
  id: 'gmmallparking',
  name: 'GM MALLPARKING',
  shortName: 'MALL PARKING',
  tagline: 'DEAD MALL · PARKING DECK',
  subtitle: 'IMPORTED GM_MALLPARKING',
  blurb: 'The real gm_mallparking map at true-to-life scale: a dead shopping mall concourse, food court, cinema row, service corridors, parking decks and a lower level, all built from the imported 3D map with restored Source textures, ramps between floors and dark garage lighting.',
  theme: 'gmmallparking',
  accent: '#ffb347',
  category: 'featured',
  navmap: false,
  proceduralPOI: false,
  featured: 'gmmallparking',
  size: SIZE,
  playerRadius: 0.34, // tighter player capsule so normal doors and stairwells fit at real mall scale
  corridorFloor: 'concrete',
  palette: {
    bgTop: '#2a4a7a', bgBottom: '#e2cfae', corridor: '#4a4f57', hatchLine: '#ffd24a',
    wall: '#9a958b', wallOuter: '#6d6a62', wallHighlight: '#ffe6c0', label: '#f2eee6',
    locker: '#8d9aa6', accent: '#ffb347',
  },
  rooms: poi.rooms,
  corridor: poi.corridor,
  // The imported model's own walls are all in solidBoxes; no extra line walls are needed.
  wallDefs: [],
  solidBoxes,
  signs: poi.signs,
  hangingSigns: poi.hangingSigns,
  lockers: poi.lockers,
  furniture: poi.furniture,
  spawnPoints: poi.spawnPoints,
  nextbotSpawns: poi.nextbotSpawns,
  powerupSpots: poi.powerupSpots,
  // Multi-level floor: movers follow floorAt(x, z, yRef); nav marks a cell walkable when any level is free.
  floorAt,
  floorLevelsAt,
  // Data used by the bespoke scene builder (src/mallParking.js) and by layout/debug tools.
  mall: {
    model: 'models/mallparking.glb',
    scale: SCALE,
    position: [0, 0, 0],
    bounds: BOUNDS,
    levels: LEVELS,
    ramps: RAMPS,
    stepUp: STEP_UP,
    floorY: 0,
  },
  decor: null,
};

export default gmmallparking;
