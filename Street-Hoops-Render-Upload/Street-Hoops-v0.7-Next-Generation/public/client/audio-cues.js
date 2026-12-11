/** @typedef {ReturnType<import('../simulation.js').createGame>} GameState */

/**
 * Use snapshot fields supported by both wire versions. A render retry or a
 * duplicate snapshot has the same counters and cannot replay a sound.
 * @param {(type: 'green'|'score'|'bounce'|'steal') => void} play
 */
export function createAudioCues(play) {
  /** @type {GameState['feedback']} */
  let feedback = null;
  let score = 0;
  let passes = 0;
  let stops = 0;
  let bouncing = false;
  return {
    /** @param {GameState} state */
    reset(state) {
      feedback = state.feedback;
      score = state.score[0] + state.score[1];
      passes = state.players.reduce((count, p) => count + p.stats.passes, 0);
      stops = state.players.reduce((count, p) => count + p.stats.steals + p.stats.blocks, 0);
      bouncing = false;
    },
    /** @param {GameState} state */
    observe(state) {
      const nextScore = state.score[0] + state.score[1];
      const nextPasses = state.players.reduce((count, p) => count + p.stats.passes, 0);
      const nextStops = state.players.reduce(
        (count, p) => count + p.stats.steals + p.stats.blocks,
        0,
      );
      if (state.feedback?.perfect && state.feedback.id !== feedback?.id) play('green');
      if (nextScore > score) play('score');
      if (nextPasses > passes) play('bounce');
      if (nextStops > stops) play('steal');
      feedback = state.feedback;
      score = nextScore;
      passes = nextPasses;
      stops = nextStops;
      const owner = state.players[state.ball.owner];
      const bounced = !!owner && state.ball.y < 0.21 && owner.action !== 'fake';
      if (bounced && !bouncing) play('bounce');
      bouncing = bounced;
    },
  };
}
