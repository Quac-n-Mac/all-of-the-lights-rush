// Scriptable second live client for multiplayer verification.
// Usage: node tests/live-second.mjs <baseUrl> <tag>
// Commands are JSON lines appended to /tmp/aotl-<tag>-cmd.jsonl; results go to /tmp/aotl-<tag>-out.jsonl,
// and the latest snapshot summary is written to /tmp/aotl-<tag>-status.json.
import WebSocket from 'ws';
import fs from 'node:fs';

const BASE = process.argv[2];
const TAG = process.argv[3] || 'live';
if (!BASE) { console.error('baseUrl required'); process.exit(2); }

const CMD = `/tmp/aotl-${TAG}-cmd.jsonl`;
const OUT = `/tmp/aotl-${TAG}-out.jsonl`;
const STATUS = `/tmp/aotl-${TAG}-status.json`;
const ROOM = 'global-rush-v1';
const ID = 'p-live-' + Math.random().toString(36).slice(2, 9);
const NAME = 'LIVEBOT';
const CUSTOM_URL = 'https://www.google.com/images/branding/googlelogo/1x/googlelogo_color_272x92dp.png';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.writeFileSync(CMD, '');
fs.writeFileSync(OUT, '');
fs.writeFileSync(STATUS, JSON.stringify({ at: 0, connecting: true }));

let cookie = '';
async function fetchTicket() {
  const headers = { 'Content-Type': 'application/json', Origin: BASE };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}/api/realtime/ticket`, { method: 'POST', headers, body: JSON.stringify({ room: ROOM }) });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (setCookies.length) cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  const t = await res.json();
  if (!res.ok || !t.websocketUrl) throw new Error(`ticket failed ${res.status}`);
  return t;
}

let ws = null;
let ready = false;
let stopping = false;
let connecting = false;
let closedInfo = '';
let latest = null;
let helloImg = '';
let joinedAt = Date.now();
let pos = { x: 0, z: 10.5 };
let snapLog = [];

function send(event, data) {
  if (!ws || ws.readyState !== 1) return false;
  try { ws.send(JSON.stringify({ type: 'broadcast', event, data })); return true; } catch { return false; }
}
function sendHello() {
  return send('hello', { id: ID, n: NAME, j: joinedAt, img: helloImg, h: null });
}
function statePayload() {
  return {
    i: ID, n: NAME, g: helloImg,
    x: +Number(pos.x).toFixed(2), z: +Number(pos.z).toFixed(2), y: 0, r: 0,
    vx: 0, vz: 0, sp: 0, a: 0, l: 0,
  };
}
function sendState() { return send('st', statePayload()); }

function summarize(raw) {
  if (!raw) return null;
  const meRaw = raw.p?.find((a) => a[0] === ID) || null;
  return {
    at: Date.now(), host: raw.h, e: raw.e, r: raw.r, mp: raw.mp, ph: raw.ph, w: raw.w || '', c: raw.c,
    wn: raw.wn, orbs: raw.o?.length || 0, orbList: raw.o || [], pups: raw.u || [],
    playerCount: raw.p?.length || 0,
    me: meRaw ? { kind: meRaw[2], x: meRaw[4], z: meRaw[5], hidden: meRaw[10], img: meRaw[14] || '' } : null,
    players: (raw.p || []).map((a) => ({ id: a[0], name: a[1], kind: a[2], bot: !!a[3], x: a[4], z: a[5], hidden: a[10], img: a[14] || '' })),
    events: (raw.ev || []).map((a) => ({ id: a[0], k: a[1], text: a[2], x: a[3], z: a[4], fx: a[5], by: a[6] })),
  };
}

async function connect() {
  if (connecting || stopping) return;
  connecting = true;
  let ticket;
  try { ticket = await fetchTicket(); } catch (err) { connecting = false; closedInfo = String(err?.message || err); setTimeout(connect, 800); return; }
  connecting = false;
  if (stopping) return;
  ws = new WebSocket(ticket.websocketUrl, { headers: { Origin: BASE } });
  ws.on('open', () => { closedInfo = ''; });
  ws.on('message', (buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (m.type === 'ready') {
      ready = true;
      closedInfo = '';
      joinedAt = Date.now();
      sendHello();
      sendState();
      return;
    }
    if (m.type !== 'broadcast') return;
    if (m.event === 'snap' && m.data && Array.isArray(m.data.p)) {
      latest = m.data;
      const at = Date.now();
      // Keep a short snapshot history for transition checks.
      const s = summarize(latest);
      snapLog.push({ at, r: s.r, mp: s.mp, ph: s.ph, w: s.w, c: s.c, meKind: s.me?.kind, meHidden: s.me?.hidden });
      if (snapLog.length > 80) snapLog.shift();
      s.history = snapLog.slice(-12);
      try { fs.writeFileSync(STATUS, JSON.stringify(s)); } catch { /* ignore */ }
    }
  });
  ws.on('close', (code, reason) => {
    ready = false;
    closedInfo = `${code} ${reason}`;
    console.log('socket closed', closedInfo);
    if (!stopping) setTimeout(connect, 500);
  });
  ws.on('error', (e) => { closedInfo = e.message; console.log('socket error', e.message); });
}

connect();
sendHello();
setInterval(() => { if (ready) sendHello(); }, 1000);
setInterval(() => { if (ready) sendState(); }, 100);

function writeOut(obj) {
  try { fs.appendFileSync(OUT, JSON.stringify(obj) + '\n'); } catch { /* ignore */ }
}

let cmdOffset = 0;
setInterval(async () => {
  let text = '';
  try { text = fs.readFileSync(CMD, 'utf8'); } catch { return; }
  if (text.length <= cmdOffset) return;
  const chunk = text.slice(cmdOffset);
  const lastNl = chunk.lastIndexOf('\n');
  if (lastNl < 0) return;
  cmdOffset += lastNl + 1;
  const lines = chunk.slice(0, lastNl).split('\n').filter(Boolean);
  for (const line of lines) {
    let c;
    try { c = JSON.parse(line); } catch { continue; }
    let result = null, ok = true;
    try {
      if (!ready) await sleep(150);
      switch (c.op) {
        case 'info': result = { ready, closedInfo, latest: summarize(latest) }; break;
        case 'history': result = snapLog.slice(-(c.n || 12)); break;
        case 'pos':
          pos.x = Number(c.x); pos.z = Number(c.z);
          sendState(); result = { pos: { ...pos } };
          break;
        case 'state': sendState(); result = { sent: statePayload() }; break;
        case 'locker': sendState(); send('locker', { i: ID, k: Number(c.k) }); result = { k: Number(c.k) }; break;
        case 'custom':
          helloImg = c.url ? String(c.url) : (c.url === '' ? '' : CUSTOM_URL);
          send('custom', { i: ID, url: helloImg });
          sendHello(); result = { url: helloImg };
          break;
        case 'clear-custom':
          helloImg = '';
          send('custom', { i: ID, url: '' });
          sendHello(); result = { url: '' };
          break;
        case 'map':
          send('map', { i: ID, m: String(c.m) }); result = { m: c.m };
          break;
        case 'act':
          send('act', { i: ID, a: String(c.a) }); result = { a: c.a };
          break;
        case 'hello': sendHello(); result = {}; break;
        case 'stop':
          stopping = true;
          writeOut({ id: c.id, op: c.op, ok: true, result: { stopping: true } });
          try { send('bye', { id: ID }); ws.close(); } catch { /* ignore */ }
          process.exit(0);
          break;
        default: ok = false; result = { error: 'unknown op' };
      }
    } catch (err) { ok = false; result = { error: String(err?.message || err) }; }
    writeOut({ id: c.id, op: c.op, ok, result });
  }
}, 60);

// Keep process alive.
setInterval(() => {}, 10000);
