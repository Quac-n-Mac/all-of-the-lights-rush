// GM_MALLPARKING converter: textureless Sketchfab glTF -> FULL, recentred runtime GLB.
// Usage: node tools/mallparking/convert.mjs [--no-textures]
// Reads  import/mallparking/gltf/untitled.gltf + untitled.bin
// Writes public/models/mallparking.glb (+ import/mallparking/stats.json)
// Textures (optional): public/models/mallparking/textures/manifest.json.
//
// Keeps EVERY visible prop and floor of the source map (cars, shelves, pallets, chairs,
// ceiling lights, pipes, electrical boxes, garbage, lower level...). Only invisible brushes
// (toolsnodraw / toolsinvisible), ragdoll debris and overlay decals are dropped.
// Repeated prop meshes are written as EXT_mesh_gpu_instancing nodes (huge size/CPU win);
// single-use meshes are merged into one static primitive per material.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'import/mallparking/gltf');
const OUT_GLB = path.join(ROOT, 'public/models/mallparking.glb');
const MANIFEST = path.join(ROOT, 'public/models/mallparking/textures/manifest.json');
const STATS = path.join(ROOT, 'import/mallparking/stats.json');
const NO_TEX = process.argv.includes('--no-textures');

const gltf = JSON.parse(fs.readFileSync(path.join(SRC, 'untitled.gltf'), 'utf8'));
const bin = fs.readFileSync(path.join(SRC, 'untitled.bin'));
const nodes = gltf.nodes, meshes = gltf.meshes, acc = gltf.accessors, bvs = gltf.bufferViews, mats = gltf.materials;

// Fixed recentre frame (kept identical to the first integration so collision/POI data stays valid):
// main walkable floor = source y 1.3 -> 0, source bounds x -86.08..57.6, z -40.96..37.12 centred.
const OFF = [14.24, -1.3, 1.92];

// ---- what to drop (only invisible / debris) ----
function matName(mi) { return mi == null ? '' : (mats[mi] && mats[mi].name) || ''; }
function shouldDrop(nodeName, mi) {
  if (nodeName.startsWith('prop_ragdoll') || nodeName.startsWith('overlay')) return true;
  const mn = matName(mi);
  if (mn === 'materials/tools/toolsnodraw' || mn === 'materials/tools/toolsinvisible') return true;
  return false;
}

// ---- unresolved "?.vmt" props: map the prop mesh name to a real material from the texture manifest ----
const PROP_MATS = [
  [/pallet_stack01|insulationroll/i, 'materials/models/props/de_vertigo/wood_pallet_01'],
  [/plastic_chair/i, 'materials/models/props_c17/chair_office01a'],
  [/shelvinggrocery|shelvingstore/i, 'materials/props/metallockers004a'],
  [/warehouse_shelf/i, 'materials/wood/woodshelf002a'],
  [/trashcluster/i, 'materials/models/props_junk/garbage002a_01'],
  [/trashcankitchen/i, 'materials/models/props_junk/garbage001a_01'],
  [/garbage_/i, 'materials/models/props_junk/plastic_junk001a'],
  [/electrical_?box/i, 'materials/models/props_lab/powerbox001'],
  [/handtruck|hotel_cart/i, 'materials/models/props_junk/pushcart01a'],
  // Vehicle body materials: the texture builder generates painted van / box-truck panels for these.
  [/econoline1/i, 'materials/overlays/urban_paintswatch_04a'],
  [/boxtruck/i, 'materials/overlays/urban_paintswatch_03a'],
  [/roll-up_door/i, 'materials/parking_lot/warehousedoor'],
  [/food_stack|box_stack/i, 'materials/models/props_junk/cardboard_boxes001a'],
  [/cable_|electric_cables/i, 'materials/models/props_lab/server_wires'],
  [/grocerystorechiller/i, 'materials/parking_lot/storechiller'],
  [/paintbucket|mopbucket|checkout|ladder_office/i, 'materials/props/metalbox005a'],
  [/cashregister|copymachine|printer/i, 'materials/models/props_lab/powerbox001'],
  [/securitysystems/i, 'materials/models/props_lab/security_sheet'],
  [/snack_machine_glass/i, 'materials/glass/glasswindow031b'],
  [/snack_machine/i, 'materials/parking_lot/vending'],
  [/atm01/i, 'materials/parking_lot/vending2'],
  [/refrigerator|waterheater|microwave|kitchen_vent/i, 'materials/models/props_wasteland/prisonkitchen01'],
  [/firehosebox/i, 'materials/parking_lot/extingusher'],
  [/sheetrock/i, 'materials/plaster/sheetrock02'],
  [/pylon/i, 'materials/concrete/concretewall022a'],
  [/plastic_strip/i, 'materials/glass/glasswindow031b'],
  [/mallparking\/sign/i, 'materials/parking_lot/storeguidance'],
  [/dryer_box|washer_box/i, 'materials/models/props_junk/cardboard_boxes001a'],
  [/metal_window/i, 'materials/glass/glasswindow031b'],
];
function propKey(meshName) {
  for (const [re, key] of PROP_MATS) if (re.test(meshName)) return key;
  return 'props/generic';
}
const CEIL_LIGHT_SRC = 'materials/models/props_wasteland/prison_objects004_on';
const CEIL_LIGHT_KEY = 'lights/ceiling_fluorescent';
function matKeyFor(mi, meshName) {
  const mn = matName(mi);
  if (mn === '?.vmt') return propKey(meshName || '');
  if (mn === CEIL_LIGHT_SRC) return CEIL_LIGHT_KEY;
  return mn || 'misc/unknown';
}

// ---- accessor reading ----
const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function readRaw(idx) {
  const a = acc[idx];
  const bv = bvs[a.bufferView];
  const [Ctor, cs] = COMP[a.componentType];
  const nc = NCOMP[a.type];
  const stride = bv.byteStride || cs * nc;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Ctor(a.count * nc);
  if (stride === cs * nc && (base % cs) === 0) {
    const src = new Uint8Array(bin.buffer, bin.byteOffset + base, a.count * cs * nc);
    out.set(new Ctor(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength)));
  } else {
    for (let i = 0; i < a.count; i++) {
      const off = base + i * stride;
      for (let c = 0; c < nc; c++) {
        const p = off + c * cs;
        let v;
        if (a.componentType === 5126) v = bin.readFloatLE(p);
        else if (a.componentType === 5123) v = bin.readUInt16LE(p);
        else if (a.componentType === 5125) v = bin.readUInt32LE(p);
        else if (a.componentType === 5121) v = bin.readUInt8(p);
        else if (a.componentType === 5122) v = bin.readInt16LE(p);
        else v = bin.readInt8(p);
        out[i * nc + c] = v;
      }
    }
  }
  return out;
}
const rawCache = new Map();
function raw(idx) { let r = rawCache.get(idx); if (!r) { r = readRaw(idx); rawCache.set(idx, r); } return r; }
function readFloats(idx, nc) {
  const a = acc[idx];
  const r = raw(idx);
  if (a.componentType === 5126) return r;
  const out = new Float32Array(r.length);
  const norm = a.normalized ? (a.componentType === 5121 ? 255 : a.componentType === 5123 ? 65535 : 1) : 1;
  for (let i = 0; i < r.length; i++) out[i] = r[i] / norm;
  return out;
}
function readIndices(idx) {
  const a = acc[idx];
  const r = raw(idx);
  if (a.componentType === 5125) return r;
  const out = new Uint32Array(r.length);
  for (let i = 0; i < r.length; i++) out[i] = r[i];
  return out;
}

// ---- matrices (column-major, same layout as glTF) ----
function localMatrix(n) {
  if (n.matrix) return n.matrix.slice();
  const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - z * w), r02 = 2 * (x * z + y * w);
  const r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - x * w);
  const r20 = 2 * (x * z - y * w), r21 = 2 * (y * z + x * w), r22 = 1 - 2 * (x * x + y * y);
  return [
    r00 * s[0], r10 * s[0], r20 * s[0], 0,
    r01 * s[1], r11 * s[1], r21 * s[1], 0,
    r02 * s[2], r12 * s[2], r22 * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function decompose(m) {
  const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[4], m[5], m[6]) || 1, sz = Math.hypot(m[8], m[9], m[10]) || 1;
  const m00 = m[0] / sx, m10 = m[1] / sx, m20 = m[2] / sx;
  const m01 = m[4] / sy, m11 = m[5] / sy, m21 = m[6] / sy;
  const m02 = m[8] / sz, m12 = m[9] / sz, m22 = m[10] / sz;
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  const ql = Math.hypot(x, y, z, w) || 1;
  return { t: [m[12] + OFF[0], m[13] + OFF[1], m[14] + OFF[2]], r: [x / ql, y / ql, z / ql, w / ql], s: [sx, sy, sz] };
}
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ---- pass 1: collect kept node/mesh uses (world matrices) ----
const meshUses = new Map(); // meshIndex -> [{ wm, nodeName }]
const stack = gltf.scenes[gltf.scene || 0].nodes.map((i) => [i, IDENT]);
while (stack.length) {
  const [ni, pm] = stack.pop();
  const n = nodes[ni];
  const wm = mul(pm, localMatrix(n));
  if (n.mesh != null) {
    const mesh = meshes[n.mesh];
    let any = false;
    for (const p of mesh.primitives) {
      if (p.mode != null && p.mode !== 4) continue;
      if (shouldDrop(n.name || '', p.material)) continue;
      any = true;
    }
    if (any) {
      let arr = meshUses.get(n.mesh);
      if (!arr) { arr = []; meshUses.set(n.mesh, arr); }
      arr.push({ wm, nodeName: n.name || '' });
    }
  }
  for (const c of n.children || []) stack.push([c, wm]);
}

// ---- pass 2: split into instanced meshes (>=2 uses) and static merged groups (1 use) ----
const instanced = []; // { meshIndex, uses, meshName, prims:[{ p, key }] }
const groups = new Map(); // key -> { pos:[], nrm:[], uv:[], idx:[], vcount }
function groupFor(key) {
  let g = groups.get(key);
  if (!g) { g = { key, pos: [], nrm: [], uv: [], idx: [], vcount: 0 }; groups.set(key, g); }
  return g;
}
let droppedNodes = 0, droppedPrims = 0;
const dropCounter = { get: 0 };
for (const [mi, uses] of meshUses) {
  const mesh = meshes[mi];
  const meshName = mesh.name || uses[0].nodeName || '';
  const prims = [];
  for (const p of mesh.primitives) {
    if (p.mode != null && p.mode !== 4) continue;
    if (shouldDrop(uses[0].nodeName || '', p.material) && uses.every((u) => shouldDrop(u.nodeName || '', p.material))) { droppedPrims++; continue; }
    prims.push({ p, key: matKeyFor(p.material, meshName) });
  }
  if (!prims.length) continue;
  if (uses.length >= 2) {
    instanced.push({ meshIndex: mi, uses, meshName, prims });
    continue;
  }
  // single-use mesh: transform to world and merge into its material group
  const wm = uses[0].wm;
  const a00 = wm[0], a01 = wm[4], a02 = wm[8], a10 = wm[1], a11 = wm[5], a12 = wm[9], a20 = wm[2], a21 = wm[6], a22 = wm[10];
  const det = a00 * (a11 * a22 - a12 * a21) - a01 * (a10 * a22 - a12 * a20) + a02 * (a10 * a21 - a11 * a20);
  let n00 = 1, n01 = 0, n02 = 0, n10 = 0, n11 = 1, n12 = 0, n20 = 0, n21 = 0, n22 = 1;
  if (Math.abs(det) > 1e-12) {
    const id = 1 / det;
    n00 = (a11 * a22 - a12 * a21) * id; n01 = (a02 * a21 - a01 * a22) * id; n02 = (a01 * a12 - a02 * a11) * id;
    n10 = (a12 * a20 - a10 * a22) * id; n11 = (a00 * a22 - a02 * a20) * id; n12 = (a02 * a10 - a00 * a12) * id;
    n20 = (a10 * a21 - a11 * a20) * id; n21 = (a01 * a20 - a00 * a21) * id; n22 = (a00 * a11 - a01 * a10) * id;
  }
  for (const { p, key } of prims) {
    const g = groupFor(key);
    const pos = readFloats(p.attributes.POSITION, 3);
    const nrm = p.attributes.NORMAL != null ? readFloats(p.attributes.NORMAL, 3) : null;
    const uv = p.attributes.TEXCOORD_0 != null ? readFloats(p.attributes.TEXCOORD_0, 2) : null;
    const idx = p.indices != null ? readIndices(p.indices) : null;
    const vc = pos.length / 3;
    const localMap = new Int32Array(vc).fill(-1);
    const triCount = idx ? idx.length / 3 : vc / 3;
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 3; k++) {
        const vi = idx ? idx[t * 3 + k] : t * 3 + k;
        let ni = localMap[vi];
        if (ni === -1) {
          ni = g.vcount++;
          localMap[vi] = ni;
          const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2];
          g.pos.push(
            wm[0] * x + wm[4] * y + wm[8] * z + wm[12] + OFF[0],
            wm[1] * x + wm[5] * y + wm[9] * z + wm[13] + OFF[1],
            wm[2] * x + wm[6] * y + wm[10] * z + wm[14] + OFF[2],
          );
          if (nrm) {
            const nx = nrm[vi * 3], ny = nrm[vi * 3 + 1], nz = nrm[vi * 3 + 2];
            const tx = n00 * nx + n01 * ny + n02 * nz, ty = n10 * nx + n11 * ny + n12 * nz, tz = n20 * nx + n21 * ny + n22 * nz;
            const l = Math.hypot(tx, ty, tz) || 1;
            g.nrm.push(tx / l, ty / l, tz / l);
          } else g.nrm.push(0, 1, 0);
          if (uv) g.uv.push(uv[vi * 2], uv[vi * 2 + 1]); else g.uv.push(0, 0);
        }
        g.idx.push(ni);
      }
    }
  }
}
console.log('meshes used', meshUses.size, 'instanced meshes', instanced.length, 'instances', instanced.reduce((s, m) => s + m.uses.length, 0), 'static groups', groups.size);

// ---- bounds (world, recentred) ----
const bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
function growBox(wx, wy, wz) {
  if (wx < bmin[0]) bmin[0] = wx; if (wy < bmin[1]) bmin[1] = wy; if (wz < bmin[2]) bmin[2] = wz;
  if (wx > bmax[0]) bmax[0] = wx; if (wy > bmax[1]) bmax[1] = wy; if (wz > bmax[2]) bmax[2] = wz;
}
{
  const p = [0, 0, 0];
  for (const g of groups.values()) for (let i = 0; i < g.pos.length; i += 3) growBox(g.pos[i], g.pos[i + 1], g.pos[i + 2]);
  for (const im of instanced) {
    const a = acc[im.prims[0].p.attributes.POSITION];
    if (!a.min || !a.max) continue;
    for (const u of im.uses) {
      const wm = u.wm;
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) for (let cz = 0; cz < 2; cz++) {
        const x = cx ? a.max[0] : a.min[0], y = cy ? a.max[1] : a.min[1], z = cz ? a.max[2] : a.min[2];
        growBox(wm[0] * x + wm[4] * y + wm[8] * z + wm[12] + OFF[0], wm[1] * x + wm[5] * y + wm[9] * z + wm[13] + OFF[1], wm[2] * x + wm[6] * y + wm[10] * z + wm[14] + OFF[2]);
      }
    }
  }
}
console.log('bounds', bmin.map((v) => +v.toFixed(2)), bmax.map((v) => +v.toFixed(2)));

// ---- materials ----
let manifest = null;
if (!NO_TEX && fs.existsSync(MANIFEST)) {
  try {
    const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    manifest = m.materials || m;
    console.log('manifest loaded:', Object.keys(manifest).length, 'entries');
  } catch (e) { console.warn('manifest parse failed', e.message); }
}
const VIRTUAL = {
  // Use the real gm_mallparking ceiling-light texture from the original Source pack (mp-materials).
  [CEIL_LIGHT_KEY]: { file: 'parking_lot_ceilingtilea_light.jpg', color: '#bdbeb6', roughness: 0.45, metalness: 0.0, opacity: 1, emissive: '#fff2cf', emissiveIntensity: 1.25 },
};
function hexToRgb(h) {
  if (Array.isArray(h)) return h.length === 4 ? h : [h[0], h[1], h[2], 1];
  if (typeof h === 'string') {
    const s = h.replace('#', '');
    const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  return null;
}
function heuristic(key) {
  const k = key.toLowerCase();
  const out = { color: [0.62, 0.62, 0.6, 1], rough: 0.85, metal: 0.0, alpha: 1 };
  if (/glass/.test(k)) { out.color = [0.62, 0.74, 0.8, 1]; out.rough = 0.12; out.metal = 0.0; out.alpha = 0.32; out.glass = true; }
  else if (/concrete|cement|plaster|sheetrock|brick|stone|rock|stucco/.test(k)) { out.color = [0.62, 0.61, 0.58, 1]; out.rough = 0.9; out.metal = 0.0; }
  else if (/asphalt|road|tarmac/.test(k)) { out.color = [0.2, 0.2, 0.21, 1]; out.rough = 0.95; out.metal = 0.0; }
  else if (/floor|tile|linoleum/.test(k)) { out.color = [0.55, 0.55, 0.54, 1]; out.rough = 0.78; out.metal = 0.03; }
  else if (/metal|steel|iron|pipe|grate|truss|fence|vent|duct|locker|door/.test(k)) { out.color = [0.5, 0.52, 0.54, 1]; out.rough = 0.55; out.metal = 0.45; }
  else if (/wood|timber|plank/.test(k)) { out.color = [0.45, 0.33, 0.22, 1]; out.rough = 0.8; out.metal = 0.0; }
  else if (/light|lamp|bulb|neon|screen|sign|vending|storefront/.test(k)) { out.color = [0.85, 0.82, 0.7, 1]; out.rough = 0.5; out.metal = 0.0; out.emissive = [0.35, 0.32, 0.22]; }
  else if (/generic/.test(k)) { out.color = [0.55, 0.56, 0.58, 1]; out.rough = 0.7; out.metal = 0.15; }
  return out;
}
const glbMaterials = [];
const matIndex = new Map();
const images = [], textures = [];
const texByFile = new Map();
const ALPHA_TEST = /fence|grate|rail|truss|gate|chain|mesh|alpha/i;
const BLEND = /glass|window|decal|storefront|sign|banner|billboard|powershield/i;
function materialFor(key) {
  let idx = matIndex.get(key);
  if (idx !== undefined) return idx;
  const h = heuristic(key);
  let color = h.color.slice();
  let rough = h.rough, metal = h.metal, alpha = 1;
  let emissive = h.emissive || null, emissiveIntensity = emissive ? 1 : 0;
  let texUri = null;
  const ent = VIRTUAL[key] || (manifest && (manifest[key] || (key === 'props/generic' ? manifest['?.vmt'] : null) || manifest[key.replace(/^materials\//, '')]));
  if (ent) {
    if (ent.file) texUri = 'mallparking/textures/' + ent.file.replace(/^.*\//, '');
    if (ent.color != null) { const c = hexToRgb(ent.color); if (c) color = c; }
    if (ent.roughness != null) rough = ent.roughness;
    if (ent.metalness != null) metal = ent.metalness;
    if (ent.opacity != null) alpha = ent.opacity;
    if (ent.emissive) { const e = hexToRgb(ent.emissive); if (e) { emissive = e; emissiveIntensity = ent.emissiveIntensity != null ? ent.emissiveIntensity : 1; } }
  }
  let alphaMode, alphaCutoff;
  const baseColor = texUri ? [1, 1, 1, alpha] : [color[0], color[1], color[2], alpha];
  if (texUri && texUri.endsWith('.png')) {
    if (ALPHA_TEST.test(key) && !BLEND.test(key)) { alphaMode = 'MASK'; alphaCutoff = 0.35; }
    else if (BLEND.test(key) || alpha < 1) alphaMode = 'BLEND';
  } else if (alpha < 1) alphaMode = 'BLEND';
  if (h.glass && !ent) { alphaMode = 'BLEND'; alpha = h.alpha; }
  metal = Math.max(0, Math.min(0.75, metal));
  const m = {
    name: key.replace(/^materials\//, ''),
    pbrMetallicRoughness: { baseColorFactor: baseColor, metallicFactor: metal, roughnessFactor: rough },
    doubleSided: false,
  };
  if (alphaMode) m.alphaMode = alphaMode;
  if (alphaCutoff != null) m.alphaCutoff = alphaCutoff;
  if (alphaMode === 'MASK' || alphaMode === 'BLEND') m.doubleSided = true;
  if (texUri) {
    let ti = texByFile.get(texUri);
    if (ti === undefined) {
      ti = images.length;
      images.push({ uri: texUri });
      textures.push({ source: ti, sampler: 0 });
      texByFile.set(texUri, ti);
    }
    m.pbrMetallicRoughness.baseColorTexture = { index: ti };
    if (emissive) {
      m.emissiveFactor = [Math.min(1, emissive[0] * emissiveIntensity), Math.min(1, emissive[1] * emissiveIntensity), Math.min(1, emissive[2] * emissiveIntensity)];
      m.emissiveTexture = { index: ti };
    }
  } else if (emissive) {
    m.emissiveFactor = [Math.min(1, emissive[0] * emissiveIntensity), Math.min(1, emissive[1] * emissiveIntensity), Math.min(1, emissive[2] * emissiveIntensity)];
  }
  idx = glbMaterials.length;
  glbMaterials.push(m);
  matIndex.set(key, idx);
  return idx;
}

// ---- build binary buffer ----
const chunks = [];
let byteLen = 0;
const bufferViews = [], accessors = [];
function pushView(buf, target) {
  const pad = (4 - (byteLen % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); byteLen += pad; }
  const off = byteLen;
  chunks.push(buf); byteLen += buf.length;
  bufferViews.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(target ? { target } : {}) });
  return bufferViews.length - 1;
}
function pushIdxAccessor(idxArr, target = 34963) {
  let maxI = 0;
  for (let i = 0; i < idxArr.length; i++) if (idxArr[i] > maxI) maxI = idxArr[i];
  const use16 = idxArr.length > 0 && maxI <= 65535;
  const out = use16 ? new Uint16Array(idxArr) : new Uint32Array(idxArr);
  const vIdx = pushView(Buffer.from(out.buffer, out.byteOffset, out.byteLength), target);
  return accessors.push({ bufferView: vIdx, componentType: use16 ? 5123 : 5125, count: out.length, type: 'SCALAR' }) - 1;
}
function pushVecAccessor(arr, type, nc, target = 34962, extra = {}) {
  const f = arr instanceof Float32Array ? arr : new Float32Array(arr);
  const v = pushView(Buffer.from(f.buffer, f.byteOffset, f.byteLength), target);
  return accessors.push({ bufferView: v, componentType: 5126, count: f.length / nc, type, ...extra }) - 1;
}

const glbMeshes = [];
const glbNodes = [];
let storedTris = 0, storedVerts = 0, drawnTris = 0, drawnVerts = 0;
const primitiveFor = (key, posArr, nrmArr, uvArr, idxArr, extraPos) => {
  const pos = posArr instanceof Float32Array ? posArr : new Float32Array(posArr);
  const nrm = nrmArr instanceof Float32Array ? nrmArr : new Float32Array(nrmArr);
  const uv = uvArr instanceof Float32Array ? uvArr : new Float32Array(uvArr);
  const pmin = extraPos || [1e9, 1e9, 1e9], pmax = extraPos ? null : [-1e9, -1e9, -1e9];
  if (!extraPos) {
    for (let i = 0; i < pos.length; i += 3) {
      for (let c = 0; c < 3; c++) { if (pos[i + c] < pmin[c]) pmin[c] = pos[i + c]; if (pos[i + c] > pmax[c]) pmax[c] = pos[i + c]; }
    }
  }
  const aIdx = pushIdxAccessor(idxArr);
  const aPos = pushVecAccessor(pos, 'VEC3', 3, 34962, { min: pmin, ...(pmax ? { max: pmax } : {}) });
  const aNrm = pushVecAccessor(nrm, 'VEC3', 3);
  const aUv = pushVecAccessor(uv, 'VEC2', 2);
  return { attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv }, indices: aIdx, material: materialFor(key), mode: 4 };
};

// --- static merged mesh (single-use geometry) ---
const staticPrims = [];
for (const [key, g] of groups) {
  if (!g.vcount) continue;
  const tris = g.idx.length / 3;
  staticPrims.push(primitiveFor(key, g.pos, g.nrm, g.uv, g.idx));
  storedTris += tris; storedVerts += g.vcount; drawnTris += tris; drawnVerts += g.vcount;
}
if (staticPrims.length) {
  glbMeshes.push({ name: 'gm_mallparking_static', primitives: staticPrims });
  glbNodes.push({ name: 'gm_mallparking_static', mesh: glbMeshes.length - 1 });
}

// --- instanced prop meshes ---
let instancedCount = 0, instanceTotal = 0;
for (const im of instanced) {
  const prims = [];
  let meshTris = 0, meshVerts = 0;
  for (const { p, key } of im.prims) {
    const pos = readFloats(p.attributes.POSITION, 3);
    const nrm = p.attributes.NORMAL != null ? readFloats(p.attributes.NORMAL, 3) : new Float32Array(pos.length);
    const uv = p.attributes.TEXCOORD_0 != null ? readFloats(p.attributes.TEXCOORD_0, 2) : new Float32Array((pos.length / 3) * 2);
    const idx = p.indices != null ? readIndices(p.indices) : Array.from({ length: pos.length / 3 }, (_, i) => i);
    const a = acc[p.attributes.POSITION];
    const extra = a.min && a.max ? a.min.slice() : null;
    // primitiveFor computes min/max from pos when extraPos is null; we already have accessor min/max.
    const prim = primitiveForWithMin(key, pos, nrm, uv, idx, a.min, a.max);
    prims.push(prim);
    meshTris += idx.length / 3; meshVerts += pos.length / 3;
  }
  glbMeshes.push({ name: im.meshName || ('prop_' + im.meshIndex), primitives: prims });
  const meshIdx = glbMeshes.length - 1;
  // instance TRS accessors
  const tArr = new Float32Array(im.uses.length * 3), rArr = new Float32Array(im.uses.length * 4), sArr = new Float32Array(im.uses.length * 3);
  im.uses.forEach((u, i) => {
    const d = decompose(u.wm);
    tArr.set(d.t, i * 3); rArr.set(d.r, i * 4); sArr.set(d.s, i * 3);
  });
  const aT = pushVecAccessor(tArr, 'VEC3', 3, 34962);
  const aR = pushVecAccessor(rArr, 'VEC4', 4, 34962);
  const aS = pushVecAccessor(sArr, 'VEC3', 3, 34962);
  glbNodes.push({
    name: im.meshName || ('prop_' + im.meshIndex),
    mesh: meshIdx,
    extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: aT, ROTATION: aR, SCALE: aS } } },
  });
  instancedCount++; instanceTotal += im.uses.length;
  storedTris += meshTris; storedVerts += meshVerts;
  drawnTris += meshTris * im.uses.length; drawnVerts += meshVerts * im.uses.length;
}

function primitiveForWithMin(key, pos, nrm, uv, idx, pmin, pmax) {
  const posF = pos instanceof Float32Array ? pos : new Float32Array(pos);
  const nrmF = nrm instanceof Float32Array ? nrm : new Float32Array(nrm);
  const uvF = uv instanceof Float32Array ? uv : new Float32Array(uv);
  const aIdx = pushIdxAccessor(idx);
  const aPos = pushVecAccessor(posF, 'VEC3', 3, 34962, { min: Array.from(pmin), max: Array.from(pmax) });
  const aNrm = pushVecAccessor(nrmF, 'VEC3', 3);
  const aUv = pushVecAccessor(uvF, 'VEC2', 2);
  return { attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv }, indices: aIdx, material: materialFor(key), mode: 4 };
}

const pad = (4 - (byteLen % 4)) % 4;
if (pad) { chunks.push(Buffer.alloc(pad)); byteLen += pad; }
const binBuf = Buffer.concat(chunks, byteLen);

const glbJson = {
  asset: { version: '2.0', generator: 'aotl-mallparking-converter (full map + instancing)' },
  extensionsUsed: ['EXT_mesh_gpu_instancing'],
  scene: 0,
  scenes: [{ name: 'gm_mallparking', nodes: glbNodes.map((_, i) => i) }],
  nodes: glbNodes,
  meshes: glbMeshes,
  materials: glbMaterials,
  accessors, bufferViews,
  buffers: [{ byteLength: binBuf.length }],
};
if (images.length) {
  glbJson.images = images;
  glbJson.textures = textures;
  glbJson.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
}
let jsonBuf = Buffer.from(JSON.stringify(glbJson), 'utf8');
const jpad = (4 - (jsonBuf.length % 4)) % 4;
if (jpad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jpad, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546C67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binBuf.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.mkdirSync(path.dirname(OUT_GLB), { recursive: true });
fs.writeFileSync(OUT_GLB, Buffer.concat([header, jh, jsonBuf, bh, binBuf]));

const stats = {
  source: 'import/mallparking/gltf/untitled.gltf',
  glb: 'public/models/mallparking.glb',
  glbBytes: fs.statSync(OUT_GLB).size,
  triangles: drawnTris,
  vertices: drawnVerts,
  storedTriangles: storedTris,
  storedVertices: storedVerts,
  instancedMeshes: instancedCount,
  instances: instanceTotal,
  staticPrimitives: staticPrims.length,
  nodes: glbNodes.length,
  materials: glbMaterials.length,
  textures: images.length,
  sourceBounds: { min: bmin.map((v) => +v.toFixed(3)), max: bmax.map((v) => +v.toFixed(3)) },
  offset: OFF,
  recenteredBounds: {
    min: [bmin[0], bmin[1], bmin[2]].map((v) => +v.toFixed(3)),
    max: [bmax[0], bmax[1], bmax[2]].map((v) => +v.toFixed(3)),
  },
  floorY: 0,
  droppedNodes, droppedPrims,
};
fs.writeFileSync(STATS, JSON.stringify(stats, null, 2));
console.log(JSON.stringify(stats, null, 2));
