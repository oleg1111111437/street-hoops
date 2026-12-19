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
