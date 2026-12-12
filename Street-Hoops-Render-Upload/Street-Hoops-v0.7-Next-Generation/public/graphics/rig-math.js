// Column-major transforms for the built-in athlete. No simulation state is mutated.
/** @param {number[]} a @param {number[]} b */
export const subtract = (a, b) => a.map((v, i) => v - b[i]);
/** @param {number[]} a @param {number[]} b */
export const add = (a, b) => a.map((v, i) => v + b[i]);
/** @param {number[]} a @param {number} s */
export const scale = (a, s) => a.map((v) => v * s);
/** @param {number[]} a @param {number[]} b @param {number} t */
export const interpolate = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** @param {number[]} a @param {number[]} b */
export const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
/** @param {number[]} a */
export const normalize = (a) => scale(a, 1 / (Math.hypot(...a) || 1));
/** @param {number[]} a @param {number[]} b */
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** @param {number[]} a @param {number[]} b */
export function quaternionMultiply(a, b) {
  const [x, y, z, w] = a;
  const [u, v, s, t] = b;
  return [
    w * u + x * t + y * s - z * v,
    w * v - x * s + y * t + z * u,
    w * s + x * v - y * u + z * t,
    w * t - x * u - y * v - z * s,
  ];
}

/** @param {number[]} a @param {number[]} b @param {number} t */
export function quaternionBlend(a, b, t) {
  let d = dot(a, b);
  const end = d < 0 ? scale(b, -1) : b;
  d = Math.min(1, Math.abs(d));
  if (d > 0.9995) return normalize(interpolate(a, end, t));
  const angle = Math.acos(d);
  const divisor = Math.sin(angle);
  return a.map((v, i) => (v * Math.sin((1 - t) * angle) + end[i] * Math.sin(t * angle)) / divisor);
}

/** @param {number[]} a @param {number[]} b */
export function rotationBetween(a, b) {
  const from = normalize(a);
  const to = normalize(b);
  const cosine = Math.max(-1, Math.min(1, dot(from, to)));
  if (cosine > 0.999999) return [0, 0, 0, 1];
  if (cosine < -0.999999) {
    const axis = normalize(cross(from, Math.abs(from[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]));
    return [...axis, 0];
  }
  return normalize([...cross(from, to), 1 + cosine]);
}

/** @param {number[]} q @param {number[]} p */
export function rotate(q, p) {
  const axis = q.slice(0, 3);
  const uv = cross(axis, p);
  const uuv = cross(axis, uv);
  return p.map((v, i) => v + 2 * (q[3] * uv[i] + uuv[i]));
}

/** @param {number[]} position @param {number[]} q */
export function transform(position, q) {
  const [x, y, z, w] = q;
  return new Float32Array([
    1 - 2 * (y * y + z * z),
    2 * (x * y + z * w),
    2 * (x * z - y * w),
    0,
    2 * (x * y - z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z + x * w),
    0,
    2 * (x * z + y * w),
    2 * (y * z - x * w),
    1 - 2 * (x * x + y * y),
    0,
    ...position,
    1,
  ]);
}

/** @param {ArrayLike<number>} a @param {ArrayLike<number>} b */
export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
  return out;
}

/** @param {ArrayLike<number>} m @param {number[]} p */
export function transformPoint(m, p) {
  return [0, 1, 2].map((i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12]);
}

/** @param {ArrayLike<number>} m */
export const positionOf = (m) => [m[12], m[13], m[14]];

/**
 * Fit a rest segment to a target segment. Stretch is limited to the bone axis;
 * the surrounding mesh retains its cross-section instead of becoming a primitive.
 * @param {ArrayLike<number>} bind
 * @param {number[]} restStart
 * @param {number[]} restEnd
 * @param {number[]} start
 * @param {number[]} end
 */
export function fitSegment(bind, restStart, restEnd, start, end) {
  const rest = subtract(restEnd, restStart);
  const target = subtract(end, start);
  const rotation = rotationBetween(rest, target);
  const ratio = Math.hypot(...target) / Math.max(0.0001, Math.hypot(...rest));
  const direction = normalize(rest);
  const result = new Float32Array(16);
  for (let column = 0; column < 3; column++) {
    const v = [bind[column * 4], bind[column * 4 + 1], bind[column * 4 + 2]];
    const stretched = add(v, scale(direction, dot(v, direction) * (ratio - 1)));
    result.set(rotate(rotation, stretched), column * 4);
  }
  result.set(start, 12);
  result[15] = 1;
  return result;
}
