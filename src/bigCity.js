// Bespoke scene builder for BIG CITY (src/maps/bigcity.js): 336 x 336 m Manhattan-style night city.
// Everything static is merged into a handful of meshes; only 6 point lights + hemi/ambient/moon.
import { configureSunShadow } from './gmodLook.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTex(cv, repeat = true) {
  const t = new THREE.CanvasTexture(cv);
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// One tiled facade atlas per building style: 4 x 4 windows per repeat (one repeat ~= 12 m).
function makeFacade(style) {
  const N = 512, C = 4;
  const bc = document.createElement('canvas'); bc.width = bc.height = N;
  const ec = document.createElement('canvas'); ec.width = ec.height = N;
  const g = bc.getContext('2d'), e = ec.getContext('2d');
  const rand = rng(style === 'brick' ? 0xB21C : style === 'glass' ? 0x61A55 : 0xC0C0);
  const pal = style === 'brick'
    ? { wall: '#6b4034', line: 'rgba(30,14,10,0.34)', frame: '#b9aa96', glass0: '#0d131d', glass1: '#1a2330', lit: ['#ffd28a', '#ffbe6e', '#ffe0a8'], p: 0.38, rough: 0.86, metal: 0.02, mx: 22, my: 20, h: 0.67, mull: true }
    : style === 'glass'
      ? { wall: '#22364d', line: 'rgba(8,14,24,0.55)', frame: '#0c1624', glass0: '#0e1f33', glass1: '#1d3b5c', lit: ['#a8d6ff', '#ffe3b0', '#8ff0dc'], p: 0.52, rough: 0.34, metal: 0.3, mx: 7, my: 7, h: 0.89, mull: true }
      : { wall: '#5c6470', line: 'rgba(20,24,30,0.36)', frame: '#8e959d', glass0: '#0d131d', glass1: '#182230', lit: ['#d2e6ff', '#ffe0b0', '#ffd090'], p: 0.32, rough: 0.82, metal: 0.04, mx: 20, my: 18, h: 0.68, mull: true };

  g.fillStyle = pal.wall; g.fillRect(0, 0, N, N);
  e.fillStyle = '#000000'; e.fillRect(0, 0, N, N);

  if (style === 'brick') {
    const bh = N / 32;
    g.strokeStyle = pal.line; g.lineWidth = 2;
    for (let r = 0; r <= 32; r++) {
      g.beginPath(); g.moveTo(0, r * bh); g.lineTo(N, r * bh); g.stroke();
    }
    g.lineWidth = 1.4;
    for (let r = 0; r < 32; r++) {
      const off = (r % 2) ? bh * 0.9 : 0;
      for (let x = off; x < N; x += bh * 1.8) {
        g.beginPath(); g.moveTo(x, r * bh); g.lineTo(x, (r + 1) * bh); g.stroke();
      }
    }
  } else if (style === 'concrete') {
    g.strokeStyle = pal.line; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(0, i * N / 4); g.lineTo(N, i * N / 4); g.stroke();
      g.beginPath(); g.moveTo(i * N / 4, 0); g.lineTo(i * N / 4, N); g.stroke();
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
      g.fillRect(rand() * N, rand() * N, 2 + rand() * 4, 2 + rand() * 3);
    }
  } else {
    g.strokeStyle = pal.line; g.lineWidth = 7;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * N / 4, 0); g.lineTo(i * N / 4, N); g.stroke(); }
    g.lineWidth = 4;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, i * N / 8); g.lineTo(N, i * N / 8); g.stroke(); }
  }

  const cw = N / C;
  for (let r = 0; r < C; r++) {
    for (let c = 0; c < C; c++) {
      const wx = c * cw + pal.mx, wy = r * cw + pal.my;
      const ww = cw - pal.mx * 2, wh = cw * pal.h;
      const gg = g.createLinearGradient(0, wy, 0, wy + wh);
      gg.addColorStop(0, pal.glass1); gg.addColorStop(1, pal.glass0);
      g.fillStyle = gg; g.fillRect(wx, wy, ww, wh);
      g.strokeStyle = pal.frame; g.lineWidth = style === 'glass' ? 3 : 5;
      g.strokeRect(wx + 1.5, wy + 1.5, ww - 3, wh - 3);

      const lit = rand() < pal.p;
      if (lit) {
        const col = pal.lit[Math.floor(rand() * pal.lit.length)];
        const blind = rand() < 0.32;
        e.fillStyle = col;
        if (blind) e.fillRect(wx, wy, ww, wh * (0.35 + rand() * 0.3));
        else e.fillRect(wx, wy, ww, wh);
        e.fillStyle = 'rgba(0,0,0,0.28)';
        e.fillRect(wx, wy + wh * 0.78, ww, wh * 0.22);
      } else if (rand() < 0.16) {
        e.fillStyle = 'rgba(60,90,140,0.35)';
        e.fillRect(wx, wy, ww, wh);
      }
      if (pal.mull) {
        const bar = style === 'glass' ? 3 : 4;
        g.fillStyle = pal.frame; e.fillStyle = 'rgba(0,0,0,0.6)';
        if (style !== 'glass') { g.fillRect(wx + ww / 2 - bar / 2, wy, bar, wh); e.fillRect(wx + ww / 2 - bar / 2, wy, bar, wh); }
        g.fillRect(wx, wy + wh * 0.42, ww, bar * 0.6); e.fillRect(wx, wy + wh * 0.42, ww, bar * 0.6);
      }
    }
  }
  return {
    map: canvasTex(bc), emis: canvasTex(ec),
    rough: pal.rough, metal: pal.metal,
  };
}

function asphaltTexture() {
  const N = 256;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const rand = rng(0xA5FA17);
  g.fillStyle = '#25282e'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 5200; i++) {
    const v = rand();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.02 + rand() * 0.05})` : `rgba(0,0,0,${0.05 + rand() * 0.12})`;
    const s = 1 + rand() * 2.5;
    g.fillRect(rand() * N, rand() * N, s, s);
  }
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = `rgba(0,0,0,${0.08 + rand() * 0.1})`; g.lineWidth = 1 + rand() * 1.5;
    g.beginPath();
    let x = rand() * N, y = rand() * N;
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) { x += (rand() - 0.5) * 60; y += (rand() - 0.5) * 60; g.lineTo(x, y); }
    g.stroke();
  }
  return canvasTex(cv);
}

function glowTexture() {
  const N = 128;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  gr.addColorStop(0, 'rgba(255,231,182,0.95)');
  gr.addColorStop(0.35, 'rgba(255,214,150,0.5)');
  gr.addColorStop(1, 'rgba(255,200,130,0)');
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  return canvasTex(cv, false);
}

function adjustBoxUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const ru = (v) => Math.max(1, Math.round(v / 12));
  const rw = ru(w), rd = ru(d), rh = ru(h);
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i), v = uv.getY(i);
    if (i < 8) { u *= rd; v *= rh; }          // +x / -x faces
    else if (i < 16) { u = 0; v = 0; }        // roof / floor: flat wall colour texel
    else { u *= rw; v *= rh; }                // +z / -z faces
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

export function buildBigCity(root, anim, scene, map, lights) {
  const city = map.city || {};
  const S = city.size || 336;
  const H = S / 2;
  const buildings = city.buildings || [];
  const blocks = city.blocks || [];
  const roadsX = city.roadsX || [];
  const roadsZ = city.roadsZ || [];
  const outerH = city.outerH || 26;
  const parkIndex = city.parkIndex == null ? -1 : city.parkIndex;
  const addLight = (l) => { scene.add(l); lights.push(l); return l; };
  const nearRoad = (v, strips, pad) => strips.some(([a, b]) => v > a - pad && v < b + pad);

  // Sky dome radius: big enough to enclose the city, small enough to stay inside the camera far plane
  // (main.js sets far = max(260, size * 1.75 + 46)).

  // ---- Sky, stars, moon ----
  {
    const R = H * 2 + 20;
    const geo = new THREE.SphereGeometry(R, 24, 14);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const lo = [0.17, 0.23, 0.37], hi = [0.012, 0.028, 0.075];
    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / R;
      const t = Math.pow(Math.max(0, Math.min(1, ny)), 0.55);
      const k = ny < 0 ? 0.55 : 1;
      cols[i * 3] = (lo[0] + (hi[0] - lo[0]) * t) * k;
      cols[i * 3 + 1] = (lo[1] + (hi[1] - lo[1]) * t) * k;
      cols[i * 3 + 2] = (lo[2] + (hi[2] - lo[2]) * t) * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.frustumCulled = false; sky.renderOrder = -10;
    root.add(sky);

    const rand = rng(0x57A25);
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    const SR = R - 18;
    for (let i = 0; i < starCount; i++) {
      const a = rand() * Math.PI * 2, el = 0.12 + rand() * 1.35;
      starPos[i * 3] = Math.cos(a) * Math.cos(el) * SR;
      starPos[i * 3 + 1] = Math.sin(el) * SR;
      starPos[i * 3 + 2] = Math.sin(a) * Math.cos(el) * SR;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xe6ecff, size: 1.5, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    stars.frustumCulled = false;
    root.add(stars);

    const moon = new THREE.Mesh(new THREE.CircleGeometry(H * 0.13, 28), new THREE.MeshBasicMaterial({ color: 0xf4ecd8, fog: false }));
    moon.position.set(-H * 1.05, H * 1.35, -H * 1.25); moon.lookAt(0, 12, 0);
    root.add(moon);
  }

  // ---- Ground: asphalt, sidewalk blocks, park, lane paint ----
  {
    const asph = asphaltTexture();
    asph.repeat.set(Math.round(S / 6.2), Math.round(S / 6.2));
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(S + 8, S + 8),
      new THREE.MeshStandardMaterial({ map: asph, color: 0xbfc4cc, roughness: 0.94, metalness: 0.02 }),
    );
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    root.add(ground);

    const walkTex = asphaltTexture();
    walkTex.repeat.set(0.5, 0.5);
    const walkGeos = [];
    const grassGeos = [];
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      const w = b.x2 - b.x1, d = b.z2 - b.z1;
      if (bi === parkIndex) {
        // Park lawn slab, with two crossing paths merged into the sidewalk mesh.
        const g = new THREE.PlaneGeometry(w - 0.6, d - 0.6);
        g.rotateX(-Math.PI / 2);
        g.translate((b.x1 + b.x2) / 2, 0.03, (b.z1 + b.z2) / 2);
        grassGeos.push(g);
        const cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
        const p1 = new THREE.PlaneGeometry(w, 3.4); p1.rotateX(-Math.PI / 2); p1.translate(cx, 0.038, cz); walkGeos.push(p1);
        const p2 = new THREE.PlaneGeometry(3.4, d); p2.rotateX(-Math.PI / 2); p2.translate(cx, 0.038, cz); walkGeos.push(p2);
        continue;
      }
      const g = new THREE.PlaneGeometry(w, d);
      g.rotateX(-Math.PI / 2);
      g.translate((b.x1 + b.x2) / 2, 0.03, (b.z1 + b.z2) / 2);
      walkGeos.push(g);
    }
    if (walkGeos.length) {
      const walk = new THREE.Mesh(mergeGeometries(walkGeos, false), new THREE.MeshStandardMaterial({ map: walkTex, color: 0x8d949f, roughness: 0.92, metalness: 0.02 }));
      walk.frustumCulled = false;
      walk.receiveShadow = true;
      root.add(walk);
      for (const q of walkGeos) q.dispose();
    }
    if (grassGeos.length) {
      const grass = new THREE.Mesh(mergeGeometries(grassGeos, false), new THREE.MeshStandardMaterial({ map: walkTex, color: 0x4f7a52, roughness: 0.96, metalness: 0 }));
      grass.frustumCulled = false;
      grass.receiveShadow = true;
      root.add(grass);
      for (const q of grassGeos) q.dispose();
    }

    // Centre dashes + zebra crossings.
    const yellow = [], white = [];
    const quad = (arr, w, d, x, y, z) => {
      const g = new THREE.PlaneGeometry(w, d);
      g.rotateX(-Math.PI / 2);
      g.translate(x, y, z);
      arr.push(g);
    };
    for (const [x1, x2] of roadsX) {
      const cx = (x1 + x2) / 2;
      for (let z = -H + 3; z <= H - 3; z += 5.2) {
        if (nearRoad(z, roadsZ, 8.6)) continue;
        quad(yellow, 0.18, 2.4, cx, 0.045, z);
      }
    }
    for (const [z1, z2] of roadsZ) {
      const cz = (z1 + z2) / 2;
      for (let x = -H + 3; x <= H - 3; x += 5.2) {
        if (nearRoad(x, roadsX, 8.6)) continue;
        quad(yellow, 2.4, 0.18, x, 0.045, cz);
      }
    }
    for (const [x1, x2] of roadsX) for (const [z1, z2] of roadsZ) {
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      const wV = x2 - x1, wH = z2 - z1;
      for (const s of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          quad(white, wV - 2.8, 0.5, cx, 0.05, cz + s * (wH / 2 + 0.9 + k * 1.05));
          quad(white, 0.5, wH - 2.8, cx + s * (wV / 2 + 0.9 + k * 1.05), 0.05, cz);
        }
      }
    }
    const paintMat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if (yellow.length) { const m = new THREE.Mesh(mergeGeometries(yellow, false), paintMat(0xd9b23c)); m.frustumCulled = false; root.add(m); for (const q of yellow) q.dispose(); }
    if (white.length) { const m = new THREE.Mesh(mergeGeometries(white, false), paintMat(0xcfd3d6)); m.frustumCulled = false; root.add(m); for (const q of white) q.dispose(); }
  }

  // ---- Buildings (base + setback tier + spire) + perimeter facades ----
  {
    const facades = { brick: makeFacade('brick'), concrete: makeFacade('concrete'), glass: makeFacade('glass') };
    const geos = { brick: [], concrete: [], glass: [] };
    const spireGeos = [], beaconGeos = [];
    for (const b of buildings) {
      const w = b.x2 - b.x1, d = b.z2 - b.z1, cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
      const total = b.h;
      const dh = b.tier ? Math.min(total * 0.4, Math.max(2, b.tier.dh)) : 0;
      const baseH = total - dh;
      const g = new THREE.BoxGeometry(w, baseH, d);
      adjustBoxUV(g, w, baseH, d);
      g.translate(cx, baseH / 2, cz);
      (geos[b.style] || geos.concrete).push(g);
      if (dh > 0) {
        const inset = Math.min(b.tier.inset, w * 0.3, d * 0.3);
        const w2 = Math.max(2, w - inset * 2), d2 = Math.max(2, d - inset * 2);
        const g2 = new THREE.BoxGeometry(w2, dh, d2);
        adjustBoxUV(g2, w2, dh, d2);
        g2.translate(cx, baseH + dh / 2, cz);
        (geos[b.style] || geos.concrete).push(g2);
      }
      if (b.spire) {
        const sp = b.spire;
        const sg = new THREE.BoxGeometry(0.55, sp, 0.55);
        sg.translate(cx, total + sp / 2, cz);
        spireGeos.push(sg);
        const bg = new THREE.BoxGeometry(0.9, 0.9, 0.9);
        bg.translate(cx, total + sp + 0.4, cz);
        beaconGeos.push(bg);
      }
    }
    for (const key of Object.keys(geos)) {
      if (!geos[key].length) continue;
      const f = facades[key];
      const mat = new THREE.MeshStandardMaterial({
        map: f.map, emissiveMap: f.emis, emissive: 0xffffff, emissiveIntensity: 0.95,
        roughness: f.rough, metalness: f.metal,
      });
      const mesh = new THREE.Mesh(mergeGeometries(geos[key], false), mat);
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      root.add(mesh);
      for (const q of geos[key]) q.dispose();
    }
    if (spireGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(spireGeos, false), new THREE.MeshStandardMaterial({ color: 0x3a424e, roughness: 0.5, metalness: 0.6 }));
      m.frustumCulled = false; m.castShadow = true; root.add(m);
      for (const q of spireGeos) q.dispose();
    }
    if (beaconGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(beaconGeos, false), new THREE.MeshBasicMaterial({ color: 0xff3b2a, toneMapped: false }));
      m.frustumCulled = false; root.add(m);
      for (const q of beaconGeos) q.dispose();
    }

    // Perimeter: tall dark facades closing the city horizon.
    const pc = [], P = H - 0.5;
    for (const [w, d, x, z] of [[S + 4, 1.2, 0, -P], [S + 4, 1.2, 0, P], [1.2, S + 4, -P, 0], [1.2, S + 4, P, 0]]) {
      const g = new THREE.BoxGeometry(w, outerH, d);
      adjustBoxUV(g, w, outerH, d);
      g.translate(x, outerH / 2, z);
      pc.push(g);
    }
    const pmat = new THREE.MeshStandardMaterial({
      map: facades.concrete.map, emissiveMap: facades.concrete.emis, emissive: 0xffffff, emissiveIntensity: 0.55,
      color: 0x8a94a8, roughness: 0.9, metalness: 0.02,
    });
    const perim = new THREE.Mesh(mergeGeometries(pc, false), pmat);
    perim.frustumCulled = false;
    perim.castShadow = true; perim.receiveShadow = true;
    root.add(perim);
    for (const q of pc) q.dispose();
  }

  // ---- Street lights: lamp posts along every avenue and street, merged poles / heads / pools ----
  {
    const metalGeos = [], glowGeos = [], poolGeos = [];
    const localPole = () => new THREE.CylinderGeometry(0.07, 0.12, 8.2, 6).translate(0, 4.1, 0);
    const localArm = () => new THREE.BoxGeometry(1.15, 0.08, 0.08).translate(0.6, 8.12, 0);
    const localHead = () => new THREE.BoxGeometry(0.62, 0.14, 0.3).translate(1.18, 8.03, 0);
    const localPool = () => new THREE.PlaneGeometry(11.5, 11.5).rotateX(-Math.PI / 2).translate(1.18, 0.06, 0);
    const lamps = [];
    const gap = 27;
    for (const [x1, x2] of roadsX) {
      let side = 1;
      for (let z = -H + 14; z <= H - 14; z += gap) {
        if (nearRoad(z, roadsZ, 5.8)) continue;
        if (side > 0) lamps.push([x1 + 0.65, z, 0]); else lamps.push([x2 - 0.65, z, Math.PI]);
        side = -side;
      }
    }
    for (const [z1, z2] of roadsZ) {
      let side = 1;
      for (let x = -H + 16; x <= H - 16; x += gap) {
        if (nearRoad(x, roadsX, 5.8)) continue;
        if (side > 0) lamps.push([x, z1 + 0.65, -Math.PI / 2]); else lamps.push([x, z2 - 0.65, Math.PI / 2]);
        side = -side;
      }
    }
    for (const [x, z, ry] of lamps) {
      for (const [fn, arr] of [[localPole, metalGeos], [localArm, metalGeos], [localHead, glowGeos], [localPool, poolGeos]]) {
        const g = fn();
        if (ry) g.rotateY(ry);
        g.translate(x, 0, z);
        arr.push(g);
      }
    }
    const metal = new THREE.Mesh(mergeGeometries(metalGeos, false), new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.6, metalness: 0.55 }));
    metal.frustumCulled = false; root.add(metal);
    for (const q of metalGeos) q.dispose();
    const heads = new THREE.Mesh(mergeGeometries(glowGeos, false), new THREE.MeshBasicMaterial({ color: 0xffe2ae, toneMapped: false }));
    heads.frustumCulled = false; root.add(heads);
    for (const q of glowGeos) q.dispose();
    const glTex = glowTexture();
    const pools = new THREE.Mesh(mergeGeometries(poolGeos, false), new THREE.MeshBasicMaterial({
      map: glTex, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    pools.frustumCulled = false; root.add(pools);
    for (const q of poolGeos) q.dispose();
  }

  // ---- Dust motes drifting over the streets ----
  {
    const rand = rng(0xD057);
    const count = Math.round(S * 0.7);
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * (S - 8);
      pos[i * 3 + 1] = 0.5 + rand() * 9.5;
      pos[i * 3 + 2] = (rand() - 0.5) * (S - 8);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: glowTexture(), color: 0xffe2b8, size: 0.16, transparent: true, opacity: 0.34,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    root.add(pts);
    anim.push((t) => {
      pts.position.y = Math.sin(t * 0.2) * 0.2;
      pts.position.x = Math.sin(t * 0.07) * 0.9;
      mat.opacity = 0.28 + Math.sin(t * 0.6) * 0.06;
    });
  }

  // ---- Lighting: night-city fill + a few big-radius point lights ----
  addLight(new THREE.HemisphereLight(0x9fb6e8, 0x2c2838, 1.16));
  addLight(new THREE.AmbientLight(0x8f9cc0, 0.5));
  const moonLight = addLight(new THREE.DirectionalLight(0xbcd0ff, 0.9));
  moonLight.position.set(-H * 0.3, 90, -H * 0.2);
  // GMOD LOOK: the moon casts real shadows so city streets behind towers stay dark.
  configureSunShadow(moonLight, H + 24, { mapSize: 2048, far: 560, normalBias: 0.08 });
  addLight(moonLight.target);
  const lmax = Number(new URLSearchParams(location.search).get('lights')) || 6;
  let ptCount = 0;
  const addPt = (x, y, z, color, intensity, dist) => {
    if (ptCount >= lmax) return;
    ptCount++;
    const pl = addLight(new THREE.PointLight(color, intensity * 0.7, dist, 1.7));
    pl.position.set(x, y, z);
  };
  const xc = roadsX.map(([a, b]) => (a + b) / 2);
  const zc = roadsZ.map(([a, b]) => (a + b) / 2);
  const pickX = (i) => (xc[i] != null ? xc[i] : (i < 0 ? -H * 0.25 : H * 0.25));
  const pickZ = (i) => (zc[i] != null ? zc[i] : (i < 0 ? -H * 0.25 : H * 0.25));
  addPt(pickX(2), 12, pickZ(2), 0xffd9a0, 120, 110);
  addPt(pickX(3), 12, pickZ(2), 0xffd0a0, 110, 105);
  addPt(pickX(2), 12, pickZ(3), 0xffc890, 110, 105);
  addPt(pickX(3), 12, pickZ(3), 0xbfdcff, 110, 105);
  addPt(pickX(1), 12, pickZ(1), 0xbfd4ff, 96, 100);
  addPt(pickX(4), 12, pickZ(4), 0xffd4b0, 96, 100);
} 
