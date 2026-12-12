import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { Accounts } from '../accounts.mjs';
import { AuthSessions } from '../server/accounts/auth.mjs';
import { PlayerProfiles } from '../server/accounts/profiles.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { readServerConfig } from '../server/config.mjs';
import { defaultSettings } from '../public/shared/settings.js';
const password = 'local-only-password-123';
const replacement = 'replacement-password-456';
/**
 * @param {import('node:test').TestContext} t
 * @param {{secureCookies?: boolean, publicOrigin?: string, sendRecovery?: ((message: {email: string, token: string}) => Promise<void>) | null}} options
 */
async function serverFixture(t, options = {}) {
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  /** @type {Record<string, any>[]} */
  const reports = [];
  const service = createServer({
    config: {
      ...readServerConfig({}),
      host: '127.0.0.1',
      port: 0,
      dbFile: ':memory:',
      secureCookies: options.secureCookies ?? false,
      publicOrigin: options.publicOrigin ?? '',
    },
    open: () => accounts,
    report: (line) => reports.push(JSON.parse(line)),
    sendRecovery: options.sendRecovery ?? null,
  });
  t.after(() => service.stop());
  const address = await service.start();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port;
  return { accounts, url, service, reports };
}
/** @param {string} url @param {string} route @param {unknown} body @param {string} cookie @param {Record<string,string>} headers */
function post(url, route, body, cookie = '', headers = {}) {
  return fetch(url + '/api/' + route, {
    method: 'POST',
    headers: {
      Origin: url,
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
}
/** @param {Response} response */
function cookieFor(response) {
  const value = response.headers.get('set-cookie');
  assert.ok(value);
  return value.split(';')[0];
}
/** @param {WebSocket} socket @param {unknown} command */
async function send(socket, command) {
  const event = once(socket, 'message', { signal: AbortSignal.timeout(3000) });
  socket.send(JSON.stringify(command));
  return JSON.parse(String((await event)[0]));
}
/** @param {Accounts} accounts */
function pausedAuth(accounts) {
  const auth = new AuthSessions(accounts.store, new PlayerProfiles(accounts.store));
  let entered = () => {};
  let release = () => {};
  const waiting = new Promise((resolve) => {
    entered = () => resolve(undefined);
  });
  const resume = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  const original = auth.passwordWork.bind(auth);
  auth.passwordWork = async (work) => {
    const result = await original(work);
    entered();
    await resume;
    return result;
  };
  return { auth, waiting, release };
}
test('new registration uses Argon2id, unique normalized emails, and atomic account/session writes', async (t) => {
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => await accounts.close());
  const first = await accounts.registerAccount(
    'Modern_User',
    'Modern@Example.invalid',
    password,
    true,
  );
  const row = await accounts.store.credentialsFor('modern_user');
  assert.ok(row);
  assert.match(row.password, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(row.email, 'modern@example.invalid');
  assert.equal(row.salt, '');
  const savedSession = accounts.db
    .prepare('SELECT token FROM sessions WHERE name=?')
    .get('modern_user');
  assert.equal(savedSession?.token, createHash('sha256').update(first.token).digest('hex'));
  assert.notEqual(savedSession?.token, first.token);
  assert.equal((await accounts.store.readProfile('modern_user')).hc, 0);
  await assert.rejects(
    accounts.registerAccount('another_user', 'MODERN@example.invalid', password, false),
    /already registered/,
  );
  await assert.rejects(
    accounts.registerAccount('MODERN_USER', 'other@example.invalid', password, false),
    /already exists/,
  );
  const signedIn = await accounts.signIn('MODERN@EXAMPLE.INVALID', password, false);
  assert.equal(signedIn.profile.name, 'modern_user');
  assert.equal(signedIn.remember, false);
  const race = await Promise.allSettled([
    accounts.registerAccount('unique_one', 'race@example.invalid', password, false),
    accounts.registerAccount('unique_two', 'RACE@example.invalid', password, false),
  ]);
  assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1);
  accounts.db.exec(
    "CREATE TRIGGER fail_session BEFORE INSERT ON sessions WHEN NEW.name='failed_user' BEGIN SELECT RAISE(FAIL,'simulated session failure'); END",
  );
  await assert.rejects(
    accounts.registerAccount('failed_user', 'failed@example.invalid', password, false),
    /simulated session failure/,
  );
  assert.equal(await accounts.store.credentialsFor('failed_user'), null);
});
test('cookie sessions have protected attributes, preserve Remember choice, and GET never writes a cookie', async (t) => {
  const { url, accounts } = await serverFixture(t, { secureCookies: true });
  const anonymous = await fetch(url + '/api/account/session');
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.headers.get('set-cookie'), null);
  assert.equal((await anonymous.json()).account, null);
  const registered = await post(url, 'account/register', {
    name: 'cookie_user',
    email: 'cookie@example.invalid',
    password,
    remember: false,
  });
  assert.equal(registered.status, 200);
  const header = registered.headers.get('set-cookie');
  assert.match(header || '', /HttpOnly; SameSite=Lax; Secure$/);
  assert.doesNotMatch(header || '', /Max-Age/);
  const cookie = cookieFor(registered);
  const state = await registered.json();
  assert.equal('token' in state, false);
  assert.equal(state.capabilities.recovery, false);
  assert.ok(
    state.expires > Date.now() + 11 * 3600000 && state.expires <= Date.now() + 12 * 3600000,
  );
  const current = await fetch(url + '/api/account/session', { headers: { Cookie: cookie } });
  assert.equal(current.headers.get('set-cookie'), null);
  assert.equal((await current.json()).profile.name, 'cookie_user');
  const changed = await post(
    url,
    'account/password',
    { currentPassword: password, newPassword: replacement },
    cookie,
  );
  assert.equal(changed.status, 200);
  assert.doesNotMatch(changed.headers.get('set-cookie') || '', /Max-Age/);
  assert.equal(await accounts.auth(cookie.split('=')[1]), null);
  const remembered = await post(url, 'account/login', {
    identifier: 'cookie@example.invalid',
    password: replacement,
    remember: true,
  });
  assert.equal(remembered.status, 200);
  const maxAge = Number(/Max-Age=(\d+)/.exec(remembered.headers.get('set-cookie') || '')?.[1]);
  assert.ok(maxAge > 2591990 && maxAge <= 2592000);
  const logout = await post(url, 'account/logout', {}, cookieFor(remembered));
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') || '', /Max-Age=0$/);
});
test('cookie mutations reject foreign/missing origins, form bodies and cross-site metadata; trusted origin overrides Host', async (t) => {
  const { url } = await serverFixture(t);
  const registered = await post(url, 'account/register', {
    name: 'origin_user',
    email: 'origin@example.invalid',
    password,
  });
  const cookie = cookieFor(registered);
  /** @type {Record<string,string>[]} */
  const invalidHeaders = [
    { Cookie: cookie, 'Content-Type': 'application/json' },
    { Cookie: cookie, Origin: 'https://other.invalid', 'Content-Type': 'application/json' },
    { Cookie: cookie, Origin: url, 'Content-Type': 'text/plain' },
    {
      Cookie: cookie,
      Origin: url,
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site',
    },
  ];
  for (const headers of invalidHeaders) {
    const response = await fetch(url + '/api/account/logout', {
      method: 'POST',
      headers,
      body: '{}',
    });
    assert.equal(response.status, 403);
    await response.arrayBuffer();
  }
  const deniedGameWrite = await fetch(url + '/api/build', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'sharpshooter' }),
  });
  assert.equal(deniedGameWrite.status, 403);
  const { url: trustedUrl } = await serverFixture(t, {
    publicOrigin: 'https://hoops.example.invalid',
  });
  const denied = await post(trustedUrl, 'account/login', { identifier: 'nothing', password });
  assert.equal(denied.status, 403);
  const allowed = await post(
    trustedUrl,
    'account/register',
    { name: 'trusted_user', email: 'trusted@example.invalid', password },
    '',
    { Origin: 'https://hoops.example.invalid' },
  );
  assert.equal(allowed.status, 200);
});
test('legacy bearer migrates once into a fresh cookie and settings are validated and saved', async (t) => {
  const { url, accounts } = await serverFixture(t);
  const old = await accounts.login('legacy_user', password, true);
  const response = await post(url, 'account/session/migrate', {}, '', {
    Authorization: 'Bearer ' + old.token,
  });
  assert.equal(response.status, 200);
  const cookie = cookieFor(response);
  assert.notEqual(cookie.split('=')[1], old.token);
  assert.equal(await accounts.auth(old.token), null);
  assert.equal('token' in (await response.json()), false);
  const replay = await post(url, 'account/session/migrate', {}, '', {
    Authorization: 'Bearer ' + old.token,
  });
  assert.equal(replay.status, 401);
  const settings = { ...defaultSettings(), volume: 0.3, reducedMotion: true };
  const saved = await post(url, 'account/settings', { settings }, cookie);
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).profile.settings, settings);
  assert.deepEqual((await accounts.store.readProfile('legacy_user')).settings, settings);
  const invalid = await post(
    url,
    'account/settings',
    { settings: { ...settings, hc: 100000 } },
    cookie,
  );
  assert.equal(invalid.status, 400);
  assert.equal((await accounts.store.readProfile('legacy_user')).hc, 0);
});
test('recovery responses do not wait for delivery, never identify an account, and drain before database close', async (t) => {
  let release = () => {};
  const held = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  /** @type {{email: string, token: string}[]} */
  const deliveries = [];
  const { url, accounts, service, reports } = await serverFixture(t, {
    sendRecovery: async (message) => {
      deliveries.push(message);
      await held;
      throw Error('provider contains secret');
    },
  });
  await accounts.registerAccount('recovery_user', 'recovery@example.invalid', password, false);
  const known = await post(url, 'account/password/forgot', { email: 'recovery@example.invalid' });
  const unknown = await post(url, 'account/password/forgot', { email: 'unknown@example.invalid' });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, known.status);
  assert.deepEqual(await unknown.json(), await known.json());
  assert.equal(deliveries.length, 1);
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM password_resets').get()?.n, 1);
  let stopped = false;
  const stopping = service.stop().then(() => {
    stopped = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false);
  release();
  await stopping;
  assert.equal(reports.filter((event) => event.event === 'recovery-delivery-failed').length, 1);
  const logged = JSON.stringify(reports);
  assert.equal(logged.includes('recovery@example.invalid'), false);
  assert.equal(logged.includes(deliveries[0].token), false);
  assert.equal(logged.includes('provider contains secret'), false);
});
test('reset links are hashed, expire, are consumed once and revoke every account session', async (t) => {
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => {
    await accounts.flushRecovery();
    await accounts.close();
  });
  const first = await accounts.registerAccount(
    'reset_user',
    'reset@example.invalid',
    password,
    true,
  );
  const second = await accounts.signIn('reset_user', password, false);
  let link = '';
  const sender = async (/** @type {{token: string}} */ { token }) => {
    link = token;
  };
  await accounts.requestReset('reset@example.invalid', sender);
  await accounts.flushRecovery();
  assert.match(link, /^[a-f0-9]{64}$/);
  const row = accounts.db.prepare('SELECT token,expires FROM password_resets').get();
  assert.equal(row?.token, createHash('sha256').update(link).digest('hex'));
  assert.notEqual(row?.token, link);
  accounts.db.prepare('UPDATE password_resets SET expires=?').run(Date.now() - 1);
  await assert.rejects(accounts.resetPassword(link, replacement), /invalid or expired/);
  await accounts.requestReset('reset@example.invalid', sender);
  await accounts.flushRecovery();
  const outcomes = await Promise.allSettled([
    accounts.resetPassword(link, replacement),
    accounts.resetPassword(link, 'other-new-password-789'),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(await accounts.auth(first.token), null);
  assert.equal(await accounts.auth(second.token), null);
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM password_resets').get()?.n, 0);
  await assert.rejects(accounts.resetPassword(link, password), /invalid or expired/);
  await assert.rejects(accounts.signIn('reset_user', password, false), /Invalid credentials/);
});
test('a reset during asynchronous legacy rehash/change cannot resurrect credentials or sessions', async (t) => {
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => {
    await accounts.flushRecovery();
    await accounts.close();
  });
  const initial = await accounts.registerAccount(
    'race_user',
    'race@example.invalid',
    password,
    true,
  );
  accounts.db
    .prepare("UPDATE players SET salt=?,password=?,password_scheme='scrypt' WHERE name=?")
    .run(
      'legacy-race-salt',
      scryptSync(password, 'legacy-race-salt', 32).toString('hex'),
      'race_user',
    );
  const before = JSON.stringify(await accounts.store.readProfile('race_user'));
  let link = '';
  await accounts.requestReset('race@example.invalid', async ({ token }) => {
    link = token;
  });
  await accounts.flushRecovery();
  const blockedLogin = pausedAuth(accounts);
  const blockedChange = pausedAuth(accounts);
  const login = blockedLogin.auth.signIn('race_user', password, true);
  const changing = blockedChange.auth.changePassword(
    initial.token,
    password,
    'stale-change-password',
  );
  await Promise.all([blockedLogin.waiting, blockedChange.waiting]);
  await accounts.resetPassword(link, replacement);
  blockedLogin.release();
  blockedChange.release();
  const results = await Promise.allSettled([login, changing]);
  assert.equal(
    results.every((result) => result.status === 'rejected'),
    true,
  );
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM sessions').get()?.n, 0);
  assert.equal(JSON.stringify(await accounts.store.readProfile('race_user')), before);
  const current = await accounts.signIn('race_user', replacement, false);
  assert.equal(current.account.name, 'race_user');
});
test('cookie WebSockets require browser origin and negotiation; password changes revoke active peers', async (t) => {
  const { url, accounts } = await serverFixture(t);
  const first = await accounts.registerAccount(
    'socket_user',
    'socket@example.invalid',
    password,
    true,
  );
  const cookie = 'sh_session=' + first.token;
  const wsUrl = url.replace('http:', 'ws:') + '/ws';
  const rejected = new WebSocket(wsUrl, { headers: { Cookie: cookie } });
  rejected.on('error', () => {});
  const denial = await once(rejected, 'unexpected-response', { signal: AbortSignal.timeout(3000) });
  assert.equal(denial[1].statusCode, 403);
  denial[1].resume();
  rejected.terminate();
  const socket = new WebSocket(wsUrl, { headers: { Cookie: cookie, Origin: url } });
  t.after(() => socket.terminate());
  const hello = JSON.parse(String((await once(socket, 'message'))[0]));
  assert.equal(hello.type, 'hello');
  assert.equal((await send(socket, { type: 'auth', cookie: true })).code, 'INVALID_COMMAND');
  assert.equal(
    (await send(socket, { type: 'handshake', protocol: 3, inputCursor: true })).type,
    'handshake-ok',
  );
  assert.equal((await send(socket, { type: 'auth', cookie: true })).name, 'socket_user');
  const revoked = once(socket, 'message', { signal: AbortSignal.timeout(3000) });
  const changed = await post(
    url,
    'account/password',
    { currentPassword: password, newPassword: replacement },
    cookie,
  );
  assert.equal(changed.status, 200);
  assert.equal(JSON.parse(String((await revoked)[0])).code, 'INVALID_SESSION');
  assert.equal((await send(socket, { type: 'auth', cookie: true })).code, 'INVALID_SESSION');
});
test('legacy owners can add an email, address changes invalidate recovery links, and password failures roll back', async (t) => {
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => {
    await accounts.flushRecovery();
    await accounts.close();
  });
  const legacy = await accounts.login('email_user', password, true);
  assert.equal((await accounts.accountSession(legacy.token))?.account.email, null);
  await assert.rejects(
    accounts.changeEmail(legacy.token, 'incorrect-password', 'owner@example.invalid'),
    /Current password/,
  );
  assert.equal((await accounts.accountSession(legacy.token))?.account.email, null);
  const added = await accounts.changeEmail(legacy.token, password, 'Owner@Example.invalid');
  assert.equal(added.account.email, 'owner@example.invalid');
  let oldLink = '';
  await accounts.requestReset('owner@example.invalid', async ({ token }) => {
    oldLink = token;
  });
  await accounts.flushRecovery();
  await accounts.changeEmail(legacy.token, password, 'new-owner@example.invalid');
  await assert.rejects(accounts.resetPassword(oldLink, replacement), /invalid or expired/);
  await accounts.registerAccount('other_email', 'taken@example.invalid', password, true);
  await assert.rejects(
    accounts.changeEmail(legacy.token, password, 'TAKEN@example.invalid'),
    /already registered/,
  );
  assert.equal(
    (await accounts.accountSession(legacy.token))?.account.email,
    'new-owner@example.invalid',
  );
  const before = await accounts.store.credentialsFor('email_user');
  accounts.db.exec(
    "CREATE TRIGGER fail_rotation BEFORE INSERT ON sessions WHEN NEW.name='email_user' BEGIN SELECT RAISE(FAIL,'simulated rotation failure'); END",
  );
  await assert.rejects(
    accounts.changePassword(legacy.token, password, replacement),
    /simulated rotation failure/,
  );
  assert.deepEqual(await accounts.store.credentialsFor('email_user'), before);
  assert.equal(await accounts.auth(legacy.token), 'email_user');
  accounts.db.exec('DROP TRIGGER fail_rotation');
  const unicodePassword = '🔑'.repeat(50);
  await accounts.changePassword(legacy.token, password, unicodePassword);
  assert.equal(
    (await accounts.signIn('new-owner@example.invalid', unicodePassword, false)).account.name,
    'email_user',
  );
  await assert.rejects(
    accounts.signIn('new-owner@example.invalid', unicodePassword.slice(0, -2) + 'x', false),
    /Invalid credentials/,
  );
});
test('session expiry, Remember choice and logout survive reopening a file database', async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'street-hoops-sessions-'));
  const file = path.join(directory, 'accounts.sqlite');
  let accounts = new Accounts(file);
  await accounts.ready;
  t.after(async () => {
    await accounts.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const remembered = await accounts.registerAccount(
    'persist_user',
    'persist@example.invalid',
    password,
    true,
  );
  const temporary = await accounts.signIn('persist_user', password, false);
  const rememberedSession = await accounts.session(remembered.token);
  const temporarySession = await accounts.session(temporary.token);
  await accounts.close();
  accounts = new Accounts(file);
  assert.deepEqual(await accounts.session(remembered.token), rememberedSession);
  assert.deepEqual(await accounts.session(temporary.token), temporarySession);
  assert.equal(rememberedSession?.remember, true);
  assert.equal(temporarySession?.remember, false);
  await accounts.logout(temporary.token);
  await accounts.close();
  accounts = new Accounts(file);
  assert.equal(await accounts.auth(temporary.token), null);
  assert.equal(await accounts.auth(remembered.token), 'persist_user');
  assert.equal(accounts.db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
});
test('a stale tab cannot read, change or log out the account selected by another tab', async (t) => {
  const { url, accounts } = await serverFixture(t);
  const first = await post(url, 'account/register', {
    name: 'first_tab',
    email: 'first-tab@example.invalid',
    password,
    remember: true,
  });
  const firstCookie = cookieFor(first);
  const separateBearer = await accounts.login('first_tab', password);
  const second = await post(
    url,
    'account/register',
    {
      name: 'second_tab',
      email: 'second-tab@example.invalid',
      password,
      remember: true,
    },
    firstCookie,
  );
  const secondCookie = cookieFor(second);
  assert.equal(await accounts.auth(firstCookie.split('=')[1]), null);
  const fixture = await accounts.store.readProfile('second_tab');
  fixture.hc = 500; // Test fixture: the protected purchase would otherwise be affordable.
  await accounts.save(fixture);
  const before = JSON.stringify(await accounts.store.readProfile('second_tab'));
  const credentials = await accounts.store.credentialsFor('second_tab');
  const expected = { 'X-Account-Name': 'first_tab' };
  const read = await fetch(url + '/api/profile', {
    headers: { Cookie: secondCookie, ...expected },
  });
  assert.equal(read.status, 409);
  assert.equal((await read.json()).code, 'ACCOUNT_CHANGED');
  for (const [route, body] of [
    ['account/settings', { settings: { ...defaultSettings(), volume: 0.1 } }],
    ['appearance', { jersey: '#ff0000' }],
    ['buy', { id: 'headband' }],
    ['account/password', { currentPassword: password, newPassword: replacement }],
    ['account/email', { currentPassword: password, email: 'wrong-owner@example.invalid' }],
    ['account/logout', {}],
    ['logout', {}],
    ['build', { type: 'sharpshooter' }],
    ['upgrade', { key: 'shooting' }],
    ['story/choice', { index: 0, choice: 0 }],
    ['equip/remove', { slot: 'headband' }],
  ]) {
    const response = await post(url, String(route), body, secondCookie, expected);
    assert.equal(response.status, 409, String(route));
    assert.equal((await response.json()).code, 'ACCOUNT_CHANGED');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(JSON.stringify(await accounts.store.readProfile('second_tab')), before);
    assert.deepEqual(await accounts.store.credentialsFor('second_tab'), credentials);
    assert.equal(await accounts.auth(secondCookie.split('=')[1]), 'second_tab');
  }
  // Intentional session discovery ignores the old view's expectation.
  const current = await fetch(url + '/api/account/session', {
    headers: { Cookie: secondCookie, ...expected },
  });
  assert.equal((await current.json()).account.name, 'second_tab');
  // Legacy credentials stay bound to their own account, independent of shared cookies.
  const legacy = await post(url, 'appearance', { jersey: '#ff0000' }, secondCookie, {
    Authorization: 'Bearer ' + separateBearer.token,
    'X-Account-Name': 'second_tab',
  });
  assert.equal(legacy.status, 200);
  assert.equal((await legacy.json()).name, 'first_tab');
  assert.equal(JSON.stringify(await accounts.store.readProfile('second_tab')), before);
  const socket = new WebSocket(url.replace('http:', 'ws:') + '/ws', {
    headers: { Cookie: secondCookie, Origin: url },
  });
  t.after(() => socket.terminate());
  await once(socket, 'message');
  await send(socket, { type: 'handshake', protocol: 3, inputCursor: true });
  const denied = await send(socket, { type: 'auth', cookie: true, account: 'first_tab' });
  assert.equal(denied.code, 'ACCOUNT_CHANGED');
  const unbound = await send(socket, { type: 'solo', kind: 'training', index: 'three' });
  assert.equal(unbound.type, 'error');
  const accepted = await send(socket, { type: 'auth', cookie: true, account: 'second_tab' });
  assert.equal(accepted.type, 'authenticated');
  assert.equal(accepted.name, 'second_tab');
});
test('profile revisions increase with persisted changes, roll back on failure, and survive schema-4 migration/restart', async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'street-hoops-profile-revision-'));
  const file = path.join(directory, 'accounts.sqlite');
  let accounts = new Accounts(file);
  await accounts.ready;
  t.after(async () => {
    await accounts.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const registered = await accounts.registerAccount(
    'version_user',
    'version@example.invalid',
    password,
    true,
  );
  assert.equal(registered.profile.profileVersion, 0);
  const original = accounts.db
    .prepare('SELECT data FROM players WHERE name=?')
    .get('version_user')?.data;
  // Recreate the already-released schema 4 shape before exercising only migration 5.
  accounts.db.exec('ALTER TABLE players DROP COLUMN profile_version; PRAGMA user_version=4;');
  await accounts.close();
  accounts = new Accounts(file);
  assert.equal((await accounts.profile('version_user')).profileVersion, 0);
  assert.equal(
    accounts.db.prepare('SELECT data FROM players WHERE name=?').get('version_user')?.data,
    original,
  );
  assert.equal(
    Object.hasOwn(await accounts.store.readProfile('version_user'), 'profileVersion'),
    false,
  );
  const first = await accounts.cosmetic('version_user', { jersey: '#ff0000' });
  assert.equal(first.profileVersion, 1);
  const second = await accounts.updateSettings('version_user', {
    ...defaultSettings(),
    volume: 0.2,
  });
  assert.equal(second.profileVersion, 2);
  await accounts.save(await accounts.get('version_user'));
  assert.deepEqual(await accounts.profile('version_user'), second);
  const before = accounts.db
    .prepare('SELECT data,profile_version FROM players WHERE name=?')
    .get('version_user');
  await assert.rejects(
    async () =>
      await accounts.store.transaction(async () => {
        const profile = await accounts.get('version_user');
        profile.hc += 50;
        await accounts.save(profile);
        throw Error('simulated transaction rollback');
      }),
    /simulated transaction rollback/,
  );
  assert.deepEqual(
    accounts.db
      .prepare('SELECT data,profile_version FROM players WHERE name=?')
      .get('version_user'),
    before,
  );
  await accounts.changeEmail(registered.token, password, 'version-updated@example.invalid');
  assert.equal((await accounts.profile('version_user')).profileVersion, 2);
  await accounts.close();
  accounts = new Accounts(file);
  assert.equal((await accounts.profile('version_user')).profileVersion, 2);
  assert.equal((await accounts.cosmetic('version_user', { jersey: '#00ff00' })).profileVersion, 3);
  assert.equal(
    Object.hasOwn(await accounts.store.readProfile('version_user'), 'profileVersion'),
    false,
  );
});
