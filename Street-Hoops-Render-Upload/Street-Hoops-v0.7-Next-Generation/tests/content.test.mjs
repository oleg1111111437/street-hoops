import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEMS } from '../public/competitive.js';
import { THEMES } from '../public/graphics/court-themes.js';
import { CHAPTERS } from '../public/shared/content/chapters.js';
import { validateContent } from '../scripts/validate-content.mjs';

test('authored content and cross-catalog references validate', () => validateContent());

test('catalog rejects a duplicate item ID', () => {
  assert.throws(() => validateContent({ items: [...ITEMS, ITEMS[0]] }), /duplicate ID/);
});

/** @type {[string, unknown, RegExp][]} */
const invalidItems = [
  ['price', -1, /invalid price/],
  ['slot', 'unknown', /invalid slot/],
  ['style', { face: 'missing' }, /missing face resource/],
  ['style', { speed: 2 }, /invalid visual fields/],
  ['modifiers', { speed: 2 }, /unsupported field/],
];
for (const [field, value, error] of invalidItems) {
  test(`catalog rejects malformed item ${field} (${error.source})`, () => {
    const items = structuredClone(ITEMS);
    assert.ok(Reflect.set(items[0], field, value));
    assert.throws(() => validateContent({ items }), error);
  });
}

test('catalog rejects missing fallback and chapter court reference', () => {
  const themes = structuredClone(THEMES);
  Reflect.deleteProperty(themes, 'tokyo');
  assert.throws(() => validateContent({ themes }), /Missing fallback court theme/);
  const chapters = structuredClone(CHAPTERS);
  chapters[0].map = 'missing';
  assert.throws(() => validateContent({ chapters }), /missing court/);
});
