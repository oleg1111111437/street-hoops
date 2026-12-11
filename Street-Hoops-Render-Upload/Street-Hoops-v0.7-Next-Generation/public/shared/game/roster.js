import { MAX_TEAM_SIZE, dist } from './config.js';

export const TEAM_COUNT = 2;
export const TEAM_GAME_PLAYERS = MAX_TEAM_SIZE * TEAM_COUNT;
/** @param {number} id */
export const teamOf = (id) => id % TEAM_COUNT;

// Roster order alternates teams: the first pair leads off, then their teammates.
export const TEAM_ROSTERS = [0, 1].map((team) =>
  Array.from({ length: MAX_TEAM_SIZE }, (_, slot) => team + slot * TEAM_COUNT),
);
/** @param {number} a @param {number} b */
export const sameTeam = (a, b) => a >= 0 && b >= 0 && teamOf(a) === teamOf(b);
/** @param {number} id */
export const otherTeam = (id) => 1 - teamOf(id);

/** @param {import('./state.js').GameState} s @param {import('./state.js').PlayerState} p */
export function opponent(s, p) {
  let owner = s.players[s.ball.owner];
  if (owner && !sameTeam(p.id, owner.id)) return owner;
  return s.players.filter((q) => !sameTeam(q.id, p.id)).sort((a, b) => dist(p, a) - dist(p, b))[0];
}
