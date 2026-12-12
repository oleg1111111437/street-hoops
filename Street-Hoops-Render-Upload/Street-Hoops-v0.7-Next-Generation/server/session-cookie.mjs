const cookieName = 'sh_session';

/** @param {string | undefined} header */
export function readSessionCookie(header) {
  if (!header) return '';
  const entries = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(cookieName + '='));
  if (entries.length !== 1) return '';
  const value = entries[0].slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}

/** @param {string} token @param {boolean} secure @param {number|null} maxAge */
export function sessionCookie(token, secure, maxAge = null) {
  return [
    cookieName + '=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
    ...(maxAge === null ? [] : ['Max-Age=' + Math.max(0, Math.floor(maxAge))]),
  ].join('; ');
}
