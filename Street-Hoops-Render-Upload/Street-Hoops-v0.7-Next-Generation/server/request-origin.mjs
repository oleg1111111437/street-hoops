/** @param {string|undefined} origin @param {string|undefined} host */
export function acceptsOrigin(origin, host) {
  if (origin === undefined) return true;
  if (!host) return false;
  try {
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
