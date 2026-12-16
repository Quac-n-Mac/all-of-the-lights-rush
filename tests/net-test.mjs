// Second-client multiplayer test against the deployed preview realtime room.
// Usage: node tests/net-test.mjs [baseUrl]
import WebSocket from 'ws';
import { getMap, MAP_IDS, setActiveMap } from '../src/map.js';

const BASE = process.argv[2] || 'https://all-of-the-lights-rush-hmjdr7-preview.freebuff.site';
const ROOM = 'global-rush-v1';
const ID = 'p-nodetest';
const NAME = 'NODEBOT';
const CUSTOM_URL = 'https://www.google.com/images/branding/googlelogo/1x/googlelogo_color_272x92dp.png';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const ticketRes = await fetch(`${BASE}/api/realtime/ticket`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ room: ROOM }),
});
const ticket = await ticketRes.json();
check('ticket issued', ticketRes.status === 200 && typeof ticket.websocketUrl === 'string', ticket.websocketUrl?.slice(0, 60));

const ws = new WebSocket(ticket.websocketUrl, { headers: { Origin: BASE } });
let ready = false;
let snapCount = 0;
let snapBytes = 0;
let latest = null;
let latestRaw = '';
const events = [];
let myConnId = '';
let closedInfo = '';

ws.on('open', () => { console.log('socket open'); });
ws.on('message', (buf) => {
  let m;
  try { m = JSON.parse(buf.toString()); } catch { return; }
  if (m.type === 'ready') { ready = true; myConnId = m.connectionId; console.log('ready', m.userId, m.room, m.expiresInMs); return; }
  if (m.type !== 'broadcast') return;
  if (m.event === 'snap' && m.data && Array.isArray(m.data.p)) {
    snapCount++;
    latestRaw = JSON.stringify(m.data);
    snapBytes += latestRaw.length;
    latest = m.data;
  } else if (m.event === 'hello' && m.data?.id !== ID) {
    events.push({ event: 'hello', id: m.data?.id });
  }
});
ws.on('close', (code, reason) => { closedInfo = `${code} ${reason}`; console.log('socket closed', closedInfo); });
ws.on('error', (e) => { console.log('socket error', e.message); closedInfo = e.message; });

await sleep(1200);
check('socket became ready', ready, closedInfo);
if (!ready) { ws.close(); process.exit(1); }

const joinedAt = Date.now();
const send = (event, data) => {
  if (ws.readyState !== 1) return false;
  return ws.send(JSON.stringify({ type: 'broadcast', event, data }));
};
const pos = { x: 0, z: 10.5 };
const sendHello = () => send('hello', { id: ID, n: NAME, j: joinedAt, img: '', h: null });
const sendState = () => send('st', {
  i: ID, n: NAME, g: '', x: +pos.x.toFixed(2), z: +pos.z.toFixed(2), y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0,
});
sendHello();
let lastHello = Date.now();
const helloInt = setInterval(() => { sendHello(); lastHello = Date.now(); }, 1100);
const stateInt = setInterval(sendState, 100);

async function waitFor(pred, ms, label) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (latest && pred(latest)) return true;
    await sleep(120);
  }
  console.log('timeout waiting for', label, 'latest=', summarize(latest));
  return false;
}
function myRaw(raw = latest) {
  return raw?.p?.find((a) => a[0] === ID) || null;
}
function summarize(raw) {
  if (!raw) return null;
  const me = myRaw(raw);
  return {
    host: raw.h, e: raw.e, r: raw.r, mp: raw.mp, ph: raw.ph, c: raw.c, orbs: raw.o?.length, p: raw.p?.length, ev: raw.ev?.length,
    me: me ? { kind: me[2], xy: [me[4], me[5]], hidden: me[10], img: me[14] } : null,
    names: raw.p?.map((a) => a[1]),
  };
}

check('host snapshot received', await waitFor(() => true, 8000, 'snapshot'), `snaps so far ${snapCount}`);
check('snapshot carries arena id', MAP_IDS.includes(latest?.mp), `mp=${latest?.mp}`);
const activeMap = getMap(MAP_IDS.includes(latest?.mp) ? latest.mp : 'annex');
setActiveMap(activeMap.id);
const locker0 = activeMap.lockers[0];
const moveSpot = activeMap.spawnPoints[0];
const customSpot = activeMap.spawnPoints[1] || moveSpot;
// hello acknowledgment by host: our player record appears only because the host processed our hello/state.
pos.x = moveSpot.x; pos.z = moveSpot.z;
const joined = await waitFor((r) => { const me = myRaw(r); return !!me && Math.abs(me[4] - pos.x) < 0.6 && Math.abs(me[5] - pos.z) < 0.6; }, 8000, 'player record');
check('second client added by host and synced position', joined, JSON.stringify(summarize(latest)?.me));
check('host processes hello peer', latest?.p?.some((a) => a[0] === ID && a[1] === NAME), `players ${latest?.p?.length}`);

// Locker: stand at the active arena's locker 0 front, enter, verify hidden and position lock.
pos.x = locker0.frontX; pos.z = locker0.frontZ;
await sleep(700);
send('locker', { i: ID, k: 0 });
const inLocker = await waitFor((r) => myRaw(r)?.[10] === 0, 6000, 'hidden locker');
check('locker enter accepted by host', inLocker, JSON.stringify(summarize(latest)?.me));
pos.x = 20; pos.z = 20; // Must be ignored while hidden.
await sleep(700);
check('hidden player position locked by host', myRaw(latest)?.[10] === 0 && Math.abs(myRaw(latest)?.[4] - locker0.frontX) < 0.4 && Math.abs(myRaw(latest)?.[5] - locker0.frontZ) < 0.4, JSON.stringify(summarize(latest)?.me));
pos.x = locker0.outX; pos.z = locker0.outZ; // Client prediction lands at the locker out point on the same key press.
send('st', { i: ID, n: NAME, g: '', x: pos.x, z: pos.z, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
send('locker', { i: ID, k: -1 });
const out = await waitFor((r) => myRaw(r)?.[10] === -1 && Math.abs(myRaw(r)?.[4] - locker0.outX) < 0.3 && Math.abs(myRaw(r)?.[5] - locker0.outZ) < 0.3, 6000, 'locker exit');
check('locker exit places player at out point', out, JSON.stringify(summarize(latest)?.me));

// Custom mode via event; host applies it and broadcasts kind=1 + img.
pos.x = customSpot.x; pos.z = customSpot.z;
await sleep(300);
send('custom', { i: ID, url: CUSTOM_URL });
const custom = await waitFor((r) => { const me = myRaw(r); return me && me[2] === 1 && me[14] === CUSTOM_URL; }, 6000, 'custom nextbot');
check('custom image event turns client into Nextbot', custom, JSON.stringify(summarize(latest)?.me));
check('host saw custom event', latest?.ev?.some((e) => e[5] === 'custom' && e[6] === ID), JSON.stringify(latest?.ev?.slice(-2)));
send('custom', { i: ID, url: '' });
const cleared = await waitFor((r) => { const me = myRaw(r); return me && me[2] === 1 && me[14] === ''; }, 6000, 'custom cleared');
check('custom clear removes image for current round', cleared, JSON.stringify(summarize(latest)?.me));

await sleep(600);
const avg = snapCount ? Math.round(snapBytes / snapCount) : 0;
const full = latestRaw.length;
check('snapshot packet under 16 KiB', full < 16384 && avg < 16384, `avg ${avg}B, latest ${full}B, snaps ${snapCount}`);
console.log('latest summary:', JSON.stringify(summarize(latest)));

clearInterval(helloInt); clearInterval(stateInt);
try { ws.close(); } catch {}
await sleep(300);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (closedInfo && !closedInfo.startsWith('1000') && !closedInfo.startsWith('1005')) console.log('socket close info:', closedInfo);
process.exit(failed.length ? 1 : 0);
