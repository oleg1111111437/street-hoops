import { DT } from './shared/game/config.js';
import { blankInput, cleanInput } from './shared/game/command.js';
import { updateBall } from './shared/game/ball-physics.js';
import { defend } from './shared/game/defense.js';
import { advanceClock, advanceScorePause } from './shared/game/match-rules.js';
import { movePlayer, resolveContacts, updateGait } from './shared/game/movement.js';
import { prepareAction, updateShot } from './shared/game/offense.js';
import { opponent } from './shared/game/roster.js';

export { DT, COURT, TYPES } from './shared/game/config.js';
export { blankInput, cleanInput } from './shared/game/command.js';
export { teamOf } from './shared/game/roster.js';
export { createGame } from './shared/game/state.js';
export { aiInput } from './shared/game/ai.js';

/**
 * @param {import('./shared/game/state.js').GameState} s
 * @param {(Partial<import('./shared/game/command.js').PlayerCommand> | undefined)[]} [inputs]
 * @param {number} [dt]
 */
export function step(s, inputs = [], dt = DT) {
  s.tick++;
  s.time += dt;
  s.eventT = Math.max(0, s.eventT - dt);
  s.events.length = 0;
  if (s.phase === 'scored') {
    updateBall(s, dt);
    advanceScorePause(s, dt);
    return s;
  }
  if (!advanceClock(s, dt)) return s;

  // Roster order is part of the rules: each player sees the previous player's changes.
  for (const p of s.players) {
    if (s.practice && p.id === 1) continue;
    const input = cleanInput(inputs[p.id]);
    const hasBall = s.ball.owner === p.id;
    const opp = opponent(s, p);
    const move = prepareAction(s, p, input, hasBall, dt);
    if (move !== undefined) {
      movePlayer(s, p, opp, input, hasBall, move, dt);
      if (hasBall) updateShot(s, p, input, dt);
      else if (!s.practice) defend(s, p, opp, input);
    }
    p.prev = { ...input };
  }

  resolveContacts(s);
  updateGait(s, dt);
  updateBall(s, dt);
  return s;
}
