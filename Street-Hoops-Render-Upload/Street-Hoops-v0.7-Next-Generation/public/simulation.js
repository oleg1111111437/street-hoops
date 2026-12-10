import {
  MOVES,
  movePhase,
  moveBody,
  heldBall,
  localToWorld,
  worldToLocal,
  resetMotion,
  gaitUpdate,
} from './motion.js';
// Shared deterministic gameplay simulation. All game decisions are made here.
export const DT = 1 / 60,
  COURT = {
    x: 7.2,
    minZ: -7.7,
    maxZ: 7.7,
    hoopX: 0,
    hoopZ: -5.75,
    rimY: 3.05,
    rimR: 0.23,
    ballR: 0.12,
  };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
  hypot = Math.hypot;
export const TYPES = {
  balanced: { name: 'All-around', speed: 1, shoot: 1, finish: 1, defense: 1 },
  shooter: { name: 'Sharpshooter', speed: 0.95, shoot: 1.16, finish: 0.86, defense: 0.93 },
  slasher: { name: 'Slasher', speed: 1.1, shoot: 0.88, finish: 1.17, defense: 1 },
  defender: { name: 'Lockdown', speed: 1.01, shoot: 0.9, finish: 0.94, defense: 1.2 },
  playmaker: { name: 'Playmaker', speed: 1.13, shoot: 0.98, finish: 1.01, defense: 0.93 },
  post: { name: 'Post Scorer', speed: 0.87, shoot: 0.95, finish: 1.23, defense: 1.06 },
};
export const teamOf = (id) => id % 2;
const sameTeam = (a, b) => a >= 0 && b >= 0 && teamOf(a) === teamOf(b);
const otherTeam = (id) => 1 - teamOf(id);
function guard(s, p) {
  let q = opponent(s, p);
  if (s.players.length !== 4 || s.ball.owner < 0 || sameTeam(p.id, s.ball.owner)) return q;
  let mate = s.players.find((v) => v.id !== p.id && sameTeam(v.id, p.id));
  if (mate && dist(mate, q) + 0.2 < dist(p, q))
    return s.players.find((v) => !sameTeam(v.id, p.id) && v.id !== q.id) || q;
  return q;
}
function opponent(s, p) {
  let owner = s.players[s.ball.owner];
  if (owner && !sameTeam(p.id, owner.id)) return owner;
  return s.players.filter((q) => !sameTeam(q.id, p.id)).sort((a, b) => dist(p, a) - dist(p, b))[0];
}
export function blankInput() {
  return {
    x: 0,
    z: 0,
    sprint: false,
    walk: false,
    shoot: false,
    stance: false,
    move: '',
    steal: false,
    block: false,
    boost: false,
    pass: '',
    screen: false,
  };
}
export function cleanInput(i = {}) {
  return {
    x: clamp(Number(i.x) || 0, -1, 1),
    z: clamp(Number(i.z) || 0, -1, 1),
    sprint: !!i.sprint,
    walk: !!i.walk,
    shoot: !!i.shoot,
    stance: !!i.stance,
    move: typeof i.move === 'string' && Object.hasOwn(MOVES, i.move) ? i.move : '',
    steal: !!i.steal,
    block: !!i.block,
    boost: !!i.boost,
    pass: ['normal', 'bounce', 'lob'].includes(i.pass) ? i.pass : '',
    screen: !!i.screen,
  };
}
function player(id, type) {
  return {
    id,
    x: 0,
    z: 2,
    vx: 0,
    vz: 0,
    dir: Math.PI,
    stamina: 100,
    charge: 0,
    charging: false,
    action: 'idle',
    actionT: 0,
    jump: 0,
    cool: 0,
    hand: 1,
    stun: 0,
    type: TYPES[type] ? type : 'balanced',
    prev: blankInput(),
    takeover: 0,
    boostT: 0,
    stats: {
      shots: 0,
      made: 0,
      threes: 0,
      steals: 0,
      blocks: 0,
      rebounds: 0,
      turnovers: 0,
      contested: 0,
      passes: 0,
      assists: 0,
      interceptions: 0,
      screens: 0,
    },
  };
}
export function createGame(opts = {}) {
  let s = {
    tick: 0,
    time: 0,
    score: [0, 0],
    target: opts.target === 21 ? 21 : 11,
    winByTwo: opts.winByTwo !== false,
    makeItTakeIt: opts.makeItTakeIt !== false,
    clockMax: Math.max(8, Math.min(30, Number(opts.clock) || 24)),
    clock: 24,
    practice: !!opts.practice,
    players: Array.from({ length: opts.teamSize === 2 && !opts.practice ? 4 : 2 }, (_, i) =>
      player(i, opts.types?.[i]),
    ),
    ball: {
      x: 0,
      y: 1,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: 0,
      shooter: -1,
      points: 0,
      scored: false,
      age: 0,
    },
    phase: 'play',
    pause: 0,
    winner: null,
    event: 'CHECK BALL',
    eventT: 2,
    eventId: 1,
    feedback: null,
    rng: opts.seed >>> 0 || 34129,
    possession: 0,
    practiceSpot: opts.practice && Array.isArray(opts.practiceSpot) ? opts.practiceSpot : null,
  };
  if (opts.careerModifiers) s.players[0].career = { ...opts.careerModifiers };
  if (Array.isArray(opts.modifiers))
    s.players.forEach((p, i) => {
      if (opts.modifiers[i]) p.career = { ...opts.modifiers[i] };
    });
  resetPossession(s, 0);
  return s;
}
function random(s) {
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}
function say(s, text, duration = 1.6) {
  s.event = text;
  s.eventT = duration;
  s.eventId++;
}
function resetPossession(s, who) {
  s.possession = who;
  s.assistFrom = -1;
  s.ball = {
    x: 0,
    y: 1,
    z: 3.1,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: who,
    shooter: -1,
    points: 0,
    scored: false,
    age: 0,
  };
  s.players.forEach((p, i) => {
    p.x = i === who ? 0 : 0;
    p.z = i === who ? 3.1 : 1.1;
    if (s.players.length === 4 && i !== who) {
      let mate = sameTeam(i, who);
      p.x = mate ? -3.8 : i < 2 ? 1.0 : -2.7;
      p.z = mate ? -0.5 : i < 2 ? 1.1 : -1.6;
      if (Math.abs(p.x) < 1.1 && i >= 2) p.x = 2.8;
    }
    p.vx = p.vz = 0;
    p.dir = i === who ? Math.PI : 0;
    p.charge = 0;
    p.charging = false;
    p.action = 'idle';
    p.actionT = 0;
    p.jump = 0;
    p.stun = 0;
    p.cool = 0;
    resetMotion(p);
  });
  if (s.practice) {
    s.players[1].x = 50;
    s.players[1].z = 50;
    if (s.practiceSpot) {
      s.players[0].x = s.practiceSpot[0];
      s.players[0].z = s.practiceSpot[1];
      s.players[0].dir = Math.atan2(-s.players[0].x, COURT.hoopZ - s.players[0].z);
      s.ball.x = s.players[0].x;
      s.ball.z = s.players[0].z;
    }
  }
  s.clock = s.clockMax;
}
function check(s, who, msg) {
  if (s.practice) who = 0;
  else if (
    !sameTeam(who, s.possession) &&
    ['OUT OF BOUNDS', 'SHOT CLOCK VIOLATION'].includes(msg) &&
    s.ball.owner >= 0
  )
    s.players[s.possession].stats.turnovers++;
  s.phase = 'check';
  s.pause = 1.15;
  s.next = who;
  s.ball.owner = -1;
  s.players.forEach((p) => {
    p.charging = false;
    p.charge = 0;
  });
  say(s, msg, 1.4);
}
function acquire(s, p, reb = false) {
  s.ball.owner = p.id;
  s.ball.shooter = -1;
  s.ball.age = 0;
  s.ball.scored = false;
  if (!sameTeam(s.possession, p.id)) {
    s.clock = s.clockMax;
    s.assistFrom = -1;
  }
  s.possession = p.id;
  if (reb) {
    p.stats.rebounds++;
    say(s, 'REBOUND');
  }
  p.action = 'catch';
  p.actionT = 0.26;
  p.buffer = '';
  p.shootQueued = false;
}
function shot(s, p) {
  let b = s.ball,
    opp = opponent(s, p),
    a = TYPES[p.type],
    m = p.career || {},
    d = hypot(p.x, p.z - COURT.hoopZ);
  let timing = p.charge,
    ideal = 0.72;
  let contest = s.practice
    ? 0
    : clamp(
        ((2.25 - dist(p, opp)) / 2.25) * (opp.jump > 0.05 ? 1.25 : opp.prev.stance ? 1 : 0.76),
        0,
        0.95,
      );
  let close = d < 2.1,
    zone = close
      ? 'finish'
      : d >= 6.15
        ? 'three'
        : Math.hypot(p.x, p.z + 0.65) < 0.45 && hypot(p.vx, p.vz) < 0.5
          ? 'free'
          : 'mid',
    shotFactor = zone === 'three' ? m.three : zone === 'free' ? m.free : m.mid,
    perfect =
      Math.abs(timing - ideal) < 0.075 * (shotFactor || 1) + (p.boostT > 0 ? 0.04 : 0) &&
      contest < 0.42;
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
    dunk = close && p.stamina > 35 && d < 1.45;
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
  let g = 9.81;
  b.x = sx;
  b.z = sz;
  b.y = sy;
  b.vx = (targetX - sx) / flight;
  b.vz = (targetZ - sz) / flight;
  b.vy = (COURT.rimY - sy + 0.5 * g * flight * flight) / flight;
  b.owner = -1;
  b.shooter = p.id;
  b.points = d >= 6.15 ? 3 : 2;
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
  s.feedback = {
    player: p.id,
    perfect,
    contest: Math.round(contest * 100),
    timing: Math.round(timing * 100),
    zone,
    shot: kind,
    label: perfect
      ? 'GREEN RELEASE'
      : timing < ideal - 0.075
        ? 'EARLY'
        : timing > ideal + 0.075
          ? 'LATE'
          : 'GOOD RELEASE',
    id: s.tick,
  };
  say(s, perfect ? 'GREEN RELEASE' : `${s.feedback.label}  ·  ${s.feedback.contest}% CONTEST`, 1.3);
  p.charge = 0;
  p.charging = false;
}
function score(s) {
  let b = s.ball,
    i = b.shooter;
  if (i < 0 || b.scored) return;
  b.scored = true;
  s.score[teamOf(i)] += b.points;
  if (s.assistFrom >= 0 && s.assistTo === i && s.time - s.assistTime < 5) {
    s.players[s.assistFrom].stats.assists++;
  }
  s.assistFrom = -1;
  s.players[i].stats.made++;
  if (b.points === 3) s.players[i].stats.threes++;
  s.players[i].takeover = clamp(s.players[i].takeover + 18, 0, 100);
  say(s, `+${b.points}  ·  BUCKET`, 1.8);
  if (
    !s.practice &&
    s.score[teamOf(i)] >= s.target &&
    (!s.winByTwo || s.score[teamOf(i)] - s.score[otherTeam(i)] >= 2)
  ) {
    s.phase = 'over';
    s.winner = teamOf(i);
    say(s, 'GAME OVER', 20);
    return;
  }
  s.phase = 'scored';
  s.pause = 0.9;
  s.next = s.makeItTakeIt ? teamOf(i) : otherTeam(i);
}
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
      : ((kind === 'lob' ? 2.45 : 1.25) - b.y + 0.5 * 9.81 * t * t) / t;
  p.action = kind === 'lob' ? 'lobPass' : kind === 'bounce' ? 'bouncePass' : 'pass';
  p.actionT = p.actionDur = 0.38;
  p.cool = 0.28;
  p.stats.passes++;
  say(s, kind === 'lob' ? 'LOB PASS' : kind === 'bounce' ? 'BOUNCE PASS' : 'PASS', 0.7);
  return true;
}
function updateBall(s, dt) {
  if (s.ball.owner >= 0) {
    updateBallSub(s, dt);
    return;
  }
  // Adaptive substeps cap flight travel to about half a ball radius.
  const travel = Math.hypot(s.ball.vx, s.ball.vy, s.ball.vz) * dt;
  const n = Math.min(24, Math.max(1, Math.ceil(dt * 120 - 1e-8), Math.ceil(travel / 0.055))),
    phase = s.phase;
  for (let i = 0; i < n; i++) {
    updateBallSub(s, dt / n);
    if (s.ball.owner >= 0 || s.phase !== phase) break;
  }
}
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
    b.y += b.vy * dt - 0.5 * 9.81 * dt * dt;
    b.vy -= 9.81 * dt;
  } else {
    b.y = COURT.ballR;
    b.vy = 0;
  }
  b.z += b.vz * dt;
  let r = COURT.ballR,
    h = COURT.rimY,
    rad = hypot(b.x, b.z - COURT.hoopZ);
  if (
    b.shooter >= 0 &&
    !b.scored &&
    oldY > h &&
    b.y <= h &&
    b.vy < 0 &&
    Math.hypot(
      b.x - (b.vx * dt * (h - b.y)) / (oldY - b.y),
      b.z - (b.vz * dt * (h - b.y)) / (oldY - b.y) - COURT.hoopZ,
    ) <
      COURT.rimR - r * 0.55
  ) {
    score(s);
    return;
  }
  if (!b.scored && Math.hypot(b.y - h, rad - COURT.rimR) < r + 0.022 && rad > 1e-4) {
    let dx = b.x / rad,
      dz = (b.z - COURT.hoopZ) / rad,
      rx = dx * COURT.rimR,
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
    b.z < -6.17 + r &&
    b.z > -6.6 &&
    Math.abs(b.x) < 0.95 + r &&
    b.y > 2.86 - r &&
    b.y < 3.96 + r &&
    b.vz < 0
  ) {
    b.z = -6.17 + r;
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
    let drag = Math.pow(0.985, dt * 60);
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
      let from = b.passFrom,
        to = b.passTo;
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
function startMove(s, p, kind) {
  let m = MOVES[kind],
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
function updatePlayer(s, p, input, dt) {
  let b = s.ball,
    opp = opponent(s, p),
    a = TYPES[p.type],
    has = b.owner === p.id,
    edge = (k) => input[k] && !p.prev[k];
  p.boostT = Math.max(0, p.boostT - dt);
  if (edge('boost') && p.takeover >= 100) {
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
  let m = MOVES[p.action];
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
    p.prev = { ...input };
    return;
  }
  if (has) {
    if (input.move && input.move !== p.prev.move) {
      p.buffer = input.move;
      p.bufferT = 0.65;
    }
    if (edge('shoot')) p.shootQueued = true;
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
      m = MOVES[p.action];
    }
  } else {
    p.buffer = '';
    p.shootQueued = false;
  }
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
        ? Math.atan2(-p.x, COURT.hoopZ - p.z)
        : mag > 0.12 && !m
          ? Math.atan2(x, z)
          : p.dir
      : mag > 0.12 && (!input.stance || sprint)
        ? Math.atan2(x, z)
        : sameTeam(s.possession, p.id)
          ? Math.atan2(-p.x, COURT.hoopZ - p.z)
          : Math.atan2(opp.x - p.x, opp.z - p.z);
  let turn = Math.atan2(Math.sin(desiredDir - p.dir), Math.cos(desiredDir - p.dir));
  p.dir += clamp(turn, -dt * (sprint ? 6 : 11), dt * (sprint ? 6 : 11));
  let c = Math.cos(p.dir),
    sn = Math.sin(p.dir);
  let tx = x * speed,
    tz = z * speed;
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
  p.x = clamp(p.x + p.vx * dt, -COURT.x + 0.35, COURT.x - 0.35);
  p.z = clamp(p.z + p.vz * dt, COURT.minZ + 0.35, COURT.maxZ - 0.35);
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
  if (has) {
    if (p.charging && input.shoot) {
      p.charge = Math.min(1.3, p.charge + dt / 0.82);
      let d = hypot(p.x, p.z - COURT.hoopZ),
        close = d < 2.1;
      p.gatherDunk = close && p.stamina > 35 && d < 1.45;
      let lift = clamp((p.charge - 0.39) / 0.33, 0, 1);
      p.gatherLift =
        (p.gatherDunk ? 0.8 : close ? 0.35 : 0.23) *
        (p.career?.vertical || 1) *
        lift *
        lift *
        (3 - 2 * lift);
      if (p.charge >= 1.3) shot(s, p);
    } else if (p.charging && !input.shoot) shot(s, p);
  } else if (!s.practice) {
    if (edge('steal') && p.cool === 0 && p.stamina > 7) {
      p.action = 'steal';
      p.actionT = 0.32;
      p.cool = 0.64;
      p.stamina -= 6;
      let reach = hypot(p.x - b.x, p.z - b.z),
        risk = opp.exposure || 0;
      if (
        b.owner === opp.id &&
        !sameTeam(p.id, opp.id) &&
        dist(p, opp) < 1.35 &&
        reach < 1.28 &&
        random(s) < (opp.charging ? 0.42 : 0.23 + risk * 0.43) * a.defense * (p.career?.steal || 1)
      ) {
        opp.charging = false;
        opp.charge = 0;
        opp.buffer = '';
        opp.action = 'idle';
        opp.actionT = 0;
        acquire(s, p);
        opp.stats.turnovers++;
        p.stats.steals++;
        p.takeover = clamp(p.takeover + 11, 0, 100);
        say(s, 'STEAL');
      } else p.stun = 0.3 / (p.career?.iq || 1);
    }
    if (edge('block') && p.cool === 0 && p.stamina > 7) {
      p.jump = p.jumpDur = 0.56;
      p.jumpHeight = 0.6 * (p.career?.block || 1);
      p.action = 'block';
      p.actionT = p.actionDur = 0.56;
      p.cool = 0.72;
      p.stamina -= 8;
    }
    if (
      p.action === 'block' &&
      p.jump > 0.08 &&
      b.owner === -1 &&
      b.shooter >= 0 &&
      !sameTeam(p.id, b.shooter) &&
      b.age < 0.36 &&
      dist(p, b) < 0.72 * (p.career?.block || 1) &&
      b.y <
        2.38 +
          Math.sin(Math.PI * clamp(p.jump / (p.jumpDur || 0.56), 0, 1)) * (p.jumpHeight || 0.6) +
          0.1 &&
      b.y > 1.65 &&
      worldToLocal(p, b.x, b.z)[1] > -0.18
    ) {
      b.vx += (p.x - b.x) * -2;
      b.vz += (p.z - b.z) * -2;
      b.vy = -2.4;
      b.shooter = -1;
      p.stats.blocks++;
      p.takeover = clamp(p.takeover + 13, 0, 100);
      say(s, 'BLOCKED');
    }
  }
  p.prev = { ...input };
}
export function step(s, inputs = [blankInput(), blankInput()], dt = DT) {
  s.tick++;
  s.time += dt;
  s.eventT = Math.max(0, s.eventT - dt);
  if (s.phase === 'over') return s;
  if (s.phase === 'intro') {
    s.pause -= dt;
    if (s.pause <= 0) {
      s.phase = 'play';
      say(s, 'CHECK BALL', 1.2);
    }
    return s;
  }
  if (s.phase === 'check') {
    s.pause -= dt;
    if (s.pause <= 0) {
      resetPossession(s, s.next);
      s.phase = 'play';
      say(s, 'CHECK BALL', 0.8);
    }
    return s;
  }
  if (s.phase === 'scored') {
    updateBall(s, dt);
    s.pause -= dt;
    if (s.pause <= 0) check(s, s.next, 'CHECK BALL');
    return s;
  }
  if (!s.practice) {
    s.clock -= dt;
    if (s.clock <= 0) {
      s.clock = 0;
      if (!(s.ball.owner < 0 && s.ball.shooter >= 0 && s.ball.age < 2.1 && !s.ball.scored)) {
        check(s, otherTeam(s.possession), 'SHOT CLOCK VIOLATION');
        return s;
      }
    }
  }
  for (let i = 0; i < s.players.length; i++) {
    if (s.practice && i === 1) continue;
    updatePlayer(s, s.players[i], cleanInput(inputs[i]), dt);
  }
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
          a.x = clamp(a.x - nx * push, -COURT.x + 0.35, COURT.x - 0.35);
          b.x = clamp(b.x + nx * push, -COURT.x + 0.35, COURT.x - 0.35);
          a.z = clamp(a.z - nz * push, COURT.minZ + 0.35, COURT.maxZ - 0.35);
          b.z = clamp(b.z + nz * push, COURT.minZ + 0.35, COURT.maxZ - 0.35);
        }
      }
  }
  for (let p of s.players) if (!s.practice || p.id === 0) gaitUpdate(p, dt);
  updateBall(s, dt);
  return s;
}
export function aiInput(s, id = 1, difficulty = 'normal') {
  let p = s.players[id],
    o = guard(s, p),
    b = s.ball,
    i = blankInput(),
    skill = difficulty === 'hard' ? 1 : difficulty === 'easy' ? 0.55 : 0.8;
  let tx, tz;
  if (b.owner === id) {
    let d = hypot(p.x, p.z - COURT.hoopZ);
    if (p.charging) {
      i.shoot =
        p.charge <
        0.72 +
          (difficulty === 'easy' ? 0.16 : difficulty === 'hard' ? 0 : 0.05) * Math.sin(s.time * 3);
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
    let open = dist(p, o) > (difficulty === 'hard' ? 1.55 : 1.75),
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
      if (p.cool === 0 && Math.sin(s.time * 3.1) > (difficulty === 'hard' ? 0.45 : 0.8)) {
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
    tx = id < 2 ? 3.6 : -3.6;
    tz = -1.9 + Math.sin(s.time * 0.7 + id) * 1.6;
    i.sprint = dist(p, { x: tx, z: tz }) > 4;
  } else {
    let dx = -o.x,
      dz = COURT.hoopZ - o.z,
      l = hypot(dx, dz) || 1;
    let anticipation = difficulty === 'hard' ? 0.2 : difficulty === 'normal' ? 0.09 : 0;
    tx = o.x + (dx / l) * (1.0 + (1 - skill) * 0.5) + o.vx * anticipation;
    tz = o.z + (dz / l) * (1.0 + (1 - skill) * 0.5) + o.vz * anticipation;
    i.stance = true;
    i.sprint = dist(p, o) > 3;
    if (
      ((o.charging && o.charge > (difficulty === 'hard' ? 0.52 : 0.36)) ||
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
