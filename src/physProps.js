// Physics props: a handful of light street clutter (barrels, crates, boxes, bins) on every arena.
// They are fully client-side: Nextbots running through them fling them away, the crowbar whacks them,
// and they tumble/bounce off walls via the active map's collision. No network state is involved.
import * as THREE from 'three';
import { phModel } from './phAssets.js';
import { resolveCircle } from './map.js';

const KINDS = [
  { slug: 'Barrel_01', size: 0.92, weight: 3 },
  { slug: 'Barrel_02', size: 0.88, weight: 3 },
  { slug: 'wooden_crate_01', size: 0.6, weight: 3 },
  { slug: 'cardboard_box_01', size: 0.55, weight: 3 },
  { slug: 'plastic_crate_01', size: 0.5, weight: 2 },
  { slug: 'metal_trash_can', size: 0.74, weight: 2 },
  { slug: 'old_military_crate', size: 0.68, weight: 2 },
];
const KIND_POOL = [];
for (const k of KINDS) for (let i = 0; i < k.weight; i++) KIND_POOL.push(k);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapPi = (a) => {
  a = a % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
};

// Clone a PH scan and normalise it so its bounding box is centred on the origin and its
// largest dimension equals `size` metres. Returns { inner, r, halfH }.
function makePropVisual(kind) {
  const src = phModel(kind.slug);
  if (!src) return null;
  let inner;
  try { inner = src.clone(true); } catch { return null; }
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const sc = kind.size / maxDim;
  const halfH = Math.max(0.1, (size.y * sc) / 2);
  const r = Math.max(0.18, Math.min(0.42, (Math.max(size.x, size.z) * sc) / 2));
  // Re-centre the clone around its own bbox centre, then scale uniformly.
  inner.position.sub(center);
  const holder = new THREE.Group();
  holder.add(inner);
  holder.scale.setScalar(sc);
  inner.traverse((o) => {
    if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.frustumCulled = true; }
  });
  return { holder, r, halfH };
}

export function createPhysProps(scene) {
  const root = new THREE.Group();
  root.name = 'phys-props';
  scene.add(root);
  let props = [];
  let impactCb = null;
  let mapId = null;

  function setImpactHandler(fn) { impactCb = fn; }
  function fireImpact(x, z, strength) {
    if (!impactCb) return;
    try { impactCb(x, z, strength); } catch { /* ignore */ }
  }

  function clear() {
    for (const p of props) root.remove(p.obj);
    props = [];
  }

  function rebuild(map) {
    if (!map) return;
    mapId = map.id || '';
    clear();
    const spots = map.floorSpots || [];
    if (!spots.length) return;
    const rand = mulberry32(hashStr('pp:' + mapId));
    // Shuffle a copy of the open floor spots, then greedily pick spread-out positions.
    const pool = spots.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const target = Math.min(22, Math.max(10, Math.floor(spots.length / 42)));
    const firstSpawn = (map.spawnPoints || [])[0] || null;
    const chosen = [];
    const minGap = map.size > 60 ? 3.2 : 2.4;
    for (let pass = 0; pass < 3 && chosen.length < target; pass++) {
      const gap = pass === 0 ? minGap : pass === 1 ? minGap * 0.65 : 1.2;
      for (const c of pool) {
        if (chosen.length >= target) break;
        const x = c.x, z = c.z;
        if (firstSpawn && Math.hypot(x - firstSpawn.x, z - firstSpawn.z) < 2.0) continue;
        let ok = true;
        for (const o of chosen) if (Math.hypot(x - o.x, z - o.z) < gap) { ok = false; break; }
        if (ok) chosen.push({ x, z });
      }
    }
    for (let i = 0; i < chosen.length; i++) {
      const kind = KIND_POOL[Math.floor(rand() * KIND_POOL.length)];
      const vis = makePropVisual(kind);
      if (!vis) continue;
      const obj = new THREE.Group();
      obj.add(vis.holder);
      const yaw = rand() * Math.PI * 2;
      obj.position.set(chosen[i].x, vis.halfH, chosen[i].z);
      obj.rotation.y = yaw;
      root.add(obj);
      props.push({
        obj, x: chosen[i].x, y: vis.halfH, z: chosen[i].z,
        vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
        r: vis.r, halfH: vis.halfH, restY: vis.halfH,
        asleep: true, cd: 0, hits: 0,
      });
    }
  }

  function update(dt, movers) {
    const step = clamp(Number(dt) || 0, 0, 0.05);
    if (!props.length || step <= 0) return;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.cd > 0) p.cd = Math.max(0, p.cd - step);
      // Nextbot contact: anything a running Nextbot touches gets punted hard.
      if (movers && movers.length) {
        for (let m = 0; m < movers.length; m++) {
          const mv = movers[m];
          if (!mv || !mv.isNextbot) continue;
          const dx = p.x - mv.x, dz = p.z - mv.z;
          const dist = Math.hypot(dx, dz);
          const reach = (mv.r || 0.64) + p.r + 0.22;
          if (dist > reach) continue;
          const msp = Math.max(0, mv.speed || 0);
          const psp = Math.hypot(p.vx, p.vz);
          if (msp < 1.2 && psp > 0.6) continue; // already flying; don't re-kick from a standing Nextbot
          let nx, nz;
          if (dist > 0.02) { nx = dx / dist; nz = dz / dist; }
          else { const a = Math.random() * Math.PI * 2; nx = Math.cos(a); nz = Math.sin(a); }
          // Direction blends the radial push with the Nextbot's own travel direction.
          let ax = nx, az = nz;
          const mvx = mv.vx || 0, mvz = mv.vz || 0;
          const mvl = Math.hypot(mvx, mvz);
          if (mvl > 0.5) {
            const k = 0.45;
            ax = nx * (1 - k) + (mvx / mvl) * k;
            az = nz * (1 - k) + (mvz / mvl) * k;
            const al = Math.hypot(ax, az) || 1;
            ax /= al; az /= al;
          }
          const power = clamp(Math.max(msp, 3.6), 2.8, 17) * 1.15 + 2.6;
          p.vx = ax * power;
          p.vz = az * power;
          p.vy = Math.max(p.vy, 2.3 + Math.min(msp, 14) * 0.22 + Math.random() * 0.9);
          p.wx = (Math.random() - 0.5) * 17;
          p.wy = (Math.random() - 0.5) * 12;
          p.wz = (Math.random() - 0.5) * 17;
          p.asleep = false;
          p.hits++;
          if (p.cd <= 0) {
            p.cd = 0.2;
            fireImpact(p.x, p.z, power);
          }
        }
      }
      if (p.asleep) continue;

      p.vy -= 20.5 * step;
      const wantX = p.x + p.vx * step, wantZ = p.z + p.vz * step;
      const [rx, rz] = resolveCircle(wantX, wantZ, p.r * 0.82);
      if (Math.abs(rx - wantX) > 1e-4) { p.vx = -p.vx * 0.44; p.wz *= 0.62; if (p.cd <= 0 && Math.abs(p.vx) > 1.5) { p.cd = 0.18; fireImpact(p.x, p.z, 4); } }
      if (Math.abs(rz - wantZ) > 1e-4) { p.vz = -p.vz * 0.44; p.wx *= 0.62; if (p.cd <= 0 && Math.abs(p.vz) > 1.5) { p.cd = 0.18; fireImpact(p.x, p.z, 4); } }
      p.x = rx; p.z = rz;
      p.y += p.vy * step;
      p.obj.rotation.x += p.wx * step;
      p.obj.rotation.y += p.wy * step;
      p.obj.rotation.z += p.wz * step;

      const contact = p.y <= p.restY + 1e-3;
      if (contact) {
        p.y = p.restY;
        if (p.vy < -1.6) {
          p.vy = -p.vy * 0.34;
          p.vx *= 0.76; p.vz *= 0.76;
          p.wx *= 0.68; p.wy *= 0.82; p.wz *= 0.68;
          if (p.cd <= 0) { p.cd = 0.16; fireImpact(p.x, p.z, 3); }
        } else {
          p.vy = 0;
          const damp = Math.exp(-6.0 * step);
          p.vx *= damp; p.vz *= damp;
          const ad = Math.exp(-7.5 * step);
          p.wx *= ad; p.wy *= Math.exp(-5 * step); p.wz *= ad;
        }
      }

      const spd = Math.hypot(p.vx, p.vz);
      if (contact && spd < 0.5 && Math.abs(p.vy) < 0.5) {
        // Settle upright before going to sleep so props end up sitting flat.
        p.obj.rotation.x = wrapPi(p.obj.rotation.x);
        p.obj.rotation.z = wrapPi(p.obj.rotation.z);
        const k = Math.min(1, step * 8);
        p.obj.rotation.x += (0 - p.obj.rotation.x) * k;
        p.obj.rotation.z += (0 - p.obj.rotation.z) * k;
        p.wx = 0; p.wz = 0;
      }
      p.obj.position.set(p.x, p.y, p.z);
      if (contact && spd < 0.08 && Math.abs(p.vy) < 0.08 && Math.abs(p.obj.rotation.x) < 0.02 && Math.abs(p.obj.rotation.z) < 0.02) {
        p.vx = 0; p.vz = 0; p.vy = 0; p.wx = 0; p.wy = 0; p.wz = 0;
        p.obj.rotation.x = 0; p.obj.rotation.z = 0;
        p.asleep = true;
      }
    }
  }

  // Ray vs prop sphere test for the crowbar: returns the hit prop (and kicks it) or null.
  function crowbarHit(ox, oy, oz, dx, dy, dz, range = 2.5) {
    if (!props.length) return null;
    let best = null, bestT = Infinity;
    for (const p of props) {
      const rx = p.x - ox, ry = p.y - oy, rz = p.z - oz;
      const t = rx * dx + ry * dy + rz * dz;
      if (t < 0.2 || t > range) continue;
      const cx = ox + dx * t, cy = oy + dy * t, cz = oz + dz * t;
      const d2 = (p.x - cx) ** 2 + (p.y - cy) ** 2 + (p.z - cz) ** 2;
      const rad = p.r + 0.42;
      if (d2 < rad * rad && t < bestT) { bestT = t; best = p; }
    }
    if (!best) return null;
    const hx = dx, hz = dz;
    const hl = Math.hypot(hx, hz) || 1;
    best.vx = (hx / hl) * 8.8;
    best.vz = (hz / hl) * 8.8;
    best.vy = Math.max(best.vy, 4.6);
    best.wx = (Math.random() - 0.5) * 18;
    best.wy = (Math.random() - 0.5) * 10;
    best.wz = (Math.random() - 0.5) * 18;
    best.asleep = false;
    best.hits++;
    best.cd = 0.05;
    return { x: best.x, y: best.y, z: best.z, t: bestT, r: best.r, kind: best.kind };
  }

  function debugInfo() {
    return { mapId, count: props.length, awake: props.filter((p) => !p.asleep).length };
  }

  return {
    root, rebuild, clear, update, crowbarHit, setImpactHandler, debugInfo,
    get props() { return props; },
  };
}
