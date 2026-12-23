import test from 'node:test';
import assert from 'node:assert/strict';
import { isMobileTouchDevice, stickVector, touchLayout } from '../public/client/touch-input.js';

test('touch stick is neutral in its dead zone', () => {
  assert.deepEqual(stickVector(0, 0, 40), { x: 0, z: 0 });
  assert.equal(stickVector(2, 0, 40).x, 0);
});

test('touch stick preserves direction and limits diagonal speed', () => {
  const v = stickVector(80, -80, 40);
  assert.equal(v.x, -v.z);
  assert.ok(Math.abs(Math.hypot(v.x, v.z) - 1) < 1e-10);
  assert.ok(stickVector(20, 0, 40).x > 0 && stickVector(20, 0, 40).x < 1);
});

test('contextual touch controls expose only the relevant actions', () => {
  const attack = touchLayout(true, false, false);
  assert.deepEqual(attack.primary, ['shoot', 'SHOOT / DUNK']);
  assert.deepEqual(attack.cross, ['cross', 'CROSS']);
  assert.equal(attack.pass, null);
  assert.equal(attack.boost, null);
  const defend = touchLayout(false, true, true);
  assert.deepEqual(defend.primary, ['block', 'BLOCK']);
  assert.deepEqual(defend.cross, ['steal', 'STEAL']);
  assert.deepEqual(defend.spin, ['stance', 'GUARD']);
  assert.equal(defend.fake, null);
  assert.deepEqual(defend.boost, ['boost', 'BOOST']);
  assert.deepEqual(touchLayout(true, true, false).pass, ['pass', 'PASS']);
  assert.deepEqual(attack.sprint, defend.sprint);
});

test('only recognised phones and tablets enable the browser touch fallback', () => {
  for (const [userAgent, maxTouchPoints, expected] of /** @type {const} */ ([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, false],
    ['Mozilla/5.0 (X11; Linux x86_64)', 5, false],
    ['Mozilla/5.0 (X11; CrOS x86_64)', 10, false],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 0, false],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 5, true],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 5, true],
    ['Mozilla/5.0 (iPad; CPU OS 18_0)', 5, true],
    ['Mozilla/5.0 (Linux; Android 15; Pixel) Mobile', 5, true],
    ['Mozilla/5.0 (Linux; Android 15; Tablet)', 10, true],
    ['Mozilla/5.0 (Linux; Android TV)', 0, false],
    ['Mozilla/5.0 (Linux; Android TV)', 5, false],
    ['Mozilla/5.0 (Linux; Android 15; Pixel) Mobile', 0, false],
    ['Unknown device', 10, false],
  ])) {
    assert.equal(isMobileTouchDevice({ userAgent, maxTouchPoints }), expected, userAgent);
  }
});
