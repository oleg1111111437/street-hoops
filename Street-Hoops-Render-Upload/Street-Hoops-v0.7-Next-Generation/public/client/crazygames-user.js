/** @typedef {{isUserAccountAvailable: boolean,
 * getUser: () => Promise<object|null>,
 * getUserToken: (options: {signingKeyType: 'IN_GAME_AUTH'}) => Promise<string>,
 * showAuthPrompt: () => Promise<object|null>,
 * addAuthListener: (listener: (user: object|null) => void) => void,
 * removeAuthListener: (listener: (user: object|null) => void) => void}} PlatformUser
 */

/**
 * SDK-only boundary. It obtains credentials for a future server exchange;
 * neither a user object nor an unverified token authorizes game progress.
 * No token is decoded, cached, logged or written to browser storage here.
 * @param {{init: () => Promise<void>, getUserModule: () => PlatformUser|undefined}} config
 */
export function createCrazyGamesUser({ init, getUserModule }) {
  /** @type {PlatformUser|undefined} */
  let listening;
  /** @type {((user: object|null) => void)|undefined} */
  let listener;
  let disposed = false;

  async function available() {
    await init();
    if (disposed) return;
    const user = getUserModule();
    return user?.isUserAccountAvailable === true ? user : undefined;
  }

  return {
    /** Guest or unavailable SDK returns null; genuine SDK errors propagate. */
    async token() {
      const user = await available();
      if (!user || !(await user.getUser()) || disposed) return null;
      const token = await user.getUserToken({ signingKeyType: 'IN_GAME_AUTH' });
      if (disposed) return null;
      if (typeof token !== 'string' || token.length === 0)
        throw Error('CrazyGames did not supply a user token.');
      return token;
    },
    /** Invoke only on a deliberate login button action. */
    async prompt() {
      const user = await available();
      if (!user) return false;
      if (await user.getUser()) return !disposed;
      if (disposed) return false;
      return Boolean(await user.showAuthPrompt()) && !disposed;
    },
    /** @param {() => void} onChange */
    async listen(onChange) {
      const user = await available();
      if (!user || disposed || listener) return false;
      const callback = () => {
        if (!disposed) onChange();
      };
      user.addAuthListener(callback);
      listening = user;
      listener = callback;
      return true;
    },
    dispose() {
      disposed = true;
      if (listening && listener) listening.removeAuthListener(listener);
      listening = undefined;
      listener = undefined;
    },
  };
}
