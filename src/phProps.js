// Places real CC0 Poly Haven glTF props in the featured arenas. Models are cloned
// from the preloaded templates, normalized to a real-world height and anchored so
// they sit on the floor (or hang from the ceiling) instead of floating.
import * as THREE from 'three';
import { phModel } from './phAssets.js';

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

function measure(src) {
  _box.setFromObject(src);
  _box.getSize(_size);
  _box.getCenter(_center);
  return {
    x: Math.max(_size.x, 0.001), y: Math.max(_size.y, 0.001), z: Math.max(_size.z, 0.001),
    cx: _center.x, cy: _center.y, cz: _center.z, minY: _box.min.y,
  };
}

function wrapClone(parent, src, m, opts = {}) {
  const wrap = new THREE.Group();
  const inner = src.clone(true);
  inner.traverse((o) => {
    if (!o.isMesh) return;
    o.userData.phShared = true;
    o.castShadow = opts.cast !== false;
    o.receiveShadow = opts.receive !== false;
  });
  const anchor = opts.anchor || 'bottom';
  inner.position.set(-m.cx, anchor === 'center' ? -m.cy : -m.minY, -m.cz);
  wrap.add(inner);
  parent.add(wrap);
  return wrap;
}

export function placePHModel(parent, slug, opts = {}) {
  const src = phModel(slug);
  if (!src) return null;
  const m = measure(src);
  const wrap = wrapClone(parent, src, m, opts);
  let scale = opts.scale || 1;
  if (opts.h) scale = opts.h / m.y;
  else if (opts.w) scale = opts.w / m.x;
  else if (opts.d) scale = opts.d / m.z;
  wrap.scale.setScalar(scale);
  wrap.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
  wrap.rotation.y = opts.ry || 0;
  wrap.name = 'ph-' + slug;
  return wrap;
}

// Replace a primitive furniture entry with real model(s) filling the same collision box.
// The model is turned a quarter turn when that lines its long side up with the box, scaled
// so the visible footprint equals the solid w x h x d box, and long runs (shelving rows,
// racks, display rows) are tiled with repeated units instead of being stretched.
export function placePHFurniture(parent, f, spec) {
  if (!spec || !phModel(spec.slug)) return false;
  const src = phModel(spec.slug);
  const m = measure(src);
  const w = spec.w || f.w, d = spec.d || f.d, h = spec.h || 1;
  const ry = (f.ry || 0) + (spec.ry || 0);
  // Quarter turn: compare the box aspect (w/d) with the model footprint aspect both ways round.
  const boxAspect = w / d;
  const flip = Math.abs(Math.log(boxAspect / (m.z / m.x))) < Math.abs(Math.log(boxAspect / (m.x / m.z)));
  const nx = flip ? m.z : m.x;   // model footprint along the box x axis
  const nz = flip ? m.x : m.z;   // model footprint along the box z axis
  const longX = w >= d;
  const tl = longX ? w : d, tc = longX ? d : w;     // box long / cross extent
  const nl = longX ? nx : nz, nc = longX ? nz : nx; // model long / cross natural extent
  let copies = 1;
  if (nl / nc >= 1.45 && tl / tc >= 1.45) {
    const unitLen = nl * (tc / nc);
    copies = Math.max(1, Math.min(10, Math.round(tl / Math.max(unitLen, 0.05))));
  }
  let xScale, zScale;
  if (copies > 1) {
    const crossScale = tc / nc;
    const longScale = (tl / copies) / nl;
    xScale = longX ? longScale : crossScale;
    zScale = longX ? crossScale : longScale;
  } else {
    xScale = w / nx;
    zScale = d / nz;
  }
  const sx = flip ? zScale : xScale; // wrap.scale.x acts on the model's own x axis
  const sz = flip ? xScale : zScale;
  const sy = h / m.y;
  const yaw = ry + (flip ? Math.PI / 2 : 0);
  const cos = Math.cos(ry), sin = Math.sin(ry);
  for (let i = 0; i < copies; i++) {
    const wrap = wrapClone(parent, src, m, spec);
    wrap.scale.set(sx, sy, sz);
    wrap.rotation.y = yaw;
    // Offset multi-unit rows along the box's long axis (inside its rotated frame).
    const off = copies > 1 ? ((i + 0.5) / copies - 0.5) * tl : 0;
    const ox = longX ? off : 0, oz = longX ? 0 : off;
    wrap.position.set(f.x + ox * cos + oz * sin, spec.y || 0, f.z - ox * sin + oz * cos);
    wrap.name = 'ph-' + spec.slug;
  }
  return true;
}
