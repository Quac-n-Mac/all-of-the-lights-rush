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

const failed = results.filter((x) => !x.ok).length;
console.log(`\nbuilders smoke test: ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
