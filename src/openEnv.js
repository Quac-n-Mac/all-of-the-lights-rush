// Bespoke scene builder for the big open maps (MUNCI WOODS, GREAT PLAINS, SALT FLATS).
// Everything is instanced/merged and uses flat procedural colours, so the huge 384 m fields stay
// light on Chromebook-class machines: one ground plane, a gradient sky dome, a sun rig and a few
// InstancedMeshes for the sparse trees / rocks / hay bales / cacti.
import * as THREE from 'three';
import { configureSunShadow } from './gmodLook.js';

function hash01(i, salt = 0) {
  let x = (i * 374761393 + salt * 668265263) >>> 0;
  x = (x ^ (x >>> 13)) >>> 0;
  x = Math.imul(x, 1274126177) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function collect(props, type, includeRing) {
  const out = [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (p.t !== type) continue;
    if (!!p.ring !== includeRing) continue;
    out.push({ ...p, index: i });
  }
  return out;
}

export function buildOpenMap(root, anim, scene, map, lights) {
  const data = (map && map.open) || {};
  const S = (map && map.size) || 384;
  const H = S / 2;
  const kind = data.kind || 'forest';
  const addLight = (l) => { scene.add(l); lights.push(l); return l; };
  const props = Array.isArray(data.props) ? data.props : [];
  const sky = data.sky || { top: '#2a66ad', mid: '#7db3e4', horizon: '#dbe8c4', bottom: '#c9dcae' };
  const fog = data.fog || { color: sky.horizon, near: 130, far: 420 };

  root.userData.envIntensity = 0.62;

  // ---- Sky dome (vertex colour gradient) + sun disc ----
  {
    const R = Math.min(720, S * 1.55);
    const geo = new THREE.SphereGeometry(R, 32, 16);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cTop = new THREE.Color(sky.top), cMid = new THREE.Color(sky.mid);
    const cHor = new THREE.Color(sky.horizon), cBot = new THREE.Color(sky.bottom);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / R;
      if (ny >= 0.28) tmp.copy(cMid).lerp(cTop, Math.min(1, (ny - 0.28) / 0.72));
      else if (ny >= 0) tmp.copy(cHor).lerp(cMid, ny / 0.28);
      else tmp.copy(cBot).lerp(cHor, Math.max(0, 1 + ny * 4));
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false,
    }));
    dome.frustumCulled = false; dome.renderOrder = -10;
    root.add(dome);
    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(kind === 'forest' ? 13 : 19, 24),
      new THREE.MeshBasicMaterial({ color: kind === 'salt' ? 0xfff6de : 0xfff1cc, fog: false, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false }),
    );
    sunDisc.position.set(-H * 0.38, H * 0.78, -H * 0.3);
    sunDisc.lookAt(0, 0, 0);
    root.add(sunDisc);
  }

  // ---- Fog + background ----
  scene.background = new THREE.Color(fog.color);
  scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);

  // ---- Daylight rig ----
  const sunTint = kind === 'forest' ? 0xfff0cf : kind === 'salt' ? 0xfff4dc : 0xfff3da;
  const skyTint = kind === 'forest' ? 0xa8c8e8 : 0xbcd8ff;
  const groundTint = kind === 'forest' ? 0x34452c : kind === 'salt' ? 0x9b8965 : 0x5a6b3b;
  addLight(new THREE.HemisphereLight(skyTint, groundTint, kind === 'salt' ? 1.08 : 1.0));
  addLight(new THREE.AmbientLight(0xbfcfe0, 0.24));
  const sun = addLight(new THREE.DirectionalLight(sunTint, kind === 'salt' ? 2.55 : 2.3));
  sun.position.set(-H * 0.34, H * 0.64, -H * 0.26);
  sun.target.position.set(0, 0, 0);
  addLight(sun.target);
  configureSunShadow(sun, H + 16, { mapSize: 2048, far: H * 2.4 + 220, normalBias: 0.08 });
  const fill = addLight(new THREE.DirectionalLight(0xa9c6e8, 0.28));
  fill.position.set(H * 0.35, H * 0.2, H * 0.3);
  fill.target.position.set(0, 0, 0);
  addLight(fill.target);

  // ---- Flat ground plane + soft colour patches ----
  const groundMat = new THREE.MeshStandardMaterial({ color: data.ground || '#3b4b31', roughness: 1, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  ground.name = 'open-ground';
  root.add(ground);

  const patchCols = Array.isArray(data.groundPatches) ? data.groundPatches : [];
  if (patchCols.length) {
    const patchGeos = [];
    const COUNT = 30;
    for (let i = 0; i < COUNT; i++) {
      const g = new THREE.CircleGeometry(1, 14);
      g.rotateX(-Math.PI / 2);
      const sx = 8 + hash01(i, 3) * 26, sz = 6 + hash01(i, 7) * 22;
      g.scale(sx, 1, sz);
      g.translate((hash01(i, 11) * 2 - 1) * (H - 24), 0.015 + i * 0.0004, (hash01(i, 17) * 2 - 1) * (H - 24));
      patchGeos.push(g);
    }
    const matByCol = patchCols.map((c) => new THREE.MeshStandardMaterial({
      color: c, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    for (let i = 0; i < patchGeos.length; i++) {
      const m = new THREE.Mesh(patchGeos[i], matByCol[i % matByCol.length]);
      m.receiveShadow = true;
      root.add(m);
    }
  }

  // ---- Instanced scattered props ----
  const dummy = new THREE.Object3D();
  const colTmp = new THREE.Color();
  function makeInstanced(geo, mat, list, place) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      place(list[i], i, dummy);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (place.color) {
        place.color(list[i], i, colTmp);
        mesh.setColorAt(i, colTmp);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  // Trees (trunk + 3 stacked cones) for forest trees, lone plains trees and perimeter trees.
  const trees = collect(props, 'tree', false).concat(collect(props, 'tree', true));
  if (trees.length) {
    const hOf = (p) => (p.ring ? 6.8 : 6.2) * (p.s || 1);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5137, roughness: 0.96, metalness: 0 });
    const trunk = new THREE.CylinderGeometry(0.24, 0.38, 1, 6);
    const placeTrunk = (p, i, d) => {
      const h = hOf(p);
      d.position.set(p.x, h * 0.5, p.z);
      d.rotation.set(p.ring ? 0 : (hash01(i, 5) - 0.5) * 0.06, hash01(i, 2) * 6.28, p.ring ? 0 : (hash01(i, 9) - 0.5) * 0.06);
      d.scale.set((p.s || 1) * 1.25, h, (p.s || 1) * 1.25);
    };
    makeInstanced(trunk, trunkMat, trees, placeTrunk);
    const leafCols = kind === 'forest'
      ? [0x2e4a2b, 0x385a31, 0x264023, 0x426637]
      : [0x4f7a38, 0x5d8b3f, 0x456b32, 0x668f42];
    const coneGeo = new THREE.ConeGeometry(1, 1, 7);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
    for (let layer = 0; layer < 3; layer++) {
      const placeLeaf = (p, i, d) => {
        const h = hOf(p);
        const s = p.s || 1;
        const rad = (layer === 0 ? 2.35 : layer === 1 ? 1.85 : 1.35) * s;
        const lh = (layer === 0 ? 3.2 : layer === 1 ? 2.8 : 2.4) * s;
        d.position.set(p.x, h * (layer === 0 ? 0.5 : layer === 1 ? 0.68 : 0.84), p.z);
        d.rotation.set(0, hash01(i, 13 + layer) * 6.28, 0);
        d.scale.set(rad, lh, rad);
      };
      placeLeaf.color = (p, i, c) => c.setHex(leafCols[(i + layer) % leafCols.length]);
      makeInstanced(coneGeo, leafMat.clone(), trees, placeLeaf);
    }
  }

  // Shrubs (plains perimeter) / perimeter rocks.
  const shrubs = collect(props, 'shrub', true);
  if (shrubs.length) {
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const place = (p, i, d) => {
      const s = (p.s || 1) * 1.5;
      d.position.set(p.x, s * 0.55, p.z);
      d.rotation.set(0, hash01(i, 3) * 6.28, 0);
      d.scale.set(s * 1.25, s * 0.85, s * 1.1);
    };
    place.color = (p, i, c) => c.setHex([0x5d7c3d, 0x6c8a46, 0x4f6d35][i % 3]);
    makeInstanced(geo, shrubMat, shrubs, place);
  }

  // Rocks (scattered + perimeter ring).
  const rocks = collect(props, 'rock', false).concat(collect(props, 'rock', true));
  if (rocks.length) {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0 });
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const place = (p, i, d) => {
      const s = p.ring ? 2.4 * (p.s || 1) : 1.15 * (p.s || 1);
      const h = p.ring ? s * 1.1 : s * 0.8;
      d.position.set(p.x, h * 0.4, p.z);
      d.rotation.set((hash01(i, 4) - 0.5) * 0.5, hash01(i, 6) * 6.28, (hash01(i, 8) - 0.5) * 0.5);
      d.scale.set(s * (0.85 + hash01(i, 12) * 0.5), h, s * (0.85 + hash01(i, 14) * 0.5));
    };
    place.color = (p, i, c) => c.setHex(kind === 'salt' ? [0xb09a74, 0xa18b66, 0xc0a982][i % 3] : [0x7d7c72, 0x8a877b, 0x6e6c63][i % 3]);
    makeInstanced(geo, rockMat, rocks, place);
  }

  // Hay bales (plains).
  const hays = collect(props, 'hay', false);
  if (hays.length) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    const geo = new THREE.CylinderGeometry(0.88, 0.88, 1.25, 12);
    const place = (p, i, d) => {
      const s = p.s || 1;
      d.position.set(p.x, 0.86 * s, p.z);
      d.rotation.set(0, p.ry || 0, Math.PI / 2);
      d.scale.set(s, s, s);
    };
    place.color = (p, i, c) => c.setHex([0xc9ae5c, 0xd4ba68, 0xbda252][i % 3]);
    makeInstanced(geo, mat, hays, place);
  }

  // Cacti (salt flats).
  const cacti = collect(props, 'cactus', false);
  if (cacti.length) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    const geo = new THREE.CylinderGeometry(0.22, 0.3, 1, 6);
    const place = (p, i, d) => {
      const h = 2.3 * (p.s || 1);
      d.position.set(p.x, h * 0.5, p.z);
      d.rotation.set(0, hash01(i, 7) * 6.28, 0);
      d.scale.set(p.s || 1, h, p.s || 1);
    };
    place.color = (p, i, c) => c.setHex([0x4d7549, 0x588154, 0x446a41][i % 3]);
    makeInstanced(geo, mat, cacti, place);
  }

  // Subtle ambient dust/leaf drift (cheap Points, animated).
  {
    const count = kind === 'forest' ? 90 : 55;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (hash01(i, 21) * 2 - 1) * H * 0.95;
      pos[i * 3 + 1] = 1.2 + hash01(i, 23) * 12;
      pos[i * 3 + 2] = (hash01(i, 27) * 2 - 1) * H * 0.95;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: kind === 'salt' ? 0xf5e7c8 : 0xd9e6b0, size: 0.22, transparent: true, opacity: 0.42, depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    root.add(points);
    anim.push((t) => {
      const a = geo.attributes.position;
      for (let i = 0; i < count; i++) {
        a.array[i * 3] += Math.sin(t * 0.25 + i) * 0.0015;
        a.array[i * 3 + 1] += Math.sin(t * 0.4 + i * 1.7) * 0.0012;
      }
      a.needsUpdate = true;
    });
  }
}
