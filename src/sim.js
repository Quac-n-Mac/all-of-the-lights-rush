// Shared host simulation and movement physics. Pure logic, no DOM or Three.js.
import {
  ORBS_TO_WIN, ACTIVE_ORBS, LOCKERS, FLOOR_SPOTS, POWERUP_SPOTS, SPAWN_POINTS,
  NEXTBOT_SPAWNS, isFree, resolveCircle, lineClear, findPath, roomAt,
  getActiveMap, setActiveMap, normalizeMapId, DEFAULT_MAP_ID, MAP_IDS,
} from './map.js';
import { NEXTBOT_IDS, DEFAULT_NEXTBOT_ID, sanitizeNextbotId } from './nextbots.js';
import { DEFAULT_CHARACTER_ID, sanitizeCharacterId } from './characters.js';

export const HUMAN_R = 0.42;
export const NEXTBOT_R = 0.64;
// Source / Garry's Mod movement in metres (1 Hammer unit = 0.0254 m):
// run 320 u/s, walk 150 u/s, jump 160 u/s, gravity 600 u/s², sv_accelerate 10, sv_friction 4,
// sv_airaccelerate 12 with the 30 u/s air wish speed cap (that is what makes air-strafing gain speed).
export const HUMAN_WALK = 3.81;        // 150 u/s
export const HUMAN_RUN = 8.13;         // 320 u/s
export const HUMAN_JUMP = 4.06;        // 160 u/s (~0.54 m jump)
export const SV_GRAVITY = 15.24;       // 600 u/s²
export const SV_GROUND_ACCEL = 10;     // sv_accelerate
export const SV_AIR_ACCEL = 12;        // sv_airaccelerate
export const SV_AIR_WISH_CAP = 0.76;   // 30 u/s air wish cap (PM_AirAccelerate wishspd)
export const SV_AIR_ACCEL_WISH = 11.43; // 450 u/s cl_forwardspeed: Source uses the full wish speed in accelspeed
export const SV_FRICTION = 4;          // sv_friction
export const SV_STOPSPEED = 2.54;      // 100 u/s
export const HUMAN_MAX_BHOP = 24;      // sv_maxvelocity-style ceiling for stacked bhops
export const SV_STEP_HEIGHT = 0.55;    // max step-up while grounded (matches collision STEP_UP; ramp/escalator steps are 0.5 m)
export const NEXTBOT_SPEED = 8.6;      // keeps pace with a running survivor (AI speed x0.95)
export const AI_SPEED_MUL = 0.95;
export const NEXTBOT_ACCEL = 18.5;
export const NEXTBOT_DRAG = 2.35;
export const NEXTBOT_STOP_DRAG = 4.0;
export const CUSTOM_MAX_URL = 200;
export const ROUND_END_SECONDS = 8.2;
export const LUNGE_COOLDOWN = 3.2;
export const SLAM_COOLDOWN = 8.5;
export const FRENZY_COOLDOWN = 12;
export const FRENZY_DURATION = 3.8;
export const MAX_PLAYERS = 32;
export const DEATH_RESPAWN_SECONDS = 3.0;

const BOT_NAMES = ['MAYA', 'JUNO', 'ROOK'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const rnd = (a, b) => a + Math.random() * (b - a);
const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export function sanitizeName(name) {
  let s = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().toUpperCase().slice(0, 12);
  if (!s) s = 'RUNNER';
  return s;
}

export function sanitizeImageUrl(url) {
  if (typeof url !== 'string') return '';
  const s = url.trim();
  if (!s) return '';
  if (s.length > CUSTOM_MAX_URL) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href.slice(0, CUSTOM_MAX_URL) === u.href ? u.href : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Movement physics
// ---------------------------------------------------------------------------
// Active-map floor height at (x, z). Multi-level maps provide map.floorAt(x, z, yRef) where yRef is
// the height the mover is coming from, so stacked decks resolve to the floor on the mover's level.
// Flat maps have no floorAt and everything stays at y = 0.
export function activeFloorAt(x, z, yRef = 0) {
  const m = getActiveMap();
  if (m && typeof m.floorAt === 'function') {
    const f = +m.floorAt(x, z, yRef);
    if (Number.isFinite(f)) return f;
  }
  return 0;
}

export function stepHuman(body, dt, dx, dz, opts = {}) {
  if (!(dt > 0)) return;
  let len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; len = 1; }
  // Garry's Mod default movement is the full 320 u/s run speed; +speed (Shift) walks at 150 u/s.
  const base = opts.base ?? (opts.walk ? HUMAN_WALK : HUMAN_RUN);
  const mult = (opts.surge ? 1.42 : 1) * (opts.slow ? 0.62 : 1);
  const maxGround = base * mult;
  const map = opts.map || getActiveMap();
  const floorFn = typeof opts.floorAt === 'function' ? opts.floorAt
    : (map && typeof map.floorAt === 'function' ? map.floorAt : null);
  const floorAt = floorFn
    ? (x, z, yRef) => { const f = +floorFn(x, z, yRef); return Number.isFinite(f) ? f : 0; }
    : null;
  const onGround = body.onGround !== false;
  let vx = body.vx || 0, vz = body.vz || 0;

  // Jump BEFORE ground friction: holding jump on the landing tick keeps every bit of momentum (auto-bhop).
  let jumped = false;
  if (opts.jump && onGround) {
    body.vy = HUMAN_JUMP;
    body.onGround = false;
    jumped = true;
  }
  const ground = onGround && !jumped;

  if (ground) {
    // Source PM_Friction: drop = max(speed, stopspeed) * friction * dt.
    const sp = Math.hypot(vx, vz);
    if (sp > 0.0001) {
      const control = Math.max(sp, SV_STOPSPEED);
      const drop = control * SV_FRICTION * dt;
      const scale = Math.max(0, sp - drop) / sp;
      vx *= scale; vz *= scale;
    }
    // Source PM_Accelerate: move toward wish direction, capped at walk / run speed.
    if (len > 0.01) {
      const current = vx * dx + vz * dz;
      const add = maxGround - current;
      if (add > 0) {
        const acc = Math.min(SV_GROUND_ACCEL * maxGround * dt, add);
        vx += dx * acc; vz += dz * acc;
      }
    }
  } else if (len > 0.01) {
    // Source PM_AirAccelerate: wishspd is capped at 30 u/s for the addspeed check, but accelspeed
    // uses the full wish speed (cl_forwardspeed, 450 u/s). The clamp to addspeed is what lets a
    // side-strafe with the mouse turn add momentum every tick (bunny-hop / air-strafe speed gain).
    const wishSpd = Math.min(maxGround, SV_AIR_WISH_CAP);
    const current = vx * dx + vz * dz;
    const add = wishSpd - current;
    if (add > 0) {
      const acc = Math.min(SV_AIR_ACCEL * Math.max(maxGround, SV_AIR_ACCEL_WISH) * dt, add);
      vx += dx * acc; vz += dz * acc;
    }
  }

  // sv_maxvelocity-style ceiling: high enough for real bhop chains, low enough to stay stable.
  const spNow = Math.hypot(vx, vz);
  if (spNow > HUMAN_MAX_BHOP) { const k = HUMAN_MAX_BHOP / spNow; vx *= k; vz *= k; }
  body.vx = vx; body.vz = vz;

  const px = body.x, pz = body.z;
  const feet = +body.y || 0;
  const refFloor = floorAt ? floorAt(px, pz, feet) : 0;

  // Horizontal move + wall collision. Walls on multi-level maps can carry a y band, so pass feet height.
  const wantX = px + vx * dt;
  const wantZ = pz + vz * dt;
  let [nx, nz] = resolveCircle(wantX, wantZ, HUMAN_R, feet);
  if (floorAt) {
    // Grounded: can step up at most SV_STEP_HEIGHT (ramps / small stairs). Airborne: a floor above
    // the feet is the side of a deck, so it blocks. Slide along the free axis if one is blocked.
    const maxFloor = ground ? refFloor + SV_STEP_HEIGHT : feet + 0.12;
    const floorOk = (x, z) => floorAt(x, z, ground ? refFloor : feet) <= maxFloor + 1e-4;
    if (!floorOk(nx, nz)) {
      let ax = px, az = pz, bestD = -1;
      const [tx, tz] = resolveCircle(wantX, pz, HUMAN_R, feet);
      if (floorOk(tx, tz)) { const d = Math.hypot(tx - px, tz - pz); ax = tx; az = tz; bestD = d; }
      const [ux, uz] = resolveCircle(px, wantZ, HUMAN_R, feet);
      if (floorOk(ux, uz)) { const d = Math.hypot(ux - px, uz - pz); if (d > bestD) { ax = ux; az = uz; bestD = d; } }
      nx = ax; nz = az;
    }
  }
  if (Math.abs(nx - wantX) > 1e-4 || Math.abs(nz - wantZ) > 1e-4) {
    body.vx = (nx - px) / dt;
    body.vz = (nz - pz) / dt;
  }
  body.x = nx;
  body.z = nz;

  // Vertical: grounded movers follow the floor (up ramps, down ramps, small steps). Walking off a
  // ledge taller than a step starts a fall. Airborne movers get gravity and land on the floor below.
  const newFloor = floorAt ? floorAt(nx, nz, ground ? refFloor : feet) : 0;
  if (ground) {
    if (floorAt && newFloor < refFloor - SV_STEP_HEIGHT) {
      body.onGround = false;
      body.vy = 0;
      body.y = refFloor;
    } else {
      body.y = newFloor;
      body.vy = 0;
      body.onGround = true;
    }
  } else {
    body.vy = (body.vy || 0) - SV_GRAVITY * dt;
    body.y = feet + body.vy * dt;
    if (body.y <= newFloor && (body.vy || 0) <= 0) {
      body.y = newFloor; body.vy = 0; body.onGround = true;
    } else if (!floorAt && body.y <= 0) {
      body.y = 0; body.vy = 0; body.onGround = true;
    }
  }

  const sp = Math.hypot(body.vx, body.vz);
  if (opts.faceYaw != null) body.yaw = opts.faceYaw;
  else if (sp > 0.25) body.yaw = Math.atan2(body.vx, body.vz);
  body.sp = sp;
}

export function nextbotLunge(body, dx, dz, power = 9.2) {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  dx /= len; dz /= len;
  body.vx += dx * power;
  body.vz += dz * power;
  const sp = Math.hypot(body.vx, body.vz);
  const cap = 16.8;
  if (sp > cap) { body.vx *= cap / sp; body.vz *= cap / sp; }
  body.lungeT = 0.42;
}

// GMod-like steering: acceleration is limited and ground friction carries old velocity.
export function stepNextbot(body, dt, dx, dz, opts = {}) {
  if (!(dt > 0)) return;
  let len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; len = 1; }
  const frenzy = opts.frenzy ? 1 : 0;
  const maxSpeed = NEXTBOT_SPEED * (opts.maxMul ?? 1) * (frenzy ? 1.22 : 1);
  const accel = NEXTBOT_ACCEL * (opts.accelMul ?? 1) * (frenzy ? 1.28 : 1) * (len > 0.01 ? 1 : 0);
  const lunging = (body.lungeT || 0) > 0;
  if (lunging) body.lungeT = Math.max(0, body.lungeT - dt);
  const prevSp = Math.hypot(body.vx, body.vz);

  body.vx += dx * accel * dt * (lunging ? 0.35 : 1);
  body.vz += dz * accel * dt * (lunging ? 0.35 : 1);

  const drag = (len > 0.01 ? NEXTBOT_DRAG * (opts.dragMul ?? 1) : NEXTBOT_STOP_DRAG)
    * (lunging ? 0.3 : 1) * (frenzy ? 0.82 : 1);
  const damp = Math.exp(-drag * dt);
  body.vx *= damp;
  body.vz *= damp;

  let sp = Math.hypot(body.vx, body.vz);
  if (lunging) {
    const cap = maxSpeed * 2.4;
    if (sp > cap) { body.vx *= cap / sp; body.vz *= cap / sp; sp = cap; }
  } else {
    // Normal chasing is capped at maxSpeed; leftover lunge speed bleeds away smoothly.
    const allowed = Math.max(maxSpeed, prevSp * Math.exp(-5.0 * dt));
    if (sp > allowed && sp > 0) { body.vx *= allowed / sp; body.vz *= allowed / sp; sp = allowed; }
  }

  const px = body.x, pz = body.z;
  const feet = +body.y || 0;
  const wantX = px + body.vx * dt;
  const wantZ = pz + body.vz * dt;
  let [nx, nz] = resolveCircle(wantX, wantZ, NEXTBOT_R, feet);
  if (Math.abs(nx - wantX) > 1e-4 || Math.abs(nz - wantZ) > 1e-4) {
    // Keep tangential slide, lose the blocked component, bounce a little off walls.
    const ddx = nx - wantX, ddz = nz - wantZ;
    const dl = Math.hypot(ddx, ddz) || 1;
    const nxn = ddx / dl, nzn = ddz / dl;
    const dot = body.vx * nxn + body.vz * nzn;
    if (dot < 0) { body.vx -= nxn * dot * 1.12; body.vz -= nzn * dot * 1.12; }
    body.vx *= 0.9; body.vz *= 0.9;
  }
  body.x = nx;
  body.z = nz;
  // Nextbots walk ramps and decks too: follow the active map floor (flat maps stay at y = 0).
  const m = opts.map || getActiveMap();
  const fl = m && typeof m.floorAt === 'function' ? +m.floorAt(nx, nz, feet) : 0;
  body.y = Number.isFinite(fl) ? fl : 0;
  body.vy = 0;
  body.onGround = true;
  body.sp = Math.hypot(body.vx, body.vz);
  if (body.sp > 0.25) body.yaw = Math.atan2(body.vx, body.vz);
}

// ---------------------------------------------------------------------------
// Snapshot packing
// ---------------------------------------------------------------------------
export function packSnapshot(sim, hostId, epoch) {
  const players = [];
  for (const p of sim.players.values()) {
    players.push([
      p.id, p.name, p.kind, p.isBot ? 1 : 0,
      r2(p.x), r2(p.z), r2(p.y || 0), r2(p.yaw), r2(p.vx), r2(p.vz),
      p.hidden, r1(p.surge), r1(p.shield), r1(p.slow), p.img || '',
      (p.lungeFlag || (p.lungeT || 0) > 0) ? 1 : 0,
      p.dead ? r2(Math.max(0, p.deadUntil - sim.time)) : 0,
      p.dead ? 1 : 0,
      p.char || '',
      p.nb || '',
      p.killerId || '',
      p.killerName || '',
    ]);
  }
  return {
    h: hostId,
    e: epoch,
    r: sim.round,
    mp: sim.mapId || DEFAULT_MAP_ID,
    ph: sim.phase === 'ended' ? 1 : 0,
    w: sim.winner || '',
    c: sim.collected,
    wn: [sim.wins.humans, sim.wins.nextbots],
    o: sim.orbs.map((o) => [o.id, r2(o.x), r2(o.z), r2(o.y || 0)]),
    u: sim.pups.map((u) => [u.id, r2(u.x), r2(u.z), u.type, r2(u.y || 0)]),
    p: players,
    ev: sim.events.map((e) => [e.id, e.k, e.text, r1(e.x), r1(e.z), e.fx || '', e.by || '']),
    tm: r2(sim.time),
    ei: sim.phase === 'ended' ? r2(Math.max(0, sim.endedUntil - sim.time)) : 0,
  };
}

export function unpackSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.p)) return null;
  const players = raw.p.map((a) => ({
    id: String(a[0]), name: String(a[1]), kind: a[2] === 1 ? 1 : 0, isBot: !!a[3],
    x: +a[4] || 0, z: +a[5] || 0, y: +a[6] || 0, yaw: +a[7] || 0, vx: +a[8] || 0, vz: +a[9] || 0,
    hidden: Number.isInteger(a[10]) ? a[10] : -1, surge: +a[11] || 0, shield: +a[12] || 0, slow: +a[13] || 0,
    img: typeof a[14] === 'string' ? a[14] : '', lunge: a[15] === 1,
    deadIn: +a[16] || 0, dead: a[17] === 1,
    char: typeof a[18] === 'string' ? a[18] : '', nb: typeof a[19] === 'string' ? a[19] : '',
    killerId: typeof a[20] === 'string' && a[20] ? a[20] : null, killerName: typeof a[21] === 'string' ? a[21] : '',
  }));
  return {
    hostId: String(raw.h || ''), epoch: +raw.e || 0, round: +raw.r || 1,
    mapId: normalizeMapId(raw.mp),
    phase: raw.ph === 1 ? 'ended' : 'playing', winner: raw.w || '',
    collected: +raw.c || 0, wins: { humans: raw.wn?.[0] | 0, nextbots: raw.wn?.[1] | 0 },
    orbs: (raw.o || []).map((a) => ({ id: a[0], x: +a[1], z: +a[2], y: +a[3] || 0 })),
    pups: (raw.u || []).map((a) => ({ id: a[0], x: +a[1], z: +a[2], type: a[3] === 'aegis' ? 'aegis' : 'surge', y: +a[4] || 0 })),
    players,
    events: (raw.ev || []).map((a) => ({ id: a[0], k: a[1], text: a[2], x: +a[3] || 0, z: +a[4] || 0, fx: a[5] || '', by: a[6] || '' })),
    time: +raw.tm || 0, endedIn: +raw.ei || 0,
  };
}

// ---------------------------------------------------------------------------
// Host simulation
// ---------------------------------------------------------------------------
export class HostSim {
  constructor(initialMapId = DEFAULT_MAP_ID) {
    this.mapId = normalizeMapId(initialMapId);
    setActiveMap(this.mapId);
    this.time = 0;
    // Monotonic time-based baseline: events from a fresh host stay above any seen IDs after migration.
    this.nextEventId = Date.now();
    this.events = [];
    this.players = new Map();
    this.orbs = [];
    this.pups = [];
    this.wins = { humans: 0, nextbots: 0 };
    this.round = 0;
    this.phase = 'playing';
    this.winner = '';
    this.collected = 0;
    this.endedUntil = 0;
    this.orbSeq = 1;
    this.pupSeq = 1;
    this.cooldowns = new Map();
    this.newRound(1);
  }

  emit(k, text, x = 0, z = 0, fx = '', by = '') {
    const e = { id: this.nextEventId++, k, text: text || '', x: r2(x), z: r2(z), fx: fx || '', by: by || '' };
    this.events.push(e);
    if (this.events.length > 10) this.events.shift();
    return e;
  }

  newPlayerRecord(id, name, isBot = false) {
    return {
      id, name: sanitizeName(name), isBot, kind: 0, x: 0, z: 0, y: 0, vx: 0, vy: 0, vz: 0, yaw: 0,
      hidden: -1, surge: 0, shield: 0, slow: 0, invuln: 0, lungeT: 0, sp: 0, onGround: true,
      img: '', custom: false, lastSeen: Date.now(), path: [], pathT: 0, flee: false, goal: null, goalT: 0, dodgeT: 0, dodgeX: 0, dodgeZ: 0, stun: 0, lungeFlag: false,
      stall: 0, dead: 0, deadUntil: 0, killerId: null, killerName: '',
      char: DEFAULT_CHARACTER_ID, nb: DEFAULT_NEXTBOT_ID,
    };
  }

  getHumans() {
    const out = [];
    for (const p of this.players.values()) if (p.kind === 0 && !p.dead) out.push(p);
    return out;
  }

  getNextbots() {
    const out = [];
    for (const p of this.players.values()) if (p.kind === 1) out.push(p);
    return out;
  }

  resetForRound(p) {
    p.kind = 0; p.y = 0; p.vx = 0; p.vy = 0; p.vz = 0; p.yaw = 0; p.hidden = -1;
    p.surge = 0; p.shield = 0; p.slow = 0; p.invuln = 1.8; p.lungeT = 0; p.sp = 0; p.onGround = true;
    p.path = []; p.pathT = 0; p.flee = false; p.goal = null; p.goalT = 0; p.dodgeT = 0; p.stun = 0; p.stall = 0;
    p.custom = !!p.img;
    p.dead = 0; p.deadUntil = 0; p.killerId = null; p.killerName = '';
    p.char = sanitizeCharacterId(p.char);
    p.nb = sanitizeNextbotId(p.nb);
  }

  addBot(id, name, kind) {
    const p = this.newPlayerRecord(id, name, true);
    p.kind = kind;
    p.invuln = 0;
    this.players.set(id, p);
    return p;
  }

  chooseSpawn(used, margin = 2.6) {
    const nextbots = this.getNextbots();
    const humans = this.getHumans();
    let best = null, bestScore = -Infinity;
    for (const sp of SPAWN_POINTS) {
      if (!sp.free) continue;
      let minNb = 99;
      for (const n of nextbots) minNb = Math.min(minNb, dist2(sp.x, sp.z, n.x, n.z));
      let minH = 30;
      for (const h of humans) {
        if (h.x === 0 && h.z === 0) continue;
        minH = Math.min(minH, dist2(sp.x, sp.z, h.x, h.z));
      }
      for (const u of used) minH = Math.min(minH, dist2(sp.x, sp.z, u.x, u.z));
      let score = Math.min(minNb, 26) * 2.2 + Math.min(minH, 11) + Math.random() * 3.2;
      if (minH < margin) score -= 10;
      if (minNb < 8) score -= 30;
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    if (!best) best = SPAWN_POINTS.find((s) => s.free) || SPAWN_POINTS[0] || { x: 0, z: 0 };
    return { x: best.x, z: best.z, y: this.groundY(best.x, best.z, best.y || 0) };
  }

  // Floor height for spawning / lockers / orbs on multi-level maps (flat maps return 0).
  groundY(x, z, yRef = 0) {
    return activeFloorAt(x, z, yRef);
  }

  changeMap(mapId) {
    if (!MAP_IDS.includes(mapId) || mapId === this.mapId) return false;
    this.mapId = mapId;
    setActiveMap(mapId);
    this.newRound(this.round + 1);
    return true;
  }

  newRound(n) {
    setActiveMap(this.mapId);
    this.round = n;
    this.phase = 'playing';
    this.winner = '';
    this.collected = 0;
    this.endedUntil = 0;
    this.events = [];
    this.orbs = [];
    this.pups = [];
    this.cooldowns.clear();
    for (const [id, p] of [...this.players]) if (p.isBot) this.players.delete(id);

    // Initial AI Nextbot.
    const nb = this.addBot('ai-0', 'NEXTBOT', 1);
    const primaryNb = NEXTBOT_SPAWNS[0] || { x: 0, z: 0 };
    nb.x = primaryNb.x; nb.z = primaryNb.z; nb.y = this.groundY(nb.x, nb.z, primaryNb.y || 0);
    nb.yaw = Math.atan2(-nb.x, -nb.z) + Math.PI;
    nb.nb = NEXTBOT_IDS[(Math.max(0, (n - 1) * 3 + Math.floor(Math.random() * 2))) % NEXTBOT_IDS.length] || DEFAULT_NEXTBOT_ID;
    this.cooldowns.set('lunge:ai-0', this.time + 1.6);
    this.cooldowns.set('slam:ai-0', this.time + 4.0);

    const used = [];
    // Persistent custom-mode players stay Nextbots each round.
    for (const p of this.players.values()) {
      if (p.isBot) continue;
      this.resetForRound(p);
      p.lastSeen = Date.now();
      if (p.custom) {
        p.kind = 1;
        const sp = this.pickNextbotSpawn();
        p.x = sp.x; p.z = sp.z; p.y = sp.y || this.groundY(p.x, p.z); p.yaw = Math.atan2(-p.x, -p.z);
        this.cooldowns.set('lunge:' + p.id, this.time + rnd(2.0, 3.0));
        this.cooldowns.set('slam:' + p.id, this.time + rnd(3.0, 5.0));
      }
    }
    // Human NPCs.
    for (let i = 0; i < BOT_NAMES.length; i++) {
      const bot = this.addBot('bot-' + i, BOT_NAMES[i], 0);
      bot.char = ['alyx', 'barney', 'kleiner'][i] || DEFAULT_CHARACTER_ID;
      const sp = this.chooseSpawn(used);
      bot.x = sp.x; bot.z = sp.z; bot.y = sp.y || 0; used.push(sp);
    }
    // Real players (non-custom humans).
    for (const p of this.players.values()) {
      if (p.isBot || p.custom) continue;
      const sp = this.chooseSpawn(used);
      p.x = sp.x; p.z = sp.z; p.y = sp.y || 0; used.push(sp);
      p.yaw = Math.atan2(0 - p.x, 0 - p.z);
    }
    // Orbs and powerups.
    this.orbs = [];
    for (let i = 0; i < ACTIVE_ORBS; i++) this.addOrb(null);
    this.pups = [];
    for (let i = 0; i < 2; i++) this.addPup(this.pups);

    const nbCount = this.getNextbots().length;
    const hCount = this.getHumans().length;
    const mapLabel = getActiveMap().shortName || getActiveMap().name;
    this.emit('round', `ROUND ${n} · ${mapLabel} · RECOVER 30 CORES · ${hCount} HUMANS VS ${nbCount} NEXTBOT${nbCount > 1 ? 'S' : ''}`, 0, 0, 'round');
  }

  pickNextbotSpawn() {
    const spots = NEXTBOT_SPAWNS;
    if (!spots.length) return { x: 0, z: 0 };
    for (let i = 0; i < 16; i++) {
      const s = spots[(Math.random() * spots.length) | 0];
      if (isFree(s.x, s.z, 0.66, s.y || 0)) {
        let ok = true;
        for (const p of this.players.values()) {
          if (p.kind === 1 && p.x !== 0 && Math.abs((p.y || 0) - (s.y || 0)) < 2.2 && dist2(p.x, p.z, s.x, s.z) < 2.0) { ok = false; break; }
        }
        if (ok) return { x: s.x, z: s.z, y: this.groundY(s.x, s.z, s.y || 0) };
      }
    }
    const fallback = spots.find((s) => s.free) || spots[0];
    return { x: fallback.x, z: fallback.z, y: this.groundY(fallback.x, fallback.z, fallback.y || 0) };
  }

  addOrb(exclude) {
    const spot = this.pickOrbSpot(exclude);
    if (!spot) return null;
    const orb = { id: this.orbSeq++, x: spot.x, z: spot.z, y: Number.isFinite(+spot.y) ? +spot.y : this.groundY(spot.x, spot.z) };
    this.orbs.push(orb);
    return orb;
  }

  pickOrbSpot(exclude) {
    if (!FLOOR_SPOTS.length) return { x: 0, z: -10 };
    const humans = this.getHumans();
    const nextbots = this.getNextbots();
    let best = null, bestScore = -Infinity;
    for (let pass = 0; pass < 2 && !best; pass++) {
      const strict = pass === 0;
      for (let i = 0; i < 70; i++) {
        const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
        let minOrb = 30;
        for (const o of this.orbs) minOrb = Math.min(minOrb, dist2(c.x, c.z, o.x, o.z));
        let minPup = 30;
        for (const u of this.pups) minPup = Math.min(minPup, dist2(c.x, c.z, u.x, u.z));
        let minHuman = 30;
        for (const h of humans) minHuman = Math.min(minHuman, dist2(c.x, c.z, h.x, h.z));
        let minNb = 30;
        for (const n of nextbots) minNb = Math.min(minNb, dist2(c.x, c.z, n.x, n.z));
        let minSpawn = 30;
        for (const sp of NEXTBOT_SPAWNS) minSpawn = Math.min(minSpawn, dist2(c.x, c.z, sp.x, sp.z));
        const ex = exclude ? dist2(c.x, c.z, exclude.x, exclude.z) : 20;
        if (strict) {
          if (minOrb < 4.2 || minPup < 2.4 || minHuman < 2.0 || minNb < 3.0 || minSpawn < 2.8 || ex < 5.0) continue;
        } else {
          if (minHuman < 1.4 || minSpawn < 1.4 || ex < 3.0) continue;
        }
        const score = Math.min(minOrb, 13) * 1.25 + Math.min(minHuman, 9) * 0.35
          + Math.min(minNb, 9) * 0.55 + Math.min(minPup, 6) * 0.2 + Math.random() * 2.2;
        if (score > bestScore) { bestScore = score; best = c; }
      }
    }
    if (!best) best = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
    return best ? { x: best.x, z: best.z, y: Number.isFinite(+best.y) ? +best.y : this.groundY(best.x, best.z) } : null;
  }

  addPup(existing) {
    const active = existing || this.pups;
    const cands = POWERUP_SPOTS.filter((s) => {
      if (!s.free) return false;
      for (const u of active) if (dist2(s.x, s.z, u.x, u.z) < 4.5) return false;
      for (const o of this.orbs) if (dist2(s.x, s.z, o.x, o.z) < 2.2) return false;
      return true;
    });
    if (!cands.length) return null;
    const types = new Set(active.map((u) => u.type));
    const s = cands[(Math.random() * cands.length) | 0];
    let type = Math.random() < 0.55 ? 'surge' : 'aegis';
    if (types.size === 1) type = types.has('surge') ? 'aegis' : 'surge';
    const pup = { id: this.pupSeq++, x: s.x, z: s.z, y: Number.isFinite(+s.y) ? +s.y : this.groundY(s.x, s.z), type };
    active.push(pup);
    return pup;
  }

  ensurePlayer(id, name, img = '', char = '', nb = '') {
    if (typeof id !== 'string' || !id || id.length > 48) return null;
    let p = this.players.get(id);
    const clean = sanitizeName(name);
    if (p) {
      p.name = clean; p.lastSeen = Date.now();
      if (char) p.char = sanitizeCharacterId(char);
      if (nb) p.nb = sanitizeNextbotId(nb);
      return p;
    }
    if (this.players.size >= MAX_PLAYERS + 8) return null;
    p = this.newPlayerRecord(id, clean, false);
    if (char) p.char = sanitizeCharacterId(char);
    if (nb) p.nb = sanitizeNextbotId(nb);
    const used = [];
    for (const h of this.players.values()) if (h.kind === 0) used.push({ x: h.x, z: h.z });
    const sp = this.chooseSpawn(used);
    p.x = sp.x; p.z = sp.z; p.y = sp.y || 0; p.yaw = Math.atan2(0 - p.x, 0 - p.z);
    this.players.set(id, p);
    this.emit('join', `${p.name} joined the room`, p.x, p.z, 'join', p.id);
    const cleanImg = sanitizeImageUrl(img);
    if (cleanImg) this.applyCustom(p, cleanImg, true);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    this.players.delete(id);
    this.emit('leave', `${p.name} left the room`, 0, 0, 'leave', id);
  }

  prune(now) {
    for (const [id, p] of [...this.players]) {
      if (p.isBot) continue;
      if (now - p.lastSeen > 7000) this.removePlayer(id);
    }
  }

  handleState(m) {
    if (!m || typeof m.i !== 'string') return;
    let p = this.players.get(m.i);
    if (!p) p = this.ensurePlayer(m.i, m.n || 'RUNNER', m.g || '');
    if (!p || p.isBot) return;
    p.lastSeen = Date.now();
    if (m.n) {
      const clean = sanitizeName(m.n);
      if (clean !== p.name) p.name = clean;
    }
    if (m.ch) p.char = sanitizeCharacterId(m.ch);
    if (m.nb) p.nb = sanitizeNextbotId(m.nb);
    if (p.hidden >= 0) return;
    let x = +m.x, z = +m.z, y = +m.y;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const mapBound = getActiveMap().bound + 0.05;
    x = clamp(x, -mapBound, mapBound); z = clamp(z, -mapBound, mapBound);
    y = Number.isFinite(y) ? clamp(y, -5, 60) : 0;
    const r = p.kind === 1 ? NEXTBOT_R - 0.04 : HUMAN_R - 0.03;
    if (!isFree(x, z, r, y)) [x, z] = resolveCircle(x, z, r, y);
    p.x = x; p.z = z; p.y = y;
    p.yaw = Number.isFinite(+m.r) ? +m.r : p.yaw;
    const capV = p.kind === 1 ? 22 : 30;
    p.vx = Number.isFinite(+m.vx) ? clamp(+m.vx, -capV, capV) : 0;
    p.vz = Number.isFinite(+m.vz) ? clamp(+m.vz, -capV, capV) : 0;
    p.sp = Number.isFinite(+m.sp) ? clamp(+m.sp, 0, 30) : Math.hypot(p.vx, p.vz);
    p.onGround = m.a === 0 || m.a === false;
    p.lungeFlag = m.l === 1;
  }

  handleLocker(id, locker) {
    const p = this.players.get(id);
    if (!p || p.isBot || p.kind !== 0) return false;
    if (!Number.isInteger(locker)) return false;
    if (locker >= 0) {
      const l = LOCKERS[locker];
      if (!l || p.hidden >= 0) return false;
      // Generous radius: the host's copy of a moving player trails the client's prediction by 1-2 state ticks.
      if (dist2(p.x, p.z, l.frontX, l.frontZ) > 3.2) return false;
      // Stacked decks: a locker on another level is not reachable from here.
      const ly = Number.isFinite(+l.y) ? +l.y : this.groundY(l.frontX, l.frontZ, p.y || 0);
      if (Math.abs((p.y || 0) - ly) > 2.6) return false;
      for (const q of this.players.values()) if (q !== p && q.hidden === locker) return false;
      p.hidden = locker;
      p.vx = 0; p.vz = 0; p.vy = 0; p.y = ly; p.sp = 0;
      p.surge = Math.max(p.surge, 0);
      return true;
    }
    if (p.hidden < 0) return false;
    const l = LOCKERS[p.hidden];
    p.hidden = -1;
    if (l) {
      p.x = l.outX; p.z = l.outZ; p.yaw = l.yaw;
      p.y = Number.isFinite(+l.outY) ? +l.outY : this.groundY(l.outX, l.outZ, p.y || 0);
    }
    p.vx = 0; p.vz = 0; p.vy = 0; p.sp = 0;
    p.invuln = Math.max(p.invuln, 0.75);
    return true;
  }

  handleSlam(id) {
    const p = this.players.get(id);
    if (!p || p.kind !== 1) return false;
    return this.doSlam(p);
  }

  doSlam(p) {
    const key = 'slam:' + p.id;
    if (this.time < (this.cooldowns.get(key) || 0)) return false;
    this.cooldowns.set(key, this.time + (p.isBot ? 13.0 : SLAM_COOLDOWN));
    const R = 6.2;
    let hitAny = false;
    for (const h of this.players.values()) {
      if (h.kind !== 0 || h.dead || h.hidden >= 0) continue;
      if (Math.abs((h.y || 0) - (p.y || 0)) > 2.2) continue; // different deck: no slam through the floor
      if (dist2(h.x, h.z, p.x, p.z) > R) continue;
      hitAny = true;
      if (h.shield > 0) {
        h.shield = 0;
        h.invuln = Math.max(h.invuln, 1.1);
        this.emit('fx', '', h.x, h.z, 'shieldbreak', p.id);
      } else {
        h.slow = Math.max(h.slow, h.isBot ? 1.2 : 2.5);
      }
    }
    this.emit('fx', '', p.x, p.z, 'slam', p.id);
    return hitAny;
  }

  applyCustom(p, url, quiet = false) {
    const clean = sanitizeImageUrl(url);
    if (clean === null) return false;
    p.img = clean;
    p.custom = !!clean;
    if (!clean) {
      if (!quiet) this.emit('power', `${p.name} cleared the custom form`, p.x, p.z, 'power', p.id);
      return true;
    }
    if (p.hidden >= 0) {
      const l = LOCKERS[p.hidden];
      p.hidden = -1;
      if (l) { p.x = l.outX; p.z = l.outZ; }
    }
    if (p.kind === 0) {
      // A dead human keeps the custom image pending and converts after the normal death timer.
      if (p.dead) return true;
      this.makeNextbot(p, true);
      this.cooldowns.set('lunge:' + p.id, this.time + 1.2);
      this.cooldowns.set('slam:' + p.id, this.time + 1.5);
      this.emit('infect', `${p.name} entered as a CUSTOM NEXTBOT`, p.x, p.z, 'custom', p.id);
    } else if (!quiet) {
      this.emit('power', `${p.name} shifted into a custom form`, p.x, p.z, 'custom', p.id);
    }
    return true;
  }

  handleCustom(id, url) {
    const p = this.players.get(id);
    if (!p || p.isBot) return false;
    return this.applyCustom(p, url, false);
  }

  makeNextbot(p, silent = false, byId = null, byName = '') {
    if (p.kind === 1) return;
    p.kind = 1;
    if (p.hidden >= 0) {
      const l = LOCKERS[p.hidden];
      p.hidden = -1;
      if (l) { p.x = l.outX; p.z = l.outZ; p.y = Number.isFinite(+l.outY) ? +l.outY : this.groundY(l.outX, l.outZ, p.y || 0); }
    }
    p.surge = 0; p.shield = 0; p.slow = 0; p.invuln = 0; p.lungeT = 0; p.y = this.groundY(p.x, p.z, p.y || 0); p.vy = 0;
    p.dead = 0; p.deadUntil = 0; p.killerId = null; p.killerName = '';
    p.vx *= 0.3; p.vz *= 0.3; p.path = []; p.pathT = 0; p.flee = false; p.stall = 0;
    p.onGround = true;
    if (p.isBot) p.stun = 3.4;
    this.cooldowns.set('lunge:' + p.id, this.time + (p.isBot ? 4.2 : 1.8) + (p.isBot ? p.stun : 0));
    this.cooldowns.set('slam:' + p.id, this.time + (p.isBot ? 6.0 : 3.0) + (p.isBot ? p.stun : 0));
    if (!silent) {
      const who = byName ? `${p.isBot ? 'was caught by' : 'was taken by'} ${byName}` : 'turned';
      this.emit('infect', `${p.name} ${who}`, p.x, p.z, 'infect', byId || p.id);
    }
  }

  // ---------- Update loop ----------
  update(dt) {
    dt = clamp(+dt || 0, 0, 0.05);
    this.time += dt;
    this.prune(Date.now());

    if (this.phase === 'ended') {
      if (this.time >= this.endedUntil) this.newRound(this.round + 1);
      return;
    }

    for (const p of [...this.players.values()]) {
      if (p.kind === 0 && p.dead && this.time >= p.deadUntil) {
        const kid = p.killerId, kname = p.killerName;
        p.dead = 0; p.deadUntil = 0; p.killerId = null; p.killerName = '';
        this.makeNextbot(p, false, kid, kname || 'a Nextbot');
        if (!p.isBot) this.emit('respawn', `${p.name} respawned as ${p.nb.toUpperCase()}`, p.x, p.z, 'respawn', p.id);
        continue;
      }
      if (p.kind === 0) {
        if (p.dead) continue;
        if (p.surge > 0) p.surge = Math.max(0, p.surge - dt);
        if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
        if (p.slow > 0) p.slow = Math.max(0, p.slow - dt);
        if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      }
      if (p.isBot) {
        if (p.kind === 0) this.updateHumanBot(p, dt);
        else this.updateNextbotBot(p, dt);
      }
    }

    this.checkPickups();
    if (this.collected >= ORBS_TO_WIN) {
      this.endRound('humans');
      return;
    }
    this.checkTags();
    let humans = 0, dying = 0;
    for (const p of this.players.values()) {
      if (p.kind !== 0) continue;
      if (p.dead) dying++; else humans++;
    }
    if (humans === 0 && dying === 0) this.endRound('nextbots');
  }

  endRound(winner) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.winner = winner;
    this.wins[winner] = (this.wins[winner] || 0) + 1;
    this.endedUntil = this.time + ROUND_END_SECONDS;
    if (winner === 'humans') this.emit('win', 'SURVIVORS SECURED ALL 30 CORES', 0, 0, 'win-humans');
    else this.emit('win', 'THE NEXTBOTS TOOK EVERYONE', 0, 0, 'win-nextbots');
  }

  checkPickups() {
    const takenOrbs = [];
    for (const orb of this.orbs) {
      let taker = null;
      for (const p of this.players.values()) {
        if (p.kind !== 0 || p.dead || p.hidden >= 0) continue;
        if (Math.abs((p.y || 0) - (orb.y || 0)) > 1.6) continue; // stacked decks: no pickup through a ceiling
        if (dist2(p.x, p.z, orb.x, orb.z) < 1.18) { taker = p; break; }
      }
      if (taker) {
        takenOrbs.push({ orb, taker });
      }
    }
    if (takenOrbs.length) {
      for (const { orb, taker } of takenOrbs) {
        if (this.phase === 'ended') break;
        const idx = this.orbs.findIndex((o) => o.id === orb.id);
        if (idx < 0) continue;
        this.orbs.splice(idx, 1);
        this.collected++;
        this.emit('orb', `${taker.name} secured a core · ${this.collected}/${ORBS_TO_WIN}`, orb.x, orb.z, 'orb', taker.id);
        if (this.collected >= ORBS_TO_WIN) break;
        if (this.orbs.length < ACTIVE_ORBS) this.addOrb({ x: orb.x, z: orb.z, y: orb.y || 0 });
      }
    }

    const takenPups = [];
    for (const pup of this.pups) {
      for (const p of this.players.values()) {
        if (p.kind !== 0 || p.dead || p.hidden >= 0) continue;
        if (Math.abs((p.y || 0) - (pup.y || 0)) > 1.6) continue;
        if (dist2(p.x, p.z, pup.x, pup.z) < 1.25) { takenPups.push({ pup, taker: p }); break; }
      }
    }
    for (const { pup, taker } of takenPups) {
      const idx = this.pups.findIndex((u) => u.id === pup.id);
      if (idx < 0) continue;
      this.pups.splice(idx, 1);
      if (pup.type === 'surge') taker.surge = Math.max(taker.surge, 7.5);
      else taker.shield = Math.max(taker.shield, 16);
      this.emit('power', `${taker.name} grabbed ${pup.type === 'surge' ? 'SURGE' : 'AEGIS'}`, pup.x, pup.z, 'power', taker.id);
      this.addPup(this.pups);
    }
  }

  checkTags() {
    const nextbots = this.getNextbots();
    for (const nb of nextbots) {
      for (const h of this.players.values()) {
        if (h.kind !== 0 || h.dead) continue;
        if (h.hidden >= 0) continue; // inside a locker: untargetable and untouchable
        if (nb.hidden >= 0) continue;
        if (h.invuln > 0) continue;
        if (Math.abs((h.y || 0) - (nb.y || 0)) > 1.9) continue; // different deck: no tag through the floor
        if (dist2(h.x, h.z, nb.x, nb.z) > 1.28) continue;
        if (h.shield > 0) {
          h.shield = 0;
          h.invuln = 1.2;
          this.emit('fx', '', h.x, h.z, 'shieldbreak', nb.id);
          continue;
        }
        this.killHuman(h, nb);
      }
    }
  }

  // GMod death: the human drops on the spot, waits DEATH_RESPAWN_SECONDS, then comes back as a Nextbot.
  killHuman(h, nb) {
    if (h.kind !== 0 || h.dead) return;
    if (h.hidden >= 0) {
      const l = LOCKERS[h.hidden];
      h.hidden = -1;
      if (l) { h.x = l.outX; h.z = l.outZ; }
    }
    h.dead = 1;
    h.deadUntil = this.time + DEATH_RESPAWN_SECONDS;
    h.killerId = nb ? nb.id : null;
    h.killerName = nb ? nb.name : 'a Nextbot';
    h.surge = 0; h.shield = 0; h.slow = 0; h.lungeT = 0;
    h.vx = 0; h.vz = 0; h.vy = 0; h.sp = 0; h.y = this.groundY(h.x, h.z, h.y || 0); h.onGround = true;
    h.invuln = Math.max(h.invuln, DEATH_RESPAWN_SECONDS + 0.4);
    h.path = []; h.pathT = 0; h.flee = false; h.goal = null; h.goalT = 0; h.stall = 0;
    this.emit('death', `${h.name} was caught by ${nb ? nb.name : 'the Nextbot'}`, h.x, h.z, 'death', h.id);
  }

  // ---------- NPC human AI ----------
  updateHumanBot(p, dt) {
    if (p.dead) { p.vx = 0; p.vz = 0; p.sp = 0; return; }
    p.pathT -= dt;
    p.goalT -= dt;
    if (p.pathT <= 0 || !p.path || p.path.length === 0) {
      p.pathT = p.flee ? rnd(0.85, 1.25) : rnd(0.45, 0.7);
      this.planHumanBot(p);
    }
    while (p.path.length > 1 && dist2(p.x, p.z, p.path[0].x, p.path[0].z) < 0.55) p.path.shift();
    let dx = 0, dz = 0;
    if (p.path.length) {
      const wp = p.path[0];
      const ddx = wp.x - p.x, ddz = wp.z - p.z;
      const len = Math.hypot(ddx, ddz);
      if (len > 0.05) { dx = ddx / len; dz = ddz / len; }
      if (len < 0.45) p.path.shift();
    }
    // Sidestep a lunging Nextbot so its momentum carries it past.
    if (p.dodgeT > 0) p.dodgeT -= dt;
    if (p.dodgeT <= 0 && p.flee) {
      for (const q of this.players.values()) {
        if (q.kind !== 1 || (q.lungeT || 0) < 0.08) continue;
        const ddx = p.x - q.x, ddz = p.z - q.z;
        const d = Math.hypot(ddx, ddz);
        if (d > 0.4 && d < 7.6) {
          const nx = ddx / d, nz = ddz / d;
          let sx = -nz, sz = nx;
          if (!isFree(p.x + sx * 1.6, p.z + sz * 1.6, 0.46, p.y || 0)) { sx = -sx; sz = -sz; }
          if (!isFree(p.x + sx * 1.6, p.z + sz * 1.6, 0.46, p.y || 0)) { sx = nx; sz = nz; }
          p.dodgeX = sx; p.dodgeZ = sz; p.dodgeT = 0.5;
          p.stall = 0;
          break;
        }
      }
    }
    if (p.dodgeT > 0) {
      dx = dx * 0.12 + p.dodgeX;
      dz = dz * 0.12 + p.dodgeZ;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
    }
    if (p.flee) p.stall += dt; else p.stall = 0;
    stepHuman(p, dt, dx, dz, {
      base: p.flee ? 5.45 : 4.5, sprint: p.flee, surge: p.surge > 0, slow: p.slow > 0, jump: false,
    });
    if (p.flee && Math.hypot(p.vx, p.vz) < 1.0 && p.stall > 0.45) {
      p.stall = 0; p.goal = null; p.goalT = 0; p.pathT = 0;
    }
  }

  planHumanBot(p) {
    const threats = [];
    let nearest = null, nd = Infinity;
    for (const q of this.players.values()) {
      if (q.kind !== 1) continue;
      const d = dist2(p.x, p.z, q.x, q.z);
      threats.push(q);
      if (d < nd) { nd = d; nearest = q; }
    }
    const fleeing = !!nearest && nd < 11.5;
    let goal = null;

    if (fleeing) {
      // Keep the current escape route unless it became dangerous or was reached.
      if (p.flee && p.goal && p.goalT > 0) {
        const dg = dist2(p.x, p.z, p.goal.x, p.goal.z);
        let minT = 30;
        for (const t of threats) minT = Math.min(minT, dist2(p.goal.x, p.goal.z, t.x, t.z));
        if (dg > 2.2 && minT > 6.2) goal = p.goal;
      }
      if (!goal) {
        let bestScore = -Infinity;
        for (let i = 0; i < 34; i++) {
          const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
          const dSelf = Math.hypot(c.x - p.x, c.z - p.z);
          if (dSelf < 5 || dSelf > 18) continue;
          let minT = 30;
          for (const t of threats) minT = Math.min(minT, dist2(c.x, c.z, t.x, t.z));
          if (minT < 7.2) continue;
          const score = minT * 1.35 + Math.min(dSelf, 12) * 0.2 + Math.random() * 1.5;
          if (score > bestScore) { bestScore = score; goal = c; }
        }
        if (!goal) {
          let far = 0;
          for (let i = 0; i < 10; i++) {
            const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
            let minT = 30;
            for (const t of threats) minT = Math.min(minT, dist2(c.x, c.z, t.x, t.z));
            if (minT > far) { far = minT; goal = c; }
          }
        }
        p.goalT = rnd(1.8, 2.6);
      }
    }
    if (!goal) {
      let bestScore = -Infinity;
      for (const o of this.orbs) {
        const d = dist2(p.x, p.z, o.x, o.z);
        let minT = 30;
        for (const t of threats) minT = Math.min(minT, dist2(o.x, o.z, t.x, t.z));
        if (minT < 5.2) continue;
        const score = -d + Math.min(minT, 14) * 1.25 + Math.random() * 2.0;
        if (score > bestScore) { bestScore = score; goal = o; }
      }
      if (!goal) {
        for (const u of this.pups) {
          const d = dist2(p.x, p.z, u.x, u.z);
          if (d < 7 && nd > 9.5) { goal = u; break; }
        }
      }
      if (!goal) {
        let bestScore = -Infinity;
        for (let i = 0; i < 16; i++) {
          const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
          const dSelf = Math.hypot(c.x - p.x, c.z - p.z);
          if (dSelf < 3 || dSelf > 14) continue;
          let minT = 30;
          for (const t of threats) minT = Math.min(minT, dist2(c.x, c.z, t.x, t.z));
          const score = minT + Math.random() * 2;
          if (score > bestScore) { bestScore = score; goal = c; }
        }
      }
    }
    if (!goal) goal = FLOOR_SPOTS.length ? FLOOR_SPOTS[(FLOOR_SPOTS.length * 0.5) | 0] : { x: 0, z: 0 };
    p.flee = fleeing;
    p.goal = goal;
    p.path = findPath(p.x, p.z, goal.x, goal.z, p.y || 0, goal.y || 0);
  }

  // ---------- NPC Nextbot AI ----------
  updateNextbotBot(p, dt) {
    if (p.stun > 0) {
      p.stun = Math.max(0, p.stun - dt);
      stepNextbot(p, dt, 0, 0, { maxMul: AI_SPEED_MUL });
      return;
    }
    let target = null, best = Infinity;
    const py = p.y || 0;
    for (const h of this.players.values()) {
      if (h.kind !== 0 || h.dead || h.hidden >= 0) continue;
      // Multi-level maps: include the deck height so a human directly above/below is not 'close'.
      const d = Math.hypot(dist2(p.x, p.z, h.x, h.z), (h.y || 0) - py);
      // Fallen-behind nextbots prefer the closest human; slight spread avoids all stacking.
      if (d < best) { best = d; target = h; }
    }
    if (!target) {
      stepNextbot(p, dt, 0, 0, { maxMul: AI_SPEED_MUL });
      return;
    }
    p.pathT -= dt;
    // Pass the actor heights so multi-level maps only take direct lines / paths on their own deck.
    let direct = lineClear(p.x, p.z, target.x, target.z, 0.56, py);
    if (p.pathT <= 0 || (!direct && (!p.path || p.path.length === 0))) {
      p.pathT = 0.3 + Math.random() * 0.12;
      if (direct) p.path = [];
      else p.path = findPath(p.x, p.z, target.x, target.z, py, target.y || 0);
    }
    let wx = target.x, wz = target.z;
    if (!direct && p.path && p.path.length) {
      while (p.path.length > 1 && dist2(p.x, p.z, p.path[0].x, p.path[0].z) < 0.62) p.path.shift();
      wx = p.path[0].x; wz = p.path[0].z;
      if (lineClear(p.x, p.z, target.x, target.z, 0.56, py)) { direct = true; wx = target.x; wz = target.z; p.path = []; }
    }
    let dx = wx - p.x, dz = wz - p.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;

    if (best < 6.4 && best > 3.2 && direct) {
      const lc = this.cooldowns.get('lunge:' + p.id) || 0;
      if (this.time >= lc && (p.lungeT || 0) <= 0) {
        // Aim at a point slightly ahead of a moving target.
        const lead = target.vx * 0.16, leadz = target.vz * 0.16;
        const adx = target.x + lead - p.x, adz = target.z + leadz - p.z;
        nextbotLunge(p, adx, adz, 8.0);
        this.cooldowns.set('lunge:' + p.id, this.time + rnd(6.5, 8.5));
        this.emit('fx', '', p.x, p.z, 'lunge', p.id);
      }
    }
    if (best < 4.3) this.doSlam(p);

    stepNextbot(p, dt, dx, dz, { maxMul: AI_SPEED_MUL });
  }

  // ---------- Networking helpers ----------
  adopt(snap) {
    if (!snap) return;
    this.mapId = normalizeMapId(snap.mapId);
    setActiveMap(this.mapId);
    this.time = +snap.time || 0;
    this.phase = snap.phase === 'ended' ? 'ended' : 'playing';
    this.winner = snap.winner || '';
    this.round = +snap.round || 1;
    this.collected = +snap.collected || 0;
    this.wins = { humans: snap.wins?.humans | 0, nextbots: snap.wins?.nextbots | 0 };
    this.endedUntil = this.time + (+snap.endedIn || 0);
    this.orbs = (snap.orbs || []).map((o) => ({ id: o.id, x: +o.x, z: +o.z, y: +o.y || 0 }));
    this.pups = (snap.pups || []).map((u) => ({ id: u.id, x: +u.x, z: +u.z, type: u.type === 'aegis' ? 'aegis' : 'surge', y: +u.y || 0 }));
    this.players = new Map();
    this.cooldowns = new Map();
    this.events = (snap.events || []).map((e) => ({ ...e }));
    this.nextEventId = Math.max(Date.now(), this.events.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1);
    this.orbSeq = this.orbs.reduce((m, o) => Math.max(m, o.id || 0), 0) + 1;
    this.pupSeq = this.pups.reduce((m, u) => Math.max(m, u.id || 0), 0) + 1;
    for (const s of snap.players || []) {
      const p = this.newPlayerRecord(s.id, s.name, !!s.isBot);
      p.kind = s.kind === 1 ? 1 : 0;
      p.x = +s.x || 0; p.z = +s.z || 0; p.y = +s.y || 0; p.yaw = +s.yaw || 0;
      p.vx = +s.vx || 0; p.vz = +s.vz || 0; p.hidden = Number.isInteger(s.hidden) ? s.hidden : -1;
      p.surge = +s.surge || 0; p.shield = +s.shield || 0; p.slow = +s.slow || 0; p.invuln = 0;
      p.img = typeof s.img === 'string' ? s.img.slice(0, CUSTOM_MAX_URL) : '';
      p.custom = !!p.img;
      p.char = sanitizeCharacterId(s.char || DEFAULT_CHARACTER_ID);
      p.nb = sanitizeNextbotId(s.nb || DEFAULT_NEXTBOT_ID);
      p.dead = s.dead ? 1 : 0;
      p.deadUntil = p.dead ? this.time + (+s.deadIn || 0) : 0;
      p.killerId = p.dead ? (s.killerId || null) : null;
      p.killerName = p.dead ? (s.killerName || '') : '';
      p.lastSeen = Date.now();
      p.path = []; p.pathT = 0; p.flee = false; p.goal = null; p.goalT = 0; p.dodgeT = 0; p.stun = 0;
      if (p.isBot) {
        if (p.kind === 1) {
          p.invuln = 0;
          this.cooldowns.set('lunge:' + p.id, this.time + rnd(1.2, 2.4));
          this.cooldowns.set('slam:' + p.id, this.time + rnd(2.5, 4.0));
        }
      }
      this.players.set(p.id, p);
    }
  }
}
