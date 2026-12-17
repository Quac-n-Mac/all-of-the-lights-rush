// Builder smoke test: runs the imported-map scene builders in Node with the real three package
// and tiny DOM stubs, so the synchronous part of every builder executes (lights, sky, fog,
// environment overrides, post-load anim closures). Catches function-scope ReferenceErrors such
// as a variable declared inside the async GLB callback but read after it, which the source-regex
// import tests cannot see. The GLB itself is never fetched (fetch is rejected -> error callback).
import * as THREE from 'three';

const img = () => ({ addEventListener() {}, removeEventListener() {}, width: 1, height: 1, src: '' });
const ctx2d = () => ({
  createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, clearRect() {},
  createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData() {},
  beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {}, fillText() {},
  measureText: (s) => ({ width: String(s).length * 8 }),
});
const canvas = () => ({ width: 0, height: 0, getContext: () => ctx2d(), toDataURL: () => '' });
globalThis.document = {
  baseURI: 'http://localhost/',
  createElement: () => canvas(),
  createElementNS: () => img(),
  fonts: { ready: Promise.resolve() },
};
globalThis.location = { search: '' };
globalThis.fetch = () => Promise.reject(new Error('offline test'));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

function run(fn, map) {
  const root = new THREE.Group();
  const scene = new THREE.Scene();
  const lights = [];
  const anim = [];
  scene.add(root);
  let err = null;
  try { fn(root, anim, scene, map, lights); } catch (e) { err = e; }
  return { root, scene, lights, anim, err };
}

const origWarn = console.warn;
const warns = [];
console.warn = (...a) => { warns.push(a.map(String).join(' ')); };

const { buildGmConstruct } = await import('../src/gmConstruct.js');
const { buildGmFlatgrass } = await import('../src/gmFlatgrass.js');
const { buildMallParking } = await import('../src/mallParking.js');

// --- GM CONSTRUCT
let r = run(buildGmConstruct, { size: 112 });
check('gmconstruct builder runs without throwing', !r.err, r.err ? r.err.message : '');
check('gmconstruct adds sun + sky + fill lights', r.lights.length >= 6, `lights=${r.lights.length}`);
check('gmconstruct sets cubemap background', !!(r.scene.background && r.scene.background.isCubeTexture));
check('gmconstruct sets fog', !!r.scene.fog);
check('gmconstruct adds mirror panel', !!r.root.getObjectByName('gmconstruct-mirror'));
check('gmconstruct sun shadow configured', r.lights.some((l) => l.isDirectionalLight && l.shadow && l.shadow.camera));

// --- GM FLATGRASS
r = run(buildGmFlatgrass, { size: 384 });
check('gmflatgrass builder runs without throwing', !r.err, r.err ? r.err.message : '');
check('gmflatgrass adds sun + sky + fill lights', r.lights.length >= 6, `lights=${r.lights.length}`);
check('gmflatgrass sets colour background', !!(r.scene.background && r.scene.background.isColor));
check('gmflatgrass sets fog', !!r.scene.fog);
check('gmflatgrass adds sky dome + sun disc', r.root.children.filter((c) => c.isMesh).length >= 2);

// --- GM MALLPARKING
r = run(buildMallParking, { size: 384, mall: { scale: 2.54 } });
check('mallparking builder runs without throwing', !r.err, r.err ? r.err.message : '');
check('mallparking overrides IBL strength', r.root.userData.envIntensity > 0 && r.root.userData.envIntensity <= 0.2, String(r.root.userData.envIntensity));
check('mallparking adds ambient + moon lights', r.lights.length >= 3, `lights=${r.lights.length}`);
check('mallparking sets dark fog + background', !!r.scene.fog && !!r.scene.background);
check('mallparking adds sky dome', r.root.children.some((c) => c.isMesh && c.geometry && c.geometry.type === 'SphereGeometry'));

await new Promise((res) => setTimeout(res, 80));
console.warn = origWarn;
check(
  'async GLB failures take the error callback (no sync crash)',
  warns.every((w) => /failed to load|offline/i.test(w)),
  warns.slice(0, 2).join(' | ').slice(0, 140),
);

// --- Async GLB success path ----------------------------------------------------------------
// A tiny in-memory GLB stands in for the imported map models, so the load callbacks really run.
// This guards the bug where `if (waterMats.length)` / `if (flickers.length)` was checked right
// after loader.load(): the async callback had not filled those arrays yet, so the water ripple
// and fluorescent flicker animations were never registered.
function makeTestGlb() {
  const prims = [
    { mat: 'water_13', alpha: 'BLEND', tris: [[[0, 0, 0], [1, 0, 0], [0, 0, 1]], [[1, 0, 0], [1, 0, 1], [0, 0, 1]]] },
    // Two fixture quads far apart -> two lamp clusters (the second one gets the flicker anim).
    { mat: 'lights/ceiling_fluorescent', alpha: 'OPAQUE', tris: [[[0, 2, 0], [1, 2, 0], [0, 2, 1]], [[30, 2, 0], [31, 2, 0], [30, 2, 1]]] },
  ];
  const chunks = [];
  let byteLength = 0;
  const bufferViews = [], accessors = [], materials = [], primitives = [];
  const pushView = (u8, target) => {
    const byteOffset = byteLength;
    chunks.push(u8); byteLength += u8.byteLength;
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); byteLength += pad; }
    bufferViews.push({ buffer: 0, byteOffset, byteLength: u8.byteLength, target });
    return bufferViews.length - 1;
  };
  prims.forEach((p, pi) => {
    const pos = new Float32Array(p.tris.length * 9);
    const idx = new Uint16Array(p.tris.length * 3);
    p.tris.forEach((tri, ti) => {
      for (let k = 0; k < 3; k++) { pos.set(tri[k], ti * 9 + k * 3); idx[ti * 3 + k] = ti * 3 + k; }
    });
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
    const posView = pushView(new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength), 34962);
    const idxView = pushView(new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength), 34963);
    const posAcc = accessors.push({ bufferView: posView, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }) - 1;
    const idxAcc = accessors.push({ bufferView: idxView, componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
    materials.push({ name: p.mat, alphaMode: p.alpha, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } });
    primitives.push({ attributes: { POSITION: posAcc }, indices: idxAcc, material: pi });
  });
  const bin = new Uint8Array(byteLength);
  let at = 0;
  for (const c of chunks) { bin.set(c, at); at += c.byteLength; }
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'map', mesh: 0 }],
    meshes: [{ name: 'map', primitives }], materials, accessors, bufferViews, buffers: [{ byteLength: bin.byteLength }],
  };
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jlen = enc.byteLength + ((4 - (enc.byteLength % 4)) % 4);
  const total = 12 + 8 + jlen + 8 + bin.byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jlen, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(enc, 20); out.fill(0x20, 20 + enc.byteLength, 20 + jlen);
  const bp = 20 + jlen;
  dv.setUint32(bp, bin.byteLength, true); dv.setUint32(bp + 4, 0x004e4942, true);
  out.set(bin, bp + 8);
  return out.buffer;
}
const glbBytes = makeTestGlb();
globalThis.fetch = async () => ({ status: 200, body: undefined, url: 'http://localhost/models/test.glb', arrayBuffer: async () => glbBytes.slice(0) });
async function waitFor(cond, ms = 2500) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 10));
  return !!cond();
}
function matsNamed(root, re) {
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m && re.test(m.name || '')) out.push(m);
  });
  return out;
}

// GM CONSTRUCT: the lake material arrives async, so the ripple anim must be registered in the callback.
{
  const root = new THREE.Group(), scene = new THREE.Scene(), lights = [], anim = [];
  scene.add(root);
  buildGmConstruct(root, anim, scene, { size: 384 }, lights);
  const loaded = await waitFor(() => root.userData.gmConstruct && root.userData.gmConstruct.loaded);
  check('gmconstruct GLB success callback runs', loaded);
  const wm = matsNamed(root, /water_13/)[0];
  check('gmconstruct loads the water material', !!wm);
  check('gmconstruct registers the water ripple anim after load', anim.length === 1, `anim=${anim.length}`);
  if (wm && anim.length) {
    const before = wm.opacity;
    anim[0](2.0);
    check('gmconstruct water ripple changes opacity', Math.abs(wm.opacity - before) > 0.005, `${before.toFixed(3)} -> ${wm.opacity.toFixed(3)}`);
  }
}

// GM FLATGRASS: same async water-material ripple.
{
  const root = new THREE.Group(), scene = new THREE.Scene(), lights = [], anim = [];
  scene.add(root);
  buildGmFlatgrass(root, anim, scene, { size: 384 }, lights);
  const loaded = await waitFor(() => root.userData.gmFlatgrass && root.userData.gmFlatgrass.loaded);
  check('gmflatgrass GLB success callback runs', loaded);
  const wm = matsNamed(root, /water/)[0];
  check('gmflatgrass loads the water material', !!wm);
  check('gmflatgrass registers the water ripple anim after load', anim.length === 1, `anim=${anim.length}`);
  if (wm && anim.length) {
    const before = wm.opacity;
    anim[0](2.0);
    check('gmflatgrass water ripple changes opacity', Math.abs(wm.opacity - before) > 0.005, `${before.toFixed(3)} -> ${wm.opacity.toFixed(3)}`);
  }
}

// GM MALLPARKING: fixture lights come from the GLB, so the flicker anim must be registered in the callback.
{
  const root = new THREE.Group(), scene = new THREE.Scene(), lights = [], anim = [];
  scene.add(root);
  buildMallParking(root, anim, scene, { size: 384, mall: { scale: 2.54 } }, lights);
  const loaded = await waitFor(() => !!root.getObjectByName('mallparking-model'));
  check('mallparking GLB success callback runs', loaded);
  check('mallparking builds fixture lights from the model', (root.userData.mallFixtures || 0) >= 2, `fixtures=${root.userData.mallFixtures}`);
  check('mallparking registers the flicker anim after load', anim.length === 2, `anim=${anim.length}`);
  const spots = [];
  scene.traverse((o) => { if (o.isSpotLight) spots.push(o); });
  let flick = false;
  for (let k = 0; k < anim.length && !flick; k++) {
    const base = spots.map((s) => s.intensity);
    for (const t of [1.7, 2.3, 3.1]) {
      anim[k](t);
      if (spots.some((s, i) => Math.abs(s.intensity - base[i]) > 1e-6)) { flick = true; break; }
    }
  }
  check('mallparking flicker anim changes spotlight intensity', flick, `spots=${spots.length}`);
}

// --- Actor no-cast invariant ----------------------------------------------------------------
// The map shadow map is baked once per build (applyGmodRenderer sets shadowMap.autoUpdate = false,
// see src/gmodLook.js), so every mesh the actors layer creates after a bake must be non-casting:
// a casting actor would leave a frozen ghost shadow behind on the next bake (mid-game map
// switch, late GLB load). Checked with humans (rigged model loaded from the test GLB + the
// procedural rig), a Nextbot billboard and a death ragdoll. A live control run in the dev
// server showed the bug: an actor forced to cast was baked into THE CONSTRUCT shadow map and
// its shadow stayed on the grass after the actor walked away.
{
  const { createActors, preloadHumanModels, humanModelCount } = await import('../src/actors.js');
  const { disableCastShadow } = await import('../src/gmodLook.js');

  const helper = new THREE.Group();
  const plain = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const nested = new THREE.Group();
  const modelMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  plain.castShadow = true; modelMesh.castShadow = true;
  nested.add(modelMesh); helper.add(plain, nested);
  disableCastShadow(helper);
  check('disableCastShadow strips casting from nested meshes', !plain.castShadow && !modelMesh.castShadow);

  await preloadHumanModels();
  check('test GLB loads all three human model templates', humanModelCount() === 3, `templates=${humanModelCount()}`);

  const actorScene = new THREE.Scene();
  const actors = createActors(actorScene);
  actors.syncEntities([
    { id: 'h1', name: 'TESTER', kind: 0, x: 2, z: 0, y: 0, yaw: 0, sp: 0, char: 'alyx' },
    { id: 'h2', name: 'GUEST', kind: 0, x: -2, z: 0, y: 0, yaw: 0, sp: 0, char: 'citizen-blue' },
    { id: 'n1', name: 'NEXTBOT', kind: 1, x: 0, z: 4, y: 0, yaw: 0, sp: 0, nb: '', img: '' },
  ], 'self', null, 0.016);
  actors.syncOrbs([{ id: 'o1', x: 3, z: 3, y: 0 }]);
  actors.syncPowerups([{ id: 'p1', type: 'aegis', x: -3, z: 3, y: 0 }]);
  actors.update(0.016, 0.25);
  actors.spawnRagdoll({ x: 0, z: -4, dirX: 0, dirZ: 1, name: 'RAG', char: 'alyx', y: 0 });
  actors.update(0.016, 0.5);
  const actorRoot = actorScene.getObjectByName('actors');
  let meshes = 0, casting = 0, glbModelMeshes = 0, blobs = 0;
  if (actorRoot) actorRoot.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    if (o.castShadow) casting++;
    const mn = o.material && !Array.isArray(o.material) ? String(o.material.name || '') : '';
    if (/water_13|ceiling_fluorescent/.test(mn)) glbModelMeshes++;
    if (o.geometry && o.geometry.type === 'PlaneGeometry' && o.material && o.material.transparent && o.material.map && Math.abs(o.rotation.x + Math.PI / 2) < 0.01) blobs++;
  });
  check('actors layer builds humans, Nextbot, ragdoll, orb and powerup under the actors root', !!actorRoot && meshes >= 80, `meshes=${meshes}`);
  check('rigged GLB human model meshes are attached to an actor', glbModelMeshes >= 1, `modelMeshes=${glbModelMeshes}`);
  check('every actor mesh is non-casting (static map shadow map)', meshes > 0 && casting === 0, `casting=${casting}/${meshes}`);
  check('actors keep their ground blob shadows', blobs >= 3, `blobs=${blobs}`);
}

const failed = results.filter((x) => !x.ok).length;
console.log(`\nbuilders smoke test: ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
