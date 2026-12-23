import { createHash } from 'node:crypto';

/** The dot is deliberately outside the normal registration/login username grammar. */
export const isCrazyGamesAccount = (/** @type {unknown} */ name) =>
  typeof name === 'string' && /^cg\.[a-f0-9]{20}$/.test(name);

/** @param {string} userId */
export function crazyGamesIdentity(userId) {
  const key = createHash('sha256')
    .update('street-hoops:crazygames:' + userId)
    .digest('hex');
  return { name: 'cg.' + key.slice(0, 20), key };
}
