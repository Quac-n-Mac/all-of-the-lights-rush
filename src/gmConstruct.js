// Bespoke scene builder for GM_CONSTRUCT (src/maps/gmconstruct.js).
// Draws the imported gm_construct model (public/models/gm_construct.glb), the pre-rendered cubemap of
// its real 3D skybox (public/models/gm_construct/skybox_*.jpg), an open Garry's Mod daylight rig and a
// player-level mirror panel on the yard wall in front of the original mirror room.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { configureSunShadow, gmodMaterial, requestShadowBake } from './gmodLook.js';

// Raw model frame -> old 112 m game frame was raw + (17.36, 1.48, 9.6); real GMod scale is x2.4.
const RAW_OFFSET = [17.36, 1.48, 9.6];
const DEFAULT_SCALE = 2.4;
const OFFSET = RAW_OFFSET.map((v) => v * DEFAULT_SCALE);

function cubeUrl(dir, faces, base) {
  const root = new URL('./' + dir, base).href;
  return faces.map((f) => new URL(f, root).href);
}

export function buildGmConstruct(root, anim, scene, map, lights) {
  const data = (map && map.construct) || {};
  const scale = Number.isFinite(+data.scale) ? +data.scale : DEFAULT_SCALE;
  const offset = Array.isArray(data.offset) ? data.offset : OFFSET;
  const size = (map && map.size) || 384;
  const addLight = (l) => { scene.add(l); lights.push(l); return l; };

  // ---- Sky: pre-rendered cubemap of the map's real 3D skybox diorama (blue sky, hills, city) ----
  const base = document.baseURI;
  const faces = Array.isArray(data.skyFaces) && data.skyFaces.length === 6
    ? data.skyFaces : ['skybox_px.jpg', 'skybox_nx.jpg', 'skybox_py.jpg', 'skybox_ny.jpg', 'skybox_pz.jpg', 'skybox_nz.jpg'];
  // Reflections: once the cubemap images are decoded, build a PMREM probe from the same sky so
  // the mirror wall and reflective glass show the real sky instead of the studio room.
  const cube = new THREE.CubeTextureLoader().load(cubeUrl(data.skyDir || 'models/gm_construct/', faces, base), () => {
    try {
      if (!root.parent) return; // map switched before the sky finished loading
      const renderer = (typeof window !== 'undefined' && window.__AOTL) ? window.__AOTL.renderer : null;
      if (!renderer) return;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromCubemap(cube);
      scene.environment = envRT.texture;
      // env.js gmodScene() mutes scene.environmentIntensity to 0.3 after the builder (construct
      // has no per-map override); mirror/glass materials compensate with envMapIntensity 2.4-3.2.
      scene.environmentIntensity = 0.3;
      pmrem.dispose();
    } catch (err) {
      console.warn('[gmconstruct] sky probe failed', err);
    }
  }, undefined, () => console.warn('[gmconstruct] sky cubemap failed to load'));
  cube.colorSpace = THREE.SRGBColorSpace;
  scene.background = cube;

  const fogCfg = data.fog || { color: 0xb9cfe2, near: 90, far: 420 };
  scene.fog = new THREE.Fog(fogCfg.color, fogCfg.near, fogCfg.far);

  // ---- Open daylight: bright hemisphere + sun with a real shadow map over the whole yard ----
  addLight(new THREE.HemisphereLight(0xbfd8ff, 0x50603e, 0.95));
  addLight(new THREE.AmbientLight(0x93a9c4, 0.28));
  const sun = addLight(new THREE.DirectionalLight(0xfff1d6, 2.35));
  sun.position.set(-38 * scale, 78 * scale, 26 * scale);
  sun.target.position.set(0, 0, 0);
  addLight(sun.target);
  configureSunShadow(sun, Math.max(64, size * 0.62), { mapSize: 2048, far: 420, normalBias: 0.09 });
  // Weak sky fill from the opposite side so shaded walls keep their texture (Source lightmap feel).
  const fill = addLight(new THREE.DirectionalLight(0xa8c4e8, 0.35));
  fill.position.set(40 * scale, 30 * scale, -30 * scale);
  fill.target.position.set(0, 0, 0);
  addLight(fill.target);

  // ---- Player-level mirror panel on the yard wall (the original mirror sits below ground in the stairwell) ----
  const mir = data.mirror || { x1: -7.2, x2: 2.88, y1: 0.04, y2: 2.36, z: 29.9 };
  {
    const w = mir.x2 - mir.x1, h = mir.y2 - mir.y1;
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xdfe8f2, metalness: 0.96, roughness: 0.025, envMapIntensity: 3.2,
      side: THREE.DoubleSide,
    });
    mat.userData.gmodDone = true;
    mat.userData.gmodClass = 'mirror';
    const mirror = new THREE.Mesh(geo, mat);
    mirror.position.set((mir.x1 + mir.x2) / 2, (mir.y1 + mir.y2) / 2, mir.z);
    mirror.rotation.y = Math.PI; // face north, toward the yard
    mirror.name = 'gmconstruct-mirror';
    root.add(mirror);
    // Thin dark frame so the panel reads as a mirror wall.
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.8, metalness: 0.1 });
    frameMat.userData.gmodDone = true;
    const fg = new THREE.Group();
    const t = 0.07;
    for (const [bw, bh, bx, by] of [
      [w + t * 2, t, 0, h / 2 + t / 2], [w + t * 2, t, 0, -h / 2 - t / 2],
      [t, h, -w / 2 - t / 2, 0], [t, h, w / 2 + t / 2, 0],
    ]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.06), frameMat);
      bar.position.set((mir.x1 + mir.x2) / 2 + bx, (mir.y1 + mir.y2) / 2 + by, mir.z + 0.01);
      fg.add(bar);
    }
    root.add(fg);
  }

  // ---- The imported gm_construct model ----
  const modelUrl = new URL('./' + (data.model || 'models/gm_construct.glb'), base).href;
  const loader = new GLTFLoader();
  const waterMats = []; // filled by the async GLB load; the ripple anim is registered inside its callback
  loader.load(modelUrl, (gltf) => {
    if (!root.parent) return; // map switched before the GLB finished loading
    const mapNode = gltf.scene.getObjectByName('map') || gltf.scene;
    const skyNode = gltf.scene.getObjectByName('skybox');
    if (skyNode) skyNode.visible = false; // replaced by the pre-rendered cubemap
    mapNode.scale.setScalar(scale);
    mapNode.position.set(offset[0] || 0, offset[1] || 0, offset[2] || 0);
    mapNode.updateMatrixWorld(true);

    mapNode.traverse((o) => {
      if (!o.isMesh) return;
      let cast = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        const name = String(m.name || '').toLowerCase();
        // GMOD LOOK conversion first (matte concrete, weak specular, no studio chrome).
        gmodMaterial(m);
        if (m.map) m.map.anisotropy = 4;
        if (name.includes('water_13') || name === 'water_13') {
          // Lake: translucent blue, soft sky reflection, animated opacity.
          m.transparent = true; m.opacity = 0.78; m.depthWrite = false;
          m.metalness = 0; m.roughness = 0.06; m.envMapIntensity = 2.4;
          if (m.color) m.color.setHex(0x1d5c7a);
          m.userData.gmodDone = true;
          waterMats.push(m);
          cast = false;
        } else if (name === 'reflectiveglass001' || name.includes('reflectiveglass')) {
          // Mirror room surface: keep it a real mirror instead of matte glass.
          m.metalnessMap = null; m.roughnessMap = null;
          m.metalness = 0.92; m.roughness = 0.03; m.envMapIntensity = 3.2;
          if (m.color) m.color.setHex(0xcfd8e6);
          m.side = THREE.DoubleSide;
          m.userData.gmodDone = true;
          m.userData.gmodClass = 'mirror';
        } else if (name.includes('color_room')) {
          // Solid white room: clean matte white, never shiny.
          m.metalness = 0; m.roughness = 0.94; m.envMapIntensity = 0.03;
          if (m.color) m.color.setHex(0xf2f2f2);
          m.userData.gmodDone = true;
        } else if (/^(decals?\/|gm_construct\/overlay_)/i.test(name)) {
          // Source overlays / decals (posters, lambda spray, wall overlays) are alpha-tested paint cards
          // lying exactly on the wall plane in the rip -> they z-fight the wall. Push them slightly
          // forward with polygon offset and keep them matte like the surface paint they copy.
          m.transparent = false;
          m.alphaTest = Math.max(m.alphaTest || 0, 0.5);
          m.depthWrite = true;
          m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
          m.metalness = 0; m.roughness = 0.9; m.envMapIntensity = 0.04;
          m.side = THREE.FrontSide;
          m.userData.gmodClass = 'decal';
          m.needsUpdate = true;
        } else if (/florescentlight01a/i.test(name)) {
          // Ceiling fluorescent fixtures ship without a texture in the rip (flat dark grey boxes).
          // Make them read as lit tubes, like the light fixtures in GMod.
          if (m.color) m.color.setHex(0xf2f6ff);
          if (m.emissive) { m.emissive.setHex(0xdbe8ff); m.emissiveIntensity = 1.5; }
          m.metalness = 0; m.roughness = 0.55; m.envMapIntensity = 0.05;
          m.userData.gmodClass = 'emissive';
          m.userData.gmodDone = true;
          m.needsUpdate = true;
        } else if (m.transparent) {
          cast = false;
        }
        if (m.alphaTest > 0.05) cast = false; // tree cards / cut-out decals
        m.needsUpdate = true;
      }
      o.castShadow = cast;
    });

    root.add(gltf.scene);
    root.userData.gmConstruct = { loaded: true, children: mapNode.children.length };
    // The lake materials only exist once the async GLB has arrived, so register the ripple anim here.
    if (waterMats.length) {
      anim.push((t) => {
        for (const m of waterMats) m.opacity = 0.76 + Math.sin(t * 0.55) * 0.045;
      });
    }
    // GLB arrived after the first static shadow bake: bake once more with the buildings.
    requestShadowBake();
  }, undefined, (err) => {
    console.warn('[gmconstruct] model failed to load', err);
  });
}
