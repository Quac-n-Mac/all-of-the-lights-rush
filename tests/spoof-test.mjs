// Identity-boundary test: one client must not be able to move, lock, transform, or impersonate another.
// Usage: node tests/spoof-test.mjs [baseUrl]  (requires the preview browser tab running as host)
import WebSocket from 'ws';
import { getMap, MAP_IDS, setActiveMap } from '../src/map.js';

const BASE = process.argv[2] || 'https://all-of-the-lights-rush-hmjdr7-preview.freebuff.site';
const ROOM = 'global-rush-v1';
const SUF = Math.random().toString(36).slice(2, 7);
const V_ID = `p-vic${SUF}`;
const A_ID = `p-atk${SUF}`;
const CUSTOM_URL = 'https://www.google.com/images/branding/googlelogo/1x/googlelogo_color_272x92dp.png';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

let latest = null;
let snapCount = 0;

async function makeClient(tag, id, name) {
  const res = await fetch(`${BASE}/api/realtime/ticket`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ room: ROOM }),
  });
  const ticket = await res.json();
  const ws = new WebSocket(ticket.websocketUrl, { headers: { Origin: BASE } });
  const c = { tag, id, name, ws, ready: false, userId: '', connId: '', closed: '' };
  c.send = (event, data) => { if (ws.readyState === 1) return ws.send(JSON.stringify({ type: 'broadcast', event, data })); return false; };
  ws.on('message', (buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (m.type === 'ready') { c.ready = true; c.userId = m.userId; c.connId = m.connectionId; return; }
    if (m.type === 'broadcast' && m.event === 'snap' && m.data && Array.isArray(m.data.p)) { snapCount++; latest = m.data; }
  });
  ws.on('close', (code, reason) => { c.closed = `${code} ${reason}`; });
  for (let i = 0; i < 100 && !c.ready; i++) await sleep(100);
  if (!c.ready) throw new Error(`client ${tag} not ready: ${c.closed}`);
  return c;
}
const rec = (raw, id) => raw?.p?.find((a) => a[0] === id) || null;
const near = (me, x, z, tol = 0.6) => !!me && Math.abs(me[4] - x) <= tol && Math.abs(me[5] - z) <= tol;
async function waitFor(pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (latest && pred(latest)) return true; await sleep(120); }
  console.log('timeout:', label, 'vic=', rec(latest, V_ID)?.slice(0, 15), 'atk=', rec(latest, A_ID)?.slice(0, 15));
  return false;
}

const V = await makeClient('victim', V_ID, 'VICTIM');
const A = await makeClient('attacker', A_ID, 'ATTACKER');
check('two distinct realtime identities', V.userId !== A.userId && V.connId !== A.connId, `${V.userId.slice(0, 13)} vs ${A.userId.slice(0, 13)}`);

const helloV = () => V.send('hello', { id: V.id, n: V.name, j: Date.now() - 1000, img: '', h: null });
const helloA = () => A.send('hello', { id: A.id, n: A.name, j: Date.now(), img: '', h: null });
helloV(); helloA();
const timers = [setInterval(helloV, 1100), setInterval(helloA, 1100)];

// Wait for the host snapshot so positions follow whichever arena the room is on.
await waitFor((r) => MAP_IDS.includes(r.mp), 10000, 'arena snapshot');
const activeMap = getMap(MAP_IDS.includes(latest?.mp) ? latest.mp : 'annex');
setActiveMap(activeMap.id);
const locker0 = activeMap.lockers[0];
const posV = { x: locker0.frontX, z: locker0.frontZ };
const spotA = activeMap.spawnPoints.find((p) => Math.hypot(p.x - posV.x, p.z - posV.z) > 6) || activeMap.spawnPoints[0];
const posA = { x: spotA.x, z: spotA.z };
const stV = () => V.send('st', { i: V.id, n: V.name, g: '', x: posV.x, z: posV.z, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
const stA = () => A.send('st', { i: A.id, n: A.name, g: '', x: posA.x, z: posA.z, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 });
timers.push(setInterval(stV, 100), setInterval(stA, 200));

check('both clients joined and synced', await waitFor((r) => near(rec(r, V_ID), posV.x, posV.z) && near(rec(r, A_ID), posA.x, posA.z), 12000, 'join+sync'), `snaps ${snapCount}`);
const basePlayerCount = latest?.p?.length || 0;
check('snapshot carries a valid arena id', MAP_IDS.includes(latest?.mp), `mp=${latest?.mp}`);
const mapBefore = latest?.mp;

// 1) Attacker tries to move the victim via a forged state payload.
for (let i = 0; i < 25; i++) { A.send('st', { i: V_ID, n: 'VICTIM', g: '', x: 0, z: 10.5, y: 0, r: 0, vx: 0, vz: 0, sp: 0, a: 0, l: 0 }); await sleep(40); }
await sleep(900);
check('forged state cannot move another player', near(rec(latest, V_ID), posV.x, posV.z), JSON.stringify(rec(latest, V_ID)?.slice(4, 6)));

// 2) Attacker tries to shove the victim into a locker (victim is standing at a valid locker front).
A.send('locker', { i: V_ID, k: 0 });
await sleep(900);
check('forged locker cannot hide another player', rec(latest, V_ID)?.[10] === -1, `hidden=${rec(latest, V_ID)?.[10]}`);

// 3) Attacker tries to force the custom Nextbot form onto the victim.
A.send('custom', { i: V_ID, url: CUSTOM_URL });
await sleep(900);
const vAfterCustom = rec(latest, V_ID);
check('forged custom cannot transform another player', vAfterCustom?.[2] === 0 && vAfterCustom?.[14] === '', `kind=${vAfterCustom?.[2]} img="${vAfterCustom?.[14]}"`);

// 4) Attacker tries to impersonate the victim with forged hellos (phantom flood + identity takeover).
for (let i = 0; i < 5; i++) { A.send('hello', { id: V_ID, n: 'FAKE', j: 1, img: '', h: null }); await sleep(60); }
await sleep(700);
const ids = latest?.p?.map((a) => a[0]) || [];
check('forged hello cannot impersonate or spawn phantoms', ids.length <= basePlayerCount && new Set(ids).size === ids.length && ids.filter((x) => x === V_ID).length === 1, `players=${ids.length} base=${basePlayerCount}`);

// 4b) Attacker tries to switch the room arena while claiming to be the victim.
const forgedMap = MAP_IDS.find((id) => id !== mapBefore) || 'foundry';
A.send('map', { i: V_ID, m: forgedMap });
await sleep(1000);
check('forged map request cannot switch the arena', latest?.mp === mapBefore, `${mapBefore} -> ${latest?.mp}`);

// 5) Legitimate actions still work after the forged attempts.
const spotA2 = activeMap.spawnPoints.find((p) => p !== spotA && Math.hypot(p.x - posA.x, p.z - posA.z) > 2) || activeMap.spawnPoints[activeMap.spawnPoints.length - 1];
posA.x = spotA2.x; posA.z = spotA2.z;
check('attacker can still move itself legitimately', await waitFor((r) => near(rec(r, A_ID), posA.x, posA.z, 0.7), 5000, 'attacker own move'));
V.send('locker', { i: V_ID, k: 0 });
const inLocker = await waitFor((r) => rec(r, V_ID)?.[10] === 0, 5000, 'victim legit locker');
check('victim can still enter a locker legitimately', inLocker, `hidden=${rec(latest, V_ID)?.[10]}`);
V.send('locker', { i: V_ID, k: -1 });
check('victim can still leave the locker', await waitFor((r) => rec(r, V_ID)?.[10] === -1, 5000, 'victim exit'));

// 6) Attacker cannot close the victim out by forging a bye.
A.send('bye', { id: V_ID });
await sleep(700);
check('forged bye cannot remove another player', (latest?.p || []).some((a) => a[0] === V_ID));

for (const t of timers) clearInterval(t);
try { V.send('bye', { id: V.id }); A.send('bye', { id: A.id }); } catch {}
await sleep(200);
try { V.ws.close(); A.ws.close(); } catch {}
await sleep(200);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
