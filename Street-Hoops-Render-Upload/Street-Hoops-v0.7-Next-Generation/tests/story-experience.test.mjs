import assert from 'node:assert/strict';
import test from 'node:test';
import { Accounts } from '../accounts.mjs';
import { planSolo } from '../server/solo-service.mjs';
import { CHAPTERS } from '../public/shared/content/chapters.js';
import { validateContent } from '../scripts/validate-content.mjs';
import {
  createStorySubmission,
  savedStoryApproach,
  storyAftermath,
  storyDialogue,
  storyMatchApproach,
  storyProgress,
  storyRule,
} from '../public/client/screens/story-presentation.js';

// Published indexes are the save contract, not the titles or dialogue being rewritten.
const legacyMatches = [
  { map: 'brooklyn', type: 'playmaker', difficulty: 'easy', teamSize: 1 },
  { map: 'barcelona', type: 'defender', difficulty: 'normal', teamSize: 1 },
  { map: 'tokyo', type: 'shooter', difficulty: 'normal', teamSize: 2 },
  { map: 'rain', type: 'slasher', difficulty: 'hard', teamSize: 1 },
  { map: 'arena', type: 'balanced', difficulty: 'hard', teamSize: 2 },
];

test('rewritten story preserves saved chapter matches, both rule choices and replay rewards', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  const name = 'story_legacy';
  await accounts.login(name, 'isolated-story-test-password', true);
  for (const [index, original] of legacyMatches.entries()) {
    for (const [choice, rule] of /** @type {const} */ ([
      ['learn', false],
      ['challenge', true],
    ])) {
      const profile = await accounts.chooseStory(name, index, choice);
      const plan = planSolo(profile, 'story', index);
      assert.ok(plan.create);
      const session = plan.create();
      assert.equal(session.map, original.map);
      assert.equal(session.difficulty, original.difficulty);
      assert.equal(session.teamSize, original.teamSize);
      assert.equal(session.game.players[1].type, original.type);
      assert.equal(session.game.makeItTakeIt, rule);
      assert.equal(session.game.target, 11);
      assert.equal(session.game.winByTwo, true);
      assert.ok(savedStoryApproach(CHAPTERS[index], profile.progress.choices[index]));
      assert.match(storyRule(rule).detail, rule ? /scoring team/ : /other team/);
    }
    const won = await accounts.finishSolo(
      `rewritten-first-${index}`,
      name,
      'story',
      index,
      '11–7',
      true,
      {},
      'A',
    );
    assert.equal(won.xp, 300);
    assert.equal(won.coins, 150);
    assert.equal(won.profile.progress.chapter, index + 1);
    assert.equal(won.profile.progress.choices[index], 'challenge');
    await assert.rejects(() => accounts.chooseStory(name, index, 'learn'), /decisions are final/);
    const replay = await accounts.finishSolo(
      `rewritten-replay-${index}`,
      name,
      'story',
      index,
      '11–8',
      true,
      {},
      'A',
    );
    assert.equal(replay.xp, 0);
    assert.equal(replay.coins, 0);
  }
  const profile = await accounts.profile(name);
  const journey = storyProgress(profile.progress);
  assert.equal(journey.completed, 5);
  assert.equal(journey.finished, true);
  assert.equal(journey.current, 4);
  assert.equal(profile.progress.xp, 1500);
  assert.equal(profile.hc, 750);
});

test('guest story previews the opening without unlocking later saved chapters', () => {
  const guest = storyProgress(null);
  assert.equal(guest.completed, 0);
  assert.equal(guest.current, 0);
  assert.equal(guest.status(0), 'open');
  assert.equal(guest.status(1), 'locked');
  const returning = storyProgress({
    chapter: 2,
    cleared: [0, 1],
    choices: { 0: 'learn', 1: 'challenge' },
  });
  assert.equal(returning.status(0), 'complete');
  assert.equal(returning.status(2), 'open');
  assert.equal(returning.status(3), 'locked');
  assert.equal(returning.completed, 2);
});

test('completed legacy choices preserve replay rules while an absent choice keeps the original rejection', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  const name = 'legacy_choice';
  await accounts.login(name, 'isolated-legacy-choice-password', true);
  const fixture = await accounts.get(name);
  fixture.progress.chapter = 1;
  fixture.progress.cleared = [0];
  fixture.progress.choices[0] = 'earlier_approach';
  fixture.progress.xp = 300;
  fixture.hc = 150;
  await accounts.save(fixture);

  const profile = await accounts.profile(name);
  const selected = profile.progress.choices[0];
  const presentation = storyMatchApproach(CHAPTERS[0], selected, true);
  assert.ok(presentation);
  assert.equal(presentation.legacy, true);
  assert.equal(presentation.id, null, 'do not turn an older decision into learn or challenge');
  assert.equal(presentation.playerLine, null);
  assert.equal(presentation.response, null, 'do not invent dialogue for an unknown decision');
  assert.equal(presentation.makeItTakeIt, false);
  assert.equal(storyMatchApproach(CHAPTERS[0], selected, false), null);
  const plan = planSolo(profile, 'story', 0);
  assert.ok(plan.create);
  assert.equal(plan.create().game.makeItTakeIt, false);
  await assert.rejects(() => accounts.chooseStory(name, 0, 'learn'), /decisions are final/);
  const replay = await accounts.finishSolo(
    'legacy-choice-replay',
    name,
    'story',
    0,
    '11–7',
    true,
    {},
    'A',
  );
  assert.equal(replay.first, false);
  assert.equal(replay.xp, 0);
  assert.equal(replay.coins, 0);
  assert.equal(replay.profile.progress.xp, 300);
  assert.equal(replay.profile.hc, 150);
  assert.equal(replay.profile.progress.choices[0], 'earlier_approach');
  const after = storyAftermath(CHAPTERS[0], selected, true);
  assert.notEqual(after.text, CHAPTERS[0].approaches.learn.epilogue);
  assert.notEqual(after.text, CHAPTERS[0].approaches.challenge.epilogue);
  assert.match(after.note, /earlier save/);

  const missing = await accounts.get(name);
  delete missing.progress.choices[0];
  await accounts.save(missing);
  const withoutChoice = await accounts.profile(name);
  assert.match(planSolo(withoutChoice, 'story', 0).error || '', /story choice/);
  assert.equal(storyMatchApproach(CHAPTERS[0], undefined, true), null);
  assert.equal(storyMatchApproach(CHAPTERS[0], '', true), null);
  assert.deepEqual(withoutChoice.progress.cleared, [0]);
  assert.equal(withoutChoice.progress.xp, 300);
  assert.equal(withoutChoice.hc, 150);
});

test('closing a confirmation during a saved choice prevents a late match launch', async () => {
  let active = true;
  let launched = 0;
  /** @type {(value: boolean) => void} */
  let finish = () => {};
  /** @type {Promise<boolean>} */
  const response = new Promise((resolve) => {
    finish = resolve;
  });
  /** @type {boolean[]} */
  const busy = [];
  /** @type {string[]} */
  const errors = [];
  const submit = createStorySubmission({
    isActive: () => active,
    save: () => response,
    launch: async () => {
      launched++;
    },
    setBusy: (value) => busy.push(value),
    showError: (message) => errors.push(message),
  });
  const pending = submit('learn');
  active = false;
  finish(true);
  assert.equal(await pending, false);
  assert.equal(launched, 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(busy, [true], 'removed controls are not re-enabled by a stale response');
});

test('rapid approach confirmations write only once and a failed request can be retried', async () => {
  /** @type {(value: boolean) => void} */
  let finish = () => {};
  /** @type {Promise<boolean>} */
  const response = new Promise((resolve) => {
    finish = resolve;
  });
  /** @type {string[]} */
  const saved = [];
  /** @type {boolean[]} */
  const busy = [];
  let launched = 0;
  let first = true;
  const submit = createStorySubmission({
    isActive: () => true,
    save: (choice) => {
      saved.push(choice);
      if (first) {
        first = false;
        return response;
      }
      return Promise.resolve(true);
    },
    launch: async () => {
      launched++;
    },
    setBusy: (value) => busy.push(value),
    showError: () => assert.fail('Unexpected error'),
  });
  const pending = submit('learn');
  assert.equal(await submit('challenge'), false);
  finish(false);
  assert.equal(await pending, false);
  assert.equal(launched, 0);
  assert.deepEqual(saved, ['learn']);
  assert.equal(await submit('challenge'), true);
  assert.equal(launched, 1);
  assert.deepEqual(saved, ['learn', 'challenge']);
  assert.deepEqual(busy, [true, false, true, false]);
});

test('a late story error cannot appear over a different screen', async () => {
  let active = true;
  /** @type {(reason: Error) => void} */
  let fail = () => {};
  /** @type {Promise<boolean>} */
  const response = new Promise((_, reject) => {
    fail = reject;
  });
  const submit = createStorySubmission({
    isActive: () => active,
    save: () => response,
    launch: async () => assert.fail('Failed choice must not launch'),
    setBusy: () => {},
    showError: () => assert.fail('Stale error must not replace the current screen'),
  });
  const pending = submit('learn');
  active = false;
  fail(new Error('Connection interrupted'));
  assert.equal(await pending, false);
});

test('every saved approach has its own response and victory epilogue, while a loss stays a loss', () => {
  for (const chapter of CHAPTERS) {
    const patient = savedStoryApproach(chapter, 'learn');
    const challenge = savedStoryApproach(chapter, 'challenge');
    assert.ok(patient && challenge);
    assert.notEqual(patient.response.text, challenge.response.text);
    assert.notEqual(patient.epilogue, challenge.epilogue);
    const lost = storyAftermath(chapter, 'challenge', false);
    assert.notEqual(lost.text, challenge.epilogue);
    assert.equal(lost.note, chapter.loss.tip);
    assert.equal(savedStoryApproach(chapter, '__proto__'), null);
  }
  const html = storyDialogue({
    speaker: '<b>Player</b>',
    role: '"captain"',
    text: '<img src=x onerror=alert(1)>',
  });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
});

test('catalog rejects missing dialogue and mismatched saved approach IDs', () => {
  const emptyDialogue = structuredClone(CHAPTERS);
  emptyDialogue[0].dialogue = [];
  assert.throws(() => validateContent({ chapters: emptyDialogue }), /invalid story dialogue/);
  const missingChoice = structuredClone(CHAPTERS);
  delete missingChoice[1].approaches.challenge;
  assert.throws(() => validateContent({ chapters: missingChoice }), /saved choice IDs/);
  const emptyScouting = structuredClone(CHAPTERS);
  emptyScouting[2].scout.plan = '';
  assert.throws(() => validateContent({ chapters: emptyScouting }), /incomplete story briefing/);
});

test('every film board has one tactical solution and callbacks respect the previous save', async () => {
  const { filmRoom, filmReply, callbackLine } =
    await import('../public/client/screens/story-presentation.js');
  for (const [i, chapter] of CHAPTERS.entries()) {
    assert.equal(filmRoom(i).match(/data-read=/g)?.length, 2);
    assert.notEqual(filmReply(i, 0).good, filmReply(i, 1).good);
    assert.equal(callbackLine(i, {}), '');
    if (i + 1 < CHAPTERS.length) {
      const saved = { cleared: [i], choices: { [i]: 'learn' } };
      assert.ok(callbackLine(i + 1, saved).includes(chapter.place));
      assert.equal(callbackLine(i + 1, { cleared: [i], choices: { [i]: 'legacy' } }), '');
    }
  }
});
