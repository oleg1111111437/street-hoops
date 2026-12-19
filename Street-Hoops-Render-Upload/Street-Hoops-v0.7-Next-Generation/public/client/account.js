import { createApi } from './api.js';
import { ConnectionError } from './transport.js';
import { normalizeSettings, validateSettings } from '../shared/settings.js';

const legacyStorageKey = 'sh-account-token';

/** @template T @param {() => Promise<T>} operation @returns {Promise<T>} */
function withBrowserAccountLock(operation) {
  // Web Locks serialize cookie changes across tabs of this origin where supported.
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('street-hoops-account', operation) : operation();
}
/** @typedef {import('../shared/settings.js').Settings} Settings */
/** @typedef {{name?: string, email?: string, identifier?: string, password: string, remember: boolean}} SignInInput */
/** @typedef {{name: string, email: string|null}} AccountDetails */
/** @typedef {{profile: Record<string, any>|null, account: AccountDetails|null, expires: number|null, capabilities: {recovery: boolean}}} Session */

/**
 * Consume a recovery fragment without leaving the secret in history or browser storage.
 * @param {string} address @param {(url: string) => void} replaceUrl
 * @returns {string|null} null means no recovery link; an empty token is an invalid link.
 */
export function takeResetToken(address, replaceUrl) {
  const url = new URL(address);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!fragment.has('reset')) return null;
  const token = fragment.get('reset') || '';
  fragment.delete('reset');
  url.hash = fragment.toString();
  replaceUrl(url.pathname + url.search + url.hash);
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

/**
 * A recovery link can navigate within an already open document. Scrub it before opening the form.
 * @param {{events: EventTarget, readUrl: () => string, replaceUrl: (url: string) => void,
 *   onReset: (token: string) => void}} config
 * @returns {() => void}
 */
export function watchResetLinks({ events, readUrl, replaceUrl, onReset }) {
  function consume() {
    const token = takeResetToken(readUrl(), replaceUrl);
    if (token !== null) onReset(token);
  }
  events.addEventListener('hashchange', consume);
  return () => events.removeEventListener('hashchange', consume);
}

/**
 * @param {{offline: boolean, storage: import('./storage.js').ClientStorage,
 *   onChange: () => void, onSettings?: (settings: Settings) => void,
 *   onSettingsError?: (error: unknown) => void, onAccountChanged?: () => void,
 *   onRestoreError?: (error: unknown) => void, settingsDelayMs?: number, platform?: ReturnType<typeof import('./crazygames-session.js').createCrazyGamesSession>|null}} config
 */
export function createAccount({
  offline,
  storage,
  onChange,
  onSettings = () => {},
  onSettingsError = () => {},
  onAccountChanged = () => {},
  onRestoreError = () => {},
  settingsDelayMs = 400,
  platform = null,
}) {
  let legacyToken = '';
  let platformPrompting = false;
  /** @type {Record<string, any>|null} */
  let profile = null;
  /** @type {AccountDetails|null} */
  let details = null;
  /** @type {number|null} */
  let expires = null;
  let capabilities = { recovery: false };
  let revision = 0;
  let authIntent = 0;
  let accountEpoch = 0;
  let cookieAccountName = '';
  let ready = offline;
  /** @type {Promise<void>|null} */
  let restoring = null;
  /** @type {Promise<unknown>} */
  let operations = Promise.resolve();
  /** @type {{revision: number, intent: number, name: string, settings: Settings}|null} */
  let settingsDraft = null;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let settingsTimer;
  /** @type {Promise<boolean>|null} */
  let savingSettings = null;
  try {
    legacyToken = storage.getItem(legacyStorageKey) || '';
  } catch {}
  const api =
    platform?.api ??
    createApi({
      offline,
      accountName: () => profile?.name || '',
      onAccountChanged: accountChanged,
    });

  // Cookie-changing requests share one queue: ignoring a late JS result does not undo Set-Cookie.
  /** @template T @param {() => Promise<T>} operation @returns {Promise<T>} */
  function serialize(operation) {
    const result = operations.then(() => withBrowserAccountLock(operation));
    operations = result.catch(() => {});
    return result;
  }

  function forgetLegacyToken() {
    legacyToken = '';
    try {
      storage.removeItem(legacyStorageKey);
    } catch {}
  }

  function cancelSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = undefined;
    settingsDraft = null;
  }

  /** @param {Session} session @param {boolean} [applySettings] */
  function commit(session, applySettings = true) {
    cancelSettings();
    profile = session.profile;
    cookieAccountName = session.account?.name || '';
    details = session.account;
    expires = session.expires;
    capabilities = { recovery: session.capabilities?.recovery === true };
    ready = true;
    revision++;
    if (applySettings && profile?.settings != null) onSettings(normalizeSettings(profile.settings));
    onChange();
  }

  function expire() {
    platform?.clear();
    commit({ profile: null, account: null, expires: null, capabilities });
    forgetLegacyToken();
  }

  /** A different tab changed the shared cookie. Do not retry an old action as the new player. @param {string} [expected] */
  function accountChanged(expected = profile?.name || '') {
    if (!expected || profile?.name !== expected) return;
    authIntent++;
    accountEpoch++;
    cancelSettings();
    profile = null;
    details = null;
    expires = null;
    cookieAccountName = '';
    ready = false;
    revision++;
    onChange();
    onAccountChanged();
    // Never await restore from an operation that still owns the authentication queue.
    queueMicrotask(() => {
      void restore().catch(onRestoreError);
    });
  }

  function restore() {
    if (ready || offline) return Promise.resolve();
    if (restoring) return restoring;
    const intent = authIntent;
    restoring = serialize(async () => {
      try {
        if (ready) return;
        if (platform) {
          const session = await platform.restore();
          if (intent === authIntent) commit(session);
          return;
        }
        let session = await api('account/session');
        if (intent !== authIntent) return;
        if (!session.profile && legacyToken) {
          try {
            session = await api('account/session/migrate', {}, { legacyToken });
            forgetLegacyToken();
          } catch (error) {
            if (error instanceof ConnectionError && error.code === 'INVALID_SESSION')
              forgetLegacyToken();
            else throw error;
          }
        } else if (session.profile) forgetLegacyToken();
        if (intent === authIntent) commit(session);
      } finally {
        restoring = null;
      }
    });
    return restoring;
  }

  async function platformLogin() {
    if (!platform) return false;
    const intent = ++authIntent;
    return serialize(async () => {
      platformPrompting = true;
      try {
        const session = await platform.prompt();
        if (intent !== authIntent) return false;
        commit(session);
        return Boolean(session.profile);
      } finally {
        platformPrompting = false;
      }
    });
  }

  function refreshPlatform() {
    if (!platform) return Promise.resolve();
    authIntent++;
    accountEpoch++;
    cancelSettings();
    profile = null;
    details = null;
    expires = null;
    ready = false;
    revision++;
    onChange();
    onAccountChanged();
    return serialize(async () => {
      const intent = authIntent;
      const session = await platform.restore();
      if (intent === authIntent) commit(session);
    });
  }

  /** @param {string} route @param {SignInInput} credentials */
  function signIn(route, credentials) {
    if (platform) return Promise.reject(Error('Use CrazyGames sign-in.'));
    if (route !== 'login' && route !== 'register')
      return Promise.reject(Error('Invalid account action.'));
    const intent = ++authIntent;
    const epoch = accountEpoch;
    cancelSettings();
    return serialize(async () => {
      if (epoch !== accountEpoch) return false;
      const session = await api('account/' + route, credentials);
      cookieAccountName = session.account?.name || '';
      forgetLegacyToken();
      if (intent !== authIntent) return false;
      commit(session);
      return true;
    });
  }

  function signOut() {
    const intent = ++authIntent;
    const epoch = accountEpoch;
    cancelSettings();
    return serialize(async () => {
      if (epoch !== accountEpoch || !cookieAccountName) return false;
      const session = await api('account/logout', {}, { accountName: cookieAccountName });
      cookieAccountName = session.account?.name || '';
      forgetLegacyToken();
      if (intent !== authIntent) return false;
      commit(session);
      return true;
    });
  }

  /** @param {'email'|'password'} route @param {Record<string, string>} body */
  function changeCredentials(route, body) {
    const intent = ++authIntent;
    const epoch = accountEpoch;
    cancelSettings();
    return serialize(async () => {
      if (epoch !== accountEpoch) return false;
      try {
        if (!cookieAccountName)
          throw new ConnectionError('INVALID_SESSION', 'Inicia sesión para continuar.');
        const session = await api('account/' + route, body, { accountName: cookieAccountName });
        cookieAccountName = session.account?.name || '';
        if (intent !== authIntent) return false;
        commit(session, false);
        return true;
      } catch (error) {
        if (
          intent === authIntent &&
          error instanceof ConnectionError &&
          error.code === 'INVALID_SESSION'
        )
          expire();
        throw error;
      }
    });
  }

  /** @param {string} email */
  function requestReset(email) {
    return serialize(() => api('account/password/forgot', { email }));
  }

  /** @param {string} token @param {string} newPassword */
  function resetPassword(token, newPassword) {
    const intent = ++authIntent;
    const epoch = accountEpoch;
    cancelSettings();
    return serialize(async () => {
      if (epoch !== accountEpoch) return false;
      const session = await api('account/password/reset', { token, newPassword });
      cookieAccountName = session.account?.name || '';
      forgetLegacyToken();
      if (intent !== authIntent) return false;
      commit(session);
      return true;
    });
  }

  /** @param {Record<string, any>} next */
  function acceptProfile(next) {
    if (!profile || next.name !== profile.name) return;
    const previousVersion = profile.profileVersion;
    const nextVersion = next.profileVersion;
    const previousKnown = Number.isSafeInteger(previousVersion) && previousVersion >= 0;
    const nextKnown = Number.isSafeInteger(nextVersion) && nextVersion >= 0;
    if (previousKnown && (!nextKnown || nextVersion < previousVersion)) return;
    profile = next;
    onChange();
  }

  /** @param {string} route @param {unknown} body */
  async function update(route, body) {
    const name = profile?.name;
    if (!name) return false;
    const current = revision;
    const intent = authIntent;
    const valid = () => revision === current && intent === authIntent && profile?.name === name;
    return serialize(async () => {
      if (!valid()) return false;
      try {
        const next = await api(route, body, { accountName: name });
        if (!valid()) return false;
        acceptProfile(next);
        return true;
      } catch (error) {
        if (valid() && error instanceof ConnectionError && error.code === 'INVALID_SESSION')
          expire();
        throw error;
      }
    });
  }

  function flushSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = undefined;
    const draft = settingsDraft;
    settingsDraft = null;
    if (!draft) return savingSettings || Promise.resolve(true);
    const valid = () =>
      revision === draft.revision && authIntent === draft.intent && profile?.name === draft.name;
    const result = serialize(async () => {
      if (!valid()) return false;
      try {
        const session = await api('account/settings', { settings: draft.settings });
        if (!valid()) return false;
        acceptProfile(session.profile);
        return true;
      } catch (error) {
        if (valid()) {
          if (error instanceof ConnectionError && error.code === 'INVALID_SESSION') expire();
          else if (!settingsDraft) settingsDraft = draft;
        }
        throw error;
      }
    });
    savingSettings = result;
    void result
      .finally(() => {
        if (savingSettings === result) savingSettings = null;
      })
      .catch(() => {});
    return result;
  }

  /** Only deliberate UI changes enqueue a write; restoring a legacy account does not. @param {Settings} settings */
  function saveSettings(settings) {
    if (offline || !profile) return;
    settingsDraft = {
      revision,
      intent: authIntent,
      name: profile.name,
      settings: validateSettings(settings),
    };
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      void flushSettings().catch(onSettingsError);
    }, settingsDelayMs);
  }

  return {
    get profile() {
      return profile;
    },
    get details() {
      return details;
    },
    get expires() {
      return expires;
    },
    get capabilities() {
      return capabilities;
    },
    get ready() {
      return ready;
    },
    get settingsPending() {
      return settingsDraft !== null || savingSettings !== null;
    },
    api,
    restore,
    platformLogin,
    refreshPlatform,
    get platform() {
      return Boolean(platform);
    },
    get platformPrompting() {
      return platformPrompting;
    },
    expire,
    signIn,
    signOut,
    update,
    acceptProfile,
    changeCredentials,
    requestReset,
    resetPassword,
    saveSettings,
    flushSettings,
    accountChanged,
  };
}
