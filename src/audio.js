// One looping soundtrack with proximity mixing, real CC0 OGG SFX, and synthesized fallback tones.
// The soundtrack NEVER stacks: there is exactly one <audio> element and one graph.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
import { nextbotById } from './nextbots.js';
const SONG_URL = () => new URL('./song/song.mp3', document.baseURI).href;
// Real CC0 recordings (Spritepilot Free Sound Effects Pack, CC0 1.0) for gameplay SFX and Nextbot voices.
// The synthesized variants remain as an instant fallback while the small OGG files load.
const REAL_SFX = {
  click: 'click.ogg', orb: 'gem.ogg', 'orb-complete': 'power-up.ogg', power: 'bonus.ogg',
  infect: 'curse.ogg', slam: 'heavy-thud.ogg', lunge: 'dash.ogg', frenzy: 'buff.ogg',
  locker: 'door-sliding.ogg', 'locker-exit': 'menu-close.ogg', shieldbreak: 'shield-down.ogg',
  'win-humans': 'victory.ogg', 'win-nextbots': 'game-over.ogg', 'round-start': 'countdown.ogg',
  join: 'notification.ogg', custom: 'item-equip.ogg', 'gmod-death': 'body-fall.ogg',
  'crowbar-swing': 'sword-swing.ogg', 'crowbar-clang': 'metal-impact.ogg', respawn: 'teleport.ogg', error: 'error.ogg',
  'prop-hit': 'heavy-thud.ogg', 'crowbar-whack': 'heavy-thud.ogg',
};
const REAL_GAIN = {
  click: 0.34, orb: 0.5, 'orb-complete': 0.62, power: 0.55, infect: 0.68, slam: 0.8, lunge: 0.62,
  frenzy: 0.68, locker: 0.55, 'locker-exit': 0.5, shieldbreak: 0.62, 'win-humans': 0.68,
  'win-nextbots': 0.72, 'round-start': 0.68, join: 0.45, custom: 0.58, 'gmod-death': 0.85,
  'crowbar-swing': 0.55, 'crowbar-clang': 0.68, respawn: 0.6, error: 0.45,
  'prop-hit': 0.52, 'crowbar-whack': 0.62,
};
const REAL_RATE = {
  click: 1.05, orb: 1.15, 'orb-complete': 1.0, power: 1.05, infect: 0.82, slam: 0.9, lunge: 1.15,
  frenzy: 0.9, locker: 1.0, 'locker-exit': 1.1, shieldbreak: 1.0, 'win-humans': 1.0,
  'win-nextbots': 1.0, 'round-start': 1.0, join: 1.1, custom: 1.0, 'gmod-death': 0.95,
  'crowbar-swing': 1.1, 'crowbar-clang': 0.95, respawn: 1.0, error: 1.0,
  'prop-hit': 1.28, 'crowbar-whack': 1.05,
};
const REAL_VOICES = {
  scream: 'monster-growl.ogg', rage: 'boss-roar.ogg', giggle: 'goblin-laugh.ogg', zip: 'dash.ogg',
  whisper: 'ghost.ogg', nasal: 'creature-squeak.ogg', slur: 'zombie-groan.ogg', bark: 'wolf-howl.ogg',
  sing: 'bird.ogg', heehee: 'goblin-laugh.ogg', chant: 'frog.ogg', sigma: 'zombie-groan.ogg',
  goofy: 'slime.ogg', creep: 'ghost.ogg', shriek: 'bat-wings.ogg', drone: 'drone-hover.ogg',
  thwip: 'insect-buzz.ogg', horn: 'dragon-roar.ogg', boing: 'creature-squeak.ogg',
  president: 'obunga-president.mp3',
};


export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.audio = null;
    this.sourceNode = null;
    this.filterNode = null;
    this.musicGain = null;
    this.musicComp = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.sfxComp = null;
    this.graph = false;
    this.unlocked = false;
    this.unlocking = null;
    this.failedPlay = false;
    this.mutedFlag = false;
    this.scene = { active: false, kind: 0, phase: 'idle', songDist: Infinity, songPan: 0, songSelf: false };
    this.musicPan = null;
    this.musicTarget = 0;
    this._targetCutoff = 300;
    this._targetPan = 0;
    this._lastParamAt = 0;
    this._paramDirty = false;
    this._noise = null;
    this._sfxLast = Object.create(null);
    this._realBuf = new Map();
    this._realLoading = new Map();
    this._realFailed = new Set();
    this.custom = null;
    this.customIndex = 0;
    this._loadFailures = 0;
    this._retryBound = false;
    this._onRetry = () => { if (!this.unlocked) this.unlock(); };
  }

  get muted() { return this.mutedFlag; }
  get musicElement() { return this.audio; }

  _ensureElement() {
    if (this.audio || typeof document === 'undefined') return;
    const el = new Audio();
    el.src = SONG_URL();
    el.loop = true;
    el.preload = 'auto';
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.crossOrigin = 'anonymous';
    el.addEventListener('ended', () => {
      if (!this.custom) { try { el.currentTime = 0; el.play().catch(() => {}); } catch { /* ignore */ } return; }
      if (this.custom.tracks.length > 1) this._stepCustom(1, true);
      else { try { el.currentTime = 0; el.play().catch(() => {}); } catch { /* ignore */ } }
    });
    el.addEventListener('error', () => {
      if (!this.custom || !this.audio) return;
      // Skip a broken preview, but never loop forever on a dead link.
      this._loadFailures++;
      if (this._loadFailures <= Math.min(4, this.custom.tracks.length)) this._stepCustom(1, true);
    });
    this.audio = el;
  }

  _ensureContext() {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      this.ctx = null;
    }
  }

  _buildGraph() {
    if (this.graph || !this.ctx || !this.audio) return;
    try {
      const ctx = this.ctx;
      this.sourceNode = ctx.createMediaElementSource(this.audio);
      this.filterNode = ctx.createBiquadFilter();
      this.filterNode.type = 'lowpass';
      this.filterNode.frequency.value = 300;
      this.filterNode.Q.value = 0.35;
      this.musicPan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicComp = ctx.createDynamicsCompressor();
      this.musicComp.threshold.value = -20;
      this.musicComp.knee.value = 22;
      this.musicComp.ratio.value = 7;
      this.musicComp.attack.value = 0.006;
      this.musicComp.release.value = 0.25;
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.mutedFlag ? 0 : 0.86;
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 1;
      this.sfxComp = ctx.createDynamicsCompressor();
      this.sfxComp.threshold.value = -16;
      this.sfxComp.knee.value = 14;
      this.sfxComp.ratio.value = 6;
      this.sfxComp.attack.value = 0.004;
      this.sfxComp.release.value = 0.18;
      this.sourceNode.connect(this.filterNode);
      if (this.musicPan) { this.filterNode.connect(this.musicPan); this.musicPan.connect(this.musicGain); }
      else this.filterNode.connect(this.musicGain);
      this.musicGain.connect(this.musicComp);
      this.musicComp.connect(this.masterGain);
      this.sfxGain.connect(this.sfxComp);
      this.sfxComp.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);
      this.graph = true;
      this._preloadRealSfx();
    } catch {
      this.graph = false;
      this.sourceNode = this.filterNode = this.musicPan = this.musicGain = this.musicComp = this.masterGain = this.sfxGain = this.sfxComp = null;
    }
  }

  _removeRetry() {
    if (!this._retryBound || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this._onRetry, true);
    window.removeEventListener('keydown', this._onRetry, true);
    this._retryBound = false;
  }

  _bindRetry() {
    if (this._retryBound || typeof window === 'undefined') return;
    window.addEventListener('pointerdown', this._onRetry, { capture: true, passive: true });
    window.addEventListener('keydown', this._onRetry, { capture: true, passive: true });
    this._retryBound = true;
  }

  async unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        try { await this.ctx.resume(); } catch {}
      }
      return true;
    }
    if (this.unlocking) return this.unlocking;
    this.unlocking = (async () => {
      this._ensureElement();
      if (!this.audio) return false;
      this._ensureContext();
      // Kick off playback synchronously while the user gesture is still fresh, then wire the audio graph.
      let playPromise;
      try {
        this.audio.volume = 1;
        playPromise = this.audio.play();
      } catch {
        playPromise = Promise.reject(new Error('play_failed'));
      }
      if (this.ctx) {
        try {
          if (this.ctx.state === 'suspended') {
            const r = this.ctx.resume();
            if (r && r.catch) r.catch(() => {});
          }
        } catch { /* ignore */ }
        this._buildGraph();
      }
      try {
        await playPromise;
        this.unlocked = true;
        this.failedPlay = false;
        this._removeRetry();
        this._applyParams(true);
        return true;
      } catch {
        this.failedPlay = true;
        this.unlocked = false;
        this._bindRetry();
        return false;
      }
    })();
    try {
      return await this.unlocking;
    } finally {
      this.unlocking = null;
    }
  }

  // Scene drives the soundtrack. song.mp3 (the OG track) belongs ONLY to the KANYE Nextbot:
  // it is silenced while no KANYE is in the round, plays positionally from KANYE when he is near,
  // and plays faintly in the menu (before a round starts). Other Nextbots only use nextbotVoice().
  setScene(next = {}) {
    const s = this.scene;
    if (typeof next.active === 'boolean') s.active = next.active;
    if (next.kind === 0 || next.kind === 1) s.kind = next.kind;
    if (typeof next.phase === 'string') s.phase = next.phase;
    if ('songDist' in next) s.songDist = Number.isFinite(next.songDist) ? next.songDist : Infinity;
    if (Number.isFinite(next.songPan)) s.songPan = clamp(next.songPan, -1, 1);
    if (typeof next.songSelf === 'boolean') s.songSelf = next.songSelf;
    if (typeof next.muted === 'boolean' && next.muted !== this.mutedFlag) this.setMuted(next.muted);
    this._refreshMusicTarget();
  }

  _refreshMusicTarget() {
    const s = this.scene;
    let target = 0;
    let cutoff = 300;
    let pan = 0;
    if (this.mutedFlag) {
      target = 0;
    } else if (!s.active) {
      // Faint menu bed (kept from the original build).
      target = 0.075;
      cutoff = 1100;
    } else if (this.custom) {
      // A custom Spotify preview queue replaces the soundtrack and plays continuously.
      target = 0.55;
      cutoff = 16000;
    } else if (s.phase === 'ended') {
      target = 0.07;
      cutoff = 4200;
    } else if (s.kind === 1 && s.songSelf) {
      // You are KANYE: your own song plays centred at a moderate level.
      target = 0.5;
      cutoff = 16000;
    } else if (Number.isFinite(s.songDist)) {
      const p = clamp((32 - s.songDist) / 27, 0, 1) ** 1.35;
      target = p * 0.62;
      cutoff = 500 + p * 15000;
      pan = s.songPan * 0.85;
    }
    this.musicTarget = target;
    this._targetCutoff = cutoff;
    this._targetPan = pan;
    this._paramDirty = true;
    this._applyParams(false);
  }

  _applyParams(force = false) {
    if (!this.audio) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this._lastParamAt < 65) return;
    this._lastParamAt = now;
    this._paramDirty = false;
    const target = this.musicTarget;
    if (this.graph && this.ctx) {
      const t = this.ctx.currentTime;
      try {
        this.musicGain.gain.setTargetAtTime(target, t, 0.14);
        this.filterNode.frequency.setTargetAtTime(this._targetCutoff, t, 0.14);
        if (this.musicPan) this.musicPan.pan.setTargetAtTime(this._targetPan, t, 0.09);
        this.masterGain.gain.setTargetAtTime(this.mutedFlag ? 0 : 0.86, t, 0.05);
      } catch {}
    } else {
      // Plain element fallback. Smoothing is limited but still avoids jumps.
      try { this.audio.volume = clamp(target, 0, 1); } catch {}
    }
  }

  setMuted(value) {
    this.mutedFlag = !!value;
    if (this.graph && this.ctx) {
      try {
        this.masterGain.gain.setTargetAtTime(this.mutedFlag ? 0 : 0.86, this.ctx.currentTime, 0.05);
      } catch {}
    }
    this._refreshMusicTarget();
    if (!(this.graph && this.ctx) && this.audio) this._applyParams(true);
    return this.mutedFlag;
  }

  toggleMuted() {
    return this.setMuted(!this.mutedFlag);
  }

  // ---------- Custom Spotify preview queue (same single audio element + graph) ----------
  _sanitizeCustom(data) {
    if (!data || !Array.isArray(data.tracks)) return null;
    const tracks = [];
    for (const t of data.tracks) {
      if (!t || typeof t.preview !== 'string' || !/^https?:\/\//.test(t.preview)) continue;
      tracks.push({
        title: String(t.title || 'Untitled').slice(0, 140),
        subtitle: String(t.subtitle || '').slice(0, 160),
        preview: t.preview,
      });
      if (tracks.length >= 100) break;
    }
    if (!tracks.length) return null;
    return {
      kind: ['track', 'album', 'playlist'].includes(data.kind) ? data.kind : 'track',
      id: String(data.id || '').slice(0, 40),
      title: String(data.title || 'Spotify').slice(0, 140),
      subtitle: String(data.subtitle || '').slice(0, 160),
      cover: typeof data.cover === 'string' && /^https?:\/\//.test(data.cover) ? data.cover : '',
      tracks,
    };
  }

  setCustom(data) {
    const clean = this._sanitizeCustom(data);
    if (!clean) return null;
    this._ensureElement();
    this.custom = clean;
    this.customIndex = 0;
    this._loadFailures = 0;
    this._applyCustomTrack(true);
    this._refreshMusicTarget();
    return clean;
  }

  clearCustom() {
    if (!this.custom) return;
    this.custom = null;
    this.customIndex = 0;
    this._loadFailures = 0;
    const el = this.audio;
    if (!el) return;
    try {
      el.loop = true;
      el.src = SONG_URL();
      el.load();
      if (this.unlocked) { const p = el.play(); if (p && p.catch) p.catch(() => {}); }
    } catch { /* ignore */ }
    this._refreshMusicTarget();
  }

  _applyCustomTrack(autoplay = true) {
    this._ensureElement();
    const el = this.audio, c = this.custom;
    if (!el || !c) return;
    const track = c.tracks[this.customIndex];
    if (!track) return;
    try {
      el.loop = c.tracks.length === 1;
      el.src = track.preview;
      el.load();
    } catch { /* ignore */ }
    if (autoplay) {
      try {
        const p = el.play();
        if (p && p.catch) p.catch(() => { this.unlocked = false; this._bindRetry(); });
      } catch { /* ignore */ }
    }
  }

  _stepCustom(dir, autoplay) {
    const c = this.custom;
    if (!c) return;
    const n = c.tracks.length;
    if (n <= 1) { this.customIndex = 0; return; }
    this.customIndex = (this.customIndex + dir + n) % n;
    this._applyCustomTrack(autoplay);
  }

  nextCustom() { if (this.custom) { this._loadFailures = 0; this._stepCustom(1, true); } }
  prevCustom() { if (this.custom) { this._loadFailures = 0; this._stepCustom(-1, true); } }

  getCustom() {
    const c = this.custom;
    if (!c) return null;
    return { ...c, index: this.customIndex, track: c.tracks[this.customIndex] || c.tracks[0] };
  }

  getMusicLabel() {
    if (this.mutedFlag) return 'MUTED';
    if (this.custom) {
      const t = this.custom.tracks[this.customIndex] || this.custom.tracks[0];
      const name = (t && t.title ? t.title : this.custom.title).toUpperCase();
      return `CUSTOM · ${name.length > 24 ? name.slice(0, 23) + '…' : name}`;
    }
    if (!this.unlocked || this.musicTarget <= 0.004) return 'SILENT';
    if (!this.scene.active) return 'MENU';
    if (this.scene.phase === 'ended') return 'LOW';
    if (this.scene.songSelf) return 'KANYE MODE';
    if (this.musicTarget >= 0.45) return 'KANYE CLOSE';
    if (this.musicTarget >= 0.18) return 'KANYE NEAR';
    return 'KANYE FAR';
  }

  getLevel() {
    if (this.mutedFlag || this.musicTarget <= 0.01) return 'off';
    if (this.scene.songSelf || this.musicTarget >= 0.45) return 'high';
    if (this.musicTarget >= 0.18) return 'mid';
    return 'low';
  }

  // ---------- SFX ----------
  _noiseBuffer() {
    if (this._noise || !this.ctx) return this._noise;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 2147483648) - 1;
    }
    this._noise = buf;
    return buf;
  }

  _preloadRealSfx() {
    if (typeof fetch !== 'function') return;
    for (const [name, file] of Object.entries(REAL_SFX)) this._loadReal(name, file);
    for (const [kind, file] of Object.entries(REAL_VOICES)) this._loadReal('voice:' + kind, file);
  }

  _loadReal(key, file) {
    if (!this.ctx || this._realBuf.has(key) || this._realLoading.has(key) || this._realFailed.has(key)) return;
    const url = new URL('./sfx/' + file, document.baseURI).href;
    const job = fetch(url)
      .then((res) => { if (!res.ok) throw new Error('sfx ' + res.status); return res.arrayBuffer(); })
      .then((data) => new Promise((resolve, reject) => { this.ctx.decodeAudioData(data, resolve, reject); }))
      .then((buf) => { this._realBuf.set(key, buf); })
      .catch(() => { this._realFailed.add(key); })
      .finally(() => { this._realLoading.delete(key); });
    this._realLoading.set(key, job);
  }

  // StereoPannerNode helper: returns null for centred sounds so the cheap direct path stays.
  _panNode(pan) {
    const ctx = this.ctx;
    const p = clamp(Number(pan) || 0, -1, 1);
    if (Math.abs(p) < 0.02 || !ctx || typeof ctx.createStereoPanner !== 'function') return null;
    try {
      const n = ctx.createStereoPanner();
      n.pan.value = p;
      return n;
    } catch { return null; }
  }

  _playReal(key, gain = 0.6, rate = 1, pan = 0) {
    const ctx = this.ctx;
    const buf = this._realBuf.get(key);
    if (!ctx || !buf) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = clamp(rate, 0.5, 2.0);
      const g = ctx.createGain();
      g.gain.value = clamp(gain, 0, 1.2);
      src.connect(g);
      const pn = this._panNode(pan);
      if (pn) { g.connect(pn); pn.connect(this.sfxGain); } else { g.connect(this.sfxGain); }
      src.start();
      return true;
    } catch { return false; }
  }

  _tone(freq, to, dur, type, vol, delay = 0, pan = 0) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    const f1 = Math.max(20, freq);
    const f2 = Math.max(20, to || freq);
    o.frequency.setValueAtTime(f1, t0);
    if (to && to !== freq) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    const peak = Math.max(0.0002, Math.min(0.22, vol));
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.018, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    const pn = this._panNode(pan);
    if (pn) { g.connect(pn); pn.connect(this.sfxGain); } else { g.connect(this.sfxGain); }
    o.start(t0);
    o.stop(t0 + dur + 0.04);
  }

  _noiseHit(dur, vol, delay, type, f1, f2, q = 0.8, pan = 0) {
    const ctx = this.ctx;
    const buf = this._noiseBuffer();
    if (!buf) return;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = type || 'lowpass';
    flt.frequency.setValueAtTime(Math.max(30, f1 || 900), t0);
    if (f2) flt.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t0 + dur);
    flt.Q.value = q;
    const g = ctx.createGain();
    const peak = Math.max(0.0002, Math.min(0.2, vol));
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(g);
    const pn = this._panNode(pan);
    if (pn) { g.connect(pn); pn.connect(this.sfxGain); } else { g.connect(this.sfxGain); }
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + dur + 0.04);
  }

  // Synthesized roster voices: each Nextbot has its own motif (no copyrighted audio is used).
  _playNextbotVoice(v, prox, pan = 0) {
    const f = +v.f || 160;
    const wave = v.wave || 'sawtooth';
    const dur = +v.dur || 0.2;
    const g = prox * ((+v.gain || 0.18) / 0.18);
    const t = (fr, to, d, ty, vol, delay = 0) => this._tone(fr, to, d, ty, vol * g, delay, pan);
    const n = (d, vol, delay, ty, f1, f2, q) => this._noiseHit(d, vol * g, delay, ty, f1, f2, q, pan);
    switch (v.kind) {
      case 'scream':
        t(f * 0.75, f * 1.9, dur * 0.45, wave, 0.085, 0);
        t(f * 1.9, f * 0.62, dur * 0.6, wave, 0.08, dur * 0.4);
        t(f * 2.02, f * 0.9, dur * 0.5, 'triangle', 0.05, dur * 0.42);
        n(0.3, 0.06, 0, 'bandpass', 1400, 700, 1.1);
        break;
      case 'giggle':
        for (let i = 0; i < 6; i++) {
          const hi = i % 2 ? 1.12 : 1;
          t(f * hi, f * hi * 0.9, dur, 'triangle', 0.1, i * 0.115);
        }
        n(0.5, 0.025, 0, 'highpass', 2400, 3600, 0.6);
        break;
      case 'zip':
        for (let i = 0; i < 6; i++) {
          t(f * (0.7 + i * 0.16), f * (0.9 + i * 0.2), dur, 'square', 0.075, i * 0.06);
        }
        n(0.4, 0.06, 0, 'bandpass', 900, 4200, 1.3);
        t(f * 0.6, f * 2.4, 0.24, 'sawtooth', 0.04, 0.02);
        break;
      case 'whisper':
        n(0.16, 0.095, 0, 'bandpass', 2100, 1300, 2.2);
        n(0.14, 0.08, 0.22, 'bandpass', 1500, 2200, 2.2);
        t(f, f * 0.86, 0.55, 'sine', 0.06, 0);
        break;
      case 'nasal':
        t(f, f * 1.06, dur, 'square', 0.075, 0);
        t(f * 1.08, f * 0.96, dur, 'square', 0.07, dur * 1.15);
        t(f * 0.92, f * 0.8, dur * 1.3, 'square', 0.065, dur * 2.3);
        n(0.16, 0.03, 0, 'bandpass', 1100, 900, 1.4);
        break;
      case 'slur':
        for (let i = 0; i < 4; i++) {
          t(f * (1.25 - i * 0.13), f * (0.9 - i * 0.08), dur, wave, 0.085, i * 0.2);
        }
        n(0.55, 0.075, 0, 'lowpass', 1000, 260, 0.9);
        break;
      case 'bark':
        for (let i = 0; i < 2; i++) {
          t(f * 1.15, f * 0.62, dur, wave, 0.13, i * 0.25);
          n(0.16, 0.09, i * 0.25, 'bandpass', 900, 300, 1.2);
        }
        break;
      case 'sing':
        [1, 1.26, 1.5, 1.26, 1].forEach((r, i) => t(f * r, f * r * 0.99, dur, 'triangle', 0.095, i * 0.15));
        n(0.3, 0.02, 0, 'highpass', 3200, 4200, 0.6);
        break;
      case 'heehee':
        for (let i = 0; i < 4; i++) {
          t(f * (1 + (i % 2) * 0.16), f * (1.28 + (i % 2) * 0.1), dur, 'sine', 0.09, i * 0.135);
        }
        n(0.3, 0.03, 0, 'bandpass', 2600, 1800, 1.6);
        break;
      case 'chant':
        [1, 1.12, 1.5, 1.34].forEach((r, i) => {
          t(f * r, f * r * 0.97, dur, 'triangle', 0.1, i * 0.21);
          n(0.14, 0.035, i * 0.21, 'bandpass', 1300, 900, 1.3);
        });
        break;
      case 'sigma':
        t(f, f * 1.06, dur * 0.5, wave, 0.09, 0);
        t(f * 1.12, f * 0.94, dur * 0.6, wave, 0.085, dur * 0.5);
        t(f * 0.5, f * 0.46, dur * 0.8, 'sine', 0.1, 0);
        n(0.3, 0.05, 0, 'lowpass', 520, 200, 0.8);
        break;
      case 'goofy':
        t(f * 0.8, f * 1.7, dur, 'triangle', 0.1, 0);
        t(f * 1.7, f * 0.7, dur * 1.2, 'triangle', 0.1, dur * 0.85);
        t(f * 1.2, f * 0.9, dur, wave, 0.055, dur * 0.25);
        n(0.26, 0.035, 0, 'bandpass', 1100, 1600, 1.2);
        break;
      case 'creep':
        t(f, f * 0.82, 0.95, 'sine', 0.08, 0);
        t(f * 1.5, f * 1.3, 0.8, 'sine', 0.035, 0.12);
        n(0.55, 0.07, 0, 'bandpass', 1700, 900, 2.4);
        t(f * 0.5, f * 0.48, 1.1, 'triangle', 0.07, 0.1);
        break;
      case 'rage':
        t(f * 0.85, f * 1.5, dur * 0.5, wave, 0.11, 0);
        t(f * 1.15, f * 0.55, dur * 0.7, wave, 0.11, dur * 0.35);
        n(0.5, 0.11, 0, 'lowpass', 1100, 160, 0.8);
        t(f * 0.45, f * 0.4, dur, 'sine', 0.12, 0.02);
        break;
      case 'shriek':
        t(f, f * 1.55, dur * 0.5, wave, 0.075, 0);
        t(f * 1.5, f * 1.1, dur * 0.55, wave, 0.065, dur * 0.4);
        t(f * 2.0, f * 1.7, dur * 0.4, 'sawtooth', 0.045, dur * 0.1);
        n(0.36, 0.06, 0, 'highpass', 2200, 4200, 0.8);
        break;
      case 'drone':
        t(f, f * 0.93, dur * 1.5, wave, 0.11, 0);
        t(f * 2, f * 1.87, dur * 1.4, 'triangle', 0.05, 0.04);
        t(f * 1.5, f * 1.42, dur * 1.2, wave, 0.045, 0.1);
        n(0.7, 0.07, 0, 'lowpass', 340, 110, 0.8);
        break;
      case 'thwip':
        t(f, f * 2.3, dur, 'square', 0.07, 0);
        n(0.12, 0.055, 0, 'highpass', 1800, 4200, 0.8);
        t(f * 1.1, f * 2.5, dur, 'square', 0.06, 0.17);
        n(0.12, 0.05, 0.17, 'highpass', 2000, 4400, 0.8);
        break;
      case 'horn':
        t(f, f * 0.98, dur, wave, 0.09, 0);
        t(f * 1.5, f * 1.48, dur, wave, 0.075, 0);
        t(f * 0.5, f * 0.5, dur * 1.1, 'square', 0.06, 0.02);
        n(0.4, 0.04, 0, 'lowpass', 700, 300, 0.7);
        break;
      case 'boing':
        [1, 1.35, 1.8].forEach((r, i) => {
          t(f * r, f * r * 0.82, dur, 'triangle', 0.1, i * 0.15);
          t(f * r * 1.02, f * r * 0.84, dur * 0.9, 'sine', 0.05, i * 0.15 + 0.01);
        });
        n(0.25, 0.03, 0, 'bandpass', 1300, 900, 1.4);
        break;
      default:
        t(f, f * 1.2, dur, wave, 0.09, 0);
        n(0.25, 0.05, 0, 'bandpass', 1200, 600, 1.2);
        break;
    }
  }

  // prox: 0..1 loudness by distance; pan: -1 (left) .. +1 (right) from the listener's facing.
  // slot: optional per-instance suffix so two Nextbots with the same skin do not share a throttle.
  // KANYE has no separate voice: his sound is the song.mp3 soundtrack channel (see setScene).
  nextbotVoice(id, prox = 1, pan = 0, slot = '') {
    if (!this.ctx || this.mutedFlag || !this.graph) return;
    if (this.ctx.state !== 'running') return;
    if (!(prox > 0.02)) return;
    const p = nextbotById(id);
    const v = p.voice || {};
    if (v.kind === 'song') return;
    const now = performance.now();
    const key = 'nbv:' + p.id + (slot ? ':' + slot : '');
    const panN = clamp(Number(pan) || 0, -1, 1);
    const vfile = REAL_VOICES[v.kind];
    const vkey = 'voice:' + v.kind;
    const rate = clamp(Number(v.rate) || (0.72 + (+v.f || 200) / 760), 0.5, 2.0);
    let buf = null;
    let hold = 1500;
    if (vfile) {
      buf = this._realBuf.get(vkey) || null;
      if (buf) {
        // Long real clips (the OBUNGA president speech) run to the end before they can restart.
        const dur = (buf.duration || 1) / rate;
        hold = Math.max(1500, dur * 900 + 250);
      } else {
        if (!this._realFailed.has(vkey)) this._loadReal(vkey, vfile);
        return; // wait for the real recording instead of the synthesized placeholder
      }
    }
    if (now - (this._sfxLast[key] || 0) < hold) return;
    this._sfxLast[key] = now;
    const volume = clamp(prox, 0, 1);
    try {
      if (buf) {
        const vol = clamp(volume * (v.vol ?? 0.62), 0, 1);
        if (this._playReal(vkey, vol, rate, panN)) return;
      }
      this._playNextbotVoice(v, volume, panN);
    } catch { /* never break audio */ }
  }

  sfx(name, pan = 0) {
    if (!this.ctx || this.mutedFlag || !this.graph) return;
    if (this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this._sfxLast[name] || 0) < 42) return;
    this._sfxLast[name] = now;
    const panN = clamp(Number(pan) || 0, -1, 1);
    const realFile = REAL_SFX[name];
    if (realFile) {
      if (this._realBuf.has(name)) {
        if (this._playReal(name, REAL_GAIN[name] ?? 0.6, REAL_RATE[name] || 1, panN)) return;
      } else if (!this._realFailed.has(name)) {
        this._loadReal(name, realFile);
      }
    }
    try {
      switch (name) {
        case 'orb':
          this._tone(880, 880, 0.16, 'triangle', 0.075, 0);
          this._tone(1318.5, 1318.5, 0.2, 'sine', 0.06, 0.055);
          this._tone(2637, 2637, 0.12, 'sine', 0.022, 0.1);
          break;
        case 'orb-complete':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
            this._tone(f, f, 0.34, 'triangle', 0.065, i * 0.065);
            this._tone(f * 2, f * 2, 0.2, 'sine', 0.018, i * 0.065 + 0.01);
          });
          this._noiseHit(0.45, 0.025, 0.2, 'highpass', 5200, 7000, 0.5);
          break;
        case 'power':
          [392, 523.25, 659.25, 783.99].forEach((f, i) => {
            this._tone(f, f * 1.01, 0.2, 'triangle', 0.06, i * 0.048);
          });
          this._tone(783.99, 1567.98, 0.32, 'sine', 0.028, 0.15);
          break;
        case 'infect':
          this._tone(190, 48, 0.55, 'sawtooth', 0.085, 0);
          this._tone(96, 55, 0.6, 'triangle', 0.11, 0.01);
          this._noiseHit(0.42, 0.075, 0, 'lowpass', 700, 140, 0.9);
          this._noiseHit(0.2, 0.03, 0.12, 'bandpass', 1900, 500, 1.4);
          break;
        case 'slam':
          this._tone(104, 32, 0.52, 'sine', 0.18, 0);
          this._tone(60, 40, 0.4, 'triangle', 0.09, 0.01);
          this._noiseHit(0.36, 0.1, 0, 'lowpass', 420, 90, 0.8);
          break;
        case 'lunge':
          this._noiseHit(0.26, 0.09, 0, 'bandpass', 600, 2400, 1.2);
          this._tone(170, 82, 0.22, 'sawtooth', 0.028, 0);
          break;
        case 'frenzy':
          this._tone(88, 148, 0.28, 'sawtooth', 0.05, 0);
          this._tone(132, 198, 0.3, 'triangle', 0.05, 0.07);
          this._noiseHit(0.42, 0.055, 0, 'bandpass', 480, 1800, 1.1);
          break;
        case 'locker':
          this._tone(148, 120, 0.07, 'square', 0.045, 0);
          this._tone(238, 190, 0.09, 'triangle', 0.075, 0.045);
          this._noiseHit(0.1, 0.05, 0.02, 'bandpass', 2700, 1300, 1.5);
          break;
        case 'locker-exit':
          this._tone(210, 320, 0.06, 'triangle', 0.065, 0);
          this._tone(330, 300, 0.08, 'square', 0.03, 0.05);
          this._noiseHit(0.08, 0.035, 0.01, 'highpass', 2400, 3400, 0.7);
          break;
        case 'shieldbreak':
          this._tone(1568, 1568, 0.22, 'triangle', 0.06, 0);
          this._tone(2093, 1400, 0.28, 'sine', 0.045, 0.03);
          this._noiseHit(0.26, 0.045, 0, 'highpass', 4200, 2500, 0.6);
          break;
        case 'win-humans':
          [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
            this._tone(f, f, 0.62, 'triangle', 0.062, i * 0.085);
            this._tone(f * 0.5, f * 0.5, 0.7, 'sine', 0.035, i * 0.085);
          });
          this._tone(1318.5, 1318.5, 0.8, 'sine', 0.04, 0.5);
          break;
        case 'win-nextbots':
          [233.08, 185, 146.83, 110, 82.41].forEach((f, i) => {
            this._tone(f, f * 0.94, 0.5, 'sawtooth', 0.05, i * 0.11);
            this._tone(f * 0.5, f * 0.5, 0.6, 'triangle', 0.075, i * 0.11);
          });
          this._tone(64, 36, 0.9, 'sine', 0.14, 0.5);
          this._noiseHit(0.7, 0.045, 0.5, 'lowpass', 480, 80, 0.7);
          break;
        case 'round-start':
          this._tone(130.81, 110, 0.3, 'triangle', 0.075, 0);
          this._tone(110, 98, 0.42, 'triangle', 0.07, 0.2);
          this._tone(659.25, 987.77, 0.35, 'sine', 0.025, 0.32);
          break;
        case 'join':
          this._tone(660, 880, 0.09, 'sine', 0.045, 0);
          this._tone(1320, 1320, 0.1, 'sine', 0.025, 0.06);
          break;
        case 'click':
          this._tone(1080, 920, 0.035, 'triangle', 0.035, 0);
          break;
        case 'custom':
          this._tone(280, 860, 0.1, 'square', 0.028, 0);
          this._noiseHit(0.12, 0.045, 0.04, 'bandpass', 1600, 600, 1.6);
          this._tone(720, 190, 0.16, 'sawtooth', 0.04, 0.12);
          this._tone(440, 880, 0.2, 'sine', 0.035, 0.24);
          break;
        case 'gmod-death':
          // Source-engine style death: blunt hit thud, short pained grunt and a falling low tone.
          this._tone(160, 58, 0.3, 'sawtooth', 0.085, 0);
          this._tone(98, 46, 0.42, 'triangle', 0.13, 0.02);
          this._noiseHit(0.3, 0.13, 0, 'lowpass', 700, 120, 0.7);
          this._tone(360, 150, 0.15, 'sawtooth', 0.045, 0.03);
          this._tone(190, 52, 1.05, 'sine', 0.06, 0.22);
          this._noiseHit(0.5, 0.03, 0.3, 'lowpass', 320, 80, 0.8);
          break;
        case 'crowbar-swing':
          this._noiseHit(0.16, 0.075, 0, 'bandpass', 700, 2900, 1.4);
          this._tone(260, 170, 0.14, 'triangle', 0.025, 0.02);
          break;
        case 'crowbar-clang':
          this._tone(1320, 780, 0.2, 'triangle', 0.05, 0);
          this._tone(2140, 1500, 0.16, 'sine', 0.03, 0.01);
          this._noiseHit(0.1, 0.06, 0, 'highpass', 2600, 1800, 1.2);
          break;
        case 'respawn':
          this._tone(74, 138, 0.45, 'sawtooth', 0.075, 0);
          this._tone(148, 196, 0.36, 'triangle', 0.05, 0.14);
          this._noiseHit(0.42, 0.06, 0, 'lowpass', 600, 1600, 0.9);
          break;
        case 'error':
          this._tone(150, 145, 0.1, 'square', 0.045, 0);
          this._tone(135, 125, 0.12, 'square', 0.04, 0.13);
          break;
        default:
          break;
      }
    } catch {
      // Never let audio break the game loop.
    }
  }
}
