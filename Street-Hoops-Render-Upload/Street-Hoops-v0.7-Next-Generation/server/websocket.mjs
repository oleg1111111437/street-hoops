import { WebSocket, WebSocketServer } from 'ws';
import { acceptsOrigin } from './request-origin.mjs';
import { readSessionCookie } from './session-cookie.mjs';
import { LEGACY_PROTOCOL, SUPPORTED_PROTOCOLS, wireErrors } from '../public/shared/protocol.js';
import { createCommandRouter } from './command-router.mjs';

const maxConnections = 400;
const maxMessageBytes = 8192;
const maxBufferedBytes = 256 * 1024;
const maxMessagesPerSecond = 140;

/**
 * @typedef {{
 *   socket: import('node:net').Socket,
 *   read: number,
 *   written: number,
 *   lastPong: number
 * }} Connection
 */

/**
 * @param {Pick<ReturnType<typeof import('./game-service.mjs').createGameService>, 'commands'|'connect'|'disconnect'>} game
 * @param {Pick<ReturnType<typeof import('./metrics.mjs').createMetrics>, 'received'|'sent'>} metrics
 */
export function createWebSocketTransport(
  game,
  metrics,
  {
    pingEveryMs = 30000,
    pongTimeoutMs = 90000,
    publicOrigin = '',
    gamepushOrigin = '',
    playgamaOrigin = '',
    gamepixOrigin = '',
    pokiOrigin = '',
    crazyGamesOrigin = '',
  } = {},
) {
  const server = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    handleProtocols: () => false,
    maxPayload: maxMessageBytes,
    maxBufferedChunks: 128,
    maxFragments: 128,
    closeTimeout: 1000,
  });
  const route = createCommandRouter(game.commands);
  /** @type {Map<WebSocket, Connection>} */
  const connections = new Map();
  // Each room broadcast uses a fresh event. Reuse its wire bytes across peers.
  const encodedBroadcasts = new WeakMap();
  let closing = false;

  /** @param {Connection} connection */
  function sample(connection) {
    const { bytesRead, bytesWritten } = connection.socket;
    metrics.received(bytesRead - connection.read);
    metrics.sent(bytesWritten - connection.written);
    connection.read = bytesRead;
    connection.written = bytesWritten;
  }

  const heartbeat = setInterval(() => {
    const now = performance.now();
    for (const [client, entry] of connections) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (now - entry.lastPong >= pongTimeoutMs || client.bufferedAmount >= maxBufferedBytes) {
        client.terminate();
      } else {
        client.ping();
      }
    }
  }, pingEveryMs).unref();

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:stream').Duplex} stream
   * @param {Buffer} head
   */
  function upgrade(req, stream, head) {
    const platform =
      req.url === '/ws/playgama'
        ? 'playgama'
        : req.url === '/ws/gamepush'
          ? 'gamepush'
          : req.url === '/ws/gamepix'
            ? 'gamepix'
            : req.url === '/ws/poki'
              ? 'poki'
              : req.url === '/ws/crazygames';
    const portalOrigin =
      platform === 'playgama'
        ? playgamaOrigin
        : platform === 'gamepush'
          ? gamepushOrigin
          : platform === 'gamepix'
            ? gamepixOrigin
            : platform === 'poki'
              ? pokiOrigin
              : crazyGamesOrigin;
    const cookieToken = platform ? '' : readSessionCookie(req.headers.cookie);
    if (
      closing ||
      (platform
        ? !portalOrigin || req.headers.origin !== portalOrigin
        : req.url !== '/ws' ||
          !acceptsOrigin(req.headers.origin, req.headers.host, publicOrigin)) ||
      (cookieToken && (!req.headers.origin || req.headers['sec-fetch-site'] === 'cross-site')) ||
      req.headers['sec-websocket-version'] !== '13' ||
      connections.size >= maxConnections
    ) {
      stream.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }

    const socket = /** @type {import('node:net').Socket} */ (stream);
    const read = socket.bytesRead - head.byteLength;
    server.handleUpgrade(req, stream, head, (client) => {
      const connection = {
        socket,
        read,
        written: socket.bytesWritten,
        lastPong: performance.now(),
      };
      connections.set(client, connection);
      const available = () => client.readyState === WebSocket.OPEN && !socket.destroyed;
      const transmit = (/** @type {unknown} */ event, shared = false) => {
        if (!available()) return;
        const key = shared && event && typeof event === 'object' ? event : null;
        let packet = key && encodedBroadcasts.get(key);
        if (!packet) {
          const data = JSON.stringify(event);
          packet = { data, bytes: Buffer.byteLength(data) };
          if (key) encodedBroadcasts.set(key, packet);
        }
        if (client.bufferedAmount + packet.bytes > maxBufferedBytes) {
          client.terminate();
          return;
        }
        client.send(packet.data);
      };
      const peer = game.connect(transmit, available, cookieToken, platform);
      let window = performance.now();
      let count = 0;

      client.on('pong', () => {
        connection.lastPong = performance.now();
      });
      // ws owns protocol errors and the close handshake. Domain cleanup runs once on close.
      client.on('error', () => {});
      client.once('close', () => {
        sample(connection);
        connections.delete(client);
        game.disconnect(peer);
      });
      client.on('message', (data, isBinary) => {
        if (closing || !available()) return;
        const moment = performance.now();
        if (moment - window >= 1000) {
          window = moment;
          count = 0;
        }
        if (++count > maxMessagesPerSecond) {
          client.close(1008);
          return;
        }
        if (isBinary) {
          client.close(1003);
          return;
        }
        try {
          void Promise.resolve(route(peer, JSON.parse(data.toString('utf8')), Date.now())).catch(
            () => transmit({ type: 'error', ...wireErrors.invalid }),
          );
        } catch {
          transmit({ type: 'error', ...wireErrors.invalid });
        }
      });
      transmit({ type: 'hello', protocol: LEGACY_PROTOCOL, versions: SUPPORTED_PROTOCOLS });
    });
  }

  return {
    upgrade,
    sampleTraffic() {
      for (const connection of connections.values()) sample(connection);
    },
    close() {
      if (closing) return;
      closing = true;
      clearInterval(heartbeat);
      server.close();
      for (const client of connections.keys()) client.close(1001);
    },
  };
}
