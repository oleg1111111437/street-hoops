import { MOVES, moveBody, gaitUpdate } from '../../motion.js';
import { COURT, TYPES, clamp, canDunk, DUNK_GATHER_DISTANCE } from './config.js';
import { sameTeam } from './roster.js';

const hypot = Math.hypot;

/**
 * @param {import('./state.js').GameState} s
 * @param {import('./state.js').PlayerState} p
 * @param {import('./state.js').PlayerState} opp
 * @param {import('./command.js').PlayerCommand} input
 * @param {boolean} has
 * @param {typeof MOVES[keyof typeof MOVES] | null} m
 * @param {number} dt
 */
export function movePlayer(s, p, opp, input, has, m, dt) {
  const a = TYPES[p.type];
  let x = input.x,
    z = input.z,
    mag = hypot(x, z);
  if (mag > 1) {
    x /= mag;
    z /= mag;
    mag = 1;
  }
  let screening = !!input.screen && !has && sameTeam(s.possession, p.id) && p.stamina > 10;
  p.screening = screening;
  let sprint = input.sprint && p.stamina > 5 && mag > 0.1,
    speed =
      (sprint ? 5.8 : input.walk ? 1.75 : 3.75) *
      a.speed *
      (p.career?.speed || 1) *
      (has ? 0.92 : 1) *
      (input.stance && !has ? 0.67 * (p.career?.defense || 1) : 1) *
      (p.charging ? 0.26 : 1) *
      (screening ? 0.12 : 1) *
      (p.stun > 0 ? 0.25 : 1) *
      (p.boostT > 0 ? 1.12 : 1) *
      (0.72 + 0.28 * Math.min(1, p.stamina / 50));
  let body = moveBody(p),
    desiredDir = has
      ? p.charging
        ? Math.atan2(-(p.x - COURT.hoopX), COURT.hoopZ - p.z)
        : mag > 0.12 && !m
          ? Math.atan2(x, z)
          : p.dir
      : mag > 0.12 && (!input.stance || sprint)
        ? Math.atan2(x, z)
        : sameTeam(s.possession, p.id)
          ? Math.atan2(-(p.x - COURT.hoopX), COURT.hoopZ - p.z)
          : Math.atan2(opp.x - p.x, opp.z - p.z);
  let turn = Math.atan2(Math.sin(desiredDir - p.dir), Math.cos(desiredDir - p.dir));
  p.dir += clamp(turn, -dt * (sprint ? 6 : 11), dt * (sprint ? 6 : 11));
  let c = Math.cos(p.dir),
    sn = Math.sin(p.dir);
  let tx = x * speed,
    tz = z * speed;
  // A finishing gather takes a short, collision-aware step into reach.
  // Moving away from the basket overrides the assisted footwork.
  const hoopX = COURT.hoopX - p.x;
  const hoopZ = COURT.hoopZ - p.z;
  const hoopDistance = hypot(hoopX, hoopZ);
  if (
    has &&
    p.charging &&
    canDunk(p) &&
    hoopDistance > 0.001 &&
    (mag < 0.12 || x * hoopX + z * hoopZ >= 0)
  ) {
    const approach = clamp((hoopDistance - DUNK_GATHER_DISTANCE) * 7, 0, 2.8);
    tx = (hoopX / hoopDistance) * approach;
    tz = (hoopZ / hoopDistance) * approach;
  }
  if (m) {
    let w = m === MOVES.fake || m === MOVES.jab ? 0.12 : 0.42;
    tx = tx * w + c * body[0] + sn * body[1];
    tz = tz * w - sn * body[0] + c * body[1];
  }
  if (p.jump > 0) {
    tx *= 0.36;
    tz *= 0.36;
  }
  let dx = tx - p.vx,
    dz = tz - p.vz,
    len = hypot(dx, dz),
    accel =
      (mag < 0.12 && !m ? 16 : p.vx * tx + p.vz * tz < 0 ? 14 : sprint ? 10 : 12) *
      (p.stun > 0 ? 0.65 : 1) *
      (p.career?.acceleration || 1),
    max = accel * dt,
    scale = Math.min(1, max / (len || 1)),
    dvx = dx * scale,
    dvz = dz * scale;
  p.vx += dvx;
  p.vz += dvz;
  let oldX = p.x,
    oldZ = p.z;
  p.x = clamp(p.x + p.vx * dt, -COURT.x + COURT.playerMargin, COURT.x - COURT.playerMargin);
  p.z = clamp(p.z + p.vz * dt, COURT.minZ + COURT.playerMargin, COURT.maxZ - COURT.playerMargin);
  p.vx = (p.x - oldX) / dt;
  p.vz = (p.z - oldZ) / dt;
  let leanX = clamp(((c * dvx - sn * dvz) / dt) * 0.023, -0.24, 0.24),
    leanZ = clamp(((sn * dvx + c * dvz) / dt) * 0.02, -0.17, 0.24);
  p.leanX += (leanX - p.leanX) * Math.min(1, dt * 9);
  p.leanZ += (leanZ - p.leanZ) * Math.min(1, dt * 9);
  p.stamina = clamp(
    p.stamina +
      dt *
        (sprint
          ? (p.boostT > 0 ? -9 : -16) / (p.career?.stamina || 1)
          : (m ? 1 : mag > 0.1 ? 5 : 12) * (p.career?.stamina || 1)),
    0,
    100,
  );
}

/** @param {import('./state.js').GameState} s */
export function resolveContacts(s) {
  if (!s.practice) {
    for (let j = 0; j < s.players.length; j++)
      for (let k = j + 1; k < s.players.length; k++) {
        let a = s.players[j],
          b = s.players[k],
          dx = b.x - a.x,
          dz = b.z - a.z,
          d = hypot(dx, dz);
        if (d < 0.68) {
          let nx = d > 0.001 ? dx / d : 1,
            nz = d > 0.001 ? dz / d : 0,
            push = (0.68 - d) / 2;
          let closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
          if (closing > 0) {
            let wa = a.screening ? 0.18 : 1 / (a.career?.strength || 1),
              wb = b.screening ? 0.18 : 1 / (b.career?.strength || 1),
              impulse = closing / (wa + wb);
            a.vx -= impulse * wa * nx;
            a.vz -= impulse * wa * nz;
            b.vx += impulse * wb * nx;
            b.vz += impulse * wb * nz;
          }
          if (!sameTeam(a.id, b.id) && (a.screening || b.screening)) {
            let blocker = a.screening ? a : b,
              defender = a.screening ? b : a;
            if (defender.stun <= 0 && hypot(defender.vx, defender.vz) > 1) {
              blocker.stats.screens++;
              defender.stun = 0.16;
            }
          }
          a.x = clamp(a.x - nx * push, -COURT.x + COURT.playerMargin, COURT.x - COURT.playerMargin);
          b.x = clamp(b.x + nx * push, -COURT.x + COURT.playerMargin, COURT.x - COURT.playerMargin);
          a.z = clamp(
            a.z - nz * push,
            COURT.minZ + COURT.playerMargin,
            COURT.maxZ - COURT.playerMargin,
          );
          b.z = clamp(
            b.z + nz * push,
            COURT.minZ + COURT.playerMargin,
            COURT.maxZ - COURT.playerMargin,
          );
        }
      }
  }
}

/** @param {import('./state.js').GameState} s @param {number} dt */
export function updateGait(s, dt) {
  for (const p of s.players) if (!s.practice || p.id === 0) gaitUpdate(p, dt);
}
