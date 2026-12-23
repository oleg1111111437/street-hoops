import { saveKey } from './playgama.js';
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

/** Only return provider credentials. Never use a browser-supplied player ID.
 * @param {string} provider @param {()=>Promise<void>} init */
export function createPartnerUser(provider, init) {
  const play = provider === 'playgama';
  const push = provider === 'gamepush';
  const pix = provider === 'gamepix';
  const sdk = () =>
    Reflect.get(window, play ? 'bridge' : push ? 'streetGP' : pix ? 'GamePix' : 'PokiSDK');
  let disposed = false;
  /** @type {(()=>void)|undefined} */
  let unsubscribe;
  return {
    async token() {
      await init();
      if (disposed || !sdk()) return null;
      if (play) return saveKey();
      if (push) return sdk().player.isLoggedIn ? sdk().player.authToken : null;
      if (!pix) return (await sdk().getToken()) || null;
      const result = await sdk().user.getUser();
      return result?.success ? result.token : null;
    },
    async prompt() {
      if (disposed || !sdk()) return false;
      if (play) return !!(await saveKey());
      if (push) {
        await sdk().player.login();
        await sdk().player.load();
        return !!sdk().player.isLoggedIn;
      }
      if (pix) return (await sdk().user.requestLogin())?.success === true;
      await sdk().login();
      return !!(await sdk().getUser());
    },
    /** @param {()=>void} changed */
    async listen(changed) {
      await init();
      if (push && !disposed && sdk() && !unsubscribe) {
        const player = sdk().player;
        let current = player.isLoggedIn ? player.id : null;
        const check = () => {
          const next = player.isLoggedIn ? player.id : null;
          if (!disposed && next !== current) {
            current = next;
            changed();
          }
        };
        const exit = () => {
          if (current !== null && !disposed) {
            current = null;
            changed();
          }
        };
        player.on('load', check);
        player.on('sync', check);
        player.on('logout', exit);
        unsubscribe = () => {
          player.off('load', check);
          player.off('sync', check);
          player.off('logout', exit);
        };
        return true;
      }
      if (!pix || disposed || unsubscribe || !sdk()?.events) return false;
      const events = sdk().events;
      const listener = () => {
        if (!disposed) changed();
      };
      const off = events.on('authChanged', listener);
      unsubscribe = typeof off === 'function' ? off : () => events.off?.('authChanged', listener);
      return true;
    },
    dispose() {
      disposed = true;
      unsubscribe?.();
    },
  };
}
