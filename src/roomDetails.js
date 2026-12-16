// Room-level realism pass: skirting boards, sockets, switches, vents, pipes,
// scuffs, water damage, papers, cables and rugs with fringe and curled corners.
// These are the small defects and fittings that make a room read as a photograph
// instead of a clean blockout.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;

function roundedRect(w, d, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export function addRoomDetails(api) {
  const {
    THREE: T, parent, B, look, MAT, FM, box, rbox, cyl, plane, putWall,
    canvasTex, rng, stdMat, propMat, makePHMaterial,
  } = api;
  const wallPieces = (B.wallPieces || []).filter((p) => p.solid && !p.lintel);
  if (!wallPieces.length) return;

  const skirtColor = look === 'backrooms' ? 0xb8a456 : look === 'bazaar' ? 0x3a2418 : look === 'construct' ? 0x8a8f96 : 0x2a2d31;
  const skirtMat = makePHMaterial(look === 'bazaar' ? 'wood_floor_worn' : 'metal_plate', {
    repeat: [1, 1], color: skirtColor, roughness: 0.62, metalness: look === 'bazaar' ? 0.05 : 0.35, pom: 0.008, tile: 1.2,
  }) || stdMat('skirt:' + look, skirtColor, 0.62, 0.2);
  const faceMat = stdMat('socketFace', look === 'backrooms' ? 0xd8c890 : 0xe8e2d4, 0.5, 0.04);
  const darkMat = stdMat('socketDark', 0x17191c, 0.55, 0.2);
  const metalMat = makePHMaterial('metal_plate', { repeat: [1, 1], color: 0x8a8f96, roughness: 0.35, metalness: 0.8, pom: 0.008, tile: 1.0 })
    || MAT.metalMid || stdMat('detailMetal', 0x8a8f96, 0.35, 0.8);
  const ventMat = makePHMaterial('metal_plate', { repeat: [1, 1], color: 0x6a7078, roughness: 0.5, metalness: 0.6, pom: 0.008, tile: 0.8 })
    || metalMat;
  const pipeMat = makePHMaterial('metal_plate', { repeat: [1, 1], color: 0x7a8088, roughness: 0.32, metalness: 0.85, pom: 0.006, tile: 1.0 })
    || metalMat;

  const addBox = (mat, w, h, d, x, y, z, cast = false) => putWall(mat, w, h, d, x, y, z, cast);

  // -------------------------------------------------------------------------
  // Skirting boards + a darker shadow gap under them.
  // -------------------------------------------------------------------------
  for (const p of wallPieces) {
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    if (len < 0.35) continue;
    const cx = alongX ? (p.from + p.to) / 2 : p.at;
    const cz = alongX ? p.at : (p.from + p.to) / 2;
    const sides = p.outer ? [p.at < 0 ? 1 : -1] : [1, -1];
    for (const side of sides) {
      const off = p.t / 2 + 0.026;
      if (alongX) {
        addBox(skirtMat, len, 0.17, 0.052, cx, 0.085, cz + side * off);
        addBox(darkMat, len, 0.018, 0.058, cx, 0.009, cz + side * off);
        addBox(skirtMat, len, 0.022, 0.064, cx, 0.178, cz + side * off);
      } else {
        addBox(skirtMat, 0.052, 0.17, len, cx + side * off, 0.085, cz);
        addBox(darkMat, 0.058, 0.018, len, cx + side * off, 0.009, cz);
        addBox(skirtMat, 0.064, 0.022, len, cx + side * off, 0.178, cz);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Sockets, switches and their conduits. Deterministic, spaced like a real room.
  // -------------------------------------------------------------------------
  let detailSeed = 0x51f15e;
  const dr = () => {
    detailSeed = (Math.imul(detailSeed ^ (detailSeed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((detailSeed >>> 0) % 10000) / 10000;
  };
  for (const p of wallPieces) {
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    if (len < 1.2) continue;
    const sides = p.outer ? [p.at < 0 ? 1 : -1] : [1, -1];
    const n = Math.max(1, Math.floor(len / 4.4));
    for (const side of sides) {
      for (let i = 0; i < n; i++) {
        const t = p.from + ((i + 0.5) * len) / n;
        if (dr() < 0.28) continue;
        const off = p.t / 2 + 0.012;
        const x = alongX ? t : p.at + side * off;
        const z = alongX ? p.at + side * off : t;
        const plateW = alongX ? 0.115 : 0.02;
        const plateD = alongX ? 0.02 : 0.115;
        // faceplate + two socket slots + screw
        addBox(faceMat, plateW, 0.115, plateD, x, 0.34, z);
        addBox(darkMat, alongX ? 0.052 : 0.008, 0.032, alongX ? 0.008 : 0.052, x, 0.36, z + (alongX ? side * 0.012 : 0));
        addBox(darkMat, alongX ? 0.052 : 0.008, 0.032, alongX ? 0.008 : 0.052, x, 0.315, z + (alongX ? side * 0.012 : 0));
        addBox(metalMat, 0.012, 0.012, 0.012, x, 0.34, z + (alongX ? side * 0.014 : 0));
        // conduit down to the skirting
        addBox(darkMat, alongX ? 0.018 : 0.012, 0.24, alongX ? 0.012 : 0.018, x, 0.19, z + (alongX ? side * 0.006 : 0));
        // light switch near door height
        if (dr() < 0.55) {
          const sy = 1.22;
          addBox(faceMat, plateW, 0.095, plateD, x, sy, z);
          addBox(darkMat, alongX ? 0.026 : 0.01, 0.045, alongX ? 0.01 : 0.026, x, sy, z + (alongX ? side * 0.014 : 0));
          addBox(metalMat, 0.01, 0.01, 0.01, x, sy + 0.032, z + (alongX ? side * 0.014 : 0));
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Vents, cable trays and exposed pipes.
  // -------------------------------------------------------------------------
  const ventSpots = [];
  for (let i = 0; i < wallPieces.length; i += 3) {
    const p = wallPieces[i];
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    if (len < 2.2) continue;
    const side = p.outer ? (p.at < 0 ? 1 : -1) : 1;
    const off = p.t / 2 + 0.03;
    const t = p.from + len * (0.3 + dr() * 0.4);
    const x = alongX ? t : p.at + side * off;
    const z = alongX ? p.at + side * off : t;
    const y = 2.55 + dr() * 0.25;
    ventSpots.push({ x, z, y, alongX, side });
    addBox(ventMat, alongX ? 0.72 : 0.035, 0.34, alongX ? 0.035 : 0.72, x, y, z);
    for (let k = 0; k < 5; k++) {
      const o = -0.26 + k * 0.13;
      addBox(darkMat, alongX ? 0.6 : 0.012, 0.028, alongX ? 0.012 : 0.6, x + (alongX ? 0 : side * 0.02), y + o, z + (alongX ? side * 0.02 : 0));
    }
  }
  // ceiling vents
  for (const r of B.rooms) {
    if (dr() < 0.5) continue;
    const x = (r.x1 + r.x2) / 2 + (dr() - 0.5) * Math.min(4, (r.x2 - r.x1) * 0.4);
    const z = (r.z1 + r.z2) / 2 + (dr() - 0.5) * Math.min(4, (r.z2 - r.z1) * 0.4);
    const y = (look === 'backrooms' ? 3.08 : look === 'freight' ? 5.16 : 4.64);
    addBox(ventMat, 0.78, 0.035, 0.5, x, y, z);
    for (let k = 0; k < 4; k++) addBox(darkMat, 0.66, 0.012, 0.03, x, y - 0.024, z - 0.18 + k * 0.12);
  }
  // horizontal pipes along a few walls + vertical corner risers
  for (let i = 0; i < wallPieces.length; i += 4) {
    const p = wallPieces[i];
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    if (len < 2.5) continue;
    const side = p.outer ? (p.at < 0 ? 1 : -1) : 1;
    const off = p.t / 2 + 0.09;
    const cx = alongX ? (p.from + p.to) / 2 : p.at + side * off;
    const cz = alongX ? p.at + side * off : (p.from + p.to) / 2;
    const y = 2.15 + dr() * 0.5;
    const pipe = cyl(parent, 0.045, 0.045, len, pipeMat, cx, y, cz, { seg: 10, cast: false, rx: alongX ? 0 : PI / 2, rz: alongX ? PI / 2 : 0 });
    pipe.receiveShadow = true;
    for (let k = 0; k <= 3; k++) {
      const t = p.from + (len * k) / 3;
      addBox(metalMat, alongX ? 0.08 : 0.16, 0.08, alongX ? 0.16 : 0.08, alongX ? t : cx, y, alongX ? cz : t);
    }
  }
  for (const [x, z] of [[-26.9, -26.9], [26.9, -26.9], [-26.9, 26.9], [26.9, 26.9]]) {
    const h = look === 'backrooms' ? 3.0 : look === 'freight' ? 5.1 : 4.55;
    cyl(parent, 0.055, 0.055, h, pipeMat, x, h / 2, z, { seg: 10, cast: false });
    for (let y = 0.6; y < h; y += 1.4) addBox(metalMat, 0.16, 0.06, 0.16, x, y, z);
  }

  // -------------------------------------------------------------------------
  // Water damage, scuffs, cracks and oil. Alpha decals break up tiling.
  // -------------------------------------------------------------------------
  const stainTex = canvasTex(256, 256, (ctx, k) => {
    ctx.clearRect(0, 0, k, k);
    for (let i = 0; i < 8; i++) {
      const x = k * (0.2 + dr() * 0.6), y = k * (0.2 + dr() * 0.6), r = k * (0.08 + dr() * 0.2);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(92,72,42,0.55)');
      g.addColorStop(0.55, 'rgba(74,56,32,0.28)');
      g.addColorStop(1, 'rgba(60,44,24,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(58,42,24,0.35)'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      let x = k * dr(), y = k * dr();
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (dr() - 0.5) * 40; y += dr() * 26; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }, { repeat: false });
  const scuffTex = canvasTex(256, 256, (ctx, k) => {
    ctx.clearRect(0, 0, k, k);
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = `rgba(18,18,18,${0.08 + dr() * 0.22})`;
      ctx.lineWidth = 1 + dr() * 3;
      const x = dr() * k, y = dr() * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (dr() - 0.5) * 90, y + (dr() - 0.5) * 30); ctx.stroke();
    }
  }, { repeat: false });
  const crackTex = canvasTex(256, 256, (ctx, k) => {
    ctx.clearRect(0, 0, k, k);
    ctx.strokeStyle = 'rgba(20,20,20,0.55)'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      let x = k * dr(), y = k * dr();
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 7; j++) { x += (dr() - 0.5) * 34; y += dr() * 22; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }, { repeat: false });
  const stainMat = new T.MeshStandardMaterial({ map: stainTex, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const scuffMat = new T.MeshStandardMaterial({ map: scuffTex, transparent: true, depthWrite: false, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const crackMat = new T.MeshStandardMaterial({ map: crackTex, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const oilMat = new T.MeshStandardMaterial({ color: 0x08090a, transparent: true, opacity: 0.55, roughness: 0.12, metalness: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const wallDecals = [];
  for (const p of wallPieces) {
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    if (len < 1.4) continue;
    const sides = p.outer ? [p.at < 0 ? 1 : -1] : [1, -1];
    for (const side of sides) {
      if (dr() < 0.45) continue;
      const t = p.from + len * (0.15 + dr() * 0.7);
      const off = p.t / 2 + 0.012;
      const x = alongX ? t : p.at + side * off;
      const z = alongX ? p.at + side * off : t;
      const y = 0.7 + dr() * 1.8;
      const w = 0.5 + dr() * 1.3, h = 0.4 + dr() * 1.2;
      const mat = dr() < 0.45 ? stainMat : dr() < 0.7 ? scuffMat : crackMat;
      const m = plane(parent, w, h, mat, x, y, z, { rx: 0, ry: alongX ? (side > 0 ? 0 : PI) : (side > 0 ? PI / 2 : -PI / 2), cast: false, receive: false });
      m.renderOrder = 2;
      wallDecals.push(m);
    }
  }
  // floor oil / gum / scuffs
  for (const r of B.rooms) {
    for (let i = 0; i < 2; i++) {
      if (dr() < 0.35) continue;
      const x = r.x1 + 1 + dr() * Math.max(0.5, r.x2 - r.x1 - 2);
      const z = r.z1 + 1 + dr() * Math.max(0.5, r.z2 - r.z1 - 2);
      const rr = 0.25 + dr() * 0.75;
      const m = new T.Mesh(new T.CircleGeometry(rr, 18), oilMat);
      m.rotation.x = -PI / 2; m.position.set(x, 0.05, z); m.receiveShadow = true; parent.add(m);
    }
  }

  // -------------------------------------------------------------------------
  // Papers and cables on the floor.
  // -------------------------------------------------------------------------
  const paperTex = canvasTex(128, 128, (ctx, k) => {
    ctx.fillStyle = '#d8d2c2'; ctx.fillRect(0, 0, k, k);
    ctx.strokeStyle = 'rgba(70,70,70,0.35)'; ctx.lineWidth = 1;
    for (let y = 18; y < k; y += 12) { ctx.beginPath(); ctx.moveTo(12, y); ctx.lineTo(k - 12, y); ctx.stroke(); }
    ctx.fillStyle = 'rgba(120,110,90,0.18)'; ctx.fillRect(0, 0, k, 8);
  }, { repeat: false });
  const paperMat = new T.MeshStandardMaterial({ map: paperTex, roughness: 0.9, metalness: 0, side: T.DoubleSide });
  for (const r of B.rooms) {
    const n = Math.floor(1 + dr() * 4);
    for (let i = 0; i < n; i++) {
      const x = r.x1 + 1 + dr() * Math.max(0.5, r.x2 - r.x1 - 2);
      const z = r.z1 + 1 + dr() * Math.max(0.5, r.z2 - r.z1 - 2);
      const m = plane(parent, 0.21, 0.29, paperMat, x, 0.054, z, { rx: -PI / 2, rz: dr() * PI, cast: false, receive: true });
      m.renderOrder = 1;
    }
  }
  const cableMat = stdMat('cableBlack', 0x0b0c0d, 0.6, 0.1);
  for (const [x1, z1, x2, z2] of [[-26.2, -20, -2.8, -20], [2.8, -8, 26.2, -8], [-20, 26.2, -20, 12], [20, -26.2, 20, -12]]) {
    const curve = new T.CatmullRomCurve3([
      new T.Vector3(x1, 0.035, z1),
      new T.Vector3((x1 + x2) / 2 + (dr() - 0.5) * 2, 0.035, (z1 + z2) / 2 + (dr() - 0.5) * 2),
      new T.Vector3(x2, 0.035, z2),
    ]);
    const geo = new T.TubeGeometry(curve, 18, 0.018, 5, false);
    const m = new T.Mesh(geo, cableMat); m.castShadow = true; m.receiveShadow = true; parent.add(m);
  }

  // -------------------------------------------------------------------------
  // Rugs: woven pile, fringe, stray fibres and a curled corner.
  // -------------------------------------------------------------------------
  const rugSpecs = {
    mallparking: [
      { x: 0, z: -21.4, w: 11.5, d: 2.4, ry: 0, tex: 'fabric_pattern_05', color: 0x8a3a2a, curl: 1 },
      { x: -21.2, z: -12.2, w: 4.4, d: 3.1, ry: 0.04, tex: 'fabric_pattern_07', color: 0x6a4a2a, curl: -1 },
      { x: -9.2, z: -8.6, w: 3.4, d: 2.2, ry: -0.05, tex: 'wool_boucle', color: 0x3a2a2a, curl: 1 },
    ],
    backrooms: [
      { x: 8.2, z: -12.2, w: 3.6, d: 2.4, ry: 0.03, tex: 'wool_boucle', color: 0x6a5a2a, curl: -1 },
      { x: 0, z: -20.2, w: 2.2, d: 7.5, ry: 0, tex: 'fabric_pattern_05', color: 0x7a6a32, curl: 1 },
    ],
    bazaar: [
      { x: 0, z: 0, w: 5.4, d: 4.4, ry: 0.02, tex: 'fabric_pattern_07', color: 0x8a2a2a, curl: 1 },
      { x: -11.2, z: -16.2, w: 4.0, d: 3.0, ry: -0.03, tex: 'fabric_pattern_05', color: 0x2a4a6a, curl: -1 },
      { x: 22.2, z: -16.2, w: 3.4, d: 2.6, ry: 0.04, tex: 'fabric_pattern_07', color: 0x6a3a6a, curl: 1 },
    ],
    freight: [
      { x: 0, z: 0, w: 4.2, d: 2.6, ry: 0, tex: 'wool_boucle', color: 0x2a2a2a, curl: 1 },
    ],
    construct: [
      { x: -22.2, z: -15.6, w: 3.2, d: 2.2, ry: 0.04, tex: 'wool_boucle', color: 0x4a3a2a, curl: -1 },
    ],
  };
  const fringeMat = stdMat('rugFringe', 0xd8c8a8, 0.9, 0.0);
  for (const spec of rugSpecs[look] || []) {
    const { x, z, w, d, ry, tex, color, curl } = spec;
    const rugMat = makePHMaterial(tex, { repeat: [Math.max(1, w / 1.3), Math.max(1, d / 1.3)], color, roughness: 0.96, metalness: 0, pom: 0.008, tile: 1.3 })
      || stdMat('rug:' + tex + color, color, 0.96, 0);
    const geo = new T.PlaneGeometry(w, d, 28, 12);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i);
      pos.setZ(i, Math.sin(px * 1.7 + py * 1.1) * 0.006 + Math.sin(py * 3.1) * 0.004);
    }
    geo.computeVertexNormals();
    const rug = new T.Mesh(geo, rugMat);
    rug.rotation.x = -PI / 2; rug.rotation.z = ry; rug.position.set(x, 0.045, z);
    rug.receiveShadow = true; parent.add(rug);
    // fringe: merged thin cylinders along the two short edges
    const fringeGeos = [];
    const count = Math.max(8, Math.floor(w / 0.09));
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const fx = -w / 2 + ((i + 0.5) * w) / count;
        const g = new T.CylinderGeometry(0.0045, 0.0035, 0.13, 4);
        g.rotateX(PI / 2);
        g.rotateY(ry);
        g.translate(x + Math.cos(ry) * fx, 0.048, z + side * (d / 2 + 0.06) + Math.sin(ry) * fx);
        fringeGeos.push(g);
      }
    }
    if (fringeGeos.length) {
      const merged = mergeGeometries(fringeGeos, false);
      if (merged) {
        const fm = new T.Mesh(merged, fringeMat); fm.castShadow = false; fm.receiveShadow = true; parent.add(fm);
        for (const g of fringeGeos) g.dispose();
      }
    }
    // curled corner: a small lifted flap + rolled edge
    if (curl) {
      const cw = Math.min(0.55, w * 0.18), cd = Math.min(0.55, d * 0.3);
      const flapGeo = new T.PlaneGeometry(cw, cd, 8, 8);
      const fp = flapGeo.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const u = (fp.getX(i) + cw / 2) / cw;
        fp.setZ(i, Math.pow(u, 1.6) * 0.16);
      }
      flapGeo.computeVertexNormals();
      const flap = new T.Mesh(flapGeo, rugMat);
      flap.rotation.x = -PI / 2;
      flap.position.set(x + curl * (w / 2 - cw / 2), 0.05, z + (d / 2 - cd / 2));
      flap.rotation.z = ry;
      flap.castShadow = true; flap.receiveShadow = true; parent.add(flap);
      const roll = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, cw, 10, 1, true), rugMat);
      roll.rotation.z = PI / 2; roll.rotation.y = ry;
      roll.position.set(x + curl * (w / 2 - cw / 2), 0.095, z + (d / 2 - cd / 2));
      roll.castShadow = true; parent.add(roll);
    }
  }

  // -------------------------------------------------------------------------
  // Water puddles, spilled paint and wall drips.
  // -------------------------------------------------------------------------
  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1418, transparent: true, opacity: 0.48, roughness: 0.03, metalness: 0.1,
    clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const paintCols = [0xd8b020, 0xb02a22, 0x2a5a9a, 0xd8d8d0, 0x3a8a5a];
  const paintMats = paintCols.map((c) => new T.MeshStandardMaterial({
    color: c, transparent: true, opacity: 0.82, roughness: 0.18, metalness: 0.02,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  const dripTex = canvasTex(256, 256, (ctx, k) => {
    ctx.clearRect(0, 0, k, k);
    for (let i = 0; i < 14; i++) {
      const x = k * (0.12 + dr() * 0.76), w = 2 + dr() * 8, len = k * (0.25 + dr() * 0.7);
      const grd = ctx.createLinearGradient(0, 0, 0, len);
      grd.addColorStop(0, 'rgba(34,30,22,0.55)');
      grd.addColorStop(0.7, 'rgba(40,34,24,0.28)');
      grd.addColorStop(1, 'rgba(40,34,24,0)');
      ctx.fillStyle = grd; ctx.fillRect(x, 0, w, len);
      ctx.beginPath(); ctx.arc(x + w / 2, len * 0.94, w * 0.7, 0, PI * 2); ctx.fillStyle = 'rgba(34,30,22,0.5)'; ctx.fill();
    }
  }, { repeat: false });
  const dripMat = new T.MeshStandardMaterial({ map: dripTex, transparent: true, depthWrite: false, roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const r of B.rooms) {
    const rw = Math.max(0.5, r.x2 - r.x1 - 1.6), rd = Math.max(0.5, r.z2 - r.z1 - 1.6);
    for (let i = 0; i < 2; i++) {
      if (dr() < 0.3) continue;
      const x = r.x1 + 0.8 + dr() * rw, z = r.z1 + 0.8 + dr() * rd;
      const rr = 0.35 + dr() * 0.6;
      const m = new T.Mesh(new T.CircleGeometry(rr, 22), puddleMat);
      m.rotation.x = -PI / 2; m.scale.set(1.25 + dr() * 0.5, 1, 0.7 + dr() * 0.5);
      m.rotation.z = dr() * PI; m.position.set(x, 0.052, z); m.receiveShadow = true; parent.add(m);
    }
    if (dr() < 0.75) {
      const x = r.x1 + 0.9 + dr() * rw, z = r.z1 + 0.9 + dr() * rd;
      const mat = paintMats[Math.floor(dr() * paintMats.length)];
      const m = new T.Mesh(new T.CircleGeometry(0.16 + dr() * 0.26, 16), mat);
      m.rotation.x = -PI / 2; m.scale.set(1.3 + dr() * 0.6, 1, 0.7 + dr() * 0.5); m.position.set(x, 0.056, z); parent.add(m);
      for (let k = 0; k < 3; k++) {
        const sp = new T.Mesh(new T.CircleGeometry(0.03 + dr() * 0.06, 8), mat);
        sp.rotation.x = -PI / 2; sp.position.set(x + (dr() - 0.5) * 0.7, 0.056, z + (dr() - 0.5) * 0.7); parent.add(sp);
      }
    }
  }
  // wall drips below the exposed pipes
  const dripWalls = wallPieces.filter((p) => p.to - p.from > 1.5);
  for (let i = 0; i < Math.min(7, dripWalls.length); i += 2) {
    const p = dripWalls[i];
    const alongX = p.axis === 'x';
    const len = p.to - p.from;
    const side = p.outer ? (p.at < 0 ? 1 : -1) : 1;
    const off = p.t / 2 + 0.014;
    const t = p.from + len * (0.15 + dr() * 0.7);
    const x = alongX ? t : p.at + side * off;
    const z = alongX ? p.at + side * off : t;
    const m = plane(parent, 0.7 + dr() * 0.9, 1.1 + dr() * 1.1, dripMat, x, 1.35 + dr() * 0.5, z, {
      ry: alongX ? (side > 0 ? 0 : PI) : (side > 0 ? PI / 2 : -PI / 2), cast: false, receive: false,
    });
    m.renderOrder = 2;
  }

  // -------------------------------------------------------------------------
  // Ceiling sprinklers / smoke detectors.
  // -------------------------------------------------------------------------
  const sprinklerMat = stdMat('sprinkler', 0x8a8f96, 0.4, 0.7);
  for (const r of B.rooms) {
    const y = look === 'backrooms' ? 3.05 : look === 'freight' ? 5.12 : 4.6;
    const x = (r.x1 + r.x2) / 2 + (dr() - 0.5) * 2;
    const z = (r.z1 + r.z2) / 2 + (dr() - 0.5) * 2;
    cyl(parent, 0.018, 0.018, 0.12, sprinklerMat, x, y - 0.06, z, { seg: 8, cast: false });
    const head = new T.Mesh(new T.ConeGeometry(0.055, 0.06, 8), sprinklerMat);
    head.position.set(x, y - 0.13, z); head.rotation.x = PI; parent.add(head);
  }
}
