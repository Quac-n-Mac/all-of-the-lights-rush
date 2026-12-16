// Community Nextbot roster (21): ids, names, original Nextbot images and voice profiles. OBUNGA and KANYE use real audio.
// Each img is the real Nextbot image sourced from the public Nextbot wiki pages; voices are synthesized in audio.js.
export const NEXTBOTS = [
  {
    id: 'obunga', name: 'OBUNGA', tag: 'THE ORIGINAL NIGHTMARE', rarity: 'ICONIC',
    // Real proximity clip: "Hello, this is your former president Barack Obama... I know how to beatbox".
    img: './assets/nextbots/obunga.webp', voice: { kind: 'president', f: 200, rate: 1.0, vol: 0.95 },
  },
  {
    // The OG song.mp3 belongs to KANYE only. His voice is the soundtrack channel (see audio.js setScene).
    id: 'kanye', name: 'KANYE WEST', tag: 'THE OG NEXTBOT · ALL OF THE LIGHTS', rarity: 'ICONIC',
    img: './assets/nextbots/kanye.webp', voice: { kind: 'song' },
  },
  {
    id: 'munci', name: 'ANGRY MUNCI', tag: 'TUNNEL CHASER', rarity: 'ICONIC',
    img: './assets/nextbots/munci.webp', voice: { kind: 'rage', f: 96, wave: 'sawtooth', dur: 0.5, gain: 0.2 },
  },
  {
    id: 'happy', name: 'HAPPY', tag: 'SMILE THROUGH IT', rarity: 'ICONIC',
    img: './assets/nextbots/happy.webp', voice: { kind: 'giggle', f: 420, wave: 'triangle', dur: 0.16, gain: 0.16 },
  },
  {
    id: 'sanic', name: 'SANIC HEGEHHOG', tag: 'GOTTA GO FAST', rarity: 'ICONIC',
    img: './assets/nextbots/sanic.webp', voice: { kind: 'zip', f: 760, wave: 'square', dur: 0.07, gain: 0.11 },
  },
  {
    id: 'selene', name: 'SELENE DELGADO', tag: 'WEATHER REPORT DANGER', rarity: 'ICONIC',
    img: './assets/nextbots/selene.webp', voice: { kind: 'whisper', f: 210, wave: 'sine', dur: 0.32, gain: 0.16 },
  },
  {
    id: 'nerd', name: 'NERD', tag: 'WELL ACTUALLY…', rarity: 'POPULAR',
    img: './assets/nextbots/nerd.webp', voice: { kind: 'nasal', f: 250, wave: 'square', dur: 0.2, gain: 0.13 },
  },
  {
    id: 'quandale', name: 'QUANDALE DINGLE', tag: 'SLURRED SCREAM', rarity: 'ICONIC',
    img: './assets/nextbots/quandale.webp', voice: { kind: 'slur', f: 118, wave: 'sawtooth', dur: 0.24, gain: 0.2 },
  },
  {
    id: 'speed', name: 'ISHOWSPEED', tag: 'BARK AT THE MOON', rarity: 'ICONIC',
    img: './assets/nextbots/speed.webp', voice: { kind: 'bark', f: 122, wave: 'sawtooth', dur: 0.15, gain: 0.22 },
  },
  {
    id: 'rosalia', name: 'ROSALÍA', tag: 'MOTO MOTO', rarity: 'POPULAR',
    img: './assets/nextbots/rosalia.webp', voice: { kind: 'sing', f: 330, wave: 'triangle', dur: 0.3, gain: 0.15 },
  },
  {
    id: 'mj', name: 'MICHAEL JACKSON', tag: 'HEE-HEE', rarity: 'ICONIC',
    img: './assets/nextbots/mj.webp', voice: { kind: 'heehee', f: 520, wave: 'sine', dur: 0.11, gain: 0.15 },
  },
  {
    id: 'hamood', name: 'HAMOOD HABIBI', tag: 'HABIBI DANCE', rarity: 'POPULAR',
    img: './assets/nextbots/hamood.webp', voice: { kind: 'chant', f: 280, wave: 'triangle', dur: 0.2, gain: 0.15 },
  },
  {
    id: 'bateman', name: 'PATRICK BATEMAN', tag: 'SIGMA CHASE', rarity: 'ICONIC',
    img: './assets/nextbots/bateman.webp', voice: { kind: 'sigma', f: 86, wave: 'sawtooth', dur: 0.46, gain: 0.17 },
  },
  {
    id: 'goofy', name: 'GOOFY AHH', tag: 'WALK SOUND', rarity: 'POPULAR',
    img: './assets/nextbots/goofy.webp', voice: { kind: 'goofy', f: 190, wave: 'triangle', dur: 0.2, gain: 0.17 },
  },
  {
    id: 'jenny', name: 'JENNY GAMEZ', tag: 'CREEPYPASTA CLASSIC', rarity: 'ICONIC',
    img: './assets/nextbots/jenny.webp', voice: { kind: 'creep', f: 140, wave: 'sine', dur: 0.42, gain: 0.17 },
  },
  {
    id: 'rage', name: 'RAGE MUNCI', tag: 'RED-LINE TUNNEL', rarity: 'POPULAR',
    img: './assets/nextbots/rage.webp', voice: { kind: 'rage', f: 74, wave: 'sawtooth', dur: 0.62, gain: 0.22 },
  },
  {
    id: 'trauma', name: 'TRAUMA', tag: 'WHITE-HOT PANIC', rarity: 'POPULAR',
    img: './assets/nextbots/trauma.webp', voice: { kind: 'shriek', f: 620, wave: 'sawtooth', dur: 0.42, gain: 0.14 },
  },
  {
    id: 'terminus', name: 'TERMINUS', tag: 'SLOW BUT CERTAIN', rarity: 'POPULAR',
    img: './assets/nextbots/terminus.webp', voice: { kind: 'drone', f: 52, wave: 'sawtooth', dur: 0.7, gain: 0.22 },
  },
  {
    id: 'spooder', name: 'SPOODERMAN', tag: 'WEB-SLINGER', rarity: 'POPULAR',
    img: './assets/nextbots/spooder.webp', voice: { kind: 'thwip', f: 340, wave: 'square', dur: 0.08, gain: 0.12 },
  },
  {
    id: 'baller', name: 'BALLER', tag: 'CROSSOVER CHAMP', rarity: 'POPULAR',
    img: './assets/nextbots/baller.webp', voice: { kind: 'horn', f: 180, wave: 'sawtooth', dur: 0.34, gain: 0.16 },
  },
  {
    id: 'yoshie', name: 'YOSHIE', tag: 'BACKROOMS HILL', rarity: 'POPULAR',
    img: './assets/nextbots/yoshie.webp', voice: { kind: 'boing', f: 260, wave: 'triangle', dur: 0.16, gain: 0.16 },
  },
];

export const NEXTBOT_IDS = NEXTBOTS.map((n) => n.id);
export const DEFAULT_NEXTBOT_ID = 'obunga';

export function nextbotById(id) {
  if (typeof id === 'string') {
    const hit = NEXTBOTS.find((n) => n.id === id);
    if (hit) return hit;
  }
  return NEXTBOTS[0];
}

export function sanitizeNextbotId(id) {
  return typeof id === 'string' && NEXTBOT_IDS.includes(id) ? id : DEFAULT_NEXTBOT_ID;
}
