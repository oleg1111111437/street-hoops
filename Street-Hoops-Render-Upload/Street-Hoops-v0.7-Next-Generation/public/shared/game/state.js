import {
  DEFAULT_TARGET,
  DEFAULT_SHOT_CLOCK,
  MATCH_TARGETS,
  MAX_TEAM_SIZE,
  TYPES,
} from './config.js';
import { blankInput } from './command.js';
import { TEAM_COUNT, TEAM_GAME_PLAYERS } from './roster.js';
import { resetPossession } from './possession.js';

/** @typedef {import('./config.js').Archetype} Archetype */
/** @typedef {import('./state-types.js').GameOptions} GameOptions */
/** @typedef {import('./state-types.js').GameState} GameState */
/** @typedef {import('./state-types.js').PlayerState} PlayerState */

/** @param {number} id @param {string | undefined} type */
function player(id, type) {
  // Possession setup initializes the authored motion fields after the roster is built.
  return /** @type {PlayerState} */ ({
    id,
    x: 0,
    z: 2,
    vx: 0,
    vz: 0,
    dir: Math.PI,
    stamina: 100,
    charge: 0,
    charging: false,
    action: 'idle',
    actionT: 0,
    jump: 0,
    cool: 0,
    hand: 1,
    stun: 0,
    type:
      type && TYPES[/** @type {Archetype} */ (type)] ? /** @type {Archetype} */ (type) : 'balanced',
    prev: blankInput(),
    takeover: 0,
    boostT: 0,
    stats: {
      shots: 0,
      made: 0,
      threes: 0,
      steals: 0,
      blocks: 0,
      rebounds: 0,
      turnovers: 0,
      contested: 0,
      passes: 0,
      assists: 0,
      interceptions: 0,
      screens: 0,
    },
  });
}
/** @param {GameOptions} [opts] @returns {GameState} */
export function createGame(opts = {}) {
  /** @type {GameState} */
  const s = {
    tick: 0,
    time: 0,
    score: [0, 0],
    target: MATCH_TARGETS.find((target) => target === opts.target) ?? DEFAULT_TARGET,
    winByTwo: opts.winByTwo !== false,
    makeItTakeIt: opts.makeItTakeIt !== false,
    clockMax: Math.max(8, Math.min(30, Number(opts.clock) || DEFAULT_SHOT_CLOCK)),
    clock: DEFAULT_SHOT_CLOCK,
    practice: !!opts.practice,
    players: Array.from(
      {
        length: opts.teamSize === MAX_TEAM_SIZE && !opts.practice ? TEAM_GAME_PLAYERS : TEAM_COUNT,
      },
      (_, i) => player(i, opts.types?.[i]),
    ),
    ball: {
      x: 0,
      y: 1,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: 0,
      shooter: -1,
      points: 0,
      scored: false,
      age: 0,
    },
    phase: 'play',
    pause: 0,
    winner: null,
    event: 'CHECK BALL',
    noticeKind: null,
    eventT: 2,
    eventId: 1,
    feedback: null,
    rng: (opts.seed ?? 0) >>> 0 || 34129,
    possession: 0,
    practiceSpot: opts.practice && Array.isArray(opts.practiceSpot) ? opts.practiceSpot : null,
    assistFrom: -1,
    eventSeq: 0,
    events: [],
  };
  if (opts.careerModifiers) s.players[0].career = { ...opts.careerModifiers };
  const { modifiers } = opts;
  if (Array.isArray(modifiers)) {
    s.players.forEach((p, i) => {
      if (modifiers[i]) p.career = { ...modifiers[i] };
    });
  }
  resetPossession(s, 0);
  return s;
}
/** @param {GameState} s */
export function random(s) {
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}
