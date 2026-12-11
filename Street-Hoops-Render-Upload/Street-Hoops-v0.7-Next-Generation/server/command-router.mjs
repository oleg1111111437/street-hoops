import {
  CURRENT_PROTOCOL,
  decodeCommand,
  SUPPORTED_PROTOCOLS,
  wireErrors,
} from '../public/shared/protocol.js';

/** @template Peer @typedef {(peer: Peer, command: any, now: number) => void} Handler */
/**
 * @template {{protocol: number, transmit: (event: unknown) => void}} Peer
 * @param {{
 *   authenticate: Handler<Peer>, ping: Handler<Peer>, leave: Handler<Peer>,
 *   resume: Handler<Peer>, ranked: Handler<Peer>, solo: Handler<Peer>,
 *   removed: Handler<Peer>, inRoom: Handler<Peer>
 * }} handlers
 */
export function createCommandRouter(handlers) {
  const commands = new Map([
    ['auth', handlers.authenticate],
    ['ping', handlers.ping],
    ['leave', handlers.leave],
    ['resume', handlers.resume],
    ['ranked', handlers.ranked],
    ['solo', handlers.solo],
    ['create', handlers.removed],
    ['matchmake', handlers.removed],
    ['quickplay', handlers.removed],
    ['join', handlers.removed],
  ]);
  /** @type {WeakSet<Peer>} */
  const started = new WeakSet();

  /** @param {Peer} peer @param {unknown} value @param {number} now */
  return (peer, value, now) => {
    if (peer.protocol === 0) return;
    const { command, error } = decodeCommand(value, peer.protocol);
    if (!command) {
      peer.transmit({ type: 'error', ...error });
      return;
    }
    if (command.type === 'handshake') {
      if (started.has(peer)) {
        peer.transmit({ type: 'error', ...wireErrors.invalid });
      } else if (
        !SUPPORTED_PROTOCOLS.includes(command.protocol) ||
        (command.protocol === CURRENT_PROTOCOL && command.inputCursor !== true)
      ) {
        peer.protocol = 0;
        peer.transmit({ type: 'error', ...wireErrors.stale });
      } else {
        peer.protocol = command.protocol;
        started.add(peer);
        peer.transmit({ type: 'handshake-ok', protocol: peer.protocol });
      }
      return;
    }

    started.add(peer);
    const handler = commands.get(command.type) ?? handlers.inRoom;
    handler(peer, command, now);
  };
}
