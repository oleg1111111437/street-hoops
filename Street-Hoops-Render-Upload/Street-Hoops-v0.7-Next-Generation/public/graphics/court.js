import { COURT } from '../shared/game/config.js';
import { PI, TAU, courtGeometry } from './geometry.js';

export const THEMES = {
  tokyo: {
    name: 'Neon Tokyo',
    tag: 'ROOFTOP / NIGHT',
    sky: '#171a38',
    floor: '#273b52',
    paint: '#455079',
    line: '#d8ebff',
    accent: '#46e9ec',
    accent2: '#ff538f',
    wall: '#252845',
    light: '#9cc2ff',
    ground: '#202539',
  },
  brooklyn: {
    name: 'Brooklyn Street',
    tag: 'STREET / GOLDEN HOUR',
    sky: '#f6aa82',
    floor: '#667278',
    paint: '#aa664d',
    line: '#f9e4d4',
    accent: '#f5ab63',
    accent2: '#efcc84',
    wall: '#6b494a',
    light: '#ffe3c3',
    ground: '#5c5556',
  },
  barcelona: {
    name: 'Barcelona Rooftop',
    tag: 'ROOFTOP / SUNSET',
    sky: '#d898a5',
    floor: '#776e75',
    paint: '#976055',
    line: '#fff1d2',
    accent: '#f6c26c',
    accent2: '#e7b5cf',
    wall: '#8c615f',
    light: '#ffddb5',
    ground: '#735f69',
  },
  venice: {
    name: 'Venice Beach',
    tag: 'BEACH / SUNSET',
    sky: '#edbc9a',
    floor: '#5999a5',
    paint: '#c67a54',
    line: '#fff4d8',
    accent: '#ffcf7e',
    accent2: '#ff946e',
    wall: '#787772',
    light: '#ffe5c5',
    ground: '#caa17d',
  },
  underground: {
    name: 'Underground Arena',
    tag: 'INDUSTRIAL / NIGHT',
    sky: '#272d31',
    floor: '#444b4c',
    paint: '#66514c',
    line: '#e6d9c2',
    accent: '#ffb34f',
    accent2: '#c74b37',
    wall: '#343c41',
    light: '#ffcba1',
    ground: '#303639',
  },
  penthouse: {
    name: 'Luxury Penthouse',
    tag: 'SKYLINE / BLUE HOUR',
    sky: '#7182a6',
    floor: '#6d6260',
    paint: '#344453',
    line: '#f4e3c2',
    accent: '#f2d6a0',
    accent2: '#9dbad5',
    wall: '#364c62',
    light: '#e6ecff',
    ground: '#5a6572',
  },
  arena: {
    name: 'Professional Arena',
    tag: 'INDOOR / CHAMPIONSHIP',
    sky: '#1c2531',
    floor: '#b69068',
    paint: '#345c8f',
    line: '#f8ebd4',
    accent: '#58a8ff',
    accent2: '#cddbf1',
    wall: '#253442',
    light: '#f0f3ff',
    ground: '#353844',
  },
  winter: {
    name: 'Winter Court',
    tag: 'SNOW / TWILIGHT',
    sky: '#9eb7d1',
    floor: '#49657d',
    paint: '#708ea3',
    line: '#edf6ff',
    accent: '#b5edff',
    accent2: '#e7b989',
    wall: '#667f9a',
    light: '#deedff',
    ground: '#e1e9ed',
  },
  nyroof: {
    name: 'New York Rooftop',
    tag: 'ROOFTOP / BLUE HOUR',
    sky: '#6f8397',
    floor: '#5d6469',
    paint: '#803f43',
    line: '#efe6d5',
    accent: '#e1b178',
    accent2: '#9cafb9',
    wall: '#4d5158',
    light: '#e5d6c3',
    ground: '#414d59',
  },
  university: {
    name: 'University Arena',
    tag: 'INDOOR / COLLEGE SERIES',
    sky: '#202a38',
    floor: '#c2a17a',
    paint: '#6e263b',
    line: '#f6ead3',
    accent: '#b94d5f',
    accent2: '#e2ba78',
    wall: '#33343d',
    light: '#fff0df',
    ground: '#34343b',
  },
  rain: {
    name: 'Rainy Night Court',
    tag: 'STREET / RAIN',
    sky: '#293846',
    floor: '#394955',
    paint: '#414653',
    line: '#d0dfdf',
    accent: '#9dc9ce',
    accent2: '#e3ae72',
    wall: '#303b47',
    light: '#b8d5ef',
    ground: '#27323d',
  },
  coastal: {
    name: 'Mediterranean Coastal Court',
    tag: 'COAST / MORNING',
    sky: '#98c8de',
    floor: '#749097',
    paint: '#bb8b62',
    line: '#faf4df',
    accent: '#e8c08d',
    accent2: '#5f8c9d',
    wall: '#c0b7a3',
    light: '#fff4db',
    ground: '#b4b29e',
  },
};

/** @param {keyof typeof THEMES} themeKey */
export function buildCourt(themeKey) {
  const t = THEMES[themeKey];
  /** @type {import('./geometry.js').Primitive[]} */
  const objects = [];
  const crowd = [];
  const { add, segment } = courtGeometry(objects);
  /** @param {number[]} p @param {number[]} s @param {string} c */
  let box = (p, s, c, y = 0, g = 0, pattern = 0) => add('box', p, s, c, y, g, pattern);
  /** @param {number[]} a @param {number[]} b */
  let line = (a, b, c = t.line, w = 0.024) => {
    let dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz);
    box(
      [(a[0] + b[0]) / 2, 0.014, (a[1] + b[1]) / 2],
      [w, 0.009, l / 2],
      c,
      Math.atan2(dx, dz),
      0.13,
    );
  };
  /** @param {number} x @param {number} z @param {number} r @param {number} a @param {number} b */
  let arc = (x, z, r, a, b, c = t.line, n = 52) => {
    for (let i = 0; i < n; i++) {
      let p = a + ((b - a) * i) / n,
        q = a + ((b - a) * (i + 1)) / n;
      line(
        [x + Math.cos(p) * r, z + Math.sin(p) * r],
        [x + Math.cos(q) * r, z + Math.sin(q) * r],
        c,
      );
    }
  };
  box([0, -0.34, 0], [12, 0.28, 11], t.ground);
  box([0, -0.055, 0], [7.55, 0.055, 8.0], t.floor, 0, 0, 1);
  box([0, -0.004, -4.18], [2.43, 0.006, 3.54], t.paint);
  for (let x of [-COURT.x, COURT.x]) line([x, COURT.minZ], [x, COURT.maxZ]);
  for (let z of [COURT.minZ, COURT.maxZ]) line([-COURT.x, z], [COURT.x, z]);
  for (let x of [-2.45, 2.45]) line([x, COURT.minZ], [x, COURT.freeThrowZ]);
  line([-2.45, COURT.freeThrowZ], [2.45, COURT.freeThrowZ]);
  arc(0, COURT.freeThrowZ, 1.75, 0, PI);
  arc(0, COURT.freeThrowZ, 1.75, PI, TAU, t.line, 32);
  arc(COURT.hoopX, COURT.hoopZ, COURT.threePointRadius, 0.06, PI - 0.06);
  for (let x of [-6.14, 6.14]) line([x, COURT.minZ], [x, -5.39]);
  arc(COURT.hoopX, COURT.hoopZ, 1.25, 0, PI);
  line([-COURT.x, 7.1], [COURT.x, 7.1], t.accent, 0.04);
  for (let x of [-7.8, 7.8]) {
    box([x, 0.04, 0], [0.12, 0.08, 8.4], t.accent, 0, 0.4);
    for (let z = -8; z <= 8; z += 2) {
      box([x, 0.68, z], [0.045, 0.68, 0.045], t.wall);
      box([x, 1.35, z], [0.055, 0.035, 0.055], t.accent, 0, 0.4);
    }
    box([x, 1.27, 0], [0.025, 0.025, 8], t.accent, 0, 0.2);
    box([x, 0.34, 0], [0.025, 0.025, 8], t.wall);
  }
  // Hoop, support, padding and glass-colored board.
  box([0, 1.65, -7.12], [0.15, 1.65, 0.16], '#334353');
  box([0, 0.53, -7.12], [0.27, 0.53, 0.27], t.accent);
  box([0, 3.44, -6.69], [0.105, 0.1, 0.55], '#7a8c9f');
  box([0, 3.43, COURT.backboardZ - 0.05], [0.96, 0.56, 0.052], '#b4d7e1');
  box([0, 3.43, COURT.backboardZ + 0.019], [0.91, 0.51, 0.015], '#577b8b');
  for (let x of [-0.92, 0.92])
    box([x, 3.43, COURT.backboardZ + 0.044], [0.025, 0.54, 0.017], '#e8f2f4');
  for (let y of [2.91, 3.95])
    box([0, y, COURT.backboardZ + 0.044], [0.94, 0.025, 0.018], '#e8f2f4');
  for (let x of [-0.3, 0.3])
    box([x, 3.22, COURT.backboardZ + 0.047], [0.018, 0.22, 0.02], '#e8f2f4');
  for (let y of [3.0, 3.44]) box([0, y, COURT.backboardZ + 0.047], [0.32, 0.018, 0.02], '#e8f2f4');
  box([COURT.hoopX, COURT.rimY, COURT.hoopZ - 0.27], [0.13, 0.035, 0.18], '#f97642');
  for (let j = 0; j < 32; j++) {
    let a = (j / 32) * TAU,
      b = ((j + 1) / 32) * TAU;
    segment(
      [COURT.hoopX + Math.cos(a) * COURT.rimR, COURT.rimY, COURT.hoopZ + Math.sin(a) * COURT.rimR],
      [COURT.hoopX + Math.cos(b) * COURT.rimR, COURT.rimY, COURT.hoopZ + Math.sin(b) * COURT.rimR],
      0.021,
      '#ff7542',
      0.15,
    );
  }
  // Architectural scenery: seeded skyline, window grids, roof accents and arena lights.
  let seed = 761;
  let rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (
    let j = 0;
    j < (['venice', 'underground', 'arena', 'university', 'coastal'].includes(themeKey) ? 0 : 18);
    j++
  ) {
    let x = (j - 8.5) * 3.9,
      z = -13 - rnd() * 14,
      h = 3 + rnd() * (['tokyo', 'nyroof', 'rain'].includes(themeKey) ? 14 : 7),
      w = 1.2 + rnd() * 0.7;
    let color =
      themeKey === 'tokyo'
        ? j % 3 === 0
          ? '#344367'
          : '#27344f'
        : themeKey === 'brooklyn'
          ? '#765153'
          : '#996f74';
    box([x, h / 2 - 1, z], [w, h / 2, 1.5], color);
    box([x, h - 1, z], [w + 0.08, 0.09, 1.57], t.wall);
    for (let yy = 0.5; yy < h - 1.6; yy += 1.2)
      for (let xx = -w + 0.28; xx < w - 0.1; xx += 0.65) {
        if (rnd() > 0.24)
          box(
            [x + xx, yy, z + 1.51],
            [0.17, 0.29, 0.02],
            rnd() > 0.5 ? t.accent2 : '#526477',
            0,
            themeKey === 'tokyo' ? 0.35 : 0,
          );
      }
    if (j % 3 === 0) box([x, h - 0.97, z + 1.51], [w * 0.83, 0.055, 0.025], t.accent, 0, 0.6);
  }
  for (let x of [-9, 9]) {
    for (let z of [-6, 3]) {
      box([x, 2.4, z], [0.045, 2.4, 0.045], '#4b5360');
      box([x, 4.85, z], [0.55, 0.13, 0.22], '#617087');
      box([x, 4.72, z], [0.48, 0.035, 0.16], '#f5f2d8', 0, 0.9);
    }
    for (let z = -7; z < 6; z += 2.9) {
      box([x, 0.2, z], [0.7, 0.16, 1.1], t.wall);
      box([x, 0.4, z], [0.58, 0.08, 1.04], t.accent2, 0, 0.08);
    }
  }
  if (themeKey === 'tokyo') {
    for (let x of [-9, 9]) {
      box([x, 2, -9], [1.3, 1.05, 0.1], t.wall);
      for (let j = 0; j < 5; j++)
        box(
          [x + (j - 2) * 0.4, 2, -8.88],
          [0.12, 0.7, 0.018],
          j % 2 ? t.accent2 : t.accent,
          0,
          0.8,
        );
    }
  }
  if (['venice', 'coastal'].includes(themeKey)) {
    box([0, -0.52, -23], [32, 0.1, 14], '#5296b4');
    box([0, -0.22, -11], [25, 0.14, 3.8], '#d2b18a');
    for (let j = 0; j < 14; j++) {
      let z = -16 - j * 1.7;
      box([0, -0.38, z], [25, 0.018, 0.045], '#b3d5d8', 0, 0.12);
    }
    for (let x of [-10.7, -6.8, 7.5, 11.3]) {
      let z = -10 - Math.abs(x) * 0.15,
        h = 4.4 + rnd();
      segment([x, 0, z], [x + 0.4, h, z], 0.13, '#9b7955');
      for (let j = 0; j < 8; j++) {
        let a = (j / 8) * TAU;
        segment(
          [x + 0.4, h, z],
          [x + 0.4 + Math.cos(a) * 1.75, h - 0.46, z + Math.sin(a) * 1.75],
          0.13,
          j % 2 ? '#608664' : '#477961',
        );
      }
    }
    add('sphere', [-14, 6, -34], [2.5, 2.5, 2.5], '#ffd9a1', 0, 0.7);
    if (themeKey === 'coastal') {
      for (let x of [-14, -9, 9, 14]) {
        box([x, 1.8, -12], [2, 1.8, 1.3], '#ded4bf');
        box([x, 3.7, -12], [2.2, 0.15, 1.5], '#ad765a');
        for (let j of [-1, 0, 1]) box([x + j * 1.1, 2.5, -10.65], [0.28, 0.6, 0.04], '#65848d');
      }
      for (let j = 0; j < 7; j++) box([(j - 3) * 2.8, 0.18, -9.9], [1.3, 0.28, 0.25], '#d2c8b3');
    }
  }
  if (['underground', 'arena', 'university'].includes(themeKey)) {
    let arena = themeKey !== 'underground';
    box([0, 5, -12], [14, 5, 0.3], t.wall);
    for (let x of [-12, 12]) box([x, 5, -1], [0.3, 5, 11.5], t.wall);
    for (let x = -12; x <= 12; x += 4) {
      box([x, 5, -11.6], [0.26, 5, 0.27], arena ? '#40546a' : '#5c5e59');
      box([x, 8, -2], [0.14, 0.2, 9.3], '#434e5d');
      box([x, 7.75, -1], [0.11, 0.07, 6.7], t.accent, 0, 0.5);
    }
    for (let row = 0; row < (arena ? 5 : 3); row++) {
      let z = -9.2 - row * 0.7,
        y = 0.45 + row * 0.54;
      box([0, y - 0.17, z], [6.8, 0.22, 0.35], t.wall);
      for (let j = 0; j < 17; j++) {
        let x = (j - 8) * 0.77;
        box(
          [x, y + 0.05, z],
          [0.32, 0.11, 0.29],
          themeKey === 'university' ? '#6e263b' : arena ? '#355c91' : '#614b3f',
        );
        if (rnd() > 0.25) {
          let c = ['#405b70', '#c9a175', '#d8ddd8', '#e17d54', '#627e85'][Math.floor(rnd() * 5)];
          crowd.push({
            x,
            y: y + 0.13,
            z,
            color: c,
            skin: rnd() > 0.5 ? '#a46748' : '#d7a480',
            phase: rnd() * TAU,
          });
        }
      }
    }
    if (arena) {
      box([0, 6.5, -11.55], [4, 0.88, 0.12], '#111e33');
      for (let x of [-3.4, 3.4]) box([x, 6.5, -11.39], [0.4, 0.64, 0.04], t.accent, 0, 0.8);
      box([0, 6.52, -11.38], [2.6, 0.12, 0.04], t.accent, 0, 0.9);
      box([0, 6.1, -11.38], [1.7, 0.06, 0.04], t.accent2, 0, 0.55);
    } else {
      for (let y of [5.4, 6.1]) segment([-11.5, y, -10.9], [11.5, y, -10.9], 0.12, '#946d52');
      for (let x of [-8, 8]) box([x, 3.3, -11.55], [1.8, 0.95, 0.08], '#5b4135');
    }
  }
  if (themeKey === 'winter') {
    for (let x of [-8.7, 8.7])
      for (let z = -7; z < 7; z += 2.6) add('sphere', [x, 0.16, z], [0.77, 0.16, 0.9], '#edf5ff');
    for (let x of [-11, -8, 8, 11]) {
      let z = -10.3 - Math.abs(x) * 0.15;
      segment([x, 0, z], [x, 3.5, z], 0.14, '#5e6267');
      for (let j = 0; j < 4; j++) {
        let y = 1.1 + j * 0.73,
          r = 1.2 - j * 0.2;
        add('sphere', [x, y, z], [r, 0.56, r], '#466d70');
        add('sphere', [x, y + 0.28, z], [r * 0.89, 0.35, r * 0.89], '#d9e7ed');
      }
    }
  }
  if (['penthouse', 'nyroof'].includes(themeKey)) {
    for (let x of [-8.7, 8.7]) {
      for (let j = 0; j < 5; j++) {
        let z = -7.4 + j * 3.1;
        box([x, 1.05, z], [0.045, 0.95, 1.45], '#7196aa');
        box([x, 2.02, z], [0.075, 0.045, 1.51], '#d9c19a');
      }
      for (let z of [-5, 1, 6]) {
        box([x * 0.98, 0.4, z], [0.42, 0.4, 0.7], '#9c8b7b');
        add('sphere', [x * 0.98, 1.15, z], [0.48, 0.65, 0.55], '#537e70');
      }
    }
  }
  if (themeKey === 'brooklyn' || themeKey === 'barcelona') {
    let bar = themeKey === 'barcelona';
    for (let side of [-1, 1]) {
      let x = side * 10.8;
      box([x, 2.25, -11.2], [2.45, 2.25, 1.1], bar ? '#b98b78' : '#875a50');
      for (let j = 0; j < 3; j++) {
        let xx = x + (j - 1) * 1.38;
        box([xx, 2.8, -10.08], [0.39, 0.72, 0.035], bar ? '#5c727c' : '#2f4249');
        box([xx, 2, -10.02], [0.48, 0.07, 0.28], t.accent2);
        if (bar) {
          box([xx, 1.8, -9.76], [0.53, 0.1, 0.06], '#665f62');
          for (let i = 0; i < 5; i++)
            box([xx + (i - 2) * 0.19, 2.14, -9.77], [0.018, 0.28, 0.018], '#665f62');
        }
      }
      if (bar) box([x, 4.5, -11.2], [2.54, 0.15, 1.15], '#daaa7b');
      else
        for (let j = 0; j < 6; j++)
          box([x, 1.0 + j * 0.27, -10.06], [2.42, 0.018, 0.018], '#5e4242');
    }
  }
  if (themeKey === 'nyroof') {
    for (let x of [-11, 11]) {
      box([x, 1.25, 4], [1.2, 1.25, 1.4], '#5d636b');
      for (let j = 0; j < 6; j++)
        box([x + (j - 2.5) * 0.33, 1.1, 5.43], [0.06, 0.75, 0.03], '#333d47');
      box([x, 2.6, 4], [1.4, 0.15, 1.55], '#7a858c');
    }
    for (let x of [-5, 5]) {
      box([x, 2, -9.6], [2, 0.06, 0.05], '#b8b1a3', 0, 0.15);
      for (let z = -8; z <= 8; z += 2)
        box([x > 0 ? 8.3 : -8.3, 1.7, z], [0.06, 0.8, 0.06], '#626b74');
    }
  }
  if (themeKey === 'rain') {
    for (let j = 0; j < 14; j++) {
      let x = ((j % 7) - 3) * 2.3,
        z = j < 7 ? -8.1 : 8.1;
      box([x, 0.024, z], [0.82, 0.008, 0.28], '#687987', 0, 0.08, 1);
    }
    for (let x of [-9.7, 9.7]) {
      box([x, 1.8, -9.7], [1.4, 1.8, 0.1], '#394551');
      box([x, 2, -9.56], [1.05, 0.48, 0.02], t.accent2, 0, 0.7);
    }
  }
  return { id: themeKey, theme: t, objects, crowd, neighborhood: false };
}
// Five career destinations face a small walkable central plaza.
/** @param {{x: number, z: number, color: string}[]} locations */
export function buildNeighborhood(locations) {
  /** @type {import('./geometry.js').Primitive[]} */
  const objects = [];
  const { add, segment } = courtGeometry(objects);
  /** @param {number[]} p @param {number[]} s @param {string} c */
  let box = (p, s, c, y = 0, g = 0, pat = 0) => add('box', p, s, c, y, g, pat);
  box([0, -0.25, 0], [40, 0.13, 40], '#84918c', 0, 0, 1);
  box([0, -0.12, 0], [12, 0.12, 12], '#8c8981', 0, 0, 1);
  box([0, -0.007, -10.25], [9.2, 0.015, 0.9], '#49555e');
  for (let x = -8; x <= 8; x += 2) box([x, 0.012, -10.25], [0.5, 0.008, 0.026], '#d2c4a3');
  for (let j = 0; j < 14; j++) {
    let x = (j - 6.5) * 3.9,
      z = -17 - ((j * 7) % 7),
      h = 4 + ((j * 19) % 8),
      w = 1.5;
    let c = ['#8c7a79', '#727b82', '#9c8680', '#697b86'][j % 4];
    box([x, h / 2 - 0.15, z], [w, h / 2, 1.45], c);
    box([x, h - 0.1, z], [w + 0.08, 0.14, 1.52], '#6b737b');
    for (let yy = 1.4; yy < h - 0.6; yy += 1.25)
      for (let xx of [-0.88, 0, 0.88])
        box([x + xx, yy, z + 1.47], [0.23, 0.33, 0.018], j % 3 ? '#aab6b7' : '#dbc6a0', 0, 0.05);
  }
  box([0, -0.015, 0], [9, 0.025, 9], '#697f7e', 0, 0, 1);
  box([0, 0.005, 0], [2.7, 0.015, 8.8], '#aaa195');
  box([0, 0.012, 0], [8.8, 0.015, 2.4], '#aaa195');
  for (let [i, h] of locations.entries()) {
    let z = h.z < -5 ? -11.0 : h.z > 5 ? 11.0 : h.z,
      x = h.x < -5 ? -11.0 : h.x > 5 ? 11.0 : h.x;
    let along = Math.abs(x) > 10,
      ry = along ? PI / 2 : 0;
    box(
      [x, 1.9, z],
      along ? [1.6, 1.9, 2.25] : [2.25, 1.9, 1.6],
      ['#ac8a72', '#6e8190', '#b9ac92', '#62787b', '#a39387'][i],
    );
    box([x, 3.84, z], along ? [1.75, 0.12, 2.4] : [2.4, 0.12, 1.75], '#43535c');
    box([x, 3.58, z], along ? [1.68, 0.045, 2.31] : [2.31, 0.045, 1.68], '#d4c6b7');
    let dx = h.x - x,
      dz = h.z - z,
      norm = Math.hypot(dx, dz) || 1,
      ux = dx / norm,
      uz = dz / norm;
    let face = [x + ux * 1.66, 0, z + uz * 1.66];
    box([face[0], 0.95, face[2]], [0.64, 0.95, 0.08], '#263b45', ry);
    box([face[0], 2.65, face[2]], [1.45, 0.31, 0.1], h.color, ry, 0.2);
    box([face[0] + ux * 0.18, 2.35, face[2] + uz * 0.18], [1.67, 0.07, 0.29], '#384c56', ry, 0.1);
    box([face[0] + ux * 0.3, 0.08, face[2] + uz * 0.3], [0.9, 0.08, 0.28], '#cabcae', ry);
    for (let j of [-1, 1])
      box(
        [face[0] + (along ? 0 : j * 0.66), 0.95, face[2] + (along ? j * 0.66 : 0)],
        [0.035, 0.95, 0.1],
        '#beccd0',
        ry,
      );
    for (let j of [-1, 1])
      box(
        [face[0] + (along ? 0 : j * 1.38), 1.75, face[2] + (along ? j * 1.38 : 0)],
        [0.44, 0.65, 0.065],
        '#93b4b8',
        ry,
        0.04,
      );
    add('cylinder', [h.x, 0.015, h.z], [0.68, 0.016, 0.68], h.color, 0, 0.15);
  }
  for (let x of [-4.6, 4.6])
    for (let z of [-4.4, 4.4]) {
      box([x, 0.13, z], [0.63, 0.13, 0.63], '#52695c');
      segment([x, 0.2, z], [x, 2.3, z], 0.085, '#735d4b');
      add('sphere', [x, 2.5, z], [0.63, 0.69, 0.65], '#647d61');
      add('sphere', [x - 0.4, 2.36, z + 0.13], [0.49, 0.53, 0.49], '#708861');
      add('sphere', [x + 0.39, 2.39, z - 0.16], [0.52, 0.62, 0.48], '#4f6e54');
      add('sphere', [x, 2.91, z], [0.43, 0.44, 0.43], '#768c65');
      box([x + 1.15, 0.28, z], [0.55, 0.09, 0.26], '#8b7461');
      box([x + 1.15, 0.13, z], [0.43, 0.08, 0.19], '#536575');
    }
  for (let x of [-8, 8])
    for (let z of [-5, 5]) {
      box([x, 1.8, z], [0.04, 1.8, 0.04], '#485962');
      box([x, 3.65, z], [0.28, 0.07, 0.24], '#ffe5b1', 0, 0.55);
    }
  return {
    id: /** @type {const} */ ('barcelona'),
    theme: THEMES.barcelona,
    objects,
    crowd: [],
    neighborhood: true,
  };
}
