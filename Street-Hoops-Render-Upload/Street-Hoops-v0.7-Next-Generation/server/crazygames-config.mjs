/** @param {string} gameId */
export function validCrazyGamesGameId(gameId) {
  return /^(?:\d{1,20}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(gameId);
}
/** @param {{gameId:string, origin:string}} config @param {boolean} production */
export function validateCrazyGamesConfig(config, production) {
  if (!config.gameId && !config.origin) return false;
  if (!validCrazyGamesGameId(config.gameId)) throw Error('Set CRAZYGAMES_GAME_ID.');
  validatePortalOrigin(config.origin, production, 'CRAZYGAMES_CLIENT_ORIGIN');
  return true;
}
/** @param {string} origin @param {boolean} production @param {string} label */
export function validatePortalOrigin(origin, production, label) {
  const url = new URL(origin);
  const local =
    !production && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.origin !== origin || (!local && url.protocol !== 'https:'))
    throw Error('Set ' + label + ' to one exact HTTPS origin.');
  return true;
}
