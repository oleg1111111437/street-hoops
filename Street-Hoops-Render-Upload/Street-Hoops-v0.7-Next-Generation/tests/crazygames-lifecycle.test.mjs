import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrazyGamesLifecycle } from '../public/client/crazygames-lifecycle.js';

test('SDK lifecycle deduplicates events, respects mute and releases listener', async () => {
  /** @type {string[]} */
  const events = [];
  /** @type {(settings: {muteAudio?: boolean}) => void} */
  let listener = () => {};
  const lifecycle = createCrazyGamesLifecycle({
    init: async () => {},
    game: {
      settings: { muteAudio: true },
      gameplayStart: () => events.push('start'),
      gameplayStop: () => events.push('stop'),
      addSettingsChangeListener: (value) => {
        listener = value;
      },
      removeSettingsChangeListener: (value) => {
        assert.equal(value, listener);
        events.push('removed');
      },
    },
  });
  lifecycle.setPlaying(true);
  await lifecycle.init();
  assert.equal(lifecycle.isMuted(), true);
  lifecycle.setPlaying(true);
  listener({ muteAudio: false });
  assert.equal(lifecycle.isMuted(), false);
  lifecycle.setPlaying(false);
  lifecycle.setPlaying(false);
  lifecycle.setPlaying(true);
  lifecycle.dispose();
  assert.deepEqual(events, ['start', 'stop', 'start', 'stop', 'removed']);
});

test('missing or unavailable SDK never prevents local play', async () => {
  for (const sdk of [
    undefined,
    {
      init: async () => {
        throw Error('unavailable');
      },
      game: {
        settings: {},
        gameplayStart() {},
        gameplayStop() {},
        addSettingsChangeListener() {},
        removeSettingsChangeListener() {},
      },
    },
  ]) {
    const lifecycle = createCrazyGamesLifecycle(sdk);
    await lifecycle.init();
    lifecycle.setPlaying(true);
    assert.equal(lifecycle.isMuted(), false);
    lifecycle.dispose();
  }
});

test('the v3 platform device type takes priority over a touchscreen laptop', async () => {
  for (const [type, fallback, expected] of /** @type {const} */ ([
    ['desktop', true, false],
    ['mobile', false, true],
    ['tablet', false, true],
    ['unknown', true, true],
  ])) {
    let calls = 0;
    const lifecycle = createCrazyGamesLifecycle({
      init: async () => {
        calls++;
      },
      user: { systemInfo: { device: { type } } },
      game: {
        settings: {},
        gameplayStart() {},
        gameplayStop() {},
        addSettingsChangeListener() {},
        removeSettingsChangeListener() {},
      },
    });
    await Promise.all([lifecycle.init(), lifecycle.init()]);
    assert.equal(calls, 1);
    assert.equal(lifecycle.touchControls(fallback), expected);
    lifecycle.dispose();
  }
});
