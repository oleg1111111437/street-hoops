/** @typedef {ReturnType<import('../simulation.js').createGame>} GameState */
/** @typedef {Pick<GameState, 'ball'|'players'|'score'|'feedback'> & Partial<Pick<GameState, 'events'|'eventSeq'>>} AudioState */

/**
 * The legacy snapshot uses counters. Current snapshots and local ticks carry
 * the original events and can skip events already heard.
 * @param {(type: 'green'|'score'|'bounce'|'steal') => void} play
 */
export function createAudioCues(play) {
  /** @type {GameState['feedback']} */
  let feedback = null;
  let score = 0;
  let passes = 0;
  let stops = 0;
  let eventSeq = 0;
  let bouncing = false;
  let lastBounce = -Infinity;
  /** @param {AudioState} state */
  function observeLegacy(state) {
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
  }

  return {
    /** @param {AudioState} state */
    reset(state) {
      eventSeq = state.eventSeq ?? 0;
      feedback = state.feedback;
      score = state.score[0] + state.score[1];
      passes = state.players.reduce((count, p) => count + p.stats.passes, 0);
      stops = state.players.reduce((count, p) => count + p.stats.steals + p.stats.blocks, 0);
      bouncing = state.ball.owner >= 0 && state.ball.y < 0.21;
      lastBounce = -Infinity;
    },
    /** @param {AudioState} state */
    observe(state) {
      if (state.events) {
        for (const event of state.events) {
          if (event.seq <= eventSeq) continue;
          eventSeq = event.seq;
          if (event.type === 'ShotScored') play('score');
          if (event.type === 'ShotReleased' && event.perfect) play('green');
          if (event.type === 'PassReleased') play('bounce');
          if (event.type === 'BallStolen' || event.type === 'ShotBlocked') play('steal');
        }
        eventSeq = Math.max(eventSeq, state.eventSeq ?? 0);
      } else {
        observeLegacy(state);
      }
      const owner = state.players[state.ball.owner];
      const bounced = !!owner && state.ball.y < 0.21 && owner.action !== 'fake';
      const now = performance.now();
      if (bounced && !bouncing && now - lastBounce >= 170) {
        play('bounce');
        lastBounce = now;
      }
      if (bounced) bouncing = true;
      else if (!owner || state.ball.y > 0.32) bouncing = false;
    },
  };
}
