import { blendPlayerMotion } from '../motion.js';

/** @typedef {import('../graphics/scene.js').RenderState} RenderState */

export function createSnapshotView() {
  /** @type {RenderState|null} */
  let viewState = null;
  /** @type {number|null} */
  let lastFrame = null;
  return {
    reset() {
      viewState = null;
      lastFrame = null;
    },
    /** @param {RenderState} state @param {number} local @param {number} now */
    sample(state, local, now) {
      const dt = Math.max(0, Math.min(0.1, (now - (lastFrame ?? now - 16.7)) / 1000));
      lastFrame = now;
      if (
        !viewState ||
        viewState.players.length !== state.players.length ||
        Math.abs(viewState.tick - state.tick) > 120 ||
        state.phase !== viewState.phase ||
        state.possession !== viewState.possession
      ) {
        viewState = structuredClone(state);
        return viewState;
      }

      const previous = viewState;
      const players = state.players.map((player, index) =>
        blendPlayerMotion(
          previous.players[index],
          player,
          1 - Math.exp(-dt * (index === local ? 44 : 22)),
        ),
      );
      const ball = { ...state.ball };
      // A catch, pass or release switches the authoritative trajectory immediately.
      if (previous.ball.owner === ball.owner && previous.ball.shooter === ball.shooter) {
        const blend = 1 - Math.exp(-dt * 37);
        for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
          ball[axis] = previous.ball[axis] + (ball[axis] - previous.ball[axis]) * blend;
        }
      }
      viewState = { ...state, players, ball };
      return viewState;
    },
  };
}
