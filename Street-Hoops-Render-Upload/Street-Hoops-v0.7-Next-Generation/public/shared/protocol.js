import { MOVES } from '../motion.js';
import { cleanInput } from '../simulation.js';
import { PLAY_STOP_NOTICES } from './game/events.js';

export const LEGACY_PROTOCOL = 2;
export const CURRENT_PROTOCOL = 3;
/** @type {readonly number[]} */
export const SUPPORTED_PROTOCOLS = Object.freeze([CURRENT_PROTOCOL, LEGACY_PROTOCOL]);

/** @param {{protocol?: unknown, versions?: unknown}} greeting */
export function negotiateProtocol(greeting) {
  if (Array.isArray(greeting.versions)) {
    const offered = greeting.versions;
    return SUPPORTED_PROTOCOLS.find((version) => offered.includes(version)) ?? null;
  }
  return greeting.protocol === LEGACY_PROTOCOL ? LEGACY_PROTOCOL : null;
}

const actions = ['sprint', 'walk', 'shoot', 'stance', 'steal', 'block', 'boost', 'screen'];
const passes = ['', 'normal', 'bounce', 'lob'];

export const wireErrors = Object.freeze({
  invalid: { code: 'INVALID_COMMAND', message: 'Invalid message.' },
  unknown: { code: 'UNKNOWN_COMMAND', message: 'Unknown command.' },
  auth: { code: 'INVALID_SESSION', message: 'Account session expired' },
  accountChanged: {
    code: 'ACCOUNT_CHANGED',
    message: 'The account changed in another tab. Reload the current account before continuing.',
  },
  resume: { code: 'INVALID_RESUME', message: 'Room session expired. Join again.' },
  stale: { code: 'UPDATE_REQUIRED', message: 'Update the game to connect to this server.' },
});

/** @param {unknown} value @returns {value is Record<string, any>} */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {value is number} */
function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** @param {unknown} value @returns {value is string} */
function validMatchId(value) {
  return typeof value === 'string' && /^[a-f0-9]{48}$/.test(value);
}

/** @param {unknown} value */
function optionalAxis(value) {
  return value === undefined || (finite(value) && value >= -1 && value <= 1);
}

/** @param {unknown} value */
function validInput(value) {
  return (
    record(value) &&
    optionalAxis(value.x) &&
    optionalAxis(value.z) &&
    actions.every((key) => value[key] === undefined || typeof value[key] === 'boolean') &&
    (value.move === undefined ||
      value.move === '' ||
      (typeof value.move === 'string' && Object.hasOwn(MOVES, value.move))) &&
    (value.pass === undefined || passes.includes(value.pass))
  );
}

/** @param {unknown} value @param {number} protocol */
export function decodeCommand(value, protocol = LEGACY_PROTOCOL) {
  if (!record(value) || typeof value.type !== 'string') return { error: wireErrors.invalid };
  const { type } = value;
  switch (type) {
    case 'handshake':
      return Number.isSafeInteger(value.protocol) && value.protocol > 0
        ? {
            command: {
              type,
              protocol: value.protocol,
              ...(value.inputCursor === true && { inputCursor: true }),
            },
          }
        : { error: wireErrors.invalid };
    case 'auth':
      if (value.cookie === true && value.token === undefined) {
        if (
          value.account !== undefined &&
          (typeof value.account !== 'string' || !/^[a-z0-9_]{3,24}$/.test(value.account))
        )
          return { error: wireErrors.auth };
        return {
          command: {
            type,
            cookie: true,
            ...(value.account !== undefined ? { account: value.account } : {}),
          },
        };
      }
      return value.cookie === undefined &&
        typeof value.token === 'string' &&
        /^[a-f0-9]{64}$/.test(value.token)
        ? { command: { type, token: value.token } }
        : { error: wireErrors.auth };
    case 'resume':
      return typeof value.code === 'string' &&
        /^[a-z0-9]{6}$/i.test(value.code) &&
        typeof value.token === 'string' &&
        /^[a-f0-9]{48}$/.test(value.token)
        ? { command: { type, code: value.code.toUpperCase(), token: value.token } }
        : { error: wireErrors.resume };
    case 'ranked':
      return (value.teamSize === undefined || value.teamSize === 1 || value.teamSize === 2) &&
        (value.partner === undefined ||
          (typeof value.partner === 'string' && value.partner.length <= 64))
        ? { command: { type, teamSize: value.teamSize ?? 1, partner: value.partner ?? '' } }
        : { error: wireErrors.invalid };
    case 'friend-create':
      return protocol === CURRENT_PROTOCOL && [1, 2].includes(value.teamSize)
        ? { command: { type, teamSize: value.teamSize } }
        : { error: wireErrors.invalid };
    case 'friend-join':
      return protocol === CURRENT_PROTOCOL && validMatchId(value.lobby)
        ? { command: { type, lobby: value.lobby } }
        : { error: wireErrors.invalid };
    case 'friend-ready':
      return protocol === CURRENT_PROTOCOL ? { command: { type } } : { error: wireErrors.invalid };
    case 'solo':
      return (value.kind === 'story' && Number.isSafeInteger(value.index) && value.index >= 0) ||
        (value.kind === 'training' && typeof value.index === 'string' && value.index.length <= 64)
        ? { command: { type, kind: value.kind, index: value.index } }
        : { error: wireErrors.invalid };
    case 'input': {
      if (!validInput(value.input)) return { error: wireErrors.invalid };
      const input = cleanInput(value.input);
      if (protocol === LEGACY_PROTOCOL) return { command: { type, input } };
      if (!validMatchId(value.matchId) || !Number.isSafeInteger(value.seq) || value.seq <= 0)
        return { error: wireErrors.invalid };
      return { command: { type, input, matchId: value.matchId, seq: value.seq } };
    }
    case 'ping':
      return finite(value.t) && value.t >= 0
        ? { command: { type, t: value.t } }
        : { error: wireErrors.invalid };
    case 'ready':
    case 'skip-intro':
    case 'leave':
    case 'create':
    case 'matchmake':
    case 'quickplay':
    case 'join':
      return { command: { type } };
    default:
      return { error: wireErrors.unknown };
  }
}

/** @param {unknown} value */
export function isServerEvent(value) {
  if (!record(value)) return false;
  switch (value.type) {
    case 'hello':
      return Number.isSafeInteger(value.protocol);
    case 'handshake-ok':
      return Number.isSafeInteger(value.protocol);
    case 'authenticated':
      return typeof value.name === 'string';
    case 'joined':
      return (
        typeof value.code === 'string' &&
        typeof value.token === 'string' &&
        Number.isInteger(value.id) &&
        (value.inputSeq === undefined ||
          (Number.isSafeInteger(value.inputSeq) && value.inputSeq >= 0))
      );
    case 'friend-lobby':
      return (
        validMatchId(value.lobby) &&
        [1, 2].includes(value.teamSize) &&
        Array.isArray(value.members) &&
        typeof value.playing === 'boolean' &&
        typeof value.joinable === 'boolean'
      );
    case 'room':
      return Array.isArray(value.slots) && typeof value.running === 'boolean';
    case 'start':
    case 'state':
      return (
        record(value.state) &&
        Array.isArray(value.state.players) &&
        Array.isArray(value.state.score)
      );
    case 'queue':
      return Number.isSafeInteger(value.found) && Number.isSafeInteger(value.needed);
    case 'reward':
    case 'solo-result':
      return record(value.profile);
    case 'ended':
      return typeof value.reason === 'string';
    case 'pong':
      return finite(value.t);
    case 'error':
      return typeof value.message === 'string';
    default:
      return false;
  }
}

/** @typedef {{matchId: string, seq: number, tick: number}} SnapshotCursor */
/** @param {Record<string, any>} event */
function validGameEvent(event) {
  switch (event.type) {
    case 'ShotReleased':
      return Number.isInteger(event.player) && typeof event.perfect === 'boolean';
    case 'ShotScored':
      return (
        Number.isInteger(event.player) &&
        Number.isInteger(event.team) &&
        [2, 3].includes(event.points)
      );
    case 'PassReleased':
    case 'BallStolen':
    case 'ShotBlocked':
      return Number.isInteger(event.player);
    case 'PossessionChanged':
      return Number.isInteger(event.from) && Number.isInteger(event.to);
    case 'PlayStopped':
      return (
        typeof event.reason === 'string' &&
        Object.hasOwn(PLAY_STOP_NOTICES, event.reason) &&
        Number.isInteger(event.next)
      );
    case 'MatchFinished':
      return (
        Number.isInteger(event.winner) &&
        Array.isArray(event.score) &&
        event.score.length === 2 &&
        event.score.every(Number.isInteger)
      );
    default:
      return false;
  }
}

/** @param {unknown} state @param {number} tick */
function validEventBatch(state, tick) {
  if (!record(state)) return false;
  if (state.events === undefined && state.eventSeq === undefined) return true;
  if (!Number.isSafeInteger(state.eventSeq) || state.eventSeq < 0 || !Array.isArray(state.events))
    return false;
  let seen = 0;
  let previousTick = 0;
  for (const event of state.events) {
    if (
      !record(event) ||
      !Number.isSafeInteger(event.seq) ||
      event.seq <= seen ||
      event.seq > state.eventSeq ||
      !Number.isSafeInteger(event.tick) ||
      event.tick < previousTick ||
      event.tick > tick ||
      !validGameEvent(event)
    )
      return false;
    seen = event.seq;
    previousTick = event.tick;
  }
  return true;
}

/** @param {unknown} value @returns {SnapshotCursor | null} */
export function readSnapshotCursor(value) {
  if (
    !record(value) ||
    !['start', 'state'].includes(value.type) ||
    !validMatchId(value.matchId) ||
    !Number.isSafeInteger(value.seq) ||
    value.seq < 0 ||
    !Number.isSafeInteger(value.tick) ||
    value.tick < 0 ||
    value.state?.tick !== value.tick ||
    !validEventBatch(value.state, value.tick)
  )
    return null;
  return { matchId: value.matchId, seq: value.seq, tick: value.tick };
}

/** @param {SnapshotCursor} previous @param {unknown} value */
export function advanceSnapshot(previous, value) {
  const next = readSnapshotCursor(value);
  return next &&
    next.matchId === previous.matchId &&
    next.seq > previous.seq &&
    next.tick >= previous.tick
    ? next
    : null;
}
