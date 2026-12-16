// Pure-Node gameplay checks for every arena: spawns, bots, lockers, custom Nextbot,
// round completion and map switching through HostSim + snapshot packing.
import { HostSim, packSnapshot, unpackSnapshot } from '../src/sim.js';
import {
  ORBS_TO_WIN, MAP_IDS, getMap, setActiveMap, getActiveMap, LOCKERS, SPAWN_POINTS, NEXTBOT_SPAWNS,
  POWERUP_SPOTS, FLOOR_SPOTS, isFree, findPath,
} from '../src/map.js';

let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else { failed++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const sleep = () => {};
const hostId = 'host-test';

function freshOnMap(mapId) {
  const sim = new HostSim(mapId);
  sim.ensurePlayer(hostId, 'TESTER');
  sim.ensurePlayer('p-other', 'OTHER');
  return sim;
}

for (const mapId of MAP_IDS) {
  const map = getMap(mapId);
  const sim = freshOnMap(mapId);
  check(`${mapId}: constructor map`, sim.mapId === mapId && getActiveMap().id === mapId);
  check(`${mapId}: one AI nextbot + human bots`, sim.getNextbots().length === 1 && sim.getHumans().length >= 4);
  check(`${mapId}: active orbs spawned`, sim.orbs.length === 6 && sim.pups.length >= 1);
  check(`${mapId}: primary nextbot spawn is free`, isFree(NEXTBOT_SPAWNS[0].x, NEXTBOT_SPAWNS[0].z, 0.64));
  for (const p of sim.players.values()) {
    check(`${mapId}: ${p.id} spawned free`, isFree(p.x, p.z, 0.4), `(${p.x},${p.z})`);
    check(`${mapId}: ${p.id} in bounds`, Math.abs(p.x) <= map.bound + 1e-6 && Math.abs(p.z) <= map.bound + 1e-6);
  }
  for (const o of sim.orbs) check(`${mapId}: orb ${o.id} clear`, isFree(o.x, o.z, 0.2));
  for (const u of sim.pups) check(`${mapId}: pup ${u.id} clear`, isFree(u.x, u.z, 0.2));

  // Pathing: every locker front reachable from first free spawn on this map.
  const start = SPAWN_POINTS.find((s) => s.free);
  for (const l of map.lockers) {
    const path = findPath(start.x, start.z, l.frontX, l.frontZ, start.y, l.y);
    const end = path[path.length - 1];
    check(`${mapId}: path to locker ${l.id}`, path.length > 0 && Math.hypot(end.x - l.frontX, end.z - l.frontZ) < 0.8,
      `${path.length} steps, end (${end.x.toFixed(1)},${end.z.toFixed(1)})`);
  }

  // Snapshot carries map id.
  const raw = packSnapshot(sim, hostId, 3);
  check(`${mapId}: snapshot mp field`, raw.mp === mapId);
  const dec = unpackSnapshot(raw);
  check(`${mapId}: unpack preserves map`, dec.mapId === mapId);
  const adopted = new HostSim('annex');
  adopted.adopt(dec);
  check(`${mapId}: adopt switches map + active facade`, adopted.mapId === mapId && getActiveMap().id === mapId);
  check(`${mapId}: adopt keeps players/orbs`, adopted.players.size === sim.players.size && adopted.orbs.length === sim.orbs.length);

  // Locker enter / exit as a human player.
  const me = sim.players.get(hostId);
  const lk = map.lockers[1];
  sim.handleState({ i: hostId, n: 'TESTER', x: lk.frontX, z: lk.frontZ, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
  const entered = sim.handleLocker(hostId, lk.id);
  check(`${mapId}: locker enter accepted`, entered && me.hidden === lk.id);
  const other = sim.players.get('p-other');
  sim.handleState({ i: 'p-other', n: 'OTHER', x: lk.frontX, z: lk.frontZ, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
  check(`${mapId}: duplicate locker rejected`, !sim.handleLocker('p-other', lk.id));
  const beforeExit = { x: me.x, z: me.z };
  sim.handleLocker(hostId, -1);
  check(`${mapId}: locker exit at out point`, me.hidden === -1 && Math.abs(me.x - lk.outX) < 0.01 && Math.abs(me.z - lk.outZ) < 0.01,
    `before (${beforeExit.x.toFixed(2)},${beforeExit.z.toFixed(2)}) out (${lk.outX.toFixed(2)},${lk.outZ.toFixed(2)})`);

  // Custom image -> Nextbot, persists across map change, then clears.
  const custom = sim.applyCustom(me, 'https://example.com/wide.png');
  check(`${mapId}: custom image makes nextbot`, custom && me.kind === 1 && me.img === 'https://example.com/wide.png');
  check(`${mapId}: custom nextbot placed free`, isFree(me.x, me.z, 0.62) || me.hidden >= 0, `(${me.x},${me.z})`);

  // Bots must navigate this geometry (no permanent stall).
  const startPos = new Map([...sim.players.values()].map((p) => [p.id, { x: p.x, z: p.z }]));
  for (let i = 0; i < 180; i++) sim.update(1 / 30); // 6 seconds
  let movedHumans = 0, movedNb = 0;
  for (const p of sim.players.values()) {
    const s = startPos.get(p.id);
    const moved = Math.hypot(p.x - s.x, p.z - s.z);
    if (p.isBot && p.kind === 0 && moved > 1.0) movedHumans++;
    if (p.isBot && p.kind === 1 && (moved > 0.8 || p.path.length > 0)) movedNb++;
    check(`${mapId}: ${p.id} stays in bounds after sim`, Math.abs(p.x) <= map.bound + 0.05 && Math.abs(p.z) <= map.bound + 0.05);
    check(`${mapId}: ${p.id} not inside wall after sim`, !p.isBot || isFree(p.x, p.z, 0.25), `(${p.x.toFixed(1)},${p.z.toFixed(1)})`);
  }
  check(`${mapId}: human bots navigate`, movedHumans >= 1, `moved ${movedHumans}`);
  check(`${mapId}: nextbot AI navigates`, movedNb >= 1, `moved ${movedNb}`);
  check(`${mapId}: orbs still valid during round`, sim.orbs.every((o) => Number.isFinite(o.x) && isFree(o.x, o.z, 0.15)));

  // Complete a round by collecting 30 cores with a human player (disable tags via hidden? drive directly).
  sim.phase = 'playing';
  const human = sim.players.get(hostId);
  human.kind = 0; human.img = ''; human.custom = false; human.hidden = -1; human.invuln = 0;
  // Park all nextbots far away & stunned so they cannot interfere while collecting.
  for (const q of sim.players.values()) {
    if (q.kind === 1) { q.stun = 999; q.path = []; q.vx = 0; q.vz = 0; }
  }
  let guard = 0;
  while (sim.phase === 'playing' && guard++ < 200) {
    const orb = sim.orbs[0];
    if (!orb) break;
    // Keep active nextbot AI away from the test human so no accidental tag during orb sweeps.
    for (const q of sim.players.values()) if (q.kind === 1) { q.x = NEXTBOT_SPAWNS[0].x; q.z = NEXTBOT_SPAWNS[0].z; q.vx = 0; q.vz = 0; q.stun = 999; }
    human.x = orb.x; human.z = orb.z; human.y = orb.y || 0; human.hidden = -1; human.invuln = 0;
    sim.update(1 / 30);
  }
  check(`${mapId}: round completed by humans`, sim.phase === 'ended' && sim.winner === 'humans' && sim.collected >= ORBS_TO_WIN,
    `collected ${sim.collected}, phase ${sim.phase}, winner ${sim.winner}`);
  const rawEnd = packSnapshot(sim, hostId, 9);
  const decEnd = unpackSnapshot(rawEnd);
  check(`${mapId}: ended snapshot fields`, rawEnd.ph === 1 && decEnd.phase === 'ended' && decEnd.mapId === mapId && decEnd.winner === 'humans');

  // Auto next round on the same map preserves custom-mode players.
  const customBefore = [...sim.players.values()].filter((p) => p.img).map((p) => p.id);
  sim.time = sim.endedUntil + 0.1;
  sim.update(1 / 30);
  check(`${mapId}: auto next round on same map`, sim.phase === 'playing' && sim.mapId === mapId && sim.round >= 2,
    `round ${sim.round}`);
  for (const id of customBefore) {
    const p = sim.players.get(id);
    check(`${mapId}: custom player ${id} stays nextbot next round`, p && p.kind === 1 && p.img === 'https://example.com/wide.png');
  }
  // All active entities on fresh round should be placed in the current map.
  for (const p of sim.players.values()) check(`${mapId}: next-round ${p.id} spawn free`, isFree(p.x, p.z, 0.35), `(${p.x},${p.z})`);
}

// ---- Shared-room map switching edge cases ----
const sim = new HostSim('annex');
sim.ensurePlayer(hostId, 'TESTER');
sim.ensurePlayer('p-other', 'OTHER');
const me = sim.players.get(hostId);
sim.applyCustom(me, 'https://example.com/a.png');
const prevWins = { ...sim.wins };
sim.wins.humans = 2; sim.wins.nextbots = 1;
const r0 = sim.round;
check('changeMap rejects same map', sim.changeMap('annex') === false && sim.round === r0);
check('changeMap rejects unknown map', sim.changeMap('nope') === false && sim.mapId === 'annex' && sim.round === r0);
const changed = sim.changeMap('foundry');
check('changeMap applies and increments round', changed && sim.mapId === 'foundry' && sim.round === r0 + 1 && getActiveMap().id === 'foundry');
check('changeMap preserves wins', sim.wins.humans === 2 && sim.wins.nextbots === 1);
check('changeMap resets collected and spawns fresh orbs', sim.collected === 0 && sim.orbs.length === 6 && sim.pups.length >= 1 && sim.phase === 'playing');
check('changeMap emits FOUNDRY round event', sim.events.some((e) => e.k === 'round' && /FOUNDRY/.test(e.text)));
for (const p of sim.players.values()) check('changeMap respawns free', isFree(p.x, p.z, 0.35), `${p.id} (${p.x},${p.z})`);
check('custom persists through changeMap', sim.players.get(hostId).kind === 1 && sim.players.get(hostId).img.endsWith('a.png'));

// Switch again while round ended (host/round flow reset).
sim.endRound('nextbots');
check('ended round recorded', sim.phase === 'ended' && sim.winner === 'nextbots');
const rEnded = sim.round;
const changedWhileEnded = sim.changeMap('atrium');
check('changeMap during ended starts playing', changedWhileEnded && sim.mapId === 'atrium' && sim.round === rEnded + 1 && sim.phase === 'playing');
check('winner cleared on map change', sim.winner === '' && sim.collected === 0);
check('changed-while-ended spawns free on atrium', [...sim.players.values()].every((p) => isFree(p.x, p.z, 0.35)));

// Two rapid map switches keep facade + round consistent.
sim.changeMap('annex');
sim.changeMap('foundry');
const raw = packSnapshot(sim, hostId, 1);
check('rapid switches final map', raw.mp === 'foundry' && sim.round === rEnded + 3 && getActiveMap().id === 'foundry', `round ${sim.round} want ${rEnded + 3}`);
const decoded = unpackSnapshot(raw);
check('numeric/unknown mp normalizes to annex',
  unpackSnapshot({ ...raw, mp: 'bogus' }).mapId === 'annex' && unpackSnapshot({ ...raw, mp: 123 }).mapId === 'annex');

// Nextbot-win round also completes and advances on a non-annex map.
const sim2 = freshOnMap('atrium');
for (const p of sim2.players.values()) if (p.kind === 0) p.hidden = -1;
for (const p of sim2.players.values()) if (p.kind === 0) { p.kind = 1; p.hidden = -1; }
sim2.update(1 / 30);
check('nextbots win when no humans on atrium', sim2.phase === 'ended' && sim2.winner === 'nextbots');

// Restore default facade so subsequent tests/imports start clean.
setActiveMap('annex');
check('facade restored to annex', getActiveMap().id === 'annex' && LOCKERS[0].room === 'archive' && FLOOR_SPOTS.length > 1000 && POWERUP_SPOTS.length >= 12);

console.log(`\nsim-maps-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
