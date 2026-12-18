import { MOVES, movePhase, moveBody, heldBall, localToWorld, worldToLocal } from '../../motion.js';
import {
  COURT,
  TYPES,
  GRAVITY,
  IDEAL_RELEASE,
  RELEASE_WINDOW,
  MAX_SHOT_CHARGE,
  FINISH_DISTANCE,
  DUNK_DISTANCE,
  clamp,
  dist,
} from './config.js';
import { emit, say } from './events.js';
import { random } from './state.js';
import { opponent, sameTeam } from './roster.js';

const hypot = Math.hypot;

/** @param {{x: number, z: number, stamina: number}} p */
export function canDunk(p) {
  return p.stamina > 35 && hypot(p.x - COURT.hoopX, p.z - COURT.hoopZ) < DUNK_DISTANCE;
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
export function shotContext(s, p) {
  const opp = opponent(s, p);
  const m = p.career || {};
  const d = hypot(p.x - COURT.hoopX, p.z - COURT.hoopZ);
  let contest = s.practice
    ? 0
    : clamp(
        ((2.25 - dist(p, opp)) / 2.25) * (opp.jump > 0.05 ? 1.25 : opp.prev.stance ? 1 : 0.76),
        0,
        0.95,
      );
  const close = d < FINISH_DISTANCE;
  /** @type {NonNullable<import('./state.js').GameState['feedback']>['zone']} */
  const zone = close
    ? 'finish'
    : d >= COURT.threePointRadius
      ? 'three'
      : Math.hypot(p.x, p.z - COURT.freeThrowZ) < 0.45 && hypot(p.vx, p.vz) < 0.5
        ? 'free'
        : 'mid';
  const shotFactor = zone === 'three' ? m.three : zone === 'free' ? m.free : m.mid;
  const halfWidth = RELEASE_WINDOW * (shotFactor || 1) + (p.boostT > 0 ? 0.04 : 0);
  return { d, close, zone, contest, shotFactor, halfWidth, open: contest < 0.42 };
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
export function shotWindow(s, p) {
  const { open, halfWidth } = shotContext(s, p);
  return open ? [IDEAL_RELEASE - halfWidth, IDEAL_RELEASE + halfWidth] : null;
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
function shot(s, p) {
  const { d, close, zone, contest, shotFactor, halfWidth, open } = shotContext(s, p);
  const b = s.ball;
  const a = TYPES[p.type];
  const m = p.career || {};
  const timing = p.charge;
  const ideal = IDEAL_RELEASE;
  const perfect = Math.abs(timing - ideal) < halfWidth && open;
  let accuracy = clamp(
    (close ? 0.92 : 0.82 - Math.max(0, d - 3) * 0.06) *
      (close ? a.finish * (m.finish || 1) : a.shoot * (shotFactor || 1)) -
      (Math.abs(timing - ideal) * 1.15) / (m.composure || 1) -
      (contest * 0.57) / (m.strength || 1) -
      (100 - p.stamina) * 0.0023 -
      Math.min(0.09, hypot(p.vx, p.vz) * 0.014) +
      (p.boostT > 0 ? 0.08 : 0),
    0.04,
    0.97,
  );
  let made = perfect || random(s) < accuracy;
  let offset = made
    ? 0.055 * (random(s) - 0.5)
    : (0.29 + random(s) * 0.69) * (random(s) < 0.5 ? -1 : 1);
  let oz = made ? 0.06 * (random(s) - 0.5) : (0.24 + random(s) * 0.45) * (random(s) < 0.5 ? -1 : 1);
  let speed = Math.max(hypot(p.vx, p.vz), p.shotSpeed || 0),
    skill = p.skillT > 0 ? p.lastSkill : '',
    // The player must take off before releasing a dunk. An early release
    // remains a regular close finish rather than an impossible low dunk.
    dunk = canDunk(p) && heldBall(p)[1] >= COURT.rimY - 0.1;
  let kind = dunk
    ? contest > 0.4
      ? 'contactDunk'
      : skill === 'spin'
        ? 'reverseDunk'
        : skill === 'shamgod'
          ? 'windmill'
          : skill === 'drive'
            ? 'tomahawk'
            : speed > 1.2
              ? 'twoDunk'
              : 'dunk'
    : close
      ? contest > 0.45
        ? 'contactLayup'
        : skill === 'spin'
          ? 'reverse'
          : skill === 'legs'
            ? 'finger'
            : skill === 'hesitate'
              ? 'floater'
              : 'layup'
      : skill === 'step' || skill === 'snatch'
        ? 'stepShot'
        : skill === 'halfspin'
          ? 'fadeaway'
          : speed > 1.0
            ? 'pullup'
            : skill === 'jab'
              ? 'hop'
              : 'shoot';
  let release = heldBall(p),
    [sx, sz] = localToWorld(p, release[0], release[2]),
    sy = release[1];
  let flight = dunk ? 0.39 : close ? 0.92 : clamp(0.88 + d * 0.087, 0.96, 1.78);
  let targetX = COURT.hoopX + offset,
    targetZ = COURT.hoopZ + oz;
  b.x = sx;
  b.z = sz;
  b.y = sy;
  b.vx = (targetX - sx) / flight;
  b.vz = (targetZ - sz) / flight;
  b.vy = (COURT.rimY - sy + 0.5 * GRAVITY * flight * flight) / flight;
  b.owner = -1;
  b.shooter = p.id;
  b.points = d >= COURT.threePointRadius ? 3 : 2;
  b.scored = false;
  b.age = 0;
  p.stats.shots++;
  if (contest > 0.42) p.stats.contested++;
  p.action = kind;
  p.actionT = p.actionDur = dunk ? 0.78 : close ? 0.64 : 0.58;
  p.jumpDur = dunk ? 0.68 : close ? 0.58 : 0.48;
  p.jumpHeight = (dunk ? 0.86 : close ? 0.53 : 0.42) * (m.vertical || 1);
  p.jump =
    p.jumpDur * (1 - Math.asin(clamp((p.gatherLift || 0) / p.jumpHeight, 0, 0.98)) / Math.PI);
  p.gatherLift = 0;
  p.gatherDunk = false;
  p.cool = 0.48;
  p.buffer = '';
  p.shootQueued = false;
  p.stamina = clamp(p.stamina - (close ? 9 : 4), 0, 100);
  const feedback = {
    player: p.id,
    perfect,
    contest: Math.round(contest * 100),
    timing: Math.round(timing * 100),
    zone,
    shot: kind,
    label: perfect
      ? 'GREEN RELEASE'
      : timing < ideal - RELEASE_WINDOW
        ? 'EARLY'
        : timing > ideal + RELEASE_WINDOW
          ? 'LATE'
          : 'GOOD RELEASE',
    id: s.tick,
  };
  s.feedback = feedback;
  emit(s, { type: 'ShotReleased', player: p.id, perfect });
  say(
    s,
    perfect ? 'GREEN RELEASE' : `${feedback.label}  ·  ${feedback.contest}% CONTEST`,
    1.3,
    perfect ? 'perfect' : null,
  );
  p.charge = 0;
  p.charging = false;
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p @param {string} kind */
function passBall(s, p, kind) {
  let mate = s.players.find((q) => q.id !== p.id && sameTeam(q.id, p.id));
  if (!mate || p.cool > 0.1 || p.charging) return false;
  let b = s.ball,
    d = dist(p, mate),
    t =
      clamp(d / (kind === 'normal' ? 11 : kind === 'bounce' ? 9 : 7), 0.28, 0.95) /
      (p.career?.passing || 1);
  let tx = mate.x + mate.vx * t * 0.55,
    tz = mate.z + mate.vz * t * 0.55;
  b.owner = -1;
  b.shooter = -1;
  b.passFrom = p.id;
  b.passTo = mate.id;
  b.age = 0;
  b.scored = false;
  b.points = 0;
  b.vx = (tx - b.x) / t;
  b.vz = (tz - b.z) / t;
  b.vy =
    kind === 'bounce'
      ? -Math.max(0.5, (b.y / t) * 0.9)
      : ((kind === 'lob' ? 2.45 : 1.25) - b.y + 0.5 * GRAVITY * t * t) / t;
  p.action = kind === 'lob' ? 'lobPass' : kind === 'bounce' ? 'bouncePass' : 'pass';
  p.actionT = p.actionDur = 0.38;
  p.cool = 0.28;
  p.stats.passes++;
  emit(s, { type: 'PassReleased', player: p.id });
  say(s, kind === 'lob' ? 'LOB PASS' : kind === 'bounce' ? 'BOUNCE PASS' : 'PASS', 0.7);
  return true;
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p @param {string} kind */
function startMove(s, p, kind) {
  let m = MOVES[/** @type {keyof typeof MOVES} */ (kind)],
    o = opponent(s, p);
  if (!m || p.stamina < m.cost + 1 || p.charging || p.stun > 0) return false;
  let from = heldBall(p);
  p.combo = p.comboT > 0 ? Math.min(5, p.combo + 1) : 1;
  p.comboT = 1.15;
  p.stamina = clamp(p.stamina - m.cost / (p.career?.handling || 1) - (p.combo > 3 ? 3 : 0), 0, 100);
  p.moveFrom = from;
  p.moveHand = p.hand;
  p.action = kind;
  p.actionT = p.actionDur = m.duration;
  p.cool = 0;
  p.lastSkill = kind;
  p.skillT = 1.3;
  p.exposure = m.risk;
  p.buffer = '';
  p.bufferT = 0;
  // A defender must already be moving in the wrong direction or reaching to lose balance.
  if (
    !s.practice &&
    dist(p, o) < 1.5 &&
    kind !== 'fake' &&
    kind !== 'jab' &&
    Math.hypot(o.vx, o.vz) > 1.65
  ) {
    let body = moveBody({ ...p, actionT: m.duration * 0.3 }),
      [dx, dz] = worldToLocal(p, p.x + o.vx, p.z + o.vz);
    if (dx * body[0] + dz * body[1] < -1.6 && (o.prev.steal || !o.prev.stance)) {
      o.stun = 0.4;
      p.takeover = clamp(p.takeover + 7, 0, 100);
      say(s, 'ANKLE BREAKER', 1);
      return true;
    }
  }
  say(s, m.label.toUpperCase() + (p.combo > 1 ? '  ·  x' + p.combo : ''), 0.8);
  return true;
}

/**
 * @param {import('./state.js').GameState} s
 * @param {import('./state.js').PlayerState} p
 * @param {import('./command.js').PlayerCommand} input
 * @param {boolean} has
 * @param {number} dt
 */
export function prepareAction(s, p, input, has, dt) {
  p.boostT = Math.max(0, p.boostT - dt);
  if (input.boost && !p.prev.boost && p.takeover >= 100) {
    p.takeover = 0;
    p.boostT = 12;
    say(s, 'TAKEOVER ACTIVATED', 2);
  }
  p.cool = Math.max(0, p.cool - dt);
  p.stun = Math.max(0, p.stun - dt);
  p.jump = Math.max(0, p.jump - dt);
  p.comboT = Math.max(0, p.comboT - dt);
  p.skillT = Math.max(0, p.skillT - dt);
  p.bufferT = Math.max(0, p.bufferT - dt);
  if (!p.bufferT) p.buffer = '';
  let prevPhase = movePhase(p);
  p.actionT = Math.max(0, p.actionT - dt);
  /** @type {typeof MOVES[keyof typeof MOVES] | null} */
  let m = MOVES[/** @type {keyof typeof MOVES} */ (p.action)] ?? null;
  if (m) {
    let q = movePhase(p);
    if (m.swap && prevPhase < m.swap && q >= m.swap) p.hand = -p.moveHand;
    if (p.action === 'double' && prevPhase < 0.69 && q >= 0.69) p.hand = p.moveHand;
    p.exposure = (m.risk * Math.sin(Math.PI * q)) / (p.career?.handling || 1);
  } else p.exposure = 0;
  if (!p.actionT) {
    p.action = 'idle';
    m = null;
  }
  if (has && input.pass && input.pass !== p.prev.pass && passBall(s, p, input.pass)) {
    return undefined;
  }
  if (has) {
    if (input.move && input.move !== p.prev.move) {
      p.buffer = input.move;
      p.bufferT = 0.65;
    }
    if (input.shoot && !p.prev.shoot) p.shootQueued = true;
    if (!input.shoot && !p.charging) p.shootQueued = false;
    let canCancel = !m ? p.cool < 0.1 : movePhase(p) >= m.cancel;
    if (canCancel && p.shootQueued && input.shoot && !p.charging) {
      p.charging = true;
      p.charge = 0;
      p.gatherLift = 0;
      p.gatherDunk = false;
      p.shotSpeed = hypot(p.vx, p.vz);
      p.shootQueued = false;
      p.buffer = '';
      p.action = 'idle';
      p.actionT = 0;
      m = null;
    } else if (canCancel && p.buffer && !p.charging && p.cool < 0.1) {
      startMove(s, p, p.buffer);
      m = MOVES[/** @type {keyof typeof MOVES} */ (p.action)] ?? null;
    }
  } else {
    p.buffer = '';
    p.shootQueued = false;
  }
  return m;
}

/**
 * @param {import('./state.js').GameState} s
 * @param {import('./state.js').PlayerState} p
 * @param {import('./command.js').PlayerCommand} input
 * @param {number} dt
 */
export function updateShot(s, p, input, dt) {
  if (p.charging && input.shoot) {
    p.charge = Math.min(MAX_SHOT_CHARGE, p.charge + dt / 0.82);
    let d = hypot(p.x - COURT.hoopX, p.z - COURT.hoopZ),
      close = d < FINISH_DISTANCE;
    p.gatherDunk = canDunk(p);
    let lift = clamp((p.charge - 0.39) / 0.33, 0, 1);
    p.gatherLift =
      (p.gatherDunk ? 0.8 : close ? 0.35 : 0.23) *
      (p.career?.vertical || 1) *
      lift *
      lift *
      (3 - 2 * lift);
    if (p.charge >= 1.3) shot(s, p);
  } else if (p.charging && !input.shoot) shot(s, p);
}
