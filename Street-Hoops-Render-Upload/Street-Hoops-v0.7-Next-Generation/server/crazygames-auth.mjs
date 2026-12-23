import { createRemoteJWKSet, jwtVerify } from 'jose';
import { validCrazyGamesGameId } from './crazygames-config.mjs';
import { AccountError } from './accounts/auth.mjs';

/** @param {string} gameId @param {ReturnType<typeof createRemoteJWKSet>|ReturnType<typeof import('jose').createLocalJWKSet>} [keys] */
export function createCrazyGamesVerifier(
  gameId,
  keys = createRemoteJWKSet(new URL('https://userportal.crazygames.com/.well-known/jwks.json'), {
    timeoutDuration: 5000,
  }),
) {
  if (!validCrazyGamesGameId(gameId)) throw Error('A valid CrazyGames game ID is required.');
  /** @param {unknown} token */
  return async (token) => {
    if (typeof token !== 'string' || token.length > 10000)
      throw new AccountError('Invalid CrazyGames sign-in.', 401);
    try {
      const { payload, protectedHeader } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        requiredClaims: ['iat', 'exp', 'userId', 'gameId', 'username'],
        maxTokenAge: '1h',
        clockTolerance: 5,
      });
      if (
        protectedHeader.kid !== 'ingame-auth' ||
        payload.gameId !== gameId ||
        typeof payload.userId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.userId) ||
        typeof payload.username !== 'string' ||
        !/^[a-zA-Z0-9._]{6,20}$/.test(payload.username)
      )
        throw Error('Invalid identity');
      return { userId: payload.userId, username: payload.username };
    } catch {
      throw new AccountError('CrazyGames sign-in could not be verified.', 401);
    }
  };
}

/** @param {'gamepix'|'poki'|'gamepush'} provider @param {unknown} id */
function externalPlayer(provider, id) {
  if (typeof id !== 'string' || !id || id.length > 192 || /[\u0000-\u001f]/u.test(id))
    throw Error('Invalid player');
  return { userId: id, username: '', provider };
}
/** @param {string} gameId @param {ReturnType<typeof createRemoteJWKSet>|ReturnType<typeof import('jose').createLocalJWKSet>} [keys] */
export function gamePixVerifier(
  gameId,
  keys = createRemoteJWKSet(new URL('https://auth.gamepix.com/.well-known/jwks.json'), {
    timeoutDuration: 5000,
  }),
) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(gameId)) throw Error('Set GAMEPIX_GAME_ID');
  /** @param {unknown} token */
  return async (token) => {
    try {
      if (typeof token !== 'string' || token.length > 10000) throw Error();
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        issuer: 'https://auth.gamepix.com',
        audience: 'gpx:game:' + gameId,
        requiredClaims: ['sub', 'exp'],
      });
      return externalPlayer('gamepix', payload.sub);
    } catch {
      throw new AccountError('GamePix sign-in could not be verified.', 401);
    }
  };
}
/** @param {string} key @param {typeof fetch} [request] */
export function pokiVerifier(key, request = fetch) {
  if (!key.trim()) throw Error('Set POKI_TEAM_API_KEY');
  /** @param {unknown} token */
  return async (token) => {
    try {
      if (
        typeof token !== 'string' ||
        token.length > 10000 ||
        !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)
      )
        throw Error();
      const response = await request('https://user-vault.poki.com/auth/verify-token', {
        headers: { Authorization: 'Bearer ' + token, 'X-Poki-Team-Api-Key': key },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw Error();
      return externalPlayer('poki', (await response.json()).user_id);
    } catch {
      throw new AccountError('Poki sign-in could not be verified.', 401);
    }
  };
}

/** @param {string} secret */
export function gamePushVerifier(secret) {
  if (!secret.trim()) throw Error('Set GAMEPUSH_SECRET_KEY');
  const key = new TextEncoder().encode(secret);
  /** @param {unknown} token */
  return async (token) => {
    try {
      if (typeof token !== 'string' || token.length > 10000) throw Error();
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        requiredClaims: ['sub', 'exp'],
      });
      const id = payload.sub;
      return externalPlayer('gamepush', Number.isSafeInteger(id) ? String(id) : id);
    } catch {
      throw new AccountError('GamePush sign-in could not be verified.', 401);
    }
  };
}

// Anonymous save capability, not a Playgama user ID or proof of platform identity.
/** @param {unknown} token */
export async function playgamaSave(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token))
    throw new AccountError('Invalid save key.', 401);
  return { userId: token, username: '', provider: 'playgama' };
}
