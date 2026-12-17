// Bespoke scene builder for GM_FLATGRASS (src/maps/gmflatgrass.js).
// The GLB is drawn at map.flatgrass.scale (0.8) so the 288 m field leaves room for a real water
// ring inside the arena bound; the water plane is lifted to map.flatgrass.waterSurface, the same
// height that map.waterAt(x, z) reports to the swim/wade physics in src/sim.js.
// Draws the imported gm_flatgrass model (public/models/gm_flatgrass.glb: grass island, sand shore,
// water ring, concrete apron and the two curved brick spawn halls), a baked cloud sky dome
// (public/models/gm_flatgrass_sky.jpg),
// a shadowed Garry's Mod sun + hemisphere rig, and thin concrete backing walls for the field lockers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { configureSunShadow, gmodMaterial, requestShadowBake } from './gmodLook.js';

export function buildGmFlatgrass(root, anim, scene, map, lights) {
  const data = (map && map.flatgrass) || {};
  const modelScale = Number.isFinite(+data.scale) ? +data.scale : 0.8;
  const waterSurface = Number.isFinite(+data.waterSurface) ? +data.waterSurface : -0.07;
  const size = (map && map.size) || 384;
  const H = size / 2;
  const addLight = (l) => { scene.add(l); lights.push(l); return l; };

  // ---- Sky dome: Source-style day sky (blue gradient + cumulus clouds) ----
  const sky = data.sky || { top: '#3a78ce', mid: '#84b2e8', horizon: '#cfe3f5', bottom: '#e2ecf4' };
  {
    const R = H * 2 + 12; // 396 m for the 384 m arena; stays inside the camera far plane (718 m)
    const geo = new THREE.SphereGeometry(R, 48, 24);
    // Sky texture: baked equirect day sky (blue gradient + cumulus clouds), tools/gm_construct/add_clouds.py.
    const skyUrl = new URL('./' + (data.skyTexture || 'models/gm_flatgrass_sky.jpg'), document.baseURI).href;
    const skyMat = new THREE.MeshBasicMaterial({ color: sky.mid, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
    const skyTex = new THREE.TextureLoader().load(skyUrl, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      skyMat.map = t; skyMat.color.set(0xffffff); skyMat.needsUpdate = true;
    }, undefined, () => { /* asset missing: keep the flat sky.mid dome colour */ });
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(geo, skyMat);
    dome.frustumCulled = false; dome.renderOrder = -10;
    root.add(dome);

    // Bright sun: soft radial glow disc high in the sky.
    const scv = document.createElement('canvas'); scv.width = scv.height = 128;
    const sg = scv.getContext('2d');
    const sgr = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
    sgr.addColorStop(0, 'rgba(255,250,236,1)');
    sgr.addColorStop(0.2, 'rgba(255,247,224,0.95)');
    sgr.addColorStop(0.42, 'rgba(255,243,212,0.32)');
    sgr.addColorStop(1, 'rgba(255,243,212,0)');
    sg.fillStyle = sgr; sg.fillRect(0, 0, 128, 128);
    const sunTex = new THREE.CanvasTexture(scv);
    sunTex.colorSpace = THREE.SRGBColorSpace;
    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(34, 32), new THREE.MeshBasicMaterial({
      map: sunTex, fog: false, transparent: true, depthWrite: false, toneMapped: false,
    }));
    sunDisc.position.set(-H * 0.45, H * 0.9, H * 0.3);
    sunDisc.lookAt(0, 4, 0);
    root.add(sunDisc);
  }

  // ---- Fog + background: clear daylight haze ----
  const fog = data.fog || { color: '#c9dcea', near: 150, far: 420 };
  scene.background = new THREE.Color(fog.color);
  scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);

  // ---- Open daylight: bright hemisphere + shadowed sun + weak sky fill ----
  addLight(new THREE.HemisphereLight(0xbcd8ff, 0x5a6b45, 1.0));
  addLight(new THREE.AmbientLight(0x94a9c4, 0.3));
  const sun = addLight(new THREE.DirectionalLight(0xfff2da, 2.4));
  sun.position.set(-H * 0.32, H * 0.62, H * 0.22);
  sun.target.position.set(0, 0, 0);
  addLight(sun.target);
  configureSunShadow(sun, H + 12, { mapSize: 2048, far: H * 2.5 + 200, normalBias: 0.08 });
  const fill = addLight(new THREE.DirectionalLight(0xa8c4e8, 0.3));
  fill.position.set(H * 0.3, H * 0.25, -H * 0.25);
  fill.target.position.set(0, 0, 0);
  addLight(fill.target);

  // ---- Visible concrete slabs for the locker backing walls (map.wallPieces) ----
  // On this open field the only wallDefs are the four short backing walls behind the field lockers.
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.93, metalness: 0 });
  for (const p of (map.wallPieces || [])) {
    if (!p.solid) continue;
    const y1 = Number.isFinite(p.cy1) ? p.cy1 : 0;
    const y2 = Number.isFinite(p.cy2) ? p.cy2 : 2.6;
    const h = y2 - y1;
    const g = p.axis === 'x'
      ? new THREE.BoxGeometry(p.to - p.from, h, p.t)
      : new THREE.BoxGeometry(p.t, h, p.to - p.from);
    const m = new THREE.Mesh(g, wallMat);
    if (p.axis === 'x') m.position.set((p.from + p.to) / 2, y1 + h / 2, p.at);
    else m.position.set(p.at, y1 + h / 2, (p.from + p.to) / 2);
    m.castShadow = true; m.receiveShadow = true;
    m.name = 'flatgrass-locker-wall';
    root.add(m);
  }

  // ---- The imported gm_flatgrass model ----
  const base = document.baseURI;
  const modelUrl = new URL('./' + (data.model || 'models/gm_flatgrass.glb'), base).href;
  const loader = new GLTFLoader();
  const waterMats = []; // filled by the async GLB load; the ripple anim is registered inside its callback
  loader.load(modelUrl, (gltf) => {
    if (!root.parent) return; // map switched before the GLB finished loading
    const model = gltf.scene;
    model.scale.setScalar(modelScale);
    model.name = 'gmflatgrass-model';
    model.traverse((o) => {
      if (!o.isMesh) return;
      let cast = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        const name = String(m.name || '').toLowerCase();
        // GMOD LOOK conversion first (matte diffuse surfaces, weak specular, no studio chrome).
        gmodMaterial(m);
        if (m.map) m.map.anisotropy = 4;
        if (name.includes('water')) {
          // Lift the GLB's water plane (authored at y = -0.55 in the 1:1 model) to the game's water
          // surface so the visible water matches map.waterAt(x, z) and the lake bed below it.
          if (o.geometry && !o.geometry.boundingBox) o.geometry.computeBoundingBox();
          if (o.geometry && o.geometry.boundingBox) {
            const bb = o.geometry.boundingBox;
            o.position.y = waterSurface / modelScale - (bb.min.y + bb.max.y) / 2;
          }
          // Water ring: translucent blue with a soft sky reflection, animated opacity.
          m.transparent = true; m.opacity = 0.72; m.depthWrite = false;
          m.metalness = 0; m.roughness = 0.07; m.envMapIntensity = 1.6;
          if (m.color) m.color.setHex(0x2f7fa8);
          m.userData.gmodDone = true;
          waterMats.push(m);
          cast = false;
        } else if (name.includes('grass') || name.includes('sand')) {
          // Ground: matte grass / sand, never shiny.
          m.metalness = 0; m.roughness = 0.96; m.envMapIntensity = 0.04;
          m.userData.gmodDone = true;
          cast = false;
        } else if (name.includes('brick') || name.includes('concrete') || name.includes('annex')) {
          // Building walls / roof / apron: matte masonry.
          m.metalness = 0; m.roughness = 0.9; m.envMapIntensity = 0.05;
          m.userData.gmodDone = true;
        }
        if (m.transparent) cast = false;
        if (m.alphaTest > 0.05) cast = false;
        m.needsUpdate = true;
      }
      o.castShadow = cast;
    });
    root.add(model);
    root.userData.gmFlatgrass = { loaded: true, children: model.children.length };
    // The water material only exists once the async GLB has arrived, so register the ripple anim here.
    if (waterMats.length) {
      anim.push((t) => {
        for (const m of waterMats) m.opacity = 0.7 + Math.sin(t * 0.6) * 0.035;
      });
    }
    // GLB arrived after the first static shadow bake: bake once more with the buildings.
    requestShadowBake();
  }, undefined, (err) => {
    console.warn('[gmflatgrass] model failed to load', err);
  });
}
