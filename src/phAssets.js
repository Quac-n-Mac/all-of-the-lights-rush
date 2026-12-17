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

// Low-memory budget (set by main.js on Chromebook-class devices): only the albedo, normal
// and roughness maps, each resized to at most `maxTexture` pixels, with a small load queue
// so images do not all decode at once. Full quality keeps the original files.
let texCap = 0;
let slimChannels = false;
let allowHeight = false;
let loadConcurrency = 6;
const SLIM_CHANNELS = new Set(['diff', 'nor', 'rough']);

export function setPHBudget(opts = {}) {
  texCap = Math.max(0, Number(opts.maxTexture) || 0);
  slimChannels = !!opts.slim;
  allowHeight = !!opts.pom;
  loadConcurrency = Math.max(1, Math.min(12, Number(opts.concurrency) || 6));
}

export function getPHBudget() {
  return { maxTexture: texCap, slim: slimChannels, pom: allowHeight, concurrency: loadConcurrency };
}

function settle(promise, ms = 25000) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function assetUrl(rel) {
  return new URL(`./ph/${rel}`, document.baseURI).href;
}

// Draw a loaded image into a smaller canvas and use that as the texture source. The old
// image can then be freed, which is the difference between ~1 GB and ~100 MB of decoded
// images for the full Poly Haven set. Keeps flipY / colorSpace / wrap from the original.
function resizeTexture(tex, cap) {
  if (!tex || !cap) return tex;
  const img = tex.image;
  const w = (img && (img.width || img.naturalWidth)) || 0;
  const h = (img && (img.height || img.naturalHeight)) || 0;
  const max = Math.max(w, h);
  if (!max || max <= cap) return tex;
  try {
    const k = cap / max;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * k));
    cv.height = Math.max(1, Math.round(h * k));
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    tex.image = cv;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
  } catch { /* keep the full-size image */ }
  return tex;
}

function loadTexture(url, srgb) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = maxAnisotropy;
        if (texCap) resizeTexture(tex, texCap);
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
              if (t) { if (texCap) resizeTexture(t, texCap); t.anisotropy = maxAnisotropy; t.needsUpdate = true; }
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

// Run async load jobs a few at a time instead of starting every download at once.
async function runQueue(jobs, limit, onProgress) {
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      try { await jobs[i](); } catch { /* one failed asset must not stop the rest */ }
      done++;
      if (onProgress) { try { onProgress(done, jobs.length); } catch { /* ignore */ } }
    }
  };
  const workers = [];
  for (let w = 0; w < Math.min(limit, jobs.length); w++) workers.push(worker());
  await Promise.all(workers);
}

export async function preloadPH(onProgress) {
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await fetch(assetUrl('manifest.json'), { cache: 'force-cache' });
      if (!res.ok) throw new Error(`manifest ${res.status}`);
      manifest = await res.json();
      const jobs = [];
      for (const [slug, meta] of Object.entries(manifest.textures || {})) {
        const set = {};
        textureCache.set(slug, set);
        for (const [channel, info] of Object.entries(meta.channels || {})) {
          // Height maps (disp) are only used when parallax mapping is on (?pom); slim mode drops AO too.
          if (channel === 'disp' && !allowHeight) continue;
          if (slimChannels && !SLIM_CHANNELS.has(channel)) continue;
          jobs.push(async () => {
            const tex = await settle(loadTexture(assetUrl(`textures/${slug}/${info.file}`), channel === 'diff'));
            if (tex) set[channel] = tex;
          });
        }
      }
      for (const [slug, meta] of Object.entries(manifest.models || {})) {
        jobs.push(async () => {
          const root = await settle(loadModel(assetUrl(`models/${slug}/${meta.file}`)));
          if (root) modelCache.set(slug, root);
        });
      }
      let lastLog = 0;
      await runQueue(jobs, loadConcurrency, (done, total) => {
        if (onProgress) { try { onProgress(done, total); } catch { /* ignore */ } }
        if (done - lastLog >= 20 || done === total) {
          lastLog = done;
          console.info(`[ph] ${done}/${total}`);
        }
      });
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
