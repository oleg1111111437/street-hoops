/**
 * @typedef {{type: 'ShotScored', player: number, team: number, points: number} |
 * {type: 'PossessionChanged', from: number, to: number} |
 * {type: 'MatchFinished', winner: number, score: [number, number]} |
 * {type: 'PlayStopped', reason: string, next: number}} GameEventData
 * @typedef {GameEventData & {seq: number, tick: number}} GameEvent
 */

/** @param {import('./state.js').GameState} s @param {GameEventData} event */
export function emit(s, event) {
  s.events.push({ ...event, seq: ++s.eventSeq, tick: s.tick });
}

// Text notices remain available to the existing renderer and wire protocols.
/** @param {import('./state.js').GameState} s @param {string} text */
export function say(s, text, duration = 1.6) {
  s.event = text;
  s.eventT = duration;
  s.eventId++;
}
