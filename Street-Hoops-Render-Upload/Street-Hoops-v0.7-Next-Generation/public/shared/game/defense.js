import { worldToLocal } from '../../motion.js';
import { TYPES, clamp, dist } from './config.js';
import { emit, say } from './events.js';
import { acquire } from './possession.js';
import { sameTeam } from './roster.js';
import { random } from './state.js';

const hypot = Math.hypot;

/**
 * @param {import('./state.js').GameState} s
 * @param {import('./state.js').PlayerState} p
 * @param {import('./state.js').PlayerState} opp
 * @param {import('./command.js').PlayerCommand} input
 */
export function defend(s, p, opp, input) {
  const b = s.ball;
  const a = TYPES[p.type];
  if (input.steal && !p.prev.steal && p.cool === 0 && p.stamina > 7) {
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
      emit(s, { type: 'BallStolen', player: p.id });
      p.takeover = clamp(p.takeover + 11, 0, 100);
      say(s, 'STEAL');
    } else p.stun = 0.3 / (p.career?.iq || 1);
  }
  if (input.block && !p.prev.block && p.cool === 0 && p.stamina > 7) {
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
    emit(s, { type: 'ShotBlocked', player: p.id });
    p.takeover = clamp(p.takeover + 13, 0, 100);
    say(s, 'BLOCKED');
  }
}
