import { createApi } from './api.js';

/** @param {{origin: string, provider?:string, user: ReturnType<typeof import('./crazygames-user.js').createCrazyGamesUser>}} config */
export function createCrazyGamesSession({ origin, user, provider = 'crazygames' }) {
  let bearer = '';
  const api = createApi({
    offline: false,
    provider,
    platformOrigin: origin,
    platformToken: () => bearer,
  });
  const guest = () => ({
    profile: null,
    account: null,
    expires: null,
    capabilities: { recovery: false },
  });
  async function revoke() {
    try {
      if (bearer) await api('logout', {});
    } finally {
      bearer = '';
    }
  }
  async function restore() {
    await revoke().catch(() => {});
    const token = await user.token();
    if (!token) return guest();
    const result = await api('session', { token });
    if (typeof result.token !== 'string' || !/^[a-f0-9]{64}$/.test(result.token) || !result.profile)
      throw Error('Invalid platform session.');
    bearer = result.token;
    return result;
  }
  return {
    api,
    restore,
    async prompt() {
      if (!(await user.prompt())) return guest();
      return restore();
    },
    revoke,
    clear() {
      bearer = '';
    },
    token: () => bearer,
  };
}
