/** @param {string|undefined} origin @param {string|undefined} host @param {string} publicOrigin */
export function acceptsOrigin(origin, host, publicOrigin = '') {
  if (origin === undefined) return true;
  try {
    if (publicOrigin) return new URL(publicOrigin).origin === origin;
    if (!host) return false;
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.host === host.toLowerCase() &&
      parsed.origin === origin
    );
  } catch {
    return false;
  }
}
