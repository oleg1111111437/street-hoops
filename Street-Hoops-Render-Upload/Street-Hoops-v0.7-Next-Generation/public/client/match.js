import { advanceSnapshot, CURRENT_PROTOCOL, readSnapshotCursor } from '../shared/protocol.js';

/** @typedef {{id: number, token: string, code: string}} Session */

export function createMatchSession() {
  /** @type {Session|null} */
  let session = null;
  /** @type {string|null} */
  let activeMatch = null;
  /** @type {import('../shared/protocol.js').SnapshotCursor|null} */
  let cursor = null;
  let inputSeq = 0;
  return {
    get session() {
      return session;
    },
    /** @param {Session & {inputSeq?: number}} value */
    joined(value) {
      session = { id: value.id, token: value.token, code: value.code };
      if (typeof value.inputSeq === 'number' && value.inputSeq > inputSeq)
        inputSeq = value.inputSeq;
    },
    /** @param {Record<string, any>} event @param {number} protocol */
    start(event, protocol) {
      if (!session || !event.state.players[session.id]) return 'ignore';
      const next = protocol === CURRENT_PROTOCOL ? readSnapshotCursor(event) : null;
      if (protocol === CURRENT_PROTOCOL && !next) return 'ignore';
      const id = next?.matchId ?? session.code;
      if (activeMatch !== null) {
        if (activeMatch !== id) return 'ignore';
        if (cursor && (!next || !advanceSnapshot(cursor, event))) return 'ignore';
        cursor = next;
        return 'refresh';
      }
      activeMatch = id;
      cursor = next;
      return 'start';
    },
    /** @param {Record<string, any>} event @param {number} protocol */
    accepts(event, protocol) {
      if (!session || !activeMatch) return false;
      if (protocol !== CURRENT_PROTOCOL) return true;
      if (!cursor) return false;
      const next = advanceSnapshot(cursor, event);
      if (!next) return false;
      cursor = next;
      return true;
    },
    /** @param {ReturnType<typeof import('../simulation.js').blankInput>} input */
    inputCommand(input) {
      return cursor
        ? { type: 'input', input, matchId: cursor.matchId, seq: ++inputSeq }
        : { type: 'input', input };
    },
    clear() {
      session = null;
      activeMatch = null;
      cursor = null;
      inputSeq = 0;
    },
  };
}
