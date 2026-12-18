// Original procedural art and WebGL lighting. No external assets or libraries.
export const PI = Math.PI;
export const TAU = PI * 2;
const colorCache = new Map();
/** @param {string|number[]} h */
export const C = (h) => {
  if (Array.isArray(h)) return h;
  if (colorCache.has(h)) return colorCache.get(h);
  let n = parseInt(h.replace('#', ''), 16),
    v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  if (colorCache.size < 512) colorCache.set(h, v);
  return v;
};
/** @param {number[]} a @param {number[]} b */
export function sub(a, b) {
  return a.map((value, i) => value - b[i]);
}
/** @param {number[]} a @param {number[]} b */
export function dot(a, b) {
  return a.reduce((sum, value, i) => sum + value * b[i], 0);
}
/** @param {number[]} a @param {number[]} b */
export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
/** @param {number[]} a */
export function norm(a) {
  const length = Math.hypot(...a) || 1;
  return a.map((value) => value / length);
}
/** @param {Float32Array} a @param {Float32Array} b */
function mul(a, b) {
  let o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
/** @param {number} f @param {number} aspect @param {number} n @param {number} far */
function perspective(f, aspect, n, far) {
  let t = 1 / Math.tan(f / 2);
  return new Float32Array([
    t / aspect,
    0,
    0,
    0,
    0,
    t,
    0,
    0,
    0,
    0,
    (far + n) / (n - far),
    -1,
    0,
    0,
    (2 * far * n) / (n - far),
    0,
  ]);
}
/** @param {number[]} eye @param {number[]} target */
function look(eye, target) {
  let z = norm(sub(eye, target)),
    x = norm(cross([0, 1, 0], z)),
    y = cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
}
/** @param {number[]} pos @param {number[]} scale */
export function mat(pos, scale, ry = 0, rx = 0) {
  let c = Math.cos(ry),
    s = Math.sin(ry);
  const cosPitch = Math.cos(rx),
    sinPitch = Math.sin(rx);
  return new Float32Array([
    c * scale[0],
    0,
    -s * scale[0],
    0,
    rx ? s * sinPitch * scale[1] : 0,
    cosPitch * scale[1],
    rx ? c * sinPitch * scale[1] : 0,
    0,
    s * cosPitch * scale[2],
    rx ? -sinPitch * scale[2] : 0,
    c * cosPitch * scale[2],
    0,
    ...pos,
    1,
  ]);
}
/** @param {number[]} a @param {number[]} b @param {number} r1 */
export function segMat(a, b, r1, r2 = r1) {
  let y = norm(sub(b, a)),
    x = norm(cross(Math.abs(y[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0], y)),
    z = cross(x, y),
    l = Math.hypot(...sub(b, a));
  return new Float32Array([
    ...x.map((v) => v * r1),
    0,
    ...y.map((v) => (v * l) / 2),
    0,
    ...z.map((v) => v * r2),
    0,
    ...a.map((v, i) => (v + b[i]) / 2),
    1,
  ]);
}
export { mul, perspective, look };

// A primitive carries a world transform (column-major, metres) and an RGB material.
/** @typedef {{kind: string, m: Float32Array, col: number[], glow: number, alpha: number, pattern: number}} Primitive */
/** @typedef {{kind: 'shadow', x: number, z: number, radius: number}} SceneShadow */

/** @param {Primitive[]} objects */
export function courtGeometry(objects) {
  return {
    /** @param {string} kind @param {number[]} position @param {number[]} scale @param {string} color */
    add(kind, position, scale, color, yaw = 0, glow = 0, pattern = 0) {
      objects.push({ kind, m: mat(position, scale, yaw), col: C(color), glow, alpha: 1, pattern });
    },
    /** @param {number[]} a @param {number[]} b @param {number} radius @param {string} color */
    segment(a, b, radius, color, glow = 0) {
      objects.push({
        kind: 'cylinder',
        m: segMat(a, b, radius),
        col: C(color),
        glow,
        alpha: 1,
        pattern: 0,
      });
    },
  };
}
