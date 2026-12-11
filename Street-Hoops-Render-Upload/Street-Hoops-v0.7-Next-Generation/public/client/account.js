import { createApi } from './api.js';
import { ConnectionError } from './transport.js';

const storageKey = 'sh-account-token';

/** @param {{offline: boolean, storage: import('./storage.js').ClientStorage, onChange: () => void}} config */
export function createAccount({ offline, storage, onChange }) {
  let token = '';
  /** @type {Record<string, any>|null} */
  let profile = null;
  let revision = 0;
  let authAttempt = 0;
  /** @type {Promise<void>|null} */
  let restoring = null;
  try {
    token = storage.getItem(storageKey) || '';
  } catch {}
  const api = createApi({ offline, token: () => token });

  /** @param {Record<string, any>|null} next @param {string} credential */
  function commit(next, credential) {
    token = credential;
    profile = next;
    revision++;
    try {
      if (token) storage.setItem(storageKey, token);
      else storage.removeItem(storageKey);
    } catch {}
    onChange();
  }

  function expire() {
    commit(null, '');
  }

  function restore() {
    if (offline || !token) return Promise.resolve();
    if (restoring) return restoring;
    const current = revision;
    restoring = (async () => {
      try {
        const next = await api('profile');
        if (revision === current) acceptProfile(next);
      } catch (error) {
        if (revision !== current) return;
        if (error instanceof ConnectionError && error.code === 'INVALID_SESSION') expire();
        else throw error;
      } finally {
        restoring = null;
      }
    })();
    return restoring;
  }

  /** @param {string} route @param {string} name @param {string} password */
  async function signIn(route, name, password) {
    const attempt = ++authAttempt;
    const result = await api(route, { name, password });
    if (attempt !== authAttempt) return false;
    commit(result.profile, result.token);
    return true;
  }

  async function signOut() {
    const attempt = ++authAttempt;
    const current = revision;
    await api('logout', {});
    if (attempt !== authAttempt || revision !== current) return false;
    expire();
    return true;
  }

  /** @param {Record<string, any>} next */
  function acceptProfile(next) {
    if (!token) return;
    profile = next;
    onChange();
  }

  /** @param {string} route @param {unknown} body */
  async function update(route, body) {
    const current = revision;
    try {
      const next = await api(route, body);
      if (revision !== current) return false;
      acceptProfile(next);
      return true;
    } catch (error) {
      if (
        revision === current &&
        error instanceof ConnectionError &&
        error.code === 'INVALID_SESSION'
      )
        expire();
      throw error;
    }
  }

  return {
    get token() {
      return token;
    },
    get profile() {
      return profile;
    },
    api,
    restore,
    expire,
    signIn,
    signOut,
    update,
    acceptProfile,
  };
}
