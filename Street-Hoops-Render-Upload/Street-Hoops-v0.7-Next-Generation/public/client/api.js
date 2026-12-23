import { ConnectionError } from './transport.js';

const sessionActions = new Set([
  'account/register',
  'account/login',
  'account/session',
  'account/session/migrate',
  'account/password/forgot',
  'account/password/reset',
]);

/** @param {{offline: boolean, accountName?: () => string, onAccountChanged?: (expected: string) => void, provider?:string,platformOrigin?: string, platformToken?: () => string}} config */
export function createApi({
  offline,
  accountName = () => '',
  onAccountChanged = () => {},
  provider = 'crazygames',
  platformOrigin = '',
  platformToken = () => '',
}) {
  /** @param {string} route @param {unknown} [body] @param {{legacyToken?: string, accountName?: string}} [options] */
  return async function api(route, body, options = {}) {
    if (offline)
      throw new ConnectionError('OFFLINE', 'Open the hosted game website to use online accounts.');
    const credential = platformOrigin ? platformToken() : options.legacyToken;
    const expectedAccount =
      platformOrigin || sessionActions.has(route) ? '' : (options.accountName ?? accountName());
    let res;
    try {
      res = await fetch(
        platformOrigin
          ? platformOrigin + '/api/' + provider + '/' + route.replace(/^account\//, '')
          : '/api/' + route,
        {
          method: body === undefined ? 'GET' : 'POST',
          credentials: platformOrigin ? 'omit' : 'same-origin',
          ...(route === 'account/settings' ? { keepalive: true } : {}),
          headers: {
            'Content-Type': 'application/json',
            ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
            ...(expectedAccount ? { 'X-Account-Name': expectedAccount } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(20000),
        },
      );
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
      const changed = res.status === 409 && data.code === 'ACCOUNT_CHANGED';
      if (changed && expectedAccount) onAccountChanged(expectedAccount);
      throw Object.assign(
        new ConnectionError(
          changed ? 'ACCOUNT_CHANGED' : res.status === 401 ? 'INVALID_SESSION' : 'HTTP_ERROR',
          data.error || 'Server error',
        ),
        { status: res.status },
      );
    }
    return data;
  };
}
