import { CURRENT_PROTOCOL } from '../public/shared/protocol.js';

import { shotWindow } from '../public/shared/game/offense.js';

const stateFields = [
  'tick',
  'time',
  'score',
  'target',
  'winByTwo',
  'clock',
  'practice',
  'phase',
  'winner',
  'event',
  'eventT',
  'eventId',
  'feedback',
  'possession',
];
const playerFields = [
  'id',
  'x',
  'z',
  'vx',
  'vz',
  'dir',
  'stamina',
  'charge',
  'charging',
  'action',
  'actionDur',
  'actionT',
  'jump',
  'jumpDur',
  'jumpHeight',
  'hand',
  'type',
  'takeover',
  'boostT',
  'foot',
  'gait',
  'dribblePhase',
  'gaitSpeed',
  'brake',
  'slide',
  'leanX',
  'leanZ',
  'gatherLift',
  'gatherDunk',
  'moveFrom',
  'moveHand',
];
const statFields = ['shots', 'made', 'steals', 'blocks', 'assists', 'passes'];
const ballFields = ['x', 'y', 'z', 'owner', 'shooter', 'spin'];

/** @param {Record<string, any>} source @param {string[]} fields */
function project(source, fields) {
  /** @type {Record<string, any>} */
  const result = {};
  for (const field of fields) if (source[field] !== undefined) result[field] = source[field];
  return result;
}

/** @param {ReturnType<typeof import('../public/simulation.js').createGame>} state */
export function projectState(state) {
  return {
    ...project(state, stateFields),
    players: state.players.map((player) => ({
      ...project(player, playerFields),
      ...(player.charging ? { shotWindow: shotWindow(state, player) } : {}),
      prev: { stance: player.prev.stance },
      stats: project(player.stats, statFields),
    })),
    ball: project(state.ball, ballFields),
  };
}

/** @param {any} message @param {number} version */
export function matchEventForWire(message, version) {
  if (message.type !== 'state' && message.type !== 'start') return message;
  const { cursor, ...event } = message;
  if (version !== CURRENT_PROTOCOL) {
    const { events, eventSeq, ...state } = event.state;
    return { ...event, state };
  }
  return { ...event, ...cursor, state: projectState(event.state) };
}
