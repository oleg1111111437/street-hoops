/** @param {string} gameId */
export function validCrazyGamesGameId(gameId) {
  return /^(?:\d{1,20}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(gameId);
}
/** @param {{gameId:string, origin:string}} config @param {boolean} production */
export function validateCrazyGamesConfig(config, production) {
  if (!config.gameId && !config.origin) return false;
  if (!validCrazyGamesGameId(config.gameId)) throw Error('Set CRAZYGAMES_GAME_ID.');
  const url = new URL(config.origin);
  const local =
    !production && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.origin !== config.origin || (!local && url.protocol !== 'https:'))
    throw Error('Set CRAZYGAMES_CLIENT_ORIGIN to one exact HTTPS origin.');
  return true;
}
