export const PLAY_STOP_NOTICES = {
  outOfBounds: 'OUT OF BOUNDS',
  shotClock: 'SHOT CLOCK VIOLATION',
  checkBall: 'CHECK BALL',
  nextShot: 'NEXT SHOT',
};

/**
 * @typedef {'score'|'perfect'|null} NoticeKind
 * @typedef {keyof typeof PLAY_STOP_NOTICES} PlayStopReason
 * @typedef {{type: 'ShotScored', player: number, team: number, points: number} |
 * {type: 'ShotReleased', player: number, perfect: boolean} |
 * {type: 'PassReleased', player: number} |
 * {type: 'BallStolen', player: number} |
 * {type: 'ShotBlocked', player: number} |
 * {type: 'PossessionChanged', from: number, to: number} |
 * {type: 'MatchFinished', winner: number, score: [number, number]} |
 * {type: 'PlayStopped', reason: PlayStopReason, next: number}} GameEventData
 * @typedef {GameEventData & {seq: number, tick: number}} GameEvent
 */

/** @param {import('./state.js').GameState} s @param {GameEventData} event */
export function emit(s, event) {
  const entry = { ...event, seq: ++s.eventSeq, tick: s.tick };
  s.events.push(entry);
  return entry;
}

// Text notices remain available to the existing renderer and wire protocols.
/** @param {import('./state.js').GameState} s @param {string} text @param {number} duration @param {NoticeKind} kind */
export function say(s, text, duration = 1.6, kind = null) {
  s.event = text;
  s.noticeKind = kind;
  s.eventT = duration;
  s.eventId++;
}
