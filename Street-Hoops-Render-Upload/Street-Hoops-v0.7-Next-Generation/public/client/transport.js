import {
  CURRENT_PROTOCOL,
  decodeCommand,
  isServerEvent,
  LEGACY_PROTOCOL,
  negotiateProtocol,
  wireErrors,
} from '../shared/protocol.js';

export class ConnectionError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * @param {{
 *   url: string|null, token?: () => string, cookieAuth?: () => boolean, accountName?: () => string,
 *   onReady: () => void, onDisconnect: () => void,
 *   onEvent: (event: Record<string, any>, version: number) => void,
 *   createSocket?: (url: string) => WebSocket, handshakeMs?: number,
 * }} config
 */
export function createTransport(config) {
  const {
    url,
    token = () => '',
    cookieAuth = () => false,
    accountName = () => '',
    onReady,
    onDisconnect,
    onEvent,
    createSocket = (url) => new WebSocket(url),
    handshakeMs = 5000,
  } = config;
  /** @type {WebSocket|null} */
  let socket = null;
  /** @type {Promise<void>|null} */
  let connecting = null;
  /** @type {((error: ConnectionError) => void)|null} */
  let cancelHandshake = null;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let retry;
  let ready = false;
  let protocol = LEGACY_PROTOCOL;
  let generation = 0;

  /** @param {unknown} message */
  function write(message) {
    const { command } = decodeCommand(message, protocol);
    if (!command || socket?.readyState !== 1) return false;
    socket.send(JSON.stringify(command));
    return true;
  }

  /** @param {unknown} message */
  function send(message) {
    return ready && write(message);
  }

  function connect() {
    if (!url)
      return Promise.reject(
        new ConnectionError('OFFLINE', 'Online play requires the hosted game website.'),
      );
    if (connecting) return connecting;
    if (ready && socket?.readyState === 1) return Promise.resolve();
    /** @type {WebSocket} */
    let ws;
    try {
      ws = createSocket(url);
    } catch {
      return Promise.reject(
        new ConnectionError('UNAVAILABLE', 'Unable to connect to the game server.'),
      );
    }
    socket = ws;
    ready = false;
    connecting = new Promise((resolve, reject) => {
      /** @type {number|null} */
      let version = null;
      const timeout = setTimeout(
        () => fail(new ConnectionError('TIMEOUT', 'Connection timed out.')),
        handshakeMs,
      );
      /** @param {ConnectionError} error */
      function fail(error) {
        clearTimeout(timeout);
        if (ws === socket) {
          connecting = null;
          cancelHandshake = null;
          socket = null;
          ready = false;
        }
        reject(error);
        ws.close();
      }
      cancelHandshake = fail;
      function negotiated() {
        clearTimeout(timeout);
        cancelHandshake = null;
        connecting = null;
        ready = true;
        protocol = version ?? LEGACY_PROTOCOL;
        if (cookieAuth()) {
          const account = accountName();
          send({ type: 'auth', cookie: true, ...(account ? { account } : {}) });
        } else {
          const credential = token();
          if (credential) send({ type: 'auth', token: credential });
        }
        onReady();
        resolve();
      }
      ws.onmessage = ({ data }) => {
        if (ws !== socket || typeof data !== 'string') return;
        let event;
        try {
          event = JSON.parse(data);
        } catch {
          return;
        }
        if (!isServerEvent(event)) return;
        if (ready && version !== null) {
          if (
            (event.type === 'start' || event.type === 'state') &&
            event.state.noticeKind === undefined
          ) {
            const text = event.state.event;
            event.state.noticeKind =
              text === 'GREEN RELEASE'
                ? 'perfect'
                : typeof text === 'string' && text.endsWith('  ·  BUCKET')
                  ? 'score'
                  : null;
          }
          onEvent(event, version);
        } else if (event.type === 'hello' && version === null) {
          version = negotiateProtocol(event);
          if (version === null)
            fail(new ConnectionError(wireErrors.stale.code, wireErrors.stale.message));
          else if (Array.isArray(event.versions))
            write({
              type: 'handshake',
              protocol: version,
              inputCursor: version === CURRENT_PROTOCOL,
            });
          else negotiated();
        } else if (
          event.type === 'handshake-ok' &&
          version !== null &&
          event.protocol === version
        ) {
          negotiated();
        } else if (event.type === 'error') {
          if (event.code === wireErrors.stale.code)
            fail(new ConnectionError(wireErrors.stale.code, wireErrors.stale.message));
          else
            fail(new ConnectionError('HANDSHAKE_FAILED', 'Unable to negotiate the game protocol.'));
        }
      };
      ws.onerror = () => {
        if (ws === socket && !ready)
          fail(new ConnectionError('UNAVAILABLE', 'Unable to connect to the game server.'));
      };
      ws.onclose = () => {
        if (ws !== socket) return;
        if (!ready) {
          fail(new ConnectionError('CLOSED', 'Connection closed.'));
          return;
        }
        socket = null;
        ready = false;
        onDisconnect();
      };
    });
    return connecting;
  }

  function close() {
    generation++;
    clearTimeout(retry);
    const old = socket;
    socket = null;
    if (cancelHandshake) cancelHandshake(new ConnectionError('CANCELED', 'Connection canceled.'));
    else old?.close();
    cancelHandshake = null;
    connecting = null;
    ready = false;
  }

  /** @param {() => {code: string, token: string}|null} readSession */
  function reconnect(readSession) {
    const attempt = generation;
    async function resume() {
      const session = readSession();
      if (!session || attempt !== generation) return;
      try {
        await connect();
        if (attempt === generation && readSession() === session)
          send({ type: 'resume', code: session.code, token: session.token });
      } catch {
        if (attempt === generation) retry = setTimeout(resume, 2200);
      }
    }
    clearTimeout(retry);
    retry = setTimeout(resume, 1200);
  }

  return { connect, send, close, reconnect };
}
