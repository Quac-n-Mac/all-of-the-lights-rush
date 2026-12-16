// Prop builders for the featured maps (cars, pillars, containers, trains, stalls, cranes...).
export function makeFeaturedProps(ctx) {
  const { THREE, box, rbox, cyl, sph, addMesh, makeSignTexture, propMat, stdMat } = ctx;
  const { PI } = { PI: Math.PI };
  const M = () => ctx.MAT();
  const TXS = () => ctx.TX();
  const B = () => ctx.B();
  const fm = () => { const b = B(); return b && b.fm; };

  const bodyCache = new Map();
  function carPaint(color) {
    const c = color == null ? 0x7a2f2c : color;
    return propMat('carPaint:' + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.34, metalness: 0.55 }));
  }
  function wheel(g, x, y, z, r = 0.35, w = 0.26) {
    cyl(g, r, r, w, M().rubber, x, y, z, { rz: PI / 2, seg: 16 });
    cyl(g, r * 0.55, r * 0.55, w + 0.02, M().metalLight, x, y, z, { rz: PI / 2, seg: 12 });
  }

  function car(g, f) {
    ctx.sync();
    const w = f.w || 2.05, d = f.d || 4.5, hw = w / 2, hd = d / 2;
    const paint = carPaint(f.color);
    const glass = fm().M.glass, dark = fm().M.plinth;
    // chassis + body
    rbox(g, w - 0.14, 0.46, d - 0.16, 0.12, paint, 0, 0.62, 0);
    rbox(g, w - 0.2, 0.2, d * 0.34, 0.08, paint, 0, 0.9, hd - d * 0.2);
    rbox(g, w - 0.2, 0.18, d * 0.22, 0.08, paint, 0, 0.9, -hd + d * 0.13);
    // cabin
    rbox(g, w - 0.34, 0.58, d * 0.44, 0.14, paint, 0, 1.22, -d * 0.04);
    rbox(g, w - 0.46, 0.42, d * 0.42, 0.08, glass, 0, 1.24, -d * 0.04);
    rbox(g, w - 0.42, 0.07, d * 0.38, 0.03, paint, 0, 1.53, -d * 0.04);
    // bumpers
    box(g, w - 0.08, 0.18, 0.16, dark, 0, 0.46, hd - 0.04);
    box(g, w - 0.08, 0.18, 0.16, dark, 0, 0.46, -hd + 0.04);
    // lights + plates
    for (const sx of [-1, 1]) {
      box(g, 0.34, 0.12, 0.06, fm().M.glowWarm, sx * (hw - 0.36), 0.78, hd - 0.02, { cast: false });
      box(g, 0.3, 0.1, 0.06, fm().M.glowRed, sx * (hw - 0.34), 0.8, -hd + 0.02, { cast: false });
      box(g, 0.05, 0.36, 0.05, dark, sx * (hw - 0.04), 1.2, d * 0.14);
    }
    box(g, 0.5, 0.14, 0.03, fm().M.whiteLine, 0, 0.56, hd + 0.045, { cast: false });
    box(g, 0.5, 0.14, 0.03, fm().M.whiteLine, 0, 0.56, -hd - 0.045, { cast: false });
    // mirrors
    for (const sx of [-1, 1]) box(g, 0.14, 0.09, 0.2, paint, sx * (hw + 0.02), 1.12, d * 0.12);
    // wheels
    wheel(g, -hw + 0.14, 0.35, hd - 0.85, 0.35, 0.24);
    wheel(g, hw - 0.14, 0.35, hd - 0.85, 0.35, 0.24);
    wheel(g, -hw + 0.14, 0.35, -hd + 0.9, 0.35, 0.24);
    wheel(g, hw - 0.14, 0.35, -hd + 0.9, 0.35, 0.24);
  }

  function truck(g, f) {
    ctx.sync();
    const w = f.w || 2.4, d = f.d || 5.4, hw = w / 2, hd = d / 2;
    const paint = carPaint(f.color == null ? 0x8a846e : f.color);
    const cargo = stdMat('truckBox', 0xb9b4a4, 0.62, 0.25);
    const dark = fm().M.plinth, glass = fm().M.glass;
    // cargo box (rear) + cab (front, +z)
    rbox(g, w, 2.2, d - 2.2, 0.06, cargo, 0, 1.7, -d * 0.19);
    for (const sx of [-1, 1]) {
      box(g, 0.04, 1.7, d - 2.5, fm().M.corrTint(0x8f8a7c), sx * (hw + 0.005), 1.72, -d * 0.19);
    }
    box(g, w - 0.2, 2.1, 0.08, fm().M.corrTint(0x8f8a7c), 0, 1.7, -hd + 0.14);
    // cab
    rbox(g, w - 0.16, 1.75, 1.9, 0.12, paint, 0, 1.24, hd - 1.0);
    rbox(g, w - 0.3, 0.62, 0.08, 0.03, glass, 0, 1.72, hd - 0.06);
    for (const sx of [-1, 1]) rbox(g, 0.06, 0.54, 0.9, 0.03, glass, sx * (hw - 0.09), 1.68, hd - 0.95);
    box(g, w - 0.2, 0.24, 0.2, dark, 0, 0.56, hd - 0.04);
    for (const sx of [-1, 1]) box(g, 0.3, 0.16, 0.06, fm().M.glowWarm, sx * (hw - 0.34), 0.86, hd - 0.02, { cast: false });
    // chassis
    box(g, w - 0.5, 0.32, d - 0.6, dark, 0, 0.56, 0);
    // wheels: 2 front, 4 rear
    wheel(g, -hw + 0.16, 0.46, hd - 1.15, 0.46, 0.3);
    wheel(g, hw - 0.16, 0.46, hd - 1.15, 0.46, 0.3);
    for (const dz of [-hd + 1.0, -hd + 1.95]) { wheel(g, -hw + 0.16, 0.46, dz, 0.46, 0.34); wheel(g, hw - 0.16, 0.46, dz, 0.46, 0.34); }
    // exhaust + fuel tank
    cyl(g, 0.07, 0.07, 2.4, M().metalMid, hw - 0.22, 0.52, -0.4, { rx: PI / 2, seg: 8 });
    cyl(g, 0.2, 0.2, 0.9, M().metalMid, -hw + 0.22, 0.56, 0.2, { rx: PI / 2, seg: 12 });
  }

  function container(g, f) {
    ctx.sync();
    const w = f.w || 2.6, d = f.d || 5.6, h = f.h || 2.6;
    const color = f.color == null ? 0x8a4a32 : f.color;
    const mat = fm().M.corrTint(color);
    const rib = stdMat('contRib:' + color, new THREE.Color(color).multiplyScalar(0.72).getHex(), 0.62, 0.45);
    const frame = stdMat('contFrame', 0x2e3338, 0.55, 0.5);
    rbox(g, w - 0.12, h, d - 0.12, 0.04, mat, 0, h / 2, 0);
    // roof + floor frame
    box(g, w, 0.1, d, frame, 0, h + 0.02, 0);
    box(g, w, 0.12, d, frame, 0, 0.06, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.14, h, 0.14, frame, sx * (w / 2 - 0.06), h / 2, sz * (d / 2 - 0.06));
    const alongZ = d >= w;
    const span = alongZ ? d : w;
    const n = Math.max(4, Math.floor(span / 0.42));
    for (let k = 0; k < n; k++) {
      const off = -span / 2 + ((k + 0.5) * span) / n;
      if (alongZ) {
        for (const sx of [-1, 1]) box(g, 0.05, h - 0.34, 0.15, rib, sx * (w / 2 - 0.035), h / 2, off);
      } else {
        for (const sz of [-1, 1]) box(g, 0.15, h - 0.34, 0.05, rib, off, h / 2, sz * (d / 2 - 0.035));
      }
    }
    // door lock bars on the +z end
    for (const sx of [-0.55, 0, 0.55]) {
      cyl(g, 0.025, 0.025, h - 0.5, M().metalLight, sx * (alongZ ? 1 : w / (d || 1)), h / 2, d / 2 - 0.02, { seg: 8, cast: false });
    }
    if (!alongZ) { for (const sx of [-0.55, 0, 0.55]) cyl(g, 0.025, 0.025, h - 0.5, M().metalLight, sx, h / 2, d / 2 + 0.05, { seg: 8, cast: false }); }
  }

  function trainCar(g, f) {
    ctx.sync();
    const w = f.w || 3.0, d = f.d || 9.0;
    const color = f.color == null ? 0x7a3a2a : f.color;
    const paint = carPaint(color);
    const dark = fm().M.plinth, steel = M().metalMid;
    const hl = d / 2;
    // underframe + bogies
    box(g, w - 0.4, 0.34, d - 0.5, dark, 0, 0.95, 0);
    for (const dz of [-hl + 1.4, hl - 1.4]) {
      box(g, w - 0.9, 0.42, 2.2, dark, 0, 0.62, dz);
      for (const dx of [-w / 2 + 0.34, w / 2 - 0.34]) for (const oz of [-0.62, 0.62]) wheel(g, dx, 0.42, dz + oz, 0.42, 0.24);
    }
    // body + curved roof
    rbox(g, w - 0.24, 2.5, d - 0.3, 0.12, paint, 0, 2.45, 0);
    rbox(g, w - 0.6, 0.34, d - 0.7, 0.16, stdMat('trainRoof', 0x3a4046, 0.6, 0.4), 0, 3.82, 0);
    // ribs
    const n = Math.max(4, Math.floor(d / 1.3));
    for (let k = 0; k < n; k++) {
      const z = -hl + 0.9 + (k * (d - 1.8)) / Math.max(1, n - 1);
      for (const sx of [-1, 1]) box(g, 0.05, 2.0, 0.1, stdMat('trainRib:' + color, new THREE.Color(color).multiplyScalar(0.7).getHex(), 0.6, 0.4), sx * (w / 2 - 0.09), 2.45, z);
    }
    // livery stripe + number band
    for (const sx of [-1, 1]) {
      box(g, 0.03, 0.22, d - 0.7, fm().M.trimYellow, sx * (w / 2 - 0.07), 3.2, 0, { cast: false });
    }
    // doors at both ends
    for (const sz of [-1, 1]) {
      box(g, 0.95, 1.9, 0.08, stdMat('trainDoor', 0x2c3338, 0.55, 0.45), 0, 2.35, sz * (hl - 0.12));
      box(g, 1.08, 0.1, 0.1, steel, 0, 3.34, sz * (hl - 0.13));
      box(g, 0.3, 0.16, 0.06, fm().M.glowRed, w / 2 - 0.6, 1.25, sz * (hl - 0.12), { cast: false });
      // buffers / coupler
      box(g, 0.34, 0.24, 0.5, dark, 0, 1.02, sz * (hl + 0.08));
      for (const sx of [-0.8, 0.8]) cyl(g, 0.12, 0.12, 0.3, steel, sx, 0.95, sz * (hl + 0.14), { rx: PI / 2, seg: 10 });
    }
    // roof vents
    for (const z of [-hl * 0.5, 0, hl * 0.5]) box(g, 0.9, 0.14, 0.7, dark, 0, 4.04, z, { cast: false });
  }

  function parkPillar(g, f) {
    ctx.sync();
    const w = f.w || 1.1, d = f.d || 1.1;
    const conc = stdMat('pillarConc', 0x8d9297, 0.84, 0.08, { map: fm().T.wallConc, bumpMap: fm().T.wallConc, bumpScale: 0.035 });
    rbox(g, w * 0.84, 3.9, d * 0.84, 0.04, conc, 0, 1.95, 0);
    // hazard-painted base
    box(g, w + 0.02, 0.95, d + 0.02, fm().M.hazard, 0, 0.55, 0);
    box(g, w + 0.08, 0.12, d + 0.08, fm().M.plinth, 0, 0.06, 0);
    for (const s of [-1, 1]) {
      box(g, w + 0.12, 0.2, 0.1, fm().M.concrete, 0, 3.95, s * (d * 0.42));
      box(g, 0.1, 0.2, d + 0.12, fm().M.concrete, s * (w * 0.42), 3.95, 0);
    }
    // bay marker plates on both z faces
    const label = f.label || 'P1';
    const tex = makeSignTexture(label, 'LEVEL P1', '#ffcf5a', { w: 256, h: 140, dark: '#14181c', align: 'center' });
    const m = propMat('baySign:' + label, () => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.6 }));
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.34), m);
      p.position.set(0, 2.75, s * (d * 0.42 + 0.035)); if (s < 0) p.rotation.y = PI;
      g.add(p);
    }
  }

  function concretePillar(g, f) {
    ctx.sync();
    const w = f.w || 0.9, d = f.d || 0.9;
    const conc = stdMat('pillarConc', 0x8d9297, 0.84, 0.08, { map: fm().T.wallConc, bumpMap: fm().T.wallConc, bumpScale: 0.035 });
    rbox(g, w * 0.86, 3.9, d * 0.86, 0.05, conc, 0, 1.95, 0);
    box(g, w + 0.14, 0.22, d + 0.14, fm().M.concrete, 0, 0.11, 0);
    box(g, w + 0.2, 0.2, d + 0.2, conc, 0, 3.85, 0);
    box(g, w + 0.03, 0.3, d + 0.03, fm().M.hazard, 0, 0.5, 0, { cast: false });
  }

  function barrier(g, f) {
    ctx.sync();
    const w = f.w || 2.0, d = f.d || 0.55;
    const conc = stdMat('barrierConc', 0x9a9c9a, 0.86, 0.04, { map: fm().T.wallConc });
    box(g, w, 0.42, d, conc, 0, 0.21, 0);
    box(g, w, 0.5, d * 0.6, conc, 0, 0.68, 0);
    box(g, w, 0.26, d * 0.38, conc, 0, 1.04, 0);
    const stripeW = w / 5;
    const s1 = propMat('barrierOrange', () => new THREE.MeshStandardMaterial({ color: 0xd8682a, roughness: 0.6, metalness: 0.1 }));
    const s2 = propMat('barrierWhite', () => new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.6, metalness: 0.1 }));
    for (let i = 0; i < 5; i++) {
      const x = -w / 2 + stripeW * (i + 0.5);
      for (const sz of [-1, 1]) box(g, stripeW - 0.04, 0.36, 0.04, i % 2 ? s1 : s2, x, 0.7, sz * (d * 0.3 + 0.02), { cast: false });
    }
    for (const sx of [-1, 1]) box(g, 0.16, 0.1, 0.05, fm().M.glowAmber || fm().M.glowWarm, sx * (w / 2 - 0.14), 1.12, d * 0.2, { cast: false });
  }

  function cone(g) {
    ctx.sync();
    const orange = propMat('coneOrange', () => new THREE.MeshStandardMaterial({ color: 0xe0641e, roughness: 0.58, metalness: 0.05 }));
    const white = propMat('coneWhite', () => new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.5, metalness: 0.05 }));
    box(g, 0.42, 0.05, 0.42, orange, 0, 0.025, 0);
    cyl(g, 0.045, 0.21, 0.62, orange, 0, 0.35, 0, { seg: 12 });
    cyl(g, 0.105, 0.14, 0.13, white, 0, 0.43, 0, { seg: 12 });
  }

  function dumpster(g, f) {
    ctx.sync();
    const w = f.w || 2.2, d = f.d || 1.25;
    const green = stdMat('dumpsterGreen', 0x2f5a3a, 0.62, 0.35);
    const lid = stdMat('dumpsterLid', 0x1c2620, 0.56, 0.4);
    rbox(g, w, 1.05, d, 0.06, green, 0, 0.74, 0);
    box(g, w + 0.08, 0.12, d + 0.08, M().metalDark, 0, 0.2, 0);
    // lid halves
    for (const sz of [-1, 1]) {
      const l = box(g, w * 0.97, 0.07, d * 0.52, lid, 0, 1.4, sz * d * 0.24);
      l.rotation.x = sz * 0.22;
    }
    // side ribs
    for (const sx of [-1, 1]) for (const oz of [-d * 0.28, 0, d * 0.28]) box(g, 0.07, 0.85, 0.12, green, sx * (w / 2 + 0.01), 0.76, oz);
    // wheels
    for (const sx of [-1, 1]) for (const oz of [-d * 0.3, d * 0.3]) wheel(g, sx * (w / 2 - 0.18), 0.13, oz, 0.13, 0.1);
    // front label
    const tex = makeSignTexture('WASTE', 'CITY SANITATION // KEEP LID CLOSED', '#d8c46a', { w: 512, h: 160, dark: '#12200f' });
    const m = propMat('dumpLabel', () => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.6, 0.34), m);
      p.position.set(0, 0.84, s * (d / 2 + 0.035)); if (s < 0) p.rotation.y = PI;
      g.add(p);
    }
  }

  function curtain(g, f) {
    ctx.sync();
    const w = f.w || 5.0;
    const rail = M().metalDark, steel = M().metalMid;
    box(g, w + 0.3, 0.18, 0.34, rail, 0, 2.86, 0);
    for (const sx of [-1, 1]) {
      box(g, 0.14, 2.9, 0.2, steel, sx * (w / 2 + 0.1), 1.45, 0);
      box(g, 0.26, 0.08, 0.34, rail, sx * (w / 2 + 0.1), 0.04, 0);
    }
    const stripMat = propMat('curtainStrip', () => new THREE.MeshStandardMaterial({ color: 0xcfe4ea, roughness: 0.2, metalness: 0.05, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }));
    const stripMat2 = propMat('curtainStrip2', () => new THREE.MeshStandardMaterial({ color: 0xa9cbd4, roughness: 0.24, metalness: 0.05, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }));
    const n = Math.max(6, Math.round(w / 0.36));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / n;
      const h = 2.7 - (i % 3) * 0.025;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w / n - 0.025, h, 0.026), i % 2 ? stripMat : stripMat2);
      strip.position.set(x, 1.4 + (i % 2) * 0.02, (i % 2 ? 0.025 : -0.025));
      strip.userData.noMerge = true;
      g.add(strip);
    }
  }

  function forklift(g, f) {
    ctx.sync();
    const w = f.w || 1.3, d = f.d || 2.1, hw = w / 2, hd = d / 2;
    const yellow = stdMat('forkYellow', 0xd8a02c, 0.52, 0.35);
    const dark = fm().M.plinth, steel = M().metalMid;
    // chassis + counterweight
    rbox(g, w * 0.94, 0.86, d * 0.6, 0.08, yellow, 0, 0.78, -d * 0.1);
    rbox(g, w * 0.84, 1.0, d * 0.24, 0.08, stdMat('forkCw', 0x4a4e54, 0.6, 0.4), 0, 0.86, -hd + 0.28);
    // mast
    for (const sx of [-1, 1]) box(g, 0.1, 2.6, 0.12, dark, sx * (hw - 0.16), 1.62, hd - 0.2);
    for (const y of [0.6, 1.3, 2.0, 2.86]) box(g, w - 0.3, 0.09, 0.1, dark, 0, y, hd - 0.2);
    box(g, w - 0.36, 0.14, 0.12, steel, 0, 0.52, hd - 0.12);
    // forks
    for (const sx of [-1, 1]) {
      box(g, 0.14, 0.07, 1.05, steel, sx * (hw - 0.28), 0.24, hd + 0.42);
      box(g, 0.14, 0.55, 0.07, steel, sx * (hw - 0.28), 0.52, hd - 0.06);
    }
    // overhead guard
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.07, 1.55, 0.07, dark, sx * (hw - 0.16), 1.95, -d * 0.1 + sz * d * 0.24);
    box(g, w - 0.24, 0.06, d * 0.5, dark, 0, 2.74, -d * 0.1);
    // seat + wheel
    rbox(g, w * 0.5, 0.16, 0.5, 0.05, M().plasticDark, 0, 1.24, -d * 0.14);
    box(g, w * 0.48, 0.5, 0.12, M().plasticDark, 0, 1.5, -d * 0.24);
    cyl(g, 0.04, 0.04, 0.5, dark, 0, 1.42, hd - 0.48, { rx: 0.9, seg: 8 });
    cyl(g, 0.16, 0.16, 0.05, dark, 0, 1.62, hd - 0.34, { rx: 0.9, seg: 12 });
    // beacon + wheels
    cyl(g, 0.07, 0.07, 0.14, fm().M.glowAmber || fm().M.glowWarm, -hw + 0.26, 2.86, -d * 0.1, { seg: 10, cast: false });
    for (const sx of [-1, 1]) { wheel(g, sx * (hw - 0.1), 0.33, hd - 0.62, 0.33, 0.22); wheel(g, sx * (hw - 0.1), 0.3, -hd + 0.45, 0.3, 0.22); }
  }

  function kiosk(g, f) {
    ctx.sync();
    const w = f.w || 2.4, d = f.d || 1.5;
    const body = stdMat('kioskBody', 0x23303b, 0.55, 0.35);
    const wood = M().woodLight;
    rbox(g, w * 0.94, 1.0, d * 0.82, 0.05, body, 0, 0.52, 0);
    box(g, w + 0.14, 0.09, d + 0.12, wood, 0, 1.06, 0);
    box(g, w * 0.9, 0.1, d * 0.7, stdMat('kioskBase', 0x15191d, 0.6, 0.3), 0, 0.05, 0);
    // posts + roof
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.08, 2.2, 0.08, fm().M.dark, sx * (w / 2 - 0.08), 2.16, sz * (d / 2 - 0.08));
    rbox(g, w + 0.36, 0.14, d + 0.34, 0.05, stdMat('kioskRoof', 0x1a2026, 0.5, 0.4), 0, 3.3, 0);
    // lightbox sign
    const title = f.title || 'MALL DIRECTORY';
    const tex = makeSignTexture(title, 'LEVEL M // YOU ARE HERE', '#ffb347', { w: 512, h: 128, dark: '#11161b' });
    const sm = propMat('kioskSign', () => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5 }));
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.86, 0.55), sm);
      p.position.set(0, 2.92, s * (d / 2 + 0.07)); if (s < 0) p.rotation.y = PI;
      g.add(p);
    }
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.6, 0.34), fm().M.glowCyan || fm().M.glowCool);
    glow.position.set(0, 1.78, d / 2 - 0.06); glow.userData.noMerge = true; g.add(glow);
  }

  function booth(g, f) {
    ctx.sync();
    const w = f.w || 1.9, d = f.d || 1.9;
    const blue = stdMat('boothBlue', 0x2c4054, 0.55, 0.35);
    const steel = M().metalMid;
    // lower walls
    for (const [dx, dz, ww, dd] of [[0, -d / 2 + 0.05, w, 0.1], [0, d / 2 - 0.05, w, 0.1], [-w / 2 + 0.05, 0, 0.1, d], [w / 2 - 0.05, 0, 0.1, d]]) {
      box(g, ww, 1.05, dd, blue, dx, 0.56, dz);
    }
    // corner posts + glass
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.1, 2.6, 0.1, steel, sx * (w / 2 - 0.05), 1.3, sz * (d / 2 - 0.05));
    const glass = propMat('boothGlass', () => new THREE.MeshStandardMaterial({ color: 0x9fd0e0, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false }));
    for (const [dx, dz, ww, dd] of [[0, -d / 2 + 0.05, w - 0.2, 0.03], [-w / 2 + 0.05, 0, 0.03, d - 0.2], [w / 2 - 0.05, 0, 0.03, d - 0.2]]) {
      const gm = new THREE.Mesh(new THREE.BoxGeometry(ww, 1.2, dd), glass); gm.position.set(dx, 1.75, dz); gm.userData.noMerge = true; g.add(gm);
    }
    rbox(g, w + 0.3, 0.16, d + 0.3, 0.05, fm().M.dark, 0, 2.68, 0);
    box(g, w - 0.6, 0.07, 0.2, fm().M.glowCool, 0, 2.58, 0, { cast: false });
    // desk + radio inside
    box(g, w * 0.72, 0.07, d * 0.35, M().woodDark, 0, 1.06, d * 0.16);
    box(g, w * 0.64, 0.72, d * 0.28, blue, 0, 0.68, d * 0.16);
    const tex = makeSignTexture('SECURITY', 'MALL PARKING // NIGHT SHIFT', '#ffcf5a', { w: 512, h: 130, dark: '#10151a' });
    const sm = propMat('boothSign', () => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.5 }));
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.82, 0.36), sm); p.position.set(0, 2.46, d / 2 + 0.04); g.add(p);
  }

  function payStation(g) {
    ctx.sync();
    const body = stdMat('payBody', 0x2a3a48, 0.5, 0.45);
    box(g, 0.5, 1.5, 0.36, body, 0, 0.78, 0);
    box(g, 0.6, 0.1, 0.46, fm().M.plinth, 0, 0.05, 0);
    rbox(g, 0.62, 0.22, 0.5, 0.05, body, 0, 1.62, 0);
    box(g, 0.4, 0.3, 0.04, fm().M.glowCool, 0, 1.15, 0.19, { cast: false });
    box(g, 0.3, 0.06, 0.05, fm().M.glowGreen, 0, 0.78, 0.19, { cast: false });
    const tex = makeSignTexture('PAY', 'INSERT TICKET', '#ffcf5a', { w: 256, h: 96, dark: '#141b22', align: 'center' });
    const sm = propMat('paySign', () => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 }));
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.17), sm); p.position.set(0, 1.47, 0.19); g.add(p);
  }

  function shutter(g, f) {
    ctx.sync();
    const w = f.w || 4.4;
    const slat = stdMat('shutterSlat', 0x737b83, 0.46, 0.6, { map: TXS().steel });
    const frame = fm().M.dark;
    let y = 0.16;
    let i = 0;
    while (y < 3.05) {
      box(g, w, 0.17, 0.12, slat, 0, y + 0.085, i % 2 ? 0.025 : -0.025, { cast: false });
      y += 0.18; i++;
    }
    for (const sx of [-1, 1]) box(g, 0.2, 3.1, 0.3, frame, sx * (w / 2 + 0.1), 1.55, 0);
    box(g, w + 0.5, 0.34, 0.38, frame, 0, 3.2, 0);
    box(g, 0.2, 0.1, 0.06, fm().M.glowRed, w / 2 - 0.4, 3.2, 0.21, { cast: false });
    box(g, 0.2, 0.1, 0.06, fm().M.glowGreen, w / 2 - 0.7, 3.2, 0.21, { cast: false });
  }

  function trashCan(g) {
    ctx.sync();
    cyl(g, 0.29, 0.24, 0.78, M().metalMid, 0, 0.42, 0, { seg: 14 });
    cyl(g, 0.31, 0.31, 0.07, M().metalDark, 0, 0.84, 0, { seg: 14 });
    cyl(g, 0.2, 0.2, 0.03, M().blackMetal, 0, 0.86, 0, { seg: 12, cast: false });
  }

  function palletStack(g, f) {
    ctx.sync();
    const w = f.w || 1.7, d = f.d || 1.6;
    const wood = M().woodLight, woodDark = M().woodDark;
    for (let lvl = 0; lvl < 2; lvl++) {
      const y = 0.08 + lvl * 0.22;
      for (const oz of [-d * 0.38, 0, d * 0.38]) box(g, w * 0.92, 0.09, 0.14, woodDark, 0, y, oz);
      for (let k = 0; k < 4; k++) box(g, w * 0.94, 0.035, 0.18, wood, 0, y + 0.075, -d * 0.38 + k * d * 0.253);
    }
    const wrap = stdMat('wrapGrey', 0xcfd6d8, 0.4, 0.15);
    rbox(g, w * 0.82, 0.9, d * 0.78, 0.04, wrap, 0, 0.98, 0);
    rbox(g, w * 0.66, 0.42, d * 0.6, 0.04, stdMat('wrapBlue', 0x9ab4c8, 0.45, 0.12), 0, 1.62, 0);
    for (const sx of [-1, 1]) box(g, 0.03, 0.86, d * 0.7, M().metalLight, sx * (w * 0.415), 0.98, 0, { cast: false });
  }

  function crane(g, f) {
    ctx.sync();
    const w = f.w || 2.4, d = f.d || 2.4;
    const H = f.h || 8.0;
    const yellow = stdMat('craneYellow', 0xd89a2c, 0.5, 0.4);
    const dark = fm().M.dark, steel = M().metalMid;
    // base
    rbox(g, w + 0.6, 0.6, d + 0.6, 0.06, fm().M.concrete, 0, 0.3, 0);
    box(g, w + 0.2, 0.2, d + 0.2, fm().M.hazard, 0, 0.7, 0, { cast: false });
    const lx = w / 2 - 0.2, lz = d / 2 - 0.2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.15, H, 0.15, yellow, sx * lx, 0.8 + H / 2, sz * lz);
    for (let y = 2.0; y <= 0.8 + H; y += 2.0) {
      box(g, w - 0.3, 0.1, 0.1, yellow, 0, y, lz, { cast: false });
      box(g, w - 0.3, 0.1, 0.1, yellow, 0, y, -lz, { cast: false });
      box(g, 0.1, 0.1, d - 0.3, yellow, lx, y, 0, { cast: false });
      box(g, 0.1, 0.1, d - 0.3, yellow, -lx, y, 0, { cast: false });
    }
    for (let k = 0; k < 3; k++) {
      const y = 2.0 + k * 2.0;
      for (const sx of [-1, 1]) {
        const br = box(g, 0.08, 0.08, 2.6, yellow, sx * lx, y - 0.1, 0, { cast: false });
        br.rotation.x = 0.9;
      }
    }
    // slewing platform + cab
    box(g, w + 0.2, 0.22, d + 0.2, dark, 0, 0.9 + H, 0);
    rbox(g, 1.5, 1.3, 1.4, 0.08, yellow, 0, 1.65 + H, 0.3);
    rbox(g, 1.2, 0.66, 0.08, 0.03, fm().M.glass, 0, 1.72 + H, 1.0);
    // jib + counter-jib
    box(g, 8.2, 0.22, 0.3, yellow, 3.2, H + 1.7, 0.4);
    box(g, 2.4, 0.24, 0.42, yellow, -1.6, H + 1.7, 0.4);
    box(g, 1.1, 0.95, 0.8, fm().M.concrete, -2.3, H + 1.25, 0.4);
    // ties
    const mastTop = H + 3.3;
    box(g, 0.1, 3.0, 0.1, yellow, 0, H + 2.1, 0);
    const tie1 = box(g, 0.05, 0.05, 5.6, dark, 3.4, mastTop - 0.9, 0.35, { cast: false }); tie1.rotation.x = 0.0; tie1.rotation.z = 1.24;
    const tie2 = box(g, 0.05, 0.05, 3.4, dark, -1.2, mastTop - 0.8, 0.35, { cast: false }); tie2.rotation.z = -1.0;
    // trolley + cable + hook
    box(g, 0.7, 0.24, 0.6, dark, 5.9, H + 1.52, 0.4);
    const drop = H + 1.4 - 3.2;
    box(g, 0.035, drop, 0.035, dark, 5.9, 3.2 + drop / 2, 0.4, { cast: false });
    box(g, 0.34, 0.3, 0.28, yellow, 5.9, 3.14, 0.4);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.055, 6, 12, PI * 1.5), steel);
    hook.position.set(5.9, 2.78, 0.4); hook.rotation.y = PI / 2; g.add(hook);
    cyl(g, 0.1, 0.1, 0.16, fm().M.glowRed, 5.9, H + 1.95, 0.4, { seg: 8, cast: false });
  }

  function scaffold(g, f) {
    ctx.sync();
    const w = f.w || 2.4, d = f.d || 1.2, H = f.h || 3.4;
    const steel = stdMat('scaffSteel', 0x8a8f96, 0.45, 0.75);
    const wood = M().woodLight;
    const hx = w / 2 - 0.08, hz = d / 2 - 0.08;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(g, 0.08, H, 0.08, steel, sx * hx, H / 2, sz * hz);
      box(g, 0.22, 0.06, 0.22, steel, sx * hx, 0.03, sz * hz);
    }
    for (const y of [H * 0.52, H * 0.95]) {
      box(g, w, 0.07, d, wood, 0, y, 0, { cast: true });
      for (const sx of [-1, 1]) box(g, 0.05, 0.05, d, steel, sx * hx, y + 0.95, 0);
      for (const sx of [-1, 1]) box(g, 0.05, 0.05, d, steel, sx * hx, y + 0.5, 0);
    }
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
      const br = box(g, 0.045, H * 1.05, 0.045, steel, 0, H * 0.5, sz * hz, { cast: false });
      br.rotation.z = sx * 0.72;
    }
  }

  function marketStall(g, f) {
    ctx.sync();
    const w = f.w || 2.0, d = f.d || 1.5;
    const color = f.color == null ? 0xb84a32 : f.color;
    const cMat = stdMat('stallFab:' + color, color, 0.72, 0.08);
    const cream = stdMat('stallCream', 0xe2d4b4, 0.76, 0.05);
    const wood = M().woodDark, woodLight = M().woodLight;
    // counter
    rbox(g, w * 0.9, 0.86, d * 0.66, 0.05, wood, 0, 0.48, 0);
    box(g, w, 0.08, d * 0.78, woodLight, 0, 0.96, 0);
    for (let i = 0; i < 3; i++) box(g, w * 0.78, 0.15, 0.04, i % 2 ? cMat : cream, 0, 0.25 + i * 0.2, d * 0.33 + 0.02, { cast: false });
    // posts
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.075, 2.5, 0.075, wood, sx * (w / 2 - 0.04), 1.25, sz * (d / 2 - 0.04));
    // striped awning (sloped)
    const n = Math.max(4, Math.round(w / 0.36));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + ((i + 0.5) * (w + 0.4)) / n;
      const awn = box(g, (w + 0.4) / n - 0.02, 0.055, d + 0.3, i % 2 ? cMat : cream, x, 2.58, 0.06, { cast: true });
      awn.rotation.x = 0.16;
    }
    // front valance
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + ((i + 0.5) * (w + 0.4)) / n;
      box(g, (w + 0.4) / n - 0.02, 0.28, 0.04, i % 2 ? cMat : cream, x, 2.34, d / 2 + 0.18, { cast: false });
    }
    // goods on the counter
    const goodsCols = [0xc85a32, 0xd8b04a, 0x7a9c4a, 0x9a5a8a, 0x4a8a9a, 0xe0d2b0];
    for (let i = 0; i < 4; i++) {
      const gx = -w * 0.34 + i * (w * 0.226);
      const gc = stdMat('goods:' + goodsCols[(i + Math.round(color % 7)) % goodsCols.length], goodsCols[(i + Math.round(color % 7)) % goodsCols.length], 0.7, 0.05);
      rbox(g, 0.28, 0.18 + (i % 2) * 0.08, 0.3, 0.04, gc, gx, 1.1 + (i % 2) * 0.04, 0.02);
    }
    // hanging lantern
    const lanternMat = fm().M.lanternOrange;
    box(g, 0.02, 0.22, 0.02, wood, w * 0.28, 2.16, d / 2 + 0.02, { cast: false });
    const l = sph(g, 0.11, lanternMat, w * 0.28, 2.02, d / 2 + 0.02, { seg: 10, cast: false, receive: false });
    l.scale.set(1, 1.2, 1);
  }

  function mannequin(g, f) {
    ctx.sync();
    const w = f.w || 1.2, d = f.d || 0.7;
    const base = fm().M.plinth;
    const white = stdMat('mannWhite', 0xdedad0, 0.55, 0.08);
    const cols = [stdMat('mannBlue', 0x2f5a8a, 0.8, 0.02), stdMat('mannRed', 0x9a3a32, 0.8, 0.02), stdMat('mannTan', 0xb89a6a, 0.8, 0.02)];
    rbox(g, w, 0.1, d * 0.8, 0.04, base, 0, 0.05, 0);
    for (let i = 0; i < 2; i++) {
      const x = w * (i ? 0.24 : -0.24), cloth = cols[i % 3];
      for (const sx of [-1, 1]) box(g, 0.11, 0.9, 0.13, white, x + sx * 0.08, 0.56, 0);
      rbox(g, 0.38, 0.62, 0.24, 0.08, cloth, x, 1.34, 0);
      for (const sx of [-1, 1]) {
        const arm = box(g, 0.09, 0.62, 0.11, cloth, x + sx * 0.25, 1.34, 0);
        arm.rotation.z = sx * 0.08;
      }
      box(g, 0.08, 0.14, 0.08, white, x, 1.7, 0);
      sph(g, 0.14, white, x, 1.9, 0, { seg: 12 });
    }
  }

  return {
    car, truck, container, trainCar, parkPillar, concretePillar, barrier, cone, dumpster, curtain, forklift,
    kiosk, booth, payStation, shutter, trashCan, palletStack, crane, scaffold, marketStall, mannequin,
  };
}
