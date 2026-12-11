import { resetMotion } from '../../motion.js';
import { COURT } from './config.js';
import { TEAM_COUNT, TEAM_GAME_PLAYERS, sameTeam } from './roster.js';
import { emit, say } from './events.js';

/** @param {import('./state.js').GameState} s @param {number} who */
export function resetPossession(s, who) {
  if (s.possession !== who) emit(s, { type: 'PossessionChanged', from: s.possession, to: who });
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
    p.x = 0;
    p.z = i === who ? 3.1 : 1.1;
    if (s.players.length === TEAM_GAME_PLAYERS && i !== who) {
      let mate = sameTeam(i, who);
      p.x = mate ? -3.8 : i < TEAM_COUNT ? 1.0 : -2.7;
      p.z = mate ? -0.5 : i < TEAM_COUNT ? 1.1 : -1.6;
      if (Math.abs(p.x) < 1.1 && i >= TEAM_COUNT) p.x = 2.8;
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
      s.players[0].dir = Math.atan2(-(s.players[0].x - COURT.hoopX), COURT.hoopZ - s.players[0].z);
      s.ball.x = s.players[0].x;
      s.ball.z = s.players[0].z;
    }
  }
  s.clock = s.clockMax;
}

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
export function acquire(s, p, reb = false) {
  s.ball.owner = p.id;
  s.ball.shooter = -1;
  s.ball.age = 0;
  s.ball.scored = false;
  if (!sameTeam(s.possession, p.id)) {
    s.clock = s.clockMax;
    s.assistFrom = -1;
  }
  if (s.possession !== p.id) emit(s, { type: 'PossessionChanged', from: s.possession, to: p.id });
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
