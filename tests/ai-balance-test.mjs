// AI balance + feature checks for HostSim: win rate with the host human-bot AI driving the
// simulated player (plus 3 human NPC bots) against Nextbots, mid-round joiners spawning as
// Nextbots, and water physics (wade / swim).
// Run: node tests/ai-balance-test.mjs
import { HostSim, stepHuman, NEXTBOT_SPEED, HUMAN_RUN, SWIM_DEPTH, MID_ROUND_JOIN_GRACE } from '../src/sim.js';
import { setActiveMap, isFree, FLOOR_SPOTS } from '../src/map.js';

let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else { failed++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

// Seeded RNG so the balance figure is repeatable run to run.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// ---------------------------------------------------------------------------
// 1) Balance: humans and Nextbots should split rounds about evenly. The simulated player is
//    driven by the same human-bot AI that runs the NPC humans (sim.updateHumanBot).
// ---------------------------------------------------------------------------
const MAPS = ['annex', 'atrium', 'foundry', 'bigcity', 'gmconstruct', 'gmmallparking', 'gmflatgrass'];
const SEEDS = [1, 2];
const ROUNDS_PER_MAP = 6;
const DT = 1 / 30;
const MAX_SIM_SECONDS = 300;

const stats = { humans: 0, nextbots: 0, rounds: 0, byMap: {} };
let allEnded = true;
let longest = 0;
for (const seed of SEEDS) {
  Math.random = mulberry32(seed);
  for (const mapId of MAPS) {
    setActiveMap(mapId);
    const sim = new HostSim(mapId);
    setActiveMap(mapId);
    const human = sim.ensurePlayer('sim-player', 'SIM');
    check(`${mapId}: boot joiner is human`, human && human.kind === 0);
    const bm = stats.byMap[mapId] || (stats.byMap[mapId] = { humans: 0, nextbots: 0 });
    for (let r = 0; r < ROUNDS_PER_MAP; r++) {
      if (sim.phase !== 'playing') { sim.time = sim.endedUntil + 0.05; sim.update(DT); }
      setActiveMap(mapId);
      const startRound = sim.round;
      let t = 0;
      while (sim.phase === 'playing' && t < MAX_SIM_SECONDS) {
        const p = sim.players.get('sim-player');
        if (p && p.kind === 0 && !p.dead) sim.updateHumanBot(p, DT);
        sim.update(DT);
        t += DT;
      }
      if (sim.phase !== 'ended') { allEnded = false; break; }
      longest = Math.max(longest, t);
      if (sim.winner === 'humans') { bm.humans++; stats.humans++; } else { bm.nextbots++; stats.nextbots++; }
      stats.rounds++;
      check(`${mapId}: round ${startRound} ended with a winner`, sim.winner === 'humans' || sim.winner === 'nextbots');
      // Advance to the next round inside the loop.
      sim.time = sim.endedUntil + 0.05;
      sim.update(DT);
      check(`${mapId}: next round started`, sim.phase === 'playing' && sim.round === startRound + 1);
    }
  }
}

const humanPct = stats.rounds ? (stats.humans / stats.rounds) * 100 : 0;
console.log(`balance: ${stats.rounds} rounds | humans ${stats.humans} (${humanPct.toFixed(1)}%) | nextbots ${stats.nextbots} | longest ${longest.toFixed(1)} s`);
console.log('by map:', JSON.stringify(stats.byMap));
check('all rounds ended (no stalls)', allEnded);
check('human win rate is about even (40% - 62%)', humanPct >= 40 && humanPct <= 62, `${humanPct.toFixed(1)}%`);
check('longest round stays bounded (< 240 s)', longest < 240, `${longest.toFixed(1)} s`);
check('nextbot speed is 1.5x the old 8.6 base', Math.abs(NEXTBOT_SPEED - 12.9) < 1e-6, String(NEXTBOT_SPEED));

// ---------------------------------------------------------------------------
// 2) Mid-round joiners spawn as Nextbots; joiners at round start stay human.
// ---------------------------------------------------------------------------
{
  const sim = new HostSim('annex');
  const early = sim.ensurePlayer('early', 'EARLY');
  check('early joiner is human', early && early.kind === 0);
  for (let i = 0; i < 90; i++) sim.update(DT); // 3 s into round 1
  check('round 1 still playing for late join test', sim.phase === 'playing');
  const late = sim.ensurePlayer('late', 'LATE');
  check('late joiner is a Nextbot', late && late.kind === 1, `kind ${late && late.kind}`);
  check('late joiner spawned free', late && isFree(late.x, late.z, 0.5, late.y || 0), late ? `(${late.x},${late.z})` : '');
  // Unknown player arriving through handleState also becomes a Nextbot.
  sim.handleState({ i: 'walker', n: 'WALKER', x: 0, z: 0, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
  const walker = sim.players.get('walker');
  check('handleState mid-round joiner is a Nextbot', walker && walker.kind === 1);
  // A new round resets everyone to human at spawn (custom images stay Nextbots).
  sim.endRound('nextbots');
  sim.time = sim.endedUntil + 0.05;
  sim.update(DT);
  check('next round: non-custom late joiner is human again', sim.players.get('late').kind === 0);
  check('late joiner grace constant is sane', MID_ROUND_JOIN_GRACE > 0.5 && MID_ROUND_JOIN_GRACE < 2.5);
  // Joining within the grace window of a fresh round is human.
  const early2 = sim.ensurePlayer('early2', 'EARLY2');
  check('joiner within grace window is human', early2 && early2.kind === 0);
}

// ---------------------------------------------------------------------------
// 3) Water physics: wading slows, deep water floats the swimmer at the surface.
// ---------------------------------------------------------------------------
{
  // Collision (resolveCircle) uses the active map facade, so run these on annex and pick a clear lane.
  setActiveMap('annex');
  let lane = null;
  for (let i = 0; i < FLOOR_SPOTS.length && !lane; i += 7) {
    const s = FLOOR_SPOTS[i];
    if (!s || !isFree(s.x, s.z, 0.8, 0)) continue;
    let ok = true;
    for (let k = 1; k <= 14; k++) if (!isFree(s.x + k, s.z, 0.7, 0)) { ok = false; break; }
    if (ok) lane = { x: s.x, z: s.z };
  }
  check('found a clear test lane on annex', !!lane);
  if (lane) {
    const surf = 2.0;
    // Deep water starts 2 m ahead along +x: the swimmer runs off the dry ground and starts floating.
    const lake = {
      id: 'watertest', bound: 100, size: 100, wallDefs: [],
      waterAt: (x, z) => (Math.abs(z - lane.z) < 6 && x > lane.x + 2 ? surf : null),
    };
    const body = { x: lane.x, z: lane.z, y: 0, vx: 0, vz: 0, vy: 0, onGround: true };
    const opts = { map: lake, floorAt: () => 0, base: HUMAN_RUN };
    for (let i = 0; i < 62; i++) stepHuman(body, DT, 1, 0, opts);
    check('swimmer floats near the surface', Math.abs((body.y + SWIM_DEPTH) - surf) < 0.3, `feet ${body.y.toFixed(2)}`);
    check('swimmer is not grounded', body.onGround === false);
    const swimSpeed = Math.hypot(body.vx, body.vz);
    check('swimmer moved into the water', body.x > lane.x + 3, `x ${body.x.toFixed(2)} from ${lane.x.toFixed(2)}`);
    check('swim speed is slower than running', swimSpeed > 0.5 && swimSpeed < HUMAN_RUN * 0.85, `${swimSpeed.toFixed(2)} m/s`);
    // Wading: water only 0.4 m deep over the floor.
    const shallow = { id: 'wadetest', bound: 100, size: 100, wallDefs: [], waterAt: () => 0.4 };
    const walker = { x: lane.x, z: lane.z, y: 0, vx: 0, vz: 0, vy: 0, onGround: true };
    for (let i = 0; i < 40; i++) stepHuman(walker, DT, 1, 0, { map: shallow, floorAt: () => 0, base: HUMAN_RUN });
    const wadeSpeed = Math.hypot(walker.vx, walker.vz);
    check('wading is slower than dry running', wadeSpeed < HUMAN_RUN * 0.95 && walker.onGround === true, `${wadeSpeed.toFixed(2)} m/s`);
    const dry = { x: lane.x, z: lane.z, y: 0, vx: 0, vz: 0, vy: 0, onGround: true };
    for (let i = 0; i < 40; i++) stepHuman(dry, DT, 1, 0, { map: { id: 'dry', bound: 100, size: 100, wallDefs: [] }, floorAt: () => 0, base: HUMAN_RUN });
    const drySpeed = Math.hypot(dry.vx, dry.vz);
    check('dry running stays at Source run speed', Math.abs(drySpeed - HUMAN_RUN) < 0.05, `${drySpeed.toFixed(2)} m/s`);
    check('wade slower than dry, swim slower than wade', wadeSpeed < drySpeed && swimSpeed < wadeSpeed, `dry ${drySpeed.toFixed(2)} wade ${wadeSpeed.toFixed(2)} swim ${swimSpeed.toFixed(2)}`);
    // Jumping out of water: a jump tap while swimming gives an upward boost.
    const hopper = { x: lane.x + 6, z: lane.z, y: surf - SWIM_DEPTH, vx: 0, vz: 0, vy: 0, onGround: false, swimJumpCD: 0 };
    let peakVy = 0;
    for (let i = 0; i < 6; i++) { stepHuman(hopper, DT, 0, 0, { map: lake, floorAt: () => 0, jump: true }); peakVy = Math.max(peakVy, hopper.vy || 0); }
    check('jump in water gives an upward boost', peakVy > 1.0, `vy ${peakVy.toFixed(2)}`);
  }
}

// Restore default facade and normal RNG.
setActiveMap('annex');
console.log(`\nai-balance-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
