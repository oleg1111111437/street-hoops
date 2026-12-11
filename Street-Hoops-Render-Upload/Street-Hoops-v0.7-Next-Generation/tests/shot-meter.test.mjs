import assert from 'node:assert/strict';
import test from 'node:test';
import { COURT, IDEAL_RELEASE } from '../public/shared/game/config.js';
import { shotWindow } from '../public/shared/game/offense.js';
import { createGame, blankInput, step } from '../public/simulation.js';
import { projectState } from '../server/state-snapshot.mjs';

test('the rendered timing interval follows the same perfect-release boundaries as practice and Ranked', () => {
  for (const practice of [false, true]) {
    const state = createGame({ practice, seed: 58 });
    state.phase = 'play';
    const shooter = state.players[0];
    const defender = state.players[1];
    state.ball.owner = 0;
    shooter.x = 0;
    shooter.z = COURT.hoopZ + COURT.threePointRadius + 0.3;
    shooter.stamina = 20;
    defender.x = 5;
    shooter.charging = true;
    const standard = shotWindow(state, shooter);
    assert.ok(standard);
    assert.ok(standard[0] < IDEAL_RELEASE && standard[1] > IDEAL_RELEASE);
    const career = shooter.career;
    shooter.career = { ...career, three: 1.2 };
    shooter.boostT = 2;
    const boosted = shotWindow(state, shooter);
    assert.ok(boosted && boosted[0] < standard[0] && boosted[1] > standard[1]);
    assert.deepEqual(projectState(state).players[0].shotWindow, boosted);
    for (const [charge, perfect] of [
      [boosted[0] - 0.0001, false],
      [boosted[0] + 0.0001, true],
      [boosted[1] - 0.0001, true],
      [boosted[1] + 0.0001, false],
    ]) {
      const next = structuredClone(state);
      next.players[0].charge = Number(charge);
      step(next, [blankInput(), blankInput()]);
      assert.equal(next.feedback?.perfect, perfect);
    }
    defender.x = shooter.x;
    defender.z = shooter.z;
    assert.equal(shotWindow(state, shooter) === null, !practice);
  }
});
