// Validate public/models/mallparking.glb: images exist, GLTFLoader parses it, stats.
// Run: node tools/mallparking/validate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GLB = path.join(ROOT, 'public/models/mallparking.glb');
const buf = fs.readFileSync(GLB);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
// GLB JSON chunk: verify every image URI exists on disk.
const jsonLen = buf.readUInt32LE(12);
const gj = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const uris = (gj.images || []).map((im) => im.uri).filter(Boolean);
const missing = uris.filter((u) => !fs.existsSync(path.join(ROOT, 'public/models', u)));
console.log(`glbBytes ${buf.length}  images ${uris.length}  missing ${missing.length}`);
if (missing.length) { console.log('MISSING:', missing); process.exitCode = 1; }

globalThis.self = globalThis;
const loader = new GLTFLoader();
loader.textureLoader = { load(url) { const t = new THREE.Texture(); t.name = url; return t; }, setPath() {}, setCrossOrigin() {}, setResourcePath() {} };
loader.parse(ab, '', (gltf) => {
  let meshes = 0, inst = 0, instCount = 0, tris = 0;
  const mats = new Set();
  const box = new THREE.Box3(), ib = new THREE.Box3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.isInstancedMesh) { inst++; instCount += o.count; }
    if (!o.isMesh || !o.geometry) return;
    meshes++;
    const g = o.geometry;
    const n = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
    tris += (n / 3) * (o.isInstancedMesh ? o.count : 1);
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m.name));
    g.computeBoundingBox();
    if (o.isInstancedMesh) {
      const m = new THREE.Matrix4();
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); ib.copy(g.boundingBox).applyMatrix4(m).applyMatrix4(o.matrixWorld); box.union(ib); }
    } else box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  let emissive = 0, blend = 0, mask = 0;
  for (const m of gj.materials || []) { if (m.emissiveFactor) emissive++; if (m.alphaMode === 'BLEND') blend++; if (m.alphaMode === 'MASK') mask++; }
  console.log(JSON.stringify({
    ok: true, meshes, instancedMeshes: inst, instances: instCount, drawnTris: Math.round(tris),
    materials: (gj.materials || []).length, emissive, blend, mask,
    box: { min: box.min.toArray().map((v) => +v.toFixed(2)), max: box.max.toArray().map((v) => +v.toFixed(2)) },
  }, null, 1));
}, (e) => { console.log('PARSE ERROR', e && e.message); process.exitCode = 1; });
