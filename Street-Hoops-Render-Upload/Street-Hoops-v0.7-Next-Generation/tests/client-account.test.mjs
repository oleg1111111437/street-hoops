import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createAccount, takeResetToken, watchResetLinks } from '../public/client/account.js';
import { defaultSettings, normalizeSettings, validateSettings } from '../public/shared/settings.js';

/** @param {string|null} name @param {Record<string, unknown>} [extra] */
function session(name, extra = {}) {
  return {
    profile: name ? { name, settings: null, hc: 0, ...extra } : null,
    account: name ? { name, email: name + '@example.test' } : null,
    expires: name ? Date.now() + 100000 : null,
    capabilities: { recovery: true },
  };
}

/** @param {import('node:test').TestContext} t
 * @param {(route: string, init: RequestInit) => Response|Promise<Response>} respond
 * @param {string} [legacyToken] */
function harness(t, respond, legacyToken = '') {
  const values = new Map(legacyToken ? [['sh-account-token', legacyToken]] : []);
  /** @type {{route: string, init: RequestInit}[]} */
  const calls = [];
  /** @type {unknown[]} */
  const appliedSettings = [];
  /** @type {string[]} */
  const writes = [];
  const storage = {
    getItem: (/** @type {string} */ key) => values.get(key) ?? null,
    setItem(/** @type {string} */ key, /** @type {string} */ value) {
      values.set(key, value);
      writes.push(value);
    },
    removeItem: (/** @type {string} */ key) => {
      values.delete(key);
    },
  };
  t.mock.method(
    globalThis,
    'fetch',
    (/** @type {string} */ route, /** @type {RequestInit} */ init) => {
      calls.push({ route, init });
      return respond(route, init);
    },
  );
  const account = createAccount({
    offline: false,
    storage,
    onChange() {},
    onSettings: (settings) => appliedSettings.push(settings),
    settingsDelayMs: 10000,
  });
  return { account, values, calls, appliedSettings, writes };
}

const credentials = { identifier: 'player', password: 'fixture_password', remember: false };

test('cookie session restore wins over legacy storage and keeps credentials out of JS storage', async (t) => {
  const settings = { ...defaultSettings(), volume: 0.12 };
  const { account, calls, values, appliedSettings, writes } = harness(
    t,
    () => Response.json(session('cookie_player', { settings })),
    'old-secret',
  );
  const restoring = account.restore();
  assert.equal(restoring, account.restore());
  await restoring;
  assert.equal(account.profile?.name, 'cookie_player');
  assert.equal(account.ready, true);
  assert.equal(account.details?.email, 'cookie_player@example.test');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].route, '/api/account/session');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
  assert.equal(values.has('sh-account-token'), false);
  assert.deepEqual(writes, []);
  assert.deepEqual(appliedSettings, [settings]);
  assert.equal('token' in account, false);
});

test('legacy token migrates only after an anonymous cookie restore', async (t) => {
  const { account, calls, values, appliedSettings } = harness(
    t,
    (route) => Response.json(session(route.endsWith('/migrate') ? 'legacy_player' : null)),
    'old-secret',
  );
  await account.restore();
  assert.deepEqual(
    calls.map((call) => call.route),
    ['/api/account/session', '/api/account/session/migrate'],
  );
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
  assert.equal(new Headers(calls[1].init.headers).get('Authorization'), 'Bearer old-secret');
  assert.equal(account.profile?.name, 'legacy_player');
  assert.equal(values.has('sh-account-token'), false);
  assert.deepEqual(
    appliedSettings,
    [],
    'an old account without settings must retain local controls',
  );
});

test('migration retains a usable legacy token on temporary failure but drops an invalid token', async (t) => {
  let status = 503;
  const { account, values } = harness(
    t,
    (route) =>
      route.endsWith('/migrate')
        ? Response.json({ error: 'Unavailable' }, { status })
        : Response.json(session(null)),
    'old-secret',
  );
  await assert.rejects(account.restore(), { status: 503 });
  assert.equal(values.get('sh-account-token'), 'old-secret');
  assert.equal(account.ready, false);
  status = 401;
  await account.restore();
  assert.equal(account.profile, null);
  assert.equal(account.ready, true);
  assert.equal(values.has('sh-account-token'), false);
});

test('restore, login and logout requests are serialized so late cookies cannot undo a later choice', async (t) => {
  /** @type {((value: Response) => void)[]} */
  const replies = [];
  const { account, calls } = harness(
    t,
    () => new Promise((resolve) => replies.push(resolve)),
    'old-secret',
  );
  const restoring = account.restore();
  await setImmediate();
  const firstLogin = account.signIn('login', credentials);
  const signingOut = account.signOut();
  const lastLogin = account.signIn('login', { ...credentials, identifier: 'last_player' });
  assert.equal(calls.length, 1);
  replies[0](Response.json(session(null)));
  await restoring;
  await setImmediate();
  assert.deepEqual(
    calls.map((call) => call.route),
    ['/api/account/session', '/api/account/login'],
  );
  replies[1](Response.json(session('player')));
  assert.equal(await firstLogin, false);
  await setImmediate();
  assert.equal(calls[2].route, '/api/account/logout');
  replies[2](Response.json(session(null)));
  assert.equal(await signingOut, false);
  await setImmediate();
  assert.equal(calls[3].route, '/api/account/login');
  replies[3](Response.json(session('last_player')));
  assert.equal(await lastLogin, true);
  assert.equal(account.profile?.name, 'last_player');
});

test('a rejected login does not block the next authentication request', async (t) => {
  let attempt = 0;
  const { account, writes } = harness(t, () =>
    ++attempt === 1
      ? Response.json({ error: 'Invalid credentials.' }, { status: 401 })
      : Response.json(session('player')),
  );
  await assert.rejects(account.signIn('login', credentials), { code: 'INVALID_SESSION' });
  assert.equal(await account.signIn('login', credentials), true);
  assert.equal(account.profile?.name, 'player');
  assert.deepEqual(writes, []);
});

test('a late gameplay response cannot replace a different signed-in account', async (t) => {
  /** @type {(value: Response) => void} */
  let completeUpdate = () => assert.fail('Expected a pending update');
  let player = 'first_player';
  const { account } = harness(t, (route) =>
    route === '/api/upgrade'
      ? new Promise((resolve) => {
          completeUpdate = resolve;
        })
      : Response.json(session(player)),
  );
  await account.signIn('login', credentials);
  const upgrade = account.update('upgrade', { key: 'speed' });
  await setImmediate();
  player = 'second_player';
  const login = account.signIn('login', { ...credentials, identifier: player });
  completeUpdate(Response.json({ name: 'first_player', hc: 50 }));
  assert.equal(await upgrade, false);
  await login;
  assert.equal(account.profile?.name, 'second_player');
});

test('settings changes are coalesced and their response cannot roll back newer game progress', async (t) => {
  /** @type {(value: Response) => void} */
  let completeSave = () => assert.fail('Expected a pending settings save');
  const { account, calls } = harness(t, (route) =>
    route === '/api/account/settings'
      ? new Promise((resolve) => {
          completeSave = resolve;
        })
      : Response.json(session('player', { profileVersion: 0, settings: defaultSettings() })),
  );
  await account.signIn('login', credentials);
  account.saveSettings({ ...defaultSettings(), volume: 0.2 });
  const settings = { ...defaultSettings(), volume: 0.3 };
  account.saveSettings(settings);
  const saving = account.flushSettings();
  await setImmediate();
  account.acceptProfile({ name: 'player', hc: 500, profileVersion: 2, settings });
  completeSave(Response.json(session('player', { hc: 1, profileVersion: 1, settings })));
  assert.equal(await saving, true);
  const saves = calls.filter((call) => call.route.endsWith('/settings'));
  assert.equal(saves.length, 1);
  assert.equal(saves[0].init.keepalive, true);
  assert.equal(calls[0].init.keepalive, undefined);
  assert.equal(JSON.parse(String(saves[0].init.body)).settings.volume, 0.3);
  assert.equal(account.profile?.hc, 500);
  assert.equal(account.profile?.profileVersion, 2);
  assert.equal(account.profile?.settings.volume, 0.3);
});

test('unsent settings are canceled when switching accounts', async (t) => {
  let player = 'first_player';
  const { account, calls } = harness(t, () => Response.json(session(player)));
  await account.signIn('login', credentials);
  account.saveSettings({ ...defaultSettings(), volume: 0.1 });
  player = 'second_player';
  await account.signIn('login', { ...credentials, identifier: player });
  await account.flushSettings();
  assert.equal(
    calls.some((call) => call.route.endsWith('/settings')),
    false,
  );
  assert.equal(account.profile?.name, 'second_player');
  assert.equal(account.settingsPending, false);
});

test('an in-flight settings save completes before a different cookie login can start', async (t) => {
  /** @type {(value: Response) => void} */
  let completeSave = () => assert.fail('Expected a pending settings save');
  let player = 'first_player';
  const { account, calls } = harness(t, (route) =>
    route.endsWith('/settings')
      ? new Promise((resolve) => {
          completeSave = resolve;
        })
      : Response.json(session(player)),
  );
  await account.signIn('login', credentials);
  account.saveSettings(defaultSettings());
  const saving = account.flushSettings();
  await setImmediate();
  player = 'second_player';
  const login = account.signIn('login', { ...credentials, identifier: player });
  assert.equal(calls.length, 2);
  completeSave(Response.json(session('first_player', { settings: defaultSettings() })));
  assert.equal(await saving, false);
  assert.equal(await login, true);
  assert.equal(account.profile?.name, 'second_player');
});

test('reset links are removed from the URL before use and invalid links are also scrubbed', () => {
  /** @type {string[]} */
  const locations = [];
  const token = 'ab'.repeat(32);
  assert.equal(
    takeResetToken('https://game.example/?team=friend#reset=' + token + '&view=account', (url) =>
      locations.push(url),
    ),
    token,
  );
  assert.deepEqual(locations, ['/?team=friend#view=account']);
  assert.equal(
    takeResetToken('https://game.example/#reset=invalid', (url) => locations.push(url)),
    '',
  );
  assert.equal(locations[1], '/');
  assert.equal(
    takeResetToken('https://game.example/#other', () => assert.fail('Unexpected URL edit')),
    null,
  );
});

test('shared settings preserve known controls and reject forged fields, prototypes and invalid values', () => {
  const first = defaultSettings();
  first.keys.up = 'ArrowUp';
  assert.equal(defaultSettings().keys.up, 'KeyW');
  const custom = { ...first, quality: 'low', volume: 0 };
  assert.deepEqual(validateSettings(custom), custom);
  assert.throws(() => validateSettings({ ...custom, hc: 1000 }));
  assert.throws(() => validateSettings({ ...custom, volume: Infinity }));
  assert.throws(() => validateSettings({ ...custom, volume: -1 }));
  assert.throws(() => validateSettings({ ...custom, adaptive: 'true' }));
  assert.throws(() => validateSettings({ ...custom, keys: { ...custom.keys, up: '<script>' } }));
  assert.throws(() =>
    validateSettings({ ...custom, keys: { ...custom.keys, administrator: 'KeyA' } }),
  );
  assert.throws(() => validateSettings(JSON.parse('{"__proto__":{"polluted":true}}')));
  assert.deepEqual(
    normalizeSettings(JSON.parse('{"quality":"low","keys":{"up":"ArrowUp","__proto__":{}}}')),
    { ...defaultSettings(), quality: 'low', keys: { ...defaultSettings().keys, up: 'ArrowUp' } },
  );
  assert.deepEqual(normalizeSettings(Object.create({ quality: 'low' })), defaultSettings());
});

test('account requests identify the displayed player except intentional session changes', async (t) => {
  const { account, calls } = harness(t, (route) =>
    Response.json(session(route.endsWith('/logout') ? null : 'player')),
  );
  await account.signIn('login', credentials);
  for (const route of [
    'profile',
    'history',
    'account/settings',
    'account/email',
    'account/password',
    'buy',
  ])
    await account.api(route, {});
  for (const route of [
    'account/register',
    'account/login',
    'account/session',
    'account/session/migrate',
    'account/password/forgot',
    'account/password/reset',
  ])
    await account.api(route, {});
  await account.signOut();
  for (const call of calls) {
    const intentional = [
      'account/register',
      'account/login',
      'account/session',
      'account/session/migrate',
      'account/password/forgot',
      'account/password/reset',
    ].includes(call.route.slice(5));
    assert.equal(
      new Headers(call.init.headers).get('X-Account-Name'),
      intentional ? null : 'player',
      call.route,
    );
  }
});

test('a cross-tab settings conflict discards stale state and queued logout before restoring the new player', async (t) => {
  /** @type {(value: Response) => void} */
  let completeSave = () => assert.fail('Expected a pending settings save');
  /** @type {(value: Response) => void} */
  let completeRestore = () => assert.fail('Expected a pending session restore');
  const { account, calls } = harness(t, (route) => {
    if (route.endsWith('/settings'))
      return new Promise((resolve) => {
        completeSave = resolve;
      });
    if (route.endsWith('/session'))
      return new Promise((resolve) => {
        completeRestore = resolve;
      });
    return Response.json(session('first_player'));
  });
  await account.signIn('login', credentials);
  account.saveSettings({ ...defaultSettings(), volume: 0.1 });
  const saving = account.flushSettings();
  await setImmediate();
  const logout = account.signOut();
  completeSave(
    Response.json({ code: 'ACCOUNT_CHANGED', error: 'Changed in another tab' }, { status: 409 }),
  );
  await assert.rejects(saving, { code: 'ACCOUNT_CHANGED' });
  assert.equal(await logout, false);
  await setImmediate();
  assert.equal(account.profile?.name, undefined);
  assert.equal(account.details, null);
  assert.equal(account.ready, false);
  assert.equal(account.settingsPending, false);
  assert.equal(
    calls.some((call) => call.route.endsWith('/logout')),
    false,
  );
  const restored = account.restore();
  completeRestore(Response.json(session('second_player', { settings: defaultSettings() })));
  await restored;
  assert.equal(account.profile?.name, 'second_player');
  assert.equal(account.ready, true);
  assert.equal(calls.filter((call) => call.route.endsWith('/session')).length, 1);
  assert.equal(
    calls.filter((call) => call.route.endsWith('/settings')).length,
    1,
    'a stale settings action is never replayed as the new player',
  );
});

test('a late conflict for an earlier player cannot clear a newer explicit login', async (t) => {
  /** @type {(value: Response) => void} */
  let completeRead = () => assert.fail('Expected a pending account read');
  let player = 'first_player';
  const { account, calls } = harness(t, (route) =>
    route === '/api/history'
      ? new Promise((resolve) => {
          completeRead = resolve;
        })
      : Response.json(session(player)),
  );
  await account.signIn('login', credentials);
  const history = account.api('history');
  player = 'second_player';
  await account.signIn('login', { ...credentials, identifier: player });
  completeRead(
    Response.json({ code: 'ACCOUNT_CHANGED', error: 'Changed in another tab' }, { status: 409 }),
  );
  await assert.rejects(history, { code: 'ACCOUNT_CHANGED' });
  assert.equal(account.profile?.name, 'second_player');
  assert.equal(account.ready, true);
  assert.equal(
    calls.some((call) => call.route.endsWith('/session')),
    false,
  );
});

test('account mutations fail closed without a known player instead of using an unseen cookie', async (t) => {
  const { account, calls } = harness(t, () => Response.json(session('unseen_player')));
  assert.equal(await account.update('buy', { sku: 'basketball' }), false);
  assert.equal(calls.length, 0);
});

test('account mutations run sequentially and retain the final purchase balance', async (t) => {
  /** @type {((value: Response) => void)[]} */
  const replies = [];
  const { account, calls } = harness(t, (route) =>
    route === '/api/buy'
      ? new Promise((resolve) => replies.push(resolve))
      : Response.json(session('player', { hc: 1000, profileVersion: 0 })),
  );
  await account.signIn('login', credentials);
  const first = account.update('buy', { sku: 'first' });
  const second = account.update('buy', { sku: 'second' });
  await setImmediate();
  assert.equal(calls.filter((call) => call.route === '/api/buy').length, 1);
  replies[0](Response.json({ name: 'player', hc: 750, profileVersion: 1 }));
  assert.equal(await first, true);
  await setImmediate();
  assert.equal(calls.filter((call) => call.route === '/api/buy').length, 2);
  replies[1](Response.json({ name: 'player', hc: 500, profileVersion: 2 }));
  assert.equal(await second, true);
  assert.equal(account.profile?.hc, 500);
  assert.equal(account.profile?.profileVersion, 2);
});

test('a delayed HTTP profile cannot overwrite a newer WebSocket reward or revive an old receipt', async (t) => {
  /** @type {(value: Response) => void} */
  let completeUpdate = () => assert.fail('Expected a pending update');
  const { account } = harness(t, (route) =>
    route === '/api/upgrade'
      ? new Promise((resolve) => {
          completeUpdate = resolve;
        })
      : Response.json(session('player', { hc: 100, profileVersion: 0 })),
  );
  await account.signIn('login', credentials);
  account.acceptProfile({ name: 'player', hc: 0 });
  assert.equal(
    account.profile?.hc,
    100,
    'an old unversioned receipt must not overwrite migrated version zero',
  );
  const upgrade = account.update('upgrade', { key: 'speed' });
  await setImmediate();
  account.acceptProfile({ name: 'player', hc: 250, profileVersion: 2 });
  completeUpdate(Response.json({ name: 'player', hc: 100, profileVersion: 1 }));
  assert.equal(await upgrade, true);
  assert.equal(account.profile?.hc, 250);
  assert.equal(account.profile?.profileVersion, 2);
  account.acceptProfile({ name: 'player', hc: 50 });
  assert.equal(account.profile?.hc, 250);
});

test('available browser locks serialize authentication across separate account controllers', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
  /** @type {Promise<unknown>} */
  let lock = Promise.resolve();
  /** @type {string[]} */
  const names = [];
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
      /** @param {string} name @param {() => Promise<unknown>} operation */
      request(name, operation) {
        names.push(name);
        const result = lock.then(operation);
        lock = result.catch(() => {});
        return result;
      },
    },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis.navigator, 'locks', descriptor);
    else Reflect.deleteProperty(globalThis.navigator, 'locks');
  });
  /** @type {((value: Response) => void)[]} */
  const replies = [];
  const { account, calls } = harness(t, () => new Promise((resolve) => replies.push(resolve)));
  const other = createAccount({
    offline: false,
    storage: { getItem: () => null, setItem() {}, removeItem() {} },
    onChange() {},
  });
  const first = account.signIn('login', { ...credentials, identifier: 'first_player' });
  const second = other.signIn('login', { ...credentials, identifier: 'second_player' });
  await setImmediate();
  assert.equal(calls.length, 1);
  replies[0](Response.json(session('first_player')));
  assert.equal(await first, true);
  await setImmediate();
  assert.equal(calls.length, 2);
  replies[1](Response.json(session('second_player')));
  assert.equal(await second, true);
  assert.deepEqual(names, ['street-hoops-account', 'street-hoops-account']);
});

test('same-document recovery links are scrubbed before display without replaying auth or losing URL context', async (t) => {
  const { account, calls } = harness(t, () => Response.json(session('current_player')));
  await account.signIn('login', credentials);
  const profile = account.profile;
  const events = new EventTarget();
  const token = 'cd'.repeat(32);
  let address = 'https://game.example/play?team=partner#view=account&reset=' + token;
  /** @type {{token: string, address: string}[]} */
  const opened = [];
  const stop = watchResetLinks({
    events,
    readUrl: () => address,
    replaceUrl: (url) => {
      address = new URL(url, address).href;
    },
    onReset: (value) => opened.push({ token: value, address }),
  });
  events.dispatchEvent(new Event('hashchange'));
  assert.deepEqual(opened, [
    { token, address: 'https://game.example/play?team=partner#view=account' },
  ]);
  assert.equal(account.profile, profile);
  assert.equal(
    calls.length,
    1,
    'opening a recovery link must not submit or change the current session',
  );
  events.dispatchEvent(new Event('hashchange'));
  assert.equal(opened.length, 1, 'a repeated event after URL cleanup must not reopen the form');
  address = 'https://game.example/play?team=partner#view=settings';
  events.dispatchEvent(new Event('hashchange'));
  assert.equal(opened.length, 1, 'unrelated fragments do not affect recovery');
  stop();
  address = 'https://game.example/play?team=partner#reset=' + token;
  events.dispatchEvent(new Event('hashchange'));
  assert.equal(opened.length, 1, 'the detached listener cannot reactivate a closed page');
});
