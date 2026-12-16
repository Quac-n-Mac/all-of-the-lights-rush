// THE FOUNDRY — industrial steel mill wrapped around a molten central furnace.
// Central core + square ring corridor + eight outer halls. Pure layout data.
const WALL_H = 4.7;
const T = 0.5;

export default {
  id: 'foundry',
  name: 'THE FOUNDRY',
  shortName: 'FOUNDRY',
  tagline: 'MOLTEN STEELWORKS',
  subtitle: 'BAY 09 // NIGHT SHIFT',
  blurb: 'A blazing furnace core inside a ring corridor, ringed by coolant vaults, machine halls and scrap bays.',
  theme: 'foundry',
  accent: '#ff6a2a',
  corridorFloor: 'steel',
  palette: {
    bgTop: '#1a0e09', bgBottom: '#070504',
    corridor: '#2a201b', hatchLine: '#ffb27a',
    wall: '#d9c7b8', wallOuter: '#ffe3c4', wallHighlight: '#fff1df',
    label: '#f4e6d6', locker: '#c89a78',
  },
  rooms: [
    { id: 'furnace', name: 'FURNACE', x1: -11.0, x2: 11.0, z1: -11.0, z2: 11.0, floor: 'hazard', tag: 'F0', accent: '#ff7a33', fill: '#2a1710' },
    { id: 'coolant', name: 'COOLANT VAULT', x1: -27.25, x2: -16.5, z1: -27.25, z2: -16.5, floor: 'plate', tag: 'W1', accent: '#63d8ff', fill: '#13212b' },
    { id: 'control', name: 'CONTROL ROOM', x1: 16.5, x2: 27.25, z1: -27.25, z2: -16.5, floor: 'steel', tag: 'E1', accent: '#ffb454', fill: '#221a14' },
    { id: 'ingot', name: 'INGOT STORE', x1: -16.0, x2: 16.0, z1: -27.25, z2: -16.5, floor: 'grate', tag: 'N1', accent: '#ffd07a', fill: '#211c18' },
    { id: 'pipes', name: 'PIPE GALLERY', x1: -27.25, x2: -16.5, z1: -16.0, z2: 16.0, floor: 'grate', tag: 'W2', accent: '#7fe0e8', fill: '#111d22' },
    { id: 'turbine', name: 'TURBINE HALL', x1: 16.5, x2: 27.25, z1: -16.0, z2: 16.0, floor: 'steel', tag: 'E2', accent: '#ff9b4a', fill: '#1f1916' },
    { id: 'scrap', name: 'SCRAP BAY', x1: -27.25, x2: -16.5, z1: 16.5, z2: 27.25, floor: 'grate', tag: 'W3', accent: '#d3c1a4', fill: '#1a1817' },
    { id: 'assembly', name: 'ASSEMBLY LINE', x1: -16.0, x2: 16.0, z1: 16.5, z2: 27.25, floor: 'plate', tag: 'S1', accent: '#ffb54a', fill: '#201b16' },
    { id: 'pumps', name: 'PUMP HALL', x1: 16.5, x2: 27.25, z1: 16.5, z2: 27.25, floor: 'grate', tag: 'E3', accent: '#6fc9ff', fill: '#101c25' },
  ],
  corridor: [
    { x1: -16, x2: -11, z1: -16, z2: 16 },
    { x1: 11, x2: 16, z1: -16, z2: 16 },
    { x1: -11, x2: 11, z1: -16, z2: -11 },
    { x1: -11, x2: 11, z1: 11, z2: 16 },
  ],
  wallDefs: [
    // Outer shell.
    { axis: 'x', at: -27.75, from: -28.25, to: 28.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'x', at: 27.75, from: -28.25, to: 28.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'z', at: -27.75, from: -27.25, to: 27.25, t: 1.0, h: WALL_H, outer: true },
    { axis: 'z', at: 27.75, from: -27.25, to: 27.25, t: 1.0, h: WALL_H, outer: true },
    // Central furnace core (one 4.4m doorway per side).
    { axis: 'z', at: -11.25, from: -11.25, to: 11.25, t: T, h: WALL_H, openings: [[-2.2, 2.2]] },
    { axis: 'z', at: 11.25, from: -11.25, to: 11.25, t: T, h: WALL_H, openings: [[-2.2, 2.2]] },
    { axis: 'x', at: -11.25, from: -11.25, to: 11.25, t: T, h: WALL_H, openings: [[-2.2, 2.2]] },
    { axis: 'x', at: 11.25, from: -11.25, to: 11.25, t: T, h: WALL_H, openings: [[-2.2, 2.2]] },
    // Ring outer boundary: full side walls split the corner rooms from the side halls.
    { axis: 'z', at: -16.25, from: -27.25, to: 27.25, t: T, h: WALL_H, openings: [[-23, -19], [-2.2, 2.2], [19, 23]] },
    { axis: 'z', at: 16.25, from: -27.25, to: 27.25, t: T, h: WALL_H, openings: [[-23, -19], [-2.2, 2.2], [19, 23]] },
    // North/south boundary between ring and assembly/ingot halls.
    { axis: 'x', at: -16.25, from: -16.0, to: 16.0, t: T, h: WALL_H, openings: [[-2.5, 2.5]] },
    { axis: 'x', at: 16.25, from: -16.0, to: 16.0, t: T, h: WALL_H, openings: [[-2.5, 2.5]] },
    // Solid dividers that split corner rooms from side halls.
    { axis: 'x', at: -16.25, from: -27.25, to: -16.25, t: T, h: WALL_H },
    { axis: 'x', at: -16.25, from: 16.25, to: 27.25, t: T, h: WALL_H },
    { axis: 'x', at: 16.25, from: -27.25, to: -16.25, t: T, h: WALL_H },
    { axis: 'x', at: 16.25, from: 16.25, to: 27.25, t: T, h: WALL_H },
  ],
  furniture: [
    // FURNACE CORE — central crucible + corner machinery, lanes around all four doors stay clear.
    { t: 'furnace', room: 'furnace', x: 0, z: 0, w: 5.2, d: 5.2, h: 4.6 },
    { t: 'generator', room: 'furnace', x: -8.2, z: -8.5, w: 3.2, d: 1.7 },
    { t: 'crateStack', room: 'furnace', x: 8.3, z: -8.4, w: 1.9, d: 1.9 },
    { t: 'specimenTank', room: 'furnace', x: 8.3, z: 8.4, w: 2.2, d: 2.2, h: 3.2 },
    { t: 'barrel', room: 'furnace', x: -8.2, z: 8.3, w: 1.1, d: 1.1 },
    { t: 'barrel', room: 'furnace', x: -9.1, z: 4.2, w: 1.1, d: 1.1 },
    { t: 'crateSingle', room: 'furnace', x: 8.9, z: 4.8, w: 1.2, d: 1.2 },

    // COOLANT VAULT (NW)
    { t: 'specimenTank', room: 'coolant', x: -18.3, z: -25.6, w: 2.3, d: 2.0, h: 3.2 },
    { t: 'barrel', room: 'coolant', x: -16.95, z: -26.3, w: 1.1, d: 1.1 },
    { t: 'generator', room: 'coolant', x: -22.0, z: -25.7, w: 3.6, d: 1.7 },
    { t: 'crateStack', room: 'coolant', x: -19.2, z: -19.0, w: 1.6, d: 1.6 },
    { t: 'barrel', room: 'coolant', x: -25.2, z: -18.3, w: 1.1, d: 1.1 },
    { t: 'crateSingle', room: 'coolant', x: -24.6, z: -25.9, w: 1.2, d: 1.2 },

    // CONTROL ROOM (NE)
    { t: 'deskPod', room: 'control', x: 22.8, z: -25.6, w: 3.2, d: 1.4 },
    { t: 'deskPod', room: 'control', x: 18.6, z: -26.1, w: 3.0, d: 1.4 },
    { t: 'serverRack', room: 'control', x: 26.5, z: -17.6, w: 1.15, d: 2.6 },
    { t: 'serverRack', room: 'control', x: 26.5, z: -24.6, w: 1.15, d: 2.6 },
    { t: 'filing', room: 'control', x: 20.5, z: -26.65, w: 2.2, d: 0.9 },
    { t: 'waterCooler', room: 'control', x: 24.9, z: -26.5, w: 0.8, d: 0.8 },
    { t: 'deskPod', room: 'control', x: 21.3, z: -19.8, w: 3.0, d: 1.4 },

    // INGOT STORE (N)
    { t: 'rack', room: 'ingot', x: -12.2, z: -26.55, w: 2.2, d: 1.1 },
    { t: 'rack', room: 'ingot', x: -7.4, z: -26.55, w: 2.2, d: 1.1 },
    { t: 'rack', room: 'ingot', x: 12.4, z: -26.55, w: 2.4, d: 1.1 },
    { t: 'conveyor', room: 'ingot', x: -10.5, z: -21.0, w: 5.0, d: 1.2 },
    { t: 'crateStack', room: 'ingot', x: 11.6, z: -21.3, w: 1.8, d: 1.8 },
    { t: 'pallet', room: 'ingot', x: -11.8, z: -18.1, w: 1.8, d: 1.4 },
    { t: 'crateSingle', room: 'ingot', x: -6.2, z: -18.0, w: 1.2, d: 1.2 },
    { t: 'pallet', room: 'ingot', x: 8.2, z: -18.3, w: 1.8, d: 1.4 },
    { t: 'crateStack', room: 'ingot', x: -3.9, z: -23.3, w: 1.5, d: 1.5 },

    // PIPE GALLERY (W)
    { t: 'boiler', room: 'pipes', x: -24.5, z: 11.6, w: 2.8, d: 2.8, h: 3.3 },
    { t: 'barrel', room: 'pipes', x: -22.4, z: 13.6, w: 1.1, d: 1.1 },
    { t: 'barrel', room: 'pipes', x: -19.6, z: 12.8, w: 1.1, d: 1.1 },
    { t: 'rack', room: 'pipes', x: -26.55, z: -11.5, w: 1.0, d: 3.8 },
    { t: 'generator', room: 'pipes', x: -22.5, z: -11.8, w: 3.4, d: 1.8 },
    { t: 'shelf', room: 'pipes', x: -26.65, z: -5.0, w: 1.0, d: 3.2 },
    { t: 'crateStack', room: 'pipes', x: -19.2, z: -7.6, w: 1.6, d: 1.6 },
    { t: 'specimenTank', room: 'pipes', x: -18.2, z: 7.2, w: 2.0, d: 2.2, h: 3.2 },
    { t: 'crateSingle', room: 'pipes', x: -22.0, z: -2.2, w: 1.2, d: 1.2 },
    { t: 'barrel', room: 'pipes', x: -20.2, z: 4.4, w: 1.1, d: 1.1 },

    // TURBINE HALL (E)
    { t: 'generator', room: 'turbine', x: 21.5, z: -11.8, w: 3.6, d: 1.8 },
    { t: 'generator', room: 'turbine', x: 21.8, z: 11.8, w: 3.6, d: 1.8 },
    { t: 'serverRack', room: 'turbine', x: 26.5, z: -6.8, w: 1.15, d: 2.6 },
    { t: 'serverRack', room: 'turbine', x: 26.5, z: 7.0, w: 1.15, d: 2.6 },
    { t: 'barrel', room: 'turbine', x: 19.2, z: -8.3, w: 1.1, d: 1.1 },
    { t: 'barrel', room: 'turbine', x: 19.2, z: 8.2, w: 1.1, d: 1.1 },
    { t: 'conveyor', room: 'turbine', x: 23.2, z: -5.5, w: 1.2, d: 3.8 },
    { t: 'crateStack', room: 'turbine', x: 24.6, z: -12.9, w: 1.5, d: 1.5 },

    // SCRAP BAY (SW)
    { t: 'crateStack', room: 'scrap', x: -18.6, z: 26.1, w: 2.2, d: 1.8, h: 2.2 },
    { t: 'crateStack', room: 'scrap', x: -23.7, z: 26.0, w: 1.9, d: 1.9 },
    { t: 'rack', room: 'scrap', x: -20.2, z: 18.0, w: 2.4, d: 0.9 },
    { t: 'pallet', room: 'scrap', x: -21.0, z: 23.5, w: 1.8, d: 1.4 },
    { t: 'crateSingle', room: 'scrap', x: -18.4, z: 24.6, w: 1.2, d: 1.2 },
    { t: 'barrel', room: 'scrap', x: -22.8, z: 18.3, w: 1.1, d: 1.1 },
    { t: 'rack', room: 'scrap', x: -26.55, z: 18.3, w: 1.0, d: 2.6 },
    { t: 'shelf', room: 'scrap', x: -25.0, z: 18.1, w: 2.4, d: 0.9 },

    // ASSEMBLY LINE (S)
    { t: 'conveyor', room: 'assembly', x: 8.4, z: 22.4, w: 5.4, d: 1.3 },
    { t: 'conveyor', room: 'assembly', x: -9.6, z: 19.2, w: 4.8, d: 1.25 },
    { t: 'pallet', room: 'assembly', x: 12.8, z: 25.7, w: 1.8, d: 1.4 },
    { t: 'crateStack', room: 'assembly', x: 12.8, z: 18.4, w: 1.8, d: 1.8 },
    { t: 'labBench', room: 'assembly', x: -12.6, z: 24.8, w: 3.0, d: 1.2 },
    { t: 'crateSingle', room: 'assembly', x: -12.4, z: 21.3, w: 1.2, d: 1.2 },
    { t: 'crateStack', room: 'assembly', x: 2.8, z: 25.9, w: 1.6, d: 1.6 },
    { t: 'barrel', room: 'assembly', x: 14.6, z: 26.1, w: 1.1, d: 1.1 },

    // PUMP HALL (SE)
    { t: 'boiler', room: 'pumps', x: 24.6, z: 17.8, w: 2.6, d: 2.6, h: 3.2 },
    { t: 'generator', room: 'pumps', x: 20.8, z: 26.0, w: 3.6, d: 1.8 },
    { t: 'washerRow', room: 'pumps', x: 19.2, z: 18.2, w: 3.6, d: 1.2 },
    { t: 'barrel', room: 'pumps', x: 17.4, z: 25.9, w: 1.1, d: 1.1 },
    { t: 'barrel', room: 'pumps', x: 22.6, z: 19.8, w: 1.1, d: 1.1 },
    { t: 'crateStack', room: 'pumps', x: 18.2, z: 24.8, w: 1.5, d: 1.5 },
  ],
  lockers: [
    { room: 'coolant', x: -26.92, z: -21.5, f: [1, 0] },
    { room: 'control', x: 26.92, z: -21.5, f: [-1, 0] },
    { room: 'ingot', x: 4.0, z: -26.92, f: [0, 1] },
    { room: 'pipes', x: -26.92, z: 0.0, f: [1, 0] },
    { room: 'turbine', x: 26.92, z: 0.0, f: [-1, 0] },
    { room: 'scrap', x: -26.92, z: 21.5, f: [1, 0] },
    { room: 'assembly', x: -4.0, z: 26.92, f: [0, -1] },
    { room: 'pumps', x: 26.92, z: 22.4, f: [-1, 0] },
  ],
  spawnPoints: [
    // Ring corridor mids
    { x: 13.5, z: 0 }, { x: -13.5, z: 0 }, { x: 0, z: 13.5 }, { x: 0, z: -13.5 },
    // Outer halls
    { x: -21.2, z: -21.3 }, { x: 21.0, z: -21.5 }, { x: 0, z: -22.0 }, { x: -9.0, z: -22.7 },
    { x: -21.8, z: -5.6 }, { x: 21.5, z: 1.2 }, { x: -7.0, z: 22.9 }, { x: -20.8, z: 21.0 },
    { x: 20.3, z: 21.5 }, { x: 7.8, z: 25.2 }, { x: 25.1, z: -4.2 }, { x: -23.0, z: -14.0 },
  ],
  nextbotSpawns: [
    { x: 13.5, z: 13.5 }, { x: -13.5, z: -13.5 }, { x: 13.5, z: -13.5 }, { x: -13.5, z: 13.5 },
  ],
  powerupSpots: [
    { x: 0, z: -8.0 }, { x: 7.6, z: 0.5 }, { x: -7.6, z: 0.5 },
    { x: -19.6, z: -21.4 }, { x: 20.0, z: -23.5 }, { x: -8.2, z: -25.0 }, { x: 11.0, z: -24.0 },
    { x: -23.5, z: 4.8 }, { x: 25.1, z: -3.0 }, { x: -18.3, z: 21.5 }, { x: 0, z: 22.8 },
    { x: 21.8, z: 22.2 }, { x: -13.5, z: 8.0 }, { x: 8.0, z: 13.5 },
  ],
  signs: [
    { title: 'COOLANT VAULT', sub: 'BAY W1 // COOLANT LOOP', accent: '#63d8ff', x: -27.18, y: 3.72, z: -24.4, ry: Math.PI / 2, w: 2.75 },
    { title: 'CONTROL ROOM', sub: 'BAY E1 // SHIFT DESK', accent: '#ffb454', x: 27.18, y: 3.72, z: -24.2, ry: -Math.PI / 2, w: 2.75 },
    { title: 'INGOT STORE', sub: 'BAY N1 // RAW STOCK', accent: '#ffd07a', x: -9.6, y: 3.72, z: -27.18, ry: 0, w: 2.75 },
    { title: 'PIPE GALLERY', sub: 'BAY W2 // STEAM RUN', accent: '#7fe0e8', x: -27.18, y: 3.72, z: 6.4, ry: Math.PI / 2, w: 2.75 },
    { title: 'TURBINE HALL', sub: 'BAY E2 // GENERATION', accent: '#ff9b4a', x: 27.18, y: 3.72, z: -4.2, ry: -Math.PI / 2, w: 2.75 },
    { title: 'SCRAP BAY', sub: 'BAY W3 // SALVAGE', accent: '#d3c1a4', x: -21.5, y: 3.72, z: 27.18, ry: Math.PI, w: 2.75 },
    { title: 'ASSEMBLY LINE', sub: 'BAY S1 // FINISHING', accent: '#ffb54a', x: 7.8, y: 3.72, z: 27.18, ry: Math.PI, w: 2.75 },
    { title: 'PUMP HALL', sub: 'BAY E3 // PRESSURE', accent: '#6fc9ff', x: 20.8, y: 3.72, z: 27.18, ry: Math.PI, w: 2.75 },
    { title: 'FURNACE', sub: 'CORE F0 // DO NOT ENTER', accent: '#ff7a33', x: -6.4, y: 3.72, z: -10.93, ry: 0, w: 2.6 },
    { title: 'FURNACE', sub: 'CORE F0 // MOLTEN CORE', accent: '#ff7a33', x: 6.4, y: 3.72, z: 10.93, ry: Math.PI, w: 2.6 },
  ],
  hangingSigns: [
    { title: '▲ FURNACE RING', sub: 'MELTDOWN DECK // CORE AHEAD', accent: '#ff8f4d', x: 0, z: -13.5, ry: 0, w: 3.8, h: 0.82 },
    { title: '▼ FURNACE RING', sub: 'ASSEMBLY · PUMP HALL', accent: '#ff8f4d', x: 0, z: 13.5, ry: Math.PI, w: 3.8, h: 0.82 },
    { title: 'PIPE GALLERY', sub: 'WEST SERVICE RING', accent: '#7fe0e8', x: -13.5, z: 0, ry: Math.PI / 2, w: 3.6, h: 0.82 },
    { title: 'TURBINE HALL', sub: 'EAST SERVICE RING', accent: '#ff9b4a', x: 13.5, z: 0, ry: -Math.PI / 2, w: 3.6, h: 0.82 },
  ],
};
