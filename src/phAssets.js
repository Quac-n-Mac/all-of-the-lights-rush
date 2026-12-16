// CC0 Poly Haven asset loader. Textures are real photographic PBR sets; models are
// real scanned/modelled glTF props. Everything is optional: if a download fails the
// featured builders fall back to their procedural materials.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const textureCache = new Map();
const modelCache = new Map();
let manifest = null;
let ready = false;
let loading = null;
let maxAnisotropy = 1;
const gltfLoader = new GLTFLoader();

function settle(promise, ms = 25000) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function assetUrl(rel) {
  return new URL(`./ph/${rel}`, document.baseURI).href;
}

function loadTexture(url, srgb) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = maxAnisotropy;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

function loadModel(url) {
  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) return resolve(null);
        root.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = true;
          o.userData.phShared = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m) continue;
            m.userData.phShared = true;
            m.envMapIntensity = 0.75;
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
              const t = m[key];
              if (t) { t.anisotropy = maxAnisotropy; t.needsUpdate = true; }
            }
          }
        });
        resolve(root);
      },
      undefined,
      () => resolve(null),
    );
  });
}

export function setPHAnisotropy(value) {
  maxAnisotropy = Math.max(1, Math.min(16, Number(value) || 1));
}

export function phReady() { return ready; }
export function phManifest() { return manifest; }
export function phTexture(slug, channel = 'diff') {
  return textureCache.get(slug)?.[channel] || null;
}
export function phTextureSet(slug) { return textureCache.get(slug) || null; }
export function phModel(slug) { return modelCache.get(slug) || null; }

export async function preloadPH() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await fetch(assetUrl('manifest.json'), { cache: 'force-cache' });
      if (!res.ok) throw new Error(`manifest ${res.status}`);
      manifest = await res.json();
      const textureJobs = [];
      for (const [slug, meta] of Object.entries(manifest.textures || {})) {
        const set = {};
        textureCache.set(slug, set);
        for (const [channel, info] of Object.entries(meta.channels || {})) {
          const srgb = channel === 'diff';
          textureJobs.push(settle(loadTexture(assetUrl(`textures/${slug}/${info.file}`), srgb)).then((tex) => {
            if (tex) set[channel] = tex;
          }));
        }
      }
      const modelJobs = [];
      for (const [slug, meta] of Object.entries(manifest.models || {})) {
        modelJobs.push(settle(loadModel(assetUrl(`models/${slug}/${meta.file}`))).then((root) => {
          if (root) modelCache.set(slug, root);
        }));
      }
      let done = 0;
      const total = textureJobs.length + modelJobs.length;
      const tick = () => { done++; if (done % 20 === 0) console.info(`[ph] ${done}/${total}`); };
      await Promise.all([...textureJobs.map((p) => p.then(tick)), ...modelJobs.map((p) => p.then(tick))]);
      ready = textureCache.size > 0;
      console.info(`[ph] loaded ${textureCache.size} PBR sets, ${modelCache.size} models`);
    } catch (err) {
      console.warn('[ph] CC0 asset preload failed; using procedural fallbacks', err);
      ready = false;
    }
    return ready;
  })();
  return loading;
}
