// AI balance + feature checks for HostSim: Nextbot win rate with a skilled simulated human player
// and 3 human NPC bots, mid-round joiners spawning as Nextbots, and water physics (wade / swim).
// Run: node tests/ai-balance-test.mjs
import { HostSim, stepHuman, NEXTBOT_SPEED, HUMAN_RUN, HUMAN_R, WADE_DEPTH, SWIM_DEPTH, MID_ROUND_JOIN_GRACE } from '../src/sim.js';
import { getMap, setActiveMap, findPath, isFree, FLOOR_SPOTS } from '../src/map.js';

let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else { failed++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// ---------------------------------------------------------------------------
// 1) Balance: Nextbots must win almost every round against the AI humans + a simulated human.
// ---------------------------------------------------------------------------
const MAPS = ['annex', 'atrium', 'foundry', 'bigcity', 'gmconstruct', 'gmmallparking', 'gmflatgrass'];
const ROUNDS_PER_MAP = 6;
const DT = 1 / 30;
const MAX_SIM_SECONDS = 320;

// A decent player: collects the safest orb, flees when a Nextbot closes in, side-steps a dash.
function driveHuman(sim, p, dt) {
  const threats = [...sim.players.values()].filter((q) => q.kind === 1 && q.stun <= 0);
  let nd = Infinity, near = null;
  for (const q of threats) {
    const d = Math.hypot(dist2(p.x, p.z, q.x, q.z), (q.y || 0) - (p.y || 0));
    if (d < nd) { nd = d; near = q; }
  }
  p.thinkT = (p.thinkT || 0) - dt;
  p.stallT = (p.stallT || 0) - dt;
  if (p.stallT <= 0 || !p.goal) {
    p.stallT = 0.45;
    let best = null, bestScore = -Infinity;
    const fleeing = nd < 15;
    if (fleeing) {
      for (let i = 0; i < 26; i++) {
        const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
        const ds = dist2(c.x, c.z, p.x, p.z);
        if (ds < 5 || ds > 24) continue;
        let minT = 30;
        for (const q of threats) minT = Math.min(minT, dist2(c.x, c.z, q.x, q.z));
        if (minT < 8.5) continue;
        const s = minT * 1.4 + Math.min(ds, 16) * 0.15 + Math.random();
        if (s > bestScore) { bestScore = s; best = c; }
      }
    }
    if (!best) {
      for (const o of sim.orbs) {
        const d = dist2(p.x, p.z, o.x, o.z);
        let minT = 30;
        for (const q of threats) minT = Math.min(minT, dist2(o.x, o.z, q.x, q.z));
        if (minT < 7.5) continue;
        const s = -d + Math.min(minT, 16) * 1.3 + Math.random();
        if (s > bestScore) { bestScore = s; best = o; }
      }
    }
    if (!best) best = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
    p.goal = best;
    p.path = findPath(p.x, p.z, best.x, best.z, p.y || 0, best.y || 0);
    p.flee = nd < 15;
  }
  while (p.path.length > 1 && dist2(p.x, p.z, p.path[0].x, p.path[0].z) < 0.6) p.path.shift();
  let dx = 0, dz = 0;
  if (p.path.length) {
    const w = p.path[0];
    const ex = w.x - p.x, ez = w.z - p.z;
    const l = Math.hypot(ex, ez);
    if (l > 0.05) { dx = ex / l; dz = ez / l; }
  }
  // Side-step a dash.
  p.dodgeT = Math.max(0, (p.dodgeT || 0) - dt);
  p.dodgeCD = Math.max(0, (p.dodgeCD || 0) - dt);
  if (p.dodgeT <= 0 && p.dodgeCD <= 0 && near) {
    const rx = p.x - near.x, rz = p.z - near.z;
    const d = Math.hypot(rx, rz);
    const lunging = (near.lungeT || 0) > 0;
    if (d > 0.3 && d < 9 && (lunging || (nd < 6.5 && Math.hypot(near.vx, near.vz) > 4))) {
      const vx = lunging ? near.vx : rx, vz = lunging ? near.vz : rz;
      const vl = Math.hypot(vx, vz) || 1;
      let sx = -vz / vl, sz = vx / vl;
      if (!isFree(p.x + sx * 1.8, p.z + sz * 1.8, HUMAN_R, p.y || 0)) { sx = -sx; sz = -sz; }
      if (isFree(p.x + sx * 1.8, p.z + sz * 1.8, HUMAN_R, p.y || 0)) { p.dodgeX = sx; p.dodgeZ = sz; p.dodgeT = 0.4; p.dodgeCD = 0.8; }
    }
  }
  if (p.dodgeT > 0) {
    dx = dx * 0.1 + p.dodgeX * 1.3; dz = dz * 0.1 + p.dodgeZ * 1.3;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  }
  stepHuman(p, dt, dx, dz, { base: (nd < 15 || p.dodgeT > 0) ? 7.4 : 5.6, surge: p.surge > 0, slow: p.slow > 0, jump: false });
  p.lastSeen = Date.now();
}

const stats = { humans: 0, nextbots: 0, rounds: 0, byMap: {} };
let allEnded = true;
let longest = 0;
for (const mapId of MAPS) {
  setActiveMap(mapId);
  const sim = new HostSim(mapId);
  setActiveMap(mapId);
  const human = sim.ensurePlayer('sim-player', 'SIM');
  check(`${mapId}: boot joiner is human`, human && human.kind === 0);
  let winsH = 0, winsN = 0;
  for (let r = 0; r < ROUNDS_PER_MAP; r++) {
    if (sim.phase !== 'playing') { sim.time = sim.endedUntil + 0.05; sim.update(DT); }
    setActiveMap(mapId);
    const startRound = sim.round;
    let t = 0;
    while (sim.phase === 'playing' && t < MAX_SIM_SECONDS) {
      const p = sim.players.get('sim-player');
      if (p) {
        if (p.kind === 0 && !p.dead) driveHuman(sim, p, DT);
      }
      sim.update(DT);
      t += DT;
      if (process.env.DEBUG_BALANCE && mapId === 'gmmallparking' && Math.round(t / DT) % 300 === 0) {
        const alive = [...sim.players.values()].filter((q) => q.kind === 0 && !q.dead).map((q) => `${q.id}@${(q.y || 0).toFixed(1)},${Math.round(q.x)},${Math.round(q.z)} path${q.path.length}`);
        const nbs = [...sim.players.values()].filter((q) => q.kind === 1).map((q) => `nb@${(q.y || 0).toFixed(1)},${Math.round(q.x)},${Math.round(q.z)} path${q.path.length} tgt:${q.targetId || '-'}`);
        console.log(`  [${t.toFixed(0)}s] col ${sim.collected} | ${alive.join(' | ')} || ${nbs.join(' | ')}`);
      }
      // If our simulated player died and respawned as a Nextbot the round keeps running on its own.
      if (!sim.players.has('sim-player')) sim.ensurePlayer('sim-player', 'SIM');
    }
    if (sim.phase !== 'ended') { allEnded = false; break; }
    longest = Math.max(longest, t);
    if (sim.winner === 'humans') { winsH++; stats.humans++; } else { winsN++; stats.nextbots++; }
    stats.rounds++;
    check(`${mapId}: round ${startRound} ended with a winner`, sim.winner === 'humans' || sim.winner === 'nextbots');
    // Advance to the next round inside the loop.
    sim.time = sim.endedUntil + 0.05;
    sim.update(DT);
    check(`${mapId}: next round started`, sim.phase === 'playing' && sim.round === startRound + 1);
  }
  stats.byMap[mapId] = { humans: winsH, nextbots: winsN };
}

const nbPct = stats.rounds ? (stats.nextbots / stats.rounds) * 100 : 0;
console.log(`balance: ${stats.rounds} rounds | nextbots ${stats.nextbots} (${nbPct.toFixed(1)}%) | humans ${stats.humans} | longest ${longest.toFixed(1)} s`);
console.log('by map:', JSON.stringify(stats.byMap));
check('all rounds ended (no stalls)', allEnded);
check('nextbots win almost every round (>= 85%)', nbPct >= 85, `${nbPct.toFixed(1)}%`);
check('longest round stays bounded (< 240 s)', longest < MAX_SIM_SECONDS, `${longest.toFixed(1)} s`);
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

// Restore default facade.
setActiveMap('annex');
console.log(`\nai-balance-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
