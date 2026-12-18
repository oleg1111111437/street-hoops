import { SURFACE_PATTERNS, THEMES } from './court-themes.js';
import { COURT } from '../shared/game/config.js';
import { C, PI, TAU, courtGeometry, segMat } from './geometry.js';

/** @param {string} color @param {number} amount */
function shade(color, amount) {
  return (
    '#' +
    C(color)
      .map((/** @type {number} */ value) =>
        Math.round(Math.min(1, value * amount) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/** @param {keyof typeof THEMES} themeKey */
export function buildCourt(themeKey) {
  const t = THEMES[themeKey];
  const scenery = t.scenery;
  const indoor = ['arena', 'university', 'underground'].includes(scenery);
  const coastal = ['venice', 'coastal'].includes(scenery);
  const surface = SURFACE_PATTERNS[/** @type {keyof typeof SURFACE_PATTERNS} */ (t.surface)];
  /** @type {import('./geometry.js').Primitive[]} */
  const objects = [];
  /** @type {{x:number,y:number,z:number,color:string,skin:string,phase:number}[]} */
  const crowd = [];
  const { add, segment } = courtGeometry(objects);
  const steel = '#35474d';
  const ivory = '#e9e9dc';
  const dark = '#203139';
  const wear = shade(t.floor, 0.9);
  const grain = shade(t.floor, 1.045);
  /** @param {number[]} p @param {number[]} s @param {string} c */
  const box = (p, s, c, yaw = 0, glow = 0, pattern = 0) => add('box', p, s, c, yaw, glow, pattern);
  // Box beams use twelve triangles. Thin structural members do not need round meshes.
  /** @param {number[]} a @param {number[]} b @param {number} width @param {string} color */
  const beam = (a, b, width, color) =>
    objects.push({
      kind: 'box',
      m: segMat(a, b, width),
      col: C(color),
      glow: 0,
      alpha: 1,
      pattern: 0,
    });
  /** @param {number[]} a @param {number[]} b */
  const line = (a, b, color = t.line, width = 0.024) => {
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    box(
      [(a[0] + b[0]) / 2, 0.014, (a[1] + b[1]) / 2],
      [width, 0.009, Math.hypot(dx, dz) / 2],
      color,
      Math.atan2(dx, dz),
    );
  };
  /** @param {number} x @param {number} z @param {number} radius @param {number} start @param {number} end */
  const arc = (x, z, radius, start, end, color = t.line, count = 52) => {
    for (let i = 0; i < count; i++) {
      const a = start + ((end - start) * i) / count,
        b = start + ((end - start) * (i + 1)) / count;
      line(
        [x + Math.cos(a) * radius, z + Math.sin(a) * radius],
        [x + Math.cos(b) * radius, z + Math.sin(b) * radius],
        color,
      );
    }
  };
  let seed = 761;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // The competition dimensions and every regulation line still come from COURT.
  // A separate apron frames the playing surface; decoration never changes collisions.
  box([0, -0.34, 0], [12, 0.28, 11], t.ground);
  // Four edge strips retain the frame without shading a second hidden full-size floor.
  for (const x of [-8.025, 8.025]) box([x, -0.075, 0], [0.475, 0.04, 8.65], t.paint);
  for (const z of [-8.325, 8.325]) box([0, -0.075, z], [7.55, 0.04, 0.325], t.paint);
  box([0, -0.055, 0], [7.55, 0.055, 8], t.floor, 0, 0, surface);
  box([0, -0.004, -4.18], [2.43, 0.006, 3.54], t.paint, 0, 0, surface);
  for (const x of [-7.75, 7.75]) box([x, 0.006, 0], [0.06, 0.012, 8.15], t.line);
  for (const z of [-8.2, 8.2]) box([0, 0.006, z], [7.8, 0.012, 0.06], t.line);
  if (t.surface === 'hardwood') {
    for (let j = 0; j < 20; j++)
      box([(j - 9.5) * 0.74, 0.001, 0], [0.17, 0.001, 7.65], j % 2 ? grain : wear, 0, 0, 1);
    // Repaint the lane over the boards. The grain remains subtle underneath its pigment.
    box([0, 0.004, -4.18], [2.43, 0.002, 3.54], t.paint, 0, 0, 1);
  } else {
    // Large, quiet repairs read in both backends without per-frame particles or noise meshes.
    for (let j = 0; j < 6; j++) {
      const side = j % 2 ? 1 : -1,
        z = -5.4 + Math.floor(j / 2) * 5.2;
      box(
        [side * (4.15 + (j % 3) * 0.4), 0.002, z],
        [0.68, 0.001, 0.17],
        wear,
        ((j % 3) - 1) * 0.18,
        0,
        surface,
      );
    }
    if (t.surface === 'concrete') {
      for (const x of [-5, 5]) box([x, 0.002, 0], [0.008, 0.001, 7.6], wear);
    }
  }
  for (const x of [-COURT.x, COURT.x]) line([x, COURT.minZ], [x, COURT.maxZ]);
  for (const z of [COURT.minZ, COURT.maxZ]) line([-COURT.x, z], [COURT.x, z]);
  for (const x of [-2.45, 2.45]) line([x, COURT.minZ], [x, COURT.freeThrowZ]);
  line([-2.45, COURT.freeThrowZ], [2.45, COURT.freeThrowZ]);
  arc(0, COURT.freeThrowZ, 1.75, 0, PI);
  arc(0, COURT.freeThrowZ, 1.75, PI, TAU, t.line, 32);
  arc(COURT.hoopX, COURT.hoopZ, COURT.threePointRadius, 0.06, PI - 0.06);
  for (const x of [-6.14, 6.14]) line([x, COURT.minZ], [x, -5.39]);
  arc(COURT.hoopX, COURT.hoopZ, 1.25, 0, PI);
  line([-COURT.x, 7.1], [COURT.x, 7.1], t.accent, 0.04);
  // An original, painted SH monogram gives the court an identity without a texture download.
  const mark = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
    line([a[0], a[1] + 4.7], [b[0], b[1] + 4.7], t.paint, 0.065);
  for (const [a, b] of [
    [
      [-0.15, -0.55],
      [-0.95, -0.55],
    ],
    [
      [-0.95, -0.55],
      [-0.95, 0],
    ],
    [
      [-0.95, 0],
      [-0.15, 0],
    ],
    [
      [-0.15, 0],
      [-0.15, 0.55],
    ],
    [
      [-0.15, 0.55],
      [-0.95, 0.55],
    ],
    [
      [0.2, -0.55],
      [0.2, 0.55],
    ],
    [
      [1, -0.55],
      [1, 0.55],
    ],
    [
      [0.2, 0],
      [1, 0],
    ],
  ])
    mark(a, b);
  for (const side of [-1, 1]) {
    for (let j = 0; j < 3; j++)
      line([side * (1.3 + j * 0.15), 4.3], [side * (1.3 + j * 0.15), 5.1], t.paint, 0.025);
  }

  // Realistic framing: quiet metal rails and wood benches, with light confined to lamps.
  for (const x of [-8.05, 8.05]) {
    box([x, 0.11, 0], [0.12, 0.13, 8.35], t.wall);
    for (const z of [-8, -4, 0, 4, 8]) box([x, 0.76, z], [0.035, 0.66, 0.035], steel);
    box([x, 1.4, 0], [0.028, 0.035, 8], steel);
    box([x, 0.5, 0], [0.025, 0.025, 8], steel);
  }
  for (const side of [-1, 1]) {
    for (const z of [-3.6, 4.7]) {
      const x = side * 9.15;
      box([x, 0.47, z], [0.34, 0.065, 1.25], t.accent2, 0, 0, 1);
      box([x + side * 0.27, 0.82, z], [0.055, 0.25, 1.25], t.accent2, 0, 0, 1);
      for (const end of [-0.91, 0.91]) box([x, 0.23, z + end], [0.26, 0.23, 0.04], steel);
    }
    for (const z of [-6, 3]) {
      const x = side * 9.8;
      box([x, 2.55, z], [0.05, 2.55, 0.05], steel);
      box([x, 5.08, z], [0.55, 0.12, 0.19], steel);
      box([x, 4.94, z], [0.48, 0.025, 0.14], ivory, 0, 0.65);
    }
  }
  // Hoop, support, padding and backboard retain their verified physical alignment.
  box([0, 1.65, -7.12], [0.15, 1.65, 0.16], steel);
  box([0, 0.53, -7.12], [0.27, 0.53, 0.27], t.paint);
  box([0, 3.44, -6.69], [0.105, 0.1, 0.55], steel);
  box([0, 3.43, COURT.backboardZ - 0.05], [0.96, 0.56, 0.052], '#b4d7d4');
  box([0, 3.43, COURT.backboardZ + 0.019], [0.91, 0.51, 0.015], '#5c797d');
  for (const x of [-0.92, 0.92])
    box([x, 3.43, COURT.backboardZ + 0.044], [0.025, 0.54, 0.017], ivory);
  for (const y of [2.91, 3.95]) box([0, y, COURT.backboardZ + 0.044], [0.94, 0.025, 0.018], ivory);
  for (const x of [-0.3, 0.3]) box([x, 3.22, COURT.backboardZ + 0.047], [0.018, 0.22, 0.02], ivory);
  for (const y of [3, 3.44]) box([0, y, COURT.backboardZ + 0.047], [0.32, 0.018, 0.02], ivory);
  box([COURT.hoopX, COURT.rimY, COURT.hoopZ - 0.27], [0.13, 0.035, 0.18], '#f97642');
  for (let j = 0; j < 32; j++) {
    const a = (j / 32) * TAU,
      b = ((j + 1) / 32) * TAU;
    segment(
      [COURT.hoopX + Math.cos(a) * COURT.rimR, COURT.rimY, COURT.hoopZ + Math.sin(a) * COURT.rimR],
      [COURT.hoopX + Math.cos(b) * COURT.rimR, COURT.rimY, COURT.hoopZ + Math.sin(b) * COURT.rimR],
      0.021,
      '#ff7542',
      0.15,
    );
  }

  /** A finite, authored skyline replaces hundreds of randomly placed glowing windows. */
  const skyline = () => {
    const heights = [8, 13, 9, 17, 11, 7, 15, 19, 10, 14, 9, 12];
    for (let j = 0; j < heights.length; j++) {
      const x = (j - 5.5) * 4.4,
        z = -18 - (j % 3) * 3.1,
        h = heights[j],
        w = j % 3 === 0 ? 1.5 : 1.75;
      box([x, h / 2 - 1, z], [w, h / 2, 1.5], j % 2 ? t.wall : dark);
      box([x, h - 1, z], [w + 0.1, 0.08, 1.6], steel);
      for (let row = 0; row < 4; row++) {
        const y = 1.5 + (row * (h - 3)) / 4;
        for (const column of [-0.85, 0, 0.85]) {
          if ((j + row + Math.round(column * 10)) % 4 === 0) continue;
          box(
            [x + column, y, z + 1.52],
            [0.19, 0.37, 0.018],
            (j + row) % 3 === 0 ? t.accent2 : t.light,
            0,
            0.1,
          );
        }
      }
      if (j % 4 === 0) {
        beam([x, h - 0.9, z], [x, h + 1.2, z], 0.035, steel);
        box([x, h + 1.2, z], [0.07, 0.05, 0.07], t.accent2, 0, 0.3);
      }
    }
  };
  /** @param {number} x @param {number} z @param {number} h */
  const palm = (x, z, h) => {
    const top = [x + 0.55, h, z];
    segment([x, 0, z], [x + 0.12, h * 0.5, z], 0.13, t.wall);
    segment([x + 0.12, h * 0.5, z], top, 0.1, t.wall);
    for (let j = 0; j < 7; j++) {
      const a = (j / 7) * TAU,
        mid = [top[0] + Math.cos(a) * 1.1, h + 0.08, z + Math.sin(a) * 1.1];
      beam(top, mid, 0.1, t.paint);
      beam(mid, [top[0] + Math.cos(a) * 1.85, h - 0.65, z + Math.sin(a) * 1.85], 0.065, t.paint);
    }
  };
  /** @param {number} x @param {number} y @param {number} z @param {number} width */
  const balcony = (x, y, z, width) => {
    box([x, y, z], [width, 0.055, 0.4], steel);
    box([x, y + 0.5, z + 0.37], [width, 0.025, 0.025], steel);
    for (let j = -2; j <= 2; j++)
      box([x + j * width * 0.43, y + 0.25, z + 0.37], [0.015, 0.25, 0.015], steel);
  };

  if (['tokyo', 'nyroof', 'penthouse', 'rain'].includes(scenery)) skyline();
  if (['brooklyn', 'barcelona', 'winter'].includes(scenery)) {
    // Architecture is stepped around the basket instead of filling the skyline uniformly.
    for (const side of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const x = side * (7.1 + j * 4.1),
          z = -12.3 - j * 1.1,
          h = (scenery === 'barcelona' ? 4.5 : 5.5) + j * 1.25;
        box([x, h / 2, z], [1.9, h / 2, 1.25], j % 2 ? t.wall : t.accent2);
        box([x, h, z], [2.03, 0.11, 1.35], t.ground);
        box([x, 0.16, z + 1.42], [1.92, 0.16, 0.4], t.ground);
        for (let row = 0; row < 3; row++) {
          const y = 1.2 + (row * (h - 1.6)) / 3;
          for (const dx of [-0.85, 0.85]) {
            box([x + dx, y, z + 1.27], [0.36, 0.52, 0.025], dark);
            box([x + dx, y - 0.58, z + 1.34], [0.44, 0.045, 0.13], t.line);
            if (scenery === 'barcelona') {
              for (const shutter of [-1, 1])
                box([x + dx + shutter * 0.46, y, z + 1.29], [0.08, 0.53, 0.035], t.paint);
            }
          }
        }
        if (scenery === 'brooklyn' && j < 2) {
          for (const y of [2.1, 3.85]) balcony(x, y, z + 1.64, 1.12);
          beam([x - 0.9, 2.1, z + 1.9], [x + 0.9, 3.85, z + 1.9], 0.035, steel);
          for (let step = 0; step < 7; step++)
            box([x - 0.8 + step * 0.24, 2.25 + step * 0.23, z + 1.9], [0.14, 0.028, 0.22], steel);
        }
        if (scenery === 'barcelona' && j < 2) balcony(x, 2.45, z + 1.57, 1.72);
        if (scenery === 'winter') box([x, h + 0.13, z], [2, 0.06, 1.35], ivory);
      }
    }
  }
  if (scenery === 'brooklyn') {
    // A restrained chain-link backstop and a painted community-wall panel.
    for (let x = -8; x <= 8; x += 2) box([x, 1.65, -9.25], [0.035, 1.65, 0.035], steel);
    for (const y of [0.35, 3.25]) box([0, y, -9.25], [8, 0.025, 0.025], steel);
    for (let j = -8; j < 8; j++) {
      beam([j, 0.36, -9.25], [j + 1, 3.24, -9.25], 0.009, steel);
      beam([j, 3.24, -9.25], [j + 1, 0.36, -9.25], 0.009, steel);
    }
    box([-10.5, 1.5, -9.8], [1.8, 1.4, 0.16], t.paint);
    for (let j = 0; j < 4; j++)
      box([-11.6 + j * 0.7, 1.5, -9.61], [0.18, 0.68 - j * 0.09, 0.025], j % 2 ? t.accent : t.line);
    box([10.3, 0.6, -9.7], [1.55, 0.6, 0.32], t.wall);
    box([10.3, 1.23, -9.7], [1.65, 0.04, 0.37], t.ground);
  }
  if (scenery === 'barcelona') {
    for (let j = -7; j <= 7; j++)
      box([j * 1.08, 0.035, -8.6], [0.37, 0.025, 0.28], j % 2 ? t.accent2 : t.line);
    for (const side of [-1, 1]) {
      const x = side * 10;
      box([x, 0.3, -9.55], [1.1, 0.3, 0.5], t.wall);
      for (const dx of [-0.6, 0.6]) {
        add('sphere', [x + dx, 0.83, -9.55], [0.4, 0.48, 0.39], t.paint);
        add('sphere', [x + dx + 0.12, 1.2, -9.55], [0.28, 0.35, 0.28], t.accent2);
      }
    }
    // Slatted pergola behind the left terrace, clear of the playable sightline.
    for (const x of [-12.5, -8.3]) box([x, 2.35, -11], [0.08, 2.35, 0.08], steel);
    for (let j = 0; j < 7; j++) box([-12.5 + j * 0.7, 4.65, -12], [0.055, 0.055, 1.5], t.accent);
    box([-10.4, 4.65, -10.5], [2.2, 0.08, 0.06], steel);
  }
  if (scenery === 'tokyo') {
    for (const side of [-1, 1]) {
      const x = side * 10.4;
      box([x, 1.45, -10.2], [1.7, 1.45, 0.85], steel);
      box([x, 2.95, -10.2], [1.86, 0.06, 0.95], t.wall);
      for (let j = 0; j < 6; j++)
        box([x + (j - 2.5) * 0.42, 1.25, -9.32], [0.06, 0.82, 0.025], dark);
      box([x, 4.75, -10.9], [1.8, 0.95, 0.12], dark);
      for (const dx of [-1.9, 1.9])
        box([x + dx, 4.75, -10.76], [0.025, 1, 0.025], t.accent, 0, 0.4);
      for (let j = 0; j < 4; j++)
        box(
          [x + (j - 1.5) * 0.64, 4.75, -10.75],
          [0.19, j % 2 ? 0.55 : 0.72, 0.025],
          j % 2 ? t.accent2 : t.accent,
          0,
          0.35,
        );
      beam([x - 1.4, 3, -10.8], [x - 1.4, 3.8, -10.8], 0.045, steel);
      beam([x + 1.4, 3, -10.8], [x + 1.4, 3.8, -10.8], 0.045, steel);
    }
    box([0, 0.16, -9.25], [7.95, 0.16, 0.18], t.wall);
    for (let j = -4; j <= 4; j++) box([j * 1.95, 0.8, -9.25], [0.03, 0.55, 0.03], steel);
    box([0, 1.35, -9.25], [7.95, 0.025, 0.025], steel);
  }
  if (coastal) {
    box([0, -0.52, -25], [35, 0.1, 16], t.paint);
    box([0, -0.24, -12], [27, 0.14, 4], t.ground);
    for (let j = 0; j < 6; j++) box([0, -0.38, -17 - j * 3.1], [28, 0.015, 0.04], t.line, 0, 0.05);
    for (const side of [-1, 1]) {
      box([side * 10.15, -0.05, 0], [1.4, 0.05, 8.5], t.accent, 0, 0, 1);
      for (const z of [-9.7, -13.7])
        palm(side * (z === -9.7 ? 10.3 : 15), z, z === -9.7 ? 5.4 : 6.4);
    }
    if (scenery === 'venice') {
      add('sphere', [-18, 4.2, -37], [2.15, 2.15, 2.15], t.accent, 0, 0.45);
      box([11, 1.65, -13], [1.2, 0.13, 1.1], ivory);
      box([11, 2.55, -13], [0.92, 0.77, 0.8], t.accent2);
      box([11, 3.4, -13], [1.15, 0.1, 1.05], ivory);
      for (const dx of [-0.8, 0.8])
        for (const dz of [-0.7, 0.7])
          beam([11 + dx, 0, -13 + dz], [11 + dx, 1.65, -13 + dz], 0.07, steel);
      for (let j = 0; j < 5; j++)
        box([11, 0.25 + j * 0.25, -11.65 - j * 0.17], [0.38, 0.035, 0.11], ivory);
      for (const x of [-11.2, -10.4])
        add('sphere', [x, 1, -11.5], [0.23, 1, 0.06], x < -11 ? t.accent2 : t.line, 0.1);
    } else {
      for (const side of [-1, 1])
        for (let j = 0; j < 2; j++) {
          const x = side * (9.6 + j * 4.3),
            z = -13.6 - j * 1.2,
            h = 3.1 + j * 0.7;
          box([x, h / 2, z], [1.8, h / 2, 1.3], t.wall);
          box([x, h + 0.1, z], [1.9, 0.14, 1.4], t.line);
          for (const dx of [-0.85, 0.85]) {
            box([x + dx, 1.8, z + 1.32], [0.31, 0.63, 0.02], t.paint);
            for (const shutter of [-1, 1])
              box([x + dx + shutter * 0.39, 1.8, z + 1.34], [0.06, 0.64, 0.02], t.accent2);
          }
          box([x, 0.8, z + 1.32], [0.3, 0.8, 0.025], dark);
        }
      for (let j = -6; j <= 6; j++) box([j * 1.25, 0.25, -9.6], [0.6, 0.25, 0.2], t.line);
    }
  }
  if (indoor) {
    box([0, 5, -12.7], [14, 5, 0.3], t.wall);
    for (const x of [-12.8, 12.8]) box([x, 5, -1], [0.3, 5, 11.5], t.wall);
    for (const x of [-12, -6, 0, 6, 12]) {
      box([x, 5, -12.35], [0.18, 5, 0.2], steel);
      box([x, 8.65, -2], [0.12, 0.14, 10.2], steel);
      box([x, 8.42, -1], [0.08, 0.025, 3.6], ivory, 0, 0.45);
    }
    if (scenery === 'underground') {
      for (const side of [-1, 1]) {
        const x = side * 8.6;
        box([x, 2.7, -12.25], [2.5, 2.7, 0.08], dark);
        for (let j = 0; j < 8; j++) box([x, 0.55 + j * 0.57, -12.13], [2.4, 0.025, 0.04], steel);
        box([x, 5.75, -12.1], [2.65, 0.13, 0.14], t.accent);
        for (const y of [6.8, 7.4])
          beam([side * 12, y, -11.9], [side * 0.4, y, -11.9], 0.1, t.accent2);
      }
      for (const x of [-9, -3, 3, 9]) {
        box([x, 6.7, -12.15], [1.25, 0.75, 0.04], t.light, 0, 0.05);
        for (const dx of [-0.55, 0.55]) box([x + dx, 6.7, -12.08], [0.025, 0.77, 0.04], steel);
        box([x, 6.7, -12.08], [1.27, 0.025, 0.04], steel);
      }
      for (const side of [-1, 1])
        for (let j = 0; j < 3; j++) {
          const x = side * (7.8 + j * 1.05),
            z = -10.2;
          box([x, 0.46, z], [0.45, 0.46, 0.6], j % 2 ? t.accent2 : t.paint);
          if (j === 1) box([x, 1.18, z], [0.42, 0.25, 0.55], t.paint);
        }
      for (let j = 0; j < 16; j++) {
        const x = (j - 7.5) * 0.73;
        crowd.push({
          x,
          y: 0.25,
          z: -10.55,
          color: j % 2 ? t.accent2 : steel,
          skin: j % 3 ? '#a16c50' : '#d3a27c',
          phase: random() * TAU,
        });
      }
    } else {
      for (let row = 0; row < 5; row++) {
        const z = -9.5 - row * 0.63,
          y = 0.4 + row * 0.52;
        box([0, y - 0.17, z], [7.5, 0.2, 0.31], steel);
        for (let j = 0; j < 17; j++) {
          const x = (j - 8) * 0.82;
          box([x, y + 0.03, z], [0.33, 0.09, 0.25], t.paint);
          box([x, y + 0.29, z - 0.22], [0.33, 0.25, 0.045], t.paint);
          if ((j + row) % 3 !== 0)
            crowd.push({
              x,
              y: y + 0.13,
              z,
              color: j % 3 ? t.accent2 : ivory,
              skin: j % 2 ? '#a16c50' : '#d3a27c',
              phase: random() * TAU,
            });
        }
      }
      // Banners and a physical arena crest: no decorative scoreboard pretending to show live scores.
      for (const x of [-7.8, -3.9, 3.9, 7.8]) {
        box([x, 6.25, -12.28], [0.75, 1.5, 0.035], t.paint);
        box([x, 7.62, -12.2], [0.66, 0.055, 0.02], t.accent2);
        box([x, 4.92, -12.2], [0.66, 0.055, 0.02], t.accent2);
        box([x, 6.25, -12.2], [0.17, 0.55, 0.025], t.line);
      }
      box([0, 6.2, -12.2], [1.5, 1.2, 0.08], dark);
      for (const dx of [-0.63, 0.63]) box([dx, 6.2, -12.08], [0.12, 0.7, 0.025], t.accent2);
      box([0, 6.2, -12.08], [0.72, 0.12, 0.025], t.accent2);
      for (const y of [8.6, 9.1]) beam([-12, y, -8.8], [12, y, -8.8], 0.045, steel);
      for (let j = -5; j <= 5; j++) beam([j * 2, 8.6, -8.8], [j * 2 + 1, 9.1, -8.8], 0.025, steel);
    }
  }
  if (scenery === 'winter') {
    for (const side of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const x = side * (8.8 + j * 1.6),
          z = -10.5 - j * 1.2;
        segment([x, 0, z], [x, 3.5, z], 0.12, steel);
        for (let level = 0; level < 3; level++) {
          const y = 1.1 + level * 0.9,
            r = 1.05 - level * 0.23;
          add('sphere', [x, y, z], [r, 0.7, r], t.paint);
          add('sphere', [x, y + 0.33, z], [r * 0.83, 0.3, r * 0.83], t.line);
        }
      }
      for (const z of [-6.5, 0, 6.5])
        add('sphere', [side * 8.8, 0.13, z], [0.6, 0.13, 1.4], t.line);
    }
    box([0, 0.03, -8.8], [7.9, 0.03, 0.32], t.line);
  }
  if (['penthouse', 'nyroof'].includes(scenery)) {
    for (const side of [-1, 1]) {
      const x = side * 9.6;
      for (const z of [-5, 1, 6]) {
        box([x, 0.32, z], [0.55, 0.32, 0.85], t.wall);
        add('sphere', [x, 0.96, z], [0.48, 0.56, 0.73], t.paint);
      }
    }
    if (scenery === 'nyroof') {
      for (const side of [-1, 1]) {
        const x = side * 11.5,
          z = -12;
        for (const dx of [-0.8, 0.8])
          for (const dz of [-0.8, 0.8])
            beam([x + dx, 0, z + dz], [x + dx, 3.3, z + dz], 0.065, steel);
        add('cylinder', [x, 4.2, z], [1.2, 1.2, 1.2], t.accent2);
        for (const y of [3.15, 5.15]) add('cylinder', [x, y, z], [1.24, 0.045, 1.24], steel);
        box([x, 5.5, z], [1.36, 0.09, 1.36], steel);
      }
    } else {
      for (const side of [-1, 1]) {
        const x = side * 10.5;
        box([x, 2.25, -11.8], [2.1, 2.25, 1], dark);
        for (let j = 0; j < 8; j++)
          box([x + (j - 3.5) * 0.48, 2.25, -10.75], [0.045, 2.2, 0.035], t.accent);
        box([x, 4.5, -11.8], [2.4, 0.08, 1.3], t.accent);
      }
    }
  }
  if (scenery === 'rain') {
    for (const side of [-1, 1]) {
      const x = side * 9.5;
      box([x, 1.85, -11.2], [2.25, 1.85, 1.1], t.wall);
      box([x, 1.75, -10.08], [1.8, 1.1, 0.025], t.accent2, 0, 0.12);
      for (const dx of [-1.8, 0, 1.8]) box([x + dx, 1.75, -10.02], [0.035, 1.13, 0.04], steel);
      box([x, 3.08, -10.05], [2.5, 0.09, 0.72], t.paint);
      box([x, 3.5, -10.03], [1.65, 0.22, 0.025], t.accent, 0, 0.15);
      for (let j = 0; j < 4; j++)
        box([side * (8.5 + j * 0.25), 0.027, -5 + j * 3], [0.34, 0.006, 0.6], t.light, 0.18, 0, 4);
    }
    for (const x of [-11, 0, 11]) box([x, 3.8, -15.5], [0.17, 3.8, 0.2], steel);
    box([0, 7.45, -15.5], [15.5, 0.22, 0.7], steel);
    for (let j = -6; j <= 6; j++)
      beam([j * 2.2, 7.7, -14.8], [j * 2.2 + 1.1, 8.3, -14.8], 0.035, steel);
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
