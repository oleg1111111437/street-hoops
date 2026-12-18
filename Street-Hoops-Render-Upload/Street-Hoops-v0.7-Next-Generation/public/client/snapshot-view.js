import { blendPlayerMotion, heldBall, localToWorld } from '../motion.js';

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
        const owner = state.players.find((player) => player.id === ball.owner);
        const displayedOwner = players.find((player) => player.id === ball.owner);
        // The carried ball and rendered hand must follow the same interpolated
        // body, direction and dribble phase. Do not invent a trajectory for
        // free balls, or reconstruct sparse/inconsistent legacy state.
        let attached = false;
        if (owner && displayedOwner) {
          const [sx, sy, sz] = heldBall(owner);
          const [wx, wz] = localToWorld(owner, sx, sz);
          const [dx, dy, dz] = heldBall(displayedOwner);
          const [x, z] = localToWorld(displayedOwner, dx, dz);
          if (
            Math.hypot(wx - ball.x, sy - ball.y, wz - ball.z) < 0.025 &&
            [x, dy, z].every(Number.isFinite)
          ) {
            Object.assign(ball, { x, y: dy, z });
            attached = true;
          }
        }
        if (!attached) {
          const blend = 1 - Math.exp(-dt * 37);
          for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
            ball[axis] = previous.ball[axis] + (ball[axis] - previous.ball[axis]) * blend;
          }
        }
      }
      viewState = { ...state, players, ball };
      return viewState;
    },
  };
}
