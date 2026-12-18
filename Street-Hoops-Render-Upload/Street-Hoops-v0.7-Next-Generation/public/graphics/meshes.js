import { PI, TAU, norm } from './geometry.js';

/** @type {Record<string, number[][]|undefined>} */
export const BODY_PROFILES = {
  // Cloth hems need a true thin band. Canvas' rounded cylinder strokes are
  // intended for long lines and turn a short, wide hem into a round joint.
  binding: [
    [0, 1, 1],
    [1, 1, 1],
  ],
  torso: [
    [0, 0.87, 0.82],
    [0.12, 0.93, 0.87],
    [0.31, 0.84, 0.83],
    [0.58, 0.98, 0.99],
    [0.83, 1.14, 1.03],
    [1, 0.85, 0.77],
  ],
  upperArm: [
    [0, 0.85, 0.86],
    [0.17, 1.12, 1.02],
    [0.45, 1.08, 0.94],
    [0.76, 0.86, 0.81],
    [1, 0.68, 0.7],
  ],
  forearm: [
    [0, 0.89, 0.86],
    [0.23, 1.12, 1.0],
    [0.57, 0.82, 0.83],
    [1, 0.58, 0.67],
  ],
  thigh: [
    [0, 1.08, 1.0],
    [0.2, 1.12, 0.98],
    [0.55, 0.95, 0.9],
    [0.85, 0.78, 0.78],
    [1, 0.7, 0.72],
  ],
  calf: [
    [0, 0.8, 0.85],
    [0.2, 1.03, 1.05],
    [0.45, 1.09, 1.1],
    [0.72, 0.7, 0.76],
    [1, 0.51, 0.63],
  ],
  shorts: [
    [0, 1.08, 1.02],
    [0.25, 1.02, 0.98],
    [0.72, 0.91, 0.93],
    [1, 0.98, 0.96],
  ],
  neck: [
    [0, 1.12, 1.02],
    [0.4, 0.92, 0.89],
    [0.82, 0.81, 0.82],
    [1, 0.87, 0.84],
  ],
};
/** @param {string} kind */
export function meshData(kind, low = false) {
  /** @type {number[]} */
  const arr = [];
  /** @param {number[]} a @param {number[]} b @param {number[]} c @param {number[]} na @param {number[]} nb @param {number[]} nc */
  const tri = (a, b, c, na, nb, nc) => {
    for (let [p, n] of [
      [a, na],
      [b, nb],
      [c, nc],
    ])
      arr.push(...p, ...n);
  };
  /** @param {number[]} a @param {number[]} b @param {number[]} c @param {number[]} d @param {number[]} na */
  const quad = (a, b, c, d, na, nb = na, nc = na, nd = na) => {
    tri(a, b, c, na, nb, nc);
    tri(a, c, d, na, nc, nd);
  };
  const rows = BODY_PROFILES[kind];
  if (rows) {
    const n = low ? 8 : 18;
    /** @param {number} i @param {number} j */
    let at = (i, j) => {
      let [t, rx, rz] = rows[i],
        a = (j / n) * TAU;
      return [Math.cos(a) * rx, t * 2 - 1, Math.sin(a) * rz];
    };
    /** @param {number} i @param {number} j */
    let normal = (i, j) => {
      let a = (j / n) * TAU,
        r = rows[i],
        q = rows[Math.min(rows.length - 1, i + 1)],
        p = rows[Math.max(0, i - 1)],
        dy = Math.max(0.001, 2 * (q[0] - p[0]));
      return norm([
        Math.cos(a) / r[1],
        -((q[1] - p[1]) * Math.cos(a) ** 2 + (q[2] - p[2]) * Math.sin(a) ** 2) / dy,
        Math.sin(a) / r[2],
      ]);
    };
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < n; j++)
        quad(
          at(i, j),
          at(i, j + 1),
          at(i + 1, j + 1),
          at(i + 1, j),
          normal(i, j),
          normal(i, j + 1),
          normal(i + 1, j + 1),
          normal(i + 1, j),
        );
    for (let j = 0; j < n; j++) {
      tri([0, -1, 0], at(0, j + 1), at(0, j), [0, -1, 0], [0, -1, 0], [0, -1, 0]);
      let i = rows.length - 1;
      tri([0, 1, 0], at(i, j), at(i, j + 1), [0, 1, 0], [0, 1, 0], [0, 1, 0]);
    }
  } else if (kind === 'box') {
    for (let [n, u, v] of [
      [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ],
      [
        [-1, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, -1],
      ],
      [
        [0, -1, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, -1],
        [-1, 0, 0],
        [0, 1, 0],
      ],
    ]) {
      /** @param {number} a @param {number} b */
      let p = (a, b) => n.map((k, i) => k + u[i] * a + v[i] * b);
      quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), n);
    }
  } else if (kind === 'sphere') {
    let rows = low ? 7 : 16,
      cols = low ? 12 : 24;
    /** @param {number} i @param {number} j */
    let f = (i, j) => {
      let a = (i / rows) * PI,
        b = (j / cols) * TAU;
      return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    };
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        let a = f(i, j),
          b = f(i + 1, j),
          c = f(i + 1, j + 1),
          d = f(i, j + 1);
        quad(a, b, c, d, a, b, c, d);
      }
  } else if (kind === 'cylinder') {
    for (let j = 0, n = low ? 9 : 18; j < n; j++) {
      let a = (j / n) * TAU,
        b = ((j + 1) / n) * TAU,
        A = [Math.cos(a), 0, Math.sin(a)],
        B = [Math.cos(b), 0, Math.sin(b)],
        p = (/** @type {number[]} */ n, /** @type {number} */ y) => [n[0], y, n[2]];
      quad(p(A, -1), p(B, -1), p(B, 1), p(A, 1), A, B, B, A);
      tri([0, 1, 0], p(A, 1), p(B, 1), [0, 1, 0], [0, 1, 0], [0, 1, 0]);
      tri([0, -1, 0], p(B, -1), p(A, -1), [0, -1, 0], [0, -1, 0], [0, -1, 0]);
    }
  }
  return new Float32Array(arr);
}
