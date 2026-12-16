// Solo fallback test: when the site has no realtime Worker (static hosting such as GitHub Pages),
// createNet must host a local solo room instead of retrying the ticket request forever.
// Run: node tests/solo-net-test.mjs
let passed = 0;
let failed = 0;

function check(name, cond, detail = '') {
  if (cond) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`);
}

globalThis.window = {
  location: { href: 'https://example.github.io/game/', origin: 'https://example.github.io' },
};
globalThis.WebSocket = class {
  constructor(url) { throw new Error(`unexpected WebSocket for ${url}`); }
};

const { createNet } = await import('../src/net.js');

async function scenario(fakeFetch) {
  globalThis.fetch = fakeFetch;
  const log = [];
  const net = createNet({
    playerId: 'p1',
    getMeta: () => ({ name: 'TEST', img: '' }),
    getHostSnapshot: () => null,
    onStatusChange: (s) => log.push(s),
    onBecomeHost: (e) => { log.push(`becomeHost:${e}`); return { ok: true }; },
  });
  net.start();
  await new Promise((r) => setTimeout(r, 70));
  const snapshot = {
    solo: net.solo,
    hosting: net.hosting,
    connected: net.connected,
    log: log.join(','),
  };
  net.stop();
  snapshot.soloAfterStop = net.solo;
  snapshot.hostingAfterStop = net.hosting;
  return snapshot;
}

const html = () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });

// Static hosts answer POST /api/realtime/ticket with 404, 405 or a 200 HTML fallback page.
const soloCases = [
  ['405', async () => new Response('Method Not Allowed', { status: 405 })],
  ['404', async () => new Response('Not Found', { status: 404 })],
  ['501', async () => new Response('Not Implemented', { status: 501 })],
  ['200-html', async () => html()],
  ['200-empty-json', async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })],
];
for (const [name, fakeFetch] of soloCases) {
  const r = await scenario(fakeFetch);
  check(`${name}: solo`, r.solo === true, JSON.stringify(r));
  check(`${name}: hosts local room`, r.hosting === true && r.log.includes('becomeHost:1'), JSON.stringify(r));
  check(`${name}: socket stays disconnected`, r.connected === false, JSON.stringify(r));
  check(`${name}: no reconnect loop`, r.log === 'connecting,host,becomeHost:1', JSON.stringify(r));
  check(`${name}: stop clears solo`, r.soloAfterStop === false && r.hostingAfterStop === false, JSON.stringify(r));
}

// A real Worker that refuses the room must not fall back to solo.
for (const status of [401, 403]) {
  const r = await scenario(async () => new Response('{"error":"forbidden"}', { status }));
  check(`${status}: unauthorized`, r.solo === false && r.hosting === false && r.log === 'connecting,unauthorized', JSON.stringify(r));
}

// Temporary server errors keep retrying the room instead of going solo.
for (const status of [429, 500, 503]) {
  const r = await scenario(async () => new Response('busy', { status }));
  check(`${status}: retries, no solo`, r.solo === false && r.hosting === false && r.log === 'connecting,disconnected', JSON.stringify(r));
}

console.log(`solo-net test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
