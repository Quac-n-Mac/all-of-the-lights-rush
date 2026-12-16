// THE ANNEX — sealed research annex (original arena). Pure layout data.
const WALL_H = 4.7;

export default {
  id: 'annex',
  name: 'THE ANNEX',
  shortName: 'ANNEX',
  tagline: 'SEALED RESEARCH ANNEX',
  subtitle: 'SECTOR 7 // ORIGINAL ARENA',
  blurb: 'The original sealed research annex. Eight themed rooms around a brass-inlaid cross corridor.',
  theme: 'annex',
  accent: '#ff8a5c',
  corridorFloor: 'terrazzo',
  palette: {
    bgTop: '#0c1118', bgBottom: '#080b10',
    corridor: '#1b232e', hatchLine: '#ffffff',
    wall: '#8392a4', wallOuter: '#ccd5e0', wallHighlight: '#ffffff',
    label: '#dbe4f0', locker: '#778b9b',
  },
  rooms: [
    { id: 'archive', name: 'ARCHIVE', x1: -27.25, x2: -15.5, z1: -27.25, z2: -4.5, floor: 'wood', tag: 'A1', accent: '#ffb56b', fill: '#151c23' },
    { id: 'storage', name: 'STORAGE', x1: -15.0, x2: -4.5, z1: -27.25, z2: -4.5, floor: 'concrete', tag: 'A2', accent: '#9fb2c6', fill: '#121920' },
    { id: 'lounge', name: 'LOUNGE', x1: 4.5, x2: 27.25, z1: -27.25, z2: -15.5, floor: 'carpet', tag: 'B1', accent: '#ff8a6a', fill: '#171d24' },
    { id: 'kitchen', name: 'KITCHEN', x1: 4.5, x2: 27.25, z1: -15.0, z2: -4.5, floor: 'checker', tag: 'B2', accent: '#ffd27a', fill: '#141c22' },
    { id: 'dorms', name: 'DORMS', x1: -27.25, x2: -4.5, z1: 4.5, z2: 15.0, floor: 'carpet', tag: 'C1', accent: '#b9a8ff', fill: '#161b24' },
    { id: 'utility', name: 'UTILITY', x1: -27.25, x2: -4.5, z1: 15.5, z2: 27.25, floor: 'concrete', tag: 'C2', accent: '#8fb5c9', fill: '#11181f' },
    { id: 'office', name: 'OFFICE', x1: 4.5, x2: 15.0, z1: 4.5, z2: 27.25, floor: 'carpet', tag: 'D1', accent: '#8ad9ff', fill: '#131b25' },
    { id: 'lab', name: 'LAB', x1: 15.5, x2: 27.25, z1: 4.5, z2: 27.25, floor: 'tile', tag: 'D2', accent: '#ff6b7d', fill: '#141c23' },
  ],
  corridor: [
    { x1: -4, x2: 4, z1: -27.25, z2: 27.25 },
    { x1: -27.25, x2: 27.25, z1: -4, z2: 4 },
  ],
  wallDefs: [
    { axis: 'x', at: -27.75, from: -28.25, to: 28.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'x', at: 27.75, from: -28.25, to: 28.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'z', at: -27.75, from: -27.25, to: 27.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'z', at: 27.75, from: -27.25, to: 27.25, t: 1.0, h: WALL_H, outer: true },
    // Corridor edges.
    { axis: 'z', at: -4.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-21.5, -17.5]] },
    { axis: 'z', at: -4.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[19, 23]] },
    { axis: 'z', at: 4.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-21.5, -17.5]] },
    { axis: 'z', at: 4.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[10, 14], [19, 23]] },
    { axis: 'x', at: -4.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-21.5, -17.5]] },
    { axis: 'x', at: -4.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[8, 12], [19, 23]] },
    { axis: 'x', at: 4.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-21.5, -17.5], [-11, -7]] },
    { axis: 'x', at: 4.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[7.5, 11.5]] },
    // Room dividers.
    { axis: 'z', at: -15.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-11, -7]] },
    { axis: 'x', at: -15.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[8, 12]] },
    { axis: 'x', at: 15.25, from: -27.25, to: -4.0, t: 0.5, h: WALL_H, openings: [[-11, -7]] },
    { axis: 'z', at: 15.25, from: 4.0, to: 27.25, t: 0.5, h: WALL_H, openings: [[8, 12]] },
  ],
  furniture: [
    // ARCHIVE
    { t: 'shelf', room: 'archive', x: -26.65, z: -21.6, w: 1.0, d: 4.8 },
    { t: 'shelf', room: 'archive', x: -26.65, z: -14.8, w: 1.0, d: 4.4 },
    { t: 'shelf', room: 'archive', x: -21.1, z: -26.65, w: 4.6, d: 1.0 },
    { t: 'table', room: 'archive', x: -20.4, z: -16.2, w: 3.6, d: 1.6, h: 0.9 },
    { t: 'cabinet', room: 'archive', x: -17.5, z: -26.65, w: 1.8, d: 0.9 },
    { t: 'crateStack', room: 'archive', x: -24.5, z: -12.8, w: 1.4, d: 1.4 },

    // STORAGE
    { t: 'rack', room: 'storage', x: -13.7, z: -26.55, w: 2.0, d: 1.1 },
    { t: 'rack', room: 'storage', x: -8.2, z: -26.55, w: 2.4, d: 1.1 },
    { t: 'rack', room: 'storage', x: -14.25, z: -15.4, w: 1.0, d: 3.6 },
    { t: 'crateStack', room: 'storage', x: -8.2, z: -12.0, w: 1.7, d: 1.7 },
    { t: 'pallet', room: 'storage', x: -9.5, z: -8.5, w: 1.8, d: 1.4 },
    { t: 'crateSingle', room: 'storage', x: -13.0, z: -20.2, w: 1.2, d: 1.2 },

    // LOUNGE
    { t: 'sofa', room: 'lounge', x: 19.5, z: -26.55, w: 6.2, d: 1.15 },
    { t: 'sofa', room: 'lounge', x: 26.5, z: -23.2, w: 1.15, d: 5.4 },
    { t: 'coffeeTable', room: 'lounge', x: 20.5, z: -22.2, w: 3.2, d: 1.5, h: 0.55 },
    { t: 'arcade', room: 'lounge', x: 6.2, z: -26.3, w: 1.3, d: 1.0 },
    { t: 'arcade', room: 'lounge', x: 7.9, z: -26.3, w: 1.3, d: 1.0 },
    { t: 'tvUnit', room: 'lounge', x: 12.0, z: -26.9, w: 4.2, d: 0.55, collide: false },
    { t: 'vending', room: 'lounge', x: 15.8, z: -15.95, w: 1.15, d: 0.85 },

    // KITCHEN
    { t: 'counter', room: 'kitchen', x: 19.0, z: -14.4, w: 12.4, d: 1.05 },
    { t: 'fridge', room: 'kitchen', x: 26.35, z: -9.5, w: 1.15, d: 1.8 },
    { t: 'island', room: 'kitchen', x: 15.5, z: -9.0, w: 3.6, d: 1.2, h: 0.95 },
    { t: 'prepTable', room: 'kitchen', x: 6.4, z: -14.35, w: 2.4, d: 0.9 },

    // DORMS
    { t: 'bunk', room: 'dorms', x: -25.9, z: 7.4, w: 1.9, d: 3.6 },
    { t: 'bunk', room: 'dorms', x: -25.9, z: 12.0, w: 1.9, d: 3.6 },
    { t: 'bed', room: 'dorms', x: -12.4, z: 13.1, w: 2.0, d: 3.2 },
    { t: 'wardrobe', room: 'dorms', x: -14.2, z: 4.98, w: 2.2, d: 0.9 },
    { t: 'desk', room: 'dorms', x: -18.0, z: 14.45, w: 3.0, d: 0.95 },

    // UTILITY
    { t: 'boiler', room: 'utility', x: -24.7, z: 23.4, w: 2.8, d: 2.8, h: 3.3 },
    { t: 'generator', room: 'utility', x: -18.4, z: 25.9, w: 3.8, d: 1.9 },
    { t: 'washerRow', room: 'utility', x: -16.0, z: 16.35, w: 4.2, d: 1.2 },
    { t: 'crateStack', room: 'utility', x: -8.0, z: 25.9, w: 2.2, d: 1.7 },

    // OFFICE
    { t: 'deskPod', room: 'office', x: 12.5, z: 15.3, w: 3.2, d: 1.4 },
    { t: 'deskPod', room: 'office', x: 12.5, z: 19.4, w: 3.2, d: 1.4 },
    { t: 'deskPod', room: 'office', x: 12.5, z: 23.7, w: 3.2, d: 1.4 },
    { t: 'deskPod', room: 'office', x: 7.2, z: 16.2, w: 3.0, d: 1.4 },
    { t: 'filing', room: 'office', x: 7.8, z: 26.65, w: 2.4, d: 0.9 },
    { t: 'filing', room: 'office', x: 11.2, z: 26.65, w: 2.0, d: 0.9 },
    { t: 'waterCooler', room: 'office', x: 5.25, z: 26.5, w: 0.8, d: 0.8 },

    // LAB
    { t: 'labBench', room: 'lab', x: 19.0, z: 11.2, w: 1.4, d: 3.8 },
    { t: 'labBench', room: 'lab', x: 25.6, z: 5.35, w: 3.0, d: 1.1 },
    { t: 'labBench', room: 'lab', x: 26.6, z: 9.8, w: 1.15, d: 3.2 },
    { t: 'labBench', room: 'lab', x: 17.2, z: 22.8, w: 3.2, d: 1.3 },
    { t: 'specimenTank', room: 'lab', x: 21.6, z: 25.3, w: 2.4, d: 2.4, h: 3.4 },
    { t: 'serverRack', room: 'lab', x: 26.6, z: 17.5, w: 1.15, d: 2.6 },
    { t: 'serverRack', room: 'lab', x: 26.6, z: 20.8, w: 1.15, d: 2.6 },
    { t: 'barrel', room: 'lab', x: 16.3, z: 25.9, w: 1.1, d: 1.1 },

    // CENTRAL CROSS CORRIDOR
    { t: 'planter', room: 'hub', x: 3.3, z: -3.3, w: 1.0, d: 1.0 },
    { t: 'planter', room: 'hub', x: 3.3, z: 3.3, w: 1.0, d: 1.0 },
    { t: 'planter', room: 'hub', x: -3.3, z: 3.3, w: 1.0, d: 1.0 },
    { t: 'planter', room: 'hub', x: -3.3, z: -3.3, w: 1.0, d: 1.0 },
    { t: 'bench', room: 'corridor', x: 3.48, z: -8.6, w: 0.82, d: 2.6 },
    { t: 'bench', room: 'corridor', x: -3.48, z: 9.0, w: 0.82, d: 2.6 },
    { t: 'bench', room: 'corridor', x: 14.6, z: 3.48, w: 2.6, d: 0.82 },
    { t: 'vending', room: 'corridor', x: -9.5, z: -3.48, w: 1.15, d: 0.82 },
    { t: 'planter', room: 'corridor', x: 3.1, z: -26.0, w: 1.1, d: 1.1 },
    { t: 'planter', room: 'corridor', x: -3.1, z: 26.0, w: 1.1, d: 1.1 },
  ],
  lockers: [
    { room: 'archive', x: -26.92, z: -8.4, f: [1, 0] },
    { room: 'storage', x: -11.0, z: -26.91, f: [0, 1] },
    { room: 'lounge', x: 26.91, z: -17.7, f: [-1, 0] },
    { room: 'kitchen', x: 26.91, z: -6.2, f: [-1, 0] },
    { room: 'dorms', x: -23.2, z: 4.83, f: [0, 1] },
    { room: 'utility', x: -21.8, z: 26.91, f: [0, -1] },
    { room: 'office', x: 14.675, z: 13.3, f: [-1, 0] },
    { room: 'lab', x: 26.91, z: 24.4, f: [-1, 0] },
  ],
  spawnPoints: [
    { x: 0, z: 10.5 }, { x: 0, z: -10.5 }, { x: -10.5, z: 0 }, { x: 10.5, z: 0 },
    { x: -21.0, z: -6.6 }, { x: -8.0, z: -23.2 }, { x: 7.2, z: -19.2 }, { x: 23.0, z: -12.0 },
    { x: -21.2, z: 9.6 }, { x: -7.2, z: 21.8 }, { x: 5.6, z: 6.6 }, { x: 23.2, z: 15.2 },
    { x: -19.0, z: -19.0 }, { x: -14.0, z: 0.5 }, { x: 14.8, z: -1.4 }, { x: 23.8, z: 22.0 },
  ],
  nextbotSpawns: [
    { x: 23.2, z: 19.3 }, { x: 19.5, z: 20.2 }, { x: 24.6, z: 15.6 }, { x: 12.8, z: 25.5 },
  ],
  powerupSpots: [
    { x: 0.2, z: 0.2 }, { x: -18.2, z: -20.2 }, { x: -11.0, z: -14.8 }, { x: 13.2, z: -19.4 },
    { x: 23.6, z: -12.2 }, { x: -19.0, z: 10.4 }, { x: -6.2, z: 21.6 }, { x: 8.5, z: 21.5 },
    { x: 22.6, z: 17.0 }, { x: -1.2, z: -14.0 }, { x: 1.4, z: 14.0 }, { x: 17.0, z: -1.2 },
  ],
  // Signage for the Annex is authored directly in env.js (kept pixel-identical to the original build).
  signs: [],
  hangingSigns: [],
};
