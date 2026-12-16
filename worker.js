import { createRealtimeTicket } from './freebuff-realtime/server.js';

const ROOM = 'global-rush-v1';
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_URL_LENGTH = 600;
const FETCH_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 4;
const GUEST_RE = /^guest-[a-f0-9-]{8,40}$/;
const ALLOWED_IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|avif|bmp)(\s*;|$)/i;

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

function ownOrigin(request) {
  return new URL(request.url).origin;
}

function isSameOriginRequest(request, origin) {
  const originHeader = request.headers.get('Origin');
  if (originHeader !== null && originHeader !== origin) return false;
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  return true;
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(at + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function cookieHeader(request, userId) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `rift_uid=${userId}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`;
}

function parseIPv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

function isBlockedIPv4([a, b]) {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function normalizeHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  while (host.endsWith('.')) host = host.slice(0, -1);
  return host;
}

export function isBlockedHostname(hostname) {
  const host = normalizeHost(hostname);
  if (!host) return true;

  // Hostnames that resolve to the local machine or internal networks.
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host === 'instance-data'
  ) {
    return true;
  }

  // IPv4 literal.
  const v4 = parseIPv4(host);
  if (v4) return isBlockedIPv4(v4);

  // IPv6 literal (URL hostnames have brackets removed above).
  if (host.includes(':')) {
    if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1' || host === '0:0:0:0:0:0:0:0') return true;
    const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) {
      const m4 = parseIPv4(mapped[1]);
      return m4 ? isBlockedIPv4(m4) : true;
    }
    const hexMapped = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16);
      const lo = parseInt(hexMapped[2], 16);
      return isBlockedIPv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255]);
    }
    if (/^f[cd][0-9a-f]{0,2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host) || /^ff[0-9a-f]{2}:/.test(host)) return true;
    return false;
  }

  // A bare numeric hostname can be an alternate IPv4 encoding (e.g. 2130706433).
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  return false;
}

function validateImageUrl(raw) {
  if (typeof raw !== 'string') return { error: 'Missing image URL.', status: 400 };
  const value = raw.trim();
  if (!value) return { error: 'Missing image URL.', status: 400 };
  if (value.length > MAX_URL_LENGTH) return { error: 'Image URL is too long.', status: 400 };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { error: 'Invalid image URL.', status: 400 };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'Only http and https image links are allowed.', status: 400 };
  }
  if (parsed.username || parsed.password) return { error: 'Credentials in image URLs are not allowed.', status: 400 };
  if (isBlockedHostname(parsed.hostname)) return { error: 'That image host is not allowed.', status: 403 };
  return { url: parsed };
}

async function handleTicket(request, env) {
  const origin = ownOrigin(request);
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  if (!isSameOriginRequest(request, origin)) return json({ error: 'forbidden_origin' }, 403);
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') return json({ error: 'json_required' }, 415);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid_body' }, 400);
  if (body.room !== ROOM) return json({ error: 'unknown_room' }, 403);

  const existing = readCookie(request, 'rift_uid');
  const userId = existing && GUEST_RE.test(existing) ? existing : `guest-${crypto.randomUUID()}`;

  try {
    const ticket = await createRealtimeTicket(env, {
      room: ROOM,
      userId,
      origin,
      publish: true,
      presence: true,
    });
    return Response.json(ticket, {
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Set-Cookie': cookieHeader(request, userId),
      },
    });
  } catch (error) {
    console.error('ticket_failed', error instanceof Error ? error.message : String(error));
    return json({ error: 'realtime_unavailable' }, 503);
  }
}

async function readLimitedBody(response) {
  const declared = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error('too_large'), { status: 413 });
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        throw Object.assign(new Error('too_large'), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function handleImageProxy(request) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  const raw = new URL(request.url).searchParams.get('url');
  let current = validateImageUrl(raw);
  if (current.error) return json({ error: 'invalid_url', message: current.error }, current.status);

  let upstream;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      upstream = await fetch(current.url.href, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/bmp,image/*;q=0.8',
          'User-Agent': 'AllOfTheLightsRush/1.0',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('Location');
        if (!location) break;
        let next;
        try {
          next = new URL(location, current.url);
        } catch {
          return json({ error: 'bad_redirect' }, 502);
        }
        if (next.protocol !== 'http:' && next.protocol !== 'https:') return json({ error: 'bad_redirect' }, 502);
        if (isBlockedHostname(next.hostname)) return json({ error: 'forbidden_host' }, 403);
        if (hop === MAX_REDIRECTS) return json({ error: 'too_many_redirects' }, 502);
        current.url = next;
        continue;
      }
      break;
    }
  } catch {
    return json({ error: 'upstream_unreachable' }, 502);
  }

  if (!upstream) return json({ error: 'upstream_unreachable' }, 502);
  if (upstream.status >= 300 && upstream.status < 400) return json({ error: 'bad_redirect' }, 502);
  if (!upstream.ok) {
    const status = upstream.status === 404 ? 404 : 502;
    return json({ error: status === 404 ? 'image_not_found' : 'upstream_error' }, status);
  }
  if (isBlockedHostname(new URL(upstream.url || current.url.href).hostname)) {
    await upstream.body?.cancel().catch(() => {});
    return json({ error: 'forbidden_host' }, 403);
  }
  const contentType = (upstream.headers.get('Content-Type') || '').trim();
  const mime = contentType.split(';')[0].trim();
  if (!ALLOWED_IMAGE_TYPES.test(contentType)) {
    await upstream.body?.cancel().catch(() => {});
    return json({ error: 'unsupported_image_type', message: 'Use a PNG, JPG, WebP, GIF, AVIF or BMP image.' }, 415);
  }

  let bytes;
  try {
    bytes = await readLimitedBody(upstream);
  } catch (error) {
    const status = error && error.status === 413 ? 413 : 502;
    return json({ error: status === 413 ? 'image_too_large' : 'upstream_read_failed' }, status);
  }
  if (!bytes.byteLength) return json({ error: 'empty_image' }, 502);

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': mime.toLowerCase(),
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Disposition': 'inline',
    },
  });
}

// ---------------------------------------------------------------------------
// Spotify link resolver: turns a track / album / playlist URL into preview metadata.
// Spotify's public embed page ships 30-second preview MP3 URLs; no login or DRM bypass is involved.
// ---------------------------------------------------------------------------
const SPOTIFY_ID_RE = /^[A-Za-z0-9]{22}$/;
const MAX_SPOTIFY_BYTES = 3 * 1024 * 1024;
const SPOTIFY_HOSTS = new Set(['open.spotify.com', 'play.spotify.com', 'www.spotify.com']);
const PREVIEW_HOSTS = ['scdn.co', 'spotify.com', 'spoti.fi'];

function parseSpotifyLink(raw) {
  if (typeof raw !== 'string') return { error: 'Paste a Spotify track, album or playlist link.', status: 400 };
  const value = raw.trim();
  if (!value) return { error: 'Paste a Spotify track, album or playlist link.', status: 400 };
  if (value.length > 500) return { error: 'That link is too long.', status: 400 };
  const uri = value.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/);
  if (uri) return { kind: uri[1], id: uri[2] };
  let parsed;
  try { parsed = new URL(value); } catch { return { error: 'That is not a valid link.', status: 400 }; }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { error: 'Only http(s) Spotify links are allowed.', status: 400 };
  const host = normalizeHost(parsed.hostname);
  if (!SPOTIFY_HOSTS.has(host)) return { error: 'Use an open.spotify.com link (Share → Copy link).', status: 400 };
  const m = parsed.pathname.match(/^\/(?:intl-[a-z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})(?:\/|$)/i);
  if (!m) return { error: 'Use a link to a Spotify track, album or playlist.', status: 400 };
  return { kind: m[1].toLowerCase(), id: m[2] };
}

function cleanHttpsUrl(value, maxLen = 600) {
  if (typeof value !== 'string' || !value || value.length > maxLen) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.href;
  } catch { return null; }
}

function cleanPreviewUrl(value) {
  const href = cleanHttpsUrl(value, 900);
  if (!href) return null;
  try {
    const u = new URL(href);
    const host = normalizeHost(u.hostname);
    if (!PREVIEW_HOSTS.some((suffix) => host === suffix || host.endsWith('.' + suffix))) return null;
    return href;
  } catch { return null; }
}

function findSpotifyEntity(root) {
  const data = root && root.props && root.props.pageProps && root.props.pageProps.state && root.props.pageProps.state.data;
  if (data && data.entity && typeof data.entity === 'object') return data.entity;
  // Fallback: breadth-first search for the largest object carrying trackList or audioPreview.
  const queue = [root];
  let best = null;
  for (let guard = 0; queue.length && guard < 4000; guard++) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) { for (const v of cur) if (v && typeof v === 'object') queue.push(v); continue; }
    if (Array.isArray(cur.trackList) || cur.audioPreview || (cur.name && cur.type && (cur.type === 'track' || cur.type === 'album' || cur.type === 'playlist'))) {
      if (!best || (Array.isArray(cur.trackList) && cur.trackList.length > (best.trackList ? best.trackList.length : 0))) best = cur;
    }
    for (const k of Object.keys(cur)) {
      const v = cur[k];
      if (v && typeof v === 'object') queue.push(v);
    }
  }
  return best;
}

function normalizeSpotifyEntity(entity, kind, id) {
  const artistList = Array.isArray(entity.artists) ? entity.artists.map((a) => (a && (a.name || a.profile && a.profile.name)) || '').filter(Boolean) : [];
  const title = String(entity.title || entity.name || 'Spotify').slice(0, 180);
  const subtitle = String(artistList.join(', ') || entity.subtitle || (entity.artist && entity.artist.name) || '').slice(0, 220);
  const sources = entity.coverArt && Array.isArray(entity.coverArt.sources) ? entity.coverArt.sources : [];
  let cover = cleanHttpsUrl((sources[0] && sources[0].url) || '', 600);
  if (!cover && entity.visualIdentity && Array.isArray(entity.visualIdentity.image)) {
    const imgs = entity.visualIdentity.image.filter((i) => i && i.url);
    imgs.sort((a, b) => (Number(b.maxWidth) || 0) - (Number(a.maxWidth) || 0));
    if (imgs[0]) cover = cleanHttpsUrl(imgs[0].url, 600);
  }
  const singlePreview = cleanPreviewUrl(entity.audioPreview && entity.audioPreview.url);
  const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
  const tracks = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || tracks.length >= 100) continue;
    const t = item.track && typeof item.track === 'object' ? item.track : item;
    const isEpisode = t.type === 'episode' || t.isEpisode === true || /^spotify:episode:/.test(String(t.uri || item.uri || ''));
    if (isEpisode) continue;
    const preview = cleanPreviewUrl((t.audioPreview && t.audioPreview.url) || (item.audioPreview && item.audioPreview.url));
    if (!preview) continue;
    const tArtists = Array.isArray(t.artists) ? t.artists.map((a) => (a && a.name) || '').filter(Boolean).join(', ') : '';
    const tTitle = String(t.title || t.name || 'Untitled').slice(0, 180);
    const tSub = String(tArtists || t.subtitle || '').slice(0, 220);
    const key = `${preview}|${tTitle}|${tSub}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tracks.push({ title: tTitle, subtitle: tSub, preview, duration: Math.max(0, Math.min(7200, Number(t.duration) || 0)), uri: String(t.uri || item.uri || '').slice(0, 80) });
  }
  if (!tracks.length && singlePreview) {
    tracks.push({ title, subtitle, preview: singlePreview, duration: Math.max(0, Math.min(7200, Number(entity.duration) || 0)), uri: `spotify:${kind}:${id}` });
  }
  return { kind, id, title, subtitle, cover, preview: singlePreview, totalTracks: rawList.length, tracks };
}

async function handleSpotify(request) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  const raw = new URL(request.url).searchParams.get('url');
  const link = parseSpotifyLink(raw);
  if (link.error) return json({ error: 'invalid_link', message: link.error }, link.status);
  const embedUrl = `https://open.spotify.com/embed/${link.kind}/${link.id}`;
  let upstream;
  try {
    upstream = await fetch(embedUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.8',
        'User-Agent': 'Mozilla/5.0 (compatible; AllOfTheLightsRush/1.0)',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return json({ error: 'spotify_unreachable', message: 'Spotify did not answer. Try again in a moment.' }, 502);
  }
  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {});
    const status = upstream.status === 404 ? 404 : 502;
    return json({ error: status === 404 ? 'not_found' : 'spotify_error', message: status === 404 ? 'That Spotify item was not found or is private.' : 'Spotify returned an error. Try again.' }, status);
  }
  let html = '';
  try {
    const reader = upstream.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_SPOTIFY_BYTES) { await reader.cancel().catch(() => {}); return json({ error: 'too_large', message: 'Spotify page was too large.' }, 502); }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
    html = new TextDecoder().decode(merged);
  } catch {
    return json({ error: 'spotify_read_failed', message: 'Could not read the Spotify page.' }, 502);
  }
  const scriptMatch = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!scriptMatch) return json({ error: 'no_data', message: 'Spotify did not include playable data for that link.' }, 404);
  let parsed;
  try { parsed = JSON.parse(scriptMatch[1]); } catch { return json({ error: 'bad_data', message: 'Could not read the Spotify data.' }, 502); }
  const entity = findSpotifyEntity(parsed);
  if (!entity) return json({ error: 'no_entity', message: 'That link does not point to a public track, album or playlist.' }, 404);
  const out = normalizeSpotifyEntity(entity, link.kind, link.id);
  if (!out.tracks.length) return json({ error: 'no_previews', message: 'Spotify has no playable 30-second previews for that link.' }, 404);
  return json({ ok: true, ...out }, 200, { 'Cache-Control': 'public, max-age=300' });
}

async function handleAssets(request, env) {
  if (!env.ASSETS) return json({ error: 'not_found' }, 404);
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const worker = {
  async fetch(request, env) {
    let pathname;
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      return json({ error: 'bad_request' }, 400);
    }
    try {
      if (pathname === '/api/realtime/ticket') return await handleTicket(request, env);
      if (pathname === '/api/image-proxy') return await handleImageProxy(request);
      if (pathname === '/api/spotify') return await handleSpotify(request);
      if (pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
      return await handleAssets(request, env);
    } catch (error) {
      console.error('unhandled_error', error instanceof Error ? error.message : String(error));
      return json({ error: 'internal_error' }, 500);
    }
  },
};

export default worker;
