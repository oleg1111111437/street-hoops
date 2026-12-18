import assert from 'node:assert/strict';
import { COSMETIC_SLOTS, HAIR_STYLES, ITEMS } from '../public/competitive.js';
import {
  COURT_SCENERY,
  DEFAULT_THEME,
  SURFACE_PATTERNS,
  THEMES,
} from '../public/graphics/court-themes.js';
import { DEFAULT_FACE, FACE_RESOURCES, faceResource } from '../public/graphics/characters.js';
import { ATTRS } from '../public/progress.js';
import { CHAPTERS, STORY_CAMPAIGN } from '../public/shared/content/chapters.js';
import { MOVES } from '../public/shared/content/moves.js';
import { AI_DIFFICULTIES } from '../public/shared/game/ai.js';
import { COURT, MAX_TEAM_SIZE, TYPES } from '../public/shared/game/config.js';
import { DRILLS, DRILL_STRATEGIES } from '../public/shared/training.js';

const idPattern = /^[a-z][a-z0-9_-]{0,63}$/;
const color = /^#[a-f0-9]{6}$/i;
const rarities = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'];
const cosmeticFields = {
  skin: ['skin', 'hair', 'jersey', 'shorts', 'shoe', 'trim', 'face', 'hairStyle', 'beard'],
  jersey: ['jersey'],
  shoe: ['shoe'],
  headband: ['headband'],
  sleeve: ['sleeve'],
  ball: ['ball', 'seam'],
};
const palette = ['sky', 'floor', 'paint', 'line', 'accent', 'accent2', 'wall', 'light', 'ground'];

/** @param {unknown} value @param {number} [min] @param {number} [max] */
function number(value, min = -Infinity, max = Infinity) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** @param {unknown} value @param {number} [min] @param {number} [max] */
function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && number(value, min, max);
}

/** @param {unknown} value */
function label(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {string[]} ids @param {string} namespace */
function validateIds(ids, namespace) {
  assert.ok(ids.length && ids.every((id) => idPattern.test(id)), `${namespace}: invalid ID`);
  assert.equal(new Set(ids).size, ids.length, `${namespace}: duplicate ID`);
}

/** @param {number[][]} keys @param {number} width */
function validCurve(keys, width) {
  return (
    keys.length >= 2 &&
    keys[0]?.[0] === 0 &&
    keys.at(-1)?.[0] === 1 &&
    keys.every(
      (key, i) =>
        key.length === width && key.every((v) => number(v)) && (!i || key[0] > keys[i - 1][0]),
    )
  );
}

/** @param {readonly number[]} point */
function courtPoint(point) {
  return (
    point.length === 2 &&
    number(point[0], -COURT.x, COURT.x) &&
    number(point[1], COURT.minZ, COURT.maxZ)
  );
}

export function validateContent({
  items = ITEMS,
  faces = FACE_RESOURCES,
  themes = THEMES,
  chapters = CHAPTERS,
  campaign = STORY_CAMPAIGN,
  drills = DRILLS,
  moves = MOVES,
} = {}) {
  validateIds(
    items.map(({ id }) => id),
    'ITEMS',
  );
  validateIds(Object.keys(faces), 'face resources');
  assert.equal(faceResource('__missing__').w, DEFAULT_FACE.w, 'Missing default face');
  for (const [id, resource] of Object.entries(faces)) {
    assert.ok(
      [resource.w, resource.h, resource.jaw, resource.eye, resource.nose].every((v) =>
        number(v, Number.EPSILON),
      ) &&
        (resource.brow === undefined || color.test(resource.brow)) &&
        resource.hair.every(
          ({ offset, scale, color: tint }) =>
            offset.length === 3 &&
            offset.every((v) => number(v)) &&
            scale.length === 3 &&
            scale.every((v) => number(v, Number.EPSILON)) &&
            (tint === undefined || color.test(tint)),
        ),
      `face ${id}: invalid geometry`,
    );
  }
  for (const item of items) {
    const { id, slot, price, style } = item;
    assert.ok(label(item.name) && rarities.includes(item.rarity), `item ${id}: invalid metadata`);
    assert.ok(Object.hasOwn(cosmeticFields, slot), `item ${id}: invalid slot`);
    assert.ok(
      integer(price) && (item.rank === undefined || integer(item.rank, 1)),
      `item ${id}: invalid price or rank`,
    );
    assert.ok(
      Object.keys(item).every((key) =>
        ['id', 'name', 'slot', 'rarity', 'price', 'rank', 'collection', 'style'].includes(key),
      ),
      `item ${id}: unsupported field`,
    );
    const fields = Object.entries(style);
    const allowed = cosmeticFields[/** @type {keyof typeof cosmeticFields} */ (slot)];
    assert.ok(
      fields.length &&
        fields.every(([key]) => allowed.includes(key)) &&
        (slot !== 'ball' || (Object.hasOwn(style, 'ball') && Object.hasOwn(style, 'seam'))),
      `item ${id}: invalid visual fields for slot`,
    );
    for (const [key, value] of fields) {
      if (key === 'face') {
        assert.ok(
          typeof value === 'string' && Object.hasOwn(faces, value),
          `item ${id}: missing face resource`,
        );
      } else {
        const valid =
          key === 'beard'
            ? typeof value === 'boolean'
            : typeof value === 'string' &&
              (key === 'hairStyle' ? HAIR_STYLES.includes(value) : color.test(value));
        assert.ok(valid, `item ${id}: invalid ${key}`);
      }
    }
  }
  assert.deepEqual(
    Object.keys(cosmeticFields),
    [...COSMETIC_SLOTS],
    'Missing cosmetic slot schema',
  );

  validateIds(Object.keys(themes), 'THEMES');
  assert.ok(Object.hasOwn(themes, DEFAULT_THEME), 'Missing fallback court theme');
  for (const [id, theme] of Object.entries(themes)) {
    const colors = new Map(Object.entries(theme));
    assert.ok(
      label(theme.name) &&
        label(theme.tag) &&
        palette.every((key) => color.test(colors.get(key) ?? '')) &&
        colors.size === palette.length + 6 &&
        label(theme.identity) &&
        Object.hasOwn(SURFACE_PATTERNS, theme.surface) &&
        COURT_SCENERY.includes(theme.scenery) &&
        ['none', 'traffic', 'snow', 'rain'].includes(theme.ambience),
      `court ${id}: invalid palette or scenery preset`,
    );
  }

  validateIds(Object.keys(ATTRS), 'ATTRS');
  assert.ok(Object.values(ATTRS).every(label), 'Invalid attribute names');
  validateIds(Object.keys(TYPES), 'archetypes');
  assert.ok(Object.hasOwn(TYPES, 'balanced'), 'Missing balanced archetype fallback');
  for (const [id, type] of Object.entries(TYPES)) {
    assert.ok(
      label(type.name) &&
        [type.speed, type.shoot, type.finish, type.defense].every((v) => number(v, Number.EPSILON)),
      `archetype ${id}: invalid modifiers`,
    );
  }
  assert.ok(
    [campaign.title, campaign.tagline, campaign.synopsis, campaign.prologue].every(label),
    'Invalid story campaign presentation',
  );
  assert.ok(chapters.length > 0, 'Missing story chapters');
  for (const [index, chapter] of chapters.entries()) {
    assert.ok(Object.hasOwn(themes, chapter.map), `chapter ${index}: missing court ${chapter.map}`);
    assert.ok(
      Object.hasOwn(TYPES, chapter.type) &&
        Object.hasOwn(AI_DIFFICULTIES, chapter.difficulty) &&
        integer(chapter.teamSize, 1, MAX_TEAM_SIZE) &&
        [chapter.name, chapter.coach, chapter.rival, chapter.intro, chapter.after].every(label),
      `chapter ${index}: invalid match or story settings`,
    );
    validateIds(
      chapter.choices.map(([id]) => id),
      `chapter ${index} choices`,
    );
    assert.ok(
      chapter.choices.every(([, text, rule]) => label(text) && typeof rule === 'boolean'),
      `chapter ${index}: invalid choice`,
    );
    assert.ok(
      [chapter.act, chapter.place, chapter.time, chapter.stakes].every(label) &&
        [chapter.scout?.style, chapter.scout?.danger, chapter.scout?.plan].every(label) &&
        [chapter.loss?.line, chapter.loss?.tip].every(label) &&
        ['opening', 'leading', 'trailing', 'closing'].every((key) =>
          label(chapter.courtside?.[/** @type {keyof typeof chapter.courtside} */ (key)]),
        ),
      `chapter ${index}: incomplete story briefing`,
    );
    assert.ok(
      Array.isArray(chapter.dialogue) &&
        chapter.dialogue.length >= 2 &&
        chapter.dialogue.every((line) => [line.speaker, line.role, line.text].every(label)),
      `chapter ${index}: invalid story dialogue`,
    );
    assert.deepEqual(
      Object.keys(chapter.approaches ?? {}).sort(),
      chapter.choices.map(([id]) => id).sort(),
      `chapter ${index}: story approach does not match saved choice IDs`,
    );
    for (const [id, approach] of Object.entries(chapter.approaches)) {
      assert.ok(
        [
          approach.title,
          approach.epilogue,
          approach.response?.speaker,
          approach.response?.role,
          approach.response?.text,
        ].every(label),
        `chapter ${index}: incomplete story response for ${id}`,
      );
    }
  }

  validateIds(Object.keys(drills), 'DRILLS');
  for (const [id, drill] of Object.entries(drills)) {
    assert.ok(
      label(drill.name) && label(drill.desc) && Object.hasOwn(DRILL_STRATEGIES, drill.kind),
      `drill ${id}: invalid metadata or strategy`,
    );
    if (drill.kind === 'match') continue;
    assert.ok(number(drill.seconds, Number.EPSILON), `drill ${id}: invalid time limit`);
    const valid =
      drill.kind === 'shots'
        ? ['three', 'mid', 'free', 'finish'].includes(drill.zone) &&
          integer(drill.attempts, 1) &&
          integer(drill.goal, 1, drill.attempts) &&
          courtPoint(drill.spot)
        : drill.kind === 'cones'
          ? drill.cones.length > 0 && drill.cones.every(courtPoint)
          : integer(drill.goal, 1) &&
            (drill.kind === 'team'
              ? integer(drill.assists, 1)
              : integer(drill.goal, 1, Object.keys(moves).length) && integer(drill.combo, 1));
    assert.ok(valid, `drill ${id}: invalid objective`);
  }

  validateIds(Object.keys(moves), 'MOVES');
  for (const [id, move] of Object.entries(moves)) {
    assert.ok(
      label(move.label) &&
        number(move.duration, Number.EPSILON) &&
        number(move.cost, 0) &&
        [move.risk, move.swap, move.cancel].every((v) => number(v, 0, 1)) &&
        validCurve(move.ball, 4) &&
        validCurve(move.body, 7),
      `move ${id}: invalid action or pose curve`,
    );
  }
}
