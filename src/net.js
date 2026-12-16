// Network transport, room protocol and host election for the single global room.
import { connectRealtime } from '../freebuff-realtime/browser.js';

export const ROOM_ID = 'global-rush-v1';
const PEER_TTL = 4600;
const ELECTION_BASE = 1250;
const ELECTION_STEP = 380;

export function createNet(handlers) {
  const selfId = handlers.playerId;
  const joinedAt = Date.now();
  let connection = null;
  let started = false;
  let connected = false;
  let isHost = false;
  let solo = false; // no realtime backend: host a local room so solo play still works
  let epoch = 0;
  let hostId = '';
  let hostEvidenceAt = 0;
  let lastHelloAt = 0;
  let timer = null;
  let peers = new Map();
  let welcomed = new Map();
  let lastPeerCount = -1;
  let myConnId = '';
  let myUserId = '';
  const connToId = new Map(); // connectionId -> claimed player id (one player per socket)
  const idOwners = new Map(); // player id -> realtime userId (blocks cross-user spoofing for this session)

  function senderOwns(msg, claimedId) {
    if (typeof msg.userId !== 'string' || !msg.userId || typeof msg.connectionId !== 'string' || !msg.connectionId) return false;
    if (claimedId === selfId) return msg.userId === myUserId && msg.connectionId === myConnId;
    const p = peers.get(claimedId);
    return !!p && p.userId === msg.userId && p.connId === msg.connectionId;
  }

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function meta() {
    return handlers.getMeta ? handlers.getMeta() : { name: 'RUNNER', img: '' };
  }

  function sendHello() {
    if (!connected || !connection) return false;
    const m = meta();
    lastHelloAt = now();
    return connection.broadcast('hello', {
      id: selfId,
      n: String(m.name || 'RUNNER').slice(0, 12),
      j: joinedAt,
      img: typeof m.img === 'string' ? m.img.slice(0, 200) : '',
      h: isHost ? { e: epoch, id: selfId } : null,
    });
  }

  function livePeers() {
    const t = now();
    const out = [];
    for (const p of peers.values()) if (t - p.lastSeen < PEER_TTL) out.push(p);
    return out;
  }

  function sendWelcome(peerId) {
    if (!isHost || !connected || !connection) return;
    const t = now();
    if (t - (welcomed.get(peerId) || 0) < 350) return;
    welcomed.set(peerId, t);
    // Announce ourselves first so the newcomer can bind our host id before accepting our snapshot.
    sendHello();
    const raw = handlers.getHostSnapshot ? handlers.getHostSnapshot() : null;
    if (raw) {
      raw.h = selfId;
      raw.e = epoch;
      connection.broadcast('snap', raw);
    }
  }

  function stepDown(newHostId, newEpoch) {
    if (!isHost) return;
    isHost = false;
    if (newEpoch != null) epoch = newEpoch;
    if (newHostId != null) hostId = newHostId;
    if (handlers.onHostStepDown) handlers.onHostStepDown();
  }

  function becomeHost() {
    if ((!connected && !solo) || isHost) return;
    epoch = Math.max(epoch, 0) + 1;
    isHost = true;
    hostId = selfId;
    hostEvidenceAt = now();
    welcomed.clear();
    if (handlers.onStatusChange) handlers.onStatusChange('host');
    const raw = handlers.onBecomeHost ? handlers.onBecomeHost(epoch) : null;
    sendHello();
    if (raw && connection) {
      raw.h = selfId;
      raw.e = epoch;
      raw.ev = raw.ev || [];
      connection.broadcast('snap', raw);
    }
  }

  function handleRealtime(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready') {
      const wasHost = isHost;
      myConnId = typeof msg.connectionId === 'string' ? msg.connectionId : '';
      myUserId = typeof msg.userId === 'string' ? msg.userId : '';
      connected = true;
      peers.clear();
      welcomed.clear();
      connToId.clear();
      lastPeerCount = -1;
      hostEvidenceAt = now();
      if (wasHost) {
        // A seamless ticket renewal keeps this client hosting: re-announce on the new socket and resume snapshots.
        hostId = selfId;
        if (handlers.onStatusChange) handlers.onStatusChange('connected');
        sendHello();
        const raw = handlers.getHostSnapshot ? handlers.getHostSnapshot() : null;
        if (raw && connection) {
          raw.h = selfId;
          raw.e = epoch;
          raw.ev = raw.ev || [];
          connection.broadcast('snap', raw);
        }
        updatePeerCount(true);
        return;
      }
      // A fresh socket starts as a normal client and joins the host election.
      hostId = '';
      if (handlers.onStatusChange) handlers.onStatusChange('connected');
      sendHello();
      updatePeerCount(true);
      return;
    }
    if (msg.type !== 'broadcast') return;
    const d = msg.data;
    if (!d || typeof d !== 'object') return;
    // Every client broadcast carries server-attached identity; server-published events (null identity) are not used.
    if (typeof msg.userId !== 'string' || !msg.userId || typeof msg.connectionId !== 'string' || !msg.connectionId) return;
    switch (msg.event) {
      case 'hello': {
        if (!d.id || d.id === selfId || typeof d.id !== 'string' || d.id.length > 48) return;
        const claimed = connToId.get(msg.connectionId);
        if (claimed && claimed !== d.id) return; // one player id per socket
        const owner = idOwners.get(d.id);
        if (owner && owner !== msg.userId) return; // player id already belongs to another realtime user
        if (!owner) idOwners.set(d.id, msg.userId);
        connToId.set(msg.connectionId, d.id);
        const prev = peers.get(d.id);
        const p = {
          id: d.id,
          n: String(d.n || 'RUNNER').slice(0, 12),
          img: typeof d.img === 'string' ? d.img.slice(0, 200) : '',
          j: prev ? prev.j : (Number(d.j) || 0),
          lastSeen: now(),
          userId: msg.userId,
          connId: msg.connectionId,
        };
        peers.set(p.id, p);
        if (isHost) {
          if (handlers.onPeer) handlers.onPeer(p);
          sendWelcome(p.id);
        }
        updatePeerCount(false);
        return;
      }
      case 'bye': {
        if (!d.id || d.id === selfId) return;
        if (!senderOwns(msg, d.id)) return;
        const p = peers.get(d.id);
        if (p) { peers.delete(d.id); welcomed.delete(d.id); }
        if (isHost && handlers.onBye) handlers.onBye(d.id);
        updatePeerCount(false);
        return;
      }
      case 'snap': {
        if (!connected || typeof d.h !== 'string' || !d.h || d.h === selfId) return;
        // Snapshots must come from the realtime user that owns the claimed host id.
        const hostOwner = idOwners.get(d.h);
        if (!hostOwner || hostOwner !== msg.userId) return;
        if (isHost) {
          // Two hosts can only collide in the same epoch. The lower id wins.
          if (d.e > epoch || (d.e === epoch && d.h < selfId)) {
            stepDown(d.h, d.e);
            hostEvidenceAt = now();
            if (handlers.onSnapshot) handlers.onSnapshot(d, { fromHost: true });
          }
          return;
        }
        const accept = !hostId
          ? d.e >= epoch
          : d.e > epoch || (d.e === epoch && (d.h === hostId || d.h < hostId));
        if (!accept) return;
        if (d.e > epoch || !hostId) { epoch = d.e; hostId = d.h; }
        else if (d.e === epoch && d.h < hostId) { hostId = d.h; }
        hostEvidenceAt = now();
        if (handlers.onSnapshot) handlers.onSnapshot(d, { fromHost: false });
        return;
      }
      case 'st': {
        if (isHost && handlers.onState && d.i && d.i !== selfId && senderOwns(msg, d.i)) handlers.onState(d);
        return;
      }
      case 'locker': {
        if (isHost && handlers.onLocker && d.i && d.i !== selfId && senderOwns(msg, d.i)) handlers.onLocker(d);
        return;
      }
      case 'act': {
        if (isHost && handlers.onAct && d.i && d.i !== selfId && senderOwns(msg, d.i)) handlers.onAct(d);
        return;
      }
      case 'custom': {
        if (isHost && handlers.onCustom && d.i && d.i !== selfId && senderOwns(msg, d.i)) handlers.onCustom(d);
        return;
      }
      case 'map': {
        if (isHost && handlers.onMap && d.i && d.i !== selfId && senderOwns(msg, d.i)) handlers.onMap(d);
        return;
      }
      default:
        return;
    }
  }

  function updatePeerCount(force) {
    const n = 1 + livePeers().length;
    if (force || n !== lastPeerCount) {
      lastPeerCount = n;
      if (handlers.onPeers) handlers.onPeers(n);
    }
  }

  function tick() {
    if (!connected) return;
    const t = now();
    // Liveness + host election.
    const live = [];
    for (const p of [...peers.values()]) {
      if (t - p.lastSeen > PEER_TTL) peers.delete(p.id);
      else live.push(p);
    }
    updatePeerCount(false);
    if (!isHost) {
      const cands = [{ id: selfId, j: joinedAt }, ...live.map((p) => ({ id: p.id, j: p.j }))]
        .sort((a, b) => (a.j - b.j) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const rank = Math.max(0, cands.findIndex((c) => c.id === selfId));
      const overdue = t - hostEvidenceAt;
      if (overdue > ELECTION_BASE + rank * ELECTION_STEP) becomeHost();
    }
    // Larger rooms keep liveness traffic proportional to the shared broadcast budget.
    const helloEvery = live.length >= 10 ? 2400 : live.length >= 6 ? 1600 : 1100;
    if (t - lastHelloAt > helloEvery) sendHello();
  }

  function start() {
    if (started) return;
    started = true;
    hostEvidenceAt = now();
    connection = connectRealtime({
      room: ROOM_ID,
      ticketUrl: '/api/realtime/ticket',
      onMessage: handleRealtime,
      onStatus: (s) => {
        if (s === 'connecting') {
          // A renewal keeps the current socket live until the replacement is ready; don't flap the UI offline.
          if (!connected && handlers.onStatusChange) handlers.onStatusChange('connecting');
        } else if (s === 'disconnected') {
          connected = false;
          peers.clear();
          if (isHost) stepDown('', epoch);
          if (handlers.onStatusChange) handlers.onStatusChange('disconnected');
        } else if (s === 'unauthorized') {
          connected = false;
          if (isHost) stepDown('', epoch);
          if (handlers.onStatusChange) handlers.onStatusChange('unauthorized');
        } else if (s === 'closed') {
          connected = false;
          if (isHost) stepDown('', epoch);
        } else if (s === 'unavailable') {
          // Static hosting without the realtime Worker: host a local room so solo play still works.
          solo = true;
          connected = false;
          peers.clear();
          if (!isHost) becomeHost();
        }
      },
    });
    timer = setInterval(tick, 160);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (connection) {
      try {
        if (connected) connection.broadcast('bye', { id: selfId });
      } catch { /* ignore */ }
      try { connection.close(); } catch { /* ignore */ }
    }
    connected = false;
    isHost = false;
    solo = false;
  }

  return {
    start,
    stop,
    get hosting() { return isHost; },
    get connected() { return connected; },
    get solo() { return solo; },
    get epoch() { return epoch; },
    get hostId() { return hostId; },
    get playerId() { return selfId; },
    getPeerCount() { return 1 + livePeers().length; },
    broadcastSnapshot(raw) {
      if (!connected || !isHost || !connection) return false;
      raw.h = selfId;
      raw.e = epoch;
      return connection.broadcast('snap', raw);
    },
    sendState(msg) {
      if (!connected || !connection) return false;
      msg.t = 'st';
      return connection.broadcast('st', msg);
    },
    sendLocker(k) {
      if (!connected || !connection) return false;
      return connection.broadcast('locker', { i: selfId, k });
    },
    sendAct(a) {
      if (!connected || !connection) return false;
      return connection.broadcast('act', { i: selfId, a });
    },
    sendCustom(url) {
      if (!connected || !connection) return false;
      const ok = connection.broadcast('custom', { i: selfId, url: String(url || '').slice(0, 200) });
      sendHello();
      return ok;
    },
    sendMap(mapId) {
      if (!connected || !connection) return false;
      return connection.broadcast('map', { i: selfId, m: String(mapId || '').slice(0, 16) });
    },
    resendHello() { sendHello(); },
  };
}
