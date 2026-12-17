// Static environment builder for the research annex.
// Owns walls, floors, ceilings, props, lockers, signage, lighting and ambience.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getActiveMap, WALL_H, FLOOR_Y } from './map.js';
import { THEME_DATA } from './maps/generated.js';
import { initFeatured } from './featuredEnv.js';
import { buildBigCity } from './bigCity.js';
import { buildMallParking } from './mallParking.js';
import { buildGmConstruct } from './gmConstruct.js';
import { buildGmFlatgrass } from './gmFlatgrass.js';
import { buildOpenMap } from './openEnv.js';
import { applyGmodRenderer, gmodScene, installGmodShading, configureSunShadow } from './gmodLook.js';

const PI = Math.PI;
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// Theme presets + active build context. All builders read B instead of globals,
// so one code path can build any map and be disposed cleanly on a map switch.
// ---------------------------------------------------------------------------
const THEMES = {
  annex: {
    style: 'annex',
    bgTop: '#06080c', bgBottom: '#06080c', fogNear: 32, fogFar: 72,
    corridor: '#1e3a3a', hatchLine: '#ffffff', wall: '#b5ab9c', wallOuter: '#ccd5e0',
    wallHighlight: '#ffffff', label: '#dbe4f0', locker: '#778ba3', accent: '#ffb23e',
    signDark: '#0b0e12', signAccent: '#caa257', lockerColors: [0x4c5a52, 0x4c5a52, 0x633c32, 0x3d5163, 0x4a4f57, 0x5b4a38, 0x46525e, 0x3f5a5c],
  },
  foundry: {
    style: 'foundry',
    bgTop: '#080605', bgBottom: '#1a0e09', fogNear: 24, fogFar: 62,
    corridor: '#24282c', hatchLine: '#ff8a45', wall: '#555b62', wallOuter: '#c4ccd2',
    wallHighlight: '#ffd2a6', label: '#f1e5d7', locker: '#9aa7ad', accent: '#ff6a22',
    signDark: '#140f0b', signAccent: '#ff8f45', lockerColors: [0x4b5258, 0x5a3c2c, 0x3e4a56, 0x4d3d2e, 0x3b454d, 0x57473a, 0x46505a, 0x5a4032],
  },
  atrium: {
    style: 'atrium',
    bgTop: '#070912', bgBottom: '#141b3a', fogNear: 27, fogFar: 68,
    corridor: '#12313a', hatchLine: '#62d8cf', wall: '#a9c9c4', wallOuter: '#d8ebe6',
    wallHighlight: '#9ffcf0', label: '#e4f5f2', locker: '#8fb8b2', accent: '#3ff5d0',
    signDark: '#081218', signAccent: '#62d8cf', lockerColors: [0x2e5c5a, 0x3c6e6a, 0xb9a17c, 0x315d6d, 0x49685a, 0x8d765c, 0x365776, 0x3b6e68],
  },
  mallparking: {
    featured: 'mallparking', fogNear: 26, fogFar: 74,
    bgTop: '#05080a', bgBottom: '#0e1317', signDark: '#101418', signAccent: '#ffb347',
    accent: '#ffb347', lockerColors: [0x6f7f8a, 0x8a6a4a, 0x4f6d7a, 0x7a6a55, 0x56646e, 0x94724a, 0x5d727e, 0x6b5f55],
  },
  construct: {
    featured: 'construct', fogNear: 42, fogFar: 108,
    bgTop: '#6f9cc4', bgBottom: '#eadcc0', signDark: '#1c1a16', signAccent: '#ffb347',
    accent: '#ffb347', lockerColors: [0x8896a2, 0x9c7f52, 0x5f7c8c, 0x7d8668, 0x8a6a55, 0x64808a, 0x9a8a6a, 0x6d7f92],
  },
  backrooms: {
    featured: 'backrooms', fogNear: 22, fogFar: 62,
    bgTop: '#1a1608', bgBottom: '#2a230b', signDark: '#1c1709', signAccent: '#f2d24b',
    accent: '#f2d24b', lockerColors: [0xb9a85c, 0xa89450, 0xc2b06a, 0x9c8a48, 0xbca95a, 0xaa9855, 0xc8b672, 0x9f8d4c],
  },
  bazaar: {
    featured: 'bazaar', fogNear: 26, fogFar: 76,
    bgTop: '#060a1a', bgBottom: '#1a1430', signDark: '#150f0a', signAccent: '#ff9d3c',
    accent: '#ff9d3c', lockerColors: [0xb8743c, 0x8a5a3c, 0xc89a52, 0x9a6a4a, 0x7f5f8a, 0xb85a4a, 0x8a7a4a, 0xa86a3c],
  },
  freight: {
    featured: 'freight', fogNear: 28, fogFar: 82,
    bgTop: '#050912', bgBottom: '#141c2b', signDark: '#0e1218', signAccent: '#ffb347',
    accent: '#ffb347', lockerColors: [0x6f8294, 0x8a6a48, 0x51687a, 0x7a7468, 0x5d6f7a, 0x8f7550, 0x64788a, 0x6a6460],
  },
  bigcity: {
    featured: 'bigcity', fogNear: 75, fogFar: 340,
    bgTop: '#081226', bgBottom: '#22314e', signDark: '#0c1220', signAccent: '#ffd24a',
    accent: '#ffd24a', lockerColors: [0x7a8b9c, 0x9a7a52, 0x5c7488, 0x8a8272, 0x66798a, 0x9a8456, 0x6e8294, 0x74706a, 0x8a6a4a],
  },
  gmmallparking: {
    featured: 'gmmallparking', fogNear: 46, fogFar: 190,
    bgTop: '#2a4a7a', bgBottom: '#e2cfae', signDark: '#101418', signAccent: '#ffb347',
    accent: '#ffb347', lockerColors: [0x6f7f8a, 0x8a6a4a, 0x4f6d7a, 0x7a6a55, 0x56646e, 0x94724a, 0x5d727e, 0x6b5f55],
  },
  gmconstruct: {
    featured: 'gmconstruct', fogNear: 90, fogFar: 420,
    bgTop: '#4a7fc4', bgBottom: '#cfe2f0', signDark: '#0d141c', signAccent: '#8fc7ff',
    accent: '#8fc7ff', lockerColors: [0x7f8f9c, 0x9a7f55, 0x5f7b88, 0x7f8a6a, 0x8a6a55, 0x64808a, 0x9a8a6a, 0x6d7f92],
  },
  gmflatgrass: {
    featured: 'gmflatgrass', fogNear: 150, fogFar: 420,
    bgTop: '#2a5fb0', bgBottom: '#e2ecf4', signDark: '#1c1a16', signAccent: '#ffd24a',
    accent: '#ffb34a', lockerColors: [0x7f8f9c, 0x9a7f55, 0x5f7b88, 0x7f8a6a, 0x8a6a55, 0x64808a, 0x9a8a6a, 0x6d7f92],
  },
  munciforest: {
    featured: 'munciforest', fogNear: 105, fogFar: 360,
    bgTop: '#1f4f78', bgBottom: '#c7dcb6', signDark: '#101a12', signAccent: '#b8e05a',
    accent: '#b8e05a', lockerColors: [0x6a7a58, 0x8a7550, 0x4f6650, 0x7a6a4a, 0x5d7050, 0x88725a, 0x62775c, 0x6e664e],
  },
  greatplains: {
    featured: 'greatplains', fogNear: 150, fogFar: 430,
    bgTop: '#2d6ab3', bgBottom: '#d8e7b8', signDark: '#1a170d', signAccent: '#f0c64f',
    accent: '#e9b949', lockerColors: [0x7e8e68, 0x9a8358, 0x5f7858, 0x8b7a54, 0x6b7f58, 0x967f5c, 0x72845c, 0x7d7354],
  },
  saltflats: {
    featured: 'saltflats', fogNear: 150, fogFar: 435,
    bgTop: '#2a74b8', bgBottom: '#ead9b2', signDark: '#1b160d', signAccent: '#ffcf6a',
    accent: '#ffcf6a', lockerColors: [0x8f866e, 0xa38c62, 0x77725f, 0x9b8660, 0x837c68, 0xa59066, 0x8c8268, 0x96825e],
  },
};
const OPEN_FEATURED = new Set(['munciforest', 'greatplains', 'saltflats']);

// Ten zone themes built on the three architecture styles. Colours, lockers, fog and lamps vary per theme.
for (const [key, data] of Object.entries(THEME_DATA)) {
  if (THEMES[key]) continue;
  const hex = (v) => { try { return new THREE.Color(v).getHex(); } catch { return 0x888888; } };
  THEMES[key] = {
    ...data,
    style: data.style || 'foundry',
    lockerColors: [data.locker, data.wall, data.corridor, data.accent, data.wallOuter, data.locker, data.signAccent, data.wallHighlight].map(hex),
  };
}

let B = null; // active build context

function resolveTheme(map) {
  const id = map && typeof map.theme === 'string' && THEMES[map.theme] ? map.theme : 'annex';
  return id;
}
function themeStyleOf(themeId) {
  const cfg = THEMES[themeId] || THEMES.annex;
  return cfg.style || (THEMES[themeId] ? themeId : 'annex');
}

function toColor(value, fallback) {
  if (value instanceof THREE.Color) return value.clone();
  if (typeof value === 'string' || typeof value === 'number') {
    try { return new THREE.Color(value); } catch { /* fall through */ }
  }
  return new THREE.Color(fallback);
}

function getPalette(map, theme) {
  const p = (map && map.palette) || {};
  const d = THEMES[theme] || THEMES.annex;
  return {
    bgTop: toColor(p.bgTop, d.bgTop),
    bgBottom: toColor(p.bgBottom, d.bgBottom),
    corridor: toColor(p.corridor, d.corridor),
    hatchLine: typeof p.hatchLine === 'string' ? p.hatchLine : d.hatchLine,
    wall: toColor(p.wall, d.wall),
    wallOuter: toColor(p.wallOuter, d.wallOuter),
    wallHighlight: typeof p.wallHighlight === 'string' ? p.wallHighlight : d.wallHighlight,
    label: typeof p.label === 'string' ? p.label : d.label,
    locker: typeof p.locker === 'string' ? p.locker : d.locker,
    accent: toColor(map && map.accent, d.accent),
  };
}

function mapSeed(map, theme) {
  if (theme === 'annex') return 0xA07C0DE;
  const id = String((map && map.id) || theme);
  let h = 0x9e3779b9;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return (h >>> 0) || 0x51f15e;
}

// Deterministic RNG so the building looks the same on every load.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(0xA07C0DE);
const rnd = (a = 1, b) => (b === undefined ? rng() * a : a + rng() * (b - a));
const rint = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

// ---------------------------------------------------------------------------
// Canvas texture helpers
// ---------------------------------------------------------------------------
function canvasTex(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}

function speckle(ctx, w, h, count, colors, minR = 0.6, maxR = 2.4) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = rnd(0.15, 0.7);
    ctx.fillStyle = pick(colors);
    const r = rnd(minR, maxR);
    ctx.beginPath();
    ctx.ellipse(rnd(w), rnd(h), r, r * rnd(0.45, 1.1), rnd(PI), 0, PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function cloudStains(ctx, w, h, count, dark = true) {
  for (let i = 0; i < count; i++) {
    const x = rnd(w), y = rnd(h), r = rnd(30, 130);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, dark ? 'rgba(15,15,18,0.22)' : 'rgba(255,245,225,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function drawPlanks(ctx, s, baseHue, dark = 0) {
  const rows = 6;
  const ph = s / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * ph;
    const light = 27 + rnd(-5, 7) - dark;
    ctx.fillStyle = `hsl(${baseHue + rnd(-4, 4)} ${32 + rnd(-6, 8)}% ${light}%)`;
    ctx.fillRect(0, y, s, ph);
    // grain
    for (let i = 0; i < 34; i++) {
      const gy = y + rnd(ph);
      ctx.strokeStyle = rng() > 0.5 ? `rgba(26,14,6,${rnd(0.06, 0.22)})` : `rgba(255,222,170,${rnd(0.04, 0.12)})`;
      ctx.lineWidth = rnd(0.6, 2);
      ctx.beginPath();
      const off = rnd(30);
      for (let x = -10; x <= s + 10; x += 16) {
        const yy = gy + Math.sin((x + off) * 0.025 + i) * 2.4 + Math.sin((x + off) * 0.07) * 0.8;
        if (x === -10) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
      ctx.closePath();
    }
    // knot
    if (rng() > 0.62) {
      const kx = rnd(s), ky = y + ph * rnd(0.3, 0.7);
      for (let k = 0; k < 4; k++) {
        ctx.strokeStyle = `rgba(35,18,8,${0.25 - k * 0.04})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(kx, ky, 5 + k * 4, 2.5 + k * 2, 0.2, 0, PI * 2);
        ctx.stroke();
      }
    }
    // seam
    ctx.fillStyle = 'rgba(12,8,5,0.72)';
    ctx.fillRect(0, y, s, 2.5);
    // butt joints
    const jx = ((r * 173) % s + rnd(-20, 20) + s) % s;
    ctx.fillRect(jx, y, 2.2, ph);
  }
  cloudStains(ctx, s, s, 8, true);
}

function drawChecker(ctx, s) {
  const n = 4, cs = s / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const even = (x + y) % 2 === 0;
      ctx.fillStyle = even ? '#cfc7b2' : '#1e3a3a';
      ctx.fillRect(x * cs, y * cs, cs, cs);
      // tile variation
      ctx.fillStyle = even ? `rgba(255,250,235,${rnd(0.02, 0.12)})` : `rgba(10,30,32,${rnd(0.05, 0.25)})`;
      ctx.fillRect(x * cs, y * cs, cs, cs);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(x * cs + 3, (y + 1) * cs - 5, cs - 6, 3);
    }
  }
  speckle(ctx, s, s, 550, ['#e8e0cc', '#142829', '#88806f'], 0.8, 3.2);
  cloudStains(ctx, s, s, 10, true);
  ctx.strokeStyle = 'rgba(8,12,12,0.55)'; ctx.lineWidth = 2;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * cs); ctx.lineTo(s, i * cs); ctx.stroke();
  }
  // scuff marks
  for (let i = 0; i < 12; i++) {
    ctx.strokeStyle = `rgba(18,22,22,${rnd(0.08, 0.22)})`; ctx.lineWidth = rnd(1, 3);
    const x = rnd(s), y = rnd(s);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + rnd(-40, 40), y + rnd(-18, 18), x + rnd(-60, 60), y + rnd(-30, 30)); ctx.stroke();
  }
}

function makeSignTexture(title, sub, accent, { w = 512, h = 144, dark = '#0b0e12', align = 'left' } = {}) {
  return canvasTex(w, h, (ctx) => {
    ctx.fillStyle = dark; ctx.fillRect(0, 0, w, h);
    // subtle brushed panel
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(255,255,255,${rnd(0.008, 0.03)})`;
      ctx.fillRect(0, rnd(h), w, rnd(1, 2));
    }
    ctx.fillStyle = accent; ctx.fillRect(0, 0, 10, h); ctx.fillRect(0, h - 5, w, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(22, 18, w - 44, 1);
    ctx.fillStyle = '#f4efe6';
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    const tx = align === 'center' ? w / 2 : 36;
    let fs = Math.round(h * 0.5);
    const fitW = w - (align === 'center' ? 64 : 76);
    ctx.font = `800 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    while (fs > 18 && ctx.measureText(title).width > fitW) {
      fs -= 2;
      ctx.font = `800 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    }
    ctx.fillText(title, tx, h * 0.5 - (sub ? 6 : 0));
    if (sub) {
      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(h * 0.16)}px "JetBrains Mono", monospace`;
      ctx.fillText(sub.toUpperCase(), tx + (align === 'center' ? 0 : 3), h - 26);
    }
    // corner ticks
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(16, 12, w - 32, h - 24);
  }, { repeat: false });
}

function makePosterTexture(kind) {
  return canvasTex(256, 360, (ctx, w, h) => {
    if (kind === 0) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#ffb23e'); g.addColorStop(0.55, '#ff5a2e'); g.addColorStop(1, '#170d1a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#150d12';
      ctx.beginPath(); ctx.arc(w / 2, 148, 68, PI, 0); ctx.fill();
      ctx.fillRect(28, 150, w - 56, 120);
      ctx.fillStyle = '#ffcf66';
      for (let i = 0; i < 17; i++) ctx.fillRect(20 + i * 13.5, 290 + (i % 3) * 6, 6, 44);
      ctx.fillStyle = '#f7f0df'; ctx.textAlign = 'center';
      ctx.font = '800 32px "Barlow Condensed", sans-serif'; ctx.fillText('LIGHTS OUT', w / 2, 44);
      ctx.font = '700 13px "JetBrains Mono", monospace'; ctx.fillText('KEEP THE CORES BURNING', w / 2, 66);
    } else if (kind === 1) {
      ctx.fillStyle = '#0d1b21'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#4dd8ff'; ctx.lineWidth = 3;
      for (let i = 0; i < 9; i++) {
        ctx.beginPath(); ctx.arc(w / 2, 150, 24 + i * 13, 0.15, PI * 1.2); ctx.stroke();
      }
      ctx.fillStyle = '#4dd8ff'; ctx.beginPath(); ctx.arc(w / 2, 150, 26, 0, PI * 2); ctx.fill();
      ctx.fillStyle = '#f4efe6'; ctx.textAlign = 'center';
      ctx.font = '800 42px "Barlow Condensed", sans-serif'; ctx.fillText('DON\'T BLINK', w / 2, 52);
      ctx.fillStyle = '#ff4a2e'; ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('IT ONLY NEEDS ONE LOOK', w / 2, 322);
      ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 2; ctx.strokeRect(14, 14, w - 28, h - 28);
    } else if (kind === 2) {
      ctx.fillStyle = '#12170f'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2b632';
      for (let i = 0; i < 7; i++) {
        ctx.save(); ctx.translate(w / 2, 160); ctx.rotate((i * PI) / 7);
        ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(0, -122); ctx.lineTo(24, -96); ctx.closePath(); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = '#12170f'; ctx.beginPath(); ctx.arc(w / 2, 160, 30, 0, PI * 2); ctx.fill();
      ctx.fillStyle = '#f4efe6'; ctx.textAlign = 'center';
      ctx.font = '800 38px "Barlow Condensed", sans-serif'; ctx.fillText('SECTOR 7', w / 2, 44);
      ctx.fillStyle = '#f2b632'; ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText('ANNEX PERSONNEL ONLY', w / 2, 326);
    } else {
      ctx.fillStyle = '#e9e2d2'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#191b20';
      for (let i = 0; i < 10; i++) ctx.fillRect(0, 250 + i * 14, w, 7);
      ctx.fillStyle = '#c72d21';
      ctx.beginPath(); ctx.moveTo(w / 2, 40); ctx.lineTo(w / 2 + 70, 164); ctx.lineTo(w / 2 - 70, 164); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#191b20'; ctx.textAlign = 'center';
      ctx.font = '800 30px "Barlow Condensed", sans-serif';
      ctx.fillText('QUARANTINE', w / 2, 198);
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText('DO NOT OPEN CONTAINMENT', w / 2, 222);
      ctx.font = '800 56px "Barlow Condensed", sans-serif';
      ctx.fillText('!', w / 2, 112);
    }
    speckle(ctx, w, h, 90, ['#000000', '#ffffff'], 0.5, 1.6);
    // frame shadow
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 10; ctx.strokeRect(0, 0, w, h);
  }, { repeat: false });
}

// ---------------------------------------------------------------------------
// Shared assets, initialised on first buildEnvironment(scene) call
// ---------------------------------------------------------------------------
let TX, MAT, GEO;
const _cachedGeo = new Map();
const _cachedMat = new Map();

function initAssets() {
  if (TX) return;
  rng = mulberry32(0xA07C0DE);

  // ---- textures ----
  TX = {};
  TX.terrazzo = canvasTex(512, 512, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, '#83817a'); g.addColorStop(0.5, '#77766f'); g.addColorStop(1, '#858279');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, s, 2600, ['#c9c2b0', '#595b5e', '#a86a48', '#383c40', '#d8d0be', '#6e8a82'], 0.9, 3.8);
    cloudStains(ctx, s, s, 12, true);
    ctx.strokeStyle = 'rgba(22,22,22,0.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(s / 2 + 2.5, 0); ctx.lineTo(s / 2 + 2.5, s); ctx.moveTo(0, s / 2 + 2.5); ctx.lineTo(s, s / 2 + 2.5); ctx.stroke();
    for (let i = 0; i < 10; i++) {
      ctx.strokeStyle = `rgba(16,16,16,${rnd(0.06, 0.16)})`; ctx.lineWidth = rnd(1, 2.5);
      const x = rnd(s), y = rnd(s);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rnd(-70, 70), y + rnd(-50, 50)); ctx.stroke();
    }
  });
  TX.wood = canvasTex(512, 512, (ctx, s) => drawPlanks(ctx, s, 29, 1));
  TX.woodProp = canvasTex(256, 256, (ctx, s) => drawPlanks(ctx, s, 25, 0));
  TX.concrete = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#63666a'; ctx.fillRect(0, 0, s, s);
    cloudStains(ctx, s, s, 26, true); cloudStains(ctx, s, s, 10, false);
    speckle(ctx, s, s, 1800, ['#8a8d90', '#3d4043', '#75797c', '#2b2d30'], 0.5, 2.6);
    ctx.strokeStyle = 'rgba(20,21,23,0.65)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.stroke();
    // hairline cracks
    for (let c = 0; c < 4; c++) {
      let x = rnd(s), y = rnd(s);
      ctx.strokeStyle = `rgba(18,19,20,${rnd(0.3, 0.55)})`; ctx.lineWidth = rnd(0.8, 1.6);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let i = 0; i < 8; i++) { x += rnd(-26, 26); y += rnd(10, 36); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // oil stains
    for (let i = 0; i < 4; i++) {
      const x = rnd(s), y = rnd(s), r = rnd(18, 55);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(10,11,12,0.38)'); g.addColorStop(0.7, 'rgba(10,11,12,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  TX.carpet = canvasTex(256, 256, (ctx, s) => {
    ctx.fillStyle = '#a4a4a4'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${rnd(0.04, 0.24)})` : `rgba(0,0,0,${rnd(0.05, 0.3)})`;
      const x = rnd(s), y = rnd(s);
      ctx.fillRect(x, y, rnd(1, 2.4), rnd(1, 3));
    }
    for (let y = 0; y < s; y += 16) { ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, y, s, 1); }
    for (let x = 0; x < s; x += 32) { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x, 0, 1, s); }
    cloudStains(ctx, s, s, 6, true);
  });
  TX.checker = canvasTex(512, 512, (ctx, s) => drawChecker(ctx, s));
  TX.tile = canvasTex(512, 512, (ctx, s) => {
    const n = 4, cs = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const l = 57 + rnd(-4, 4);
      ctx.fillStyle = `hsl(${200 + rnd(-6, 6)} 9% ${l}%)`;
      ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
      g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = g; ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      if (rng() > 0.72) {
        ctx.strokeStyle = 'rgba(30,35,40,0.4)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); let px = x * cs + rnd(8, cs - 8), py = y * cs + 6;
        ctx.moveTo(px, py); for (let k = 0; k < 4; k++) { px += rnd(-14, 14); py += rnd(12, 28); ctx.lineTo(px, py); } ctx.stroke();
      }
    }
    ctx.strokeStyle = '#3b4045'; ctx.lineWidth = 6;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, s); ctx.moveTo(0, i * cs); ctx.lineTo(s, i * cs); ctx.stroke(); }
    speckle(ctx, s, s, 450, ['#ffffff', '#1f2428', '#77828b'], 0.5, 2.2);
    cloudStains(ctx, s, s, 8, true);
  });
  TX.plaster = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#b6ad9f'; ctx.fillRect(0, 0, s, s);
    cloudStains(ctx, s, s, 24, true); cloudStains(ctx, s, s, 14, false);
    speckle(ctx, s, s, 900, ['#d4cabb', '#8c8273', '#a59a8a'], 0.5, 2.4);
    // trowel drag marks
    for (let i = 0; i < 24; i++) {
      ctx.strokeStyle = `rgba(255,250,238,${rnd(0.03, 0.08)})`; ctx.lineWidth = rnd(1, 3);
      const y = rnd(s);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(s / 2, y + rnd(-16, 16), s, y + rnd(-8, 8)); ctx.stroke();
    }
  });
  TX.ceiling = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#212429'; ctx.fillRect(0, 0, s, s);
    const n = 4, cs = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      ctx.fillStyle = `rgb(${36 + rint(-5, 6)},${39 + rint(-5, 6)},${44 + rint(-5, 6)})`;
      ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
      for (let k = 0; k < 110; k++) {
        ctx.fillStyle = 'rgba(8,9,11,0.55)';
        ctx.fillRect(x * cs + 10 + rnd(cs - 20), y * cs + 10 + rnd(cs - 20), 2.2, 2.2);
      }
    }
    ctx.strokeStyle = '#111317'; ctx.lineWidth = 7;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, s); ctx.moveTo(0, i * cs); ctx.lineTo(s, i * cs); ctx.stroke(); }
    cloudStains(ctx, s, s, 10, true);
  });
  TX.rug = canvasTex(256, 256, (ctx, s) => {
    ctx.fillStyle = '#3d2f44'; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#b7874d'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, s - 28, s - 28);
    ctx.strokeStyle = '#e0c897'; ctx.lineWidth = 3; ctx.strokeRect(30, 30, s - 60, s - 60);
    ctx.save(); ctx.translate(s / 2, s / 2);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(PI / 4);
      ctx.strokeStyle = i % 2 ? '#a55c48' : '#d6b77c'; ctx.lineWidth = 5;
      ctx.strokeRect(-46 - i * 9, -46 - i * 9, 92 + i * 18, 92 + i * 18);
    }
    ctx.restore();
    speckle(ctx, s, s, 900, ['#1a1320', '#e6d8b8'], 0.5, 1.8);
  }, { repeat: false });
  TX.rug2 = canvasTex(256, 256, (ctx, s) => {
    ctx.fillStyle = '#243a48'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 7; i++) {
      ctx.strokeStyle = i % 2 ? '#d6c7aa' : '#c86a44'; ctx.lineWidth = 4;
      ctx.strokeRect(20 + i * 14, 20 + i * 14, s - 40 - i * 28, s - 40 - i * 28);
    }
    ctx.save(); ctx.translate(s / 2, s / 2); ctx.rotate(PI / 4); ctx.strokeStyle = '#d6c7aa'; ctx.lineWidth = 6; ctx.strokeRect(-40, -40, 80, 80); ctx.restore();
    speckle(ctx, s, s, 700, ['#0d1a22', '#e4d8bf'], 0.5, 1.8);
  }, { repeat: false });
  TX.lightPool = canvasTex(256, 256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  }, { repeat: false });
  TX.softShadow = TX.lightPool;
  TX.screen = canvasTex(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#06232c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(90,225,255,0.22)'; ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.fillStyle = '#52e3ff'; ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('CORE CONTAINMENT', 14, 24);
    ctx.fillStyle = '#ffcb57'; ctx.fillText('ACTIVE: 06 / 30', 14, 44);
    for (let i = 0; i < 9; i++) {
      const bh = 12 + Math.abs(Math.sin(i * 1.7)) * 52;
      ctx.fillStyle = i % 3 === 0 ? '#ff5a3c' : '#4fd6ff';
      ctx.fillRect(16 + i * 24, 132 - bh, 14, bh);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  }, { repeat: false });
  TX.tv = canvasTex(256, 144, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#10151e'); g.addColorStop(0.5, '#ff5a2e'); g.addColorStop(1, '#ffe29c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8,9,14,0.75)';
    ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(70, 60); ctx.lineTo(130, 112); ctx.lineTo(185, 42); ctx.lineTo(w, h); ctx.fill();
    ctx.fillStyle = '#fff3dc'; ctx.font = '800 34px "Barlow Condensed", sans-serif';
    ctx.fillText('ALL OF THE', 14, 42); ctx.fillText('LIGHTS', 14, 74);
    ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.fillStyle = '#52e3ff'; ctx.fillText('LIVE FEED // CAM 07', 16, 96);
    for (let y = 0; y < h; y += 4) { ctx.fillStyle = 'rgba(0,0,0,0.14)'; ctx.fillRect(0, y, w, 1); }
  }, { repeat: false });
  TX.vending = canvasTex(256, 320, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#6fe7ff'); g.addColorStop(0.4, '#1c6fa8'); g.addColorStop(1, '#101824');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b1118'; ctx.fillRect(14, 44, w - 28, 186);
    const cols = ['#ff5a3c', '#ffd45e', '#56e0ff', '#f4efe6', '#8bf07a'];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
      ctx.fillStyle = cols[(r * 2 + c) % cols.length];
      ctx.fillRect(24 + c * 43, 54 + r * 43, 26, 32);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(24 + c * 43, 78 + r * 43, 26, 8);
    }
    ctx.fillStyle = '#f4efe6'; ctx.font = '800 30px "Barlow Condensed", sans-serif'; ctx.fillText('NIGHT FUEL', 14, 34);
    ctx.fillStyle = '#ffe15c'; ctx.fillRect(22, 244, 118, 30);
    ctx.fillStyle = '#111'; ctx.font = '700 15px "JetBrains Mono", monospace'; ctx.fillText('INSERT COIN', 28, 265);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(90, 0); ctx.lineTo(40, h); ctx.lineTo(0, h); ctx.fill();
  }, { repeat: false });
  TX.arcade = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0b0d18'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      if ((i + j + (i * j) % 3) % 2 === 0) { ctx.fillStyle = i % 2 ? '#ffcf4d' : '#ff4a2e'; ctx.fillRect(i * 16 + 2, j * 16 + 2, 12, 12); }
    }
    ctx.fillStyle = '#52e3ff'; for (let i = 0; i < 5; i++) ctx.fillRect(20 + i * 18, 104, 12, 12);
  }, { repeat: false });
  TX.monitorCode = canvasTex(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#07131a'; ctx.fillRect(0, 0, w, h);
    const colors = ['#62e5ff', '#ffd45e', '#f47b62', '#9fe0a2', '#d8dde6'];
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.75;
      const indent = (i % 4) * 14;
      ctx.fillRect(12 + indent, 12 + i * 8, 30 + ((i * 53) % 120), 3.5);
    }
    ctx.globalAlpha = 1;
  }, { repeat: false });

  // ---- multi-map floor + sky textures ----
  TX.steel = canvasTex(512, 512, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, '#565e65'); g.addColorStop(0.5, '#434a50'); g.addColorStop(1, '#5b636a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 280; i++) {
      ctx.strokeStyle = rng() > 0.5 ? `rgba(255,255,255,${rnd(0.025, 0.12)})` : `rgba(0,0,0,${rnd(0.04, 0.16)})`;
      ctx.lineWidth = rnd(0.5, 1.8);
      const y = rnd(s), x = rnd(-40, s), len = rnd(30, 190);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + rnd(-1.2, 1.2)); ctx.stroke();
    }
    for (let i = 0; i < 2; i++) {
      const x = i * (s / 2);
      ctx.fillStyle = 'rgba(9,11,13,0.8)'; ctx.fillRect(x, 0, 5, s);
      ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fillRect(x + 5, 0, 2, s);
      for (let y = 20; y < s; y += 44) {
        const rg = ctx.createRadialGradient(x + 14, y, 0, x + 14, y, 7);
        rg.addColorStop(0, '#9ba4ac'); rg.addColorStop(0.55, '#4a5157'); rg.addColorStop(1, 'rgba(20,23,26,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x + 14, y, 6, 0, PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(15,18,20,0.65)'; ctx.beginPath(); ctx.arc(x + 14, y, 3.2, 0, PI * 2); ctx.fill();
      }
    }
    cloudStains(ctx, s, s, 8, true);
    speckle(ctx, s, s, 800, ['#aeb6bc', '#20252a', '#697078'], 0.5, 2.0);
  });
  TX.wallSteel = canvasTex(512, 512, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#7b848b'); g.addColorStop(0.5, '#646d74'); g.addColorStop(1, '#737c83');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    cloudStains(ctx, s, s, 10, true); cloudStains(ctx, s, s, 6, false);
    speckle(ctx, s, s, 1100, ['#9aa2a8', '#3a4147', '#7e8790'], 0.5, 2.2);
    // four riveted panel columns, two rows
    for (let i = 0; i <= 4; i++) {
      const x = i * (s / 4);
      ctx.fillStyle = 'rgba(12,15,18,0.75)'; ctx.fillRect(x - 3, 0, 6, s);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x + 3, 0, 2, s);
    }
    ctx.fillStyle = 'rgba(12,15,18,0.6)'; ctx.fillRect(0, s / 2 - 2, s, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(0, s / 2 + 2, s, 1.5);
    for (let pi = 0; pi < 4; pi++) for (let row = 0; row < 2; row++) {
      const x0 = pi * (s / 4) + 16, x1 = (pi + 1) * (s / 4) - 16;
      for (let k = 0; k < 3; k++) {
        const y = row * (s / 2) + 20 + k * ((s / 2 - 40) / 2);
        for (const rx of [x0, x1]) {
          ctx.fillStyle = 'rgba(9,11,13,0.55)'; ctx.beginPath(); ctx.arc(rx, y + 1.2, 3.6, 0, PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(190,198,204,0.55)'; ctx.beginPath(); ctx.arc(rx, y, 2.5, 0, PI * 2); ctx.fill();
        }
      }
      if ((pi + row) % 2 === 0) {
        const rg = ctx.createLinearGradient(0, row * (s / 2), 0, row * (s / 2) + 95);
        rg.addColorStop(0, 'rgba(118,68,36,0.22)'); rg.addColorStop(1, 'rgba(118,68,36,0)');
        ctx.fillStyle = rg; ctx.fillRect(x0 + rnd(20, 60), row * (s / 2) + 20, rnd(14, 30), 86);
      }
    }
  });
  TX.plate = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#1a1d21'; ctx.fillRect(0, 0, s, s);
    const n = 2, cs = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const l = 23 + rint(-4, 6);
      ctx.fillStyle = `hsl(${210 + rint(-8, 8)} ${9 + rint(-3, 4)}% ${l}%)`;
      ctx.fillRect(x * cs + 5, y * cs + 5, cs - 10, cs - 10);
      const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
      g.addColorStop(0, 'rgba(255,255,255,0.1)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = g; ctx.fillRect(x * cs + 5, y * cs + 5, cs - 10, cs - 10);
      // rust blooms
      for (let k = 0; k < 2; k++) {
        const rx = x * cs + rnd(30, cs - 30), ry = y * cs + rnd(30, cs - 30), rr = rnd(20, 58);
        const rg = ctx.createRadialGradient(rx, ry, 0, rx, ry, rr);
        rg.addColorStop(0, `rgba(128,62,28,${rnd(0.12, 0.28)})`); rg.addColorStop(1, 'rgba(128,62,28,0)');
        ctx.fillStyle = rg; ctx.fillRect(rx - rr, ry - rr, rr * 2, rr * 2);
      }
      // rivets around the plate edge
      for (let k = 0; k < 8; k++) {
        const t = 18 + (cs - 36) * (k / 7);
        for (const [rx, ry] of [[x * cs + t, y * cs + 18], [x * cs + t, (y + 1) * cs - 18], [x * cs + 18, y * cs + t], [(x + 1) * cs - 18, y * cs + t]]) {
          ctx.fillStyle = 'rgba(8,9,10,0.6)'; ctx.beginPath(); ctx.arc(rx, ry + 1, 3.2, 0, PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(160,170,176,0.55)'; ctx.beginPath(); ctx.arc(rx, ry, 2.3, 0, PI * 2); ctx.fill();
        }
      }
    }
    speckle(ctx, s, s, 700, ['#8f989f', '#0c0e10', '#58493c'], 0.5, 2.2);
    cloudStains(ctx, s, s, 12, true);
  });
  TX.grate = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#0c1013'; ctx.fillRect(0, 0, s, s);
    const n = 8, cs = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      ctx.fillStyle = rng() > 0.5 ? '#151b20' : '#11161a';
      ctx.fillRect(x * cs + 7, y * cs + 7, cs - 14, cs - 14);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x * cs + 12, y * cs + 18, cs - 24, cs - 36);
      ctx.fillStyle = 'rgba(100,115,126,0.16)'; ctx.fillRect(x * cs + 8, y * cs + 8, cs - 16, 3);
    }
    ctx.strokeStyle = '#3e474f'; ctx.lineWidth = 10;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * cs); ctx.lineTo(s, i * cs); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(190,205,214,0.24)'; ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs - 3, 0); ctx.lineTo(i * cs - 3, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * cs - 3); ctx.lineTo(s, i * cs - 3); ctx.stroke(); }
    speckle(ctx, s, s, 600, ['#7d8992', '#050709', '#3f4a52'], 0.5, 2.0);
    cloudStains(ctx, s, s, 8, true);
  });
  TX.hazard = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#25292d'; ctx.fillRect(0, 0, s, s);
    cloudStains(ctx, s, s, 14, true); cloudStains(ctx, s, s, 5, false);
    speckle(ctx, s, s, 1500, ['#6d747b', '#121518', '#484e54'], 0.5, 2.4);
    // hazard stripe border (tiled as bold safety frames around floor plates)
    const band = 36;
    const drawBand = (x, y, w, h) => {
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.fillStyle = '#17120b'; ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 22;
      for (let i = -s; i < s * 2; i += 56) {
        ctx.strokeStyle = '#d9a428'; ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + s, s); ctx.stroke();
        ctx.strokeStyle = '#15161a'; ctx.beginPath(); ctx.moveTo(i + 28, 0); ctx.lineTo(i + 28 + s, s); ctx.stroke();
      }
      ctx.restore();
    };
    drawBand(0, 0, s, band); drawBand(0, s - band, s, band);
    drawBand(0, band, band, s - band * 2); drawBand(s - band, band, band, s - band * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 3; ctx.strokeRect(band + 4, band + 4, s - band * 2 - 8, s - band * 2 - 8);
    ctx.strokeStyle = 'rgba(0,0,0,0.72)'; ctx.lineWidth = 4; ctx.strokeRect(band, band, s - band * 2, s - band * 2);
    // scuffed metal centre with tread marks
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = `rgba(190,198,204,${rnd(0.03, 0.1)})`; ctx.lineWidth = rnd(1, 2.4);
      const x = rnd(band + 20, s - band - 20), y = rnd(band + 20, s - band - 20);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rnd(-46, 46), y + rnd(-30, 30)); ctx.stroke();
    }
  });
  TX.gloss = canvasTex(512, 512, (ctx, s) => {
    const n = 2, cs = s / n;
    ctx.fillStyle = '#041216'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
      g.addColorStop(0, '#164450'); g.addColorStop(0.42, '#0c2a35'); g.addColorStop(0.7, '#123d49'); g.addColorStop(1, '#071c25');
      ctx.fillStyle = g; ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
      // marble veins + reflection streaks
      ctx.save(); ctx.beginPath(); ctx.rect(x * cs + 4, y * cs + 4, cs - 8, cs - 8); ctx.clip();
      for (let k = 0; k < 5; k++) {
        ctx.strokeStyle = `rgba(150,235,232,${rnd(0.05, 0.16)})`; ctx.lineWidth = rnd(1, 3.5);
        let px = x * cs + rnd(cs), py = y * cs + rnd(cs);
        ctx.beginPath(); ctx.moveTo(px, py);
        for (let j = 0; j < 4; j++) { px += rnd(-70, 70); py += rnd(-50, 60); ctx.quadraticCurveTo(px + rnd(-30, 30), py + rnd(-30, 30), px, py); }
        ctx.stroke();
      }
      const rg = ctx.createLinearGradient(x * cs, y * cs, x * cs + cs, y * cs + cs);
      rg.addColorStop(0, 'rgba(255,255,255,0.16)'); rg.addColorStop(0.35, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
      ctx.restore();
    }
    ctx.strokeStyle = '#031014'; ctx.lineWidth = 8;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * cs); ctx.lineTo(s, i * cs); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(201,164,90,0.55)'; ctx.lineWidth = 2.2;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * cs + 7, 0); ctx.lineTo(i * cs + 7, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * cs + 7); ctx.lineTo(s, i * cs + 7); ctx.stroke(); }
    speckle(ctx, s, s, 320, ['#9fe6e0', '#021014', '#ffffff'], 0.4, 1.4);
  });
  TX.moss = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#163221'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const x = rnd(s), y = rnd(s), r = rnd(18, 85);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const col = pick(['22,74,42', '44,104,58', '12,42,30', '72,124,66', '16,58,48']);
      g.addColorStop(0, `rgba(${col},${rnd(0.25, 0.5)})`); g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = pick(['#3d7a46', '#214f31', '#6aa35d', '#122e20', '#4f8a52']);
      ctx.globalAlpha = rnd(0.16, 0.55);
      ctx.fillRect(rnd(s), rnd(s), rnd(1, 3.5), rnd(1, 4.5));
    }
    ctx.globalAlpha = 1;
    // tiny glowing spores
    for (let i = 0; i < 42; i++) {
      ctx.fillStyle = pick(['#7fffd0', '#b8ffde', '#62e0c8']);
      ctx.globalAlpha = rnd(0.25, 0.65);
      ctx.beginPath(); ctx.arc(rnd(s), rnd(s), rnd(0.8, 2.2), 0, PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    cloudStains(ctx, s, s, 10, true);
  });
  TX.sand = canvasTex(512, 512, (ctx, s) => {
    ctx.fillStyle = '#b89a6c'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 60; i++) {
      const y0 = rnd(s);
      ctx.strokeStyle = i % 2 ? `rgba(92,68,38,${rnd(0.08, 0.22)})` : `rgba(244,222,178,${rnd(0.06, 0.16)})`;
      ctx.lineWidth = rnd(1.5, 4.5);
      ctx.beginPath();
      for (let x = 0; x <= s; x += 24) {
        const yy = y0 + Math.sin(x * 0.022 + i * 1.3) * 12 + Math.sin(x * 0.06 + i) * 3;
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    speckle(ctx, s, s, 2400, ['#e6cf9f', '#7a5d38', '#c9a878', '#5f472b'], 0.6, 2.6);
    cloudStains(ctx, s, s, 12, true);
  });
  TX.sky = canvasTex(1024, 1024, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#030613'); g.addColorStop(0.45, '#0a1432'); g.addColorStop(0.8, '#162657'); g.addColorStop(1, '#1b3060');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    // nebula clouds
    for (let i = 0; i < 22; i++) {
      const x = rnd(s), y = rnd(s * 0.8), r = rnd(90, 280);
      const ng = ctx.createRadialGradient(x, y, 0, x, y, r);
      const c = pick(['80,220,220', '170,90,230', '255,90,190', '70,120,255']);
      ng.addColorStop(0, `rgba(${c},${rnd(0.04, 0.12)})`); ng.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = ng; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // aurora ribbons
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(${i % 2 ? '110,255,220' : '120,170,255'},${rnd(0.05, 0.12)})`;
      ctx.lineWidth = rnd(26, 64);
      ctx.beginPath();
      let y = rnd(s * 0.2, s * 0.6);
      ctx.moveTo(0, y);
      for (let x = 0; x <= s; x += 64) ctx.lineTo(x, y + Math.sin(x * 0.008 + i * 1.8) * 56 + rnd(-22, 22));
      ctx.stroke();
    }
    // stars
    for (let i = 0; i < 520; i++) {
      const x = rnd(s), y = rnd(s * 0.92), r = rnd(0.5, 2.4);
      ctx.globalAlpha = rnd(0.25, 1);
      ctx.fillStyle = pick(['#ffffff', '#cfe4ff', '#9ff5e8', '#ffe6c4', '#d6c8ff']);
      ctx.beginPath(); ctx.arc(x, y, r, 0, PI * 2); ctx.fill();
      if (r > 1.8) {
        ctx.globalAlpha *= 0.5;
        ctx.fillRect(x - r * 3, y - 0.5, r * 6, 1); ctx.fillRect(x - 0.5, y - r * 3, 1, r * 6);
      }
    }
    ctx.globalAlpha = 1;
    // moon with halo
    const mx = s * 0.76, my = s * 0.2;
    const mg = ctx.createRadialGradient(mx, my, 10, mx, my, 190);
    mg.addColorStop(0, 'rgba(210,230,255,0.5)'); mg.addColorStop(0.35, 'rgba(140,180,255,0.16)'); mg.addColorStop(1, 'rgba(100,140,255,0)');
    ctx.fillStyle = mg; ctx.fillRect(mx - 200, my - 200, 400, 400);
    const moonG = ctx.createRadialGradient(mx - 16, my - 18, 4, mx, my, 52);
    moonG.addColorStop(0, '#f4f8ff'); moonG.addColorStop(0.7, '#cfdcf7'); moonG.addColorStop(1, '#9ab2dd');
    ctx.fillStyle = moonG; ctx.beginPath(); ctx.arc(mx, my, 50, 0, PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(110,140,195,0.22)';
    for (const [ox, oy, r] of [[-16, -10, 12], [14, 8, 16], [-4, 22, 9], [22, -18, 7]]) { ctx.beginPath(); ctx.arc(mx + ox, my + oy, r, 0, PI * 2); ctx.fill(); }
    // horizon haze
    const hg = ctx.createLinearGradient(0, s * 0.7, 0, s);
    hg.addColorStop(0, 'rgba(40,90,130,0)'); hg.addColorStop(1, 'rgba(70,160,170,0.24)');
    ctx.fillStyle = hg; ctx.fillRect(0, s * 0.7, s, s * 0.3);
  }, { repeat: false });

  // ---- materials ----
  const std = (color, roughness = 0.7, metalness = 0.1, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const emis = (hex, intensity = 2.2, base = 0x101010) =>
    new THREE.MeshStandardMaterial({ color: base, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0.1, toneMapped: false });

  MAT = {
    // architecture
    wallPlaster: std(0xb5ab9c, 0.92, 0.02, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.035 }),
    wallWainscotN: std(0x27443f, 0.72, 0.08, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    wallWainscotE: std(0x5a2f2a, 0.72, 0.08, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    wallWainscotS: std(0x2a3d50, 0.72, 0.08, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    wallWainscotW: std(0x584530, 0.72, 0.08, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    trimCream: std(0xd8cdb8, 0.55, 0.12),
    trimDark: std(0x2c2a28, 0.5, 0.25),
    baseboard: std(0x241f1c, 0.55, 0.2),
    doorWood: std(0x5a3922, 0.55, 0.12, { map: TX.woodProp }),
    ceiling: std(0xffffff, 0.95, 0.0, { map: TX.ceiling }),
    beam: std(0x252a31, 0.48, 0.7),
    duct: std(0x6e747b, 0.42, 0.78, { map: TX.concrete }),
    pipe: std(0x8e6a48, 0.4, 0.8),
    pipeRed: std(0x8a2f27, 0.45, 0.55),
    fixtureBody: std(0x30353d, 0.48, 0.68),
    brass: std(0xb58a45, 0.32, 0.9),
    goldTrim: std(0xcaa257, 0.35, 0.88),
    // industrial foundry architecture
    wallFoundryUpper: std(0xe6ebee, 0.6, 0.45, { map: TX.wallSteel, bumpMap: TX.wallSteel, bumpScale: 0.03 }),
    wallFoundryBase: std(0x929da6, 0.52, 0.55, { map: TX.wallSteel, bumpMap: TX.wallSteel, bumpScale: 0.025 }),
    wallFoundryRust: std(0xc0906f, 0.62, 0.4, { map: TX.wallSteel, bumpMap: TX.wallSteel, bumpScale: 0.025 }),
    foundryTrim: std(0x868e95, 0.34, 0.82),
    foundryFrame: std(0x252a30, 0.42, 0.72),
    foundryBeam: std(0x1b1f23, 0.46, 0.68),
    // glass conservatory architecture
    wallAtrium: std(0xb4d2cd, 0.82, 0.04, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.025 }),
    wallAtriumBase: std(0x3f8a91, 0.42, 0.22, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    wallAtriumAlt: std(0x5564a6, 0.42, 0.22, { map: TX.plaster, bumpMap: TX.plaster, bumpScale: 0.02 }),
    atriumTrim: std(0x63d8cf, 0.32, 0.5),
    atriumStone: std(0xcfdcd7, 0.46, 0.08),
    // furniture & props
    metalDark: std(0x2a2e35, 0.46, 0.7),
    metalMid: std(0x5a616b, 0.4, 0.72),
    metalLight: std(0x9aa1aa, 0.34, 0.78),
    steel: std(0x7d858e, 0.32, 0.85),
    blackMetal: std(0x15171b, 0.42, 0.62),
    wood: std(0x8a5a35, 0.62, 0.06, { map: TX.woodProp }),
    woodDark: std(0x4c3221, 0.62, 0.08, { map: TX.woodProp }),
    woodLight: std(0xb48a58, 0.6, 0.05, { map: TX.woodProp }),
    plasticDark: std(0x1a1c21, 0.5, 0.15),
    plasticGray: std(0x7b8087, 0.52, 0.12),
    plasticWhite: std(0xe6dfd2, 0.48, 0.08),
    cream: std(0xd6c7ac, 0.72, 0.03),
    rubber: std(0x101113, 0.92, 0.0),
    fabricTeal: std(0x2f5d63, 0.96, 0.0),
    fabricRust: std(0x9c4a32, 0.96, 0.0),
    fabricMustard: std(0xc29445, 0.95, 0.0),
    fabricNavy: std(0x2a3e5b, 0.96, 0.0),
    fabricCream: std(0xd8ccb4, 0.95, 0.0),
    fabricGray: std(0x5d6168, 0.96, 0.0),
    mattress: std(0xe3dccd, 0.9, 0.0),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe4f2, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.24, depthWrite: false }),
    glassDark: new THREE.MeshStandardMaterial({ color: 0x16222a, roughness: 0.12, metalness: 0.3, transparent: true, opacity: 0.72 }),
    water: new THREE.MeshStandardMaterial({ color: 0x4dbfe6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.62, emissive: 0x0c3a52, emissiveIntensity: 0.8 }),
    plantGreen: std(0x3e7a43, 0.82, 0.0),
    plantDark: std(0x254f2f, 0.85, 0.0),
    soil: std(0x2f2319, 1.0, 0.0),
    ceramic: std(0xd7cbb8, 0.35, 0.05),
    terracotta: std(0x9c5a3c, 0.7, 0.03),
    paper: std(0xe6dcc7, 0.86, 0.0),
    redPaint: std(0xa62a22, 0.5, 0.35),
    yellowPaint: std(0xd3a52c, 0.55, 0.25),
    greenPaint: std(0x3b6a52, 0.55, 0.35),
    tvFrame: std(0x0f1115, 0.4, 0.5),
    // emissive
    glowWarm: emis(0xffe0ac, 3.0, 0x1c1a17),
    glowCool: emis(0xd8efff, 3.2, 0x14181c),
    glowAmber: emis(0xffb24a, 2.6, 0x1c140a),
    glowRed: emis(0xff3b2a, 2.8, 0x1f0a08),
    glowCyan: emis(0x4dd8ff, 2.8, 0x08171f),
    glowGreen: emis(0x6cf08a, 2.4, 0x08180f),
    glowYellow: emis(0xffd34d, 2.6, 0x1c1608),
    glowBlue: emis(0x3b82ff, 2.4, 0x080e1c),
    glowEmber: emis(0xff6a22, 3.3, 0x1f0b04),
    glowEmberSoft: emis(0xff9b4a, 2.3, 0x1a0e06),
    glowMagenta: emis(0xff4fd8, 2.7, 0x1b0718),
    glowTeal: emis(0x3ff5d0, 2.7, 0x061b18),
    glowViolet: emis(0x8d7bff, 2.4, 0x0d0a1e),
    glowLeaf: emis(0x66ffb2, 1.6, 0x0a2418),
    // dynamic-safe unique clones
    ledRed: new THREE.MeshBasicMaterial({ color: 0xff3b2a, toneMapped: false }),
    ledGreen: new THREE.MeshBasicMaterial({ color: 0x57ff8a, toneMapped: false }),
  };
  MAT.wallPlaster.side = THREE.FrontSide;
  // GMOD LOOK tags: glass and water keep reflections, everything else stays matte.
  MAT.glass.name = 'gmod:glass';
  MAT.glassDark.name = 'gmod:glass';
  MAT.water.name = 'gmod:water';

  // ---- shared geometry helpers ----
  GEO = {};
  const rbKey = (w, h, d, r) => `rb|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`;
  const boxKey = (w, h, d) => `b|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  const cylKey = (rt, rbn, h, s) => `c|${rt.toFixed(3)}|${rbn.toFixed(3)}|${h.toFixed(3)}|${s}`;

  GEO.box = (w, h, d) => {
    const k = boxKey(w, h, d);
    let g = _cachedGeo.get(k);
    if (!g) { g = new THREE.BoxGeometry(w, h, d); _cachedGeo.set(k, g); }
    return g;
  };
  GEO.rbox = (w, h, d, r = 0.06) => {
    const m = Math.min(w, h, d);
    const rad = Math.max(0.004, Math.min(r, m * 0.48));
    const k = rbKey(w, h, d, rad);
    let g = _cachedGeo.get(k);
    if (!g) {
      g = new RoundedBoxGeometry(w, h, d, 2, rad);
      _cachedGeo.set(k, g);
    }
    return g;
  };
  GEO.cyl = (rt, rb, h, seg = 16) => {
    const k = cylKey(rt, rb, h, seg);
    let g = _cachedGeo.get(k);
    if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); _cachedGeo.set(k, g); }
    return g;
  };
  GEO.sphere = (r, seg = 14) => {
    const k = `s|${r.toFixed(3)}|${seg}`;
    let g = _cachedGeo.get(k);
    if (!g) { g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 4)); _cachedGeo.set(k, g); }
    return g;
  };
  void rbKey; void cylKey;
  void boxKey;
}

// ---------------------------------------------------------------------------
// Small modelling helpers
// ---------------------------------------------------------------------------
function addMesh(parent, geo, mat, x = 0, y = 0, z = 0, opt = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opt.rx) m.rotation.x = opt.rx;
  if (opt.ry) m.rotation.y = opt.ry;
  if (opt.rz) m.rotation.z = opt.rz;
  if (opt.sx !== undefined) m.scale.set(opt.sx, opt.sy ?? opt.sx, opt.sz ?? opt.sx);
  m.castShadow = opt.cast !== false;
  m.receiveShadow = opt.receive !== false;
  if (opt.noMerge) m.userData.noMerge = true;
  parent.add(m);
  return m;
}

function box(parent, w, h, d, mat, x = 0, y = 0, z = 0, opt = {}) {
  return addMesh(parent, GEO.box(w, h, d), mat, x, y, z, opt);
}
function rbox(parent, w, h, d, r, mat, x = 0, y = 0, z = 0, opt = {}) {
  return addMesh(parent, GEO.rbox(w, h, d, r), mat, x, y, z, opt);
}
function cyl(parent, rt, rb, h, mat, x = 0, y = 0, z = 0, opt = {}) {
  return addMesh(parent, GEO.cyl(rt, rb, h, opt.seg ?? 16), mat, x, y, z, opt);
}
function sph(parent, r, mat, x = 0, y = 0, z = 0, opt = {}) {
  return addMesh(parent, GEO.sphere(r, opt.seg ?? 14), mat, x, y, z, opt);
}
function plane(parent, w, h, mat, x = 0, y = 0, z = 0, opt = {}) {
  return addMesh(parent, new THREE.PlaneGeometry(w, h), mat, x, y, z, opt);
}

// Merge all ordinary child meshes of a group by material, cutting draw calls.
// Meshes with userData.noMerge or transparent/non-standard materials stay separate.
function compactGroup(group, keepMaterials = null) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const remove = [];
  const rel = new THREE.Matrix4();
  const visit = (o) => {
    if (o.userData.noMergeGroup) return;
    if (o.isMesh) {
      if (o.userData.noMerge) return;
      const mat = o.material;
      if (Array.isArray(mat) || mat.transparent) return;
      if (keepMaterials && keepMaterials.has(mat)) return;
      if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.uv) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (g.groups && g.groups.length) g.clearGroups();
      rel.multiplyMatrices(inv, o.matrixWorld);
      g.applyMatrix4(rel);
      let b = buckets.get(mat.uuid);
      if (!b) { b = { mat, list: [] }; buckets.set(mat.uuid, b); }
      b.list.push(g);
      remove.push(o);
      return;
    }
    for (const c of o.children) visit(c);
  };
  visit(group);
  if (!buckets.size) return group;
  for (const o of remove) o.parent && o.parent.remove(o);
  for (const b of buckets.values()) {
    const merged = b.list.length === 1 ? b.list[0] : mergeGeometries(b.list, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Wall construction with trim, wainscot and door frames
// ---------------------------------------------------------------------------
function wallAccent(x, z) {
  if (B.theme === 'foundry') return ((x < 0) !== (z < 0)) ? MAT.wallFoundryBase : MAT.wallFoundryRust;
  if (B.theme === 'atrium') return ((x < 0) !== (z < 0)) ? MAT.wallAtriumBase : MAT.wallAtriumAlt;
  if (x < -4.25 && z < -4.25) return MAT.wallWainscotN;
  if (x > 4.25 && z < -4.25) return MAT.wallWainscotE;
  if (x < -4.25 && z > 4.25) return MAT.wallWainscotS;
  if (x > 4.25 && z > 4.25) return MAT.wallWainscotW;
  return MAT.wallWainscotN; // corridor cross has green-black wainscoting
}

function buildWalls(parent) {
  const theme = B.theme;
  const mainWallMat = theme === 'foundry' ? MAT.wallFoundryUpper : theme === 'atrium' ? MAT.wallAtrium : MAT.wallPlaster;
  const frameMat = theme === 'foundry' ? MAT.foundryFrame : theme === 'atrium' ? MAT.atriumTrim : MAT.doorWood;
  const trimMat = theme === 'foundry' ? MAT.foundryTrim : theme === 'atrium' ? MAT.goldTrim : MAT.trimCream;
  const baseMat = theme === 'foundry' ? MAT.metalDark : theme === 'atrium' ? MAT.atriumTrim : MAT.baseboard;
  const stripMat = theme === 'foundry' ? MAT.yellowPaint : theme === 'atrium' ? MAT.brass : MAT.brass;
  const plasterGeos = [], wainscot = new Map();
  const trimGeos = [], darkGeos = [], baseGeos = [], frameGeos = [], brassGeos = [];
  const wainscotList = (mat) => {
    let list = wainscot.get(mat);
    if (!list) { list = []; wainscot.set(mat, list); }
    return list;
  };

  const pushBox = (list, w, h, d, x, y, z) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.clearGroups();
    g.translate(x, y, z);
    list.push(g);
  };
  const pushCyl = (list, r, h, x, y, z, rx = 0, rz = 0) => {
    const g = new THREE.CylinderGeometry(r, r, h, 8).toNonIndexed();
    g.clearGroups();
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    list.push(g);
  };

  for (const p of B.wallPieces) {
    const alongX = p.axis === 'x';
    const len = p.to - p.from + 0.02;
    const height = p.y2 - p.y1;
    const mid = (p.from + p.to) / 2;
    const cy = (p.y1 + p.y2) / 2;
    const cx = alongX ? mid : p.at;
    const cz = alongX ? p.at : mid;
    const w = alongX ? len : p.t;
    const d = alongX ? p.t : len;
    pushBox(plasterGeos, w, height, d, cx, cy, cz);

    // Lintels above doorways: keep plaster, add a heavy wood beam at the bottom edge.
    if (p.lintel) {
      const hbW = alongX ? len : p.t + 0.16;
      const hbD = alongX ? p.t + 0.16 : len;
      pushBox(frameGeos, hbW, 0.2, hbD, cx, p.y1 + 0.1, cz);
      continue;
    }
    if (!p.solid) continue;

    const accent = wallAccent(alongX ? mid : p.at, alongX ? p.at : mid);
    const list = wainscotList(accent);
    const sides = p.outer ? [alongX ? (p.at < 0 ? 1 : -1) : (p.at < 0 ? 1 : -1)] : [1, -1];
    const railAll = theme !== 'annex';
    const railVisible = !p.outer && (railAll || Math.abs(Math.abs(p.at) - 4.25) < 0.01);
    for (const side of sides) {
      const off = p.t / 2 + 0.018;
      if (alongX) {
        // wainscot panel on face z = cz + side*off
        pushBox(list, len, 0.98, 0.035, cx, 0.12 + 0.49, cz + side * off);
        pushBox(trimGeos, len, 0.085, 0.07, cx, 1.12, cz + side * (p.t / 2 + 0.035));
        pushBox(baseGeos, len, 0.16, 0.055, cx, 0.08, cz + side * (p.t / 2 + 0.028));
        // panel vertical battens
        const n = Math.max(1, Math.round(len / 3.2));
        for (let i = 1; i < n; i++) {
          pushBox(list, 0.07, 0.98, 0.03, p.from + (len * i) / n, 0.61, cz + side * (p.t / 2 + 0.045));
        }
        if (!p.outer) pushBox(trimGeos, len, 0.14, 0.06, cx, p.y2 - 0.07, cz + side * (p.t / 2 + 0.02));
      } else {
        pushBox(list, 0.035, 0.98, len, cx + side * off, 0.61, cz);
        pushBox(trimGeos, 0.07, 0.085, len, cx + side * (p.t / 2 + 0.035), 1.12, cz);
        pushBox(baseGeos, 0.055, 0.16, len, cx + side * (p.t / 2 + 0.028), 0.08, cz);
        const n = Math.max(1, Math.round(len / 3.2));
        for (let i = 1; i < n; i++) {
          pushBox(list, 0.03, 0.98, 0.07, cx + side * (p.t / 2 + 0.045), 0.61, p.from + (len * i) / n);
        }
        if (!p.outer) pushBox(trimGeos, 0.06, 0.14, len, cx + side * (p.t / 2 + 0.02), p.y2 - 0.07, cz);
      }
      // Wall handrail / bumper rail on corridor-facing sides (all interior walls for new themes).
      if (railVisible && !p.outer) {
        const o2 = p.t / 2 + 0.09;
        if (alongX) {
          pushBox(trimGeos, len, 0.09, 0.07, cx, 1.52, cz + side * o2);
          pushBox(trimGeos, len, 0.045, 0.045, cx, 1.52, cz + side * (o2 + 0.06));
        } else {
          pushBox(trimGeos, 0.07, 0.09, len, cx + side * o2, 1.52, cz);
          pushBox(trimGeos, 0.045, 0.045, len, cx + side * (o2 + 0.06), 1.52, cz);
        }
      }
    }

    // Thin trim strip at the floor edge along interior walls.
    if (railVisible && !p.outer) {
      if (alongX) pushBox(brassGeos, len, 0.025, p.t + 0.08, cx, 0.012, cz);
      else pushBox(brassGeos, p.t + 0.08, 0.025, len, cx, 0.012, cz);
    }
    // Foundry safety band above the baseboard on interior walls.
    if (theme === 'foundry' && !p.outer && !p.lintel) {
      const o3 = p.t / 2 + 0.058;
      if (alongX) pushBox(brassGeos, len, 0.11, 0.03, cx, 1.3, cz + o3);
      else pushBox(brassGeos, 0.03, 0.11, len, cx + o3, 1.3, cz);
    }
  }

  // Door frames: two jambs + header, slightly proud of the wall.
  for (const f of B.doorFrames) {
    const alongX = f.axis === 'x';
    const t = f.t + 0.12;
    const jambW = 0.16;
    const h = f.height;
    const a = f.from, b = f.to;
    if (alongX) {
      pushBox(frameGeos, jambW, h + 0.1, t, a - jambW / 2 + 0.02, h / 2, f.at);
      pushBox(frameGeos, jambW, h + 0.1, t, b + jambW / 2 - 0.02, h / 2, f.at);
      pushBox(frameGeos, b - a + jambW * 2, 0.18, t + 0.04, (a + b) / 2, h + 0.09, f.at);
      pushBox(brassGeos, 0.05, h * 0.62, 0.03, a + 0.09, h * 0.42, f.at + t / 2 + 0.015);
      pushBox(brassGeos, 0.05, h * 0.62, 0.03, b - 0.09, h * 0.42, f.at - t / 2 - 0.015);
    } else {
      pushBox(frameGeos, t, h + 0.1, jambW, f.at, h / 2, a - jambW / 2 + 0.02);
      pushBox(frameGeos, t, h + 0.1, jambW, f.at, h / 2, b + jambW / 2 - 0.02);
      pushBox(frameGeos, t + 0.04, 0.18, b - a + jambW * 2, f.at, h + 0.09, (a + b) / 2);
      pushBox(brassGeos, 0.03, h * 0.62, 0.05, f.at + t / 2 + 0.015, h * 0.42, a + 0.09);
      pushBox(brassGeos, 0.03, h * 0.62, 0.05, f.at - t / 2 - 0.015, h * 0.42, b - 0.09);
    }
  }

  const addMerged = (geos, mat, cast = true) => {
    if (!geos.length) return;
    const g = mergeGeometries(geos, false);
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast; m.receiveShadow = true;
    parent.add(m);
    for (const x of geos) x.dispose();
  };
  addMerged(plasterGeos, mainWallMat);
  for (const [mat, list] of wainscot) addMerged(list, mat);
  addMerged(trimGeos, trimMat);
  addMerged(darkGeos, MAT.trimDark);
  addMerged(baseGeos, baseMat);
  addMerged(frameGeos, frameMat);
  addMerged(brassGeos, stripMat, false);
}

// ---------------------------------------------------------------------------
// Floors
// ---------------------------------------------------------------------------
function makeFloorMaterial(kind, room, w, d) {
  const theme = B.theme;
  let tex, tile, color = 0xffffff, bump = 0.03, rough = 0.72, metal = 0.05;
  if (kind === 'wood') { tex = TX.wood; tile = 4; rough = 0.58; }
  else if (kind === 'concrete') { tex = TX.concrete; tile = 5; rough = 0.8; bump = 0.045; color = theme === 'foundry' ? 0xb9b2a7 : 0xdedede; }
  else if (kind === 'carpet') {
    tex = TX.carpet; tile = 3; rough = 0.96; bump = 0.02;
    const tint = room && room.id === 'lounge' ? 0x86453a : room && room.id === 'dorms' ? 0x3f6175 : 0x59616e;
    color = tint;
  } else if (kind === 'checker') { tex = TX.checker; tile = 4; rough = 0.42; bump = 0.015; }
  else if (kind === 'tile') { tex = TX.tile; tile = 3.2; rough = 0.32; bump = 0.02; }
  else if (kind === 'steel') { tex = TX.steel; tile = 4.2; rough = 0.34; bump = 0.014; metal = 0.58; color = 0xf2f6f8; }
  else if (kind === 'plate') {
    tex = TX.plate; tile = 5; rough = 0.52; bump = 0.035; metal = 0.48; color = 0xe8edf0;
    if (room && /cool/i.test(room.id || '')) color = 0xcfe9ef;
    else if (room && /scrap|rust/i.test(room.id || '')) color = 0xe6d2c0;
  } else if (kind === 'grate') { tex = TX.grate; tile = 3.4; rough = 0.58; bump = 0.04; metal = 0.5; color = 0xffffff; }
  else if (kind === 'hazard') { tex = TX.hazard; tile = 5.5; rough = 0.5; bump = 0.03; metal = 0.3; color = 0xffffff; }
  else if (kind === 'gloss') {
    tex = TX.gloss; tile = 4; rough = 0.16; bump = 0.015; metal = 0.3;
    color = room && /aqua/i.test(room.id || '') ? 0xe6fbf8 : room && /observ|star/i.test(room.id || '') ? 0xd6dcff : 0xfbfffe;
  } else if (kind === 'moss') { tex = TX.moss; tile = 4; rough = 0.96; bump = 0.03; metal = 0.0; color = 0xffffff; }
  else if (kind === 'sand') { tex = TX.sand; tile = 4.4; rough = 0.92; bump = 0.035; metal = 0.0; color = 0xffffff; }
  else { tex = TX.terrazzo; tile = 4; rough = 0.4; bump = 0.02; }
  const map = tex.clone();
  map.needsUpdate = true;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(Math.max(1, w / tile), Math.max(1, d / tile));
  const m = new THREE.MeshStandardMaterial({
    color, map, bumpMap: map, bumpScale: bump, roughness: rough, metalness: metal,
  });
  return m;
}

function buildFoundryFloorInlay(parent) {
  const grp = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(7.0, 56), new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.5, metalness: 0.55 }));
  disc.rotation.x = -PI / 2; disc.position.y = 0.021; disc.receiveShadow = true; grp.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.72, 7.02, 64), MAT.yellowPaint);
  ring.rotation.x = -PI / 2; ring.position.y = 0.024; grp.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(5.72, 5.82, 64), MAT.foundryTrim);
  ring2.rotation.x = -PI / 2; ring2.position.y = 0.025; grp.add(ring2);
  const inAccent = accentHex(B.cfg && B.cfg.accent, 0xff6a22);
  const emberMat = new THREE.MeshBasicMaterial({ color: inAccent, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const glowRing = new THREE.Mesh(new THREE.RingGeometry(5.88, 6.04, 64), emberMat);
  glowRing.rotation.x = -PI / 2; glowRing.position.y = 0.027; grp.add(glowRing);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.2, i % 3 === 0 ? 0.62 : 0.38), i % 3 === 0 ? MAT.yellowPaint : MAT.foundryTrim);
    tick.rotation.x = -PI / 2; tick.rotation.z = -a;
    tick.position.set(Math.sin(a) * 6.36, 0.026, Math.cos(a) * 6.36);
    grp.add(tick);
  }
  parent.add(grp);
  B.anim.push((t) => { emberMat.opacity = 0.4 + Math.sin(t * 1.7) * 0.16; });
}

function buildAtriumFloorInlay(parent) {
  const grp = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(3.55, 56), new THREE.MeshStandardMaterial({ color: 0x0d2d36, roughness: 0.22, metalness: 0.35 }));
  disc.rotation.x = -PI / 2; disc.position.y = 0.021; disc.receiveShadow = true; grp.add(disc);
  const r1 = new THREE.Mesh(new THREE.RingGeometry(3.32, 3.55, 64), MAT.brass); r1.rotation.x = -PI / 2; r1.position.y = 0.024; grp.add(r1);
  const r2 = new THREE.Mesh(new THREE.RingGeometry(2.62, 2.72, 64), MAT.goldTrim); r2.rotation.x = -PI / 2; r2.position.y = 0.025; grp.add(r2);
  const inAccent = accentHex(B.cfg && B.cfg.accent, 0x3ff5d0);
  const glowMat = new THREE.MeshBasicMaterial({ color: inAccent, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const r3 = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.72, 64), glowMat); r3.rotation.x = -PI / 2; r3.position.y = 0.026; grp.add(r3);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    const spike = new THREE.Mesh(new THREE.PlaneGeometry(0.13, i % 2 === 0 ? 1.05 : 0.55), MAT.goldTrim);
    spike.rotation.x = -PI / 2; spike.rotation.z = -a;
    spike.position.set(Math.sin(a) * 2.15, 0.027, Math.cos(a) * 2.15);
    grp.add(spike);
  }
  parent.add(grp);
  B.anim.push((t) => { glowMat.opacity = 0.45 + Math.sin(t * 1.5) * 0.18; });
}

function buildStyleFloorInlay(parent) {
  // Generic medallion for the classic-style zone themes (violet / sand / mono).
  const grp = new THREE.Group();
  const accent = accentHex(B.cfg && B.cfg.accent, 0x9e7bff);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.95, 48), new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.4, metalness: 0.45 }));
  disc.rotation.x = -PI / 2; disc.position.y = 0.021; disc.receiveShadow = true; grp.add(disc);
  const r1 = new THREE.Mesh(new THREE.RingGeometry(2.78, 2.98, 56), MAT.brass); r1.rotation.x = -PI / 2; r1.position.y = 0.024; grp.add(r1);
  const r2 = new THREE.Mesh(new THREE.RingGeometry(2.08, 2.18, 56), MAT.goldTrim); r2.rotation.x = -PI / 2; r2.position.y = 0.025; grp.add(r2);
  const glowMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const r3 = new THREE.Mesh(new THREE.RingGeometry(3.02, 3.14, 64), glowMat); r3.rotation.x = -PI / 2; r3.position.y = 0.026; grp.add(r3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    const spike = new THREE.Mesh(new THREE.PlaneGeometry(0.14, i % 2 === 0 ? 1.1 : 0.55), MAT.goldTrim);
    spike.rotation.x = -PI / 2; spike.rotation.z = -a;
    spike.position.set(Math.sin(a) * 1.5, 0.027, Math.cos(a) * 1.5);
    grp.add(spike);
  }
  parent.add(grp);
  B.anim.push((t) => { glowMat.opacity = 0.42 + Math.sin(t * 1.5 + 0.7) * 0.18; });
}

function buildFloors(parent) {
  const theme = B.theme;
  const addFloor = (x1, x2, z1, z2, kind, room, lift = 0) => {
    const w = x2 - x1, d = z2 - z1;
    const geo = new THREE.PlaneGeometry(w, d);
    const mat = makeFloorMaterial(kind, room, w, d);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -PI / 2;
    m.position.set((x1 + x2) / 2, FLOOR_Y + 0.004 + lift, (z1 + z2) / 2);
    m.receiveShadow = true;
    parent.add(m);
  };

  if (B.exactAnnex) {
    // Corridor split to avoid overlap at the hub.
    addFloor(-4, 4, -27.25, 27.25, 'terrazzo', null);
    addFloor(-27.25, -4, -4, 4, 'terrazzo', null);
    addFloor(4, 27.25, -4, 4, 'terrazzo', null);
  } else {
    const corridorKind = B.map.corridorFloor || (theme === 'foundry' ? 'plate' : 'terrazzo');
    for (let i = 0; i < B.corridor.length; i++) {
      const c = B.corridor[i];
      addFloor(c.x1, c.x2, c.z1, c.z2, corridorKind, null, (i % 4) * 0.0006);
    }
  }
  for (const r of B.rooms) addFloor(r.x1, r.x2, r.z1, r.z2, r.floor, r, theme === 'annex' ? 0 : 0.0032);

  // Dark sub-base under everything to hide hairline cracks.
  const baseColor = theme === 'foundry' ? 0x080706 : theme === 'atrium' ? 0x050b10 : 0x0a0b0d;
  const baseSpan = ((B.map && B.map.size) || 56) + 1;
  const base = new THREE.Mesh(new THREE.PlaneGeometry(baseSpan, baseSpan), new THREE.MeshStandardMaterial({ color: baseColor, roughness: 1 }));
  base.rotation.x = -PI / 2; base.position.y = -0.02; parent.add(base);

  if (B.exactAnnex) {
    // Decorative brass floor inlay strips along corridor edges.
    const stripMat = MAT.brass;
    for (const s of [-1, 1]) {
      box(parent, 0.09, 0.016, 46.2, stripMat, s * 3.82, 0.018, 0, { cast: false });
      box(parent, 46.2, 0.016, 0.09, stripMat, 0, 0.018, s * 3.82, { cast: false });
    }
    // Hub medallion: concentric brass rings and a compass star.
    const med = new THREE.Group();
    const ringGeoA = new THREE.RingGeometry(2.25, 2.5, 64);
    const ringA = new THREE.Mesh(ringGeoA, MAT.brass); ringA.rotation.x = -PI / 2; ringA.position.y = 0.022; med.add(ringA);
    const ringGeoB = new THREE.RingGeometry(1.62, 1.7, 64);
    const ringB = new THREE.Mesh(ringGeoB, MAT.goldTrim); ringB.rotation.x = -PI / 2; ringB.position.y = 0.023; med.add(ringB);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshStandardMaterial({ color: 0x1c2229, roughness: 0.35, metalness: 0.5 }));
    disc.rotation.x = -PI / 2; disc.position.y = 0.021; disc.receiveShadow = true; med.add(disc);
    for (let i = 0; i < 8; i++) {
      const a = (i * PI) / 4;
      const len = i % 2 === 0 ? 1.45 : 0.85;
      const spike = new THREE.Mesh(new THREE.PlaneGeometry(i % 2 === 0 ? 0.16 : 0.09, len), MAT.goldTrim);
      spike.rotation.x = -PI / 2; spike.rotation.z = -a;
      spike.position.set(Math.sin(a) * len * 0.5, 0.024, Math.cos(a) * len * 0.5);
      med.add(spike);
    }
    const hubRing = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.035, 8, 64), MAT.brass);
    hubRing.rotation.x = PI / 2; hubRing.position.y = 0.03; med.add(hubRing);
    parent.add(med);
  } else if (theme === 'foundry') {
    buildFoundryFloorInlay(parent);
  } else if (theme === 'atrium') {
    buildAtriumFloorInlay(parent);
  } else {
    buildStyleFloorInlay(parent);
  }
}

// ---------------------------------------------------------------------------
// Ceiling, structure, ducts
// ---------------------------------------------------------------------------
function buildCeiling(parent) {
  if (B.theme === 'foundry') return buildFoundryCeiling(parent);
  if (B.theme === 'atrium') return buildAtriumCeiling(parent);
  return buildAnnexCeiling(parent);
}

function buildAnnexCeiling(parent) {
  // Size-aware: the 56 m arenas (S = 56) and the enlarged 84 m procedural arenas share this builder.
  const S = (B.map && B.map.size) || 56;
  const E = S / 2;
  const span = S + 0.5;
  const ceilTex = TX.ceiling.clone();
  ceilTex.needsUpdate = true;
  ceilTex.wrapS = ceilTex.wrapT = THREE.RepeatWrapping;
  const rep = Math.max(7, Math.round(S / 8));
  ceilTex.repeat.set(rep, rep);
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: ceilTex, roughness: 0.95, metalness: 0.0 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(span, span), ceilMat);
  ceil.rotation.x = PI / 2;
  ceil.position.set(0, WALL_H + 0.005, 0);
  // GMOD LOOK: the solid roof casts a real shadow, so the sun is blocked and the room is
  // lit by ambient fill + local point lights (Source lightmap feel).
  ceil.castShadow = true; ceil.receiveShadow = true;
  parent.add(ceil);

  const geos = [];
  const push = (w, h, d, x, y, z) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.clearGroups(); g.translate(x, y, z); geos.push(g);
  };
  const nBay = Math.floor((E - 3) / 8);           // 3 for 56 m, 4 for 84 m
  const edge = E - 0.1;
  for (let i = -nBay; i <= nBay; i++) {
    push(0.22, 0.28, span, i * 8, WALL_H - 0.14, 0);
    push(span, 0.28, 0.22, 0, WALL_H - 0.16, i * 8);
  }
  push(span, 0.2, 0.25, 0, WALL_H - 0.1, -edge);
  push(span, 0.2, 0.25, 0, WALL_H - 0.1, edge);
  push(0.25, 0.2, span, -edge, WALL_H - 0.1, 0);
  push(0.25, 0.2, span, edge, WALL_H - 0.1, 0);
  for (let i = -nBay; i <= nBay; i++) push(0.1, 0.12, span, i * 8 + 2.4, WALL_H - 0.36, 0);
  const merged = mergeGeometries(geos, false);
  if (merged) {
    const m = new THREE.Mesh(merged, MAT.beam);
    m.castShadow = false; m.receiveShadow = true;
    parent.add(m);
  }
  for (const g of geos) g.dispose();

  const g = new THREE.Group();
  const ductSeg = (len, x, y, z, alongZ) => {
    rbox(g, alongZ ? 0.72 : len, 0.42, alongZ ? len : 0.72, 0.05, MAT.duct, x, y, z, { cast: false });
    const n = Math.floor(len / 2.6);
    for (let i = 0; i <= n; i++) {
      const off = -len / 2 + (len * i) / Math.max(1, n);
      if (alongZ) box(g, 0.8, 0.47, 0.07, MAT.metalLight, x, y, z + off, { cast: false });
      else box(g, 0.07, 0.47, 0.8, MAT.metalLight, x + off, y, z, { cast: false });
    }
    for (let i = 0; i < 4; i++) {
      const off = -len / 2 + (len * (i + 0.5)) / 4;
      if (alongZ) box(g, 0.42, 0.03, 0.45, MAT.blackMetal, x, y - 0.225, z + off, { cast: false });
      else box(g, 0.45, 0.03, 0.42, MAT.blackMetal, x + off, y - 0.225, z, { cast: false });
    }
  };
  // Duct runs scale with the arena: two long N-S runs and two E-W runs.
  const ductLen = E * 0.625, ductOff = E * 0.63, ductZ = E * 0.152;
  ductSeg(ductLen, -S * 0.04, 4.26, -ductOff, true);
  ductSeg(ductLen, -S * 0.04, 4.26, ductOff, true);
  ductSeg(ductLen, -ductOff, 4.26, ductZ, false);
  ductSeg(ductLen, ductOff, 4.26, ductZ, false);
  const pipeZ = (x, y, z1, z2, mat) => cyl(g, 0.085, 0.085, Math.abs(z2 - z1), mat, x, y, (z1 + z2) / 2, { rx: PI / 2, cast: false, seg: 10 });
  const pipeX = (z, y, x1, x2, mat) => cyl(g, 0.085, 0.085, Math.abs(x2 - x1), mat, (x1 + x2) / 2, y, z, { rz: PI / 2, cast: false, seg: 10 });
  const pipeGap = E * 0.2, pipeOuter = E - 1.5;
  for (const seg of [[-pipeOuter, -pipeGap], [pipeGap, pipeOuter]]) {
    pipeZ(-1.55, 4.5, seg[0], seg[1], MAT.pipe);
    pipeZ(-1.38, 4.36, seg[0], seg[1], MAT.pipe);
    pipeX(1.55, 4.48, seg[0], seg[1], MAT.pipeRed);
    pipeX(1.38, 4.34, seg[0], seg[1], MAT.pipeRed);
  }
  const nHang = Math.max(2, Math.round(E / 12));
  for (let i = -nHang; i <= nHang; i++) {
    if (Math.abs(i) < 1) continue;
    box(g, 0.22, 0.12, 0.1, MAT.metalDark, -1.5, 4.58, i * E * 0.165, { cast: false });
    box(g, 0.1, 0.12, 0.22, MAT.metalDark, i * E * 0.18, 4.58, 1.46, { cast: false });
  }
  compactGroup(g);
  parent.add(g);
}

function buildFoundryCeiling(parent) {
  // Size-aware: 56 m foundry arenas and the enlarged 84 m procedural foundry-style arenas.
  const S = (B.map && B.map.size) || 56;
  const E = S / 2;
  const span = S + 0.5;
  const ceilTex = TX.ceiling.clone();
  ceilTex.needsUpdate = true;
  ceilTex.wrapS = ceilTex.wrapT = THREE.RepeatWrapping;
  const rep = Math.max(7, Math.round(S / 8));
  ceilTex.repeat.set(rep, rep);
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x55504b, map: ceilTex, roughness: 0.9, metalness: 0.12 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(span, span), ceilMat);
  ceil.rotation.x = PI / 2; ceil.position.set(0, WALL_H + 0.005, 0);
  ceil.castShadow = true; ceil.receiveShadow = true;
  parent.add(ceil);

  const g = new THREE.Group();
  // deep steel trusses + cross braces
  const nTruss = Math.max(4, Math.round(E / 7));      // 4 for 56 m, 6 for 84 m
  const trussStep = E / nTruss;
  for (let i = -nTruss; i <= nTruss; i++) {
    box(g, span, 0.36, 0.24, MAT.foundryBeam, 0, WALL_H - 0.18, i * trussStep, { cast: false });
    box(g, span, 0.06, 0.42, MAT.foundryTrim, 0, WALL_H - 0.38, i * trussStep, { cast: false });
  }
  const crossStep = S / 7, nCross = Math.floor((E - 2) / crossStep);
  for (let i = -nCross; i <= nCross; i++) box(g, 0.2, 0.28, span, MAT.foundryBeam, i * crossStep, WALL_H - 0.31, 0, { cast: false });
  for (let i = -nTruss; i <= nTruss; i++) {
    for (const sgn of [-1, 1]) {
      const bx = -E + (i + nTruss) * trussStep + 0.5;
      addMesh(g, GEO.box(2.6, 0.07, 0.07), MAT.foundryTrim, bx, WALL_H - 0.62, sgn * E * 0.482, { rz: 0.32, cast: false });
      addMesh(g, GEO.box(2.6, 0.07, 0.07), MAT.foundryBeam, bx, WALL_H - 0.62, sgn * E * 0.482, { rz: -0.32, cast: false });
    }
  }
  // pipe runs with flanges
  const pipeX = E * 0.336, pipeLen = span - 2.5, flangeStep = E * 0.214;
  for (const x of [-pipeX, pipeX]) {
    cyl(g, 0.13, 0.13, pipeLen, MAT.pipe, x, WALL_H - 0.56, 0, { rx: PI / 2, seg: 10, cast: false });
    cyl(g, 0.09, 0.09, pipeLen, MAT.pipeRed, x * 0.94, WALL_H - 0.76, 0, { rx: PI / 2, seg: 8, cast: false });
    for (let k = -nTruss; k <= nTruss; k++) cyl(g, 0.18, 0.18, 0.16, MAT.foundryTrim, x, WALL_H - 0.56, k * flangeStep, { rx: PI / 2, seg: 10, cast: false });
  }
  for (const z of [-pipeX, pipeX]) {
    cyl(g, 0.12, 0.12, pipeLen, MAT.pipe, 0, WALL_H - 0.52, z, { rz: PI / 2, seg: 10, cast: false });
  }
  // ducting
  const ductZ = E * 0.643, ductLen = span - 10.5, ventStep = E * 0.229, nVent = Math.floor(E / 9);
  for (const z of [-ductZ, ductZ]) {
    box(g, ductLen, 0.46, 0.82, MAT.duct, 0, WALL_H - 0.62, z, { cast: false });
    for (let k = -nVent; k <= nVent; k++) box(g, 0.12, 0.52, 0.9, MAT.metalLight, k * ventStep, WALL_H - 0.62, z, { cast: false });
  }
  // big extractor fan housings
  for (const [fx, fz] of [[-ductZ, -ductZ], [ductZ, -ductZ], [-ductZ, ductZ], [ductZ, ductZ]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.1, 8, 28), MAT.foundryTrim);
    ring.rotation.x = PI / 2; ring.position.set(fx, WALL_H - 0.34, fz); ring.userData.noMerge = true; g.add(ring);
    cyl(g, 0.98, 0.98, 0.12, MAT.blackMetal, fx, WALL_H - 0.36, fz, { seg: 24, cast: false });
    for (let k = 0; k < 3; k++) addMesh(g, GEO.box(0.22, 0.05, 1.7), MAT.foundryBeam, fx, WALL_H - 0.43, fz, { ry: (k * PI) / 3, cast: false });
  }
  compactGroup(g);
  parent.add(g);
}

function buildAtriumCeiling(parent) {
  // Size-aware: 56 m atrium arenas and the enlarged 84 m procedural atrium-style arenas.
  const S = (B.map && B.map.size) || 56;
  const E = S / 2;
  const span = S + 0.5;
  // Night-sky skylight panels
  const skyMat = new THREE.MeshBasicMaterial({ map: TX.sky, color: 0x9aa9dd, toneMapped: false });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(span, span), skyMat);
  sky.rotation.x = PI / 2; sky.position.set(0, WALL_H + 0.01, 0); parent.add(sky);

  const g = new THREE.Group();
  // pale glasshouse mullions
  const ribStep = S / 7, nRib = Math.floor((E - 2) / ribStep);
  for (let i = -nRib; i <= nRib; i++) {
    box(g, 0.22, 0.3, span, MAT.atriumStone, i * ribStep, WALL_H - 0.13, 0, { cast: false });
    box(g, span, 0.3, 0.22, MAT.atriumStone, 0, WALL_H - 0.15, i * ribStep, { cast: false });
    // thin brass inlays inside the ribs
    box(g, 0.06, 0.05, span, MAT.goldTrim, i * ribStep, WALL_H - 0.3, 0, { cast: false });
    box(g, span, 0.05, 0.06, MAT.goldTrim, 0, WALL_H - 0.32, i * ribStep, { cast: false });
  }
  for (const sgn of [-1, 1]) {
    box(g, span, 0.26, 0.26, MAT.atriumStone, 0, WALL_H - 0.12, sgn * (E - 0.3), { cast: false });
    box(g, 0.26, 0.26, span, MAT.atriumStone, sgn * (E - 0.3), WALL_H - 0.12, 0, { cast: false });
  }
  // central skylight rings
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.14, 10, 56), MAT.atriumStone);
  coreRing.rotation.x = PI / 2; coreRing.position.y = WALL_H - 0.2; g.add(coreRing);
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(3.48, 0.055, 8, 48), MAT.glowTeal);
  glowRing.rotation.x = PI / 2; glowRing.position.y = WALL_H - 0.31; glowRing.userData.noMerge = true; g.add(glowRing);
  const glowRing2 = new THREE.Mesh(new THREE.TorusGeometry(2.42, 0.04, 8, 48), MAT.glowMagenta);
  glowRing2.rotation.x = PI / 2; glowRing2.position.y = WALL_H - 0.25; glowRing2.userData.noMerge = true; g.add(glowRing2);
  // six radial brass ribs to the central ring
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    addMesh(g, GEO.box(5.8, 0.07, 0.09), MAT.goldTrim, Math.sin(a) * 8.0, WALL_H - 0.22, Math.cos(a) * 8.0, { ry: a, cast: false });
  }
  // neon ribbons across the ceiling
  const ribbonLen = S * 0.554, ribbonOff = S * 0.121;
  for (const sgn of [-1, 1]) {
    box(g, 0.075, 0.045, ribbonLen, MAT.glowTeal, sgn * ribbonOff, WALL_H - 0.22, 0, { cast: false, noMerge: true });
    box(g, ribbonLen, 0.045, 0.075, MAT.glowMagenta, 0, WALL_H - 0.25, sgn * ribbonOff, { cast: false, noMerge: true });
  }
  // hanging botanical vines (positions scale with the arena)
  const k = S / 56;
  const vineSpots = [[-7.2, -19], [7.2, 19], [-19, -7.2], [19, 7.2], [-19, 19], [19, -19], [-7.2, 7.2], [7.2, -7.2]];
  for (let vi = 0; vi < vineSpots.length; vi++) {
    const vx = vineSpots[vi][0] * k, vz = vineSpots[vi][1] * k;
    const len = 0.75 + (vi % 3) * 0.35;
    cyl(g, 0.018, 0.018, len, MAT.plantDark, vx, WALL_H - 0.18 - len / 2, vz, { seg: 6, cast: false });
    for (let j = 0; j < 4; j++) {
      const a = vi * 1.7 + j * 1.5;
      const leaf = addMesh(g, GEO.sphere(0.13, 8), j % 2 ? MAT.plantGreen : MAT.glowLeaf, vx + Math.cos(a) * 0.13, WALL_H - 0.28 - j * (len / 4.5), vz + Math.sin(a) * 0.13, { cast: false });
      leaf.scale.set(1.5, 0.28, 0.85); leaf.rotation.y = -a;
    }
  }
  compactGroup(g, new Set([MAT.glowTeal, MAT.glowMagenta, MAT.glowLeaf]));
  parent.add(g);
}

const FIXTURE_SPECS = [
  { x: -21.5, z: -19.5, color: 0xffd49a, corridor: false, size: 1.0 },
  { x: -21.5, z: -11.0, color: 0xffd49a, corridor: false, size: 1.0 },
  { x: -10.0, z: -21.5, color: 0xf5ead8, corridor: false, size: 0.92, flicker: 0.15 },
  { x: -10.0, z: -11.0, color: 0xf5ead8, corridor: false, size: 0.92 },
  { x: 10.5, z: -21.6, color: 0xffc684, corridor: false, size: 0.95 },
  { x: 21.0, z: -21.2, color: 0xffc684, corridor: false, size: 0.95 },
  { x: 10.2, z: -9.6, color: 0xfff2da, corridor: false, size: 0.95 },
  { x: 20.5, z: -9.6, color: 0xfff2da, corridor: false, size: 0.95 },
  { x: -20.5, z: 9.8, color: 0xffd2a0, corridor: false, size: 0.88 },
  { x: -10.2, z: 9.8, color: 0xffd2a0, corridor: false, size: 0.88 },
  { x: -20.0, z: 21.6, color: 0xffa95c, corridor: false, size: 0.9, flicker: 0.32 },
  { x: -9.2, z: 21.6, color: 0xffb46a, corridor: false, size: 0.9 },
  { x: 9.7, z: 10.0, color: 0xdbeaff, corridor: false, size: 0.82 },
  { x: 9.7, z: 17.0, color: 0xdbeaff, corridor: false, size: 0.82 },
  { x: 9.7, z: 24.0, color: 0xdbeaff, corridor: false, size: 0.82 },
  { x: 20.2, z: 8.4, color: 0xcfeaff, corridor: false, size: 0.95 },
  { x: 20.6, z: 15.8, color: 0xcfeaff, corridor: false, size: 0.95 },
  { x: 22.8, z: 22.0, color: 0xcfeaff, corridor: false, size: 0.85, flicker: 0.1 },
  { x: 0, z: -14.8, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: 0, z: -23.2, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: 0, z: 14.8, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: 0, z: 23.2, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: -14.8, z: 0, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: -23.2, z: 0, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: 14.8, z: 0, color: 0xffe2b6, corridor: true, size: 0.82 },
  { x: 23.2, z: 0, color: 0xffe2b6, corridor: true, size: 0.82 },
];

function buildFixtures(parent, anim) {
  if (B.exactAnnex) return buildAnnexFixtures(parent, anim);
  const specs = generateThemeFixtureSpecs();
  buildThemedFixtures(parent, anim, specs, B.theme);
}

function buildAnnexFixtures(parent, anim) {
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  for (let idx = 0; idx < FIXTURE_SPECS.length; idx++) {
    const s = FIXTURE_SPECS[idx];
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    box(g, 0.035, 0.42, 0.035, MAT.metalDark, -0.55, WALL_H - 0.36, 0, { cast: false });
    box(g, 0.035, 0.42, 0.035, MAT.metalDark, 0.55, WALL_H - 0.36, 0, { cast: false });
    const long = (s.corridor ? 1.75 : 2.05) * s.size;
    const short = (s.corridor ? 0.42 : 0.5) * s.size;
    rbox(g, long, 0.14, short, 0.035, MAT.fixtureBody, 0, WALL_H - 0.57, 0, { cast: false });
    const emMat = new THREE.MeshStandardMaterial({ color: 0x181818, emissive: s.color, emissiveIntensity: 3.0, roughness: 0.35, metalness: 0.05, toneMapped: false });
    const cells = s.corridor ? 2 : 3;
    const cw = (long - 0.16) / cells - 0.05;
    for (let c = 0; c < cells; c++) {
      const cx = -long / 2 + 0.08 + cw / 2 + c * (cw + 0.05) + 0.01;
      box(g, cw, 0.035, short - 0.14, emMat, cx, WALL_H - 0.655, 0, { cast: false, receive: false, noMerge: true });
    }
    for (const side of [-1, 1]) box(g, long, 0.04, 0.04, MAT.metalDark, 0, WALL_H - 0.69, side * (short / 2 - 0.035), { cast: false });
    compactGroup(g, new Set([emMat]));
    parent.add(g);

    const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: s.color, transparent: true, opacity: s.corridor ? 0.2 : 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.rotation.x = -PI / 2;
    const poolSize = s.corridor ? 6.2 : 8.2;
    pool.scale.set(poolSize, poolSize, 1);
    pool.position.set(s.x, 0.035 + (idx % 5) * 0.0012, s.z);
    pool.renderOrder = 1;
    parent.add(pool);

    const haloMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: s.color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const halo = new THREE.Mesh(poolGeo, haloMat);
    halo.rotation.x = PI / 2;
    halo.scale.set(3.0, 2.0, 1);
    halo.position.set(s.x, WALL_H - 0.7, s.z);
    parent.add(halo);

    if (s.flicker) {
      const base = 3.0 + (idx % 3) * 0.08, phase = idx * 1.37, flicker = s.flicker, basePool = poolMat.opacity;
      anim.push((t) => {
        const n = Math.sin(t * 23 + phase) * Math.sin(t * 7.3 + phase * 2.1);
        let f = 1;
        if (n > 0.45) f = 0.35 + 0.2 * Math.sin(t * 61);
        else if (n > 0.3) f = 0.72;
        const k = 1 - flicker + flicker * f;
        emMat.emissiveIntensity = base * k;
        poolMat.opacity = basePool * k;
        haloMat.opacity = 0.3 * k;
      });
    }
  }
  // hub ring chandelier
  const hub = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.075, 10, 48), MAT.fixtureBody);
  ring.rotation.x = PI / 2; ring.position.y = WALL_H - 0.78; hub.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.045, 8, 40), MAT.brass);
  ring2.rotation.x = PI / 2; ring2.position.y = WALL_H - 0.72; hub.add(ring2);
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x181818, emissive: 0xffe6c2, emissiveIntensity: 3.4, roughness: 0.4, toneMapped: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    const rod = new THREE.Mesh(GEO.cyl(0.012, 0.012, 0.5, 6), MAT.metalDark);
    rod.position.set(Math.cos(a) * 1.5, WALL_H - 0.45, Math.sin(a) * 1.5); hub.add(rod);
    const bulb = new THREE.Mesh(GEO.sphere(0.11, 12), hubMat);
    bulb.position.set(Math.cos(a) * 1.5, WALL_H - 0.82, Math.sin(a) * 1.5); hub.add(bulb);
  }
  compactGroup(hub, new Set([hubMat]));
  parent.add(hub);
  const hubPool = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ map: TX.lightPool, color: 0xffdca8, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  hubPool.rotation.x = -PI / 2; hubPool.scale.set(11, 11, 1); hubPool.position.set(0, 0.036, 0); parent.add(hubPool);
  anim.push((t) => { hubMat.emissiveIntensity = 3.3 + Math.sin(t * 1.6) * 0.22; });
}

function generateThemeFixtureSpecs() {
  const foundry = B.theme === 'foundry';
  const acc = accentHex(B.cfg && B.cfg.accent, foundry ? 0xffb066 : 0x7ff5e2);
  const alt = accentHex(B.cfg && B.cfg.hatchLine, foundry ? 0xffc27a : 0xff7fe4);
  const colors = foundry ? [acc, alt, 0xffc27a, 0x9bd8ff] : [acc, alt, 0xffdf9e, 0x9cc2ff];
  const specs = [];
  const maxSpecs = Math.max(32, Math.min(48, B.rooms.length * 3));
  const add = (x, z, corridor) => {
    if (specs.length >= maxSpecs) return;
    for (const s of specs) if (Math.hypot(s.x - x, s.z - z) < 2.7) return;
    specs.push({ x, z, corridor, color: colors[specs.length % colors.length], size: corridor ? 0.86 : 0.96, flicker: (specs.length % 7 === 3) ? (foundry ? 0.24 : 0.08) : 0 });
  };
  for (const r of B.rooms) {
    const w = Math.max(1, r.x2 - r.x1), d = Math.max(1, r.z2 - r.z1);
    const n = Math.max(1, Math.min(4, Math.round((w * d) / 120)));
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / d))));
    const rows = Math.ceil(n / cols);
    for (let k = 0; k < n; k++) {
      const ix = k % cols, iz = Math.floor(k / cols);
      add(r.x1 + (w * (ix + 0.5)) / cols, r.z1 + (d * (iz + 0.5)) / rows, false);
    }
  }
  for (const c of B.corridor) {
    const w = c.x2 - c.x1, d = c.z2 - c.z1;
    const alongX = w >= d;
    const L = Math.max(w, d);
    const n = Math.max(1, Math.round(L / 13));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      add(alongX ? c.x1 + w * t : (c.x1 + c.x2) / 2, alongX ? (c.z1 + c.z2) / 2 : c.z1 + d * t, true);
    }
  }
  if (!specs.length) specs.push({ x: 0, z: 0, corridor: false, color: colors[0], size: 1, flicker: 0 });
  return specs;
}

function buildThemedFixtures(parent, anim, specs, style) {
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  const foundry = style === 'foundry';
  for (let idx = 0; idx < specs.length; idx++) {
    const s = specs[idx];
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    const emMat = new THREE.MeshStandardMaterial({ color: 0x181414, emissive: s.color, emissiveIntensity: foundry ? 3.0 : 2.8, roughness: 0.35, metalness: 0.05, toneMapped: false });
    if (foundry) {
      for (const sx of [-1, 1]) box(g, 0.035, 0.46, 0.035, MAT.foundryBeam, sx * 0.74, WALL_H - 0.34, 0, { cast: false });
      rbox(g, 1.95, 0.17, 0.6, 0.04, MAT.foundryFrame, 0, WALL_H - 0.6, 0, { cast: false });
      box(g, 1.65, 0.05, 0.43, emMat, 0, WALL_H - 0.7, 0, { cast: false, receive: false, noMerge: true });
      for (let k = -2; k <= 2; k++) {
        box(g, 0.045, 0.1, 0.48, MAT.foundryBeam, k * 0.36, WALL_H - 0.74, 0, { cast: false });
        addMesh(g, GEO.box(0.44, 0.03, 0.04), MAT.foundryTrim, k * 0.36, WALL_H - 0.8, 0, { cast: false });
      }
    } else {
      const rod = new THREE.Mesh(GEO.cyl(0.022, 0.022, 0.42, 6), MAT.goldTrim); rod.position.set(0, WALL_H - 0.3, 0); g.add(rod);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.045, 8, 26), emMat);
      ring.rotation.x = PI / 2; ring.position.set(0, WALL_H - 0.62, 0); ring.userData.noMerge = true; g.add(ring);
      const cap = new THREE.Mesh(GEO.cyl(0.18, 0.07, 0.16, 12), MAT.atriumStone); cap.position.set(0, WALL_H - 0.48, 0); g.add(cap);
      sph(g, 0.095, emMat, 0, WALL_H - 0.66, 0, { cast: false, noMerge: true });
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * PI * 2;
        addMesh(g, GEO.box(0.028, 0.03, 0.12), MAT.goldTrim, Math.sin(a) * 0.53, WALL_H - 0.58, Math.cos(a) * 0.53, { ry: a, cast: false });
      }
    }
    compactGroup(g, new Set([emMat]));
    parent.add(g);

    const scale = foundry ? 5.6 : 5.2;
    const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: s.color, transparent: true, opacity: foundry ? 0.17 : 0.15, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.rotation.x = -PI / 2;
    pool.scale.set(scale, scale, 1);
    pool.position.set(s.x, 0.036 + (idx % 5) * 0.0012, s.z);
    pool.renderOrder = 1;
    parent.add(pool);

    const haloMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: s.color, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const halo = new THREE.Mesh(poolGeo, haloMat);
    halo.rotation.x = PI / 2; halo.scale.set(foundry ? 3.0 : 2.2, foundry ? 1.6 : 2.2, 1);
    halo.position.set(s.x, WALL_H - (foundry ? 0.78 : 0.72), s.z);
    parent.add(halo);

    if (s.flicker) {
      const base = foundry ? 3.0 : 2.8, phase = idx * 1.37, flicker = s.flicker, basePool = poolMat.opacity;
      anim.push((t) => {
        const n = Math.sin(t * 21 + phase) * Math.sin(t * 6.7 + phase * 2.1);
        let f = 1;
        if (n > 0.45) f = 0.42 + 0.2 * Math.sin(t * 57);
        else if (n > 0.3) f = 0.76;
        const k = 1 - flicker + flicker * f;
        emMat.emissiveIntensity = base * k;
        poolMat.opacity = basePool * k;
        haloMat.opacity = 0.2 * k;
      });
    }
  }

  if (B.map.proceduralPOI) return;

  // Theme hub centerpiece.
  const hubAccent = accentHex(B.cfg && B.cfg.accent, foundry ? 0xff7a30 : 0x3ff5d0);
  const hubAlt = accentHex(B.cfg && B.cfg.hatchLine, foundry ? 0xffc070 : 0xff4fd8);
  const hub = new THREE.Group();
  hub.position.y = WALL_H - 0.82;
  if (foundry) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.085, 10, 48), MAT.foundryFrame);
    ring.rotation.x = PI / 2; hub.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.04, 8, 40), MAT.foundryTrim);
    ring2.rotation.x = PI / 2; ring2.position.y = 0.08; hub.add(ring2);
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x1c0c05, emissive: hubAlt, emissiveIntensity: 3.3, roughness: 0.4, toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      const rod = new THREE.Mesh(GEO.cyl(0.012, 0.012, 0.52, 6), MAT.foundryBeam);
      rod.position.set(Math.cos(a) * 1.7, 0.3, Math.sin(a) * 1.7); hub.add(rod);
      const bulb = new THREE.Mesh(GEO.sphere(0.125, 12), hubMat);
      bulb.position.set(Math.cos(a) * 1.7, -0.02, Math.sin(a) * 1.7); hub.add(bulb);
    }
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.11, 10, 32), hubMat);
    core.rotation.x = PI / 2; core.position.y = -0.22; hub.add(core);
    compactGroup(hub, new Set([hubMat]));
    parent.add(hub);
    const hubPool = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ map: TX.lightPool, color: hubAccent, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    hubPool.rotation.x = -PI / 2; hubPool.scale.set(12, 12, 1); hubPool.position.set(0, 0.037, 0); parent.add(hubPool);
    anim.push((t) => { hubMat.emissiveIntensity = 3.1 + Math.sin(t * 2.1) * 0.35; hubPool.material.opacity = 0.2 + Math.sin(t * 1.4) * 0.05; });
  } else {
    const tealMat = new THREE.MeshStandardMaterial({ color: 0x0a1d1b, emissive: hubAccent, emissiveIntensity: 3.0, roughness: 0.35, toneMapped: false });
    const magMat = new THREE.MeshStandardMaterial({ color: 0x1a0918, emissive: hubAlt, emissiveIntensity: 2.8, roughness: 0.35, toneMapped: false });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.06, 10, 52), tealMat);
    r1.rotation.x = PI / 2; hub.add(r1);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.045, 8, 44), magMat);
    r2.rotation.x = PI / 2; r2.position.y = 0.14; hub.add(r2);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      const rod = new THREE.Mesh(GEO.cyl(0.012, 0.012, 0.64, 6), MAT.goldTrim);
      rod.position.set(Math.cos(a) * 1.62, 0.42, Math.sin(a) * 1.62); hub.add(rod);
      const orb = new THREE.Mesh(GEO.sphere(0.11, 12), i % 2 ? magMat : tealMat);
      orb.position.set(Math.cos(a) * 1.62, 0.06, Math.sin(a) * 1.62); hub.add(orb);
    }
    compactGroup(hub, new Set([tealMat, magMat]));
    parent.add(hub);
    const p1 = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ map: TX.lightPool, color: hubAccent, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    p1.rotation.x = -PI / 2; p1.scale.set(11, 11, 1); p1.position.set(0, 0.037, 0); parent.add(p1);
    const p2 = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ map: TX.lightPool, color: hubAlt, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    p2.rotation.x = -PI / 2; p2.scale.set(8, 8, 1); p2.position.set(0, 0.038, 0); parent.add(p2);
    anim.push((t) => {
      tealMat.emissiveIntensity = 2.8 + Math.sin(t * 1.6) * 0.3;
      magMat.emissiveIntensity = 2.6 + Math.sin(t * 1.9 + 1.4) * 0.3;
      hub.rotation.y = Math.sin(t * 0.25) * 0.12;
    });
  }
}

// ---------------------------------------------------------------------------
// Signage, posters, rugs, small wall dressing
// ---------------------------------------------------------------------------
function buildSigns(parent) {
  if (!B.exactAnnex) return buildThemedSigns(parent);
  const doorSigns = [
    ['ARCHIVE', 'SECTOR A1 // NORTH-WEST', '#d9a441', -19.5, 3.82, -3.982, 0],
    ['STORAGE', 'SECTOR A2 // NORTH', '#d9a441', -3.982, 3.82, -19.5, PI / 2],
    ['LOUNGE', 'SECTOR B1 // EAST', '#ff6b45', 3.982, 3.82, -19.5, -PI / 2],
    ['KITCHEN', 'SECTOR B2 // NORTH', '#ffb054', 10, 3.82, -3.982, 0],
    ['KITCHEN', 'SECTOR B2 // NORTH', '#ffb054', 21, 3.82, -3.982, 0],
    ['DORMS', 'SECTOR C1 // SOUTH', '#6fa7ff', -19.5, 3.82, 3.982, PI],
    ['DORMS', 'SECTOR C1 // SOUTH', '#6fa7ff', -9, 3.82, 3.982, PI],
    ['UTILITY', 'SECTOR C2 // SOUTH', '#ff8f4d', -3.982, 3.82, 21, PI / 2],
    ['OFFICE', 'SECTOR D1 // SOUTH-EAST', '#8fb8ff', 9.5, 3.82, 3.982, PI],
    ['OFFICE', 'SECTOR D1 // EAST', '#8fb8ff', 3.982, 3.82, 12, -PI / 2],
    ['OFFICE', 'SECTOR D1 // EAST', '#8fb8ff', 3.982, 3.82, 21, -PI / 2],
    ['LAB', 'SECTOR D2 // CONTAINMENT', '#52e3ff', 21, 3.82, 3.982, PI],
  ];
  for (const [title, sub, accent, x, y, z, ry] of doorSigns) {
    const tex = makeSignTexture(title, sub, accent, { w: 512, h: 132 });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.42, roughness: 0.6, metalness: 0.05 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 0.71), mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    parent.add(m);
  }

  const hangSigns = [
    ['▲ ARCHIVE · STORAGE', 'NORTH WING', '#d9a441', 0, -5.4, 0, 3.6, 0.8],
    ['▼ DORMS · UTILITY', 'SOUTH WING', '#ff8f4d', 0, 5.4, PI, 3.6, 0.8],
    ['▲ LOUNGE · KITCHEN', 'EAST WING', '#ff6b45', -5.4, 0, PI / 2, 3.7, 0.8],
    ['▼ OFFICE · LAB', 'SOUTH-EAST WING', '#8fb8ff', 5.4, 0, -PI / 2, 3.7, 0.8],
  ];
  for (const [title, sub, accent, x, z, ry, w, h] of hangSigns) {
    const g = new THREE.Group();
    const tex = makeSignTexture(title, sub, accent, { w: 640, h: 140, align: 'center' });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.5, roughness: 0.55, side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    p.position.y = 3.86; g.add(p);
    box(g, w + 0.08, 0.05, 0.06, MAT.metalDark, 0, 3.86 + h / 2, 0, { cast: false });
    box(g, w + 0.08, 0.05, 0.06, MAT.metalDark, 0, 3.86 - h / 2, 0, { cast: false });
    box(g, 0.025, WALL_H - 4.28, 0.025, MAT.metalDark, -w * 0.36, (WALL_H + 4.28) / 2, 0, { cast: false });
    box(g, 0.025, WALL_H - 4.28, 0.025, MAT.metalDark, w * 0.36, (WALL_H + 4.28) / 2, 0, { cast: false });
    compactGroup(g, new Set([mat]));
    g.position.set(x, 0, z); g.rotation.y = ry;
    parent.add(g);
  }

  const posters = [
    [0, 10.4, 2.45, -27.2, 0],
    [1, -27.18, 2.55, 10.1, PI / 2],
    [2, -24.3, 2.65, -27.18, 0],
    [3, 8.4, 2.45, 27.18, PI],
    [1, -27.18, 2.6, 19.2, PI / 2],
    [2, 16.02, 2.6, 15.2, PI / 2],
    [0, 17.2, 2.55, -15.98, PI],
  ];
  for (const [kind, x, y, z, ry] of posters) {
    const tex = makePosterTexture(kind);
    const g = new THREE.Group();
    const art = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 1.62), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.02, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.06 }));
    art.position.z = 0.035; g.add(art);
    box(g, 1.26, 1.72, 0.035, MAT.metalDark, 0, 0, 0, { cast: false });
    box(g, 1.32, 0.06, 0.07, MAT.brass, 0, 0.86, 0.01, { cast: false });
    box(g, 1.32, 0.06, 0.07, MAT.brass, 0, -0.86, 0.01, { cast: false });
    g.position.set(x, y, z); g.rotation.y = ry;
    parent.add(g);
  }

  for (const [x, z, ry] of [[-3.7, -21.8, PI / 2], [3.7, 9.7, -PI / 2], [-16.5, -3.7, 0], [16.0, 3.7, PI]]) {
    const g = new THREE.Group();
    box(g, 0.05, 0.5, 0.36, MAT.metalDark, 0, 1.35, -0.1, { cast: false });
    cyl(g, 0.105, 0.115, 0.46, MAT.redPaint, 0, 1.35, 0.06, { seg: 14 });
    cyl(g, 0.045, 0.06, 0.1, MAT.blackMetal, 0, 1.63, 0.06, { seg: 10 });
    box(g, 0.22, 0.035, 0.05, MAT.blackMetal, 0.06, 1.7, 0.07, { cast: false });
    cyl(g, 0.025, 0.025, 0.36, MAT.rubber, 0.16, 1.46, 0.08, { rz: 0.18, seg: 8, cast: false });
    g.position.set(x, 0, z); g.rotation.y = ry;
    compactGroup(g); parent.add(g);
  }

  for (const [x, y, z, ry] of [[-3.96, 2.9, -11.5, PI / 2], [3.96, 2.9, 12.5, -PI / 2], [-12.5, 2.9, -3.96, 0], [12.5, 2.9, 3.96, PI]]) {
    const g = new THREE.Group();
    box(g, 1.1, 0.55, 0.08, MAT.metalMid, 0, 0, 0, { cast: false });
    for (let i = 0; i < 6; i++) box(g, 0.9, 0.04, 0.11, MAT.blackMetal, 0, -0.18 + i * 0.072, 0.01, { cast: false });
    box(g, 0.7, 0.34, 0.12, MAT.fixtureBody, 1.3, -0.02, 0.03, { cast: false });
    box(g, 0.1, 0.1, 0.03, MAT.glowGreen, 1.2, 0.08, 0.1, { cast: false, receive: false });
    box(g, 0.1, 0.1, 0.03, MAT.glowAmber, 1.42, 0.08, 0.1, { cast: false, receive: false });
    compactGroup(g);
    g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  }
}

function buildThemedSigns(parent) {
  const cfg = B.cfg || THEMES[B.theme] || THEMES.annex;
  const dark = cfg.signDark || '#0b0e12';
  const src = Array.isArray(B.map.signs) && B.map.signs.length ? B.map.signs : null;
  const hasHanging = Array.isArray(B.map.hangingSigns) && B.map.hangingSigns.length > 0;
  const fallback = hasHanging ? [] : B.rooms.map((r) => ({
    title: r.name || 'SECTOR', sub: `SECTOR ${r.tag || ''} // ${B.map.shortName || B.map.name || ''}`.trim(),
    accent: r.accent || cfg.signAccent,
    x: (r.x1 + r.x2) / 2, y: 3.62, z: (r.z1 + r.z2) / 2, ry: 0, w: Math.min(2.9, Math.max(1.6, (r.x2 - r.x1) * 0.2)),
  }));
  for (const s of (src || fallback)) {
    if (!s || typeof s !== 'object') continue;
    const x = +s.x, y = +s.y || 3.62, z = +s.z, ry = +s.ry || 0;
    if (![x, y, z].every(Number.isFinite)) continue;
    const w = Math.min(5.4, Math.max(1.3, +s.w || 2.75));
    const h = +s.h || w * 0.258;
    const title = String(s.title ?? 'SECTOR');
    const sub = String(s.sub ?? '');
    const accent = s.accent || cfg.signAccent;
    const tex = makeSignTexture(title, sub, accent, { w: 512, h: 132, dark });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: B.theme === 'atrium' ? 0.5 : 0.42, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z); mesh.rotation.y = ry;
    parent.add(mesh);
  }

  for (const s of (Array.isArray(B.map.hangingSigns) ? B.map.hangingSigns : [])) {
    if (!s || typeof s !== 'object') continue;
    const x = +s.x, z = +s.z, ry = +s.ry || 0;
    if (![x, z].every(Number.isFinite)) continue;
    const w = Math.min(6.6, Math.max(2.2, +s.w || 3.6));
    const h = +s.h || 0.8;
    const y = +s.y || 3.86;
    const title = String(s.title ?? 'SECTOR');
    const sub = String(s.sub ?? '');
    const accent = s.accent || cfg.signAccent;
    const g = new THREE.Group();
    const tex = makeSignTexture(title, sub, accent, { w: 640, h: 140, align: 'center', dark });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.5, roughness: 0.55, side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    p.position.y = y; g.add(p);
    box(g, w + 0.08, 0.05, 0.06, MAT.metalDark, 0, y + h / 2, 0, { cast: false });
    box(g, w + 0.08, 0.05, 0.06, MAT.metalDark, 0, y - h / 2, 0, { cast: false });
    const cable = Math.max(0.08, WALL_H - (y + h / 2 + 0.05));
    for (const sx of [-0.36, 0.36]) box(g, 0.025, cable, 0.025, MAT.metalDark, w * sx, y + h / 2 + cable / 2, 0, { cast: false });
    compactGroup(g, new Set([mat]));
    g.position.set(x, 0, z); g.rotation.y = ry;
    parent.add(g);
  }
}

function buildArenaRugs(parent) {
  // Procedural arenas: corridor runners sized to each floor-plan piece, plus classic rugs in rooms.
  const style = B.theme;
  const accent = accentHex(B.cfg && B.cfg.accent, 0xffb066);
  for (const c of B.corridor) {
    const w = c.x2 - c.x1, d = c.z2 - c.z1, alongX = w >= d;
    const short = Math.min(w, d);
    const band = Math.min(short - 1.3, style === 'foundry' ? 1.9 : 2.5);
    if (band < 0.65) continue;
    const len = Math.max(w, d) - 0.9;
    const cx = (c.x1 + c.x2) / 2, cz = (c.z1 + c.z2) / 2;
    const mat = style === 'foundry'
      ? new THREE.MeshStandardMaterial({ map: TX.plate, color: 0x8f7a66, roughness: 0.6, metalness: 0.34, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      : new THREE.MeshStandardMaterial({ map: TX.terrazzo, color: 0x9fd6cc, roughness: 0.32, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? len : band, alongX ? band : len), mat);
    runner.rotation.x = -PI / 2; runner.position.set(cx, 0.019, cz); runner.receiveShadow = true; parent.add(runner);
    const edgeMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const s of [-1, 1]) {
      const ew = alongX ? len : 0.085, ed = alongX ? 0.085 : len;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(ew, ed), edgeMat);
      strip.rotation.x = -PI / 2;
      strip.position.set(cx + (alongX ? 0 : s * (band / 2 - 0.06)), 0.023, cz + (alongX ? s * (band / 2 - 0.06) : 0));
      parent.add(strip);
    }
  }
  if (style !== 'annex') return;
  for (let i = 0; i < B.rooms.length; i++) {
    const r = B.rooms[i], w = r.x2 - r.x1, d = r.z2 - r.z1;
    if (w < 5.2 || d < 5.2) continue;
    const rw = Math.min(4.2, w - 2.6), rd = Math.min(2.7, d - 2.6);
    const mat = new THREE.MeshStandardMaterial({ map: i % 2 ? TX.rug2 : TX.rug, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), mat);
    m.rotation.x = -PI / 2; m.position.set((r.x1 + r.x2) / 2, 0.021, (r.z1 + r.z2) / 2); m.receiveShadow = true;
    parent.add(m);
  }
}

function buildRugs(parent) {
  if (B.map.proceduralPOI) return buildArenaRugs(parent);
  if (B.theme === 'foundry') {
    // Steel walkway runners around the furnace ring with hazard-yellow edges.
    const mat = new THREE.MeshStandardMaterial({ map: TX.plate, color: 0x8b7156, roughness: 0.62, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const runnerGeo = new THREE.PlaneGeometry(27, 1.7);
    const stripGeo = new THREE.PlaneGeometry(27, 0.07);
    for (const [x, z, rot] of [[0, -13.5, 0], [0, 13.5, 0], [-13.5, 0, PI / 2], [13.5, 0, PI / 2]]) {
      const m = new THREE.Mesh(runnerGeo, mat);
      m.rotation.x = -PI / 2; m.rotation.z = rot; m.position.set(x, 0.019, z); m.receiveShadow = true; parent.add(m);
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(stripGeo, MAT.yellowPaint);
        strip.rotation.x = -PI / 2; strip.rotation.z = rot;
        strip.position.set(x + (rot ? s * 0.8 : 0), 0.022, z + (rot ? 0 : s * 0.8));
        strip.receiveShadow = true; parent.add(strip);
      }
    }
    return;
  }
  if (B.theme === 'atrium') {
    // Polished promenade runner with brass edging.
    const mat = new THREE.MeshStandardMaterial({ map: TX.terrazzo, color: 0x86c7be, roughness: 0.34, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 45), mat);
    m.rotation.x = -PI / 2; m.position.set(0, 0.019, 0); m.receiveShadow = true; parent.add(m);
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 45), MAT.goldTrim);
      st.rotation.x = -PI / 2; st.position.set(s * 1.26, 0.022, 0); parent.add(st);
    }
    return;
  }
  const rugs = [
    [TX.rug, 19.8, -22.6, 8.4, 4.8, 0],
    [TX.rug2, -18.4, 9.6, 4.6, 2.8, 0.02],
    [TX.rug2, 9.3, 19.8, 3.2, 7.4, 0.01],
    [TX.rug, -20.6, -19.2, 4.2, 3.0, 0.05],
    [TX.rug2, 10.6, -11.0, 2.6, 4.6, -0.02],
  ];
  for (const [tex, x, z, w, d, rot] of rugs) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.98, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -PI / 2; m.rotation.z = rot; m.position.set(x, 0.017, z); m.receiveShadow = true;
    parent.add(m);
  }
}

// ---------------------------------------------------------------------------
// Lockers
// ---------------------------------------------------------------------------
function buildLockers(parent, state) {
  const tcfg = B.cfg || THEMES[B.theme] || THEMES.annex;
  const colors = tcfg.lockerColors;
  for (const l of B.lockers) {
    const bodyMat = new THREE.MeshStandardMaterial({ color: colors[l.id % colors.length], roughness: 0.46, metalness: 0.55 });
    const wrapper = new THREE.Group();
    wrapper.position.set(l.x, 0, l.z);
    wrapper.rotation.y = l.yaw;

    const body = new THREE.Group();
    rbox(body, 1.12, 2.24, 0.62, 0.035, bodyMat, 0, 1.15, -0.02);
    box(body, 1.06, 0.09, 0.56, MAT.metalDark, 0, 0.075, -0.02);
    box(body, 1.14, 0.055, 0.66, MAT.metalDark, 0, 2.28, -0.02);
    rbox(body, 1.17, 0.07, 0.69, 0.025, MAT.metalMid, 0, 2.33, -0.02);
    for (let i = 0; i < 4; i++) {
      box(body, 0.015, 0.025, 0.3, MAT.blackMetal, -0.565, 1.72 + i * 0.07, -0.02, { cast: false });
      box(body, 0.015, 0.025, 0.3, MAT.blackMetal, 0.565, 1.72 + i * 0.07, -0.02, { cast: false });
    }
    box(body, 1.0, 2.05, 0.01, MAT.blackMetal, 0, 1.14, 0.3, { cast: false });
    compactGroup(body);
    wrapper.add(body);

    // Door leaf: hinge is leaf-local x=0 (wrapper x=-0.505), door extends toward +x.
    const leaf = new THREE.Group();
    leaf.position.set(-0.505, 0, 0);
    rbox(leaf, 1.01, 2.04, 0.045, 0.022, bodyMat, 0.505, 1.14, 0.325);
    box(leaf, 0.82, 0.04, 0.025, MAT.metalMid, 0.505, 1.98, 0.355, { cast: false });
    box(leaf, 0.82, 0.04, 0.025, MAT.metalMid, 0.505, 0.32, 0.355, { cast: false });
    for (let i = 0; i < 7; i++) box(leaf, 0.62, 0.025, 0.03, MAT.blackMetal, 0.505, 1.66 + i * 0.062, 0.352, { rz: -0.35, cast: false });
    rbox(leaf, 0.055, 0.24, 0.06, 0.015, MAT.metalLight, 0.885, 1.16, 0.375, { cast: false });
    rbox(leaf, 0.11, 0.05, 0.05, 0.018, MAT.brass, 0.85, 1.25, 0.385, { cast: false });
    cyl(leaf, 0.03, 0.03, 0.03, MAT.brass, 0.855, 1.02, 0.365, { rx: PI / 2, seg: 10, cast: false });
    for (const hy of [0.32, 1.14, 1.96]) cyl(leaf, 0.028, 0.028, 0.16, MAT.metalMid, 0.018, hy, 0.355, { seg: 8, cast: false });
    compactGroup(leaf);

    const plateDark = B.exactAnnex ? '#12151a' : (tcfg.signDark || '#12151a');
    const plateTex = makeSignTexture(String(l.id + 1).padStart(2, '0'), String(l.room || '').toUpperCase(), tcfg.signAccent || '#caa257', { w: 256, h: 96, dark: plateDark, align: 'center' });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshStandardMaterial({ map: plateTex, emissive: 0xffffff, emissiveMap: plateTex, emissiveIntensity: 0.28, roughness: 0.5 }));
    plate.position.set(0.51, 2.08, 0.353); leaf.add(plate);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff3b2a, toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), ledMat);
    led.position.set(0.93, 2.14, 0.355); leaf.add(led);
    const haloTex = TX.lightPool;
    const ledHaloMat = new THREE.MeshBasicMaterial({ map: haloTex, color: 0xff3b2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ledHalo = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), ledHaloMat);
    ledHalo.position.set(0.93, 2.14, 0.362); leaf.add(ledHalo);

    wrapper.add(leaf);
    parent.add(wrapper);
    state.lockers[l.id] = { pivot: leaf, ledMat, ledHaloMat, occupied: false, angle: 0, target: 0 };
  }
}

// ---------------------------------------------------------------------------
// Prop helpers + archive / storage / office furniture
// ---------------------------------------------------------------------------
function texGlowMat(tex, intensity = 1.5, opts = {}) {
  const key = `tg|${tex.uuid}|${intensity}|${opts.side || 0}|${opts.transparent || 0}`;
  let m = _cachedMat.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: intensity,
      roughness: 0.35, metalness: 0.05, ...opts,
    });
    _cachedMat.set(key, m);
  }
  return m;
}

function crate(g, w, h, d, x, y, z, bodyMat = MAT.woodLight, slatMat = MAT.woodDark) {
  rbox(g, w, h, d, 0.03, bodyMat, x, y, z);
  const t = 0.055;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, t, h + 0.02, t, slatMat, x + sx * (w / 2 - t / 2 + 0.01), y, z + sz * (d / 2 - t / 2 + 0.01));
    }
    box(g, t, t, d + 0.02, slatMat, x + sx * (w / 2 - t / 2 + 0.012), y + h / 2 - t / 2, z);
    box(g, t, t, d + 0.02, slatMat, x + sx * (w / 2 - t / 2 + 0.012), y - h / 2 + t / 2, z);
  }
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) box(g, w + 0.02, t, t, slatMat, x, y + sy * (h / 2 - t / 2), z + sz * (d / 2 - t / 2 + 0.01));
  }
  // diagonal brace on both x faces
  for (const sx of [-1, 1]) {
    const len = Math.hypot(h * 0.86, d * 0.86);
    const ang = Math.atan2(d * 0.86, h * 0.86);
    addMesh(g, GEO.box(t, len, 0.07), slatMat, x + sx * (w / 2 + 0.012), y, z, { rz: PI / 2, rx: sx * ang, cast: false });
  }
}

function buildShelf(g, f) {
  const alongZ = f.d > f.w;
  const L = Math.max(f.w, f.d) - 0.06;
  const D = Math.min(f.w, f.d);
  const H = 2.38;
  const put = (a, y, off, lenA, h, th, mat, opt = {}) => (alongZ ? box(g, th, h, lenA, mat, off, y, a, opt) : box(g, lenA, h, th, mat, a, y, off, opt));
  for (const e of [-1, 1]) put(e * (L / 2 - 0.045), H / 2 + 0.02, 0, 0.09, H + 0.06, D, MAT.woodDark);
  put(0, H / 2 + 0.02, -D / 2 + 0.035, L, H + 0.06, 0.04, MAT.woodDark);
  put(0, H + 0.03, 0, L + 0.05, 0.07, D + 0.04, MAT.woodDark);
  put(0, 0.09, 0, L + 0.02, 0.18, D, MAT.woodDark);
  const ys = [0.55, 1.0, 1.44, 1.88, 2.3];
  for (const y of ys) put(0, y, 0, L, 0.055, D, MAT.woodDark);
  const books = [MAT.fabricRust, MAT.fabricNavy, MAT.fabricTeal, MAT.fabricMustard, MAT.fabricCream, MAT.woodDark, MAT.redPaint, MAT.greenPaint, MAT.paper, MAT.terracotta];
  for (let row = 0; row < 4; row++) {
    const baseY = ys[row] + 0.028;
    let cur = -L / 2 + 0.1;
    while (cur < L / 2 - 0.12) {
      const bw = rnd(0.055, 0.125);
      if (rng() < 0.07) { cur += rnd(0.15, 0.35); continue; }
      const bh = rnd(0.22, Math.min(0.4, ys[row + 1] - ys[row] - 0.12));
      const bd = D * rnd(0.62, 0.8);
      const off = rnd(-D / 2 + bd / 2 + 0.05, D / 2 - bd / 2 - 0.06);
      put(cur + bw / 2, baseY + bh / 2, off, bw, bh, bd, pick(books));
      // spine band
      if (rng() > 0.55) put(cur + bw / 2, baseY + bh * 0.72, off, bw + 0.004, 0.025, bd + 0.004, pick(books));
      cur += bw + 0.006;
    }
  }
  // top decor: stacked books + small box
  put(-L / 2 + 0.42, 2.36, 0, 0.48, 0.05, D * 0.55, MAT.fabricNavy);
  put(-L / 2 + 0.4, 2.42, 0, 0.42, 0.06, D * 0.5, MAT.fabricRust, { ry: 0.12 });
  put(L / 2 - 0.45, 2.4, 0, 0.5, 0.16, D * 0.5, MAT.metalDark);
}

function buildTable(g, f) {
  const h = f.h || 0.9, w = f.w, d = f.d;
  rbox(g, w, 0.075, d, 0.03, MAT.woodDark, 0, h - 0.04, 0);
  rbox(g, w - 0.22, 0.11, d - 0.22, 0.02, MAT.wood, 0, h - 0.14, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    cyl(g, 0.055, 0.042, h - 0.08, MAT.woodDark, sx * (w / 2 - 0.16), (h - 0.08) / 2, sz * (d / 2 - 0.16), { seg: 10 });
    rbox(g, 0.12, 0.06, 0.12, 0.015, MAT.brass, sx * (w / 2 - 0.16), 0.03, sz * (d / 2 - 0.16), { cast: false });
  }
  box(g, w - 0.42, 0.05, 0.05, MAT.woodDark, 0, 0.24, 0, { cast: false });
  // banker lamp
  const lx = -w * 0.28;
  cyl(g, 0.1, 0.12, 0.025, MAT.brass, lx, h + 0.02, -0.15, { seg: 14 });
  cyl(g, 0.014, 0.014, 0.34, MAT.brass, lx, h + 0.19, -0.15, { seg: 8 });
  addMesh(g, new THREE.CylinderGeometry(0.055, 0.14, 0.14, 12, 1, true), MAT.greenPaint, lx, h + 0.37, -0.1, { rx: 0.28, cast: false });
  sph(g, 0.045, MAT.glowWarm, lx, h + 0.33, -0.08, { seg: 10, cast: false });
  // open book + stacked books + papers
  box(g, 0.42, 0.03, 0.3, MAT.paper, 0.12, h + 0.02, 0.08, { ry: 0.12 });
  box(g, 0.2, 0.035, 0.29, MAT.fabricCream, 0.0, h + 0.04, 0.08, { ry: 0.12 });
  box(g, 0.2, 0.035, 0.29, MAT.fabricCream, 0.24, h + 0.04, 0.08, { ry: 0.12 });
  for (let i = 0; i < 3; i++) rbox(g, 0.34 - i * 0.03, 0.045, 0.25, 0.01, pick([MAT.fabricRust, MAT.fabricNavy, MAT.fabricMustard]), w * 0.27, h + 0.025 + i * 0.047, -0.2, { ry: rnd(-0.2, 0.2) });
  sph(g, 0.085, MAT.terracotta, w * 0.28, h + 0.085, 0.28, { cast: false });
  for (let i = 0; i < 4; i++) sph(g, 0.075, i % 2 ? MAT.plantGreen : MAT.plantDark, w * 0.28 + Math.cos(i * 1.6) * 0.08, h + 0.19, 0.28 + Math.sin(i * 1.6) * 0.08, { cast: false });
}

function buildCabinet(g, f) {
  const w = f.w, d = f.d, h = 1.34;
  rbox(g, w, h, d, 0.035, MAT.metalMid, 0, h / 2 + 0.03, 0);
  box(g, w - 0.08, 0.06, d - 0.04, MAT.metalDark, 0, 0.04, 0);
  for (let i = 0; i < 3; i++) {
    const y = 0.28 + i * 0.38;
    rbox(g, w - 0.14, 0.32, 0.04, 0.015, MAT.metalLight, 0, y, d / 2 + 0.025);
    rbox(g, w * 0.32, 0.035, 0.05, 0.015, MAT.metalDark, 0, y + 0.07, d / 2 + 0.06, { cast: false });
    box(g, w * 0.18, 0.07, 0.012, MAT.paper, 0, y - 0.02, d / 2 + 0.05, { cast: false });
  }
  crate(g, w * 0.45, 0.3, d * 0.7, -w * 0.18, h + 0.2, 0, MAT.paper, MAT.woodLight);
  crate(g, w * 0.38, 0.24, d * 0.65, w * 0.22, h + 0.17, 0.03, MAT.woodLight, MAT.woodDark);
}

function buildDesk(g, f) {
  const w = f.w, d = f.d, h = 0.77;
  rbox(g, w, 0.07, d, 0.025, MAT.wood, 0, h - 0.035, 0);
  box(g, w - 0.16, 0.18, 0.05, MAT.woodDark, 0, h - 0.17, -d / 2 + 0.08);
  for (const sx of [-1, 1]) {
    box(g, 0.07, h - 0.07, d - 0.18, MAT.woodDark, sx * (w / 2 - 0.12), (h - 0.07) / 2, 0);
  }
  // drawers on right
  for (let i = 0; i < 3; i++) {
    rbox(g, w * 0.34, 0.2, 0.045, 0.015, MAT.woodDark, w * 0.24, 0.2 + i * 0.22, d / 2 - 0.035);
    rbox(g, 0.16, 0.03, 0.045, 0.012, MAT.brass, w * 0.24, 0.24 + i * 0.22, d / 2 - 0.005, { cast: false });
  }
  // lamp, papers, books
  cyl(g, 0.09, 0.11, 0.025, MAT.metalDark, -w * 0.28, h + 0.015, -d * 0.12, { seg: 12 });
  cyl(g, 0.015, 0.015, 0.3, MAT.metalDark, -w * 0.28, h + 0.17, -d * 0.12, { seg: 8 });
  addMesh(g, new THREE.CylinderGeometry(0.07, 0.16, 0.14, 12), MAT.fabricMustard, -w * 0.27, h + 0.36, -d * 0.1, { rz: -0.25, cast: false });
  box(g, 0.42, 0.025, 0.3, MAT.paper, 0.05, h + 0.015, 0.02, { ry: -0.15 });
  box(g, 0.38, 0.03, 0.28, MAT.paper, 0.1, h + 0.04, 0.05, { ry: 0.1 });
  rbox(g, 0.34, 0.055, 0.24, 0.015, MAT.fabricRust, -w * 0.25, h + 0.065, d * 0.2, { ry: 0.2 });
  box(g, 0.14, 0.17, 0.14, MAT.fabricNavy, 0.5, h + 0.12, -d * 0.2);
}

function buildDeskPod(g, f, ctx) {
  const w = f.w, d = f.d, h = 0.76;
  const topMat = MAT.woodDark;
  rbox(g, w, 0.075, d, 0.025, topMat, 0, h - 0.038, 0);
  box(g, w - 0.1, 0.42, 0.06, MAT.wood, 0, h - 0.27, -d / 2 + 0.16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(g, 0.07, h - 0.075, 0.07, MAT.metalDark, sx * (w / 2 - 0.12), (h - 0.075) / 2, sz * (d / 2 - 0.14));
  }
  box(g, w - 0.2, 0.04, 0.04, MAT.metalDark, 0, 0.18, -d / 2 + 0.16, { cast: false });
  const monitors = w > 3.1 ? 2 : 1;
  for (let i = 0; i < monitors; i++) {
    const mx = monitors === 2 ? (i === 0 ? -w * 0.22 : w * 0.13) : -w * 0.08;
    const my = h + 0.37;
    const mz = -d / 2 + 0.3;
    cyl(g, 0.11, 0.13, 0.025, MAT.blackMetal, mx, h + 0.02, mz, { seg: 12 });
    box(g, 0.055, 0.25, 0.055, MAT.blackMetal, mx, h + 0.15, mz);
    rbox(g, 0.98, 0.58, 0.055, 0.025, MAT.blackMetal, mx, my, mz, { ry: i === 1 ? -0.16 : 0.05 });
    const sw = texGlowMat(i === 0 ? TX.screen : TX.monitorCode, 1.5);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5), sw);
    scr.position.set(mx, my, mz + 0.032); scr.rotation.y = i === 1 ? -0.16 : 0.05;
    g.add(scr);
  }
  // keyboard, mouse, mug, papers, desk plant
  rbox(g, 0.46, 0.025, 0.16, 0.012, MAT.plasticDark, w * 0.06, h + 0.017, d * 0.1);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 8; c++) box(g, 0.03, 0.008, 0.03, MAT.plasticGray, w * 0.06 - 0.17 + c * 0.048, h + 0.034, d * 0.1 - 0.035 + r * 0.07, { cast: false });
  rbox(g, 0.07, 0.025, 0.11, 0.02, MAT.plasticDark, w * 0.06 + 0.36, h + 0.017, d * 0.1);
  cyl(g, 0.042, 0.036, 0.1, MAT.ceramic, w * 0.32, h + 0.055, -d * 0.15, { seg: 12 });
  box(g, 0.34, 0.025, 0.24, MAT.paper, -w * 0.25, h + 0.017, d * 0.22, { ry: 0.15 });
  // cubicle divider panel (back)
  box(g, w, 0.62, 0.045, MAT.fabricGray, 0, h + 0.42, -d / 2 + 0.06);
  box(g, w + 0.04, 0.045, 0.07, MAT.metalMid, 0, h + 0.74, -d / 2 + 0.06);
  // chair
  const cx = w * 0.08, cz = d / 2 + 0.36;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    box(g, 0.32, 0.035, 0.055, MAT.plasticDark, cx + Math.cos(a) * 0.17, 0.07, cz + Math.sin(a) * 0.17, { ry: -a });
    cyl(g, 0.035, 0.035, 0.04, MAT.rubber, cx + Math.cos(a) * 0.32, 0.04, cz + Math.sin(a) * 0.32, { rx: PI / 2, seg: 8 });
  }
  cyl(g, 0.04, 0.05, 0.34, MAT.metalMid, cx, 0.26, cz, { seg: 10 });
  rbox(g, 0.52, 0.09, 0.5, 0.06, MAT.fabricNavy, cx, 0.47, cz);
  rbox(g, 0.5, 0.55, 0.09, 0.07, MAT.fabricNavy, cx, 0.84, cz + 0.26, { rx: -0.12 });
  box(g, 0.08, 0.28, 0.05, MAT.plasticDark, cx, 0.63, cz + 0.25, { rx: -0.1 });
  for (const sx of [-1, 1]) {
    box(g, 0.06, 0.045, 0.34, MAT.plasticDark, cx + sx * 0.3, 0.67, cz + 0.02);
    box(g, 0.05, 0.2, 0.05, MAT.plasticDark, cx + sx * 0.3, 0.57, cz + 0.09);
  }
}

function buildFiling(g, f) {
  const w = f.w, d = f.d, h = 1.44;
  rbox(g, w, h, d, 0.03, MAT.metalMid, 0, h / 2 + 0.03, 0);
  box(g, w - 0.04, 0.06, d - 0.04, MAT.metalDark, 0, 0.035, 0);
  for (let i = 0; i < 4; i++) {
    const y = 0.22 + i * 0.33;
    rbox(g, w - 0.14, 0.27, 0.035, 0.012, MAT.metalLight, 0, y, -d / 2 - 0.018);
    rbox(g, w * 0.3, 0.03, 0.05, 0.012, MAT.metalDark, 0, y + 0.055, -d / 2 - 0.055, { cast: false });
    box(g, w * 0.2, 0.06, 0.012, MAT.paper, 0, y - 0.03, -d / 2 - 0.042, { cast: false });
  }
  for (let i = 0; i < 4; i++) {
    rbox(g, 0.08, 0.3, 0.3, 0.02, pick([MAT.fabricRust, MAT.fabricNavy, MAT.fabricTeal, MAT.fabricMustard]), -w / 2 + 0.14 + i * 0.11, h + 0.18, rnd(-0.08, 0.08), { rz: i === 3 ? 0.18 : 0 });
  }
  box(g, w * 0.3, 0.04, d * 0.5, MAT.fabricGray, w * 0.22, h + 0.075, 0.05);
}

function buildWaterCooler(g, f) {
  const w = f.w, d = f.d;
  rbox(g, w * 0.82, 0.95, d * 0.82, 0.05, MAT.plasticWhite, 0, 0.5, 0);
  rbox(g, w * 0.72, 0.09, d * 0.78, 0.02, MAT.plasticDark, 0, 0.06, 0);
  box(g, w * 0.5, 0.3, 0.025, MAT.metalLight, 0, 0.66, d * 0.42);
  box(g, w * 0.26, 0.14, 0.03, MAT.glassDark, 0, 0.63, d * 0.44);
  box(g, w * 0.16, 0.045, 0.07, MAT.redPaint, -w * 0.14, 0.88, d * 0.45, { cast: false });
  box(g, w * 0.16, 0.045, 0.07, MAT.fabricNavy, w * 0.14, 0.88, d * 0.45, { cast: false });
  rbox(g, w * 0.56, 0.07, d * 0.5, 0.02, MAT.plasticDark, 0, 0.47, d * 0.52);
  // inverted bottle
  cyl(g, 0.225, 0.21, 0.5, MAT.glass, 0, 1.36, 0, { seg: 16 });
  cyl(g, 0.19, 0.17, 0.42, MAT.water, 0, 1.32, 0, { seg: 16, cast: false });
  sph(g, 0.214, MAT.glass, 0, 1.61, 0, { seg: 14 });
  cyl(g, 0.085, 0.115, 0.2, MAT.water, 0, 1.01, 0, { seg: 12 });
  cyl(g, 0.1, 0.1, 0.06, MAT.plasticWhite, 0, 1.09, 0, { seg: 12 });
  // cup dispenser
  cyl(g, 0.055, 0.05, 0.32, MAT.plasticGray, w * 0.5, 0.98, d * 0.1, { seg: 10 });
  for (let i = 0; i < 3; i++) cyl(g, 0.06, 0.06, 0.025, MAT.plasticWhite, w * 0.5, 1.12 - i * 0.04, d * 0.1, { seg: 10, cast: false });
}

function buildCrateStack(g, f) {
  const w = f.w, d = f.d;
  const h1 = rnd(0.52, 0.68);
  crate(g, w * 0.48, h1, d * 0.85, -w * 0.25, h1 / 2, -d * 0.04);
  crate(g, w * 0.46, h1 * 0.92, d * 0.8, w * 0.25, h1 * 0.46, d * 0.04, MAT.wood, MAT.woodDark);
  crate(g, w * 0.6, 0.42, d * 0.58, -w * 0.05, h1 + 0.21, 0.02, MAT.woodLight, MAT.woodDark);
  box(g, w * 0.32, 0.22, d * 0.35, MAT.fabricMustard, w * 0.22, h1 + 0.11, -d * 0.14, { ry: 0.15 });
}

function buildCrateSingle(g, f) {
  crate(g, f.w * 0.86, f.w * 0.72, f.d * 0.86, 0, f.w * 0.36, 0);
  box(g, f.w * 0.3, 0.15, 0.02, MAT.fabricCream, 0, f.w * 0.4, f.d * 0.435, { cast: false });
  box(g, f.w * 0.16, 0.1, 0.02, MAT.redPaint, 0, f.w * 0.4, f.d * 0.44, { cast: false });
}

function buildRack(g, f) {
  const alongZ = f.d > f.w;
  const L = Math.max(f.w, f.d) - 0.06, D = Math.min(f.w, f.d), H = 2.75;
  const put = (a, y, off, lenA, h, th, mat, opt = {}) => (alongZ ? box(g, th, h, lenA, mat, off, y, a, opt) : box(g, lenA, h, th, mat, a, y, off, opt));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(sx * (L / 2 - 0.05), H / 2, sz * (D / 2 - 0.05), 0.07, H, 0.07, MAT.metalMid);
  const ys = [0.18, 0.82, 1.48, 2.12, 2.72];
  for (const y of ys) put(0, y, 0, L, 0.055, D, MAT.metalDark);
  for (const sx of [-1, 1]) for (const y of [0.7, 1.38, 2.0]) put(sx * (L / 2 - 0.04), y, 0, 0.045, 0.045, D, MAT.metalMid, { cast: false });
  // lower pallet + wrapped boxes
  put(-L * 0.22, 0.23, 0, L * 0.34, 0.06, D * 0.86, MAT.woodDark);
  put(-L * 0.22, 0.52, 0, L * 0.3, 0.5, D * 0.78, MAT.paper);
  put(-L * 0.22, 0.82, 0, L * 0.32, 0.04, D * 0.82, MAT.plasticGray, { cast: false });
  put(L * 0.2, 0.23, 0, L * 0.36, 0.06, D * 0.86, MAT.woodDark);
  crate(g, L * 0.2, 0.48, D * 0.72, alongZ ? 0 : L * 0.2, 0.51, alongZ ? L * 0.2 : 0, MAT.woodLight, MAT.woodDark);
  // shelf bins on level 2
  const zs = [-0.3, -0.1, 0.1, 0.28];
  const binCols = [MAT.plasticDark, MAT.fabricNavy, MAT.metalMid, MAT.redPaint];
  for (let i = 0; i < 4; i++) {
    const a = -L * 0.36 + (L * 0.7 * i) / 3;
    put(a, 1.63, 0, L * 0.15, 0.26, D * 0.72, binCols[i]);
    put(a, 1.77, 0, L * 0.12, 0.035, D * 0.6, MAT.plasticGray, { cast: false });
  }
  void zs;
  // shrink-wrapped boxes level 3
  put(-L * 0.24, 2.27, 0, L * 0.32, 0.3, D * 0.75, MAT.paper);
  put(L * 0.15, 2.26, 0, L * 0.36, 0.26, D * 0.7, MAT.terracotta);
  put(L * 0.15, 2.4, 0, L * 0.36, 0.03, D * 0.72, MAT.plasticGray, { cast: false });
  // top: coiled hose / box
  put(-L * 0.28, 2.9, 0, L * 0.3, 0.26, D * 0.55, MAT.metalLight);
  put(L * 0.2, 2.89, 0, L * 0.26, 0.24, D * 0.6, MAT.fabricMustard);
}

function buildPallet(g, f) {
  const w = f.w, d = f.d;
  for (let i = 0; i < 4; i++) box(g, w * 0.94, 0.05, 0.14, MAT.woodLight, 0, 0.14, -d * 0.39 + (d * 0.78 * i) / 3);
  for (let i = 0; i < 3; i++) box(g, w * 0.1, 0.11, d * 0.88, MAT.woodDark, -w * 0.38 + i * w * 0.38, 0.07, 0);
  crate(g, w * 0.8, 0.62, d * 0.72, 0, 0.5, 0, MAT.paper, MAT.woodLight);
  box(g, w * 0.84, 0.04, 0.12, MAT.yellowPaint, 0, 0.62, d * 0.36, { cast: false });
  box(g, w * 0.46, 0.3, d * 0.36, MAT.wood, -w * 0.1, 0.96, 0.02, { ry: 0.06 });
  box(g, w * 0.28, 0.2, d * 0.26, MAT.terracotta, w * 0.22, 0.91, -0.1, { ry: -0.1 });
}

function buildBench(g, f) {
  const alongZ = f.d > f.w;
  const L = Math.max(f.w, f.d), D = Math.min(f.w, f.d);
  const put = (a, y, off, lenA, h, th, mat, opt = {}) => (alongZ ? box(g, th, h, lenA, mat, off, y, a, opt) : box(g, lenA, h, th, mat, a, y, off, opt));
  // seat slats
  for (let i = 0; i < 4; i++) {
    const off = -D / 2 + 0.14 + (i * (D - 0.28)) / 3;
    put(0, 0.47, off, L - 0.08, 0.055, 0.11, MAT.wood, { cast: true });
  }
  // backrest slats on one side
  const back = alongZ ? D / 2 - 0.04 : D / 2 - 0.06;
  for (let i = 0; i < 3; i++) put(0, 0.68 + i * 0.14, back - 0.02, L - 0.14, 0.085, 0.045, MAT.wood);
  // cast iron side frames
  for (const e of [-1, 1]) {
    const a = e * (L / 2 - 0.16);
    put(a, 0.24, 0, 0.06, 0.48, 0.06, MAT.metalDark);
    put(a, 0.24, D / 2 - 0.14, 0.065, 0.48, 0.065, MAT.metalDark);
    put(a, 0.24, -D / 2 + 0.16, 0.065, 0.48, 0.065, MAT.metalDark);
    put(a, 0.47, 0, 0.075, 0.055, D - 0.12, MAT.metalDark);
    put(a, 0.62, 0.02, 0.06, 0.34, 0.06, MAT.metalDark);
    put(a, 0.86, back - 0.02, 0.075, 0.055, 0.055, MAT.metalDark);
    put(a, 0.62, -D / 2 + 0.12, 0.055, 0.035, D - 0.25, MAT.metalDark, { cast: false });
  }
  put(0, 0.24, 0, L - 0.55, 0.045, 0.045, MAT.metalDark, { cast: false });
}

function buildSofa(g, f, ctx) {
  const alongZ = f.d > f.w;
  const L = Math.max(f.w, f.d), D = Math.min(f.w, f.d);
  const put = (a, y, off, lenA, h, th, mat, opt = {}) => (alongZ ? rbox(g, th, h, lenA, opt.r ?? 0.06, mat, off, y, a, opt) : rbox(g, lenA, h, th, opt.r ?? 0.06, mat, a, y, off, opt));
  const fabric = alongZ ? MAT.fabricRust : MAT.fabricTeal;
  // base
  put(0, 0.24, 0, L, 0.34, D - 0.08, MAT.woodDark, { r: 0.04 });
  for (const e of [-1, 1]) {
    const a = e * (L / 2 - 0.12);
    put(a, 0.17, 0, 0.08, 0.06, D - 0.18, MAT.woodDark, { r: 0.02 });
  }
  // seat cushions
  const n = Math.max(2, Math.round(L / 1.55));
  const cl = (L - 0.36) / n;
  for (let i = 0; i < n; i++) {
    const a = -L / 2 + 0.18 + cl / 2 + i * cl;
    put(a, 0.47, 0.05, cl - 0.06, 0.22, D - 0.28, fabric, { r: 0.08 });
    put(a, 0.73, D / 2 - 0.22, cl - 0.08, 0.52, 0.22, fabric, { r: 0.09 });
  }
  // arms
  for (const e of [-1, 1]) {
    const a = e * (L / 2 - 0.13);
    put(a, 0.52, 0, 0.24, 0.72, D, fabric, { r: 0.09 });
    put(a, 0.86, 0, 0.22, 0.1, D - 0.1, fabric, { r: 0.05 });
  }
  // back frame + pillows
  put(0, 0.63, alongZ ? D / 2 - 0.06 : D / 2 - 0.06, L - 0.2, 0.78, 0.16, MAT.fabricNavy, { r: 0.07 });
  const pil = [MAT.fabricMustard, MAT.fabricCream, MAT.fabricRust];
  for (let i = 0; i < 3; i++) {
    const a = -L * 0.28 + i * L * 0.28;
    const p = addMesh(g, GEO.rbox(0.42, 0.42, 0.16, 0.08), pil[i % 3], alongZ ? (i === 1 ? 0.18 : -0.12) : a, 0.86, alongZ ? a : (i === 1 ? 0.18 : -0.12), { ry: alongZ ? PI / 2 + rnd(-0.25, 0.25) : rnd(-0.3, 0.3), rz: rnd(-0.2, 0.2) });
    void p;
  }
  // folded throw
  put(L * 0.3, 0.75, -D / 2 + 0.26, 0.55, 0.07, 0.7, MAT.fabricCream, { r: 0.03 });
  void ctx;
}

function buildCoffeeTable(g, f) {
  const w = f.w, d = f.d, h = f.h || 0.55;
  rbox(g, w, 0.07, d, 0.03, MAT.woodDark, 0, h - 0.035, 0);
  rbox(g, w - 0.24, 0.04, d - 0.24, 0.015, MAT.wood, 0, 0.17, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.07, h - 0.07, 0.07, MAT.metalDark, sx * (w / 2 - 0.14), (h - 0.07) / 2, sz * (d / 2 - 0.14));
  // remotes, magazines, candles, tray
  rbox(g, 0.5, 0.035, 0.32, 0.012, MAT.paper, -w * 0.18, h + 0.02, 0.05, { ry: 0.18 });
  rbox(g, 0.46, 0.03, 0.3, 0.012, MAT.fabricCream, -w * 0.16, h + 0.055, 0.03, { ry: -0.1 });
  rbox(g, 0.2, 0.025, 0.06, 0.012, MAT.plasticDark, -w * 0.16, h + 0.085, 0.02, { ry: 0.2 });
  cyl(g, 0.26, 0.28, 0.035, MAT.brass, w * 0.22, h + 0.02, 0, { seg: 20 });
  for (let i = 0; i < 3; i++) {
    const cx = w * 0.22 - 0.1 + (i % 2) * 0.2, cz = -0.08 + (i > 1 ? 0.18 : 0);
    cyl(g, 0.05, 0.055, 0.2, i === 1 ? MAT.terracotta : MAT.cream, cx, h + 0.14, cz, { seg: 12 });
    box(g, 0.012, 0.035, 0.012, MAT.glowWarm, cx, h + 0.255, cz, { cast: false });
  }
  box(g, 0.18, 0.03, 0.18, MAT.fabricRust, w * 0.05, h + 0.02, d * 0.2, { ry: 0.3 });
}

function buildArcade(g, f) {
  const w = f.w, d = f.d;
  const bodyMat = MAT.plasticDark;
  rbox(g, w, 0.92, d, 0.035, bodyMat, 0, 0.5, 0);
  rbox(g, w, 1.15, d * 0.9, 0.04, bodyMat, 0, 1.48, -d * 0.05);
  // side art stripes
  for (const sx of [-1, 1]) {
    box(g, 0.02, 0.68, d * 0.24, MAT.yellowPaint, sx * (w / 2 + 0.005), 1.12, 0.06, { cast: false });
    box(g, 0.02, 0.4, d * 0.24, MAT.redPaint, sx * (w / 2 + 0.005), 1.5, 0.06, { cast: false });
  }
  // screen bezel + glowing screen
  rbox(g, w * 0.86, 0.68, 0.08, 0.03, MAT.blackMetal, 0, 1.55, d * 0.4, { rx: -0.12 });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, 0.52), texGlowMat(TX.arcade, 1.7));
  scr.position.set(0, 1.55, d * 0.445); scr.rotation.x = -0.12; g.add(scr);
  // marquee
  const mq = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, 0.22), texGlowMat(TX.arcade, 1.4));
  mq.position.set(0, 2.0, d * 0.39); g.add(mq);
  box(g, w * 0.94, 0.3, 0.08, MAT.blackMetal, 0, 2.02, d * 0.36);
  // control deck
  rbox(g, w * 0.94, 0.16, 0.5, 0.04, MAT.plasticDark, 0, 0.99, d * 0.32, { rx: 0.2 });
  box(g, w * 0.9, 0.03, 0.44, MAT.redPaint, 0, 1.06, d * 0.31, { rx: 0.2, cast: false });
  cyl(g, 0.025, 0.03, 0.18, MAT.metalDark, -w * 0.22, 1.16, d * 0.32, { rx: 0.2, seg: 8 });
  sph(g, 0.065, MAT.redPaint, -w * 0.22, 1.27, d * 0.3, { seg: 12 });
  const btnCols = [MAT.glowCyan, MAT.glowAmber, MAT.glowGreen, MAT.glowRed];
  for (let i = 0; i < 4; i++) cyl(g, 0.045, 0.05, 0.04, btnCols[i], w * 0.06 + (i % 2) * 0.16, 1.12, d * 0.26 + Math.floor(i / 2) * 0.14, { rx: 0.2, seg: 10 });
  // coin door
  rbox(g, 0.42, 0.44, 0.05, 0.02, MAT.metalMid, 0, 0.56, d / 2 + 0.02);
  box(g, 0.06, 0.12, 0.03, MAT.glowRed, -0.1, 0.63, d / 2 + 0.055, { cast: false });
  box(g, 0.06, 0.12, 0.03, MAT.glowRed, 0.1, 0.63, d / 2 + 0.055, { cast: false });
  box(g, 0.28, 0.1, 0.03, MAT.blackMetal, 0, 0.46, d / 2 + 0.055, { cast: false });
  // foot rail
  box(g, w * 0.9, 0.07, 0.1, MAT.metalDark, 0, 0.1, d / 2 - 0.04);
}

function buildTvUnit(g, f) {
  const w = f.w, d = f.d;
  // low console
  rbox(g, w, 0.5, d, 0.04, MAT.woodDark, 0, 0.34, 0);
  box(g, w - 0.2, 0.3, 0.03, MAT.wood, 0, 0.35, d / 2 + 0.01, { cast: false });
  for (const sx of [-1, 1]) cyl(g, 0.04, 0.03, 0.1, MAT.metalDark, sx * (w / 2 - 0.25), 0.05, d / 2 - 0.1, { seg: 8 });
  for (let i = 0; i < 2; i++) {
    const x = -w * 0.24 + i * w * 0.48;
    rbox(g, w * 0.34, 0.36, 0.03, 0.012, MAT.blackMetal, x, 0.36, d / 2 + 0.03);
    box(g, 0.05, 0.05, 0.05, MAT.glowCyan, x, 0.48, d / 2 + 0.052, { cast: false });
  }
  // wall TV
  const ty = 2.28, sw = w * 0.94, sh = sw * 0.56;
  rbox(g, sw + 0.14, sh + 0.14, 0.1, 0.04, MAT.tvFrame, 0, ty, 0.08);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), texGlowMat(TX.tv, 1.35));
  scr.position.set(0, ty, 0.135); g.add(scr);
  // soundbar
  rbox(g, w * 0.56, 0.1, 0.12, 0.04, MAT.blackMetal, 0, 0.88, 0.04);
  box(g, w * 0.98, 0.055, 0.05, MAT.glowWarm, 0, 0.78, -0.02, { cast: false });
  // console decor: game boxes, small speaker, plant
  for (let i = 0; i < 4; i++) box(g, 0.06, 0.28, 0.2, pick([MAT.fabricRust, MAT.fabricNavy, MAT.fabricMustard, MAT.fabricTeal]), w * 0.32 + i * 0.07, 0.72, 0.02);
  sph(g, 0.11, MAT.terracotta, -w * 0.36, 0.7, 0.02, { cast: false });
  for (let i = 0; i < 5; i++) sph(g, 0.085, i % 2 ? MAT.plantGreen : MAT.plantDark, -w * 0.36 + Math.cos(i * 1.3) * 0.1, 0.86, 0.02 + Math.sin(i * 1.3) * 0.1, { cast: false });
}

function buildVending(g, f) {
  const w = f.w, d = f.d, sgn = f.room === 'lounge' ? -1 : 1;
  rbox(g, w, 2.15, d, 0.045, MAT.fixtureBody, 0, 1.1, 0);
  rbox(g, w + 0.04, 0.12, d + 0.04, 0.03, MAT.metalDark, 0, 2.2, 0);
  box(g, w - 0.1, 0.09, d - 0.08, MAT.blackMetal, 0, 0.045, 0);
  const frontZ = sgn * (d / 2 + 0.012);
  const mat = texGlowMat(TX.vending, 1.25);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.9, 1.86), mat);
  face.position.set(0, 1.26, frontZ); face.rotation.y = sgn === 1 ? 0 : PI; g.add(face);
  // glass sheet over display area
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.74, 1.1), MAT.glass);
  glass.position.set(0, 1.42, frontZ + sgn * 0.012); glass.rotation.y = sgn === 1 ? 0 : PI; g.add(glass);
  // glowing vertical trims
  for (const sx of [-1, 1]) box(g, 0.035, 1.92, 0.025, MAT.glowCyan, sx * (w / 2 - 0.035), 1.26, frontZ + sgn * 0.008, { cast: false });
  // side vent grille
  for (let i = 0; i < 8; i++) box(g, 0.03, 0.04, d * 0.6, MAT.blackMetal, w / 2 + 0.015, 0.35 + i * 0.07, -0.05, { cast: false });
  // coin panel protrusion
  rbox(g, 0.16, 0.34, 0.05, 0.02, MAT.metalMid, w * 0.33, 1.12, frontZ + sgn * 0.03);
  box(g, 0.08, 0.025, 0.02, MAT.glowAmber, w * 0.33, 1.22, frontZ + sgn * 0.06, { cast: false });
  box(g, 0.1, 0.06, 0.025, MAT.blackMetal, w * 0.33, 1.02, frontZ + sgn * 0.06, { cast: false });
}

function buildCounter(g, f) {
  const w = f.w, d = f.d, topY = 0.93;
  const bodyMat = MAT.woodDark;
  rbox(g, w, 0.86, d - 0.06, 0.02, bodyMat, 0, 0.45, 0);
  box(g, w - 0.08, 0.1, d - 0.2, MAT.blackMetal, 0, 0.05, -0.04);
  rbox(g, w + 0.04, 0.065, d + 0.08, 0.025, MAT.steel, 0, topY, 0);
  box(g, w, 0.1, 0.04, MAT.steel, 0, topY + 0.07, -d / 2 + 0.02, { cast: false });
  // cabinet fronts + handles
  const n = Math.max(1, Math.floor(w / 0.78));
  const cw = (w - 0.1) / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.05 + cw * (i + 0.5);
    rbox(g, cw - 0.06, 0.68, 0.035, 0.015, i % 3 === 1 ? MAT.wood : MAT.woodDark, x, 0.44, d / 2 - 0.045);
    if (i % 3 === 0) {
      box(g, cw * 0.7, 0.03, 0.04, MAT.brass, x, 0.68, d / 2 - 0.015, { cast: false });
      box(g, cw * 0.7, 0.03, 0.04, MAT.brass, x, 0.25, d / 2 - 0.015, { cast: false });
    } else {
      rbox(g, cw * 0.36, 0.028, 0.045, 0.012, MAT.brass, x, 0.58, d / 2 - 0.012, { cast: false });
    }
  }
  // sink
  const sx = -3.0;
  rbox(g, 0.95, 0.035, 0.62, 0.015, MAT.metalMid, sx, topY + 0.045, 0.02);
  box(g, 0.76, 0.025, 0.44, MAT.blackMetal, sx, topY + 0.06, 0.02, { cast: false });
  box(g, 0.7, 0.02, 0.38, MAT.glassDark, sx, topY + 0.066, 0.02, { cast: false });
  cyl(g, 0.035, 0.045, 0.3, MAT.steel, sx, topY + 0.2, -0.34, { seg: 10 });
  const spout = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 8, 16, PI * 0.85), MAT.steel);
  spout.position.set(sx, topY + 0.34, -0.22); spout.rotation.y = PI / 2; spout.rotation.z = PI / 2 - 0.25; g.add(spout);
  // stove
  const stx = 1.6;
  rbox(g, 1.05, 0.035, 0.74, 0.02, MAT.blackMetal, stx, topY + 0.05, 0.0);
  for (let i = 0; i < 4; i++) {
    const bx = stx - 0.27 + (i % 2) * 0.54, bz = -0.17 + Math.floor(i / 2) * 0.34;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 8, 20), i < 2 ? MAT.metalMid : MAT.redPaint);
    ring.rotation.x = PI / 2; ring.position.set(bx, topY + 0.082, bz); g.add(ring);
    cyl(g, 0.075, 0.075, 0.02, MAT.blackMetal, bx, topY + 0.075, bz, { seg: 14, cast: false });
  }
  // pot on stove
  cyl(g, 0.2, 0.19, 0.22, MAT.metalMid, stx - 0.27, topY + 0.2, -0.17, { seg: 18 });
  cyl(g, 0.21, 0.21, 0.02, MAT.steel, stx - 0.27, topY + 0.32, -0.17, { seg: 18 });
  sph(g, 0.04, MAT.plasticDark, stx - 0.27, topY + 0.35, -0.17, { seg: 10 });
  for (let i = 0; i < 3; i++) box(g, 0.28, 0.05, 0.05, MAT.plasticDark, stx - 0.2 + i * 0.2, topY + 0.02, d / 2 - 0.03, { cast: false });
  // range hood
  rbox(g, 1.35, 0.28, 0.62, 0.04, MAT.metalMid, stx, 2.05, -d / 2 + 0.3);
  box(g, 1.0, 0.07, 0.38, MAT.steel, stx, 1.9, -d / 2 + 0.32, { cast: false });
  box(g, 1.2, 0.02, 0.44, MAT.glowWarm, stx, 1.89, -d / 2 + 0.34, { cast: false, receive: false });
  box(g, 0.42, 2.1, 0.34, MAT.steel, stx, 3.28, -d / 2 + 0.19);
  // upper cabinets (two runs, leaving the hood free)
  const uppers = [[-3.1, 4.4], [4.55, 2.6]];
  for (const [ux, uw] of uppers) {
    rbox(g, uw, 0.82, 0.38, 0.025, MAT.woodDark, ux, 2.08, -d / 2 + 0.21);
    const doors = Math.max(2, Math.round(uw / 0.75));
    for (let i = 0; i < doors; i++) {
      const dx = ux - uw / 2 + (uw * (i + 0.5)) / doors;
      rbox(g, uw / doors - 0.06, 0.72, 0.03, 0.015, MAT.wood, dx, 2.08, -d / 2 + 0.405);
      rbox(g, 0.16, 0.028, 0.035, 0.012, MAT.brass, dx + (i % 2 ? -1 : 1) * (uw / doors / 2 - 0.12), 1.86, -d / 2 + 0.43, { cast: false });
    }
    box(g, uw + 0.04, 0.06, 0.42, MAT.woodDark, ux, 2.52, -d / 2 + 0.21, { cast: false });
  }
  // under-cabinet glow strip
  box(g, 3.8, 0.025, 0.05, MAT.glowWarm, -3.1, 1.65, -d / 2 + 0.36, { cast: false, receive: false });
  // counter clutter
  rbox(g, 0.6, 0.04, 0.36, 0.02, MAT.wood, -0.6, topY + 0.055, 0.05, { ry: 0.06 });
  // kettle
  rbox(g, 0.34, 0.32, 0.26, 0.06, MAT.metalLight, 4.4, topY + 0.2, -0.1);
  cyl(g, 0.06, 0.06, 0.18, MAT.plasticDark, 4.2, topY + 0.2, 0.1, { rz: 1.0, seg: 8, cast: false });
  box(g, 0.2, 0.05, 0.07, MAT.plasticDark, 4.4, topY + 0.38, -0.1);
  // jars, bowls, fruit, toaster, cutting board
  for (let i = 0; i < 3; i++) {
    cyl(g, 0.09, 0.09, 0.24, MAT.glass, 5.2 + i * 0.22, topY + 0.155, -0.22, { seg: 12 });
    cyl(g, 0.075, 0.075, 0.15, i === 0 ? MAT.terracotta : i === 1 ? MAT.fabricMustard : MAT.paper, 5.2 + i * 0.22, topY + 0.12, -0.22, { seg: 12, cast: false });
    cyl(g, 0.095, 0.095, 0.03, MAT.woodDark, 5.2 + i * 0.22, topY + 0.285, -0.22, { seg: 12, cast: false });
  }
  cyl(g, 0.3, 0.16, 0.12, MAT.ceramic, -0.4, topY + 0.095, -0.25, { seg: 20 });
  for (let i = 0; i < 5; i++) sph(g, 0.07, i % 2 ? MAT.glowAmber : MAT.redPaint, -0.5 + Math.cos(i * 1.25) * 0.12, topY + 0.17, -0.25 + Math.sin(i * 1.25) * 0.09, { seg: 10, cast: false });
  rbox(g, 0.38, 0.22, 0.24, 0.05, MAT.metalLight, -1.5, topY + 0.14, -0.2);
  box(g, 0.08, 0.03, 0.04, MAT.plasticDark, -1.63, topY + 0.09, 0.02, { cast: false });
  box(g, 0.08, 0.03, 0.04, MAT.plasticDark, -1.37, topY + 0.09, 0.02, { cast: false });
}

function buildFridge(g, f) {
  const w = f.w, d = f.d, h = 2.18;
  // front faces -X, footprint w along x, d along z
  rbox(g, w - 0.04, h, d - 0.04, 0.05, MAT.metalLight, 0.02, h / 2 + 0.06, 0);
  rbox(g, w - 0.1, 0.08, d - 0.14, 0.02, MAT.metalDark, 0.02, 0.05, 0);
  for (let i = 0; i < 2; i++) {
    const zc = -d / 4 + (d / 2) * i;
    rbox(g, 0.07, h - 0.26, d / 2 - 0.055, 0.035, MAT.steel, -w / 2 + 0.005, h / 2 + 0.1, zc);
    // vertical handle
    cyl(g, 0.028, 0.028, 0.86, MAT.metalDark, -w / 2 - 0.075, h * 0.55, zc + (i === 0 ? -1 : 1) * (d / 4 - 0.16), { seg: 10 });
    box(g, 0.09, 0.04, 0.04, MAT.metalDark, -w / 2 - 0.035, h * 0.55 + 0.4, zc + (i === 0 ? -1 : 1) * (d / 4 - 0.16), { cast: false });
    box(g, 0.09, 0.04, 0.04, MAT.metalDark, -w / 2 - 0.035, h * 0.55 - 0.4, zc + (i === 0 ? -1 : 1) * (d / 4 - 0.16), { cast: false });
  }
  // freezer split line
  box(g, 0.075, 0.03, d - 0.08, MAT.metalDark, -w / 2 + 0.005, h * 0.73, 0, { cast: false });
  // ice/water dispenser
  rbox(g, 0.05, 0.38, 0.34, 0.02, MAT.blackMetal, -w / 2 - 0.02, h * 0.53, -d * 0.28);
  box(g, 0.03, 0.06, 0.2, MAT.glowCyan, -w / 2 - 0.048, h * 0.62, -d * 0.28, { cast: false });
  box(g, 0.03, 0.14, 0.16, MAT.plasticDark, -w / 2 - 0.048, h * 0.48, -d * 0.28, { cast: false });
  // magnets / notes on the right door
  const mags = [MAT.redPaint, MAT.fabricMustard, MAT.glowCyan, MAT.fabricTeal, MAT.paper];
  for (let i = 0; i < 6; i++) {
    box(g, 0.018, 0.1 + (i % 2) * 0.07, 0.11, mags[i % mags.length], -w / 2 - 0.035, 1.25 + ((i * 37) % 60) / 100, d * 0.16 + ((i * 53) % 45) / 100, { cast: false });
  }
  // top vent
  for (let i = 0; i < 6; i++) box(g, 0.03, 0.035, d * 0.5, MAT.blackMetal, w / 2 - 0.06, h + 0.02, 0, { cast: false });
  box(g, w * 0.3, 0.25, d * 0.36, MAT.woodLight, 0.08, h + 0.2, 0.1, { ry: 0.1 });
}

function buildIsland(g, f) {
  const w = f.w, d = f.d, topY = f.h || 0.95;
  const baseMat = MAT.woodDark;
  rbox(g, w - 0.24, 0.82, d - 0.34, 0.025, baseMat, 0, 0.46, 0);
  box(g, w - 0.3, 0.1, d - 0.42, MAT.blackMetal, 0, 0.05, 0);
  rbox(g, w + 0.08, 0.075, d + 0.06, 0.03, MAT.steel, 0, topY, 0);
  // fronts both sides
  for (const sgn of [-1, 1]) {
    const z = sgn * ((d - 0.34) / 2 + 0.02);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.24 + ((w - 0.48) * (i + 0.5)) / n;
      rbox(g, (w - 0.48) / n - 0.06, 0.64, 0.035, 0.015, i % 2 ? MAT.wood : MAT.woodDark, x, 0.47, z);
      rbox(g, 0.28, 0.03, 0.045, 0.012, MAT.brass, x, i % 2 ? 0.64 : 0.3, z + sgn * 0.034, { cast: false });
    }
  }
  // top decor: cutting board, bread, fruit bowl, herbs, wine bottles
  rbox(g, 0.8, 0.045, 0.44, 0.02, MAT.wood, -0.7, topY + 0.065, 0.05, { ry: 0.08 });
  rbox(g, 0.3, 0.16, 0.2, 0.06, MAT.terracotta, -0.55, topY + 0.16, 0.06);
  for (let i = 0; i < 3; i++) rbox(g, 0.14, 0.045, 0.2, 0.02, MAT.woodLight, -0.92 + i * 0.11, topY + 0.105, 0.02, { ry: -0.25 });
  for (let i = 0; i < 3; i++) {
    const bx = 0.35 + i * 0.22, bz = -0.12 + (i % 2) * 0.22;
    cyl(g, 0.045, 0.05, 0.3, i === 1 ? MAT.greenPaint : MAT.glassDark, bx, topY + 0.19, bz, { seg: 12 });
    cyl(g, 0.018, 0.035, 0.14, i === 1 ? MAT.greenPaint : MAT.glassDark, bx, topY + 0.4, bz, { seg: 10 });
  }
  cyl(g, 0.3, 0.15, 0.13, MAT.ceramic, 1.05, topY + 0.105, 0.05, { seg: 20 });
  for (let i = 0; i < 6; i++) sph(g, 0.075, pick([MAT.glowAmber, MAT.redPaint, MAT.plantGreen]), 1.05 + Math.cos(i * 1.1) * 0.14, topY + 0.19, 0.05 + Math.sin(i * 1.1) * 0.1, { seg: 10, cast: false });
  // hanging pot rack above
  const px = 0.2, py = 2.72;
  cyl(g, 0.02, 0.02, WALL_H - py, MAT.metalDark, px - 0.7, (WALL_H + py) / 2, 0, { seg: 8, cast: false });
  cyl(g, 0.02, 0.02, WALL_H - py, MAT.metalDark, px + 0.7, (WALL_H + py) / 2, 0, { seg: 8, cast: false });
  cyl(g, 0.025, 0.025, 1.7, MAT.metalDark, px, py, 0, { rz: PI / 2, seg: 8 });
  for (const [ox, r] of [[-0.5, 0.21], [0, 0.17], [0.48, 0.24]]) {
    cyl(g, 0.012, 0.012, 0.32, MAT.metalDark, px + ox, py - 0.18, 0, { seg: 6, cast: false });
    cyl(g, r, r * 0.9, 0.07, ox < 0 ? MAT.metalDark : MAT.metalMid, px + ox, py - 0.4, 0, { seg: 18 });
    cyl(g, 0.03, 0.03, 0.05, MAT.blackMetal, px + ox, py - 0.35, 0, { seg: 8, cast: false });
  }
}

function buildPrepTable(g, f) {
  const w = f.w, d = f.d, h = 0.9;
  rbox(g, w, 0.055, d, 0.02, MAT.steel, 0, h, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.035, 0.035, h, MAT.metalMid, sx * (w / 2 - 0.12), h / 2, sz * (d / 2 - 0.12), { seg: 8 });
  rbox(g, w - 0.18, 0.035, d - 0.16, 0.012, MAT.metalMid, 0, 0.28, 0);
  box(g, w + 0.02, 0.05, 0.04, MAT.metalMid, 0, h - 0.06, d / 2 - 0.02, { cast: false });
  // cutting board & produce
  rbox(g, 0.74, 0.04, 0.44, 0.02, MAT.wood, -0.55, h + 0.06, 0.02, { ry: 0.06 });
  for (let i = 0; i < 4; i++) sph(g, 0.065, i % 2 ? MAT.redPaint : MAT.plantGreen, -0.7 + i * 0.15, h + 0.125, 0.02, { seg: 10, cast: false });
  // glass mixing bowls
  for (let i = 0; i < 3; i++) {
    addMesh(g, new THREE.CylinderGeometry(0.21 - i * 0.03, 0.13 - i * 0.02, 0.14, 16, 1, true), i === 1 ? MAT.steel : MAT.glass, 0.45, h + 0.1 + i * 0.055, 0, { seg: 16, cast: false });
    sph(g, 0.09, MAT.fabricCream, 0.45, h + 0.09 + i * 0.05, 0, { seg: 10, cast: false });
  }
  // knife block
  rbox(g, 0.3, 0.16, 0.22, 0.04, MAT.woodDark, 0.95, h + 0.12, -0.2, { rx: -0.35 });
  for (let i = 0; i < 4; i++) box(g, 0.025, 0.17, 0.035, i === 0 ? MAT.redPaint : MAT.blackMetal, 0.86 + i * 0.06, h + 0.27, -0.25, { rx: -0.35, cast: false });
  // scale
  rbox(g, 0.3, 0.07, 0.3, 0.02, MAT.plasticWhite, 0.95, h + 0.06, 0.2);
  cyl(g, 0.12, 0.12, 0.02, MAT.metalLight, 0.95, h + 0.11, 0.2, { seg: 16 });
  box(g, 0.16, 0.06, 0.01, MAT.glassDark, 0.95, h + 0.085, 0.355, { cast: false });
}

function buildBunk(g, f) {
  const w = f.w, d = f.d;
  const frameMat = MAT.metalDark;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbox(g, 0.09, 2.15, 0.09, 0.02, frameMat, sx * (w / 2 - 0.06), 1.1, sz * (d / 2 - 0.06));
  for (const y of [0.42, 1.62]) {
    box(g, w - 0.08, 0.08, d - 0.08, frameMat, 0, y, 0);
    rbox(g, w - 0.16, 0.2, d - 0.18, 0.05, MAT.mattress, 0, y + 0.14, 0);
    // pillow & blanket
    rbox(g, w - 0.38, 0.12, 0.62, 0.06, MAT.fabricCream, 0, y + 0.31, -d / 2 + 0.48);
    rbox(g, w - 0.22, 0.09, d * 0.56, 0.05, y > 1 ? MAT.fabricTeal : MAT.fabricRust, 0, y + 0.3, d / 2 - d * 0.29);
    rbox(g, w - 0.26, 0.03, 0.22, 0.015, MAT.fabricCream, 0, y + 0.355, d * 0.12);
  }
  // top guard rails
  box(g, w - 0.12, 0.06, 0.05, frameMat, 0, 2.06, -d / 2 + 0.05);
  for (const z of [-d * 0.16, d * 0.14]) {
    cyl(g, 0.025, 0.025, 0.52, frameMat, w / 2 - 0.06, 1.94, z, { seg: 8 });
    cyl(g, 0.025, 0.025, 0.52, frameMat, -w / 2 + 0.06, 1.94, z, { seg: 8 });
  }
  // ladder on +x side
  for (const z of [d / 2 - 0.55, d / 2 - 0.95]) cyl(g, 0.03, 0.03, 1.45, MAT.metalMid, w / 2 + 0.08, 0.78, z, { seg: 8 });
  for (let i = 0; i < 4; i++) cyl(g, 0.022, 0.022, 0.42, MAT.metalMid, w / 2 + 0.08, 0.22 + i * 0.36, d / 2 - 0.75, { rx: PI / 2, seg: 8, cast: false });
  // soft toy on lower bunk
  sph(g, 0.13, MAT.fabricMustard, w * 0.14, 0.86, d * 0.18, { seg: 12, cast: false });
  sph(g, 0.09, MAT.fabricMustard, w * 0.14, 1.01, d * 0.18, { seg: 12, cast: false });
}

function buildBed(g, f) {
  const w = f.w, d = f.d;
  rbox(g, w, 0.24, d, 0.03, MAT.woodDark, 0, 0.24, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.11, 0.28, 0.11, MAT.woodDark, sx * (w / 2 - 0.07), 0.14, sz * (d / 2 - 0.07));
  // headboard at +z end
  rbox(g, w + 0.04, 0.85, 0.09, 0.03, MAT.woodDark, 0, 0.62, d / 2 - 0.04);
  for (let i = 0; i < 3; i++) box(g, w * 0.24, 0.5, 0.03, MAT.wood, -w * 0.28 + i * w * 0.28, 0.66, d / 2 - 0.095, { cast: false });
  rbox(g, w - 0.1, 0.24, d - 0.12, 0.07, MAT.mattress, 0, 0.48, 0);
  rbox(g, w - 0.36, 0.13, 0.62, 0.06, MAT.fabricCream, 0, 0.65, d / 2 - 0.55);
  rbox(g, w - 0.06, 0.09, d * 0.58, 0.04, MAT.fabricNavy, 0, 0.63, -d * 0.17);
  rbox(g, w - 0.12, 0.035, 0.3, 0.015, MAT.fabricCream, 0, 0.685, d * 0.04);
  // under-bed box
  rbox(g, w * 0.55, 0.18, d * 0.3, 0.03, MAT.fabricGray, w * 0.05, 0.1, -d * 0.18);
}

function buildWardrobe(g, f) {
  const w = f.w, d = f.d, h = 2.25;
  rbox(g, w, h, d, 0.04, MAT.woodDark, 0, h / 2 + 0.05, 0);
  rbox(g, w + 0.06, 0.1, d + 0.05, 0.03, MAT.woodDark, 0, h + 0.07, 0);
  box(g, w - 0.08, 0.1, d - 0.06, MAT.trimDark, 0, 0.05, 0);
  // two doors
  for (const sx of [-1, 1]) {
    rbox(g, w / 2 - 0.07, h - 0.32, 0.045, 0.02, MAT.wood, sx * (w / 4 - 0.015), h / 2 + 0.04, d / 2 + 0.012);
    rbox(g, w / 2 - 0.26, h - 0.66, 0.03, 0.02, MAT.woodDark, sx * (w / 4 - 0.015), h / 2 + 0.04, d / 2 + 0.036);
    if (sx === 1) {
      rbox(g, w / 2 - 0.34, h - 0.8, 0.02, 0.02, MAT.glassDark, sx * (w / 4 - 0.015), h / 2 + 0.06, d / 2 + 0.055);
    }
    rbox(g, 0.032, 0.34, 0.045, 0.014, MAT.brass, sx * 0.1, h * 0.52, d / 2 + 0.055, { cast: false });
  }
  // box on top
  crate(g, w * 0.5, 0.3, d * 0.6, -w * 0.16, h + 0.28, 0, MAT.fabricGray, MAT.woodLight);
}

function buildBoiler(g, f, ctx) {
  const H = 2.7;
  // base skirt & tank
  cyl(g, 1.12, 1.18, 0.24, MAT.metalDark, 0, 0.12, 0, { seg: 24 });
  cyl(g, 1.08, 1.08, H, MAT.metalMid, 0, 0.24 + H / 2, 0, { seg: 28 });
  sph(g, 1.08, MAT.metalMid, 0, 0.24 + H, 0, { seg: 24, sy: 0.42 });
  cyl(g, 0.2, 0.24, 0.34, MAT.metalDark, 0, 0.24 + H + 0.5, 0, { seg: 14 });
  for (const y of [0.65, 1.45, 2.3, 2.98]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.09, 0.05, 8, 32), MAT.brass);
    band.rotation.x = PI / 2; band.position.y = y; g.add(band);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * PI * 2;
      sph(g, 0.035, MAT.metalDark, Math.cos(a) * 1.1, y, Math.sin(a) * 1.1, { seg: 6, cast: false });
    }
  }
  // sight glass with glowing furnace core
  rbox(g, 0.26, 1.15, 0.12, 0.04, MAT.metalDark, 0, 1.62, 1.055);
  box(g, 0.14, 0.92, 0.045, MAT.glassDark, 0, 1.62, 1.125, { cast: false });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x2a0d05, emissive: 0xff6a1e, emissiveIntensity: 2.6, roughness: 0.4, toneMapped: false });
  box(g, 0.08, 0.8, 0.02, coreMat, 0, 1.62, 1.135, { cast: false, receive: false, noMerge: true });
  ctx.special.add(coreMat);
  ctx.anim.push((t) => { coreMat.emissiveIntensity = 2.4 + Math.sin(t * 5.2) * 0.45 + Math.sin(t * 13.7) * 0.18; });
  // firebox glow at base
  box(g, 0.9, 0.14, 0.08, MAT.glowAmber, 0, 0.44, 1.02, { cast: false });
  for (let i = 0; i < 5; i++) box(g, 0.06, 0.15, 0.09, MAT.metalDark, -0.36 + i * 0.18, 0.44, 1.05, { cast: false });
  // pipes up and out
  const pipeMat = MAT.pipe;
  cyl(g, 0.12, 0.12, WALL_H - 3.3, pipeMat, -0.55, (WALL_H + 3.3) / 2, -0.2, { seg: 12 });
  cyl(g, 0.09, 0.09, 1.5, pipeMat, 0.6, 3.5, 0.2, { seg: 12 });
  cyl(g, 0.09, 0.09, 1.1, pipeMat, 1.05, 4.1, 0.2, { rz: PI / 2, seg: 12 });
  cyl(g, 0.07, 0.07, 1.6, MAT.pipeRed, -0.85, 1.25, 0.8, { seg: 10 });
  cyl(g, 0.07, 0.07, 0.7, MAT.pipeRed, -0.5, 0.55, 0.8, { rz: PI / 2, seg: 10 });
  // valve wheels
  for (const [vx, vy, vz] of [[-0.55, 4.08, -0.2], [-0.85, 1.7, 0.8]]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 20), MAT.redPaint);
    wheel.rotation.x = PI / 2; wheel.position.set(vx, vy, vz + 0.12); g.add(wheel);
    box(g, 0.36, 0.035, 0.035, MAT.redPaint, vx, vy, vz + 0.12, { cast: false });
    box(g, 0.035, 0.035, 0.36, MAT.redPaint, vx, vy, vz + 0.12, { cast: false });
  }
  // gauge
  cyl(g, 0.17, 0.17, 0.06, MAT.metalLight, 0.72, 2.15, 1.015, { rx: PI / 2, seg: 18 });
  cyl(g, 0.14, 0.14, 0.07, MAT.cream, 0.72, 2.15, 1.02, { rx: PI / 2, seg: 18 });
  box(g, 0.022, 0.12, 0.02, MAT.redPaint, 0.68, 2.18, 0.99, { rz: 0.6, cast: false });
  // warning plate
  const plateTex = makeSignTexture('HIGH PRESSURE', 'DO NOT TAMPER // STEAM 240°C', '#ff8f4d', { w: 384, h: 112, dark: '#1b1410' });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.25), texGlowMat(plateTex, 0.25, { side: THREE.DoubleSide }));
  plate.position.set(0.25, 1.08, 1.06); plate.rotation.x = -0.25; g.add(plate);
  // side ladder
  for (const z of [-0.25, 0.25]) cyl(g, 0.025, 0.025, 2.9, MAT.metalDark, -1.2, 1.55, z, { seg: 8 });
  for (let i = 0; i < 6; i++) cyl(g, 0.02, 0.02, 0.5, MAT.metalDark, -1.2, 0.4 + i * 0.46, 0, { rx: PI / 2, seg: 8, cast: false });
}

function buildGenerator(g, f, ctx) {
  const w = f.w, d = f.d;
  // skid & engine block
  rbox(g, w, 0.16, d, 0.03, MAT.metalDark, 0, 0.1, 0);
  rbox(g, w * 0.6, 0.95, d * 0.72, 0.08, MAT.metalMid, -w * 0.12, 0.72, -0.04);
  rbox(g, w * 0.48, 0.22, d * 0.62, 0.05, MAT.metalLight, -w * 0.12, 1.25, -0.04);
  // cylinders on top
  for (let i = 0; i < 3; i++) {
    const cx = -w * 0.28 + i * w * 0.13;
    cyl(g, 0.13, 0.13, 0.26, MAT.metalDark, cx, 1.48, -d * 0.1, { seg: 14 });
    cyl(g, 0.155, 0.155, 0.05, MAT.metalLight, cx, 1.64, -d * 0.1, { seg: 14 });
    cyl(g, 0.06, 0.06, 0.34, MAT.metalMid, cx, 1.5, d * 0.16, { rx: PI / 2, seg: 10 });
  }
  // alternator drum on left
  cyl(g, 0.44, 0.44, w * 0.2, MAT.metalLight, -w * 0.39, 0.74, 0, { rz: PI / 2, seg: 22 });
  for (let i = 0; i < 5; i++) cyl(g, 0.46, 0.46, 0.035, MAT.metalDark, -w * 0.48 + i * w * 0.042, 0.74, 0, { rz: PI / 2, seg: 22, cast: false });
  cyl(g, 0.16, 0.18, 0.16, MAT.metalDark, -w * 0.52, 0.74, 0, { rz: PI / 2, seg: 14 });
  // radiator on right
  rbox(g, 0.34, 1.05, d * 0.74, 0.05, MAT.metalDark, w * 0.37, 0.78, 0);
  for (let i = 0; i < 8; i++) box(g, 0.04, 0.86, d * 0.66, MAT.metalMid, w * 0.395, 0.78, 0, { cast: false });
  for (let i = 0; i < 5; i++) box(g, 0.05, 0.035, d * 0.6, MAT.blackMetal, w * 0.42, 0.42 + i * 0.18, 0, { cast: false });
  const fan = new THREE.Group();
  fan.position.set(w * 0.435, 0.8, 0); fan.rotation.x = PI / 2;
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(GEO.box(0.06, 0.5, 0.13), MAT.metalLight); b.rotation.y = (i * PI) / 2; b.position.x = Math.cos((i * PI) / 2) * 0.2; b.position.y = Math.sin((i * PI) / 2) * 0.2; fan.add(b); }
  compactGroup(fan); fan.userData.noMergeGroup = true; g.add(fan);
  ctx.anim.push((t) => { fan.rotation.y = t * 2.2; });
  // exhaust stack
  cyl(g, 0.12, 0.12, 1.55, MAT.pipe, w * 0.2, 1.86, -d * 0.24, { seg: 14 });
  cyl(g, 0.12, 0.12, 0.5, MAT.pipe, w * 0.2 + 0.2, 2.63, -d * 0.24, { rz: PI / 2, seg: 14 });
  cyl(g, 0.17, 0.14, 0.2, MAT.pipeRed, w * 0.2, 2.64, -d * 0.24, { seg: 14 });
  // control cabinet front
  rbox(g, w * 0.3, 0.62, 0.16, 0.04, MAT.fixtureBody, -w * 0.06, 1.05, d / 2 - 0.1);
  box(g, w * 0.22, 0.26, 0.03, MAT.glassDark, -w * 0.06, 1.18, d / 2 - 0.005, { cast: false });
  const blink1 = MAT.glowGreen.clone(), blink2 = MAT.glowAmber.clone(), blink3 = MAT.glowCyan.clone();
  ctx.special.add(blink1); ctx.special.add(blink2); ctx.special.add(blink3);
  box(g, 0.07, 0.07, 0.03, blink1, -w * 0.12, 1.0, d / 2 + 0.005, { cast: false, noMerge: true });
  box(g, 0.07, 0.07, 0.03, blink2, -w * 0.08, 1.0, d / 2 + 0.005, { cast: false, noMerge: true });
  box(g, 0.07, 0.07, 0.03, blink3, -w * 0.04, 1.0, d / 2 + 0.005, { cast: false, noMerge: true });
  ctx.anim.push((t) => {
    blink1.emissiveIntensity = 2.2 + Math.sin(t * 4.1) * 1.8;
    blink2.emissiveIntensity = 2.2 + Math.sin(t * 6.7 + 1.2) * 1.8;
    blink3.emissiveIntensity = 2.6 + Math.sin(t * 2.3 + 2.2) * 0.8;
  });
  // hazard strip
  const hzTex = makeSignTexture('DANGER', 'HIGH VOLTAGE // KEEP CLEAR', '#ffb23e', { w: 384, h: 108, dark: '#1a140c' });
  const hz = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.25), texGlowMat(hzTex, 0.2));
  hz.position.set(w * 0.36, 1.22, d / 2 + 0.005); g.add(hz);
  // fuel tank + cables
  cyl(g, 0.24, 0.24, w * 0.5, MAT.redPaint, w * 0.08, 1.48, -d * 0.34, { rz: PI / 2, seg: 16 });
  for (const e of [-1, 1]) cyl(g, 0.05, 0.05, 0.25, MAT.metalDark, w * 0.08 + e * w * 0.2, 1.26, -d * 0.34, { seg: 8 });
  for (let i = 0; i < 2; i++) {
    const cable = new THREE.Mesh(new THREE.TorusGeometry(0.36 + i * 0.12, 0.035, 7, 18, PI * 0.8), MAT.rubber);
    cable.rotation.x = PI / 2; cable.rotation.z = 0.4 + i * 0.5; cable.position.set(-w * 0.32 - i * 0.12, 0.06, d * 0.28 + i * 0.14); g.add(cable);
  }
}

function buildWasherRow(g, f) {
  const w = f.w, d = f.d, n = 3, mw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + mw * (i + 0.5);
    rbox(g, mw - 0.08, 1.16, d - 0.1, 0.045, MAT.plasticWhite, x, 0.63, 0);
    rbox(g, mw - 0.06, 0.08, d - 0.08, 0.025, MAT.plasticGray, x, 1.25, 0);
    // control panel
    rbox(g, mw - 0.14, 0.22, 0.06, 0.02, MAT.plasticGray, x, 1.09, d / 2 - 0.035);
    cyl(g, 0.075, 0.085, 0.06, MAT.plasticWhite, x - mw * 0.22, 1.1, d / 2 + 0.01, { rx: PI / 2, seg: 14, cast: false });
    box(g, 0.03, 0.09, 0.04, MAT.plasticDark, x - mw * 0.22, 1.1, d / 2 + 0.04, { cast: false });
    for (let k = 0; k < 3; k++) box(g, 0.055, 0.055, 0.025, k === 0 ? MAT.glowCyan : k === 1 ? MAT.glowGreen : MAT.glowAmber, x + mw * 0.02 + k * 0.085, 1.11, d / 2 + 0.005, { cast: false });
    rbox(g, mw * 0.25, 0.065, 0.04, 0.012, MAT.plasticDark, x + mw * 0.24, 1.09, d / 2 + 0.005, { cast: false });
    // round door
    const dx = x - mw * 0.04, dz = d / 2 - 0.03, dy = 0.58;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.055, 10, 26), MAT.metalLight);
    rim.position.set(dx, dy, dz); g.add(rim);
    cyl(g, 0.27, 0.27, 0.04, MAT.glassDark, dx, dy, dz + 0.005, { rx: PI / 2, seg: 24, cast: false });
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 8, 24), i === 1 ? MAT.fabricRust : MAT.fabricGray);
    inner.position.set(dx, dy, dz + 0.04); g.add(inner);
    cyl(g, 0.08, 0.08, 0.02, MAT.glass, dx, dy, dz + 0.05, { rx: PI / 2, seg: 14, cast: false });
    // handle
    rbox(g, 0.06, 0.26, 0.06, 0.02, MAT.metalDark, dx + 0.37, dy + 0.02, dz + 0.02);
    box(g, mw - 0.2, 0.05, 0.04, MAT.metalDark, x, 0.12, d / 2 - 0.04, { cast: false });
    // detergent box on top
    if (i !== 2) rbox(g, 0.3, 0.2, 0.26, 0.04, i === 0 ? MAT.fabricTeal : MAT.yellowPaint, x + 0.05, 1.39, 0.05, { ry: rnd(-0.15, 0.15) });
    if (i === 2) {
      rbox(g, 0.46, 0.26, 0.34, 0.03, MAT.wood, x, 1.42, 0, { ry: 0.08 });
      sph(g, 0.09, MAT.fabricCream, x, 1.6, 0, { seg: 10, cast: false });
    }
  }
  // overhead pipe & shelf
  box(g, w + 0.4, 0.07, 0.26, MAT.woodDark, 0, 2.25, -d / 2 + 0.16);
  for (let i = 0; i < 3; i++) cyl(g, 0.1, 0.1, 0.3, pick([MAT.fabricRust, MAT.fabricTeal, MAT.paper]), -w * 0.3 + i * 0.42, 2.43, -d / 2 + 0.16, { seg: 12 });
}

function buildBarrel(g, f) {
  const theme = B.theme;
  const bodyMat = theme === 'foundry'
    ? (((Math.abs(Math.round(f.x * 3 + f.z * 5)) % 2) === 0) ? MAT.wallFoundryRust : MAT.metalMid)
    : theme === 'atrium' ? MAT.atriumStone : MAT.yellowPaint;
  cyl(g, 0.46, 0.46, 0.98, bodyMat, 0, 0.51, 0, { seg: 22 });
  for (const y of [0.13, 0.5, 0.9]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.035, 8, 24), theme === 'atrium' ? MAT.goldTrim : MAT.metalDark);
    t.rotation.x = PI / 2; t.position.y = y; g.add(t);
  }
  cyl(g, 0.44, 0.44, 0.035, MAT.metalDark, 0, 1.01, 0, { seg: 22 });
  cyl(g, 0.07, 0.07, 0.05, MAT.metalMid, 0.2, 1.04, 0.12, { seg: 10, cast: false });
  if (theme === 'atrium') {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 24), MAT.goldTrim);
    rim.rotation.x = PI / 2; rim.position.y = 1.02; g.add(rim);
    cyl(g, 0.32, 0.32, 0.03, MAT.glowTeal, 0, 1.035, 0, { seg: 18, cast: false, receive: false });
    return;
  }
  const tex = theme === 'foundry'
    ? makeSignTexture('CAUTION', 'MOLTEN METAL // HOT', '#ff8f45', { w: 256, h: 112, dark: '#1a100a', align: 'center' })
    : makeSignTexture('BIOHAZARD', 'SPECIMEN COOLANT', '#ff5a2e', { w: 256, h: 112, dark: '#1a1307', align: 'center' });
  for (const a of [0.5, -1.2, 2.3]) {
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.23), texGlowMat(tex, 0.12));
    lab.position.set(Math.sin(a) * 0.465, 0.62, Math.cos(a) * 0.465); lab.rotation.y = a; g.add(lab);
  }
}

function buildPlanter(g, f, ctx) {
  const theme = B.theme;
  const w = f.w, d = f.d, r = Math.min(w, d) * 0.42;
  if (theme === 'atrium') {
    rbox(g, w * 0.82, 0.5, d * 0.82, 0.12, MAT.atriumStone, 0, 0.28, 0);
    rbox(g, w * 0.9, 0.08, d * 0.9, 0.03, MAT.goldTrim, 0, 0.57, 0);
    box(g, w * 0.74, 0.04, d * 0.74, MAT.soil, 0, 0.61, 0, { cast: false });
  } else if (theme === 'foundry') {
    rbox(g, w * 0.82, 0.55, d * 0.82, 0.05, MAT.wallFoundryRust, 0, 0.3, 0);
    rbox(g, w * 0.88, 0.09, d * 0.88, 0.03, MAT.foundryTrim, 0, 0.59, 0);
    box(g, w * 0.74, 0.04, d * 0.74, MAT.soil, 0, 0.63, 0, { cast: false });
  } else {
    rbox(g, w * 0.82, 0.55, d * 0.82, 0.06, MAT.metalDark, 0, 0.3, 0);
    rbox(g, w * 0.88, 0.09, d * 0.88, 0.03, MAT.metalMid, 0, 0.59, 0);
    box(g, w * 0.74, 0.04, d * 0.74, MAT.soil, 0, 0.63, 0, { cast: false });
  }
  const leafGeo = new THREE.SphereGeometry(0.17, 10, 6);
  const leaves = 16;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * PI * 2 + i * 0.7;
    const tier = i % 4;
    const rad = 0.1 + tier * 0.11 + rnd(0.0, 0.08);
    const y = 0.72 + tier * 0.17 + rnd(0.0, 0.12);
    const stemTop = tier * 0.22 + 0.35;
    cyl(g, 0.018, 0.025, stemTop, MAT.plantDark, Math.cos(a) * rad * 0.35, 0.63 + stemTop / 2, Math.sin(a) * rad * 0.35, { seg: 6, cast: false, rz: Math.cos(a) * 0.35, rx: -Math.sin(a) * 0.35 });
    const leafMat = theme === 'atrium' && i % 5 === 0 ? MAT.glowLeaf : theme === 'foundry' ? (i % 3 === 0 ? MAT.plantDark : MAT.plantGreen) : (i % 3 === 0 ? MAT.plantDark : MAT.plantGreen);
    const leaf = addMesh(g, leafGeo, leafMat, 0, 0, 0);
    leaf.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    leaf.scale.set(1.55 + (i % 3) * 0.2, 0.12, 0.72);
    leaf.rotation.y = -a;
    leaf.rotation.z = -0.38 - tier * 0.05;
    leaf.castShadow = true;
  }
  // centre fronds
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.3;
    const leaf = addMesh(g, leafGeo, theme === 'foundry' && i % 2 ? MAT.plantDark : MAT.plantGreen, 0, 0, 0, {});
    leaf.position.set(Math.cos(a) * 0.08, 1.45 + i * 0.07, Math.sin(a) * 0.08);
    leaf.scale.set(0.6, 1.7, 0.5);
    leaf.rotation.y = a; leaf.rotation.z = 0.35;
  }
  if (theme === 'atrium') {
    // bioluminescent blossoms
    const blossomMats = [MAT.glowTeal, MAT.glowMagenta, MAT.glowLeaf];
    for (let i = 0; i < 7; i++) {
      const a = i * 1.57 + 0.5, rr = r * (0.3 + (i % 3) * 0.22);
      sph(g, 0.055 + (i % 3) * 0.012, blossomMats[i % 3], Math.cos(a) * rr, 0.95 + (i % 4) * 0.17, Math.sin(a) * rr, { seg: 8, cast: false });
    }
  }
  ctx.anim.push((t) => {
    g.rotation.z = Math.sin(t * 0.9 + f.x) * 0.004;
  });
}

// ---------------------------------------------------------------------------
// Lab equipment
// ---------------------------------------------------------------------------
function buildLabBench(g, f, ctx) {
  const w = f.w, d = f.d, h = 0.92;
  rbox(g, w, 0.07, d, 0.025, MAT.fixtureBody, 0, h, 0);
  rbox(g, w - 0.04, 0.025, d - 0.04, 0.01, MAT.steel, 0, h + 0.045, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(g, 0.075, h - 0.05, 0.075, MAT.metalDark, sx * (w / 2 - 0.14), (h - 0.05) / 2, sz * (d / 2 - 0.14));
    box(g, 0.16, 0.045, 0.16, MAT.metalDark, sx * (w / 2 - 0.14), 0.025, sz * (d / 2 - 0.14), { cast: false });
  }
  box(g, w - 0.1, 0.36, 0.05, MAT.fixtureBody, 0, h - 0.22, -d / 2 + 0.13);
  // drawer unit
  rbox(g, Math.min(0.62, w * 0.4), 0.62, d * 0.5, 0.025, MAT.plasticGray, w * 0.2, 0.7, d * 0.12);
  for (let i = 0; i < 3; i++) {
    rbox(g, Math.min(0.52, w * 0.34), 0.16, 0.035, 0.015, MAT.plasticWhite, w * 0.2, 0.48 + i * 0.2, d * 0.12 + d * 0.27);
    box(g, 0.2, 0.025, 0.035, MAT.metalDark, w * 0.2, 0.48 + i * 0.2, d * 0.12 + d * 0.295, { cast: false });
  }
  // glassware cluster
  const top = h + 0.058;
  const gx = -w * 0.22, gz = 0.02;
  // erlenmeyer flask
  addMesh(g, new THREE.CylinderGeometry(0.045, 0.16, 0.28, 16, 1, true), MAT.glass, gx - 0.2, top + 0.15, gz, { cast: false });
  cyl(g, 0.045, 0.05, 0.2, MAT.glass, gx - 0.2, top + 0.39, gz, { seg: 12, cast: false });
  cyl(g, 0.1, 0.14, 0.09, new THREE.MeshStandardMaterial({ color: 0x33d17a, emissive: 0x1a8a4a, emissiveIntensity: 1.6, roughness: 0.25, transparent: true, opacity: 0.85 }), gx - 0.2, top + 0.07, gz, { seg: 16, cast: false });
  // beakers
  for (let i = 0; i < 3; i++) {
    const bx = gx + 0.05 + i * 0.2, bz = gz - 0.08 + (i % 2) * 0.16;
    addMesh(g, new THREE.CylinderGeometry(0.11, 0.1, 0.25, 16, 1, true), MAT.glass, bx, top + 0.13, bz, { cast: false });
    cyl(g, 0.092, 0.088, 0.12 + i * 0.025, i === 0 ? MAT.glowCyan : i === 1 ? MAT.glowGreen : MAT.glowAmber, bx, top + 0.1 + i * 0.012, bz, { seg: 14, cast: false, noMerge: false });
  }
  // test tube rack
  rbox(g, 0.46, 0.07, 0.16, 0.015, MAT.woodDark, gx + 0.15, top + 0.36 - 0.1, gz + 0.28);
  for (let i = 0; i < 5; i++) {
    const tx = gx - 0.04 + i * 0.085;
    cyl(g, 0.032, 0.032, 0.22, MAT.glass, tx, top + 0.16, gz + 0.28, { seg: 10, cast: false });
    cyl(g, 0.024, 0.024, 0.1, i % 2 ? MAT.glowYellow : MAT.glowRed, tx, top + 0.1, gz + 0.28, { seg: 8, cast: false });
  }
  // microscope
  const mx = w * 0.27, mz = -d * 0.16;
  rbox(g, 0.34, 0.07, 0.42, 0.025, MAT.plasticDark, mx, top + 0.035, mz);
  box(g, 0.1, 0.48, 0.12, MAT.plasticDark, mx, top + 0.3, mz + 0.1, { rx: -0.15 });
  rbox(g, 0.12, 0.12, 0.36, 0.04, MAT.plasticDark, mx, top + 0.53, mz + 0.03, { rx: 0.35 });
  cyl(g, 0.05, 0.055, 0.3, MAT.metalMid, mx, top + 0.72, mz - 0.05, { rx: 0.25, seg: 12 });
  cyl(g, 0.035, 0.035, 0.1, MAT.metalDark, mx, top + 0.88, mz - 0.09, { rx: 0.25, seg: 10 });
  cyl(g, 0.13, 0.13, 0.03, MAT.metalDark, mx, top + 0.2, mz + 0.02, { seg: 16 });
  cyl(g, 0.08, 0.08, 0.02, MAT.glowBlue, mx, top + 0.16, mz - 0.04, { rx: 0.6, seg: 12, cast: false });
  // burner with blue flame
  const bx = w * 0.06, bz = -d * 0.25;
  cyl(g, 0.13, 0.15, 0.04, MAT.metalDark, bx, top + 0.02, bz, { seg: 14 });
  cyl(g, 0.04, 0.055, 0.24, MAT.metalMid, bx, top + 0.16, bz, { seg: 10 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x55c8ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  ctx.special.add(flameMat);
  addMesh(g, new THREE.ConeGeometry(0.055, 0.22, 10, 1, true), flameMat, bx, top + 0.4, bz, { cast: false, receive: false, noMerge: true });
  ctx.anim.push((t) => { flameMat.opacity = 0.62 + Math.sin(t * 17 + f.x) * 0.16; });
  // laptop
  rbox(g, 0.5, 0.03, 0.34, 0.015, MAT.metalMid, w * 0.22, top + 0.04, d * 0.26, { ry: -0.3 });
  rbox(g, 0.5, 0.31, 0.022, 0.012, MAT.metalMid, w * 0.22, top + 0.2, d * 0.26 + 0.09, { rx: -0.32, ry: -0.3 });
  const lscr = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.25), texGlowMat(TX.monitorCode, 1.25));
  lscr.position.set(w * 0.22, top + 0.205, d * 0.26 + 0.078); lscr.rotation.set(-0.32, -0.3, 0, 'YXZ'); g.add(lscr);
}

function buildAnnexSpecimenTank(g, f, ctx) {
  const w = f.w, d = f.d, h = f.h || 3.4;
  // base plinth
  cyl(g, 1.16, 1.24, 0.42, MAT.metalDark, 0, 0.21, 0, { seg: 28 });
  cyl(g, 1.05, 1.12, 0.14, MAT.metalMid, 0, 0.49, 0, { seg: 28 });
  const ringL = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.035, 8, 32), MAT.brass);
  ringL.rotation.x = PI / 2; ringL.position.y = 0.4; g.add(ringL);
  // glowing fluid inside glass cylinder
  const fluidMat = new THREE.MeshStandardMaterial({ color: 0x0e4a3c, emissive: 0x2bd68a, emissiveIntensity: 1.15, roughness: 0.2, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xb6e8e0, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  ctx.special.add(fluidMat);
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.45, 28, 1, false), fluidMat);
  fluid.position.y = 1.78; fluid.userData.noMerge = true; g.add(fluid);
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 2.62, 32, 1, true), glassMat);
  shell.position.y = 1.84; shell.userData.noMerge = true; g.add(shell);
  // metal caps
  cyl(g, 1.04, 1.0, 0.2, MAT.metalMid, 0, 3.2, 0, { seg: 28 });
  cyl(g, 0.84, 1.0, 0.3, MAT.metalDark, 0, 3.44, 0, { seg: 28 });
  const ringT = new THREE.Mesh(new THREE.TorusGeometry(1.01, 0.045, 8, 32), MAT.brass);
  ringT.rotation.x = PI / 2; ringT.position.y = 3.08; g.add(ringT);
  // support rods
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    cyl(g, 0.035, 0.035, 2.82, MAT.brass, Math.cos(a) * 1.05, 1.78, Math.sin(a) * 1.05, { seg: 10 });
  }
  // suspended specimen (dark curled organic shape) + glowing core
  const specMat = new THREE.MeshStandardMaterial({ color: 0x16241f, roughness: 0.55, metalness: 0.1 });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x1a1a10, emissive: 0xff5a2e, emissiveIntensity: 2.2, roughness: 0.4, toneMapped: false });
  const spec = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), specMat); body.scale.set(0.8, 1.5, 0.8); spec.add(body);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    const tent = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.11, 0.95, 8), specMat);
    tent.position.set(Math.cos(a) * 0.24, -0.62, Math.sin(a) * 0.24);
    tent.rotation.z = Math.cos(a) * 0.5; tent.rotation.x = -Math.sin(a) * 0.5;
    spec.add(tent);
  }
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), coreMat); heart.position.set(0, 0.08, 0); spec.add(heart);
  spec.position.set(0, 1.95, 0); spec.scale.setScalar(0.92);
  compactGroup(spec, new Set([coreMat]));
  spec.userData.noMergeGroup = true;
  g.add(spec);
  ctx.anim.push((t) => {
    spec.position.y = 1.95 + Math.sin(t * 0.9) * 0.1;
    spec.rotation.y = t * 0.35;
    heart.material.emissiveIntensity = 2.0 + Math.sin(t * 2.4) * 0.7;
    fluidMat.emissiveIntensity = 1.05 + Math.sin(t * 1.3) * 0.18;
  });
  // bubbles
  const bubMat = new THREE.MeshBasicMaterial({ color: 0xa8ffd8, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
  ctx.special.add(bubMat);
  const bubbles = [];
  const bubGeo = new THREE.SphereGeometry(0.055, 8, 6);
  for (let i = 0; i < 12; i++) {
    const b = new THREE.Mesh(bubGeo, bubMat);
    const a = rnd(PI * 2), rr = rnd(0.16, 0.62);
    b.position.set(Math.cos(a) * rr, rnd(0.7, 2.9), Math.sin(a) * rr);
    b.userData = { x: b.position.x, z: b.position.z, y0: rnd(0.65, 1.3), sp: rnd(0.28, 0.6), ph: rnd(PI * 2) };
    b.scale.setScalar(rnd(0.55, 1.25));
    b.userData.noMerge = true; g.add(b);
    bubbles.push(b);
  }
  ctx.anim.push((t) => {
    for (const b of bubbles) {
      const u = b.userData;
      b.position.y = u.y0 + ((t * u.sp + u.ph) % 2.1);
      b.position.x = u.x + Math.sin(t * 2.2 + u.ph) * 0.035;
    }
  });
  // hoses & top cables
  for (const [ox, mat] of [[-0.45, MAT.rubber], [0.15, MAT.rubber], [0.55, MAT.metalMid]]) {
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18, PI * 0.9), mat);
    hose.position.set(ox, 3.58, -0.6); hose.rotation.y = 0.6; g.add(hose);
  }
  // floor warning ring + hazard glow
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.48, 40), new THREE.MeshBasicMaterial({ color: 0xffb23e, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  ring.rotation.x = -PI / 2; ring.position.y = 0.038; g.add(ring);
  // side control console
  rbox(g, 0.5, 0.86, 0.66, 0.04, MAT.fixtureBody, 0, 0.98, 1.32, { ry: 0.15 });
  const cs = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.25), texGlowMat(TX.screen, 1.4));
  cs.position.set(0, 1.16, 1.67); cs.rotation.y = 0.15; cs.rotation.x = -0.25; g.add(cs);
  for (let i = 0; i < 3; i++) box(g, 0.07, 0.05, 0.04, i === 0 ? MAT.glowGreen : i === 1 ? MAT.glowRed : MAT.glowCyan, -0.13 + i * 0.13, 0.86, 1.66, { cast: false });
  // faint green light pool
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial({ map: TX.lightPool, color: 0x47ffc0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  pool.rotation.x = -PI / 2; pool.position.set(0, 0.042, 0.4); g.add(pool);
  void w; void d; void h;
}

// Foundry coolant/slag vats + atrium aquarium tanks.
function buildSpecimenTank(g, f, ctx) {
  if (B.exactAnnex) return buildAnnexSpecimenTank(g, f, ctx);
  const foundry = B.theme === 'foundry';
  const coolant = foundry && /cool|pump/i.test(f.room || '');
  const accent = foundry ? (coolant ? 0x3ad8ff : 0xff6a24) : 0x35e6d0;
  const baseColor = foundry ? (coolant ? 0x08303c : 0x2e0d05) : 0x063a38;
  const baseMat = foundry ? MAT.foundryFrame : MAT.atriumStone;
  const trimMat = foundry ? MAT.foundryTrim : MAT.goldTrim;
  cyl(g, 1.16, 1.26, 0.42, baseMat, 0, 0.21, 0, { seg: 28 });
  cyl(g, 1.05, 1.12, 0.14, trimMat, 0, 0.49, 0, { seg: 28 });
  const ringL = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.035, 8, 32), trimMat);
  ringL.rotation.x = PI / 2; ringL.position.y = 0.4; g.add(ringL);
  const fluidMat = new THREE.MeshStandardMaterial({ color: baseColor, emissive: accent, emissiveIntensity: foundry ? 1.5 : 1.15, roughness: 0.2, transparent: true, opacity: foundry ? 0.7 : 0.62, depthWrite: false, toneMapped: false });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xc4ecf2, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  ctx.special.add(fluidMat);
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.45, 28, 1, false), fluidMat);
  fluid.position.y = 1.78; fluid.userData.noMerge = true; g.add(fluid);
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 2.62, 32, 1, true), glassMat);
  shell.position.y = 1.84; shell.userData.noMerge = true; g.add(shell);
  cyl(g, 1.04, 1.0, 0.2, trimMat, 0, 3.2, 0, { seg: 28 });
  cyl(g, 0.84, 1.0, 0.3, baseMat, 0, 3.44, 0, { seg: 28 });
  const ringT = new THREE.Mesh(new THREE.TorusGeometry(1.01, 0.045, 8, 32), trimMat);
  ringT.rotation.x = PI / 2; ringT.position.y = 3.08; g.add(ringT);
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    cyl(g, 0.035, 0.035, 2.82, trimMat, Math.cos(a) * 1.05, 1.78, Math.sin(a) * 1.05, { seg: 10 });
  }
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x100d09, emissive: accent, emissiveIntensity: 2.6, roughness: 0.3, metalness: 0.25, toneMapped: false });
  ctx.special.add(coreMat);
  const spec = new THREE.Group();
  if (foundry) {
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 1), coreMat); orb.scale.set(0.95, 1.3, 0.95); spec.add(orb);
    for (let k = 0; k < 2; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5 + k * 0.2, 0.04, 8, 26), trimMat);
      ring.rotation.x = PI / 2; ring.position.y = -0.28 + k * 0.56; spec.add(ring);
    }
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2 + PI / 4;
      const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.16), MAT.foundryFrame);
      chunk.position.set(Math.cos(a) * 0.42, k % 2 ? 0.22 : -0.22, Math.sin(a) * 0.42); chunk.rotation.y = a; spec.add(chunk);
    }
  } else {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 12), coreMat); orb.scale.set(1, 1.15, 1); spec.add(orb);
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2 + 0.6;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 6, 22, PI * 0.75), MAT.goldTrim);
      arc.position.set(0, -0.1, 0); arc.rotation.set(PI / 2.2, a, 0); spec.add(arc);
    }
    for (let k = 0; k < 5; k++) {
      const a = k * 1.25;
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), MAT.glass);
      bubble.position.set(Math.cos(a) * 0.42, 0.36 + (k % 3) * 0.18, Math.sin(a) * 0.42); spec.add(bubble);
    }
  }
  compactGroup(spec, new Set([coreMat]));
  spec.userData.noMergeGroup = true;
  spec.position.set(0, 1.95, 0);
  g.add(spec);
  ctx.anim.push((t) => {
    spec.position.y = 1.95 + Math.sin(t * 0.9) * 0.1;
    spec.rotation.y = t * 0.35;
    coreMat.emissiveIntensity = 2.4 + Math.sin(t * 2.4) * 0.6;
    fluidMat.emissiveIntensity = (foundry ? 1.35 : 1.05) + Math.sin(t * 1.3) * 0.2;
  });
  const bubMat = new THREE.MeshBasicMaterial({ color: foundry ? (coolant ? 0xc8f2ff : 0xffd0a0) : 0xa8fff0, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
  ctx.special.add(bubMat);
  const bubGeo = new THREE.SphereGeometry(0.05, 8, 6);
  const bubbles = [];
  for (let i = 0; i < 10; i++) {
    const b = new THREE.Mesh(bubGeo, bubMat);
    const a = rnd(PI * 2), rr = rnd(0.16, 0.62);
    b.position.set(Math.cos(a) * rr, rnd(0.7, 2.9), Math.sin(a) * rr);
    b.userData = { x: b.position.x, z: b.position.z, y0: rnd(0.65, 1.3), sp: rnd(0.28, 0.6), ph: rnd(PI * 2) };
    b.scale.setScalar(rnd(0.55, 1.25)); b.userData.noMerge = true; g.add(b); bubbles.push(b);
  }
  ctx.anim.push((t) => {
    for (const b of bubbles) {
      const u = b.userData;
      b.position.y = u.y0 + ((t * u.sp + u.ph) % 2.1);
      b.position.x = u.x + Math.sin(t * 2.2 + u.ph) * 0.035;
    }
  });
  for (const [ox, mat] of [[-0.45, foundry ? MAT.pipe : MAT.goldTrim], [0.15, MAT.rubber], [0.55, trimMat]]) {
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18, PI * 0.9), mat);
    hose.position.set(ox, 3.58, -0.6); hose.rotation.y = 0.6; g.add(hose);
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.48, 40), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  ring.rotation.x = -PI / 2; ring.position.y = 0.038; g.add(ring);
  rbox(g, 0.5, 0.86, 0.66, 0.04, baseMat, 0, 0.98, 1.32, { ry: 0.15 });
  const cs = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.25), texGlowMat(TX.screen, 1.4));
  cs.position.set(0, 1.16, 1.67); cs.rotation.y = 0.15; cs.rotation.x = -0.25; g.add(cs);
  for (let i = 0; i < 3; i++) box(g, 0.07, 0.05, 0.04, i === 0 ? MAT.glowGreen : i === 1 ? MAT.glowRed : MAT.glowCyan, -0.13 + i * 0.13, 0.86, 1.66, { cast: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial({ map: TX.lightPool, color: accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  pool.rotation.x = -PI / 2; pool.position.set(0, 0.042, 0.4); g.add(pool);
  void f.w; void f.d; void f.h;
}

function buildServerRack(g, f, ctx) {
  const w = f.w, d = f.d, h = 2.18;
  const units = 3, uw = (d - 0.08) / units;
  const blinkMats = [MAT.glowGreen.clone(), MAT.glowCyan.clone(), MAT.glowAmber.clone()];
  for (const m of blinkMats) ctx.special.add(m);
  for (let u = 0; u < units; u++) {
    const z = -d / 2 + 0.04 + uw * (u + 0.5);
    rbox(g, w - 0.08, h, uw - 0.06, 0.03, MAT.blackMetal, 0.02, h / 2 + 0.06, z);
    box(g, w - 0.04, 0.09, uw - 0.02, MAT.metalDark, 0.02, 0.045, z);
    box(g, w - 0.04, 0.07, uw - 0.02, MAT.metalDark, 0.02, h + 0.08, z);
    // door frame & glass front on -X side
    const fx = -w / 2 + 0.045;
    box(g, 0.035, h - 0.2, uw - 0.14, MAT.glassDark, fx, h / 2 + 0.08, z, { cast: false });
    for (const e of [-1, 1]) box(g, 0.05, h - 0.1, 0.06, MAT.metalMid, fx - 0.01, h / 2 + 0.08, z + e * (uw / 2 - 0.08));
    // server blades
    for (let r = 0; r < 8; r++) {
      const y = 0.26 + r * 0.235;
      rbox(g, 0.07, 0.17, uw - 0.2, 0.018, r % 3 === 1 ? MAT.metalMid : MAT.metalDark, fx - 0.02, y, z);
      for (let k = 0; k < 4; k++) box(g, 0.015, 0.03, uw * 0.11, MAT.blackMetal, fx - 0.062, y + 0.035 - k * 0.028, z - uw * 0.18, { cast: false });
      // port LEDs
      for (let k = 0; k < 5; k++) {
        const mat = (r + k + u) % 4 === 0 ? blinkMats[(r + u) % 3] : blinkMats[(r + k) % 3];
        const noMerge = (k === 1 || k === 4);
        box(g, 0.025, 0.025, 0.025, mat, fx - 0.065, y + 0.04 - (k % 2) * 0.06, z + uw * 0.05 + k * uw * 0.085, { cast: false, noMerge });
      }
    }
    // top fan grilles
    for (let k = 0; k < 2; k++) {
      const fan = new THREE.Mesh(new THREE.TorusGeometry(uw * 0.22, 0.025, 8, 18), MAT.metalMid);
      fan.rotation.x = PI / 2; fan.position.set(w * 0.12, h + 0.125, z - uw * 0.2 + k * uw * 0.4); g.add(fan);
      cyl(g, uw * 0.19, uw * 0.19, 0.02, MAT.blackMetal, w * 0.12, h + 0.12, z - uw * 0.2 + k * uw * 0.4, { seg: 16, cast: false });
    }
    // vertical glow strip on sides
    box(g, 0.025, 1.7, 0.025, MAT.glowCyan, w / 2 - 0.035, 1.16, z - uw / 2 + 0.075, { cast: false });
  }
  // cables spilling out the top toward ceiling
  for (let i = 0; i < 4; i++) {
    const cx = 0.22 + i * 0.025;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.1, 8), i % 2 ? MAT.rubber : MAT.pipeRed);
    cable.position.set(cx, 3.28, d * 0.2 - i * 0.24); cable.rotation.z = 0.15; g.add(cable);
  }
  ctx.anim.push((t) => {
    blinkMats[0].emissiveIntensity = 1.5 + Math.sin(t * 6.3) * 1.3;
    blinkMats[1].emissiveIntensity = 1.5 + Math.sin(t * 9.1 + 1.1) * 1.3;
    blinkMats[2].emissiveIntensity = 1.4 + Math.sin(t * 3.7 + 2.4) * 1.1;
  });
}

// ---------------------------------------------------------------------------
// Theme centerpieces: foundry furnace/conveyor, atrium fountain/case/telescope
// ---------------------------------------------------------------------------
function buildFurnace(g, f, ctx) {
  const w = f.w || 5.2, d = f.d || 5.2, H = f.h || 4.3;
  const rw = Math.min(w, d);
  const vatR = rw * 0.32, vatH = 1.45;
  // stepped plinth
  rbox(g, w, 0.55, d, 0.12, MAT.foundryFrame, 0, 0.28, 0);
  rbox(g, w * 0.9, 0.38, d * 0.9, 0.08, MAT.foundryBeam, 0, 0.75, 0);
  // hazard corner blocks
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    rbox(g, 0.56, 0.5, 0.56, 0.05, MAT.yellowPaint, sx * (w / 2 - 0.32), 0.3, sz * (d / 2 - 0.32));
    box(g, 0.28, H * 0.62, 0.28, MAT.metalDark, sx * vatR * 0.92, H * 0.32, sz * vatR * 0.92);
  }
  // hazard chevrons around the plinth faces
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const off = -w * 0.26 + i * w * 0.13;
      box(g, w * 0.065, 0.24, 0.04, i % 2 ? MAT.foundryFrame : MAT.yellowPaint, off, 0.3, s * (d / 2 + 0.02), { cast: false });
      box(g, 0.04, 0.24, d * 0.065, i % 2 ? MAT.foundryFrame : MAT.yellowPaint, s * (w / 2 + 0.02), 0.3, off, { cast: false });
    }
  }
  // outer crucible shell + rim
  cyl(g, vatR + 0.18, vatR + 0.3, vatH, MAT.foundryFrame, 0, 1.0 + vatH / 2, 0, { seg: 28 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(vatR + 0.15, 0.13, 10, 36), MAT.foundryTrim);
  rim.rotation.x = PI / 2; rim.position.y = 1.0 + vatH; g.add(rim);
  for (const by of [1.35, 2.0]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(vatR + 0.26 - (by - 1.0) * 0.06, 0.055, 8, 32), MAT.metalMid);
    band.rotation.x = PI / 2; band.position.y = by; g.add(band);
  }
  // molten metal surface & slag lumps
  const moltenMat = new THREE.MeshStandardMaterial({ color: 0x2a0b03, emissive: 0xff6a1e, emissiveIntensity: 3.6, roughness: 0.35, metalness: 0.1, toneMapped: false });
  ctx.special.add(moltenMat);
  cyl(g, vatR - 0.06, vatR - 0.18, 0.16, moltenMat, 0, 1.0 + vatH + 0.02, 0, { seg: 28, noMerge: true, receive: false });
  const topY = 1.0 + vatH + 0.1;
  for (let i = 0; i < 8; i++) {
    const a = i * 1.7 + 0.4, rr = vatR * (0.2 + 0.55 * (((i * 37) % 10) / 10));
    sph(g, 0.11 + (i % 3) * 0.045, i % 2 ? moltenMat : MAT.foundryFrame, Math.cos(a) * rr, topY + 0.02, Math.sin(a) * rr, { seg: 8, cast: false, noMerge: true });
  }
  // glowing vent ports on the four shell faces
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const px = dx * (vatR + 0.33), pz = dz * (vatR + 0.33);
    box(g, dx ? 0.08 : 0.82, 0.26, dx ? 0.82 : 0.08, moltenMat, px, 1.3, pz, { cast: false, receive: false, noMerge: true });
    box(g, dx ? 0.1 : 0.92, 0.07, dx ? 0.92 : 0.1, MAT.foundryTrim, px, 1.46, pz, { cast: false });
    box(g, dx ? 0.1 : 0.92, 0.07, dx ? 0.92 : 0.1, MAT.foundryTrim, px, 1.14, pz, { cast: false });
  }
  // graphite exhaust stack
  const hoodBase = topY + 0.6;
  cyl(g, vatR * 0.36, vatR * 0.52, 1.15, MAT.foundryFrame, 0, topY + 0.55, 0, { seg: 18 });
  const stackH = Math.max(0.6, H - hoodBase);
  cyl(g, vatR * 0.25, vatR * 0.32, stackH, MAT.metalDark, 0, hoodBase + stackH / 2, 0, { seg: 16 });
  for (let k = 0; k < 3; k++) {
    const by = hoodBase + 0.35 + k * (stackH - 0.6) / 2.5;
    const band = new THREE.Mesh(new THREE.TorusGeometry(vatR * 0.31, 0.055, 8, 20), MAT.foundryTrim);
    band.rotation.x = PI / 2; band.position.y = by; g.add(band);
  }
  const stackTop = hoodBase + stackH;
  cyl(g, vatR * 0.32, vatR * 0.3, 0.16, MAT.foundryTrim, 0, stackTop + 0.04, 0, { seg: 18 });
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const emberGlow = new THREE.Mesh(new THREE.CircleGeometry(vatR * 0.24, 20), emberMat);
  emberGlow.rotation.x = PI / 2; emberGlow.position.set(0, stackTop - 0.06, 0); g.add(emberGlow);
  // service pipes & valves
  for (const [dx, dz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const px = dx * (vatR + 0.52), pz = dz * (vatR + 0.52);
    cyl(g, 0.1, 0.1, 1.5, MAT.pipe, px, 2.35, pz, { seg: 10 });
    const elbow = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.095, 8, 14, PI / 2), MAT.pipe);
    elbow.position.set(px - dx * 0.2, 3.16, pz - dz * 0.2); elbow.rotation.y = Math.atan2(dx, dz); g.add(elbow);
  }
  for (const [vx, vz, ry] of [[vatR + 0.36, 0, 0], [-(vatR + 0.36), 0, 0], [0, vatR + 0.36, 0], [0, -(vatR + 0.36), 0]]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 20), MAT.redPaint);
    wheel.position.set(vx, 2.15, vz); wheel.rotation.y = ry + PI / 2; g.add(wheel);
    box(g, 0.045, 0.42, 0.045, MAT.redPaint, vx, 2.15, vz, { cast: false });
  }
  // warm floor pool
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: 0xff7a30, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(rw * 2.15, rw * 2.15), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.044; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    moltenMat.emissiveIntensity = 3.25 + Math.sin(t * 3.7) * 0.55 + Math.sin(t * 9.1 + 1.3) * 0.25;
    emberMat.opacity = 0.58 + Math.sin(t * 2.3) * 0.22;
    poolMat.opacity = 0.28 + Math.sin(t * 1.9) * 0.06;
  });
}

function buildConveyor(g, f, ctx) {
  const alongZ = f.d > f.w;
  const L = Math.max(f.w, f.d), D = Math.min(f.w, f.d), beltY = 0.82;
  const put = (a, y, off, lenA, h, th, mat, opt = {}) => (alongZ ? box(g, th, h, lenA, mat, off, y, a, opt) : box(g, lenA, h, th, mat, a, y, off, opt));
  const nLegs = Math.max(2, Math.round(L / 2.2) + 1);
  for (let i = 0; i < nLegs; i++) {
    const a = -L / 2 + 0.22 + (L - 0.44) * i / (nLegs - 1);
    for (const s of [-1, 1]) put(a, beltY / 2 - 0.04, s * (D / 2 - 0.15), 0.09, beltY - 0.08, 0.09, MAT.foundryFrame);
    put(a, 0.14, 0, 0.07, 0.07, D - 0.14, MAT.foundryFrame, { cast: false });
  }
  for (const s of [-1, 1]) {
    put(0, beltY + 0.03, s * (D / 2 - 0.075), L, 0.22, 0.1, MAT.metalMid);
    put(0, beltY - 0.07, s * (D / 2 - 0.08), L, 0.065, 0.035, MAT.yellowPaint, { cast: false });
  }
  put(0, beltY, 0, L - 0.12, 0.06, D - 0.28, MAT.rubber);
  const nR = Math.max(3, Math.round(L / 0.62));
  for (let i = 0; i < nR; i++) {
    const a = -L / 2 + 0.3 + (L - 0.6) * i / (nR - 1);
    if (alongZ) cyl(g, 0.075, 0.075, D - 0.26, MAT.metalLight, 0, beltY + 0.055, a, { rx: PI / 2, seg: 10, cast: false });
    else cyl(g, 0.075, 0.075, D - 0.26, MAT.metalLight, a, beltY + 0.055, 0, { rz: PI / 2, seg: 10, cast: false });
  }
  // blinking control pillar at one end (inside footprint)
  const endA = alongZ ? D / 2 - 0.15 : -L / 2 + 0.22;
  const endOff = alongZ ? L / 2 - 0.22 : D / 2 - 0.15;
  box(g, 0.2, 0.6, 0.32, MAT.foundryFrame, alongZ ? endA : endOff, 1.12, alongZ ? endOff : endA, { cast: false });
  box(g, 0.24, 0.06, 0.36, MAT.foundryTrim, alongZ ? endA : endOff, 1.45, alongZ ? endOff : endA, { cast: false });
  const blinky = [MAT.glowGreen, MAT.glowAmber, MAT.glowRed];
  for (let i = 0; i < 3; i++) box(g, 0.07, 0.07, 0.03, blinky[i], (alongZ ? endA : endOff - 0.1 + i * 0.1), 1.25, (alongZ ? endOff - 0.1 + i * 0.1 : endA) + (alongZ ? 0.17 : 0), { cast: false, receive: false });
  // moving crates / parts on the belt
  const items = [];
  const count = Math.max(2, Math.min(4, Math.round(L / 1.9)));
  for (let i = 0; i < count; i++) {
    const lg = new THREE.Group();
    const kind = i % 3;
    if (kind === 0) crate(lg, 0.52, 0.4, 0.46, 0, 0.2, 0, MAT.woodLight, MAT.woodDark);
    else if (kind === 1) {
      rbox(lg, 0.6, 0.32, 0.46, 0.04, MAT.metalMid, 0, 0.17, 0);
      box(lg, 0.42, 0.055, 0.34, MAT.yellowPaint, 0, 0.35, 0);
      box(lg, 0.16, 0.045, 0.2, MAT.blackMetal, -0.12, 0.385, 0, { cast: false });
      box(lg, 0.16, 0.045, 0.2, MAT.blackMetal, 0.12, 0.385, 0, { cast: false });
    } else {
      rbox(lg, 0.48, 0.34, 0.44, 0.04, MAT.foundryFrame, 0, 0.18, 0);
      box(lg, 0.5, 0.07, 0.12, MAT.redPaint, 0, 0.37, -0.08, { cast: false });
      box(lg, 0.5, 0.07, 0.12, MAT.redPaint, 0, 0.37, 0.08, { cast: false });
    }
    compactGroup(lg);
    g.add(lg); items.push(lg);
  }
  ctx.anim.push((t) => {
    const span = Math.max(0.5, L - 1.5);
    for (let i = 0; i < items.length; i++) {
      const p = -span / 2 + ((t * 0.32 + (i * span) / items.length) % span);
      const side = (i % 2 ? 0.06 : -0.06);
      if (alongZ) items[i].position.set(side, beltY + 0.05, p);
      else items[i].position.set(p, beltY + 0.05, side);
    }
  });
}

function buildFountain(g, f, ctx) {
  const w = f.w || 3.6, d = f.d || 3.6, R = Math.min(w, d) * 0.44;
  cyl(g, R + 0.16, R + 0.22, 0.18, MAT.atriumStone, 0, 0.09, 0, { seg: 28 });
  cyl(g, R, R + 0.05, 0.46, MAT.atriumStone, 0, 0.4, 0, { seg: 28 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.1, 10, 36), MAT.goldTrim);
  rim.rotation.x = PI / 2; rim.position.y = 0.64; g.add(rim);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0c4a56, emissive: 0x2fe8d0, emissiveIntensity: 0.9, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.82, depthWrite: false });
  ctx.special.add(waterMat);
  cyl(g, R - 0.15, R - 0.15, 0.04, waterMat, 0, 0.645, 0, { seg: 28, noMerge: true, cast: false });
  const ringGlowMat = new THREE.MeshBasicMaterial({ color: 0x8ffff0, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const ringGlow = new THREE.Mesh(new THREE.RingGeometry(R * 0.72, R * 0.8, 36), ringGlowMat);
  ringGlow.rotation.x = -PI / 2; ringGlow.position.y = 0.675; g.add(ringGlow);
  cyl(g, R * 0.2, R * 0.3, 0.7, MAT.atriumStone, 0, 0.98, 0, { seg: 18 });
  cyl(g, R * 0.46, R * 0.26, 0.16, MAT.atriumStone, 0, 1.36, 0, { seg: 24 });
  const bowlRim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.46, 0.055, 8, 28), MAT.goldTrim);
  bowlRim.rotation.x = PI / 2; bowlRim.position.y = 1.44; g.add(bowlRim);
  cyl(g, R * 0.42, R * 0.42, 0.04, waterMat, 0, 1.43, 0, { seg: 24, noMerge: true, cast: false });
  cyl(g, R * 0.1, R * 0.14, 0.5, MAT.goldTrim, 0, 1.72, 0, { seg: 14 });
  const jetMat = new THREE.MeshStandardMaterial({ color: 0x0d3640, emissive: 0x72fff0, emissiveIntensity: 2.4, roughness: 0.2, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false });
  ctx.special.add(jetMat);
  cyl(g, R * 0.025, R * 0.07, 0.95, jetMat, 0, 2.42, 0, { seg: 10, noMerge: true, cast: false });
  const jets = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    const arc = new THREE.Mesh(new THREE.TorusGeometry(R * 0.42, 0.028, 6, 18, PI * 0.62), jetMat);
    arc.position.set(Math.cos(a) * R * 0.38, 1.16, Math.sin(a) * R * 0.38);
    arc.rotation.y = -a + PI / 2;
    arc.userData.noMerge = true; g.add(arc); jets.push(arc);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 1.55 + 0.3, rr = R * (0.5 + (i % 3) * 0.1);
    sph(g, 0.075, i % 2 ? MAT.glowTeal : MAT.glowMagenta, Math.cos(a) * rr, 0.72, Math.sin(a) * rr, { seg: 10, cast: false });
  }
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: 0x4fffe0, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.75, w * 1.75), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.046; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    waterMat.emissiveIntensity = 0.8 + Math.sin(t * 1.8) * 0.2;
    jetMat.opacity = 0.6 + Math.sin(t * 6.3) * 0.12;
    jetMat.emissiveIntensity = 2.2 + Math.sin(t * 4.7) * 0.4;
    ringGlow.rotation.z = t * 0.2;
    ringGlowMat.opacity = 0.3 + Math.sin(t * 2.2) * 0.12;
    poolMat.opacity = 0.24 + Math.sin(t * 1.5) * 0.05;
    for (let i = 0; i < jets.length; i++) jets[i].rotation.z = Math.sin(t * 2.4 + i) * 0.12;
  });
}

function buildDisplayCase(g, f, ctx) {
  const w = f.w || 1.6, d = f.d || 1.05;
  rbox(g, w * 0.86, 0.72, d * 0.86, 0.04, MAT.atriumStone, 0, 0.43, 0);
  rbox(g, w, 0.12, d, 0.03, MAT.atriumStone, 0, 0.82, 0);
  rbox(g, w * 0.9, 0.08, d * 0.9, 0.02, MAT.metalDark, 0, 0.08, 0);
  box(g, w * 0.58, 0.28, 0.04, MAT.goldTrim, 0, 0.46, d * 0.43 + 0.012, { cast: false });
  rbox(g, w * 0.95, 0.06, d * 0.95, 0.02, MAT.goldTrim, 0, 0.91, 0);
  const caseY = 0.94, caseH = 1.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(g, 0.045, caseH, 0.045, MAT.goldTrim, sx * (w * 0.42 - 0.03), caseY + caseH / 2, sz * (d * 0.42 - 0.03));
  }
  rbox(g, w * 0.88, 0.05, d * 0.88, 0.02, MAT.atriumStone, 0, caseY + caseH + 0.03, 0);
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xc8f2f0, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, caseH - 0.06), glassMat);
  front.position.set(0, caseY + caseH / 2, d * 0.42); g.add(front);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(d * 0.8, caseH - 0.06), glassMat);
  side.rotation.y = PI / 2; side.position.set(w * 0.42, caseY + caseH / 2, 0); g.add(side);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, caseH - 0.06), glassMat);
  back.rotation.y = PI; back.position.set(0, caseY + caseH / 2, -d * 0.42); g.add(back);
  const side2 = new THREE.Mesh(new THREE.PlaneGeometry(d * 0.8, caseH - 0.06), glassMat);
  side2.rotation.y = -PI / 2; side2.position.set(-w * 0.42, caseY + caseH / 2, 0); g.add(side2);
  const accent = (f.room && /gallery/i.test(f.room)) ? 0xffd27a : (B.theme === 'foundry' ? 0xff7a35 : 0x5fffe0);
  const artMat = new THREE.MeshStandardMaterial({ color: 0x14100a, emissive: accent, emissiveIntensity: 2.6, roughness: 0.25, metalness: 0.3, toneMapped: false });
  ctx.special.add(artMat);
  const art = new THREE.Group();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(Math.min(w, d) * 0.17, 1), artMat);
  core.position.y = 1.47; art.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, d) * 0.25, 0.022, 8, 28), MAT.goldTrim);
  ring.position.y = 1.47; ring.rotation.x = PI / 2.3; art.add(ring);
  compactGroup(art, new Set([artMat])); g.add(art);
  box(g, w * 0.6, 0.03, 0.12, artMat, 0, caseY + 0.05, 0, { cast: false, receive: false, noMerge: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, d * 2), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.044; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    art.rotation.y = t * 0.5;
    core.position.y = 1.47 + Math.sin(t * 1.7 + f.x) * 0.05;
    ring.rotation.z = t * 0.3;
    artMat.emissiveIntensity = 2.3 + Math.sin(t * 2.6 + f.z) * 0.5;
  });
}

function buildTelescope(g, f, ctx) {
  const w = f.w || 1.1;
  cyl(g, w * 0.36, w * 0.42, 0.16, MAT.atriumStone, 0, 0.08, 0, { seg: 20 });
  cyl(g, w * 0.09, w * 0.16, 0.95, MAT.goldTrim, 0, 0.62, 0, { seg: 14 });
  cyl(g, w * 0.24, w * 0.3, 0.1, MAT.atriumStone, 0, 1.14, 0, { seg: 18 });
  const pivot = new THREE.Group(); pivot.position.y = 1.2; g.add(pivot);
  for (const sx of [-1, 1]) box(pivot, 0.08, 0.55, 0.12, MAT.goldTrim, sx * 0.34, 0.2, 0);
  box(pivot, 0.78, 0.08, 0.16, MAT.atriumStone, 0, 0.48, 0);
  const tube = new THREE.Group(); tube.position.set(0, 0.62, 0); tube.rotation.x = -0.55; tube.rotation.y = 0.2; pivot.add(tube);
  cyl(tube, 0.16, 0.21, 1.5, MAT.atriumStone, 0, 0, 0, { rx: PI / 2, seg: 20 });
  for (const z of [-0.55, 0, 0.58]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.035, 8, 24), MAT.goldTrim);
    band.position.z = z; tube.add(band);
  }
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x0c2c3c, emissive: 0x5fe8ff, emissiveIntensity: 1.6, roughness: 0.1, metalness: 0.2, toneMapped: false });
  ctx.special.add(lensMat);
  cyl(tube, 0.17, 0.17, 0.06, MAT.blackMetal, 0, 0, 0.78, { rx: PI / 2, seg: 20 });
  cyl(tube, 0.13, 0.13, 0.025, lensMat, 0, 0, 0.815, { rx: PI / 2, seg: 20, noMerge: true, cast: false });
  cyl(tube, 0.06, 0.075, 0.22, MAT.goldTrim, 0, 0, -0.84, { rx: PI / 2, seg: 14 });
  cyl(tube, 0.045, 0.045, 0.03, lensMat, 0, 0, -0.96, { rx: PI / 2, seg: 12, noMerge: true, cast: false });
  cyl(tube, 0.038, 0.045, 0.56, MAT.goldTrim, 0.22, 0.2, -0.08, { rx: PI / 2, seg: 12 });
  cyl(tube, 0.032, 0.032, 0.02, lensMat, 0.22, 0.2, 0.205, { rx: PI / 2, seg: 10, noMerge: true, cast: false });
  for (const sx of [-1, 1]) box(tube, 0.03, 0.14, 0.05, MAT.goldTrim, 0.22 - sx * 0.0 + sx * 0.09, 0.15, -0.05, { cast: false });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: 0x62e8ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.2, w * 2.2), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.043; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    pivot.rotation.y = Math.sin(t * 0.16 + f.x) * 0.55;
    lensMat.emissiveIntensity = 1.5 + Math.sin(t * 2.1 + f.x) * 0.3;
  });
}

function buildReactor(g, f, ctx) {
  const w = Math.max(f.w || 3, f.d || 3), R = w * 0.4;
  const acc = accentHex(B.cfg && B.cfg.accent, 0x34d8ff);
  const alt = accentHex(B.cfg && B.cfg.hatchLine, 0x9be8ff);
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x0b1016, emissive: acc, emissiveIntensity: 2.7, roughness: 0.24, metalness: 0.25, toneMapped: false });
  const glow2 = new THREE.MeshStandardMaterial({ color: 0x11101a, emissive: alt, emissiveIntensity: 2.1, roughness: 0.3, metalness: 0.2, toneMapped: false });
  ctx.special.add(glowMat); ctx.special.add(glow2);
  cyl(g, R * 1.16, R * 1.26, 0.34, MAT.metalDark, 0, 0.17, 0, { seg: 26 });
  cyl(g, R * 1.0, R * 1.08, 0.22, MAT.metalMid, 0, 0.45, 0, { seg: 26 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    cyl(g, 0.065, 0.085, 1.5, MAT.steel, Math.cos(a) * R * 0.72, 1.24, Math.sin(a) * R * 0.72, { seg: 10 });
    cyl(g, 0.11, 0.11, 0.08, MAT.metalDark, Math.cos(a) * R * 0.72, 1.98, Math.sin(a) * R * 0.72, { seg: 10 });
  }
  addMesh(g, new THREE.TorusGeometry(R * 0.7, 0.065, 10, 32), MAT.metalLight, 0, 1.12, 0, { rx: PI / 2 });
  addMesh(g, new THREE.TorusGeometry(R * 0.52, 0.055, 10, 28), glow2, 0, 1.56, 0, { rx: PI / 2, noMerge: true });
  addMesh(g, new THREE.TorusGeometry(R * 0.34, 0.045, 8, 24), glow2, 0, 1.34, 0, { rx: PI / 2, rz: 0.35, noMerge: true });
  sph(g, R * 0.34, glowMat, 0, 1.36, 0, { seg: 20, noMerge: true });
  cyl(g, R * 0.5, R * 0.72, 0.28, MAT.metalDark, 0, 2.06, 0, { seg: 20 });
  cyl(g, 0.045, 0.055, 0.52, MAT.metalMid, 0, 2.44, 0, { seg: 8 });
  sph(g, 0.085, glow2, 0, 2.74, 0, { seg: 10, noMerge: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: acc, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.7, w * 1.7), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.045; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    glowMat.emissiveIntensity = 2.5 + Math.sin(t * 2.2 + f.x) * 0.5;
    glow2.emissiveIntensity = 1.9 + Math.sin(t * 1.7 + f.z) * 0.45;
    poolMat.opacity = 0.2 + Math.sin(t * 1.5 + f.x) * 0.06;
  });
}

function buildObelisk(g, f, ctx) {
  const w = Math.min(f.w || 2, f.d || 2);
  const acc = accentHex(B.cfg && B.cfg.accent, 0x9e7bff);
  const stone = B.theme === 'foundry' ? MAT.metalDark : MAT.atriumStone;
  const stone2 = B.theme === 'foundry' ? MAT.metalMid : MAT.atriumStone;
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x0b0b12, emissive: acc, emissiveIntensity: 2.5, roughness: 0.28, metalness: 0.15, toneMapped: false });
  ctx.special.add(glowMat);
  rbox(g, w * 0.96, 0.26, w * 0.96, 0.05, stone, 0, 0.14, 0);
  rbox(g, w * 0.78, 0.2, w * 0.78, 0.04, stone2, 0, 0.37, 0);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.19, w * 0.33, 2.85, 4), stone);
  shaft.rotation.y = PI / 4; shaft.position.y = 1.9; shaft.castShadow = true; shaft.receiveShadow = true; g.add(shaft);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    const b1 = new THREE.Mesh(GEO.box(w * 0.26, 0.075, 0.035), glowMat);
    b1.position.set(Math.sin(a) * w * 0.235, 2.35, Math.cos(a) * w * 0.235); b1.rotation.y = a; g.add(b1);
    const b2 = new THREE.Mesh(GEO.box(w * 0.2, 0.055, 0.035), glowMat);
    b2.position.set(Math.sin(a) * w * 0.3, 1.3, Math.cos(a) * w * 0.3); b2.rotation.y = a; g.add(b2);
  }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(w * 0.23, w * 0.58, 4), glowMat);
  tip.rotation.y = PI / 4; tip.position.y = 3.6; g.add(tip);
  addMesh(g, new THREE.TorusGeometry(w * 0.4, 0.028, 8, 28), MAT.brass, 0, 2.06, 0, { rx: PI / 2 });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: acc, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.4, w * 2.4), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.045; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => {
    glowMat.emissiveIntensity = 2.3 + Math.sin(t * 2.0 + f.x + f.z) * 0.5;
    poolMat.opacity = 0.17 + Math.sin(t * 1.4 + f.z) * 0.05;
  });
}

function buildPillar(g, f, ctx) {
  const w = Math.max(f.w || 1, f.d || 1), R = w * 0.4;
  const acc = accentHex(B.cfg && B.cfg.accent, 0x9e7bff);
  const stone = B.theme === 'foundry' ? MAT.foundryTrim : MAT.atriumStone;
  cyl(g, R * 1.4, R * 1.55, 0.22, MAT.metalDark, 0, 0.11, 0, { seg: 20 });
  cyl(g, R * 1.18, R * 1.32, 0.18, stone, 0, 0.31, 0, { seg: 20 });
  cyl(g, R * 0.86, R * 0.96, 2.2, stone, 0, 1.5, 0, { seg: 20 });
  for (let i = 0; i < 3; i++) addMesh(g, new THREE.TorusGeometry(R * 0.94, 0.028, 8, 22), MAT.brass, 0, 0.76 + i * 0.74, 0, { rx: PI / 2 });
  cyl(g, R * 1.2, R * 1.0, 0.2, MAT.metalDark, 0, 2.7, 0, { seg: 20 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x0d0c14, emissive: acc, emissiveIntensity: 2.5, roughness: 0.3, toneMapped: false });
  ctx.special.add(glowMat);
  sph(g, R * 0.38, glowMat, 0, 2.98, 0, { seg: 14, noMerge: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.lightPool, color: acc, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.6, w * 2.6), poolMat);
  pool.rotation.x = -PI / 2; pool.position.y = 0.045; pool.renderOrder = 1; g.add(pool);
  ctx.anim.push((t) => { glowMat.emissiveIntensity = 2.3 + Math.sin(t * 1.8 + f.x * 0.7) * 0.45; });
}

// ---------------------------------------------------------------------------
// Prop dispatch + environment assembly
// ---------------------------------------------------------------------------
const PROP_BUILDERS = {
  shelf: buildShelf, table: buildTable, cabinet: buildCabinet, crateStack: buildCrateStack,
  rack: buildRack, pallet: buildPallet, crateSingle: buildCrateSingle, sofa: buildSofa,
  coffeeTable: buildCoffeeTable, arcade: buildArcade, tvUnit: buildTvUnit, vending: buildVending,
  counter: buildCounter, fridge: buildFridge, island: buildIsland, prepTable: buildPrepTable,
  bunk: buildBunk, bed: buildBed, wardrobe: buildWardrobe, desk: buildDesk, boiler: buildBoiler,
  generator: buildGenerator, washerRow: buildWasherRow, deskPod: buildDeskPod, filing: buildFiling,
  waterCooler: buildWaterCooler, labBench: buildLabBench, specimenTank: buildSpecimenTank,
  serverRack: buildServerRack, barrel: buildBarrel, planter: buildPlanter, bench: buildBench,
  furnace: buildFurnace, conveyor: buildConveyor, fountain: buildFountain, displayCase: buildDisplayCase, telescope: buildTelescope,
  reactor: buildReactor, obelisk: buildObelisk, pillar: buildPillar,
  // featured-map props
  car: buildCar, truck: buildTruck, trainCar: buildTrainCar, container: buildContainer,
  parkPillar: buildParkPillar, concretePillar: buildConcretePillar, barrier: buildBarrier, cone: buildCone,
  dumpster: buildDumpster, curtain: buildCurtain, forklift: buildForklift, kiosk: buildKiosk,
  booth: buildBooth, payStation: buildPayStation, shutter: buildShutter, trashCan: buildTrashCan,
  palletStack: buildPalletStack, crane: buildCrane, scaffold: buildScaffold, marketStall: buildMarketStall,
  mannequin: buildMannequin,
};

function buildAllFurniture(parent, anim) {
  const ctx = { anim, special: new Set() };
  for (const f of B.furniture) {
    if (f.real) continue; // replaced by a real CC0 glTF prop in featuredEnv
    const fn = PROP_BUILDERS[f.t];
    if (!fn) continue;
    const g = new THREE.Group();
    try {
      fn(g, f, ctx);
      compactGroup(g, ctx.special);
      g.position.set(f.x, 0, f.z);
      g.rotation.y = f.ry || 0;
      parent.add(g);
    } catch (err) {
      console.warn('[env] prop failed:', f.t, f.x, f.z, err);
    }
  }
}

function buildAnnexDust(parent, anim) {
  const S = (B.map && B.map.size) || 56;
  const E = S / 2;
  const count = Math.round(150 * (S / 56) * (S / 56));
  const pos = new Float32Array(count * 3);
  const rr = mulberry32(4242);
  for (let i = 0; i < count; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 20; tries++) {
      x = -E + 3 + rr() * (S - 6); z = -E + 3 + rr() * (S - 6);
      if (Math.abs(x) < 4.2 || Math.abs(z) < 4.2) break;
    }
    pos[i * 3] = x; pos[i * 3 + 1] = 0.5 + rr() * 3.7; pos[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: TX.lightPool, color: 0xffe4bd, size: 0.085, transparent: true, opacity: 0.32,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  parent.add(points);
  anim.push((t) => {
    points.position.y = Math.sin(t * 0.22) * 0.12;
    points.rotation.y = Math.sin(t * 0.045) * 0.04;
    mat.opacity = 0.26 + Math.sin(t * 0.7) * 0.06;
  });
}

function buildFoundryEmbers(parent, anim) {
  const S = (B.map && B.map.size) || 56;
  const k = S / 56;
  const count = Math.round(90 * k * k);
  const pos = new Float32Array(count * 3);
  const data = [];
  const rr = mulberry32(0xF0D0A7);
  for (let i = 0; i < count; i++) {
    const a = rr() * PI * 2;
    const rad = (1.5 + Math.pow(rr(), 0.7) * 14) * k;
    const d = { x: Math.cos(a) * rad, z: Math.sin(a) * rad, y0: rr() * 4.2, sp: 0.25 + rr() * 0.75, ph: rr() * PI * 2, amp: 0.15 + rr() * 0.35 };
    data.push(d);
    pos[i * 3] = d.x; pos[i * 3 + 1] = rr() * 4; pos[i * 3 + 2] = d.z;
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  geo.setAttribute('position', attr);
  const mat = new THREE.PointsMaterial({ map: TX.lightPool, color: 0xff8a3a, size: 0.14, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; parent.add(points);

  // drifting heat haze / steam
  const sCount = Math.round(24 * k * k);
  const spos = new Float32Array(sCount * 3);
  const sdata = [];
  for (let i = 0; i < sCount; i++) {
    const a = rr() * PI * 2, rad = (1 + rr() * 6) * k;
    const d = { x: Math.cos(a) * rad, z: Math.sin(a) * rad, y0: 1.7 + rr() * 2.2, ph: rr() * PI * 2, sp: 0.08 + rr() * 0.12 };
    sdata.push(d);
    spos[i * 3] = d.x; spos[i * 3 + 1] = d.y0; spos[i * 3 + 2] = d.z;
  }
  const sgeo = new THREE.BufferGeometry();
  const sattr = new THREE.BufferAttribute(spos, 3);
  sgeo.setAttribute('position', sattr);
  const smat = new THREE.PointsMaterial({ map: TX.lightPool, color: 0xffc49a, size: 0.85, transparent: true, opacity: 0.055, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
  const spoints = new THREE.Points(sgeo, smat);
  spoints.frustumCulled = false; parent.add(spoints);

  anim.push((t) => {
    for (let i = 0; i < count; i++) {
      const d = data[i];
      pos[i * 3] = d.x + Math.sin(t * 0.7 + d.ph) * d.amp;
      pos[i * 3 + 1] = 0.15 + ((d.y0 + t * d.sp) % 4.3);
      pos[i * 3 + 2] = d.z + Math.cos(t * 0.55 + d.ph) * d.amp;
    }
    attr.needsUpdate = true;
    mat.opacity = 0.45 + Math.sin(t * 1.7) * 0.08;
    for (let i = 0; i < sCount; i++) {
      const d = sdata[i];
      spos[i * 3] = d.x + Math.sin(t * d.sp * 2 + d.ph) * 0.9;
      spos[i * 3 + 1] = 1.4 + ((d.y0 - 1.4 + t * d.sp) % 2.8);
      spos[i * 3 + 2] = d.z + Math.cos(t * d.sp * 1.7 + d.ph) * 0.8;
    }
    sattr.needsUpdate = true;
  });
}

function buildAtriumFireflies(parent, anim) {
  const S = (B.map && B.map.size) || 56;
  const k = S / 56;
  const count = Math.round(110 * k * k);
  const pos = new Float32Array(count * 3);
  const cols = new Float32Array(count * 3);
  const data = [];
  const rr = mulberry32(0xA721A);
  const palette = [new THREE.Color(0x8fffe0), new THREE.Color(0x7fe8ff), new THREE.Color(0xff86e4), new THREE.Color(0xffe29a), new THREE.Color(0xb6ff9a)];
  for (let i = 0; i < count; i++) {
    const d = { x: (-25 + rr() * 50) * k, z: (-25 + rr() * 50) * k, y: 0.35 + rr() * 3.5, ph: rr() * PI * 2, sp: 0.15 + rr() * 0.35, amp: 0.25 + rr() * 0.55 };
    data.push(d);
    pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
    const c = palette[i % palette.length];
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.PointsMaterial({ map: TX.lightPool, vertexColors: true, size: 0.13, transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; parent.add(points);
  const attr = geo.attributes.position;
  anim.push((t) => {
    for (let i = 0; i < count; i++) {
      const d = data[i];
      pos[i * 3] = d.x + Math.sin(t * d.sp + d.ph) * d.amp;
      pos[i * 3 + 1] = 0.35 + ((d.y + t * d.sp * 0.4) % 3.8);
      pos[i * 3 + 2] = d.z + Math.cos(t * d.sp * 0.8 + d.ph) * d.amp;
    }
    attr.needsUpdate = true;
    mat.opacity = 0.56 + Math.sin(t * 1.1) * 0.12;
  });
}

function buildDust(parent, anim) {
  if (B.theme === 'foundry') return buildFoundryEmbers(parent, anim);
  if (B.theme === 'atrium') return buildAtriumFireflies(parent, anim);
  return buildAnnexDust(parent, anim);
}

function setupSun(sun) {
  // GMOD LOOK: outdoor suns (featured construct) get a real directional shadow so the sun
  // stops at walls instead of lighting/glinting the floor behind them. Indoor fill lights
  // stay unshadowed. The shadow map is baked once per map build (renderer.shadowMap.autoUpdate = false).
  sun.target.position.set(0, 0, 0);
  configureSunShadow(sun, 46, { mapSize: 2048, far: 170, normalBias: 0.045 });
  return sun;
}

function accentHex(value, fallback) {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim())) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

function addThemeLights(scene, map, theme, lights) {
  const add = (l) => { scene.add(l); lights.push(l); return l; };
  const style = themeStyleOf(theme);
  const cfg = THEMES[theme] || THEMES.annex;
  const accent = accentHex(cfg.accent, 0xffb070);
  const hatch = accentHex(cfg.hatchLine, 0xffd9a0);
  // GMOD LOOK: flat ambient fill (like Source lightmaps) carries roofed rooms; the solid
  // roof now blocks the sun, so annex/foundry fill is raised to keep them readable and the
  // local point lights below make the pools. The atrium skylight still lets the sun in.
  add(new THREE.HemisphereLight(
    style === 'foundry' ? 0xffc08a : style === 'atrium' ? 0xb4dcff : 0xdce4ff,
    style === 'foundry' ? 0x2e231d : style === 'atrium' ? 0x26364f : 0x3a2e26,
    style === 'foundry' ? 1.82 : style === 'atrium' ? 1.42 : 1.9,
  ));
  add(new THREE.AmbientLight(style === 'foundry' ? 0x7a5a44 : style === 'atrium' ? 0x7386c4 : 0xffead8, style === 'foundry' ? 0.52 : style === 'atrium' ? 0.42 : 0.5));
  const sun = add(new THREE.DirectionalLight(style === 'foundry' ? 0xffc898 : style === 'atrium' ? 0xd0e2ff : 0xfff2e2, theme === 'annex' ? 1.65 : style === 'foundry' ? 1.5 : 1.45));
  if (style === 'foundry') sun.position.set(16, 26, 12);
  else if (style === 'atrium') sun.position.set(-14, 26, -10);
  else sun.position.set(16, 28, 11);
  // Real sun shadow: roofs/walls stop the light. Baked once per build (static shadow map).
  const sunHalf = Math.max(34, ((map && map.size) || 56) / 2 + 6);
  configureSunShadow(sun, sunHalf, { mapSize: 2048, far: sunHalf * 3 + 90, normalBias: 0.05 });
  add(sun.target);

  let accents;
  // Fewer point lights (max 5, big radius) keep the per-pixel light cost low while the brighter
  // hemisphere/ambient/sun fill does the heavy lifting.
  if (theme === 'annex' && !(map && map.proceduralPOI)) {
    accents = [
      [0, 3.9, 0, 0xffe0b0, 34, 17],          // hub chandelier
      [21.0, 2.4, 23.5, 0x48ffb8, 38, 17],    // lab specimen glow
      [9.5, 2.8, 19.0, 0xffc890, 30, 17],     // office / lounge warm fill
      [-19.0, 2.4, 21.5, 0xff9a52, 32, 17],   // utility boiler glow
    ];
  } else {
    const sorted = [...(B ? B.rooms : (map.rooms || []))].sort((a, b) => ((b.x2 - b.x1) * (b.z2 - b.z1)) - ((a.x2 - a.x1) * (a.z2 - a.z1)));
    const maxRooms = Math.min(4, sorted.length);
    accents = [];
    for (let i = 0; i < maxRooms; i++) {
      const r = sorted[i];
      const w = r.x2 - r.x1, d = r.z2 - r.z1, area = Math.max(1, w * d);
      let col = accentHex(r.accent || r.color, accent);
      if (r.id === 'promenade' && theme === 'atrium') col = '#3ff5d0';
      let hex = col;
      if (typeof col === 'string') { try { hex = new THREE.Color(col).getHex(); } catch { hex = accent; } }
      const intensity = (style === 'foundry' ? Math.max(20, Math.min(42, 17 + area * 0.11)) : Math.max(18, Math.min(38, 15 + area * 0.095)));
      const dist = Math.max(15, Math.min(30, Math.sqrt(area) * 1.45 + 5.5));
      accents.push([(r.x1 + r.x2) / 2, 2.9, (r.z1 + r.z2) / 2, hex, intensity, dist]);
    }
    // signature center light in the theme's own accent colours
    accents.unshift([0, 3.4, 0, style === 'foundry' ? hatch : accent, style === 'foundry' ? 36 : 32, Math.max(22, ((B && B.map && B.map.size) || 56) * 0.45)]);
    if (accents.length > 5) accents.length = 5;
  }
  for (const [x, y, z, color, intensity, dist] of accents) {
    const pl = add(new THREE.PointLight(color, intensity, dist, 1.9));
    pl.position.set(x, y, z);
  }
}

// Featured-map builder bridge (bespoke scenes + props live in featuredEnv.js / featuredProps.js).
let _FE = null;
function FE() {
  if (!_FE) {
    _FE = initFeatured({
      THREE, box, rbox, cyl, sph, plane, addMesh, compactGroup, canvasTex, speckle, cloudStains, mulberry32,
      makeSignTexture, setupSun, accentHex, mergeGeometries, rnd, rint,
      getState: () => ({ B, MAT, TX }),
    });
  }
  return _FE;
}
function buildFeaturedScene(parent, anim, scene) { return FE().buildFeaturedScene(parent, anim, scene); }
function addFeaturedLights(scene, lights) { return FE().addFeaturedLights(scene, lights); }
function buildCar(g, f, c) { return FE().props.car(g, f, c); }
function buildTruck(g, f, c) { return FE().props.truck(g, f, c); }
function buildTrainCar(g, f, c) { return FE().props.trainCar(g, f, c); }
function buildContainer(g, f, c) { return FE().props.container(g, f, c); }
function buildParkPillar(g, f, c) { return FE().props.parkPillar(g, f, c); }
function buildConcretePillar(g, f, c) { return FE().props.concretePillar(g, f, c); }
function buildBarrier(g, f, c) { return FE().props.barrier(g, f, c); }
function buildCone(g, f, c) { return FE().props.cone(g, f, c); }
function buildDumpster(g, f, c) { return FE().props.dumpster(g, f, c); }
function buildCurtain(g, f, c) { return FE().props.curtain(g, f, c); }
function buildForklift(g, f, c) { return FE().props.forklift(g, f, c); }
function buildKiosk(g, f, c) { return FE().props.kiosk(g, f, c); }
function buildBooth(g, f, c) { return FE().props.booth(g, f, c); }
function buildPayStation(g, f, c) { return FE().props.payStation(g, f, c); }
function buildShutter(g, f, c) { return FE().props.shutter(g, f, c); }
function buildTrashCan(g, f, c) { return FE().props.trashCan(g, f, c); }
function buildPalletStack(g, f, c) { return FE().props.palletStack(g, f, c); }
function buildCrane(g, f, c) { return FE().props.crane(g, f, c); }
function buildScaffold(g, f, c) { return FE().props.scaffold(g, f, c); }
function buildMarketStall(g, f, c) { return FE().props.marketStall(g, f, c); }
function buildMannequin(g, f, c) { return FE().props.mannequin(g, f, c); }

export function buildEnvironment(scene, map = getActiveMap()) {
  initAssets();
  if (!map || !Array.isArray(map.rooms)) map = getActiveMap();
  const theme = resolveTheme(map);
  const cfg = THEMES[theme];
  const palette = getPalette(map, theme);
  rng = mulberry32(mapSeed(map, theme));

  const prevB = B;
  const style = themeStyleOf(theme);
  const paletteForStyle = palette;
  const ctxB = {
    map, theme: style, key: theme, cfg, exactAnnex: theme === 'annex', palette: paletteForStyle,
    rooms: map.rooms || [], corridor: map.corridor || [],
    wallPieces: map.wallPieces || [], doorFrames: map.doorFrames || [],
    furniture: map.furniture || [], lockers: map.lockers || [],
    anim: [], lights: [],
  };
  B = ctxB;
  const anim = ctxB.anim;
  if (theme === 'annex') {
    scene.background = new THREE.Color(0x06080c);
    scene.fog = new THREE.Fog(0x06080c, 32, 72);
  } else {
    const bg = palette.bgBottom.clone().lerp(palette.bgTop, 0.3);
    scene.background = bg;
    if (scene.fog) { scene.fog.color.copy(bg); if ('near' in scene.fog) { scene.fog.near = cfg.fogNear; scene.fog.far = cfg.fogFar; } }
    else scene.fog = new THREE.Fog(bg, cfg.fogNear, cfg.fogFar);
    // Enlarged procedural arenas (84 m) need a deeper fog range so far rooms stay readable.
    if (!cfg.featured && map.size > 60 && scene.fog) { scene.fog.near = map.size * 0.48; scene.fog.far = map.size * 1.25; }
  }

  const root = new THREE.Group();
  root.name = 'environment';
  scene.add(root);
  const lockerState = { lockers: {} };

  try {
    if (cfg.featured === 'bigcity') {
      // BIG CITY: open downtown grid built by src/bigCity.js; shared signs/lockers/props are added after.
      buildBigCity(root, anim, scene, map, ctxB.lights);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
    } else if (cfg.featured === 'gmconstruct') {
      // GM_CONSTRUCT: imported gm_construct model built by src/gmConstruct.js.
      buildGmConstruct(root, anim, scene, map, ctxB.lights);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
    } else if (cfg.featured === 'gmflatgrass') {
      // GM FLATGRASS: imported gm_flatgrass model built by src/gmFlatgrass.js.
      buildGmFlatgrass(root, anim, scene, map, ctxB.lights);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
    } else if (cfg.featured === 'gmmallparking') {
      // GM MALLPARKING: imported gm_mallparking model built by src/mallParking.js.
      buildMallParking(root, anim, scene, map, ctxB.lights);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
    } else if (OPEN_FEATURED.has(cfg.featured)) {
      // Big open-space arenas (MUNCI WOODS forest, GREAT PLAINS, SALT FLATS).
      buildOpenMap(root, anim, scene, map, ctxB.lights);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
    } else if (cfg.featured) {
      // Featured maps use a bespoke scene builder: custom floors, walls, ceilings, decor and lights.
      buildFeaturedScene(root, anim, scene);
      buildThemedSigns(root);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
      buildDust(root, anim);
      addFeaturedLights(scene, ctxB.lights, palette);
    } else {
      buildFloors(root);
      buildWalls(root);
      buildCeiling(root);
      buildRugs(root);
      buildSigns(root);
      buildFixtures(root, anim);
      buildLockers(root, lockerState);
      buildAllFurniture(root, anim);
      buildDust(root, anim);
      addThemeLights(scene, map, theme, ctxB.lights);
    }
  } finally {
    B = prevB;
  }

  // ---- GMOD LOOK: Source-style shading + renderer pipeline for EVERY map ----
  // Runs after the map builder (generic, featured or imported) so every material in the
  // environment is converted: matte diffuse surfaces, weak specular, no studio chrome,
  // linear LDR tone mapping, static shadow bake.
  try {
    installGmodShading();
    // Restore the shared studio probe first: GM CONSTRUCT swaps scene.environment for its sky
    // PMREM, and that probe must not leak into the next arena's reflections/fill.
    const aotlNow = (typeof window !== 'undefined') ? window.__AOTL : null;
    if (aotlNow && aotlNow.baseEnv) scene.environment = aotlNow.baseEnv;
    const r = aotlNow ? aotlNow.renderer : null;
    applyGmodRenderer(r, scene);
    ctxB.gmod = gmodScene(root, scene);
    // A builder can override the global IBL strength (interior maps like the MP garage
    // want the studio probe almost off so fixture pools shape the scene).
    if (typeof root.userData.envIntensity === 'number') scene.environmentIntensity = root.userData.envIntensity;
  } catch (err) {
    console.warn('[gmodLook] pipeline failed', err);
  }

  let disposed = false;

  function setLockerOccupied(id, occupied) {
    const l = lockerState.lockers[id];
    if (!l) return;
    const on = !!occupied;
    if (l.occupied === on) return;
    l.occupied = on;
    l.target = on ? -0.62 : 0;
    const col = on ? 0x57ff8a : 0xff3b2a;
    l.ledMat.color.setHex(col);
    l.ledHaloMat.color.setHex(col);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const l of ctxB.lights) {
      scene.remove(l);
      if (l.isLight && typeof l.dispose === 'function') { try { l.dispose(); } catch { /* ignore */ } }
      if (l.shadow) {
        if (l.shadow.map && typeof l.shadow.map.dispose === 'function') { try { l.shadow.map.dispose(); } catch { /* ignore */ } }
        if (typeof l.shadow.dispose === 'function') { try { l.shadow.dispose(); } catch { /* ignore */ } }
      }
    }
    ctxB.lights.length = 0;
    scene.remove(root);

    const sharedMats = new Set(Object.values(MAT));
    const sharedGeos = new Set(_cachedGeo.values());
    const sharedTex = new Set(Object.values(TX));
    const mats = new Set(), geos = new Set(), texs = new Set();
    if (ctxB.fextra) for (const t of ctxB.fextra) texs.add(t);
    root.traverse((o) => {
      if (o.userData && o.userData.phShared) return; // preloaded Poly Haven templates are reused
      if (o.geometry && !sharedGeos.has(o.geometry)) geos.add(o.geometry);
      const list = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of list) if (m && !sharedMats.has(m) && !(m.userData && m.userData.phShared)) mats.add(m);
    });
    for (const m of mats) {
      for (const key of ['map', 'emissiveMap', 'bumpMap', 'normalMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'specularMap']) {
        const t = m[key];
        if (t && !sharedTex.has(t)) texs.add(t);
      }
    }
    for (const t of texs) { try { t.dispose(); } catch { /* ignore */ } }
    for (const m of mats) { try { m.dispose(); } catch { /* ignore */ } }
    for (const g of geos) { try { g.dispose(); } catch { /* ignore */ } }
    _cachedMat.clear(); // texGlowMat entries hold per-build sign textures
    root.clear();
  }

  return {
    ready: true,
    mapId: map.id,
    theme,
    lightPool: TX.lightPool,
    update(dt, time) {
      if (disposed) return;
      for (let i = 0; i < anim.length; i++) anim[i](time, dt);
      for (const key in lockerState.lockers) {
        const l = lockerState.lockers[key];
        l.angle += (l.target - l.angle) * Math.min(1, dt * 9);
        l.pivot.rotation.y = l.angle;
        l.ledHaloMat.opacity = 0.42 + 0.18 * Math.sin(time * 3.2 + Number(key));
      }
    },
    setLockerOccupied,
    dispose,
  };
}
