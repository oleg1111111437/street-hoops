import { MOVES } from '../motion.js';
import { cleanInput } from '../simulation.js';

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
const removedCommands = new Set(['create', 'matchmake', 'quickplay', 'join']);

export const wireErrors = Object.freeze({
  invalid: { code: 'INVALID_COMMAND', message: 'Invalid message.' },
  unknown: { code: 'UNKNOWN_COMMAND', message: 'Unknown command.' },
  auth: { code: 'INVALID_SESSION', message: 'Account session expired' },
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

/** @param {unknown} value */
export function decodeCommand(value) {
  if (!record(value) || typeof value.type !== 'string') return { error: wireErrors.invalid };
  const { type } = value;
  switch (type) {
    case 'handshake':
      return Number.isSafeInteger(value.protocol) && value.protocol > 0
        ? { command: { type, protocol: value.protocol } }
        : { error: wireErrors.invalid };
    case 'auth':
      return typeof value.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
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
    case 'solo':
      return (value.kind === 'story' && Number.isSafeInteger(value.index) && value.index >= 0) ||
        (value.kind === 'training' && typeof value.index === 'string' && value.index.length <= 64)
        ? { command: { type, kind: value.kind, index: value.index } }
        : { error: wireErrors.invalid };
    case 'input':
      return validInput(value.input)
        ? { command: { type, input: cleanInput(value.input) } }
        : { error: wireErrors.invalid };
    case 'ping':
      return finite(value.t) && value.t >= 0
        ? { command: { type, t: value.t } }
        : { error: wireErrors.invalid };
    case 'ready':
    case 'skip-intro':
    case 'leave':
      return { command: { type } };
    default:
      return removedCommands.has(type) ? { command: { type } } : { error: wireErrors.unknown };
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
        Number.isInteger(value.id)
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
/** @param {unknown} value @returns {SnapshotCursor | null} */
export function readSnapshotCursor(value) {
  if (
    !record(value) ||
    !['start', 'state'].includes(value.type) ||
    typeof value.matchId !== 'string' ||
    !/^[a-f0-9]{48}$/.test(value.matchId) ||
    !Number.isSafeInteger(value.seq) ||
    value.seq < 0 ||
    !Number.isSafeInteger(value.tick) ||
    value.tick < 0 ||
    value.state?.tick !== value.tick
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
