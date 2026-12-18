import assert from 'node:assert/strict';
import test from 'node:test';
import { THEMES, SURFACE_PATTERNS } from '../public/graphics/court-themes.js';
import { buildCourt } from '../public/graphics/court.js';
import { C } from '../public/graphics/geometry.js';
import { SceneBuilder } from '../public/graphics/scene.js';
import { COURT } from '../public/shared/game/config.js';
import { validateContent } from '../scripts/validate-content.mjs';

const ids = /** @type {(keyof typeof THEMES)[]} */ (Object.keys(THEMES));
/** @param {string} color */
const luminance = (color) =>
  C(color)
    .map((/** @type {number} */ value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    )
    .reduce(
      (/** @type {number} */ sum, /** @type {number} */ value, /** @type {number} */ index) =>
        sum + value * [0.2126, 0.7152, 0.0722][index],
      0,
    );

test('all court materials retain visible lines on the surface and paint', () => {
  const found = new Set();
  for (const id of ids) {
    const theme = THEMES[id];
    const court = buildCourt(id);
    const floor = court.objects.find(
      ({ m }) => Math.abs(m[13] + 0.055) < 1e-6 && m[12] === 0 && m[14] === 0,
    );
    assert.ok(floor, `${id}: missing playing surface`);
    assert.equal(
      floor.pattern,
      SURFACE_PATTERNS[/** @type {keyof typeof SURFACE_PATTERNS} */ (theme.surface)],
      `${id}: court must not silently use the wood material`,
    );
    found.add(theme.surface);
    const line = luminance(theme.line);
    for (const color of [theme.floor, theme.paint]) {
      const surface = luminance(color);
      assert.ok(
        (Math.max(line, surface) + 0.05) / (Math.min(line, surface) + 0.05) >= 3,
        `${id}: court markings must remain legible on both painted and unpainted ground`,
      );
    }
  }
  assert.deepEqual([...found].sort(), ['asphalt', 'concrete', 'hardwood', 'wet']);
});

test('decorated courts preserve regulation boundaries, stay deterministic and fit the static budget', () => {
  const builder = new SceneBuilder();
  for (const id of ids) {
    const court = buildCourt(id);
    assert.deepEqual(
      buildCourt(id),
      court,
      `${id}: repeated builds must not shimmer or move props`,
    );
    assert.ok(court.objects.length <= 1100, `${id}: static primitive budget`);
    const batches = new Set(
      court.objects.map(({ col, glow, pattern }) => JSON.stringify([col, glow, pattern])),
    );
    assert.ok(batches.size <= 40, `${id}: static WebGL material batch budget`);
    const near = court.objects.filter(({ m }) => m[13] > 0.09 && m[14] >= -9);
    assert.ok(near.length <= 200, `${id}: Canvas near-object budget`);
    for (const object of court.objects) {
      assert.ok(object.m.every(Number.isFinite), `${id}: finite transforms`);
      assert.ok(object.col.every(Number.isFinite), `${id}: finite colors`);
      assert.ok([0, ...Object.values(SURFACE_PATTERNS)].includes(object.pattern));
    }
    for (const x of [-COURT.x, COURT.x]) {
      const sideline = court.objects.find(
        ({ m, col }) =>
          col === C(THEMES[id].line) &&
          Math.abs(m[12] - x) < 1e-6 &&
          Math.abs(m[13] - 0.014) < 1e-6 &&
          Math.abs(m[14] - (COURT.minZ + COURT.maxZ) / 2) < 1e-6,
      );
      assert.ok(sideline, `${id}: correct sideline position`);
      assert.ok(Math.abs(sideline.m[10] - (COURT.maxZ - COURT.minZ) / 2) < 1e-6);
    }
    builder.setCourt(id);
    const cached = builder.court;
    builder.setCourt(id);
    assert.equal(builder.court, cached, `${id}: unchanged court selection must retain static data`);
  }
});

test('invalid surface metadata is rejected before either renderer can consume it', () => {
  for (const [field, value] of [
    ['surface', 'unavailable'],
    ['identity', ''],
  ]) {
    const themes = structuredClone(THEMES);
    assert.ok(Reflect.set(themes.tokyo, field, value));
    assert.throws(
      () => validateContent({ themes }),
      /court tokyo: invalid palette or scenery preset/,
    );
  }
});
