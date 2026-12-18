import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdaptiveResolution } from '../public/client/resolution-policy.js';
import { loadSettings, saveSettings } from '../public/client/settings.js';
import { createStorage } from '../public/client/storage.js';
import { resizeCanvas } from '../public/graphics/quality.js';
import { defaultSettings, normalizeSettings, validateSettings } from '../public/shared/settings.js';

/** Size-only canvas boundary; these tests do not emulate a drawing context.
 * @param {number} clientWidth @param {number} clientHeight */
function resolutionCanvas(clientWidth, clientHeight) {
  return /** @type {HTMLCanvasElement} */ (
    /** @type {unknown} */ ({ width: 1, height: 1, clientWidth, clientHeight })
  );
}

test('new settings prioritize a steady picture while saved automatic and fixed choices survive', () => {
  assert.equal(defaultSettings().adaptive, false);
  assert.equal(normalizeSettings(null).adaptive, false);
  assert.equal(normalizeSettings({ quality: 'ultra' }).adaptive, false);
  const storage = createStorage(() => {
    throw Error('Memory-only test storage');
  });
  for (const adaptive of [true, false]) {
    const saved = { ...defaultSettings(), quality: 'ultra', adaptive };
    assert.deepEqual(normalizeSettings(saved), saved);
    assert.deepEqual(validateSettings(saved), saved);
    saveSettings(storage, saved);
    assert.deepEqual(loadSettings(storage), saved);
  }
});

test('slow windows must be consecutive; a normal frame rate breaks the reduction streak', () => {
  const policy = createAdaptiveResolution();
  for (let i = 0; i < 10; i++) {
    assert.equal(policy.sample(40), 1);
    assert.equal(policy.sample(52), 1);
  }
  assert.equal(policy.sample(40), 1);
  assert.equal(policy.sample(40), 0.86);
});

test('recovery requires five consecutive fast windows and never exceeds the selected preset', () => {
  const policy = createAdaptiveResolution();
  policy.sample(30);
  const reduced = policy.sample(30);
  for (let i = 0; i < 8; i++) {
    assert.equal(policy.sample(60), reduced);
    assert.equal(policy.sample(55), reduced);
  }
  for (let i = 0; i < 4; i++) assert.equal(policy.sample(60), reduced);
  assert.equal(policy.sample(60), reduced * 1.08);
  for (let i = 0; i < 100; i++) policy.sample(60);
  assert.equal(policy.sample(60), 1);
});

test('pausing measurements preserves the real resolution but discards a partial streak', () => {
  const policy = createAdaptiveResolution();
  policy.sample(25);
  policy.sample(25);
  policy.sample(25);
  assert.equal(policy.sample(25, false), 0.86);
  assert.equal(policy.sample(25), 0.86);
  assert.equal(policy.sample(25), 0.86 * 0.86);
});

test('invalid samples cannot trigger a delayed reduction and a reset restores clarity immediately', () => {
  const policy = createAdaptiveResolution();
  for (const invalid of [NaN, Infinity, -1]) {
    assert.equal(policy.sample(20), 1);
    assert.equal(policy.sample(invalid), 1);
  }
  policy.sample(20);
  assert.equal(policy.sample(20), 0.86);
  assert.equal(policy.reset(), 1);
  assert.equal(policy.sample(20), 1);
});

test('sustained slow rendering retains the existing bounded automatic resolution policy', () => {
  const policy = createAdaptiveResolution();
  for (let i = 0; i < 100; i++) policy.sample(13);
  assert.equal(policy.sample(13), 0.5);
  assert.equal(policy.reset(), 1);
});

test('a fixed high-quality canvas keeps full-HD and mobile view pixels; reset undoes soft upscaling', () => {
  const policy = createAdaptiveResolution();
  for (const [clientWidth, clientHeight] of [
    [1920, 911],
    [390, 844],
  ]) {
    const canvas = resolutionCanvas(clientWidth, clientHeight);
    const fixed = resizeCanvas(canvas, 'high', policy.reset(), false);
    assert.deepEqual(fixed, { w: clientWidth, h: clientHeight });
    for (let i = 0; i < 100; i++) policy.sample(13);
    assert.deepEqual(resizeCanvas(canvas, 'high', policy.sample(13), false), {
      w: Math.floor(clientWidth * 0.5),
      h: Math.floor(clientHeight * 0.5),
    });
    assert.deepEqual(resizeCanvas(canvas, 'high', policy.reset(), false), fixed);
  }
});

test('fixed resolution respects explicit Low quality and the Canvas pixel cap', () => {
  const canvas = resolutionCanvas(1920, 911);
  const low = resizeCanvas(canvas, 'low', 1, false);
  assert.ok(low.w < canvas.clientWidth && low.h < canvas.clientHeight);
  const fallback = resizeCanvas(canvas, 'ultra', 1, true);
  assert.ok(fallback.w * fallback.h <= 900000);
  assert.ok(fallback.w < canvas.clientWidth && fallback.h < canvas.clientHeight);
});
