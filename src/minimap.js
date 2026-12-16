// Square tactical minimap. Static floor plans are cached per map and drawn once;
// entities are then rendered on top. Also renders compact floor-plan previews
// for the start-screen / in-game arena picker.
import { getMap, getActiveMap } from './map.js';

const CANVAS_SIZE = 440;
const MARGIN = 15;
const WORLD_MIN = -28.25;
const WORLD_MAX = 28.25;
const WORLD_SPAN = WORLD_MAX - WORLD_MIN;
const SCALE = (CANVAS_SIZE - MARGIN * 2) / WORLD_SPAN;
// Live world frame for the minimap: standard 56 m arenas use the constants above, larger arenas
// (84 m procedural arenas) rescale it in setWorldFrame() so walls, lockers and dots stay aligned.
const FRAME = { min: WORLD_MIN, span: WORLD_SPAN, scale: SCALE };
function setWorldFrame(map) {
  const size = (map && map.size) || 56;
  FRAME.span = size + 0.5;
  FRAME.min = -(size + 0.5) / 2;
  FRAME.scale = (CANVAS_SIZE - MARGIN * 2) / FRAME.span;
}
const MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';

const DEFAULT_PALETTE = {
  bgTop: '#0c1118',
  bgBottom: '#080b10',
  corridor: '#1b232e',
  corridorLine: 'rgba(255,255,255,0.05)',
  hatchLine: 'rgba(255,255,255,0.022)',
  wall: '#8392a4',
  wallOuter: '#ccd5e0',
  wallHighlight: 'rgba(255,255,255,0.2)',
  label: 'rgba(219,228,240,0.78)',
  locker: 'rgba(130,150,174,0.8)',
};

export function worldToMap(x, z) {
  return [MARGIN + (x - FRAME.min) * FRAME.scale, MARGIN + (z - FRAME.min) * FRAME.scale];
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function hexA(color, a) {
  if (typeof color !== 'string') return `rgba(255,255,255,${a})`;
  const s = color.trim();
  if (s[0] === '#') {
    const h = s.slice(1);
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
    const n = parseInt(full, 16);
    if (Number.isFinite(n)) {
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map((v) => parseFloat(v));
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) {
      return `rgba(${p[0]},${p[1]},${p[2]},${a})`;
    }
  }
  return s;
}

function paletteOf(map) {
  return { ...DEFAULT_PALETTE, ...(map && map.palette ? map.palette : {}) };
}

function resolveMap(mapOrId) {
  let map = null;
  try {
    if (typeof mapOrId === 'string') map = getMap(mapOrId);
    else if (mapOrId && Array.isArray(mapOrId.rooms)) map = mapOrId;
    if (!map) map = getActiveMap();
  } catch { /* fall through */ }
  return map || null;
}

function makeGlowSprite(color, coreR, glowR) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, color);
  grad.addColorStop(0.42, color);
  grad.addColorStop(0.62, hexA(color, 0.36));
  grad.addColorStop(1, hexA(color, 0));
  g.fillStyle = grad;
  g.globalAlpha = 0.85;
  const glow = (glowR / coreR) * 14;
  g.beginPath();
  g.arc(32, 32, Math.min(32, 12 + glow), 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = color;
  g.beginPath();
  g.arc(32, 32, coreR, 0, Math.PI * 2);
  g.fill();
  return c;
}

// ---------------------------------------------------------------------------
// Static floor plan (per-map cache)
// ---------------------------------------------------------------------------
const staticCache = new Map(); // map id -> { map, canvas }

function drawNorthPill(g, map, palette) {
  g.fillStyle = 'rgba(8,11,16,0.86)';
  roundedRectPath(g, CANVAS_SIZE - 46, 11, 35, 25, 8);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = '#f4efe6';
  g.font = `700 15px ${MONO}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.fillText('N', CANVAS_SIZE - 28.5, 20);
  g.beginPath();
  g.moveTo(CANVAS_SIZE - 28.5, 27);
  g.lineTo(CANVAS_SIZE - 32.5, 34);
  g.lineTo(CANVAS_SIZE - 24.5, 34);
  g.closePath();
  g.fillStyle = (map && map.accent) || palette.arrow || '#ff4a2e';
  g.fill();
}

function setFont(g, size, weight = 700, ls = '0px') {
  g.font = `${weight} ${size}px ${MONO}`;
  if ('letterSpacing' in g) g.letterSpacing = ls;
}

function measureWidth(g, text, size, weight = 700, ls = '0px') {
  setFont(g, size, weight, ls);
  return g.measureText(text).width;
}

function fitSize(g, text, maxWidth, maxSize, minSize, weight = 700, ls = '0.6px') {
  let size = maxSize;
  while (size > minSize && measureWidth(g, text, size, weight, ls) > maxWidth) size -= 0.5;
  return Math.max(minSize, size);
}

function drawRoomLabel(g, r, px, palette) {
  const [x, y, w, h] = px;
  if (w < 24 || h < 16) return;
  const name = String(r.name || '').toUpperCase().trim();
  if (!name) return;
  const accent = r.accent || (palette && palette.label) || '#ffffff';
  const maxW = Math.max(18, w - 10);

  // Prefer one line; wrap onto two lines when that allows a noticeably bigger,
  // readable type size (e.g. "COOLANT VAULT" in a 10m corner room).
  let lines = [name];
  let ls = '0.8px';
  let bestSize = fitSize(g, name, maxW, 16, 7, 700, ls);
  if (name.includes(' ') && bestSize < 12 && h >= 34) {
    const words = name.split(/\s+/);
    let split = null;
    for (let k = 1; k < words.length; k++) {
      const a = words.slice(0, k).join(' ');
      const b = words.slice(k).join(' ');
      const s = Math.min(
        fitSize(g, a, maxW, 13, 7, 700, '0.5px'),
        fitSize(g, b, maxW, 13, 7, 700, '0.5px'),
      );
      if (!split || s > split.size + 0.01) split = { a, b, size: s };
    }
    if (split && split.size > bestSize + 0.6) {
      lines = [split.a, split.b];
      ls = '0.5px';
      bestSize = split.size;
    }
  }

  // Keep the label block vertically comfortable inside short rooms.
  const lineH = bestSize * 1.12;
  const blockMax = bestSize * lines.length + (lines.length - 1) * (lineH - bestSize);
  if (blockMax > h - 8) bestSize = Math.max(6.5, bestSize * ((h - 8) / blockMax));

  const mx = x + w / 2;
  const firstY = y + h / 2 - ((lines.length - 1) * bestSize * 1.08) / 2;
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = palette.label || DEFAULT_PALETTE.label;
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 5;
  for (let i = 0; i < lines.length; i++) {
    setFont(g, bestSize, 700, ls);
    g.fillText(lines[i], mx + 0.6, firstY + i * bestSize * 1.08 + 0.5);
  }
  g.restore();

  // Room tag, tucked into the top-left corner as a subtle chip.
  const tag = String(r.tag || '').trim();
  if (tag && w >= 40 && h >= 26) {
    g.save();
    const tagSize = w < 64 ? 8.5 : 10;
    setFont(g, tagSize, 700, '0.4px');
    const tw = g.measureText(tag).width;
    const tx = x + 5;
    const ty = y + 5;
    g.fillStyle = 'rgba(5,8,12,0.5)';
    roundedRectPath(g, tx - 3, ty - 1, tw + 6, tagSize + 5, 3);
    g.fill();
    g.fillStyle = hexA(accent, 0.78);
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(tag, tx, ty + 0.5);
    g.restore();
  }
}

function drawPreviewLockers(g, map, rect, palette, scale) {
  const lockers = Array.isArray(map.lockers) ? map.lockers : [];
  g.fillStyle = palette.locker || DEFAULT_PALETTE.locker;
  for (const l of lockers) {
    if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.z)) continue;
    const [lx, ly] = rect(l.x, l.z, l.x, l.z);
    const long = Math.max(2.4, 7 * scale);
    const short = Math.max(1.1, 2.5 * scale);
    if (Math.abs(l.f?.[0] || 0) > 0.5) g.fillRect(lx - short / 2, ly - long / 2, short, long);
    else g.fillRect(lx - long / 2, ly - short / 2, long, short);
  }
}

function buildStaticCanvas(map) {
  setWorldFrame(map);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CANVAS_SIZE;
  const g = canvas.getContext('2d');
  const palette = paletteOf(map);
  const rooms = Array.isArray(map.rooms) ? map.rooms : [];
  const corridor = Array.isArray(map.corridor) ? map.corridor : [];
  const walls = Array.isArray(map.wallPieces) ? map.wallPieces : [];
  const lockers = Array.isArray(map.lockers) ? map.lockers : [];

  g.save();
  roundedRectPath(g, 0, 0, CANVAS_SIZE, CANVAS_SIZE, 20);
  g.clip();

  // Base panel.
  const bg = g.createLinearGradient(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  g.fillStyle = bg;
  g.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

  const rect = (x1, z1, x2, z2) => {
    const [ax, ay] = worldToMap(x1, z1);
    const [bx, by] = worldToMap(x2, z2);
    return [ax, ay, bx - ax, by - ay];
  };

  // Corridors + dashed centerlines along elongated strips.
  for (const c of corridor) {
    const [x, y, w, h] = rect(c.x1, c.z1, c.x2, c.z2);
    g.fillStyle = palette.corridor;
    g.fillRect(x, y, w, h);
  }
  if (corridor.length) {
    g.save();
    g.strokeStyle = palette.corridorLine || palette.hatchLine || DEFAULT_PALETTE.corridorLine;
    g.lineWidth = 1;
    g.setLineDash([4, 6]);
    for (const c of corridor) {
      const [x, y, w, h] = rect(c.x1, c.z1, c.x2, c.z2);
      if (w > h * 1.45) {
        const cy = y + h / 2;
        g.beginPath(); g.moveTo(x + 5, cy); g.lineTo(x + w - 5, cy); g.stroke();
      } else if (h > w * 1.45) {
        const cx = x + w / 2;
        g.beginPath(); g.moveTo(cx, y + 5); g.lineTo(cx, y + h - 5); g.stroke();
      }
    }
    g.restore();
  }

  // Rooms: themed fill, faint diagonal hatch, accent roof strip.
  for (const r of rooms) {
    const [x, y, w, h] = rect(r.x1, r.z1, r.x2, r.z2);
    const fill = r.fill || palette.room || '#131a22';
    const accent = r.accent || map.accent || '#ffffff';
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.strokeStyle = palette.hatchLine || DEFAULT_PALETTE.hatchLine;
    g.lineWidth = 1;
    for (let d = -h; d < w + h; d += 13) {
      g.beginPath();
      g.moveTo(x + d, y);
      g.lineTo(x + d - h, y + h);
      g.stroke();
    }
    g.fillStyle = hexA(accent, 0.07);
    g.fillRect(x, y, w, 3);
    g.restore();
  }

  // Room labels and tags.
  for (const r of rooms) {
    const px = rect(r.x1, r.z1, r.x2, r.z2);
    drawRoomLabel(g, r, px, palette);
  }

  // Lockers (small subtle ticks).
  g.fillStyle = palette.locker;
  for (const l of lockers) {
    const [lx, ly] = worldToMap(l.x, l.z);
    const alongX = Math.abs(l.f?.[0] || 0) > 0.5;
    g.save();
    g.translate(lx, ly);
    if (alongX) g.fillRect(-1.6, -4.2, 3.2, 8.4);
    else g.fillRect(-4.2, -1.6, 8.4, 3.2);
    g.restore();
  }

  // Walls: soft drop shadow, crisp solid pieces, hairline highlight.
  const drawWallShape = (piece, dx, dy) => {
    if (piece.axis === 'x') {
      const [x, y, w, h] = rect(piece.from, piece.at - piece.t / 2, piece.to, piece.at + piece.t / 2);
      g.fillRect(x + dx, y + dy, w, h);
    } else {
      const [x, y, w, h] = rect(piece.at - piece.t / 2, piece.from, piece.at + piece.t / 2, piece.to);
      g.fillRect(x + dx, y + dy, w, h);
    }
  };
  g.fillStyle = 'rgba(0,0,0,0.6)';
  for (const p of walls) if (p.solid) drawWallShape(p, 0, 2);
  for (const p of walls) {
    if (!p.solid) continue;
    g.fillStyle = p.outer ? palette.wallOuter : palette.wall;
    drawWallShape(p, 0, 0);
  }
  for (const p of walls) {
    if (!p.solid) continue;
    g.fillStyle = palette.wallHighlight || DEFAULT_PALETTE.wallHighlight;
    if (p.axis === 'x') {
      const [x, y, w] = rect(p.from, p.at - p.t / 2, p.to, p.at + p.t / 2);
      g.fillRect(x, y, w, 1);
    } else {
      const [x, y, , h] = rect(p.at - p.t / 2, p.from, p.at + p.t / 2, p.to);
      g.fillRect(x, y, 1, h);
    }
  }

  drawNorthPill(g, map, palette);
  g.restore();

  // Outer glass border.
  roundedRectPath(g, 0.75, 0.75, CANVAS_SIZE - 1.5, CANVAS_SIZE - 1.5, 20);
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.lineWidth = 1.5;
  g.stroke();
  return canvas;
}

function getStaticCanvas(map) {
  setWorldFrame(map);
  const key = String(map.id || 'map');
  const hit = staticCache.get(key);
  if (hit && hit.map === map) return hit.canvas;
  const entry = { map, canvas: buildStaticCanvas(map) };
  staticCache.set(key, entry);
  return entry.canvas;
}

// ---------------------------------------------------------------------------
// Live minimap
// ---------------------------------------------------------------------------
export function createMinimap(canvas) {
  const ctx = canvas.getContext('2d');
  let activeMap = resolveMap(getActiveMap());
  let fontReady = false;
  let sprites = null;

  const SPRITE_COLORS = {
    pup: '#54c8ff',
    orb: '#ffd34d',
    enemy: '#ff4554',
    human: '#f4f4f0',
    self: '#fff3d4',
  };

  function buildSprites() {
    sprites = {
      pup: makeGlowSprite(SPRITE_COLORS.pup, 5.2, 13),
      orb: makeGlowSprite(SPRITE_COLORS.orb, 5.2, 12),
      enemy: makeGlowSprite(SPRITE_COLORS.enemy, 6, 15),
      human: makeGlowSprite(SPRITE_COLORS.human, 4.6, 10),
      self: makeGlowSprite(SPRITE_COLORS.self, 6, 14),
    };
  }

  if (!sprites) buildSprites();

  // Re-render static labels once the mono font arrives (if available).
  if (typeof document !== 'undefined' && document.fonts) {
    const refresh = () => {
      if (fontReady) return;
      fontReady = true;
      staticCache.clear();
    };
    document.fonts.load('700 16px "JetBrains Mono"').then(refresh).catch(() => {});
    if (document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(() => { if (!fontReady) refresh(); }).catch(() => {});
    }
  }

  function drawDot(sprite, x, z, extraCore, extraColor) {
    const [mx, my] = worldToMap(x, z);
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
    const gs = 38;
    ctx.drawImage(sprite, mx - gs / 2, my - gs / 2, gs, gs);
    if (extraColor) {
      ctx.fillStyle = extraColor;
      ctx.beginPath();
      ctx.arc(mx, my, extraCore, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw(state = {}) {
    const { self = null, entities = [], orbs = [], pups = [] } = state;
    if (!activeMap) activeMap = resolveMap(getActiveMap());
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    if (!activeMap) return;
    ctx.drawImage(getStaticCanvas(activeMap), 0, 0);

    // Soft outer-lane shadow for dots.
    const drawPlain = (x, z, color, r) => {
      const [mx, my] = worldToMap(x, z);
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
      ctx.fillStyle = 'rgba(4,6,9,0.9)';
      ctx.beginPath();
      ctx.arc(mx, my, r + 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
    };

    // Powerups (blue), then orbs (yellow).
    for (let i = 0; i < pups.length; i++) {
      const p = pups[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      drawDot(sprites.pup, p.x, p.z, 4.6, '#7ddcff');
    }
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
      drawDot(sprites.orb, o.x, o.z, 4.5, '#ffe07a');
    }

    // Other players / NPCs.
    const selfId = self ? self.id : null;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
      if (e.isSelf || (selfId != null && e.id === selfId)) continue;
      if (e.hiddenLocker >= 0) continue;
      if (e.kind === 1) {
        drawDot(sprites.enemy, e.x, e.z, 5.4, '#ff5c68');
        drawPlain(e.x, e.z, '#ff3b4a', 4.4);
      } else {
        drawDot(sprites.human, e.x, e.z, 3.9, '#ffffff');
        drawPlain(e.x, e.z, '#f4f4f0', 3.3);
      }
    }

    // Self: arrowhead pointing along world forward (sin yaw, cos yaw).
    if (self && Number.isFinite(self.x) && Number.isFinite(self.z)) {
      const [mx, my] = worldToMap(self.x, self.z);
      const yaw = Number.isFinite(self.yaw) ? self.yaw : 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;
      const tipX = mx + fx * 11.5;
      const tipY = my + fz * 11.5;
      const blX = mx - fx * 7 + rx * 7.2;
      const blY = my - fz * 7 + rz * 7.2;
      const notchX = mx - fx * 2.8;
      const notchY = my - fz * 2.8;
      const brX = mx - fx * 7 - rx * 7.2;
      const brY = my - fz * 7 - rz * 7.2;

      ctx.save();
      ctx.shadowColor = self.kind === 1 ? 'rgba(255,70,84,0.9)' : 'rgba(255,243,212,0.9)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(blX, blY);
      ctx.lineTo(notchX, notchY);
      ctx.lineTo(brX, brY);
      ctx.closePath();
      ctx.fillStyle = self.kind === 1 ? '#ffd7d7' : '#fff3d4';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(blX, blY);
      ctx.lineTo(notchX, notchY);
      ctx.lineTo(brX, brY);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(7,9,13,0.95)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = self.kind === 1 ? '#fff1f1' : '#fff3d4';
      ctx.fill();
    }
  }

  function setMap(mapOrId) {
    const next = resolveMap(mapOrId);
    if (!next) return;
    activeMap = next;
  }

  return { draw, worldToMap, setMap };
}

// ---------------------------------------------------------------------------
// Fast arena preview from lightweight MAP_INFO.preview data (no map build needed)
// ---------------------------------------------------------------------------
export function renderArenaPreview(canvas, info) {
  if (!canvas || !info || !info.preview) return;
  const p = info.preview;
  if (!canvas.width || !canvas.height) { canvas.width = 240; canvas.height = 120; }
  const W = canvas.width, H = canvas.height;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, W, H);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, p.bgTop || '#0b0e14');
  bg.addColorStop(1, p.bgBottom || '#06070a');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const pad = Math.max(3, Math.min(W, H) * 0.06);
  // Big arenas carry their own world span in the preview data; standard 56 m arenas use the minimap frame.
  const span = p.span || WORLD_SPAN;
  const wmin = p.min != null ? p.min : WORLD_MIN;
  const scale = Math.min((W - pad * 2) / span, (H - pad * 2) / span);
  const ox = (W - span * scale) / 2 - wmin * scale;
  const oy = (H - span * scale) / 2 - wmin * scale;
  const X = (x) => ox + x * scale, Y = (z) => oy + z * scale;
  // outer silhouette
  g.fillStyle = p.corridorColor || '#1a222b';
  g.fillRect(X(wmin + 0.5), Y(wmin + 0.5), Math.max(0, span - 1) * scale, Math.max(0, span - 1) * scale);
  for (const c of (p.corridor || [])) {
    g.fillStyle = p.corridorColor || '#1a222b';
    g.fillRect(X(c.x1), Y(c.z1), (c.x2 - c.x1) * scale, (c.z2 - c.z1) * scale);
  }
  for (const r of (p.rooms || [])) {
    const x = X(r.x1), y = Y(r.z1), w = (r.x2 - r.x1) * scale, h = (r.z2 - r.z1) * scale;
    g.fillStyle = r.fill || '#1d2530';
    g.fillRect(x, y, w, h);
    g.fillStyle = hexA(r.accent || info.accent || '#ffffff', 0.5);
    g.fillRect(x, y, w, Math.max(1, 1.6 * (scale / 2.4)));
    g.strokeStyle = hexA(r.accent || info.accent || '#ffffff', 0.28);
    g.lineWidth = Math.max(0.6, 0.5 * (scale / 2.4));
    g.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
  }
  const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.6);
  glow.addColorStop(0, hexA(info.accent || '#ffffff', 0.16));
  glow.addColorStop(1, hexA(info.accent || '#ffffff', 0));
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, W - 1, H - 1);
}

// ---------------------------------------------------------------------------
// Compact floor-plan preview (arena picker cards)
// ---------------------------------------------------------------------------
export function renderMapPreview(canvas, mapOrId) {
  if (!canvas) return;
  const map = resolveMap(mapOrId);
  if (!map) return;
  if (!canvas.width || !canvas.height) { canvas.width = 240; canvas.height = 140; }
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d');
  if (!g) return;
  const palette = paletteOf(map);
  const rooms = Array.isArray(map.rooms) ? map.rooms : [];
  const corridor = Array.isArray(map.corridor) ? map.corridor : [];
  const walls = Array.isArray(map.wallPieces) ? map.wallPieces : [];

  g.clearRect(0, 0, W, H);
  g.save();
  const radius = Math.min(12, Math.min(W, H) * 0.08);
  roundedRectPath(g, 0, 0, W, H, radius);
  g.clip();

  // Background.
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Fit the square world into the canvas (letterboxed, never stretched).
  const pad = Math.max(3, Math.min(W, H) * 0.055);
  const span = (map.size || 56) + 0.5, wmin = span / -2;
  const scale = Math.min((W - pad * 2) / span, (H - pad * 2) / span);
  const offX = (W - span * scale) / 2 - wmin * scale;
  const offY = (H - span * scale) / 2 - wmin * scale;
  const pt = (x, z) => [offX + x * scale, offY + z * scale];
  const rect = (x1, z1, x2, z2) => {
    const [ax, ay] = pt(x1, z1);
    const [bx, by] = pt(x2, z2);
    return [ax, ay, bx - ax, by - ay];
  };

  // Corridors.
  for (const c of corridor) {
    const [x, y, w, h] = rect(c.x1, c.z1, c.x2, c.z2);
    g.fillStyle = palette.corridor;
    g.fillRect(x, y, w, h);
  }

  // Rooms + faint hatch + accent edge.
  for (const r of rooms) {
    const [x, y, w, h] = rect(r.x1, r.z1, r.x2, r.z2);
    const accent = r.accent || map.accent || '#ffffff';
    g.fillStyle = r.fill || palette.room || '#131a22';
    g.fillRect(x, y, w, h);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.strokeStyle = palette.hatchLine || DEFAULT_PALETTE.hatchLine;
    g.lineWidth = 1;
    const step = Math.max(4, scale * 4.2);
    for (let d = -h; d < w + h; d += step) {
      g.beginPath();
      g.moveTo(x + d, y);
      g.lineTo(x + d - h, y + h);
      g.stroke();
    }
    g.fillStyle = hexA(accent, 0.42);
    g.fillRect(x, y, w, Math.max(1.2, 2.5 * (scale / 2.4)));
    g.restore();
  }

  // Lockers.
  const lockerScale = scale / 2.33;
  drawPreviewLockers(g, map, rect, palette, lockerScale);

  // Walls: soft shadow for depth, then crisp dark→bright tiers.
  const drawWall = (p, dx, dy) => {
    if (p.axis === 'x') {
      const [x, y, w, h] = rect(p.from, p.at - p.t / 2, p.to, p.at + p.t / 2);
      g.fillRect(x + dx, y + dy, w, h);
    } else {
      const [x, y, w, h] = rect(p.at - p.t / 2, p.from, p.at + p.t / 2, p.to);
      g.fillRect(x + dx, y + dy, w, h);
    }
  };
  g.fillStyle = 'rgba(0,0,0,0.5)';
  for (const p of walls) if (p.solid) drawWall(p, 0, Math.max(1, scale * 0.45));
  for (const p of walls) {
    if (!p.solid) continue;
    g.fillStyle = p.outer ? palette.wallOuter : palette.wall;
    drawWall(p, 0, 0);
  }
  // Subtle accent corner glow to give each card its theme.
  const glow = g.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.62);
  glow.addColorStop(0, hexA(map.accent || '#ffffff', 0.06));
  glow.addColorStop(1, hexA(map.accent || '#ffffff', 0));
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  g.restore();

  // Rounded border.
  roundedRectPath(g, 0.75, 0.75, W - 1.5, H - 1.5, radius);
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.lineWidth = 1.5;
  g.stroke();
}
