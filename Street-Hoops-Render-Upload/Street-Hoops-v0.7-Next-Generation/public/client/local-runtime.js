import { frameBudget } from '../performance.js';
import { aiInput, blankInput, step } from '../simulation.js';

/** @typedef {ReturnType<import('../simulation.js').createGame>} GameState */
/** @typedef {ReturnType<typeof blankInput>} Input */

export function createLocalRuntime() {
  let accumulator = 0;
  return {
    reset() {
      accumulator = 0;
    },
    /**
     * @param {GameState} state @param {number} elapsed @param {Input|(() => Input)} input
     * @param {string|null} opponentDifficulty @param {() => void} afterTick
     */
    advance(state, elapsed, input, opponentDifficulty, afterTick) {
      const budget = frameBudget(accumulator, elapsed);
      accumulator = budget.acc;
      for (let tick = 0; tick < budget.ticks; tick++) {
        const opponent =
          opponentDifficulty === null ? blankInput() : aiInput(state, 1, opponentDifficulty);
        step(state, [typeof input === 'function' ? input() : input, opponent]);
        afterTick();
      }
      return budget.dropped;
    },
  };
}
