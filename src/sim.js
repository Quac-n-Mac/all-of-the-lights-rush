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
export const BHOP_SCALE = 1.3;         // base bhop scaling: +30% air acceleration / air-strafe gain
export const SV_AIR_ACCEL = 12 * BHOP_SCALE;        // sv_airaccelerate (15.6)
export const SV_AIR_WISH_CAP = 0.76;   // 30 u/s air wish cap (PM_AirAccelerate wishspd)
export const SV_AIR_ACCEL_WISH = 11.43 * BHOP_SCALE; // 450 u/s cl_forwardspeed: Source uses the full wish speed in accelspeed (14.859)
export const SV_FRICTION = 4;          // sv_friction
export const SV_STOPSPEED = 2.54;      // 100 u/s
export const HUMAN_MAX_BHOP = Infinity; // bhop speed is unlimited
export const SV_STEP_HEIGHT = 0.85;    // max step-up while grounded (matches gmmallparking collision STEP_UP and stair treads)
export const NEXTBOT_ICE_SPEED_MUL = 1.32; // forest ice mode: faster chase top speed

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
export const HUMAN_BOT_FLEE = HUMAN_RUN; // AI humans use the full 320 u/s run; a bhop chain adds bursts
export const HUMAN_BOT_RUN = HUMAN_RUN;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapPi = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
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
  const bodyR = (typeof opts.radius === 'number' && Number.isFinite(opts.radius) && opts.radius > 0) ? opts.radius
    : (map && typeof map.playerRadius === 'number' && Number.isFinite(map.playerRadius) && map.playerRadius > 0 ? map.playerRadius : HUMAN_R);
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

  // Bhop has no speed limit: stacked air-strafes keep accelerating.
  body.vx = vx; body.vz = vz;

  const px = body.x, pz = body.z;
  const feet = +body.y || 0;
  const refFloor = floorAt ? floorAt(px, pz, feet) : 0;

  // Horizontal move + wall collision. Walls on multi-level maps can carry a y band, so pass feet height.
  const wantX = px + vx * dt;
  const wantZ = pz + vz * dt;
  let nx = wantX, nz = wantZ;
  // Sub-step fast movers so unlimited bhop speed cannot tunnel through a thin wall in one tick.
  const stepLen = Math.hypot(vx * dt, vz * dt);
  const nSub = Math.max(1, Math.ceil(stepLen / Math.max(0.16, bodyR * 0.5)));
  let cx = px, cz = pz;
  for (let si = 1; si <= nSub; si++) {
    const tx = cx + vx * dt / nSub, tz = cz + vz * dt / nSub;
    [cx, cz] = resolveCircle(tx, tz, bodyR, feet);
  }
  nx = cx; nz = cz;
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
      const [tx, tz] = resolveCircle(wantX, pz, bodyR, feet);
      if (floorOk(tx, tz)) { const d = Math.hypot(tx - px, tz - pz); ax = tx; az = tz; bestD = d; }
      const [ux, uz] = resolveCircle(px, wantZ, bodyR, feet);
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

export function nextbotLunge(body, dx, dz, power = 13.2, maxMul = 1.95) {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  dx /= len; dz /= len;
  body.vx += dx * power;
  body.vz += dz * power;
  const sp = Math.hypot(body.vx, body.vz);
  const cap = NEXTBOT_SPEED * maxMul;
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
  // Forest ice maps: faster nextbots with very low drag and weak steering, so a weave makes them
  // glide straight past while they recover. All other maps keep the standard Nextbot physics.
  const ice = !!(map && map.nextbotIce);
  const baseSpeed = NEXTBOT_SPEED * (opts.maxMul ?? 1) * (frenzy ? 1.22 : 1) * wadeMul;
  const maxSpeed = baseSpeed * (ice ? NEXTBOT_ICE_SPEED_MUL : 1);
  const lunging = (body.lungeT || 0) > 0;
  if (lunging) {
    body.lungeT = Math.max(0, body.lungeT - dt);
    if (depth >= WADE_DEPTH) body.lungeT = 0;
    if (body.lungeT === 0) body.recoverT = ice ? 1.05 : NEXTBOT_RECOVER;
  }
  const recovering = !lunging && (body.recoverT || 0) > 0;
  if (recovering) body.recoverT = Math.max(0, body.recoverT - dt);
  const steer = ice
    ? (lunging ? 0.05 : recovering ? 0.16 : 1)
    : (lunging ? 0.1 : recovering ? 0.38 : 1);
  const iceAccel = ice ? 0.65 : 1;
  const accel = NEXTBOT_ACCEL * (opts.accelMul ?? 1) * iceAccel * (frenzy ? 1.28 : 1) * wadeMul * steer * (len > 0.01 ? 1 : 0);
  const prevSp = Math.hypot(body.vx, body.vz);

  body.vx += dx * accel * dt;
  body.vz += dz * accel * dt;

  const dragBase = len > 0.01 ? NEXTBOT_DRAG * (opts.dragMul ?? 1) : NEXTBOT_STOP_DRAG;
  const drag = ice
    ? (len > 0.01 ? (lunging ? 0.04 : recovering ? 0.14 : 0.35) : 0.5)
    : dragBase * (lunging ? 0.22 : recovering ? 0.55 : 1) * (frenzy ? 0.82 : 1);
  const damp = Math.exp(-drag * dt);
  body.vx *= damp;
  body.vz *= damp;

  let sp = Math.hypot(body.vx, body.vz);
  if (lunging) {
    const cap = NEXTBOT_SPEED * (ice ? 3.0 : 1.95);
    if (sp > cap) { body.vx *= cap / sp; body.vz *= cap / sp; sp = cap; }
  } else if (ice) {
    // Carry dash speed far past the target and let it bleed slowly; turning is limited by low accel.
    const bleed = recovering ? 0.2 : 1.1;
    const allowed = Math.max(maxSpeed * (recovering ? 1.45 : 1.08), prevSp * Math.exp(-bleed * dt));
    if (sp > allowed && sp > 0) { body.vx *= allowed / sp; body.vz *= allowed / sp; sp = allowed; }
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
      hop: false, goalKind: '', aimOrbId: 0, rescueT: 0, hideT: 0, lockerCD: 0, soloIdleT: 0, colSnap: 0,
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
    p.hop = false; p.goalKind = ''; p.aimOrbId = 0; p.rescueT = 0; p.hideT = 0; p.lockerCD = 0; p.soloIdleT = 0; p.colSnap = 0;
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

    // Initial AI Nextbot. Maps can force a roster (MUNCI WOODS is all ANGRY MUNCI).
    const forcedNb = (getActiveMap().nextbotRoster && getActiveMap().nextbotRoster[0]) || null;
    const nb = this.addBot('ai-0', 'NEXTBOT', 1);
    const primaryNb = NEXTBOT_SPAWNS[0] || { x: 0, z: 0 };
    nb.x = primaryNb.x; nb.z = primaryNb.z; nb.y = this.groundY(nb.x, nb.z, primaryNb.y || 0);
    nb.yaw = Math.atan2(-nb.x, -nb.z) + Math.PI;
    nb.nb = forcedNb || NEXTBOT_IDS[(Math.max(0, (n - 1) * 3 + Math.floor(Math.random() * 2))) % NEXTBOT_IDS.length] || DEFAULT_NEXTBOT_ID;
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
        if (forcedNb) p.nb = forcedNb;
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
        // Cores never drop in deep water: swimming is slow and the lake bed is not play space.
        if (this.humanDeepWater(c.x, c.z, Number.isFinite(+c.y) ? +c.y : this.groundY(c.x, c.z))) continue;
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
      const forced = getActiveMap().nextbotRoster;
      if (p.kind === 1 && forced && forced.length) p.nb = sanitizeNextbotId(forced[0]);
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
      const joinForced = (getActiveMap().nextbotRoster && getActiveMap().nextbotRoster[0]) || null;
      if (joinForced) p.nb = joinForced;
      else if (!nb) p.nb = NEXTBOT_IDS[(Math.random() * NEXTBOT_IDS.length) | 0] || DEFAULT_NEXTBOT_ID;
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
    {
      const forced = getActiveMap().nextbotRoster;
      if (p.kind === 1 && forced && forced.length) p.nb = sanitizeNextbotId(forced[0]);
    }
    if (p.hidden >= 0) return;
    let x = +m.x, z = +m.z, y = +m.y;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const mapBound = getActiveMap().bound + 0.05;
    x = clamp(x, -mapBound, mapBound); z = clamp(z, -mapBound, mapBound);
    y = Number.isFinite(y) ? clamp(y, -5, 60) : 0;
    const am = getActiveMap();
    const humanR = am && typeof am.playerRadius === 'number' && Number.isFinite(am.playerRadius) && am.playerRadius > 0 ? am.playerRadius : HUMAN_R;
    const r = p.kind === 1 ? NEXTBOT_R - 0.04 : humanR - 0.03;
    if (!isFree(x, z, r, y)) [x, z] = resolveCircle(x, z, r, y);
    p.x = x; p.z = z; p.y = y;
    p.yaw = Number.isFinite(+m.r) ? +m.r : p.yaw;
    const capV = p.kind === 1 ? 60 : 1000; // bhop speed is not capped on clients
    p.vx = Number.isFinite(+m.vx) ? clamp(+m.vx, -capV, capV) : 0;
    p.vz = Number.isFinite(+m.vz) ? clamp(+m.vz, -capV, capV) : 0;
    p.sp = Number.isFinite(+m.sp) ? clamp(+m.sp, 0, capV) : Math.hypot(p.vx, p.vz);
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

  // Human-bot locker use (same rules as a player pressing E): only from the locker front, one
  // occupant at a time, and stepping out leaves a short invulnerability window.
  botHide(p, locker) {
    const l = LOCKERS[locker];
    if (!l || p.hidden >= 0) return false;
    for (const q of this.players.values()) if (q !== p && q.hidden === locker) return false;
    p.hidden = locker;
    p.vx = 0; p.vz = 0; p.vy = 0; p.sp = 0; p.onGround = true; p.hop = false;
    p.y = Number.isFinite(+l.y) ? +l.y : this.groundY(l.frontX, l.frontZ, p.y || 0);
    p.x = l.frontX; p.z = l.frontZ;
    return true;
  }

  botUnhide(p) {
    if (p.hidden < 0) return false;
    const l = LOCKERS[p.hidden];
    p.hidden = -1;
    if (l) {
      p.x = l.outX; p.z = l.outZ; p.yaw = l.yaw;
      p.y = Number.isFinite(+l.outY) ? +l.outY : this.groundY(l.outX, l.outZ, p.y || 0);
    }
    p.vx = 0; p.vz = 0; p.vy = 0; p.sp = 0;
    p.invuln = Math.max(p.invuln, 0.75);
    p.lockerCD = 2.2;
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
    const forcedNb = (getActiveMap().nextbotRoster && getActiveMap().nextbotRoster[0]) || null;
    if (forcedNb) p.nb = forcedNb;
    if (p.hidden >= 0) {
      const l = LOCKERS[p.hidden];
      p.hidden = -1;
      if (l) { p.x = l.outX; p.z = l.outZ; p.y = Number.isFinite(+l.outY) ? +l.outY : this.groundY(l.outX, l.outZ, p.y || 0); }
    }
    p.surge = 0; p.shield = 0; p.slow = 0; p.invuln = 0; p.lungeT = 0; p.y = this.groundY(p.x, p.z, p.y || 0); p.vy = 0;
    p.dead = 0; p.deadUntil = 0; p.killerId = null; p.killerName = '';
    p.vx *= 0.3; p.vz *= 0.3; p.path = []; p.pathT = 0; p.flee = false; p.stall = 0; p.recoverT = 0; p.dodgeCD = 0;
    p.hop = false; p.goal = null; p.goalKind = ''; p.aimOrbId = 0; p.dodgeT = 0; p.rescueT = 0; p.hideT = 0; p.lockerCD = 0; p.soloIdleT = 0; p.colSnap = 0;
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
    h.hop = false; h.goalKind = ''; h.aimOrbId = 0; h.dodgeT = 0;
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
  // Human bots use the same Source movement as a real player: full 320 u/s run, sharp ground turns,
  // auto-bhop + air-strafing (holding SPACE and strafe-aiming builds speed above the Nextbot chase
  // speed on open ground), lunge side-steps ("break its ankles"), slam spacing, open-space escapes,
  // corner cutting, and team-spread core picks. They read only cues a player can read: Nextbot
  // position and velocity, a lunge or a recovery, and the slam cooldown.

  humanThreats(p) {
    const py = p.y || 0;
    const out = [];
    for (const q of this.players.values()) {
      if (q.kind !== 1) continue;
      const dx = p.x - q.x, dz = p.z - q.z;
      const d2 = Math.hypot(dx, dz);
      const dy = Math.abs(py - (q.y || 0));
      const d = Math.hypot(d2, dy);
      const qvx = q.vx || 0, qvz = q.vz || 0;
      const qs = Math.hypot(qvx, qvz);
      out.push({
        q, dx, dz, d2, dy, d, qvx, qvz, qs,
        lunging: (q.lungeT || 0) > 0,
        recovering: (q.recoverT || 0) > 0,
        slamReady: this.time >= (this.cooldowns.get('slam:' + q.id) || 0),
        lungeReady: this.time >= (this.cooldowns.get('lunge:' + q.id) || 0),
        sameDeck: dy <= 1.95,
      });
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  // Straight dry, walkable line between two points (water-aware companion to lineClear).
  humanLineDry(x1, z1, x2, z2, y, r = 0.45) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return true;
    if (!lineClear(x1, z1, x2, z2, r, y)) return false;
    const m = getActiveMap();
    if (!m || !m.waterAt) return true;
    const n = Math.max(1, Math.ceil(len / 1.5));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (this.humanDeepWater(x1 + dx * t, z1 + dz * t, y)) return false;
    }
    return true;
  }

  // Deep water (swimming depth) is slow and leads nowhere on foot: bots route around it.
  humanDeepWater(x, z, y) {
    const m = getActiveMap();
    const wy = waterSurfaceAt(m, x, z);
    if (wy == null) return false;
    const mf = m && typeof m.floorAt === 'function' ? +m.floorAt(x, z, y) : y;
    return wy - (Number.isFinite(mf) ? mf : y) >= 0.85;
  }

  // Free distance along a ray (up to len), sampled every `step` metres at the bot's floor level.
  // Multi-level maps: a ray that runs off a deck / into a floor above is treated as blocked.
  humanClear(p, dx, dz, len, r = 0.44, step = 0.5) {
    const y = p.y || 0;
    const m = getActiveMap();
    const fa = m && typeof m.floorAt === 'function' ? m.floorAt : null;
    const n = Math.max(1, Math.ceil(len / step));
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * len;
      const x = p.x + dx * t, z = p.z + dz * t;
      if (!isFree(x, z, r, y)) return ((i - 1) / n) * len;
      if (fa) {
        const f = +fa(x, z, y);
        if (!Number.isFinite(f) || f - y > 0.62 || y - f > 1.3) return ((i - 1) / n) * len;
      }
      if (m && m.waterAt && this.humanDeepWater(x, z, y)) return ((i - 1) / n) * len;
    }
    return len;
  }

  // A locker to duck into while hunted: close, reachable on foot before the chaser, with a
  // visible team-mate still in the open (the Nextbot switches to them while we hide).
  humanLockerEscape(p, threats) {
    if (!LOCKERS.length || (p.lockerCD || 0) > 0) return null;
    const near = threats[0];
    if (!near || !near.sameDeck || near.d > 10.5) return null;
    let mate = false;
    for (const h of this.players.values()) {
      if (h === p || h.kind !== 0 || h.dead || h.hidden >= 0) continue;
      mate = true; break;
    }
    if (!mate) return null; // last human out: hiding only stalls the round
    const py = p.y || 0;
    let best = null, bestD = 15;
    for (const l of LOCKERS) {
      const d = dist2(p.x, p.z, l.frontX, l.frontZ);
      if (d >= bestD) continue;
      const ly = Number.isFinite(+l.y) ? +l.y : this.groundY(l.frontX, l.frontZ, py);
      if (Math.abs(ly - py) > 1.6) continue;
      let taken = false;
      for (const q of this.players.values()) if (q !== p && q.hidden === l.id) { taken = true; break; }
      if (taken) continue;
      if (d > 1.6 && !this.humanLineDry(p.x, p.z, l.frontX, l.frontZ, py)) continue;
      let ok = true;
      for (const t of threats) {
        if (!t.sameDeck) continue;
        const dq = Math.hypot(l.frontX - t.q.x, l.frontZ - t.q.z);
        if (dq < 4.4) { ok = false; break; }
        // Running to the locker is only safe if we get there before the chaser (and it is not
        // already close enough to lunge at us on the way).
        if (t.d2 < 5.6 && d > 3.5) { ok = false; break; }
        const v = t.lunging ? 12 : Math.min(11.0, Math.max(t.qs, 7.5));
        if (d / 8.0 + 0.15 > (dq - 1.4) / v) { ok = false; break; }
      }
      if (!ok) continue;
      best = l; bestD = d;
    }
    return best;
  }

  // Inside a locker: every Nextbot has lost us. Slip out once the heat has moved on, or at once
  // when we are the last human in the open.
  updateHiddenHuman(p, dt) {
    p.hideT -= dt;
    p.hop = false; p.vx = 0; p.vz = 0; p.sp = 0;
    const l = LOCKERS[p.hidden];
    if (!l) { p.hidden = -1; return; }
    let mates = 0, nearOut = 99;
    for (const q of this.players.values()) {
      if (q.kind === 0 && !q.dead && q.hidden < 0) mates++;
      if (q.kind === 1) nearOut = Math.min(nearOut, Math.hypot(l.outX - q.x, l.outZ - q.z, (q.y || 0) - (p.y || 0)));
    }
    if (p.hideT <= 0 && (nearOut > 5.5 || mates === 0 || p.hideT < -1.0)) {
      this.botUnhide(p);
      p.goal = null; p.goalT = 0; p.pathT = 0; p.flee = false; p.goalKind = ''; p.aimOrbId = 0;
    }
  }

  // An open escape spot: cast 16 rays and take the farthest clear point on each (so the run is a
  // straight dash, never a blind corner or a U-turn), then score those spots by distance from every
  // Nextbot, room to move, and walls between the spot and the nearest chaser.
  humanEscapeSpot(p, threats, minT, rMin, rMax, tries = 36, needLos = true) {
    const py = p.y || 0;
    const m = getActiveMap();
    const dirs = 16;
    const phase = Math.random() * Math.PI * 2;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < dirs; i++) {
      const a = phase + (i / dirs) * Math.PI * 2;
      const cx = Math.cos(a), cz = Math.sin(a);
      let d = this.humanClear(p, cx, cz, rMax, 0.44, 0.6);
      if (d < rMin) continue;
      d = Math.min(d - 0.2, rMax);
      const c = { x: p.x + cx * d, z: p.z + cz * d, y: py };
      if (m && typeof m.floorAt === 'function') {
        const fy = +m.floorAt(c.x, c.z, py);
        if (!Number.isFinite(fy) || Math.abs(fy - py) > 1.2) continue;
        c.y = fy;
      }
      if (this.humanDeepWater(c.x, c.z, py)) continue;
      if (needLos && !this.humanLineDry(p.x, p.z, c.x, c.z, py)) continue;
      const dSelf = d;
      let minD = 80;
      for (const t of threats) minD = Math.min(minD, Math.hypot(c.x - t.q.x, c.z - t.q.z, c.y - (t.q.y || 0)));
      if (minD < minT) continue;
      let open = 0;
      for (let k = 0; k < 8; k++) {
        const aa = k * 0.7853981633974483 + 0.3927;
        if (isFree(c.x + Math.cos(aa) * 3.2, c.z + Math.sin(aa) * 3.2, 0.45, c.y)) open++;
      }
      if (open < 3) continue; // dead-end pocket or tight corner
      // Walls between the spot and the nearest Nextbot buy routing time (and stop its lunge).
      let hidden = 0;
      for (const t of threats) {
        if (t.d < 26 && !lineClear(t.q.x, t.q.z, c.x, c.z, 0.5, t.q.y || 0)) hidden = 1;
      }
      const score = Math.min(minD, 30) * 1.35 + open * 0.75 + hidden * 3.5 - dSelf * 0.22 + Math.random() * 2.2;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  // Pick a goal and route: escape when hunted, otherwise the best safe core (or a nearby powerup).
  planHumanBot(p, threats) {
    const near = threats[0] || null;
    // Team status: the last human alive cannot wait for safe cores any more (it must win alone).
    let teamAlive = 0;
    for (const h of this.players.values()) if (h.kind === 0 && !h.dead) teamAlive++;
    const solo = teamAlive <= 1, thin = teamAlive === 2;
    // Last human standing with no core banked for a while: the pack is just circling. Take any core.
    const allIn = solo && (p.soloIdleT || 0) > 12;
    // Am I the Nextbot's target? It chases the closest visible human. React early when hunted,
    // later when it is busy with a team-mate (it can switch if I get closer).
    let hunted = false;
    if (near && near.d < 19.5) {
      let closest = Infinity;
      for (const h of this.players.values()) {
        if (h.kind !== 0 || h.dead || h.hidden >= 0) continue;
        closest = Math.min(closest, Math.hypot(dist2(h.x, h.z, near.q.x, near.q.z), (h.y || 0) - (near.q.y || 0)));
      }
      hunted = near.d <= closest * 1.25 && near.d < 19;
    }
    let danger = false;
    for (const t of threats) {
      if (!t.sameDeck) continue;
      // Stay outside the 6.2 m slam ring whenever the slam is ready (unless a shield can eat it).
      const ring = (t.slamReady && p.shield <= 0) ? 10.5 : 8.0;
      if (t.d < ring || t.lunging) { danger = true; break; }
    }
    const fleeing = hunted || danger || !!(p.flee && near && near.d < 15);

    if (allIn) {
      // All-in: run straight at the closest core and let the pack do its worst.
      let bo = null, bd = Infinity;
      for (const o of this.orbs) {
        if (this.humanDeepWater(o.x, o.z, o.y || 0)) continue;
        const d = dist2(p.x, p.z, o.x, o.z);
        if (d < bd) { bd = d; bo = o; }
      }
      if (bo) {
        p.flee = true; p.goal = bo; p.goalKind = 'orb'; p.aimOrbId = bo.id;
        p.goalT = rnd(0.8, 1.2); p.path = [{ x: bo.x, z: bo.z }]; p.pathT = rnd(0.28, 0.42);
        return;
      }
    }

    if (fleeing) {
      // Keep the current escape route while it is still safe; otherwise pick a new open spot
      // far from every Nextbot.
      if (p.flee && p.goal && p.goalKind === 'flee' && p.goalT > 0) {
        const dg = dist2(p.x, p.z, p.goal.x, p.goal.z);
        let minD = 80;
        for (const t of threats) minD = Math.min(minD, dist2(p.goal.x, p.goal.z, t.q.x, t.q.z));
        if (dg > 2.2 && minD > 7.5) {
          const path = p.path && p.path.length === 1 ? null : this.usablePath(p, p.goal.x, p.goal.z, p.goal.y);
          if ((p.path && p.path.length === 1) || path) { p.path = path || p.path; p.pathT = rnd(0.25, 0.45); return; }
        }
      }
      // Keep scoring while hunted: grab a core that is clear of every Nextbot, even while they
      // chase us around a room (the local steering keeps them off us on the way).
      {
        const cands = [];
        for (const o of this.orbs) {
          if (this.humanDeepWater(o.x, o.z, o.y || 0)) continue;
          const dMe = dist2(p.x, p.z, o.x, o.z);
          if (dMe > (solo ? 400 : thin ? 60 : 30)) continue;
          let minD = 80;
          for (const t of threats) minD = Math.min(minD, Math.hypot(dist2(o.x, o.z, t.q.x, t.q.z), (o.y || 0) - (t.q.y || 0)));
          if (minD < (solo ? (allIn ? 0 : 4.0) : thin ? 8.5 : 10.5)) continue;
          let claimed = false;
          for (const h of this.players.values()) {
            if (h === p || h.kind !== 0 || h.dead || h.hidden >= 0) continue;
            if (h.goalKind === 'orb' && h.aimOrbId === o.id && dist2(h.x, h.z, o.x, o.z) < dMe - 0.5) { claimed = true; break; }
          }
          if (claimed) continue;
          const sc = -dMe + Math.min(minD, 24) * 1.1 - (p.goalKind === 'orb' && p.aimOrbId === o.id ? 3 : 0) + Math.random() * 1.2;
          cands.push({ o, sc });
        }
        cands.sort((a, b) => b.sc - a.sc);
        for (let i = 0; i < Math.min(3, cands.length); i++) {
          const bo = cands[i].o;
          const path = this.usablePath(p, bo.x, bo.z, bo.y);
          if (path) {
            p.flee = true; p.goal = bo; p.goalKind = 'orb'; p.aimOrbId = bo.id;
            p.goalT = rnd(0.8, 1.2); p.path = path; p.pathT = rnd(0.28, 0.42);
            return;
          }
        }
      }
      // A locker close by is the safest escape: duck in and the pack loses us.
      const lk = this.humanLockerEscape(p, threats);
      if (lk) {
        const path = this.usablePath(p, lk.frontX, lk.frontZ, lk.y);
        if (path) {
          p.flee = true; p.goal = { x: lk.frontX, z: lk.frontZ, y: lk.y || 0, locker: lk.id };
          p.goalKind = 'locker'; p.goalT = rnd(0.9, 1.3); p.path = path; p.pathT = rnd(0.22, 0.32); p.aimOrbId = 0;
          return;
        }
      }
      // Long clear runs first: a committed dash down a lane gives the hop chain room to build speed.
      let c = this.humanEscapeSpot(p, threats, 11.0, 4, 52, 48, true);
      if (!c) c = this.humanEscapeSpot(p, threats, 8.5, 3, 52, 36, true);
      if (c) {
        // Clear straight run: no route search needed.
        p.flee = true; p.goal = c; p.goalKind = 'flee'; p.goalT = rnd(0.9, 1.4);
        p.path = [{ x: c.x, z: c.z }]; p.pathT = rnd(0.22, 0.36); p.aimOrbId = 0;
        return;
      }
      c = this.humanEscapeSpot(p, threats, 9.0, 4, 38, 30, false);
      if (c) {
        const path = this.usablePath(p, c.x, c.z, c.y);
        if (path) {
          p.flee = true; p.goal = c; p.goalKind = 'flee'; p.goalT = rnd(0.9, 1.4);
          p.path = path; p.pathT = rnd(0.25, 0.42); p.aimOrbId = 0;
          return;
        }
      }
      if (p.goal && p.goalKind === 'flee') { p.pathT = 0.3; p.flee = true; return; }
    }

    // Collect: closest safe core that no closer team-mate is already going for.
    const cands = [];
    for (const o of this.orbs) {
      if (this.humanDeepWater(o.x, o.z, o.y || 0)) continue;
      const dMe = dist2(p.x, p.z, o.x, o.z);
      let minD = 80;
      for (const t of threats) minD = Math.min(minD, Math.hypot(dist2(o.x, o.z, t.q.x, t.q.z), (o.y || 0) - (t.q.y || 0)));
      if (minD < (solo ? (allIn ? 0 : 4.0) : thin ? 8.5 : 11.5)) continue; // contested core: leave it
      let claimed = false;
      for (const h of this.players.values()) {
        if (h === p || h.kind !== 0 || h.dead || h.hidden >= 0) continue;
        if (h.goalKind === 'orb' && h.aimOrbId === o.id && dist2(h.x, h.z, o.x, o.z) < dMe - 0.5) { claimed = true; break; }
      }
      if (claimed) continue;
      const score = -dMe + Math.min(minD, 24) * 1.5 - (p.goalKind === 'orb' && p.aimOrbId === o.id ? 3.0 : 0) + Math.random() * 1.8;
      cands.push({ p: o, score, kind: 'orb', orbId: o.id });
    }
    // A powerup right under our nose is worth a detour.
    for (const u of this.pups) {
      if (Math.abs((u.y || 0) - (p.y || 0)) > 1.8) continue; // another deck
      const dMe = dist2(p.x, p.z, u.x, u.z);
      if (dMe > 12) continue;
      let minD = 80;
      for (const t of threats) minD = Math.min(minD, dist2(u.x, u.z, t.q.x, t.q.z));
      if (minD < 12) continue;
      const score = -dMe + 8 + (u.type === 'surge' ? 2.5 : 3) + Math.min(minD, 20) * 0.35
        - (p.goalKind === 'pup' && p.aimOrbId === u.id ? 3 : 0);
      cands.push({ p: u, score, kind: 'pup', orbId: u.id });
    }
    cands.sort((a, b) => b.score - a.score);
    for (let i = 0; i < Math.min(4, cands.length); i++) {
      const cnd = cands[i];
      const path = this.usablePath(p, cnd.p.x, cnd.p.z, cnd.p.y);
      if (path) {
        p.flee = false; p.goal = cnd.p; p.goalKind = cnd.kind; p.aimOrbId = cnd.orbId;
        p.goalT = rnd(0.9, 1.4); p.path = path; p.pathT = rnd(0.4, 0.65);
        return;
      }
    }
    // No safe core and not hunted: drift to a safe open spot and wait for a better spawn.
    const c = this.humanEscapeSpot(p, threats, 9.0, 3, 22, 30, true);
    if (c) {
      p.flee = false; p.goal = c; p.goalKind = 'wait'; p.goalT = rnd(0.7, 1.2);
      p.path = [{ x: c.x, z: c.z }]; p.pathT = rnd(0.28, 0.45); p.aimOrbId = 0;
      return;
    }
    // Last resort: keep the old goal if any, else pick a random spot.
    p.flee = false; p.goalT = 0.5; p.pathT = 0.3;
    if (!p.goal) { p.goal = FLOOR_SPOTS.length ? FLOOR_SPOTS[(Math.random() * FLOOR_SPOTS.length) | 0] : { x: 0, z: 0 }; p.goalKind = 'wait'; }
    p.path = this.usablePath(p, p.goal.x, p.goal.z, p.goal.y) || [{ x: p.goal.x, z: p.goal.z }];
  }

  // Local steering near Nextbots: try 16 directions, keep the one that is open, keeps a predicted
  // gap to the Nextbot (or its lunge lane), and still heads toward the route.
  steerHuman(p, threats, bx, bz, hasBase, baseW = 1.7, reckless = false, allIn = false) {
    const spd = Math.max(HUMAN_RUN * (p.surge > 0 ? 1.42 : 1), Math.hypot(p.vx || 0, p.vz || 0));
    const rel = [];
    for (const t of threats) {
      if (allIn) break; // all-in run: ignore the pack and go straight for the core
      if (!t.sameDeck || t.d2 > 15) continue;
      const prox = 1 - Math.min(1, t.d2 / 15);
      let w = 1.1 + prox * 2.4;
      if (t.lunging) w += 2.6;
      if (t.slamReady && t.d2 < 10 && p.shield <= 0) w += 1.8;
      if (t.recovering) w *= 0.8;
      if (t.qs > 0.5 && (t.qvx * t.dx + t.qvz * t.dz) < 0) w *= 0.8;
      // A bunched pack acts as one chaser, not four: do not let stacked bodies panic the steering.
      for (const o of rel) {
        if (Math.hypot(t.q.x - o.t.q.x, t.q.z - o.t.q.z) < 2.2) { w *= 0.3; break; }
      }
      // Last human alive: it must still take cores to win, so it takes more risk.
      if (reckless) w *= 0.3;
      rel.push({ t, w, ux: t.d2 > 0.01 ? t.dx / t.d2 : 1, uz: t.d2 > 0.01 ? t.dz / t.d2 : 0 });
    }
    const N = 16;
    let bestX = bx, bestZ = bz, bestScore = -Infinity;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const cx = Math.cos(a), cz = Math.sin(a);
      const needC = Math.min(2.2, 0.85 + spd * 0.13); // room to turn at this speed
      const nearC = this.humanClear(p, cx, cz, 2.6, 0.44, 0.45);
      if (nearC < needC) continue;
      let score = Math.min(nearC, 2.6) * 1.5;
      score += Math.min(this.humanClear(p, cx, cz, 7.0, 0.44, 0.6), 7.0) * 0.42;
      if (hasBase) score += (cx * bx + cz * bz) * baseW;
      for (const r of rel) {
        const t = r.t;
        score += (cx * r.ux + cz * r.uz) * r.w * 1.25;
        const slamThreat = t.slamReady && p.shield <= 0 && t.d2 < 15;
        const tau = t.lunging ? 0.4 : slamThreat ? 0.5 : 0.28;
        const qpx = t.q.x + t.qvx * tau, qpz = t.q.z + t.qvz * tau;
        const mx = p.x + cx * spd * tau, mz = p.z + cz * spd * tau;
        let gap = Math.hypot(mx - qpx, mz - qpz);
        if (!t.lunging && !t.recovering) gap = Math.max(0, gap - t.qs * tau * 0.45);
        // Comfort gap: stay well outside the slam ring (6.2 m) when it is ready, and never hug it.
        const gapCap = (t.slamReady && p.shield <= 0) ? 9.6 : 7.6;
        score += (Math.min(gap, gapCap) - gapCap) * r.w * 1.0;
        score += (Math.min(gap, 4.0) - 2.0) * r.w * 0.5;
        // Never pick a line that walks through its body.
        const bd = Math.hypot(p.x + cx * 2.2 - t.q.x, p.z + cz * 2.2 - t.q.z);
        if (bd < 2.4) score -= (2.4 - bd) * r.w * 2.2;
      }
      if (score > bestScore) { bestScore = score; bestX = cx; bestZ = cz; }
    }
    if (bestScore === -Infinity) return { x: bx, z: bz };
    return { x: bestX, z: bestZ };
  }

  // Hop only where it is safe: flat, open ground with no stairs, ledges or water in the next few
  // metres. Airborne movers cannot step up, so ramps and stairs are run on foot.
  humanCanHop(p, dx, dz) {
    const m = getActiveMap();
    const y = p.y || 0;
    const v = Math.hypot(p.vx || 0, p.vz || 0);
    // Land before a corner or the goal: a hop takes about half a second to come down, and the
    // last metres need sharp ground steering to hit a core (1.2 m pickup) or make a turn.
    const stopD = 3.0 + v * 0.42;
    if (p.path && p.path.length > 1) {
      const w0 = p.path[0], w1 = p.path[1];
      const dW = Math.hypot(w0.x - p.x, w0.z - p.z);
      const nx = w1.x - w0.x, nz = w1.z - w0.z;
      const nl = Math.hypot(nx, nz) || 1;
      if (dW < stopD && (dx * nx + dz * nz) / nl < 0.92) return false;
    } else if (p.path && p.path.length === 1) {
      const w0 = p.path[0];
      if (Math.hypot(w0.x - p.x, w0.z - p.z) < stopD) return false;
    }
    // Air-strafing turns on a radius of about v^2 / 22.8 m, so a fast hop needs a long clear run
    // ahead; in tight rooms the bots stay on foot and turn on a dime instead of eating a wall.
    const turnR = (Math.max(v, 6) * Math.max(v, 6)) / 22.8;
    const needWish = Math.min(13, 2.0 + turnR * 0.9);
    const lenW = Math.max(3.0, needWish + 0.5);
    if (this.humanClear(p, dx, dz, lenW, 0.44, 0.5) < needWish) return false;
    if (v > 2.2) {
      const ux = p.vx / v, uz = p.vz / v;
      const needVel = Math.min(13, 1.2 + turnR * 0.8);
      const lenV = Math.max(2.4, needVel + 0.5);
      if (this.humanClear(p, ux, uz, lenV, 0.44, 0.5) < needVel) return false;
    }
    const w = waterSurfaceAt(m, p.x, p.z);
    if (w != null && w - y > 0.2) return false;
    if (m && typeof m.floorAt === 'function') {
      const sx = -dz, sz = dx;
      for (const [f, s] of [[2.4, 0], [1.5, 1.5], [1.5, -1.5]]) {
        const fv = +m.floorAt(p.x + dx * f + sx * s, p.z + dz * f + sz * s, y);
        if (!Number.isFinite(fv) || Math.abs(fv - y) > 0.22) return false;
      }
      const w2 = waterSurfaceAt(m, p.x + dx * 2.6, p.z + dz * 2.6);
      if (w2 != null && w2 - y > 0.05) return false;
    }
    return true;
  }

  // Source movement for a bot: auto-bhop (hold SPACE) with bang-bang air-strafing toward the wish
  // direction. Air acceleration is capped by addspeed, so aiming slightly past perpendicular to
  // the velocity turns on a dime and adds ~0.76 m/s each tick: speed climbs while on route.
  moveHumanBot(p, dt, dx, dz, noHop) {
    const dir = Math.hypot(dx, dz);
    if (dir < 0.01) {
      p.hop = false;
      stepHuman(p, dt, 0, 0, { base: HUMAN_RUN, surge: p.surge > 0, slow: p.slow > 0, jump: false });
      return;
    }
    let wx = dx / dir, wz = dz / dir, jump = false;
    const v = Math.hypot(p.vx || 0, p.vz || 0);
    // Cruising for cores: keep the hop chain under control (~12 m/s); hunted bots do not cap.
    const capped = !p.flee && !p.dodgeT && v > 13.5;
    const wantHop = !noHop && !capped && this.humanCanHop(p, wx, wz);
    if (p.onGround) {
      if (wantHop && v > 6.0) { jump = true; p.hop = true; }
      else p.hop = false;
    }
    if (!p.onGround && p.hop) {
      jump = wantHop;
      const vs = Math.hypot(p.vx || 0, p.vz || 0);
      if (vs > 1.2) {
        const ux = p.vx / vs, uz = p.vz / vs;
        const err = wrapPi(Math.atan2(wz, wx) - Math.atan2(uz, ux));
        const side = err > 0 ? 1 : -1;
        wx = -uz * side; wz = ux * side;
        if (Math.abs(err) > 2.0) jump = false; // nearly backwards: land and turn on foot
      }
    }
    stepHuman(p, dt, wx, wz, { base: HUMAN_RUN, surge: p.surge > 0, slow: p.slow > 0, jump });
  }

  updateHumanBot(p, dt) {
    if (p.dead) { p.vx = 0; p.vz = 0; p.sp = 0; return; }
    if (p.hidden >= 0) { this.updateHiddenHuman(p, dt); return; }
    if (p.goalKind === 'locker' && p.goal && p.goal.locker != null) {
      const lk = p.goal;
      if ((p.y || 0) - (lk.y || 0) < 2.0 && dist2(p.x, p.z, lk.x, lk.z) < 2.3) {
        let mate = false;
        for (const h of this.players.values()) if (h !== p && h.kind === 0 && !h.dead && h.hidden < 0) { mate = true; break; }
        if (mate && this.botHide(p, lk.locker)) {
          p.hideT = rnd(1.0, 1.8);
          p.goal = null; p.goalT = 0; p.path = []; p.pathT = 0; p.flee = false; p.goalKind = '';
          return;
        }
      }
    }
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
        stepHuman(p, dt, ex / el, ez / el, { base: HUMAN_RUN, surge: false, slow: false, jump: false });
        return;
      }
    }
    p.pathT -= dt; p.goalT -= dt;
    if (p.dodgeT > 0) p.dodgeT = Math.max(0, p.dodgeT - dt);
    if (p.dodgeCD > 0) p.dodgeCD = Math.max(0, p.dodgeCD - dt);
    if (p.lockerCD > 0) p.lockerCD = Math.max(0, p.lockerCD - dt);
    const threats = this.humanThreats(p);
    const near = threats[0] || null;
    // Last human standing: count the time since it last banked a core. A long stretch without one
    // means the pack is only being circled, so the bot stops dancing and runs at a core.
    let soloNow = false;
    {
      let alive = 0;
      for (const h of this.players.values()) if (h.kind === 0 && !h.dead) alive++;
      soloNow = alive <= 1;
    }
    if (soloNow) {
      if (p.colSnap !== this.collected) { p.colSnap = this.collected; p.soloIdleT = 0; } else p.soloIdleT = (p.soloIdleT || 0) + dt;
    } else { p.soloIdleT = 0; p.colSnap = this.collected; }
    const allIn = soloNow && p.soloIdleT > 12;
    // Re-plan on the timer, or at once when a Nextbot comes close or our core disappears.
    let replan = p.pathT <= 0 || !p.goal || p.goalT <= 0 || !p.path || p.path.length === 0;
    if (!replan && p.goalKind === 'orb') {
      let live = false;
      for (const o of this.orbs) if (o.id === p.aimOrbId) { live = true; break; }
      if (!live) replan = true;
    }
    if (!replan && p.goalKind === 'pup') {
      let live = false;
      for (const u of this.pups) if (u.id === p.aimOrbId) { live = true; break; }
      if (!live) replan = true;
    }
    if (!replan && near && near.sameDeck && ((near.d < 10 && !p.flee) || (near.d < 7.5 && near.lunging))) replan = true;
    if (replan) this.planHumanBot(p, threats);

    // Path following: drop reached waypoints and cut corners we can see past.
    const ey = p.y || 0;
    while (p.path.length > 1 && dist2(p.x, p.z, p.path[0].x, p.path[0].z) < 0.65) p.path.shift();
    while (p.path.length > 1 && lineClear(p.x, p.z, p.path[1].x, p.path[1].z, 0.44, ey)) p.path.shift();
    let dx = 0, dz = 0;
    const wp = p.path.length ? p.path[0] : p.goal;
    if (wp) {
      const ex = wp.x - p.x, ez = wp.z - p.z, el = Math.hypot(ex, ez);
      if (el > 0.05) { dx = ex / el; dz = ez / el; }
    }

    // Lunge dodge: a committed dash can barely steer (and recovery is slow to turn). Step off
    // its line and keep moving sideways until it has gone past, then run again.
    for (const t of threats) {
      if (!t.sameDeck || t.d2 > 14 || t.qs < 2) continue;
      if (!t.lunging && !(t.recovering && t.qs > 4.5)) continue;
      const ux = t.qvx / t.qs, uz = t.qvz / t.qs;
      const along = t.dx * ux + t.dz * uz;
      if (along < -0.7) continue;                 // it already went past us
      const lat = -t.dx * uz + t.dz * ux;
      if (Math.abs(lat) > 3.0) continue;          // this lunge is going to miss
      let ex, ez;
      if (Math.abs(lat) > 0.3) {
        const side = lat >= 0 ? 1 : -1;
        ex = -uz * side; ez = ux * side;
      } else {
        // Dead ahead: keep the drift we already have, else take the more open side.
        const vl = (p.vx || 0) * -uz + (p.vz || 0) * ux;
        let side;
        if (Math.abs(vl) > 1.2) side = vl >= 0 ? 1 : -1;
        else side = this.humanClear(p, -uz, ux, 3.0, 0.42, 0.45) >= this.humanClear(p, uz, -ux, 3.0, 0.42, 0.45) ? 1 : -1;
        ex = -uz * side; ez = ux * side;
      }
      if (this.humanClear(p, ex, ez, 3.0, 0.42, 0.45) < 2.0 && Math.abs(lat) < 0.9) {
        const ox = -ex, oz = -ez;
        if (this.humanClear(p, ox, oz, 3.0, 0.42, 0.45) >= 1.3) { ex = ox; ez = oz; }
      }
      if (this.humanClear(p, ex, ez, 3.0, 0.42, 0.45) >= 1.3) {
        p.dodgeX = ex; p.dodgeZ = ez; p.dodgeT = 0.22;
      }
      break;
    }
    let nearThreatD = 99;
    for (const t of threats) if (t.sameDeck && t.d < nearThreatD) nearThreatD = t.d;
    if (p.dodgeT > 0) {
      dx = p.dodgeX; dz = p.dodgeZ;
    } else if (nearThreatD < 11.5) {
      // Chasing a core while hunted: commit to the route more, or a trailing pack turns every run
      // into an endless circling stand-off. The last human alive has to be bolder still.
      const bw = (p.flee && p.goalKind === 'orb') ? (soloNow ? 6.0 : 2.9) : 1.7;
      const st = this.steerHuman(p, threats, dx, dz, dx !== 0 || dz !== 0, bw, soloNow && p.goalKind === 'orb', allIn);
      dx = st.x; dz = st.z;
    }
    let noHop = p.dodgeT > 0 || nearThreatD < 3.6;
    // Stay on the ground while a lunge could reach us: a hop lasts about half a second and a
    // grounded side-step is what beats a lunge. Do not take off if a lunge-ready Nextbot will be
    // inside lunge range (8.2 m) before we land.
    if (!noHop) {
      const pvx = p.vx || 0, pvz = p.vz || 0;
      for (const t of threats) {
        if (!t.sameDeck || t.d2 > 30) continue;
        const ux = t.d2 > 0.01 ? t.dx / t.d2 : 1, uz = t.d2 > 0.01 ? t.dz / t.d2 : 0;
        if (t.lunging) { noHop = true; break; }
        if ((t.d2 <= 6.5 && t.qs > 3) || (t.d2 <= 8.5 && t.lungeReady)) { noHop = true; break; }
        const closing = (t.qvx - pvx) * ux + (t.qvz - pvz) * uz; // > 0 while the gap shrinks
        if (closing <= 0.1) continue;
        // It will be at point-blank before we come down: a hop cannot turn or stop in time.
        if ((t.d2 - 6.0) / closing < 0.55) { noHop = true; break; }
        if (t.lungeReady && (t.d2 - 8.5) / closing < 0.62) { noHop = true; break; }
      }
    }
    this.moveHumanBot(p, dt, dx, dz, noHop);
    if (p.flee) p.stall += dt; else p.stall = 0;
    if (p.flee && Math.hypot(p.vx, p.vz) < 1.0 && p.stall > 0.4) {
      p.stall = 0; p.goal = null; p.goalT = 0; p.pathT = 0;
    }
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
    const activeMap = getActiveMap();
    const spd = NEXTBOT_SPEED * AI_SPEED_MUL * (activeMap.nextbotIce ? NEXTBOT_ICE_SPEED_MUL : 1);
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
        nextbotLunge(p, adx, adz, 13.2, activeMap.nextbotIce ? 3.0 : 1.95);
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
      p.hop = false; p.goalKind = ''; p.aimOrbId = 0; p.rescueT = 0; p.hideT = 0; p.lockerCD = 0;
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
