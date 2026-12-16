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
export const NEXTBOT_SPEED = 12.9;     // user-tuned: Nextbot chase speed is 1.5x the old 8.6 (GMod bots out-run the 320 u/s survivor)
export const AI_SPEED_MUL = 0.95;      // AI Nextbots run at 0.95x base; a bhop chain can still out-run them in bursts
export const NEXTBOT_ACCEL = 27.75;    // 1.5x of 18.5: keeps the 0.46 s velocity response, so top chase speed scales with NEXTBOT_SPEED
export const NEXTBOT_DRAG = 2.35;
export const NEXTBOT_STOP_DRAG = 4.0;
export const NEXTBOT_RECOVER = 0.46;   // seconds of weak steering after a dash: the window to 'break its ankles'
export const NEXTBOT_LUNGE_COOLDOWN_MIN = 3.2;
export const NEXTBOT_LUNGE_COOLDOWN_MAX = 4.8;
export const SWIM_DEPTH = 1.35;        // feet depth while floating (eyes just above the surface)
export const SWIM_SPEED_MUL = 0.6;     // swim wish speed vs run speed
export const WADE_DEPTH = 1.0;         // water depth (m) where wading becomes swimming
export const MID_ROUND_JOIN_GRACE = 1.25; // seconds into a round before late joiners spawn as Nextbots
export const CUSTOM_MAX_URL = 200;
export const ROUND_END_SECONDS = 8.2;
export const LUNGE_COOLDOWN = 3.2;
export const SLAM_COOLDOWN = 8.5;
export const FRENZY_COOLDOWN = 12;
export const FRENZY_DURATION = 3.8;
export const MAX_PLAYERS = 32;
export const DEATH_RESPAWN_SECONDS = 3.0;

const BOT_NAMES = ['MAYA', 'JUNO', 'ROOK'];
export const HUMAN_BOT_FLEE = 6.7;     // AI human bot sprint when hunted (still slower than a running player)
export const HUMAN_BOT_RUN = 5.5;      // AI human bot cruise speed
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

// Water surface height (metres) at (x, z), or null when the map has no water there. Maps opt in by
// exporting waterAt(x, z) -> number (surface y) | null (gm_construct lake, gm_flatgrass ring).
export function waterSurfaceAt(map, x, z) {
  if (!map || typeof map.waterAt !== 'function') return null;
  const w = +map.waterAt(x, z);
  return Number.isFinite(w) ? w : null;
}

export function stepHuman(body, dt, dx, dz, opts = {}) {
  if (!(dt > 0)) return;
  let len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; len = 1; }
  // Garry's Mod default movement is the full 320 u/s run speed; +speed (Shift) walks at 150 u/s.
  const base = opts.base ?? (opts.walk ? HUMAN_WALK : HUMAN_RUN);
  const mult = (opts.surge ? 1.42 : 1) * (opts.slow ? 0.62 : 1);
  const crouch = !!opts.crouch;
  const map = opts.map || getActiveMap();
  const floorFn = typeof opts.floorAt === 'function' ? opts.floorAt
    : (map && typeof map.floorAt === 'function' ? map.floorAt : null);
  const floorAt = floorFn
    ? (x, z, yRef) => { const f = +floorFn(x, z, yRef); return Number.isFinite(f) ? f : 0; }
    : null;
  const onGround = body.onGround !== false;
  body.swimJumpCD = Math.max(0, (body.swimJumpCD || 0) - dt);
  const feet0 = +body.y || 0;
  // Source-style water: maps expose waterAt(x, z) -> surface height or null. Wading slows you down;
  // waist-deep water switches to floating/swimming (slow paddle, dive momentum carries, walk out on shore).
  const waterY = waterSurfaceAt(map, body.x, body.z);
  const depth0 = waterY == null ? 0 : waterY - feet0;
  const swimming = depth0 >= WADE_DEPTH;
  const wadeMul = swimming ? 1 : (depth0 > 0 ? 1 - 0.45 * Math.min(1, depth0) : 1);
  const maxGround = base * mult * (swimming ? SWIM_SPEED_MUL : wadeMul);
  let vx = body.vx || 0, vz = body.vz || 0;

  // Jump BEFORE ground friction: holding jump on the landing tick keeps every bit of momentum (auto-bhop).
  let jumped = false;
  if (opts.jump && onGround && !swimming) {
    body.vy = HUMAN_JUMP * (depth0 > 0 ? 1 - 0.55 * Math.min(1, depth0) : 1);
    body.onGround = false;
    jumped = true;
  }
  const ground = onGround && !jumped && !swimming;

  if (swimming) {
    // Water drag + slow paddle: a dive keeps its momentum for a moment, then you settle at swim speed.
    const wd = Math.exp(-1.0 * dt);
    vx *= wd; vz *= wd;
    if (len > 0.01) {
      const current = vx * dx + vz * dz;
      const add = maxGround - current;
      if (add > 0) {
        const acc = Math.min(4.5 * maxGround * dt, add);
        vx += dx * acc; vz += dz * acc;
      }
    }
  } else if (ground) {
    // Source PM_Friction: drop = max(speed, stopspeed) * friction * dt.
    // Crouching never bleeds momentum, and walking (SHIFT) only sheds speed above the walk cap.
    const sp = Math.hypot(vx, vz);
    const keepMomentum = (crouch && sp > SV_STOPSPEED) || (opts.walk && sp > maxGround);
    if (sp > 0.0001 && !keepMomentum) {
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
    // Grounded: can step up at most SV_STEP_HEIGHT (ramps / small stairs). Swimmers may climb onto any
    // floor up to the water surface (so you can walk out of the lake). Airborne: a floor above the feet
    // is the side of a deck, so it blocks. Slide along the free axis if one is blocked.
    const stepFrom = ground ? refFloor : feet;
    const maxFloor = swimming
      ? Math.max(refFloor + SV_STEP_HEIGHT, waterY != null ? waterY + 0.02 : feet + 0.55)
      : (ground ? refFloor + SV_STEP_HEIGHT : feet + 0.12);
    const floorOk = (x, z) => floorAt(x, z, stepFrom) <= maxFloor + 1e-4;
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
  if (swimming) {
    // Buoyancy: float with the feet SWIM_DEPTH under the surface (damped spring). If a standable floor
    // sits within wading depth of the surface here, land on it instead so you can walk out of the water.
    const waterHere = waterSurfaceAt(map, nx, nz);
    const surf = waterHere == null ? waterY : waterHere;
    const floorY = floorAt ? floorAt(nx, nz, surf - 0.05) : null;
    if (floorY != null && floorY >= surf - WADE_DEPTH) {
      body.y = floorY; body.vy = 0; body.onGround = true;
    } else {
      // Jumping in water ("sharking"): a tap of SPACE pushes you up so you can hop up a ledge or the shore.
      if (opts.jump && (body.swimJumpCD || 0) <= 0) { body.vy = Math.min(4.6, (body.vy || 0) + 3.6); body.swimJumpCD = 0.55; }
      const targetY = surf - SWIM_DEPTH;
      body.vy = (body.vy || 0) + ((targetY - feet0) * 16 - (body.vy || 0) * 6) * dt;
      body.vy = clamp(body.vy, -4.5, 4.5);
      body.y = feet0 + body.vy * dt;
      body.onGround = false;
    }
  } else if (ground) {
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

export function nextbotLunge(body, dx, dz, power = 13.2) {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  dx /= len; dz /= len;
  body.vx += dx * power;
  body.vz += dz * power;
  const sp = Math.hypot(body.vx, body.vz);
  const cap = NEXTBOT_SPEED * 1.95;
  if (sp > cap) { body.vx *= cap / sp; body.vz *= cap / sp; }
  body.lungeT = 0.42;
  body.recoverT = 0;
}

// GMod-like steering: acceleration is limited and ground friction carries old velocity.
// A lunge is a committed dash: steering authority collapses while it runs, so a human who side-steps
// or weaves makes the Nextbot fly past ("break its ankles"). After the dash it needs NEXTBOT_RECOVER
// seconds to regain its footing, then the chase resumes.
export function stepNextbot(body, dt, dx, dz, opts = {}) {
  if (!(dt > 0)) return;
  let len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; len = 1; }
  const frenzy = opts.frenzy ? 1 : 0;
  const map = opts.map || getActiveMap();
  // Water: wading Nextbots lose speed and a dash dies in waist-deep water.
  const waterY = waterSurfaceAt(map, body.x, body.z);
  const depth = waterY == null ? 0 : Math.max(0, waterY - (+body.y || 0));
  const wadeMul = depth > 0.12 ? Math.max(0.55, 1 - 0.4 * Math.min(1, depth / 1.2)) : 1;
  const maxSpeed = NEXTBOT_SPEED * (opts.maxMul ?? 1) * (frenzy ? 1.22 : 1) * wadeMul;
  const lunging = (body.lungeT || 0) > 0;
  if (lunging) {
    body.lungeT = Math.max(0, body.lungeT - dt);
    if (depth >= WADE_DEPTH) body.lungeT = 0;
    if (body.lungeT === 0) body.recoverT = NEXTBOT_RECOVER;
  }
  const recovering = !lunging && (body.recoverT || 0) > 0;
  if (recovering) body.recoverT = Math.max(0, body.recoverT - dt);
  const steer = lunging ? 0.1 : recovering ? 0.38 : 1;
  const accel = NEXTBOT_ACCEL * (opts.accelMul ?? 1) * (frenzy ? 1.28 : 1) * wadeMul * steer * (len > 0.01 ? 1 : 0);
  const prevSp = Math.hypot(body.vx, body.vz);

  body.vx += dx * accel * dt;
  body.vz += dz * accel * dt;

  const drag = (len > 0.01 ? NEXTBOT_DRAG * (opts.dragMul ?? 1) : NEXTBOT_STOP_DRAG)
    * (lunging ? 0.22 : recovering ? 0.55 : 1) * (frenzy ? 0.82 : 1);
  const damp = Math.exp(-drag * dt);
  body.vx *= damp;
  body.vz *= damp;

  let sp = Math.hypot(body.vx, body.vz);
  if (lunging) {
    const cap = NEXTBOT_SPEED * 1.95;
    if (sp > cap) { body.vx *= cap / sp; body.vz *= cap / sp; sp = cap; }
  } else {
    // Normal chasing is capped at maxSpeed; leftover dash speed bleeds away. During recovery the extra
    // speed carries the Nextbot past its target while it can barely steer.
    const bleed = recovering ? 1.15 : 5.0;
    const allowed = Math.max(maxSpeed, prevSp * Math.exp(-bleed * dt));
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
  const fl = map && typeof map.floorAt === 'function' ? +map.floorAt(nx, nz, feet) : 0;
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
      recoverT: 0, flankSide: 0, stuckT: 0, stuckX: 0, stuckZ: 0, pathGoalX: 0, pathGoalZ: 0, dodgeCD: 0,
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
    p.recoverT = 0; p.stuckT = 0; p.dodgeCD = 0; p.flankSide = Math.random() < 0.5 ? 1 : -1;
    p.targetId = ''; p.pathGoalX = 0; p.pathGoalZ = 0; p.stuckX = 0; p.stuckZ = 0;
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
    this.roundStartAt = this.time;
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
    // Joining a round that is already running: you drop in as a Nextbot.
    const late = this.phase === 'playing' && (this.time - (this.roundStartAt ?? 0)) > MID_ROUND_JOIN_GRACE;
    if (late) {
      p.kind = 1;
      const sp = this.pickNextbotSpawn();
      p.x = sp.x; p.z = sp.z; p.y = sp.y || 0; p.yaw = Math.atan2(-p.x, -p.z);
      if (!nb) p.nb = NEXTBOT_IDS[(Math.random() * NEXTBOT_IDS.length) | 0] || DEFAULT_NEXTBOT_ID;
      p.flankSide = Math.random() < 0.5 ? 1 : -1;
      this.cooldowns.set('lunge:' + p.id, this.time + rnd(1.2, 2.2));
      this.cooldowns.set('slam:' + p.id, this.time + rnd(2.5, 4.0));
      this.players.set(id, p);
      this.emit('join', `${p.name} joined mid-round as a Nextbot`, p.x, p.z, 'join', p.id);
    } else {
      const used = [];
      for (const h of this.players.values()) if (h.kind === 0) used.push({ x: h.x, z: h.z });
      const sp = this.chooseSpawn(used);
      p.x = sp.x; p.z = sp.z; p.y = sp.y || 0; p.yaw = Math.atan2(0 - p.x, 0 - p.z);
      p.flankSide = Math.random() < 0.5 ? 1 : -1;
      this.players.set(id, p);
      this.emit('join', `${p.name} joined the room`, p.x, p.z, 'join', p.id);
    }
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
    this.cooldowns.set(key, this.time + (p.isBot ? 9.5 : SLAM_COOLDOWN));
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
    p.vx *= 0.3; p.vz *= 0.3; p.path = []; p.pathT = 0; p.flee = false; p.stall = 0; p.recoverT = 0; p.dodgeCD = 0;
    p.onGround = true;
    // Never come back as a Nextbot inside a wall or a sealed pocket: use a free Nextbot spawn instead.
    if (!isFree(p.x, p.z, NEXTBOT_R - 0.02, p.y || 0)) {
      const sp = this.pickNextbotSpawn();
      p.x = sp.x; p.z = sp.z; p.y = sp.y || this.groundY(sp.x, sp.z);
    }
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

  // A path is usable when it exists and, if it is a single waypoint, that waypoint is visible from
  // here (findPath falls back to a straight-line [goal] when it cannot route, which walks into walls).
  usablePath(p, gx, gz, gy, radius = 0.45) {
    const path = findPath(p.x, p.z, gx, gz, p.y || 0, gy ?? (p.y || 0));
    if (!path || !path.length) return null;
    if (path.length === 1) {
      const w = path[0];
      if (Math.hypot(w.x - p.x, w.z - p.z) > 1.2 && !lineClear(p.x, p.z, w.x, w.z, radius, p.y || 0)) return null;
    }
    return path;
  }

  // ---------- NPC human AI ----------
  updateHumanBot(p, dt) {
    if (p.dead) { p.vx = 0; p.vz = 0; p.sp = 0; return; }
    // Rescue: if a bot ends up wedged inside geometry or a sealed gap, steer straight to the nearest
    // free cell instead of standing still for the rest of the round.
    if (isFree(p.x, p.z, 0.3, p.y || 0)) p.rescueT = 0;
    else if (!(p.rescueT > 0)) p.rescueT = 0.25;
    if (p.rescueT > 0) {
      p.rescueT -= dt;
      let best = null, bestD = Infinity;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        for (const rad of [1.2, 2.2, 3.4, 5.0]) {
          const x = p.x + Math.cos(a) * rad, z = p.z + Math.sin(a) * rad;
          if (!isFree(x, z, 0.42, p.y || 0)) continue;
          if (rad < bestD) { bestD = rad; best = { x, z }; }
          break;
        }
      }
      if (best) {
        const ex = best.x - p.x, ez = best.z - p.z, el = Math.hypot(ex, ez) || 1;
        stepHuman(p, dt, ex / el, ez / el, { base: HUMAN_BOT_FLEE, surge: false, slow: false, jump: false });
        return;
      }
    }
    p.pathT -= dt;
    p.goalT -= dt;
    if (p.dodgeCD > 0) p.dodgeCD = Math.max(0, p.dodgeCD - dt);
    if (p.pathT <= 0 || !p.path || p.path.length === 0) {
      p.pathT = p.flee ? rnd(0.6, 0.9) : rnd(0.35, 0.6);
      this.planHumanBot(p);
    }
    // Drop an orb route at once when a Nextbot shows up close.
    if (!p.flee && p.pathT > 0.1) {
      for (const q of this.players.values()) {
        if (q.kind !== 1 || q.dead) continue;
        if (Math.hypot(dist2(p.x, p.z, q.x, q.z), (q.y || 0) - (p.y || 0)) < 13) { p.pathT = 0; this.planHumanBot(p); break; }
      }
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
    // Weave: read a charging Nextbot's velocity and step off its line. A dash cannot turn, so the
    // Nextbot flies past ("break its ankles") and needs its recovery window to turn back.
    if (p.dodgeT > 0) p.dodgeT = Math.max(0, p.dodgeT - dt);
    if (p.dodgeT <= 0 && !(p.dodgeCD > 0)) {
      for (const q of this.players.values()) {
        if (q.kind !== 1 || q.dead) continue;
        const rx = p.x - q.x, rz = p.z - q.z;
        const d = Math.hypot(rx, rz, (p.y || 0) - (q.y || 0));
        if (d > 9.5 || d < 0.25) continue;
        const qs = Math.hypot(q.vx || 0, q.vz || 0);
        const lunging = (q.lungeT || 0) > 0;
        const closing = qs > 3.5 && ((q.vx || 0) * rx + (q.vz || 0) * rz) / (Math.max(0.01, Math.hypot(rx, rz)) * qs) > 0.55;
        if (!lunging && !(closing && d < 6.5)) continue;
        const vx = lunging ? (q.vx || 0) : rx, vz = lunging ? (q.vz || 0) : rz;
        const vl = Math.hypot(vx, vz) || 1;
        let sx = -vz / vl, sz = vx / vl;
        if (!isFree(p.x + sx * 1.8, p.z + sz * 1.8, 0.46, p.y || 0)) { sx = -sx; sz = -sz; }
        if (!isFree(p.x + sx * 1.8, p.z + sz * 1.8, 0.46, p.y || 0)) { sx = rx / Math.max(0.01, d); sz = rz / Math.max(0.01, d); }
        p.dodgeX = sx; p.dodgeZ = sz; p.dodgeT = 0.42; p.dodgeCD = 0.85; p.stall = 0;
        break;
      }
    }
    if (p.dodgeT > 0) {
      dx = dx * 0.1 + p.dodgeX * 1.3;
      dz = dz * 0.1 + p.dodgeZ * 1.3;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
    }
    if (p.flee) p.stall += dt; else p.stall = 0;
    stepHuman(p, dt, dx, dz, {
      base: (p.flee || p.dodgeT > 0) ? HUMAN_BOT_FLEE : HUMAN_BOT_RUN, surge: p.surge > 0, slow: p.slow > 0, jump: false,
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
    const fleeing = !!nearest && nd < 16.5;
    let goal = null;

    if (fleeing) {
      // Keep the current escape route unless it became dangerous or was reached.
      if (p.flee && p.goal && p.goalT > 0) {
        const dg = dist2(p.x, p.z, p.goal.x, p.goal.z);
        let minT = 30;
        for (const t of threats) minT = Math.min(minT, dist2(p.goal.x, p.goal.z, t.x, t.z));
        if (dg > 2.0 && minT > 7.5) goal = p.goal;
      }
      if (!goal) {
        let bestScore = -Infinity;
        for (let i = 0; i < 34; i++) {
          const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
          const dSelf = Math.hypot(c.x - p.x, c.z - p.z);
          if (dSelf < 5 || dSelf > 26) continue;
          let minT = 30;
          for (const t of threats) minT = Math.min(minT, dist2(c.x, c.z, t.x, t.z));
          if (minT < 8.5) continue;
          const score = minT * 1.45 + Math.min(dSelf, 16) * 0.15 + Math.random() * 1.5;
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
        p.goalT = rnd(1.5, 2.2);
      }
    }
    if (!goal) {
      let bestScore = -Infinity;
      for (const o of this.orbs) {
        const d = dist2(p.x, p.z, o.x, o.z);
        let minT = 30;
        for (const t of threats) minT = Math.min(minT, dist2(o.x, o.z, t.x, t.z));
        if (minT < 7.2) continue;
        const score = -d + Math.min(minT, 16) * 1.35 + Math.random() * 2.0;
        if (score > bestScore) { bestScore = score; goal = o; }
      }
      if (!goal) {
        for (const u of this.pups) {
          const d = dist2(p.x, p.z, u.x, u.z);
          if (d < 9 && nd > 12) { goal = u; break; }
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
    if (!fleeing) p.goalT = rnd(1.0, 1.6);
    let path = this.usablePath(p, goal.x, goal.z, goal.y);
          if (!path) {
        // Goal is unreachable (blocked or sealed deck): fall back to a nearby reachable free spot.
        let best = null, bestScore = -Infinity;
        // If the area has no usable route at all (nav gap), keep walking toward the goal and slide
        // along walls: stepHuman's collision handling gets a bot out of most pockets.
        path = [{ x: goal.x, z: goal.z }];
        p.goalT = 0.8;
      for (let i = 0; i < 28; i++) {
        const c = FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0];
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < 2 || d > 16) continue;
        if (Math.abs((c.y || 0) - (p.y || 0)) > 2.4) continue;
        const cy = c.y ?? (p.y || 0);
        if (!isFree(c.x, c.z, 0.45, cy)) continue;
        let minT = 30;
        if (fleeing) for (const t of threats) minT = Math.min(minT, dist2(c.x, c.z, t.x, t.z));
        if (fleeing && minT < 6.5) continue;
        const candPath = this.usablePath(p, c.x, c.z, c.y);
        if (!candPath) continue;
        const sc = (fleeing ? minT : 0) - d * 0.05 + Math.random();
        if (sc > bestScore) { bestScore = sc; best = { c, candPath }; }
      }
      if (best) { goal = best.c; path = best.candPath; p.goal = goal; }
    }
    p.path = path;
  }

  // ---------- NPC Nextbot AI ----------
  updateNextbotBot(p, dt) {
    if (p.stun > 0) {
      p.stun = Math.max(0, p.stun - dt);
      stepNextbot(p, dt, 0, 0, { maxMul: AI_SPEED_MUL });
      return;
    }
    const py = p.y || 0;
    // Target: closest living human on our deck. Keep the previous target unless another is clearly
    // closer, so a pack of Nextbots splits between runners instead of all chasing whoever moved.
    let target = null, realD = Infinity, bestScore = Infinity;
    for (const h of this.players.values()) {
      if (h.kind !== 0 || h.dead || h.hidden >= 0) continue;
      // Never chase a human who is wedged inside geometry: it cannot be reached until they free themselves.
      if (!isFree(h.x, h.z, 0.3, h.y || 0)) continue;
      // Multi-level maps: include the deck height so a human directly above/below is not 'close'.
      const d = Math.hypot(dist2(p.x, p.z, h.x, h.z), (h.y || 0) - py);
      const score = d * (h.id === p.targetId ? 0.8 : 1);
      if (score < bestScore) { bestScore = score; realD = d; target = h; }
    }
    if (!target) {
      p.targetId = ''; p.path = [];
      stepNextbot(p, dt, 0, 0, { maxMul: AI_SPEED_MUL });
      return;
    }
    p.targetId = target.id;
    const ty = target.y || 0;
    const spd = NEXTBOT_SPEED * AI_SPEED_MUL;
    // Lead/intercept: aim where the human will be when we arrive (only if that spot is walkable).
    const eta = clamp(realD / spd, 0.1, 0.55);
    let px = target.x + (target.vx || 0) * eta * 0.9, pz = target.z + (target.vz || 0) * eta * 0.9;
    if (Math.abs(ty - py) > 1.9 || !isFree(px, pz, 0.5, ty)) { px = target.x; pz = target.z; }
    p.pathT -= dt;
    const goalShift = Math.hypot(px - (p.pathGoalX ?? px), pz - (p.pathGoalZ ?? pz));
    // Pass the actor heights so multi-level maps only take direct lines / paths on their own deck.
    let direct = lineClear(p.x, p.z, px, pz, 0.56, py);
    if (p.pathT <= 0 || (!direct && (!p.path || p.path.length === 0)) || goalShift > 2.2) {
      p.pathT = 0.16 + Math.random() * 0.1;
      p.pathGoalX = px; p.pathGoalZ = pz;
      if (direct) p.path = [];
      else p.path = findPath(p.x, p.z, target.x, target.z, py, ty);
    }
    let wx = px, wz = pz;
    if (!direct && p.path && p.path.length) {
      // Corner cutting with look-ahead (like GMod's PathFollower): skip waypoints we can see past.
      while (p.path.length > 1 && lineClear(p.x, p.z, p.path[1].x, p.path[1].z, 0.5, py)) p.path.shift();
      while (p.path.length > 1 && dist2(p.x, p.z, p.path[0].x, p.path[0].z) < 0.75) p.path.shift();
      wx = p.path[0].x; wz = p.path[0].z;
      if (lineClear(p.x, p.z, px, pz, 0.56, py)) { direct = true; wx = px; wz = pz; p.path = []; }
    }
    let dx = wx - p.x, dz = wz - p.z;
    let len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;

    // Pincer: when another Nextbot already chases this human, come in from the other side so one
    // side-step cannot juke both.
    let flanking = false;
    if (direct && realD > 3.2) {
      let pack = 0;
      for (const q of this.players.values()) {
        if (q === p || q.kind !== 1 || q.stun > 0) continue;
        if (q.targetId === target.id) pack++;
      }
      if (pack > 0) {
        const side = p.flankSide || 1;
        const off = clamp(realD * 0.42, 1.4, 3.4);
        const fx = target.x - dz * side * off, fz = target.z + dx * side * off;
        if (isFree(fx, fz, 0.6, ty) && lineClear(p.x, p.z, fx, fz, 0.5, py)) {
          const ax = fx - p.x, az = fz - p.z;
          const al = Math.hypot(ax, az) || 1;
          dx = dx * 0.35 + (ax / al) * 0.65;
          dz = dz * 0.35 + (az / al) * 0.65;
          const dl = Math.hypot(dx, dz) || 1;
          dx /= dl; dz /= dl;
          flanking = true;
        }
      }
    }

    // Lunge: a committed dash with prediction. Never from point-blank (running them down is better
    // than flying past), never while recovering, never in deep water.
    const lunging = (p.lungeT || 0) > 0;
    const recovering = (p.recoverT || 0) > 0;
    const waterY = waterSurfaceAt(getActiveMap(), p.x, p.z);
    const deepWater = waterY != null && waterY - py >= WADE_DEPTH;
    if (!lunging && !recovering && direct && !flanking && !deepWater && realD > 2.9 && realD < 8.2) {
      const lc = this.cooldowns.get('lunge:' + p.id) || 0;
      if (this.time >= lc) {
        const lt = clamp(realD / (spd * 1.5), 0.1, 0.4);
        const gx = target.x + (target.vx || 0) * lt, gz = target.z + (target.vz || 0) * lt;
        // If the lead point is inside a wall, aim straight at the human instead.
        const adx = (isFree(gx, gz, 0.5, ty) ? gx : target.x) - p.x;
        const adz = (isFree(gx, gz, 0.5, ty) ? gz : target.z) - p.z;
        nextbotLunge(p, adx, adz, 13.2);
        this.cooldowns.set('lunge:' + p.id, this.time + rnd(NEXTBOT_LUNGE_COOLDOWN_MIN, NEXTBOT_LUNGE_COOLDOWN_MAX));
        this.emit('fx', '', p.x, p.z, 'lunge', p.id);
      }
    }
    if (realD < 4.3 && Math.abs(ty - py) < 2.0) this.doSlam(p);

    // Anti-stuck: sample our position every 0.45 s. If we meant to move but barely did (pinned on a
    // wall or corner), slide sideways off it, re-plan and flip the flank side.
    p.stuckT = (p.stuckT || 0) + dt;
    if (p.stuckT > 0.45) {
      const moved = Math.hypot(p.x - (p.stuckX ?? p.x), p.z - (p.stuckZ ?? p.z));
      p.stuckT = 0; p.stuckX = p.x; p.stuckZ = p.z;
      if (moved < 0.3 && (direct || len > 0.2) && !(p.lungeT > 0)) {
        p.stuckN = (p.stuckN || 0) + 1;
        p.pathT = 0; p.path = [];
        // Pinned inside geometry (narrow gap or wall pocket): step out to the nearest free cell.
        // Fallback (GMod servers use !reset for this): respawn at a free Nextbot spawn further out.
        const needFree = p.stuckN >= 2 || !isFree(p.x, p.z, 0.62, py);
        if (needFree) {
          let freed = false;
          for (const rad of [0.8, 1.4, 2.0, 2.8, 3.6, 4.8, 6.0, 8.0]) {
            for (let k = 0; k < 24 && !freed; k++) {
              const a = (k / 24) * Math.PI * 2;
              const fx = p.x + Math.cos(a) * rad, fz = p.z + Math.sin(a) * rad;
              if (isFree(fx, fz, 0.64, py)) { p.x = fx; p.z = fz; p.vx = 0; p.vz = 0; freed = true; }
            }
            if (freed) break;
          }
          if (!freed) {
            const sp = this.pickNextbotSpawn();
            p.x = sp.x; p.z = sp.z; p.y = sp.y || this.groundY(sp.x, sp.z); p.vx = 0; p.vz = 0;
            freed = true;
          }
          if (freed) { p.stuckN = 0; p.stuckT = 0; p.path = []; p.pathT = 0; stepNextbot(p, dt, 0, 0, { maxMul: AI_SPEED_MUL }); return; }
        }
        let nx = -dz * (p.flankSide || 1), nz = dx * (p.flankSide || 1);
        if (!isFree(p.x + nx * 1.5, p.z + nz * 1.5, 0.64, py)) { nx = -nx; nz = -nz; p.flankSide = -(p.flankSide || 1); }
        if (isFree(p.x + nx * 1.5, p.z + nz * 1.5, 0.64, py)) {
          dx = nx; dz = nz;
          p.vx += nx * 5.0; p.vz += nz * 5.0;
        }
        // Repeated samples: detour through a random nearby free cell before chasing again.
        if (p.stuckN >= 3) {
          p.stuckN = 0;
          for (let k = 0; k < 12; k++) {
            const a = Math.random() * Math.PI * 2, rad = 2.5 + Math.random() * 4;
            const tx = p.x + Math.cos(a) * rad, tz = p.z + Math.sin(a) * rad;
            if (!isFree(tx, tz, 0.6, py)) continue;
            const detour = findPath(p.x, p.z, tx, tz, py, py);
            if (detour && detour.length && lineClear(p.x, p.z, detour[0].x, detour[0].z, 0.5, py)) { p.path = detour; p.pathT = 0.5; break; }
          }
        }
      } else if (moved >= 0.3) p.stuckN = 0;
    }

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
      p.recoverT = 0; p.dodgeCD = 0; p.stuckT = 0; p.flankSide = Math.random() < 0.5 ? 1 : -1;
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
