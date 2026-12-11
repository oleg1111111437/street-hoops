import { heldBall, localToWorld } from '../../motion.js';
import { COURT, GRAVITY, TICK_HZ, dist } from './config.js';
import { say } from './events.js';
import { check, score } from './match-rules.js';
import { acquire } from './possession.js';
import { otherTeam, sameTeam } from './roster.js';

const hypot = Math.hypot;

/** @param {import('./state.js').GameState} s @param {number} dt */
export function updateBall(s, dt) {
  if (s.ball.owner >= 0) {
    updateBallSub(s, dt);
    return;
  }
  // Adaptive substeps cap flight travel to about half a ball radius.
  const travel = Math.hypot(s.ball.vx, s.ball.vy, s.ball.vz) * dt;
  const n = Math.min(
      24,
      Math.max(1, Math.ceil(dt * (2 * TICK_HZ) - 1e-8), Math.ceil(travel / 0.055)),
    ),
    phase = s.phase;
  for (let i = 0; i < n; i++) {
    updateBallSub(s, dt / n);
    if (s.ball.owner >= 0 || s.phase !== phase) break;
  }
}
/** @param {import('./state.js').GameState} s @param {number} dt */
function updateBallSub(s, dt) {
  let b = s.ball;
  if (b.owner >= 0) {
    let p = s.players[b.owner],
      v = heldBall(p),
      [x, z] = localToWorld(p, v[0], v[2]);
    b.x = x;
    b.z = z;
    b.y = v[1];
    b.spin = (b.spin || 0) + dt * (3 + Math.hypot(p.vx, p.vz));
    return;
  }
  let oldY = b.y;
  b.spin = (b.spin || 0) + dt * 7;
  b.age += dt;
  b.x += b.vx * dt;
  if (b.y > COURT.ballR + 0.001 || Math.abs(b.vy) > 0.001) {
    b.y += b.vy * dt - 0.5 * GRAVITY * dt * dt;
    b.vy -= GRAVITY * dt;
  } else {
    b.y = COURT.ballR;
    b.vy = 0;
  }
  b.z += b.vz * dt;
  let r = COURT.ballR,
    h = COURT.rimY,
    rad = hypot(b.x - COURT.hoopX, b.z - COURT.hoopZ);
  if (
    b.shooter >= 0 &&
    !b.scored &&
    oldY > h &&
    b.y <= h &&
    b.vy < 0 &&
    Math.hypot(
      b.x - (b.vx * dt * (h - b.y)) / (oldY - b.y) - COURT.hoopX,
      b.z - (b.vz * dt * (h - b.y)) / (oldY - b.y) - COURT.hoopZ,
    ) <
      COURT.rimR - r * 0.55
  ) {
    score(s);
    return;
  }
  if (!b.scored && Math.hypot(b.y - h, rad - COURT.rimR) < r + 0.022 && rad > 1e-4) {
    let dx = (b.x - COURT.hoopX) / rad,
      dz = (b.z - COURT.hoopZ) / rad,
      rx = COURT.hoopX + dx * COURT.rimR,
      rz = COURT.hoopZ + dz * COURT.rimR,
      ox = b.x - rx,
      oy = b.y - h,
      oz = b.z - rz,
      len = Math.hypot(ox, oy, oz),
      nx = len > 1e-5 ? ox / len : 0,
      ny = len > 1e-5 ? oy / len : 1,
      nz = len > 1e-5 ? oz / len : 0,
      pen = r + 0.023 - len;
    let vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn < 0) {
      let impulse = -(1 + 0.49) * vn;
      b.vx = (b.vx + impulse * nx) * 0.91;
      b.vy = (b.vy + impulse * ny) * 0.91;
      b.vz = (b.vz + impulse * nz) * 0.91;
      b.spin += vn * 0.15;
    }
    b.x += nx * pen;
    b.y += ny * pen;
    b.z += nz * pen;
  }
  // Backboard plane, in front of support.
  if (
    b.z < COURT.backboardZ + r &&
    b.z > -6.6 &&
    Math.abs(b.x) < 0.95 + r &&
    b.y > 2.86 - r &&
    b.y < 3.96 + r &&
    b.vz < 0
  ) {
    b.z = COURT.backboardZ + r;
    b.vz = -b.vz * 0.67;
    b.vx *= 0.8;
  }
  if (b.y < r) {
    b.y = r;
    b.vy = Math.abs(b.vy) * 0.65;
    b.vx *= 0.83;
    b.vz *= 0.83;
    if (b.vy < 0.38) b.vy = 0;
  }
  if (b.y < 0.2) {
    let drag = Math.pow(0.985, dt * TICK_HZ);
    b.vx *= drag;
    b.vz *= drag;
  }
  if (s.phase !== 'play') return;
  if (Math.abs(b.x) > COURT.x + 0.4 || b.z < COURT.minZ - 0.4 || b.z > COURT.maxZ + 0.4) {
    check(s, b.shooter >= 0 ? otherTeam(b.shooter) : otherTeam(s.possession), 'OUT OF BOUNDS');
    return;
  }
  if (b.passFrom != null && b.age > 0.12 && b.y < 2.65) {
    let c = s.players
      .filter((p) => p.id !== b.passFrom && dist(p, b) < (p.id === b.passTo ? 0.85 : 0.57))
      .sort((a, q) => dist(a, b) - dist(q, b))[0];
    if (c) {
      const from = b.passFrom;
      b.passFrom = null;
      b.passTo = null;
      if (sameTeam(from, c.id)) {
        s.assistFrom = from;
        s.assistTo = c.id;
        s.assistTime = s.time;
        say(s, 'PASS RECEIVED');
      } else {
        s.assistFrom = -1;
        c.stats.interceptions++;
        s.players[from].stats.turnovers++;
        say(s, 'INTERCEPTED');
      }
      acquire(s, c);
      return;
    }
    if (b.age > 1.8) {
      b.passFrom = null;
      b.passTo = null;
    }
  }
  if (b.passFrom != null) return;
  if (b.age > 0.28 && b.y < 2.28 && !(b.shooter >= 0 && b.vy > 0 && b.age < 0.55)) {
    let candidates = s.players
      .filter(
        (p) =>
          dist(p, b) < (p.jump > 0.05 ? 1.05 : 0.75) * (p.career?.rebound || 1) &&
          (!s.practice || p.id === 0),
      )
      .sort((a, c) => dist(a, b) - dist(c, b));
    if (candidates.length) acquire(s, candidates[0], true);
    else if (s.practice && b.age > 3) check(s, 0, 'NEXT SHOT');
  }
}
