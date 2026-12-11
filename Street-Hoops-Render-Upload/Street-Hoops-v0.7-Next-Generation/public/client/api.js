import { ConnectionError } from './transport.js';

/** @param {{offline: boolean, token: () => string}} config */
export function createApi({ offline, token }) {
  /** @param {string} route @param {unknown} [body] */
  return async function api(route, body) {
    if (offline)
      throw new ConnectionError('OFFLINE', 'Open the hosted game website to use online accounts.');
    const credential = token();
    let res;
    try {
      res = await fetch('/api/' + route, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError')
        throw new ConnectionError('TIMEOUT', 'The game server did not respond. Please try again.');
      throw new ConnectionError(
        'UNAVAILABLE',
        'Cannot reach the game server. Reload the website and try again.',
      );
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw new ConnectionError(
        'UNAVAILABLE',
        'The game server is not ready. Reload the website and try again.',
      );
    }
    if (!res.ok) {
      throw Object.assign(
        new ConnectionError(
          res.status === 401 ? 'INVALID_SESSION' : 'HTTP_ERROR',
          data.error || 'Server error',
        ),
        { status: res.status },
      );
    }
    return data;
  };
}
