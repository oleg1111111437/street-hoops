import { createHash } from 'node:crypto';

/** The dot is deliberately outside the normal registration/login username grammar. */
export const isCrazyGamesAccount = (/** @type {unknown} */ name) =>
  typeof name === 'string' && /^cg\.[a-f0-9]{20}$/.test(name);

/** @param {string} userId @param {string} [provider] */
export function crazyGamesIdentity(userId, provider = 'crazygames') {
  const key = createHash('sha256')
    .update('street-hoops:' + provider + ':' + userId)
    .digest('hex');
  return { name: portalPrefix(provider) + key.slice(0, 20), key };
}

/** @param {string} provider */
function portalPrefix(provider) {
  if (provider === 'gamepush') return 'gs.';
  if (provider === 'playgama') return 'pg.';
  if (provider === 'gamepix') return 'gp.';
  if (provider === 'poki') return 'pk.';
  if (provider === 'crazygames') return 'cg.';
  throw Error('Unknown portal');
}
/** @param {unknown} name @param {string} [provider] */
export function portalAccount(name, provider) {
  return (
    typeof name === 'string' &&
    /^(cg|gp|pk|gs|pg)\.[a-f0-9]{20}$/.test(name) &&
    (!provider || name.startsWith(portalPrefix(provider)))
  );
}
