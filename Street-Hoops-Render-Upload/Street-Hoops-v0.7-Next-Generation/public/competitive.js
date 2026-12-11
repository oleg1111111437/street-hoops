// Shared cosmetic catalogue and division rules. Cosmetics never enter simulation.
export const DIVISIONS = [
  'Bronze III',
  'Bronze II',
  'Bronze I',
  'Silver III',
  'Silver II',
  'Silver I',
  'Gold III',
  'Gold II',
  'Gold I',
  'Platinum III',
  'Platinum II',
  'Platinum I',
  'Diamond III',
  'Diamond II',
  'Diamond I',
  'Elite',
  'Superstar',
  'Legend',
];
export function division(rp) {
  return DIVISIONS[Math.min(17, Math.max(0, Math.floor(rp / 100)))];
}
export const ITEMS = [
  {
    id: 'street',
    name: 'Street Legend',
    slot: 'skin',
    rarity: 'Epic',
    price: 3500,
    style: { jersey: '#e3c28f', shorts: '#26313e', trim: '#f1e5d1', shoe: '#cfb275' },
  },
  {
    id: 'neon',
    name: 'Neon Samurai',
    slot: 'skin',
    rarity: 'Legendary',
    price: 7500,
    style: { jersey: '#2d293f', shorts: '#171c30', trim: '#66f3d9', shoe: '#f18baa' },
  },
  {
    id: 'phantom',
    name: 'Urban Phantom',
    slot: 'skin',
    rarity: 'Epic',
    price: 3500,
    style: { jersey: '#393c49', shorts: '#23242c', trim: '#bcc5d4', shoe: '#9b9eae' },
  },
  {
    id: 'gold',
    name: 'Golden Champion',
    slot: 'skin',
    rarity: 'Mythic',
    price: 15000,
    style: { jersey: '#c8a05a', shorts: '#161923', trim: '#fff1ba', shoe: '#f0c66c' },
  },
  {
    id: 'barca',
    name: 'Barcelona Street',
    slot: 'skin',
    rarity: 'Rare',
    price: 750,
    style: { jersey: '#8d3650', shorts: '#324562', trim: '#dfac65' },
  },
  {
    id: 'retro',
    name: 'Retro League',
    slot: 'skin',
    rarity: 'Rare',
    price: 750,
    style: { jersey: '#eee3d1', shorts: '#324f63', trim: '#d06351' },
  },
  // Original, stylised public-figure caricatures: visual only, never simulation modifiers.
  {
    id: 'putin',
    name: 'Vladimir Putin',
    collection: 'public-figures',
    slot: 'skin',
    rarity: 'Epic',
    price: 1000,
    style: {
      face: 'putin',
      skin: '#e3b39c',
      hair: '#a49a87',
      hairStyle: 'fade',
      beard: false,
      jersey: '#294a67',
      shorts: '#26313e',
      trim: '#edf1ee',
      shoe: '#ded9d1',
    },
  },
  {
    id: 'sanchez',
    name: 'Pedro Sánchez',
    collection: 'public-figures',
    slot: 'skin',
    rarity: 'Epic',
    price: 1000,
    style: {
      face: 'sanchez',
      skin: '#ce9b78',
      hair: '#332b28',
      hairStyle: 'crop',
      beard: false,
      jersey: '#9a2c39',
      shorts: '#292b38',
      trim: '#f0d7ae',
      shoe: '#e4ded5',
    },
  },
  {
    id: 'trump',
    name: 'Donald Trump',
    collection: 'public-figures',
    slot: 'skin',
    rarity: 'Epic',
    price: 1000,
    style: {
      face: 'trump',
      skin: '#e2ad84',
      hair: '#d8ba72',
      hairStyle: 'high',
      beard: false,
      jersey: '#334978',
      shorts: '#293447',
      trim: '#f1e8de',
      shoe: '#f4e3bf',
    },
  },
  {
    id: 'macron',
    name: 'Emmanuel Macron',
    collection: 'public-figures',
    slot: 'skin',
    rarity: 'Epic',
    price: 1000,
    style: {
      face: 'macron',
      skin: '#dfab92',
      hair: '#51453a',
      hairStyle: 'crop',
      beard: false,
      jersey: '#405a8a',
      shorts: '#273447',
      trim: '#f0f0eb',
      shoe: '#e5e9f1',
    },
  },
  {
    id: 'classic',
    name: 'Classic Leather',
    slot: 'ball',
    rarity: 'Common',
    price: 500,
    style: { ball: '#c57b43', seam: '#3e2926' },
  },
  {
    id: 'blackgold',
    name: 'Black & Gold',
    slot: 'ball',
    rarity: 'Rare',
    price: 750,
    style: { ball: '#252936', seam: '#d9af5d' },
  },
  {
    id: 'ice',
    name: 'Glacier',
    slot: 'ball',
    rarity: 'Epic',
    price: 2000,
    style: { ball: '#8cd0e2', seam: '#264b7c' },
  },
  {
    id: 'galaxy',
    name: 'Galaxy',
    slot: 'ball',
    rarity: 'Epic',
    price: 2000,
    style: { ball: '#7450a0', seam: '#dec6fa' },
  },
  {
    id: 'jersey',
    name: 'Varsity Cream',
    slot: 'jersey',
    rarity: 'Rare',
    price: 750,
    style: { jersey: '#e9e5d7' },
  },
  {
    id: 'sneakers',
    name: 'Crimson High Tops',
    slot: 'shoe',
    rarity: 'Rare',
    price: 1500,
    style: { shoe: '#a83d43' },
  },
  {
    id: 'headband',
    name: 'White Headband',
    slot: 'headband',
    rarity: 'Common',
    price: 250,
    style: { headband: '#eee9df' },
  },
  {
    id: 'sleeve',
    name: 'Carbon Sleeve',
    slot: 'sleeve',
    rarity: 'Common',
    price: 250,
    style: { sleeve: '#303745' },
  },
  {
    id: 'legend',
    name: 'Legendary League',
    slot: 'ball',
    rarity: 'Legendary',
    price: 0,
    rank: 1700,
    style: { ball: '#d6af57', seam: '#f9edc3' },
  },
];
export const COSMETIC_SLOTS = /** @type {const} */ ([
  'skin',
  'jersey',
  'shoe',
  'headband',
  'sleeve',
  'ball',
]);
export const HAIR_STYLES = ['crop', 'bald', 'high', 'fade'];

export function appearance(raw = {}) {
  const base = {
    skin: '#a96440',
    hair: '#241c1c',
    jersey: '#e8f4ed',
    shorts: '#263b43',
    shoe: '#effcf4',
    trim: '#23d9b8',
    hairStyle: 'crop',
    beard: false,
  };
  for (const k of ['skin', 'hair', 'jersey', 'shorts', 'shoe', 'trim'])
    if (typeof raw[k] === 'string' && /^#[a-f0-9]{6}$/i.test(raw[k])) base[k] = raw[k];
  if (HAIR_STYLES.includes(raw.hairStyle)) base.hairStyle = raw.hairStyle;
  base.beard = raw.beard === true;
  return base;
}
export function equippedStyle(p) {
  let s = appearance(p?.appearance);
  for (const slot of COSMETIC_SLOTS) {
    let id = p?.equipped?.[slot],
      item = ITEMS.find((i) => i.id === id && i.slot === slot);
    if (item && p.inventory.includes(id)) Object.assign(s, item.style);
  }
  return s;
}
