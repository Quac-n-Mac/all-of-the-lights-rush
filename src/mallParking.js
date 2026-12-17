// Bespoke scene builder for GM MALLPARKING (src/maps/gmmallparking.js).
// Draws the imported gm_mallparking model (public/models/mallparking.glb, recentred so the main
// mall floor sits at y = 0) as a lit Source-engine mall at night: deep-blue night sky and fog,
// a flat cool ambient/hemisphere fill so corridors stay readable, and warm/cool fluorescent
// fixture pools taken from the real lamp meshes in the GLB (emissive boosted + downward SpotLight
// pool + soft glow sprite, a few of them flickering). The studio IBL probe is muted for this
// interior (root.userData.envIntensity -> env.js) so the fixture pools shape the scene.
// Collision, lockers, signs and POIs come from the map def and the shared env builders.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { configureSunShadow, gmodMaterial, requestShadowBake } from './gmodLook.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function glowTexture() {
  const N = 128;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.26)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Lamp / light-panel materials present in the merged gm_mallparking GLB.
const FIXTURE_RE = /ceilingtilea_light|ceiling_fluorescent|prison_lamp001a|cagebulb01|storefrontlight1/i;
const GLASS_RE = /glass|storefront|window/i;
const METAL_RE = /metal|plate|escalator|chiller|warehouse.?door/i;

function fixtureKind(name) {
  if (/ceilingtilea_light|ceiling_fluorescent/i.test(name)) return { kind: 'panel', color: 0xd6e4ff, glow: 0xbcd2ff, intensity: 54, emissive: 2.6 };
  if (/storefrontlight1/i.test(name)) return { kind: 'store', color: 0xfff0cf, glow: 0xffe6b8, intensity: 44, emissive: 2.3 };
  if (/cagebulb01/i.test(name)) return { kind: 'cage', color: 0xffd9a0, glow: 0xffcf8a, intensity: 46, emissive: 2.8 };
  return { kind: 'lamp', color: 0xffe4b8, glow: 0xffd8a0, intensity: 62, emissive: 2.7 };
}

export function buildMallParking(root, anim, scene, map, lights) {
  // Interior garage: the studio IBL probe must barely tint the concrete (env.js applies this
  // after gmodScene), so the fluorescent pools and the flat ambient fill shape the scene.
  root.userData.envIntensity = 0.2;
  const mall = map.mall || {};
  const scale = Number.isFinite(mall.scale) && mall.scale > 0 ? mall.scale : 1;
  const S = map.size || 384;
  const H = S / 2;
  const addLight = (l) => { scene.add(l); lights.push(l); return l; };
  const glowTex = glowTexture();

  // ---- Sky dome: overcast night over the mall and parking deck ----
  {
    const R = H * 2 + 12; // stays inside the camera far plane
    const geo = new THREE.SphereGeometry(R, 24, 14);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cHorizon = new THREE.Color(0x1b2534), cMid = new THREE.Color(0x0d141f), cTop = new THREE.Color(0x05080e);
    const cGlow = new THREE.Color(0x2b2116); // faint sodium light pollution low on the horizon
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const ny = Math.max(0, Math.min(1, pos.getY(i) / R));
      if (ny < 0.24) tmp.copy(cHorizon).lerp(cMid, ny / 0.24);
      else tmp.copy(cMid).lerp(cTop, (ny - 0.24) / 0.76);
      const glowK = Math.max(0, 1 - ny / 0.2) * 0.4;
      tmp.lerp(cGlow, glowK);
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    sky.frustumCulled = false; sky.renderOrder = -10;
    root.add(sky);

    // Very faint moon behind thin cloud.
    const moon = new THREE.Mesh(new THREE.CircleGeometry(2.4 * scale, 28), new THREE.MeshBasicMaterial({ color: 0x9fb0c8, fog: false, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
    moon.position.set(-H * 1.05, H * 0.9, -H * 0.8); moon.lookAt(0, 4, 0);
    root.add(moon);
  }

  // ---- Fog + background: dark interior haze ----
  // Fog scales with the arena: the 384 m mall needs a longer range than the old 144 m one.
  const fogFar = Math.max(140, S * 0.8);
  scene.background = new THREE.Color(0x0a0d12);
  scene.fog = new THREE.Fog(0x0d121a, fogFar * 0.16, fogFar);

  // ---- Ambient fill: Source-style flat interior light (cool ceiling bounce, dark floor bounce) + moon ----
  // The original gm_mallparking is a lit mall (white plaster, fluorescent ceiling bays), not a black void:
  // keep a readable base level so corridors between the fixture pools never go pitch black.
  addLight(new THREE.HemisphereLight(0x7b90ad, 0x14171d, 0.62));
  addLight(new THREE.AmbientLight(0x44546d, 0.36));
  const moonLight = addLight(new THREE.DirectionalLight(0x9fb6d4, 0.2));
  moonLight.position.set(-H * 0.6, Math.max(70, H * 0.36), -H * 0.45);
  // GMOD LOOK: real moon shadows so the garage roof blocks the sky light; the interior is
  // then shaped only by ambient fill + the fluorescent fixture pools (baked once per map).
  // Shadow ortho half-extent = arena half + margin (H already includes the map scale).
  const moonHalf = H + 12;
  configureSunShadow(moonLight, moonHalf, { mapSize: 2048, far: moonHalf * 2.5 + 140, normalBias: 0.06 });
  addLight(moonLight.target);

  const flickers = [];

  // ---- The imported mall model ----
  const modelUrl = new URL('./' + (mall.model || 'models/mallparking.glb'), document.baseURI).href;
  const loader = new GLTFLoader();
  loader.load(modelUrl, (gltf) => {
    if (!root.parent) return; // map was switched before the GLB finished loading
    const model = gltf.scene;
    model.name = 'mallparking-model';
    // The GLB is already recentred (main floor at y = 0, x/z centred on the arena).
    // mp-scale-collision may raise the scale; apply it here so lamps and collision stay in sync.
    model.scale.setScalar(scale);
    if (Array.isArray(mall.position)) model.position.set(mall.position[0] || 0, mall.position[1] || 0, mall.position[2] || 0);
    else model.position.set(0, 0, 0);
    model.updateMatrixWorld(true);

    // ---- Material audit fixes (placeholder / dev materials in the rip) ----
    // props/generic ships as default_gray.jpg and dev/dev_measurecolorscale01 is a Hammer dev grid.
    // Swap both onto real Source materials that are already in this GLB so no surface renders gray/dev.
    const matByName = new Map();
    model.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m && m.name && !matByName.has(m.name)) matByName.set(m.name, m);
    });
    const MATERIAL_REMAP = {
      'props/generic': 'props/metalpanel013b',
      'dev/dev_measurecolorscale01': 'concrete/concretewall008a',
    };
    let remapped = 0;
    model.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const swap = MATERIAL_REMAP[o.material.name] && matByName.get(MATERIAL_REMAP[o.material.name]);
      if (swap) { o.material = swap; remapped++; }
    });
    root.userData.mallRemappedMaterials = remapped;

    const fixtureClusters = [];
    const v = new THREE.Vector3();
    const clusterRad = 1.6 * scale;
    // World-space fixture bounds at the final scale (from the collision bounds: y -9.0..12.3 m at 1.75x).
    // Stray geometry outside the model footprint is ignored BEFORE clustering.
    const bnd = mall.bounds || {};
    const limX = (Number.isFinite(bnd.maxX) ? bnd.maxX : H) + 2;
    const limZ = (Number.isFinite(bnd.maxZ) ? bnd.maxZ : H) + 2;
    const FIX_LO = (Number.isFinite(bnd.minY) ? bnd.minY : -9) - 1;
    const FIX_HI = (Number.isFinite(bnd.maxY) ? bnd.maxY : 15.5) + 1;
    model.traverse((o) => {
      if (!o.isMesh) return;
      // GMOD LOOK: the model casts/receives the moon shadow (baked once) and receives the
      // fixture lights; casts are enabled so the garage roof blocks the sky light. Glass and
      // transparent decals do not cast solid shadows.
      let cast = true;
      o.receiveShadow = true;
      o.frustumCulled = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      let fixture = null;
      for (const m of mats) {
        if (!m) continue;
        const name = m.name || '';
        const isLightMat = FIXTURE_RE.test(name);
        // Shared GMOD LOOK material pass: matte concrete/plaster/wood, weak specular,
        // no studio chrome, reflections only on glass/water/metal.
        gmodMaterial(m);
        if (m.map) m.map.anisotropy = 4;
        if (m.userData && m.userData.gmodClass === 'glass') {
          // Dark garage: glass should not mirror the neutral studio probe at full strength.
          m.envMapIntensity = Math.min(m.envMapIntensity || 1, 1.3);
        }
        if (m.transparent) cast = false;
        if (isLightMat) {
          fixture = fixtureKind(name);
          m.emissiveIntensity = Math.max(m.emissiveIntensity || 1, fixture.emissive);
          if (fixture.kind === 'panel' || fixture.kind === 'store') m.toneMapped = true;
          m.needsUpdate = true;
        }
      }
      o.castShadow = cast;
      if (!fixture) return;
      const pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
      if (!pos || !pos.count) return;
      // Cluster this light material's vertices (in world space, after the map scale) to find
      // the real lamp positions in the map. Vertical distance has full weight so lamps on
      // different decks (6.5 m apart) never merge into one cluster.
      // GLTFLoader turns EXT_mesh_gpu_instancing into InstancedMesh: every lamp copy has its
      // own matrix, so sample per instance (matrixWorld * instanceMatrix) instead of piling
      // all copies at the origin.
      const isInst = !!o.isInstancedMesh;
      const nInst = isInst ? o.count : 1;
      const perInst = isInst ? 48 : 1400;
      const step = Math.max(1, Math.floor(pos.count / perInst));
      const im = new THREE.Matrix4(), mtx = new THREE.Matrix4();
      for (let ii = 0; ii < nInst; ii++) {
        if (isInst) { o.getMatrixAt(ii, im); mtx.multiplyMatrices(o.matrixWorld, im); }
        else mtx.copy(o.matrixWorld);
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mtx);
          if (Math.abs(v.x) > limX || Math.abs(v.z) > limZ || v.y < FIX_LO || v.y > FIX_HI) continue;
          let best = -1, bd = clusterRad;
          for (let k = 0; k < fixtureClusters.length; k++) {
            const c = fixtureClusters[k];
            const cx = c.x / c.n, cy = c.y / c.n, cz = c.z / c.n;
            const d = Math.hypot(v.x - cx, v.z - cz, v.y - cy);
            if (d < bd) { bd = d; best = k; }
          }
          if (best < 0) fixtureClusters.push({ x: v.x, y: v.y, z: v.z, n: 1, kind: fixture.kind });
          else { const c = fixtureClusters[best]; c.x += v.x; c.y += v.y; c.z += v.z; c.n++; }
        }
      }
    });

    const centers = fixtureClusters
      .filter((c) => c.n >= 3)
      .map((c) => ({ x: c.x / c.n, y: c.y / c.n, z: c.z / c.n, n: c.n, kind: c.kind }));
    const FIXTURE_WEIGHT = { lamp: 1.25, panel: 1.2, cage: 1.0, store: 0.9 };
    const levelOf = (y) => (y < -1 ? 0 : (y < 6 ? 1 : 2)); // 0 lower, 1 main, 2 upper
    const byLevel = [[], [], []];
    for (const c of centers) byLevel[levelOf(c.y)].push(c);

    const q = new URLSearchParams(location.search);
    // 24 fixture pools by default; lite-level browsers (autoLite) keep the cheaper 16-pool set.
    const lite = typeof window !== 'undefined' && window.__AOTL && window.__AOTL.autoLite;
    const lmax = Math.max(1, Math.min(32, Number(q.get('lights')) || (lite ? 16 : 24)));
    const spread = (cands, count) => {
      const local = cands.slice().sort((a, b) => (FIXTURE_WEIGHT[b.kind] || 1) - (FIXTURE_WEIGHT[a.kind] || 1) || b.n - a.n);
      const picked = [];
      while (picked.length < count && local.length) {
        let bi = -1, bestD = -1;
        for (let i = 0; i < local.length; i++) {
          let md = Infinity;
          for (const p of picked) md = Math.min(md, Math.hypot(local[i].x - p.x, local[i].z - p.z));
          const score = md * (FIXTURE_WEIGHT[local[i].kind] || 1);
          if (score > bestD) { bestD = score; bi = i; }
        }
        if (bi < 0 || (picked.length && bestD < 5 * scale)) break; // 8.75 m min spacing at 1.75x
        picked.push(local.splice(bi, 1)[0]);
      }
      return picked;
    };
    const chosen = [];
    if (lmax >= 6 && centers.length) {
      // Level quotas: guarantee pools on the lower level and the main garage, then spread the
      // rest over the big upper mall / upper parking deck.
      chosen.push(...spread(byLevel[0], Math.min(byLevel[0].length, Math.max(2, Math.round(lmax * 0.2)))));
      chosen.push(...spread(byLevel[1], Math.min(byLevel[1].length, Math.max(3, Math.round(lmax * 0.3)))));
      chosen.push(...spread(byLevel[2], Math.max(0, lmax - chosen.length)));
      if (chosen.length < lmax) chosen.push(...spread(centers.filter((c) => !chosen.includes(c)), lmax - chosen.length));
    } else {
      chosen.push(...spread(centers, lmax));
    }
    if (!chosen.length) {
      // Fallback if the GLB structure changes: one lamp per room centre.
      const rooms = (map.rooms || []).slice(0, lmax);
      for (const r of rooms) {
        chosen.push({ x: (r.x1 + r.x2) / 2, y: 1.9, z: (r.z1 + r.z2) / 2, kind: fixtureKind('prison_lamp001a') });
      }
    }

    // GMOD LOOK: fluorescent fixtures are downward spot pools, not omnidirectional bulbs. Only ~16
    // pools light a 251 x 136 m multi-level mall, so each pool must reach far enough across its bay
    // (radius >= 8.5 m, below the ~4.5 m deck gap so it never bleeds onto the storey below).
    const SPOT_DIST = Math.max(8.5, 12 * scale / 2.54), SPOT_ANGLE = 1.15, SPOT_PENUMBRA = 0.6;
    // Scale candela with height (not height squared): fewer, wider pools need the extra punch so the
    // floor under a lamp reads as bright as the tuned 2.54-scale look.
    const SPOT_INTENSITY_SCALE = Math.max(0.62, scale / 2.54);
    const lightsOut = [];
    const FIXTURE_BY_KIND = {
      panel: fixtureKind('ceilingtilea_light'), store: fixtureKind('storefrontlight1'),
      cage: fixtureKind('cagebulb01'), lamp: fixtureKind('prison_lamp001a'),
    };
    chosen.forEach((c, i) => {
      const k = (c.kind && typeof c.kind === 'object') ? c.kind : (FIXTURE_BY_KIND[c.kind] || fixtureKind('prison_lamp001a'));
      const ly = c.y - 0.15 * scale;
      const inten = k.intensity * 1.26 * SPOT_INTENSITY_SCALE;
      const pl = addLight(new THREE.SpotLight(k.color, inten, SPOT_DIST, SPOT_ANGLE, SPOT_PENUMBRA, 2));
      pl.position.set(c.x, ly, c.z);
      pl.target.position.set(c.x, ly - 3.0, c.z);
      root.add(pl.target);
      // Soft additive glow around the fixture (cheap bloom-like halo, depth-tested).
      const sm = new THREE.SpriteMaterial({ map: glowTex, color: k.glow, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
      const sprite = new THREE.Sprite(sm);
      sprite.position.set(c.x, c.y - 0.05 * scale, c.z);
      sprite.scale.setScalar(1.1 * scale);
      root.add(sprite);
      if (i % 4 === 1 || (chosen.length > 3 && i === chosen.length - 1)) {
        flickers.push({ light: pl, base: inten, sprite: sm, spriteBase: 0.22, ph: i * 2.39 + 0.7 });
      }
      lightsOut.push(pl);
    });
    // Expose the fixture count for debugging / live checks.
    root.userData.mallFixtures = lightsOut.length;

    // ---- Flickering fluorescent tubes (fixtures exist only after the async GLB load) ----
    if (flickers.length) {
      anim.push((t) => {
        for (const f of flickers) {
          const n = Math.sin(t * 17.3 + f.ph) * Math.sin(t * 5.1 + f.ph * 1.7);
          const dip = Math.sin(t * 1.9 + f.ph * 3.1) > 0.93 ? 0.32 : 1;
          const k = (0.86 + 0.14 * n) * dip;
          f.light.intensity = f.base * k;
          f.sprite.opacity = f.spriteBase * (0.7 + 0.3 * k);
        }
      });
    }

    root.add(model);
    // The GLB arrived after buildEnvironment's first shadow bake: bake once more with the model.
    requestShadowBake();
  }, undefined, (err) => {
    console.warn('[mallparking] model failed to load', err);
  });

  // ---- Dust motes drifting through the dim concourse ----
  {
    const rand = rng(0x3A11);
    const count = 160;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * (S - 24);
      pos[i * 3 + 1] = -5 + rand() * 19;
      pos[i * 3 + 2] = (rand() - 0.5) * (S * 0.52);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: glowTex, color: 0xbfd0e8, size: 0.1, transparent: true, opacity: 0.16,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    root.add(pts);
    anim.push((t) => {
      pts.position.y = Math.sin(t * 0.22) * 0.16;
      pts.position.x = Math.sin(t * 0.08) * 0.7;
      mat.opacity = 0.13 + Math.sin(t * 0.7) * 0.04;
    });
  }
}
