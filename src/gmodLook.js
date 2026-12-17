// GMOD LOOK — Source-engine style shading + lighting pipeline shared by EVERY map.
//
// What Source (Garry's Mod) actually does, and how this module copies it:
//  - Brushed-diffuse materials (LightmappedGeneric / VertexLitGeneric): almost all colour
//    comes from diffuse albedo × light; specular is weak and broad, and only metal/glass/
//    water get reflections. There is no PBR chrome-everywhere. We zero metalness, drop
//    roughness/metalness maps on normal surfaces and shrink direct GGX specular in the
//    shared lighting shader, so floors and walls stop throwing sun glints.
//  - Lighting: flat ambient + local point lights + linear fog. Three.js is still doing the
//    per-pixel math, but we remove the filmic ACES curve (Source renders linear LDR and
//    clips), mute the studio IBL probe on non-glass surfaces, and give outdoor sun/moon
//    lights real shadow maps so light does not pass through walls.
//  - Baked-looking shadows: the shadow map is rendered once per map build (static scenes)
//    instead of every frame, which is both closer to Source lightmaps and much cheaper.
import * as THREE from 'three';

// Direct-light specular multiplier (GGX / clearcoat). Source $phong is subtle; 0.2 keeps
// a faint sheen on metal but removes the "sun bouncing off the floor" glints.
const GMOD_SPEC_SCALE = 0.2;

const GLASS_RE = /(glass|window|water|mirror|puddle|crystal|lens|gloss|pool|screens?|storefront)/i;
const METAL_RE = /(metal|steel|iron|brass|gold|chrome|locker|frame|pipe|duct|beam|grate|rail|vent|escal+ator|chiller|truss|shelf|shelv|dumpster|pushcart|vending|elevator|extinguisher|meter|cabinet|crate|pallet|barrel|fence|gate|shutter|fan|monitor|computer|trash|disp)/i;

let shaderPatched = false;

// Rewrite the shared physical lighting chunk once, before any material compiles.
export function installGmodShading() {
  if (shaderPatched) return;
  shaderPatched = true;
  try {
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (typeof chunk === 'string' && chunk.includes('return F * ( V * D );')) {
      THREE.ShaderChunk.lights_physical_pars_fragment = chunk.replace(
        /return F \* \( V \* D \);/g,
        `return F * ( V * D ) * ${GMOD_SPEC_SCALE};`,
      );
    }
  } catch (err) {
    console.warn('[gmodLook] shader patch failed', err);
  }
}

function materialTag(m) {
  const ud = m.userData || {};
  return `${m.name || ''} ${ud.ph || ''} ${ud.gmodTag || ''}`;
}

// Convert one material to Source-style shading. Returns true when it changed.
export function gmodMaterial(m) {
  if (!m || !m.userData) { if (m) m.userData = {}; }
  if (!m || m.userData.gmodDone) return false;
  if (m.isMeshBasicMaterial || m.isMeshNormalMaterial || m.isSpriteMaterial || m.isPointsMaterial || m.isShaderMaterial || m.isLineBasicMaterial) {
    m.userData.gmodDone = true;
    return false;
  }
  if (m.isMeshPhongMaterial) {
    // Classic Source $phong: broad, dim highlight.
    if (m.specular && m.specular.isColor) m.specular.multiplyScalar(0.28);
    m.shininess = Math.min(m.shininess == null ? 24 : m.shininess, 24);
    m.userData.gmodClass = 'phong';
    m.userData.gmodDone = true;
    m.needsUpdate = true;
    return true;
  }
  if (!m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) return false;

  const tag = materialTag(m);
  const emissive = (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05 && (m.emissiveIntensity == null ? 1 : m.emissiveIntensity) > 0.35) || !!m.emissiveMap;
  const lightLike = /light|lamp|bulb/i.test(tag);
  // Emissive surfaces (screens, signs, lamps) are never glass even if their name matches.
  const glassy = !emissive && ((!lightLike && GLASS_RE.test(tag)) || (m.transparent && (m.opacity == null ? 1 : m.opacity) < 0.82 && !lightLike));
  const metally = !glassy && !emissive && METAL_RE.test(tag);

  // Nearly-opaque BLEND materials (Source $alphatest props exported with opacity 0.99, cut-out PNG
  // sheets like metal panels, fences, signs, vending machines) are cut-outs, not translucent glass:
  // render them alpha-tested so they write depth and cast shadows. Real glass, soft decals and
  // energy shields keep alpha blending.
  if (m.transparent && !glassy && (m.opacity == null ? 1 : m.opacity) >= 0.98 && !/powershield|paintswatch|graffiti|decal/i.test(tag)) {
    m.transparent = false;
    m.alphaTest = Math.max(m.alphaTest || 0, 0.5);
    m.depthWrite = true;
  }

  if (glassy) {
    m.userData.gmodClass = 'glass';
    m.metalnessMap = null;
    m.roughnessMap = null;
    m.metalness = Math.min(m.metalness == null ? 0 : m.metalness, 0.12);
    const r = /water/i.test(tag) ? 0.07 : 0.1;
    m.roughness = THREE.MathUtils.clamp(m.roughness == null ? r : m.roughness, 0.04, 0.32);
    // scene.environmentIntensity is 0.3 by default (interior maps can lower it via
    // root.userData.envIntensity), so this is ~0.6-0.9 effective: reflections stay on glass/water.
    m.envMapIntensity = /water/i.test(tag) ? 2.2 : 3.0;
  } else if (emissive) {
    // Light fixtures / signs keep their glow; just make sure the housing is matte.
    m.userData.gmodClass = 'emissive';
    m.metalnessMap = null;
    m.metalness = 0;
    m.envMapIntensity = 0.06;
    if (m.isMeshPhysicalMaterial) { m.clearcoat = 0; m.sheen = 0; m.iridescence = 0; }
  } else {
    m.userData.gmodClass = metally ? 'metal' : 'matte';
    m.metalnessMap = null;
    m.roughnessMap = null;
    m.metalness = 0;
    m.roughness = metally ? 0.6 : 0.9;
    // scene.environmentIntensity 0.3 (default) -> 0.012 (matte) / 0.09 (metal): no studio-room chrome.
    m.envMapIntensity = metally ? 0.3 : 0.04;
    if (m.isMeshPhysicalMaterial) { m.clearcoat = 0; m.sheen = 0; m.iridescence = 0; m.transmission = 0; }
  }
  m.userData.gmodDone = true;
  m.needsUpdate = true;
  return true;
}

// Walk the built environment (all maps) and convert every material.
export function gmodScene(root, scene) {
  installGmodShading();
  const seen = new Set();
  let changed = 0;
  if (root && typeof root.traverse === 'function') {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        if (gmodMaterial(m)) changed++;
      }
    });
  }
  if (scene) {
    // The PMREM studio probe in main.js makes every PBR surface look like chrome.
    // Mute it globally; glass/water/metal opt back in through envMapIntensity above.
    scene.environmentIntensity = 0.3;
  }
  return { materials: seen.size, changed };
}

// Outdoor sun/moon: real directional shadows so light stops at walls (Source lightmaps).
export function configureSunShadow(light, half = 36, opts = {}) {
  if (!light || !light.isDirectionalLight) return light;
  light.castShadow = true;
  const size = opts.mapSize || 2048;
  if (light.shadow.mapSize) light.shadow.mapSize.set(size, size);
  const cam = light.shadow.camera;
  cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
  cam.near = opts.near == null ? 1 : opts.near;
  cam.far = opts.far == null ? half * 3 + 140 : opts.far;
  cam.updateProjectionMatrix();
  light.shadow.bias = opts.bias == null ? -0.0006 : opts.bias;
  light.shadow.normalBias = opts.normalBias == null ? 0.05 : opts.normalBias;
  light.shadow.radius = 2;
  light.userData.gmodShadow = true;
  return light;
}

// Call once per buildEnvironment() (and again from main.js after renderer/scene creation).
// Configures the renderer for Source-like output and asks for one fresh shadow bake.
export function applyGmodRenderer(renderer, scene) {
  installGmodShading();
  if (scene) scene.environmentIntensity = 0.3;
  if (!renderer) return null;
  try {
    // Source renders linear LDR and clips highlights; no filmic ACES roll-off.
    renderer.toneMapping = THREE.LinearToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (renderer.shadowMap) {
      // Adaptive quality may drop low-end / software-GL browsers to lite level 3 at boot;
      // keep shadows off there so a map switch (which re-runs this) cannot re-enable them.
      const aotl = (typeof window !== 'undefined') ? window.__AOTL : null;
      const slow = !!(aotl && aotl.autoLite);
      renderer.shadowMap.enabled = !slow;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      // Static maps: render the shadow map once per build instead of every frame.
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = !slow;
    }
  } catch (err) {
    console.warn('[gmodLook] renderer setup failed', err);
  }
  return renderer;
}

// Force one more shadow bake (e.g. after an async GLB map finishes loading).
export function requestShadowBake() {
  try {
    const aotl = typeof window !== 'undefined' ? window.__AOTL : null;
    const r = aotl ? aotl.renderer : null;
    if (aotl && aotl.autoLite) return; // lite level 3: shadows stay off on slow browsers
    if (r && r.shadowMap) {
      r.shadowMap.enabled = true;
      r.shadowMap.needsUpdate = true;
    }
  } catch { /* ignore */ }
}

// Dynamic layers (actors, orbs, pooled FX) must never cast into the map shadow map. That map is
// baked once per build (applyGmodRenderer sets shadowMap.autoUpdate = false), so a casting mesh
// that appears or moves after a bake would leave a frozen ghost shadow behind on the next bake
// (mid-game map switch, late GLB load). Call this on every dynamic group before adding it.
export function disableCastShadow(root) {
  if (root && typeof root.traverse === 'function') {
    root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }
  return root;
}
