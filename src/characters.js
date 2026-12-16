// GMod / Half-Life style playable character roster. Original low-poly reinterpretations built
// from the shared human actor geometry (no Valve assets are shipped).
export const CHARACTERS = [
  {
    id: 'citizen-blue', name: 'CITIZEN // BLUE', game: 'HALF-LIFE 2', tag: 'THE DEFAULT NOBODY', isDefault: true,
    pal: { jacket: 0x2c5fa8, trim: 0xb9d5ef, pants: 0x22324a, shoe: 0x1b1e24, pack: 0x202733, hue: 21 },
    skin: 0xf0c3a0, hair: 0x2c1e16, style: 0, noPack: true,
  },
  {
    id: 'gordon', name: 'GORDON FREEMAN', game: 'HALF-LIFE 2', tag: 'THE ONE FREE MAN',
    pal: { jacket: 0xd06a22, trim: 0x2c2f35, pants: 0x2e3138, shoe: 0x16181c, pack: 0x2c2f35, hue: 22 },
    skin: 0xe8b892, hair: 0x3a2a1e, style: 0, glasses: true, beard: true, noPack: true,
  },
  {
    id: 'barney', name: 'BARNEY CALHOUN', game: 'HALF-LIFE 2', tag: 'ABOUT THAT BEER',
    pal: { jacket: 0x2f4f86, trim: 0xd9b14a, pants: 0x1f2838, shoe: 0x171a20, pack: 0x1f2838, hue: 23 },
    skin: 0xf0c3a0, hair: 0x4a3322, style: 1, noPack: true,
  },
  {
    id: 'kleiner', name: 'ISAAC KLEINER', game: 'HALF-LIFE 2', tag: 'LAMARR!',
    pal: { jacket: 0xdedcd4, trim: 0xb5d6ea, pants: 0x4b4338, shoe: 0x25201b, pack: 0x4b4338, hue: 24 },
    skin: 0xe9bfa0, hair: 0xb9b5ad, style: 0, glasses: true, labcoat: true, noPack: true,
  },
  {
    id: 'alyx', name: 'ALYX VANCE', game: 'HALF-LIFE 2', tag: 'DOG, STAY',
    pal: { jacket: 0x3d3330, trim: 0xb83a2c, pants: 0x2b2d38, shoe: 0x1b1c22, pack: 0x2a2422, hue: 25 },
    skin: 0xc98f68, hair: 0x1f1712, style: 2, noPack: true,
  },
  {
    id: 'eli', name: 'ELI VANCE', game: 'HALF-LIFE 2', tag: 'THE RESISTANCE',
    pal: { jacket: 0x6f5a42, trim: 0xd8c7a8, pants: 0x37322b, shoe: 0x201d18, pack: 0x37322b, hue: 26 },
    skin: 0x9a6844, hair: 0x9a958c, style: 0, beard: true, noPack: true,
  },
  {
    id: 'breen', name: 'WALLACE BREEN', game: 'HALF-LIFE 2', tag: 'WELCOME TO CITY 17',
    pal: { jacket: 0x3b3e46, trim: 0xb8c4d0, pants: 0x2a2d34, shoe: 0x15171b, pack: 0x2a2d34, hue: 27 },
    skin: 0xe7bfa4, hair: 0xd8d4cc, style: 0, suit: true, noPack: true,
  },
  {
    id: 'mossman', name: 'JUDITH MOSSMAN', game: 'HALF-LIFE 2', tag: 'FOR SCIENCE',
    pal: { jacket: 0xe5e3dc, trim: 0x7f93a8, pants: 0x2c2e36, shoe: 0x1b1c22, pack: 0x2c2e36, hue: 28 },
    skin: 0xeac2a4, hair: 0x3b2b21, style: 0, labcoat: true, noPack: true,
  },
  {
    id: 'gman', name: 'G-MAN', game: 'HALF-LIFE 2', tag: 'TIME TO CHOOSE',
    pal: { jacket: 0x72777d, trim: 0x2f333a, pants: 0x4b5057, shoe: 0x17191d, pack: 0x4b5057, hue: 29 },
    skin: 0xdfb797, hair: 0x2a2320, style: 0, suit: true, noPack: true,
  },
  {
    id: 'grigori', name: 'FATHER GRIGORI', game: 'HALF-LIFE 2', tag: 'THE LORD IS MY SHEPHERD',
    pal: { jacket: 0x26262a, trim: 0xd9d2bd, pants: 0x1f1f24, shoe: 0x131316, pack: 0x1f1f24, hue: 30 },
    skin: 0xdcb08c, hair: 0x2d2722, style: 0, beard: true, noPack: true,
  },
  {
    id: 'magnusson', name: 'ARNE MAGNUSSON', game: 'HALF-LIFE 2', tag: 'MICROWAVE CASSEROLE',
    pal: { jacket: 0xdad8d0, trim: 0xc9862c, pants: 0x3d3d3a, shoe: 0x1c1c1c, pack: 0x3d3d3a, hue: 31 },
    skin: 0xe6bca0, hair: 0xbcb8b0, style: 0, labcoat: true, beard: true, noPack: true,
  },
  {
    id: 'odessa', name: 'ODESSA CUBBAGE', game: 'HALF-LIFE 2', tag: 'COLONEL, SIR',
    pal: { jacket: 0x5a6b4c, trim: 0x2e3d2a, pants: 0x3a4432, shoe: 0x1c1f18, pack: 0x3a4432, hue: 32 },
    skin: 0xe5b995, hair: 0x5b4630, style: 1, beard: true, noPack: true,
  },
  {
    id: 'metrocop', name: 'CIVIL PROTECTION', game: 'HALF-LIFE 2', tag: 'PICK UP THAT CAN',
    pal: { jacket: 0x46536b, trim: 0xe9eef3, pants: 0x232a38, shoe: 0x13161c, pack: 0x232a38, hue: 33 },
    skin: 0xe9bfa0, hair: 0x1a1613, style: 1, mask: true, noPack: true,
  },
  {
    id: 'combine', name: 'COMBINE SOLDIER', game: 'HALF-LIFE 2', tag: 'OUTBREAK. OUTBREAK. OUTBREAK.',
    pal: { jacket: 0x585e66, trim: 0xb83a2a, pants: 0x2c3037, shoe: 0x14161a, pack: 0x2c3037, hue: 34 },
    skin: 0xd9b291, hair: 0x1a1613, style: 1, helmet: true, mask: true, noPack: true,
  },
  {
    id: 'elite', name: 'OVERWATCH ELITE', game: 'HALF-LIFE 2', tag: 'WHITE ARMOUR',
    pal: { jacket: 0xdfe3e6, trim: 0xd23a2a, pants: 0x2c3036, shoe: 0x14161a, pack: 0x2c3036, hue: 35 },
    skin: 0xd9b291, hair: 0x1a1613, style: 1, helmet: true, mask: true, noPack: true,
  },
  {
    id: 'hecu', name: 'HECU MARINE', game: 'HALF-LIFE', tag: 'BLACK OPS GRUNT',
    pal: { jacket: 0x4d5b3d, trim: 0x222c1e, pants: 0x39442f, shoe: 0x1a1d15, pack: 0x39442f, hue: 36 },
    skin: 0xd8aa86, hair: 0x241c15, style: 1, helmet: true, noPack: true,
  },
  {
    id: 'vortigaunt', name: 'VORTIGAUNT', game: 'HALF-LIFE 2', tag: 'THE VORTESSENCE',
    pal: { jacket: 0x7d4a34, trim: 0xe4c04a, pants: 0x4f2e22, shoe: 0x2a1812, pack: 0x4f2e22, hue: 37 },
    skin: 0x8e5b3d, hair: 0x2a1812, style: 0, vort: true, bald: true, beard: true, noPack: true,
  },
  {
    id: 'scientist', name: 'HL1 SCIENTIST', game: 'HALF-LIFE', tag: 'HELLO, GORDON',
    pal: { jacket: 0xe2e0d8, trim: 0x9fb5c7, pants: 0x4a453c, shoe: 0x221e1a, pack: 0x4a453c, hue: 38 },
    skin: 0xe8be9e, hair: 0x8c6a42, style: 0, glasses: true, labcoat: true, bald: true, noPack: true,
  },
];

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);
export const DEFAULT_CHARACTER_ID = 'citizen-blue';

export function characterById(id) {
  if (typeof id === 'string') {
    const hit = CHARACTERS.find((c) => c.id === id);
    if (hit) return hit;
  }
  return CHARACTERS[0];
}

export function sanitizeCharacterId(id) {
  return typeof id === 'string' && CHARACTER_IDS.includes(id) ? id : DEFAULT_CHARACTER_ID;
}
