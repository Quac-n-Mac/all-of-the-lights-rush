// PBR + parallax-occlusion materials built from the CC0 Poly Haven texture sets.
// Three.js has no Lumen/Nanite/RTX; this is the closest web equivalent: real
// photographic albedo/normal/roughness/AO maps, a height-map POM shader, and
// environment reflections supplied by the renderer.
import * as THREE from 'three';
import { phTextureSet } from './phAssets.js';

let pomEnabled = true;
const pomPower = { value: 1 };
export function setPOMEnabled(v) { pomEnabled = !!v; }
export function setPOMPower(v) { pomPower.value = Math.max(0, Math.min(1, Number(v) || 0)); }

function cloneTex(tex, repeatX, repeatY) {
  if (!tex) return null;
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = tex.anisotropy;
  t.colorSpace = tex.colorSpace;
  t.needsUpdate = true;
  return t;
}

function applyPOM(material, heightTex, scale) {
  material.userData.pom = { heightTex, scale };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pomHeight = { value: heightTex };
    shader.uniforms.pomScale = { value: scale };
    shader.uniforms.pomPower = pomPower;
    shader.vertexShader = 'varying vec3 vPomWorldPos;\nvarying vec3 vPomNormal;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\n  vPomNormal = normalize(mat3(modelMatrix) * objectNormal);',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vPomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    shader.fragmentShader = 'uniform sampler2D pomHeight;\nuniform float pomScale;\nuniform float pomPower;\nvarying vec3 vPomWorldPos;\nvarying vec3 vPomNormal;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      vec2 pomOffset = vec2(0.0);
      float pomK = pomScale * pomPower;
      if (pomK > 0.0001) {
        vec3 pomN = normalize(vPomNormal);
        vec3 dp1 = dFdx(vPomWorldPos);
        vec3 dp2 = dFdy(vPomWorldPos);
        vec2 duv1 = dFdx(vMapUv);
        vec2 duv2 = dFdy(vMapUv);
        vec3 dp2perp = cross(dp2, pomN);
        vec3 dp1perp = cross(pomN, dp1);
        vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
        vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
        float invmax = inversesqrt(max(dot(T, T), dot(B, B)));
        mat3 TBN = mat3(T * invmax, B * invmax, pomN);
        vec3 V = normalize(cameraPosition - vPomWorldPos);
        vec3 Vt = normalize(transpose(TBN) * V);
        float numLayers = mix(16.0, 5.0, abs(Vt.z));
        float layerStep = 1.0 / numLayers;
        vec2 deltaUv = (Vt.xy / max(abs(Vt.z), 0.25)) * pomK / numLayers;
        vec2 curUv = vMapUv;
        float curDepth = 0.0;
        float sampledDepth = 1.0 - texture2D(pomHeight, curUv).r;
        for (int i = 0; i < 16; i++) {
          if (curDepth >= sampledDepth) break;
          curUv -= deltaUv;
          sampledDepth = 1.0 - texture2D(pomHeight, curUv).r;
          curDepth += layerStep;
        }
        vec2 prevUv = curUv + deltaUv;
        float after = sampledDepth - curDepth;
        float before = (1.0 - texture2D(pomHeight, prevUv).r) - (curDepth - layerStep);
        float w = clamp(after / max(after - before, 1e-4), 0.0, 1.0);
        pomOffset = mix(curUv, prevUv, w) - vMapUv;
      }
      vMapUv += pomOffset;
      #ifdef USE_NORMALMAP
        vNormalMapUv += pomOffset;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv += pomOffset;
      #endif
      #ifdef USE_AOMAP
        vAoMapUv += pomOffset;
      #endif
      #include <map_fragment>
      `,
    );
  };
  material.customProgramCacheKey = () => 'ph-pom-' + scale.toFixed(4);
}

export function makePHMaterial(slug, opts = {}) {
  const set = phTextureSet(slug);
  if (!set || !set.diff) return null;
  const repeat = Array.isArray(opts.repeat) ? opts.repeat : [opts.repeat || 1, opts.repeat || 1];
  const rx = Math.max(0.01, repeat[0]);
  const ry = Math.max(0.01, repeat[1]);
  const map = cloneTex(set.diff, rx, ry);
  const normalMap = cloneTex(set.nor, rx, ry);
  const roughnessMap = cloneTex(set.rough, rx, ry);
  const aoMap = cloneTex(set.ao, rx, ry);
  const heightMap = cloneTex(set.disp, rx, ry);
  if (heightMap) heightMap.repeat.set(1, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color == null ? 0xffffff : opts.color,
    map,
    normalMap: normalMap || null,
    roughnessMap: roughnessMap || null,
    aoMap: aoMap || null,
    // GMOD LOOK defaults: mostly matte diffuse, no studio reflections (the shared gmod pass
    // in gmodLook.js normalises every material again after the map is built).
    roughness: opts.roughness == null ? 0.86 : opts.roughness,
    metalness: opts.metalness == null ? 0.0 : opts.metalness,
    envMapIntensity: opts.envMapIntensity == null ? 0.05 : opts.envMapIntensity,
    side: opts.side || THREE.FrontSide,
  });
  if (normalMap) mat.normalScale.set(opts.normalScale || 1, opts.normalScale || 1);
  if (aoMap) mat.aoMapIntensity = opts.aoIntensity == null ? 1 : opts.aoIntensity;
  if (pomEnabled && heightMap && opts.pom !== false) applyPOM(mat, heightMap, opts.pom == null ? 0.035 : opts.pom);
  mat.userData.ph = slug;
  mat.userData.tile = opts.tile || 2.6;
  return mat;
}

export function makePHFloorMaterial(slug, w, d, opts = {}) {
  const tile = opts.tile || 3.2;
  return makePHMaterial(slug, {
    ...opts,
    repeat: [Math.max(1, w / tile), Math.max(1, d / tile)],
    tile,
  });
}
