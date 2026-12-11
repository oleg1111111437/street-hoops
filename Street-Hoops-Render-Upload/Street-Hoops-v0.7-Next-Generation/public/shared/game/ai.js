import { COURT, IDEAL_RELEASE, dist } from './config.js';
import { blankInput } from './command.js';
import { TEAM_COUNT, TEAM_GAME_PLAYERS, opponent, sameTeam } from './roster.js';

const hypot = Math.hypot;
const fallbackDifficulty = {
  skill: 0.8,
  timingVariance: 0.05,
  openDistance: 1.75,
  moveThreshold: 0.8,
  anticipation: 0,
  blockCharge: 0.36,
};
/** @type {Record<string, typeof fallbackDifficulty>} */
export const AI_DIFFICULTIES = {
  easy: { ...fallbackDifficulty, skill: 0.55, timingVariance: 0.16 },
  normal: { ...fallbackDifficulty, anticipation: 0.09 },
  hard: {
    skill: 1,
    timingVariance: 0,
    openDistance: 1.55,
    moveThreshold: 0.45,
    anticipation: 0.2,
    blockCharge: 0.52,
  },
};

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
function guard(s, p) {
  let q = opponent(s, p);
  if (s.players.length !== TEAM_GAME_PLAYERS || s.ball.owner < 0 || sameTeam(p.id, s.ball.owner))
    return q;
  let mate = s.players.find((v) => v.id !== p.id && sameTeam(v.id, p.id));
  if (mate && dist(mate, q) + 0.2 < dist(p, q))
    return s.players.find((v) => !sameTeam(v.id, p.id) && v.id !== q.id) || q;
  return q;
}

/** @param {import('./state.js').GameState} s */
export function aiInput(s, id = 1, difficulty = 'normal') {
  const policy = Object.hasOwn(AI_DIFFICULTIES, difficulty)
    ? AI_DIFFICULTIES[difficulty]
    : fallbackDifficulty;
  let p = s.players[id],
    o = guard(s, p),
    b = s.ball,
    i = blankInput(),
    skill = policy.skill;
  let tx, tz;
  if (b.owner === id) {
    let d = hypot(p.x - COURT.hoopX, p.z - COURT.hoopZ);
    if (p.charging) {
      i.shoot = p.charge < IDEAL_RELEASE + policy.timingVariance * Math.sin(s.time * 3);
      return i;
    }
    let mate = s.players.find((q) => q.id !== id && sameTeam(q.id, id));
    if (
      mate &&
      dist(p, o) < 1.6 &&
      dist(mate, opponent(s, mate)) > 1.75 &&
      p.cool < 0.1 &&
      Math.sin(s.time * 2) > 0.15
    ) {
      i.pass = 'normal';
      return i;
    }
    let open = dist(p, o) > policy.openDistance,
      range = p.type === 'shooter' ? 7.2 : p.type === 'slasher' ? 3.2 : 5.4;
    if (
      ((d < 1.85 && (dist(p, o) > 1.05 || o.jump > 0.08 || o.stun > 0.12 || s.clock < 4.2)) ||
        (d < range && open && Math.sin(s.time * 1.1) > 0.1) ||
        s.clock < 2.6) &&
      p.cool < 0.1
    ) {
      i.shoot = true;
      return i;
    }
    tx = Math.sin(s.time * 0.83 + id) * 1.25;
    tz = p.type === 'shooter' && open && d > 4.5 ? Math.max(-1, p.z - 0.6) : -4.5;
    if (dist(p, o) < 1.55) {
      let side = p.x < o.x ? -1 : 1;
      tx = o.x + side * 2.15;
      tz = d < 2.6 && s.clock > 4 ? Math.min(1, p.z + 2.4) : o.z - 0.8;
      if (p.cool === 0 && Math.sin(s.time * 3.1) > policy.moveThreshold) {
        let movingToward = p.vx * o.vx + p.vz * o.vz > 2;
        i.move =
          difficulty === 'hard'
            ? movingToward
              ? 'snatch'
              : o.prev.stance
                ? 'shamgod'
                : 'hesitate'
            : ['cross', 'legs', 'behind', 'hesitate', 'escape'][Math.floor(s.time) % 5];
      }
    }
    i.sprint = p.stamina > 34 && d > 3;
  } else if (b.owner < 0) {
    tx = b.x;
    tz = b.z;
    i.sprint = p.stamina > 20;
    i.block = b.y > 1.7 && dist(p, b) < 1.1 && p.cool === 0;
  } else if (sameTeam(id, b.owner)) {
    tx = id < TEAM_COUNT ? 3.6 : -3.6;
    tz = -1.9 + Math.sin(s.time * 0.7 + id) * 1.6;
    i.sprint = dist(p, { x: tx, z: tz }) > 4;
  } else {
    let dx = -(o.x - COURT.hoopX),
      dz = COURT.hoopZ - o.z,
      l = hypot(dx, dz) || 1;
    let anticipation = policy.anticipation;
    tx = o.x + (dx / l) * (1.0 + (1 - skill) * 0.5) + o.vx * anticipation;
    tz = o.z + (dz / l) * (1.0 + (1 - skill) * 0.5) + o.vz * anticipation;
    i.stance = true;
    i.sprint = dist(p, o) > 3;
    if (
      ((o.charging && o.charge > policy.blockCharge) ||
        (o.action === 'fake' && difficulty !== 'hard' && Math.sin(s.time * 3.1) > 0.25)) &&
      dist(p, o) < 1.55 &&
      p.cool === 0
    )
      i.block = true;
    else if (dist(p, o) < 1.12 && p.cool === 0 && Math.sin(s.time * (2 + skill)) > 0.85)
      i.steal = true;
  }
  let dx = tx - p.x,
    dz = tz - p.z,
    l = hypot(dx, dz);
  if (l > 0.12) {
    i.x = dx / l;
    i.z = dz / l;
    i.walk = l < 0.55;
  }
  return i;
}
