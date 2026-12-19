import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrazyGamesUser } from '../public/client/crazygames-user.js';

function setup() {
  /** @type {object|null} */
  let user = null;
  let generation = 0;
  let prompts = 0;
  /** @type {((user: object|null) => void)|undefined} */
  let handler;
  const sdk = {
    isUserAccountAvailable: true,
    getUser: async () => user,
    /** @param {{signingKeyType: string}} options */
    getUserToken: async (options) => {
      assert.equal(options.signingKeyType, 'IN_GAME_AUTH');
      return 'token-' + ++generation;
    },
    showAuthPrompt: async () => {
      prompts++;
      user = { username: 'test-player' };
      handler?.(user);
      return user;
    },
    /** @param {(user: object|null) => void} listener */
    addAuthListener(listener) {
      handler = listener;
    },
    /** @param {(user: object|null) => void} listener */
    removeAuthListener(listener) {
      assert.equal(handler, listener);
      handler = undefined;
    },
  };
  return {
    sdk,
    provider: createCrazyGamesUser({ init: async () => {}, getUserModule: () => sdk }),
    prompts: () => prompts,
    emit: () => handler?.(user),
  };
}

test('guest starts without prompt; explicit SDK login obtains a fresh signed credential', async () => {
  const { provider, prompts } = setup();
  assert.equal(await provider.token(), null);
  assert.equal(prompts(), 0);
  assert.equal(await provider.prompt(), true);
  assert.equal(prompts(), 1);
  assert.equal(await provider.token(), 'token-1');
  assert.equal(await provider.token(), 'token-2');
  assert.equal(await provider.prompt(), true);
  assert.equal(prompts(), 1);
});

test('auth listener is registered once and disposed; missing SDK remains guest', async () => {
  const { provider, sdk, emit } = setup();
  let changes = 0;
  assert.equal(await provider.listen(() => changes++), true);
  assert.equal(await provider.listen(() => changes++), false);
  emit();
  assert.equal(changes, 1);
  provider.dispose();
  emit();
  assert.equal(changes, 1);
  assert.equal(await provider.token(), null);
  assert.equal(await provider.prompt(), false);
  sdk.isUserAccountAvailable = false;
  const guest = createCrazyGamesUser({ init: async () => {}, getUserModule: () => sdk });
  assert.equal(await guest.token(), null);
  assert.equal(await guest.prompt(), false);
  assert.equal(await guest.listen(() => {}), false);
});

test('SDK token failures do not produce a fake local identity', async () => {
  const { provider, sdk } = setup();
  await provider.prompt();
  sdk.getUserToken = async () => {
    throw Error('SDK unavailable');
  };
  await assert.rejects(provider.token(), /SDK unavailable/);
});
