import { IDEAL_RELEASE, clamp } from './shared/game/config.js';

// Shared authored motion curves. All positions are in metres, all timings in seconds.
const PI = Math.PI,
  mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const sample = (keys, t) => {
  t = clamp(t, 0, 1);
  let i = 1;
  while (i < keys.length - 1 && t > keys[i][0]) i++;
  let a = keys[i - 1],
    b = keys[i],
    f = smooth((t - a[0]) / (b[0] - a[0] || 1));
  return a.slice(1).map((v, j) => mix(v, b[j + 1], f));
};
// Ball keyframes: time, lateral (relative to starting hand), height, forward.
// Foot/body keyframes: time, lateral velocity, forward velocity, yaw, crouch, lean, lead-foot reach.
const move = (label, duration, cost, risk, swap, ball, body, cancel = 0.74) => ({
  label,
  duration,
  cost,
  risk,
  swap,
  ball,
  body,
  cancel,
});
export const MOVES = {
  cross: move(
    'Crossover',
    0.43,
    5,
    0.8,
    0.52,
    [
      [0, 0.4, 1.02, 0.36],
      [0.23, 0.54, 0.67, 0.4],
      [0.48, 0, 0.13, 0.51],
      [0.75, -0.43, 0.57, 0.4],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.28, 0.9, 0.1, -0.2, 0.15, 0.13, 0.16],
      [0.65, -2.8, 0.9, 0.23, 0.09, -0.16, -0.25],
      [1, -0.7, 0.4, 0, 0, 0, 0],
    ],
  ),
  double: move(
    'Double crossover',
    0.75,
    9,
    0.92,
    0.35,
    [
      [0, 0.4, 1.02, 0.36],
      [0.2, 0, 0.13, 0.51],
      [0.36, -0.45, 0.86, 0.37],
      [0.5, -0.52, 0.68, 0.41],
      [0.67, 0, 0.13, 0.51],
      [0.83, 0.47, 0.72, 0.36],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.27, -2, 0.2, 0.24, 0.14, -0.16, -0.18],
      [0.52, 1.1, -0.2, -0.15, 0.12, 0.12, 0.16],
      [0.8, 2.4, 0.6, -0.25, 0.1, 0.18, 0.27],
      [1, 0, 0.2, 0, 0, 0, 0],
    ],
    0.82,
  ),
  legs: move(
    'Between the legs',
    0.55,
    6,
    0.45,
    0.56,
    [
      [0, 0.4, 1.02, 0.36],
      [0.23, 0.36, 0.53, 0.27],
      [0.48, 0.02, 0.13, 0.04],
      [0.7, -0.31, 0.53, -0.19],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.27, 0.45, 0, -0.25, 0.22, 0.07, 0.45],
      [0.62, -1.2, 0.35, 0.15, 0.19, -0.09, 0.34],
      [1, 0, 0.3, 0, 0, 0, 0],
    ],
  ),
  behind: move(
    'Behind the back',
    0.62,
    7,
    0.38,
    0.55,
    [
      [0, 0.4, 1.02, 0.36],
      [0.24, 0.54, 0.74, -0.2],
      [0.48, 0.04, 0.13, -0.55],
      [0.7, -0.46, 0.65, -0.26],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.28, 0.4, 0.15, -0.43, 0.1, 0.08, -0.24],
      [0.65, -1.7, 0.8, 0.39, 0.11, -0.14, 0.2],
      [1, -0.3, 0.2, 0, 0, 0, 0],
    ],
  ),
  spin: move(
    'Spin move',
    0.78,
    10,
    0.33,
    0.62,
    [
      [0, 0.4, 1.02, 0.36],
      [0.25, 0.49, 0.79, 0.08],
      [0.5, 0.36, 0.13, -0.35],
      [0.72, -0.45, 0.72, -0.04],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.23, 0.5, 0.5, 1.5, 0.12, 0.07, 0.16],
      [0.55, 0.7, 1.5, 3.8, 0.15, 0.11, -0.19],
      [0.82, -0.6, 1.1, 5.6, 0.06, -0.06, 0.17],
      [1, 0, 0.3, 2 * PI, 0, 0, 0],
    ],
    0.84,
  ),
  hesitate: move(
    'Hesitation',
    0.55,
    4,
    0.65,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.3, 0.45, 1.14, 0.34],
      [0.51, 0.49, 0.94, 0.4],
      [0.7, 0.47, 0.13, 0.59],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.35, 0, -1.4, 0, 0.03, 0, -0.15],
      [0.65, 0.3, 2.9, -0.08, 0.16, 0.07, 0.32],
      [1, 0, 0.9, 0, 0, 0, 0],
    ],
  ),
  inout: move(
    'In and out',
    0.49,
    5,
    0.72,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.24, 0.13, 0.8, 0.48],
      [0.44, 0.15, 0.13, 0.54],
      [0.73, 0.67, 0.67, 0.38],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.25, -0.85, 0.2, 0.19, 0.12, -0.14, -0.16],
      [0.66, 2.2, 0.9, -0.32, 0.08, 0.19, 0.25],
      [1, 0.3, 0.2, 0, 0, 0, 0],
    ],
  ),
  shamgod: move(
    'Shamgod',
    0.72,
    10,
    0.98,
    0.69,
    [
      [0, 0.4, 1.02, 0.36],
      [0.28, 0.72, 0.66, 0.72],
      [0.48, 0.75, 0.13, 0.77],
      [0.65, 0.12, 0.45, 0.63],
      [0.84, -0.43, 0.8, 0.37],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.27, 1.1, 1.0, -0.37, 0.19, 0.19, 0.35],
      [0.53, 0.1, -0.4, -0.14, 0.24, 0.12, 0.15],
      [0.82, -2.5, 0.5, 0.33, 0.11, -0.24, -0.32],
      [1, -0.4, 0.2, 0, 0, 0, 0],
    ],
    0.82,
  ),
  snatch: move(
    'Snatch back',
    0.53,
    7,
    0.62,
    0.56,
    [
      [0, 0.4, 1.02, 0.36],
      [0.27, 0.47, 0.67, 0.75],
      [0.5, 0.02, 0.13, 0.25],
      [0.75, -0.47, 0.74, 0.36],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.25, 0, 0.6, -0.12, 0.13, 0, 0.28],
      [0.55, -0.4, -3.6, 0.1, 0.22, -0.08, -0.35],
      [1, 0, -0.6, 0, 0, 0, 0],
    ],
  ),
  step: move(
    'Step back',
    0.64,
    8,
    0.35,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.23, 0.45, 0.48, 0.41],
      [0.42, 0.43, 0.13, 0.46],
      [0.7, 0.3, 0.83, 0.44],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.2, 0.3, 0.6, -0.16, 0.16, 0.06, 0.33],
      [0.48, -0.4, -3.3, 0.16, 0.13, -0.08, -0.43],
      [0.78, 0, -1.6, 0, 0.08, 0, -0.26],
      [1, 0, 0, 0, 0, 0, 0],
    ],
    0.68,
  ),
  halfspin: move(
    'Half spin',
    0.6,
    6,
    0.42,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.25, 0.48, 0.68, -0.08],
      [0.47, 0.42, 0.13, -0.24],
      [0.72, 0.44, 0.77, 0.24],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.3, 0.5, 0.5, 1.65, 0.13, 0.12, 0.15],
      [0.52, 0.1, -0.3, 1.3, 0.18, 0.05, -0.13],
      [0.8, 1.9, 0.8, -0.25, 0.1, 0.18, 0.21],
      [1, 0.2, 0, 0, 0, 0, 0],
    ],
  ),
  jab: move(
    'Jab step',
    0.43,
    3,
    0.18,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.35, 0.35, 1.26, 0.24],
      [0.67, 0.33, 1.12, 0.32],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.3, 0.55, 0.5, -0.35, 0.14, 0.12, 0.55],
      [0.68, -0.5, -0.45, 0.08, 0.08, -0.05, -0.13],
      [1, 0, 0, 0, 0, 0, 0],
    ],
  ),
  fake: move(
    'Pump fake',
    0.44,
    2,
    0.48,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.36, 0.03, 1.88, 0.27],
      [0.65, 0.04, 1.6, 0.31],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.35, 0, 0, 0, 0.05, 0, 0.04],
      [0.65, 0, 0, 0, 0.14, 0, -0.02],
      [1, 0, 0, 0, 0, 0, 0],
    ],
    0.66,
  ),
  drive: move(
    'Fake drive',
    0.52,
    5,
    0.63,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.25, 0.48, 0.55, 0.55],
      [0.48, 0.47, 0.13, 0.61],
      [0.75, 0.39, 0.8, 0.35],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.25, 1.2, 1.1, -0.43, 0.2, 0.23, 0.43],
      [0.54, -1.5, -0.7, 0.15, 0.15, -0.14, -0.14],
      [1, 0, 0.15, 0, 0, 0, 0],
    ],
  ),
  sizeup: move(
    'Size-up',
    0.83,
    6,
    0.57,
    0.74,
    [
      [0, 0.4, 1.02, 0.36],
      [0.18, 0.53, 0.13, 0.41],
      [0.36, 0.53, 0.89, 0.34],
      [0.5, 0.26, 0.13, 0.46],
      [0.65, 0.48, 0.71, 0.4],
      [0.78, -0.04, 0.13, 0.51],
      [1, -0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.23, 0.35, 0, -0.22, 0.19, 0.08, 0.11],
      [0.48, -0.4, 0, 0.17, 0.12, -0.07, -0.12],
      [0.73, 0.4, 0, -0.2, 0.18, 0.1, 0.13],
      [1, 0, 0, 0, 0, 0, 0],
    ],
    0.86,
  ),
  escape: move(
    'Escape dribble',
    0.56,
    6,
    0.32,
    0,
    [
      [0, 0.4, 1.02, 0.36],
      [0.23, 0.62, 0.58, 0.21],
      [0.5, 0.65, 0.13, 0.05],
      [0.77, 0.57, 0.75, 0.16],
      [1, 0.4, 1.02, 0.36],
    ],
    [
      [0, 0, 0, 0, 0, 0, 0],
      [0.28, 1.1, -0.4, -0.24, 0.13, 0.13, -0.21],
      [0.62, 2.3, -1.1, -0.32, 0.15, 0.19, -0.3],
      [1, 0.5, 0, 0, 0, 0, 0],
    ],
  ),
};
export function movePhase(p) {
  let m = MOVES[p.action];
  return m ? clamp(1 - p.actionT / m.duration, 0, 1) : 0;
}
export function moveBody(p) {
  let m = MOVES[p.action];
  if (!m) return [0, 0, 0, 0, 0, 0];
  let v = sample(m.body, movePhase(p)),
    h = p.moveHand || p.hand;
  return [v[0] * h, v[1], v[2] * h, v[3], v[4] * h, v[5] * h];
}
export function worldToLocal(p, x, z) {
  let c = Math.cos(p.dir),
    s = Math.sin(p.dir),
    dx = x - p.x,
    dz = z - p.z;
  return [c * dx - s * dz, s * dx + c * dz];
}
export function localToWorld(p, x, z) {
  let c = Math.cos(p.dir),
    s = Math.sin(p.dir);
  return [p.x + c * x + s * z, p.z - s * x + c * z];
}
export function resetMotion(p) {
  Object.assign(p, {
    gait: 0,
    gaitSpeed: 0,
    brake: 0,
    slide: 0,
    leanX: 0,
    leanZ: 0,
    moveHand: p.hand,
    moveFrom: null,
    buffer: '',
    bufferT: 0,
    combo: 0,
    comboT: 0,
    exposure: 0,
    dribblePhase: 0,
    foot: [null, null],
    lastSkill: '',
    skillT: 0,
    shootQueued: false,
    gatherLift: 0,
    gatherDunk: false,
  });
}
export function heldBall(p) {
  let m = MOVES[p.action],
    q = movePhase(p),
    h = p.moveHand || p.hand;
  if (p.charging)
    return [
      0.13 * p.hand,
      1.32 +
        0.77 * clamp(p.charge / IDEAL_RELEASE, 0, 1) +
        (p.gatherLift || 0) +
        (p.gatherDunk ? 0.18 * clamp((p.charge - 0.42) / 0.3, 0, 1) : 0),
      p.gatherDunk ? 0.45 : 0.37,
    ];
  if (m) {
    let v = sample(m.ball, q);
    v[0] *= h;
    let from = p.moveFrom;
    if (from && q < 0.16) {
      let t = smooth(q / 0.16);
      v = v.map((x, i) => mix(from[i], x, t));
    }
    if (q > 0.88) {
      let t = smooth((q - 0.88) / 0.12);
      let b = normalBall(p);
      v = v.map((x, i) => mix(x, b[i], t));
    }
    return v;
  }
  return normalBall(p);
}
function normalBall(p) {
  let speed = Math.hypot(p.vx, p.vz),
    q = ((p.dribblePhase % 1) + 1) % 1,
    t = 2 * Math.min(q, 1 - q),
    peak = 0.97 + Math.min(0.11, speed * 0.02) - (p.slide || 0) * 0.1;
  let y = 0.12 + peak * (1 - t * t);
  return [p.hand * (0.39 + speed * 0.014), y, 0.32 + Math.min(0.2, speed * 0.036)];
}
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const flatDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function gaitUpdate(p, dt) {
  let speed = Math.hypot(p.vx, p.vz),
    prior = p.gaitSpeed || 0,
    stance = p.prev?.stance && !p.prev?.sprint ? 1 : 0;
  let filter = 1 - Math.exp(-dt * 12);
  p.brake = mix(
    p.brake || 0,
    clamp(((prior - speed) / Math.max(dt, 0.001)) * 0.027, 0, 0.24),
    filter,
  );
  p.gaitSpeed = speed;
  p.slide = mix(p.slide || 0, stance, filter);
  const running = clamp((speed - 1.6) / 3.9, 0, 1),
    cycleLength = 0.82 + 1.43 * running,
    period = clamp(cycleLength / Math.max(0.7, speed), 0.35, 0.9),
    contact = mix(0.63, 0.45, running),
    swingDuration = clamp(period * (1 - contact), 0.14, 0.36);
  p.gait = (p.gait + (speed * dt) / cycleLength) % 1;
  p.dribblePhase = (p.dribblePhase + dt * (1.55 + speed * 0.16)) % 1;
  const feet = p.foot,
    walking = speed > 0.12,
    halfWidth = 0.155 + (p.slide || 0) * 0.1;
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1,
      q = (p.gait + i * 0.5) % 1,
      base = localToWorld(p, side * halfWidth, 0);
    let f = feet[i];
    if (!f) {
      feet[i] = {
        x: base[0],
        z: base[1],
        y: 0,
        stance: true,
        yaw: p.dir,
        swing: 0,
        duration: swingDuration,
        from: base,
        fromYaw: p.dir,
      };
      continue;
    }
    const reach = flatDistance([f.x, f.z], base),
      yawError = Math.abs(angleDelta(f.yaw ?? p.dir, p.dir));
    if (
      f.stance &&
      ((walking && (q >= contact || reach > 0.54)) ||
        (!walking && (reach > 0.13 || yawError > 1.0)))
    ) {
      // Slow walking and pivoting always leave one supporting foot on the floor.
      if (speed > 3.4 || feet[1 - i]?.stance !== false) {
        f.stance = false;
        f.swing = 0;
        f.duration = walking ? swingDuration : 0.23;
        f.from = [f.x, f.z];
        f.fromYaw = f.yaw ?? p.dir;
      }
    }
    if (!f.stance) {
      f.swing = Math.min(f.duration, (f.swing || 0) + dt);
      const u = clamp(f.swing / f.duration, 0, 1),
        remaining = f.duration - f.swing;
      // Aim ahead of the centre of mass by half a stance, not an instantaneous offset.
      let lead = walking ? Math.min(0.36, period * contact * 0.48) : 0,
        dx = p.vx * (remaining + lead),
        dz = p.vz * (remaining + lead),
        limit = walking ? 0.46 + speed * remaining : 0.0,
        l = Math.hypot(dx, dz);
      if (l > limit && l > 0) {
        dx *= limit / l;
        dz *= limit / l;
      }
      let target = [base[0] + dx, base[1] + dz];
      const blend = smooth(u);
      f.x = mix(f.from[0], target[0], blend);
      f.z = mix(f.from[1], target[1], blend);
      f.y = Math.sin(PI * u) * (0.085 + 0.135 * running) * (1 - (p.slide || 0) * 0.45);
      f.yaw = f.fromYaw + angleDelta(f.fromYaw, p.dir) * blend;
      if (u >= 1) {
        f.stance = true;
        f.y = 0;
        f.swing = 0;
      }
    } else f.y = 0;
  }
}
const motionScalars = /** @type {const} */ ([
  'gaitSpeed',
  'brake',
  'slide',
  'leanX',
  'leanZ',
  'gatherLift',
]);
const motionCycles = /** @type {const} */ (['gait', 'dribblePhase']);

/** @typedef {import('./shared/game/state-types.js').PlayerState} PlayerState */
/**
 * @typedef {Pick<PlayerState,
 * 'id'|'x'|'z'|'vx'|'vz'|'dir'|'foot'|'action'|'actionT'|'actionDur'|'jump'|'jumpDur'|'jumpHeight'|
 * 'charging'|'charge'|'hand'|'moveHand'|'moveFrom'|'gait'|'gaitSpeed'|'brake'|'slide'|'leanX'|'leanZ'|
 * 'gatherLift'|'gatherDunk'|'dribblePhase'> & {prev: Pick<PlayerState['prev'], 'stance'>}} MotionPlayer
 */

/** @param {MotionPlayer} player @param {number} i */
function neutralSupport(player, i) {
  const [x, z] = localToWorld(player, i ? 0.16 : -0.16, 0);
  return {
    x,
    z,
    y: 0,
    yaw: player.dir,
    stance: true,
    swing: 0,
    duration: 0,
    from: [x, z],
    fromYaw: player.dir,
  };
}

export function blendMotion(out, next, k) {
  Object.assign(out, interpolatedMotion(out, next, k));
}

/**
 * The view interpolates only continuous motion fields. Action IDs, ownership and
 * the timers used by the shared pose remain on the latest simulation snapshot.
 * @param {MotionPlayer} previous
 * @param {MotionPlayer} next
 * @param {number} k
 */
export function blendPlayerMotion(previous, next, k) {
  return {
    ...next,
    ...interpolatedMotion(previous, next, k),
    x: mix(previous.x, next.x, k),
    z: mix(previous.z, next.z, k),
    vx: mix(previous.vx, next.vx, k),
    vz: mix(previous.vz, next.vz, k),
    dir: previous.dir + angleDelta(previous.dir, next.dir) * k,
  };
}

/** @param {MotionPlayer} previous @param {MotionPlayer} next @param {number} k */
function interpolatedMotion(previous, next, k) {
  const scalars = /** @type {Pick<MotionPlayer, typeof motionScalars[number]>} */ ({});
  for (const key of motionScalars) scalars[key] = mix(previous[key] || 0, next[key] || 0, k);
  const cycles = /** @type {Pick<MotionPlayer, typeof motionCycles[number]>} */ ({});
  for (const key of motionCycles) {
    const start = previous[key] || 0;
    const end = next[key] || 0;
    const delta = ((end - start + 1.5) % 1) - 0.5;
    cycles[key] = (start + delta * k + 1) % 1;
  }
  const foot = next.foot?.map((future, index) => {
    const displayed = previous.foot?.[index];
    if (!displayed && !future) return null;
    const start = displayed ?? neutralSupport(previous, index);
    const end = future ?? neutralSupport(next, index);
    if (!future && Math.hypot(start.x - end.x, start.y, start.z - end.z) < 0.01) return null;
    const yaw = start.yaw ?? next.dir;
    return {
      ...end,
      x: mix(start.x, end.x, k),
      z: mix(start.z, end.z, k),
      y: mix(start.y, end.y, k),
      yaw: yaw + angleDelta(yaw, end.yaw ?? next.dir) * k,
    };
  }) || [null, null];
  return { ...scalars, ...cycles, foot };
}
// Shared procedural pose. Feet are anchored in world coordinates during stance; joints use two-segment IK.
function knee(a, b, l1, l2, hint) {
  let d = b.map((v, i) => v - a[i]),
    len = Math.hypot(...d) || 0.001,
    n = d.map((x) => x / len),
    l = clamp(len, 0.04, l1 + l2 - 0.001),
    along = (l1 * l1 - l2 * l2 + l * l) / (2 * l),
    height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  let pr = hint.reduce((s, v, i) => s + v * n[i], 0),
    v = hint.map((x, i) => x - pr * n[i]),
    vl = Math.hypot(...v) || 1;
  return a.map((x, i) => x + n[i] * along + (v[i] / vl) * height);
}
const shotPoses = new Set([
  'shoot',
  'pullup',
  'fadeaway',
  'stepShot',
  'hop',
  'floater',
  'layup',
  'reverse',
  'finger',
  'contactLayup',
  'dunk',
  'twoDunk',
  'windmill',
  'tomahawk',
  'reverseDunk',
  'contactDunk',
]);
const dunkPoses = new Set(['dunk', 'twoDunk', 'reverseDunk', 'contactDunk']);

/** @param {MotionPlayer} p */
function locomotionPose(p) {
  let speed = Math.hypot(p.vx, p.vz),
    [, , yaw, crouch, sideLean, reach] = moveBody(p),
    phase = movePhase(p),
    jump = p.charging
      ? p.gatherLift || 0
      : p.jump > 0
        ? Math.sin(PI * clamp(p.jump / (p.jumpDur || 0.58), 0, 1)) * (p.jumpHeight || 0.55)
        : 0;
  let hip =
    0.91 -
    crouch -
    (p.slide || 0) * 0.115 -
    (p.brake || 0) * 0.2 +
    Math.min(0.025, speed * 0.006) * Math.sin(p.gait * PI * 4);
  let [vx, vz] = worldToLocal(p, p.x + p.vx, p.z + p.vz);
  if (!jump) {
    for (let i = 0; i < 2; i++) {
      let f = p.foot?.[i];
      if (f) {
        let [fx, fz] = worldToLocal(p, f.x, f.z),
          reach = Math.min(0.79, Math.hypot(fx - (i ? 1 : -1) * 0.14, fz));
        hip = Math.min(hip, 0.1 + (f.y || 0) + Math.sqrt(0.937 ** 2 - reach ** 2));
      }
    }
  }
  hip = Math.max(0.56, hip);
  let leanX = (p.leanX || 0) * 0.75 + sideLean + clamp(vx * 0.021, -0.11, 0.11),
    leanZ = (p.leanZ || 0) * 0.8 + clamp(vz * 0.028, -0.12, 0.15) - (p.brake || 0) * 0.18;
  let cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    rotate = (/** @type {number[]} */ v) => [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy];
  /** @type {Record<string, number[]>} */
  const points = {
    pelvis: [0, hip, 0],
    chest: [leanX * 0.38, hip + 0.52, leanZ * 0.44],
    neck: [leanX * 0.53, hip + 0.72, leanZ * 0.65],
    head: [leanX * 0.6, hip + 0.92, leanZ * 0.7],
  };
  return { points, hip, speed, yaw, rotate, jump, crouch, reach, phase };
}

/** @param {MotionPlayer} p @param {ReturnType<typeof locomotionPose>} locomotion @param {string} action @param {number} progress @param {boolean} shoot @param {number} i */
function legPose(p, locomotion, action, progress, shoot, i) {
  const { hip, jump, crouch, reach, rotate, phase } = locomotion;
  const side = i ? 1 : -1;
  const f = p.foot?.[i];
  /** @type {number[]} */
  const local = f ? worldToLocal(p, f.x, f.z) : [side * 0.16, 0];
  let swing = Math.sin(PI * phase);
  let foot = [local[0], 0.1 + (f?.y || 0), local[1]];
  if (Object.hasOwn(MOVES, action)) {
    foot[0] += side * crouch * 0.4;
    foot[2] += reach * side * swing;
    foot[1] += 0.11 * Math.abs(reach) * swing;
  }
  if (jump > 0) {
    foot[0] = side * (action === 'hop' ? 0.3 : 0.18);
    foot[2] =
      side *
      (action === 'reverse' || action === 'reverseDunk'
        ? -0.31
        : action === 'finger' || action === 'floater'
          ? 0.26
          : shoot
            ? 0.16
            : 0.09);
    foot[1] = 0.1 + Math.sin(PI * progress) * (action === 'tomahawk' ? 0.24 : 0.13);
  }
  let h = rotate([side * 0.14, hip, 0]);
  let leg = foot.map((v, k) => v - h[k]),
    len = Math.hypot(...leg);
  if (len > 0.948) {
    foot = h.map((v, k) => v + (leg[k] * 0.948) / len);
  }
  return { hipJoint: h, kneeJoint: knee(h, foot, 0.48, 0.47, rotate([0, 0, 1])), foot };
}

/** @param {MotionPlayer} p @param {Pick<import('./shared/game/state.js').GameState['ball'], 'x'|'y'|'z'|'owner'>} [ball] */
function ballAttachment(p, ball) {
  if (ball?.owner !== p.id) return null;
  const [x, z] = worldToLocal(p, ball.x, ball.z);
  return { x, y: ball.y, z, hand: heldBall(p)[0], twoHanded: p.charging || p.action === 'fake' };
}

/** @param {number[]} hand @param {NonNullable<ReturnType<typeof ballAttachment>>} ball @param {number} side @param {number} hip @param {number} jump */
function gripHand(hand, ball, side, hip, jump) {
  const active = ball.hand * side >= 0;
  if (ball.twoHanded) return [ball.x + side * 0.1, ball.y + 0.05 - jump, ball.z - 0.04];
  if (active) return [ball.x, Math.max(hip - 0.33, ball.y + 0.13) - jump, ball.z - 0.02];
  return hand;
}

/** @param {MotionPlayer} p @param {ReturnType<typeof locomotionPose>} locomotion @param {string} action @param {number} progress @param {boolean} shoot @param {ReturnType<typeof ballAttachment>} attachment @param {number} i */
function upperBodyPose(p, locomotion, action, progress, shoot, attachment, i) {
  const { points, hip, jump, rotate, speed } = locomotion;
  const side = i ? 1 : -1;
  let sh = rotate([points.chest[0] + side * 0.275, hip + 0.59, points.chest[2]]);
  let armSwing = Math.sin(p.gait * PI * 2 + i * PI) * Math.min(0.34, speed * 0.08),
    armBend = clamp(speed / 4, 0, 1);
  /** @type {number[]} */
  let hand = [
    side * (0.29 + 0.045 * armBend),
    hip + 0.03 + 0.18 * armBend + 0.12 * armBend * Math.max(0, armSwing / 0.34),
    0.09 + armSwing,
  ];
  if (attachment) {
    hand = gripHand(hand, attachment, side, hip, jump);
  } else if (shoot) {
    let a = progress,
      lift = (1 - a) * 0.74 + 0.34 * Math.sin(PI * a);
    let dunk = dunkPoses.has(action);
    let rev = action === 'reverse' || action === 'reverseDunk';
    let armX = side * (action === 'windmill' ? 0.15 + 0.4 * Math.sin(a * PI * 2) : 0.19);
    hand = [
      armX,
      hip + 0.48 + lift * (dunk ? 0.79 : 0.65),
      rev ? -0.18 : 0.32 + (action === 'tomahawk' ? -0.45 * Math.cos(a * PI) : 0),
    ];
    if (action === 'fadeaway') hand[2] -= 0.25 * Math.sin(a * PI);
    if (action === 'floater' || action === 'finger') {
      hand[2] += 0.26;
      hand[1] -= 0.15;
    }
    if (action === 'contactLayup' || action === 'contactDunk') hand[0] += side * 0.12;
    if (action === 'stepShot') hand[2] -= 0.15;
    if (
      ((dunk && action !== 'twoDunk') ||
        ['reverse', 'finger', 'floater', 'contactLayup'].includes(action)) &&
      side !== p.hand
    )
      hand = [side * 0.42, hip + 0.15, 0.05];
  } else if (['pass', 'bouncePass', 'lobPass'].includes(action)) {
    let phase = clamp(1 - p.actionT / (p.actionDur || 0.38), 0, 1),
      reach = Math.sin(PI * phase);
    hand = [
      side * 0.19,
      hip + (action === 'lobPass' ? 0.64 : action === 'bouncePass' ? 0.18 : 0.4),
      0.31 + 0.35 * reach,
    ];
  } else if (action === 'block') {
    hand = [side * 0.24, hip + 1.18, 0.2];
  } else if (action === 'steal') {
    hand = side === p.hand ? [side * 0.3, hip + 0.35, 0.63] : [side * 0.48, hip + 0.17, 0.15];
  } else if (p.prev?.stance) {
    hand = [side * 0.58, hip + 0.24, 0.24];
  }
  let dx = hand.map((v, j) => v - sh[j]),
    d = Math.hypot(...dx);
  if (d > 0.67) hand = sh.map((v, j) => v + (dx[j] * 0.67) / d);
  return { shoulder: sh, elbow: knee(sh, hand, 0.34, 0.34, [side * 0.6, -0.65, -0.25]), hand };
}

// State actions and their timers come from simulation. The renderer never chooses
// action timing, release or the ball trajectory from a visual resource.
/** @param {MotionPlayer} p @param {Pick<import('./shared/game/state.js').GameState['ball'], 'x'|'y'|'z'|'owner'>} [ball] */
export function poseFor(p, ball) {
  const locomotion = locomotionPose(p);
  const { points, rotate, jump, yaw } = locomotion;
  const action = p.action;
  const progress = clamp(1 - (p.actionT || 0) / (p.actionDur || 0.65), 0, 1);
  const shoot = shotPoses.has(action);
  const attachment = ballAttachment(p, ball);
  for (let i = 0; i < 2; i++) {
    const tag = i ? 'R' : 'L';
    const leg = legPose(p, locomotion, action, progress, shoot, i);
    const arm = upperBodyPose(p, locomotion, action, progress, shoot, attachment, i);
    points['hip' + tag] = leg.hipJoint;
    points['knee' + tag] = leg.kneeJoint;
    points['ankle' + tag] = leg.foot;
    points['shoulder' + tag] = arm.shoulder;
    points['elbow' + tag] = arm.elbow;
    points['hand' + tag] = arm.hand;
  }
  for (const joint of ['pelvis', 'chest', 'neck', 'head']) points[joint] = rotate(points[joint]);
  return { points, jump, yaw };
}
