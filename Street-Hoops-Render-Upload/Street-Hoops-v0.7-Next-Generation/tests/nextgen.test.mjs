import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, blankInput, aiInput } from '../public/simulation.js';
import { Accounts } from '../accounts.mjs';
import {
  freshProgress,
  earn,
  upgradeBuild,
  ovr,
  buildModifiers,
  BUILD_BUDGET,
  spent,
} from '../public/progress.js';
const B = blankInput;
test('four athletes share a team score; normal pass reaches moving teammate without resetting clock; pass assist is credited', () => {
  let s = createGame({ teamSize: 2, seed: 1 });
  s.players[0].x = 0;
  s.players[0].z = 1.3;
  s.players[2].x = -3;
  s.players[2].z = 1.3;
  s.players[1].x = 5;
  s.players[1].z = -3;
  s.players[3].x = 5;
  s.players[3].z = -5;
  step(s);
  s.clock = 10;
  step(s, [{ ...B(), pass: 'normal' }, B(), B(), B()]);
  assert.equal(s.ball.owner, -1);
  assert.equal(s.players[0].stats.passes, 1);
  for (let i = 0; i < 100 && s.ball.owner < 0; i++) step(s);
  assert.equal(s.ball.owner, 2);
  assert.ok(s.clock < 10);
  for (let i = 0; i < 35; i++) step(s, [B(), B(), { ...B(), shoot: true }, B()]);
  step(s);
  for (let i = 0; i < 150; i++) step(s);
  assert.ok(s.score[0] > 0);
  assert.equal(s.score[1], 0);
  assert.equal(s.players[0].stats.assists, 1);
  assert.equal(s.players[2].stats.made, 1);
});
test('team scoring and alternate possession after basket; 2v2 AI match yields valid team winner', () => {
  let s = createGame({
    teamSize: 2,
    makeItTakeIt: false,
    target: 11,
    seed: 123,
    types: ['balanced', 'shooter', 'playmaker', 'defender'],
  });
  for (let i = 0; i < 60 * 600 && s.phase !== 'over'; i++)
    step(
      s,
      s.players.map((p) => aiInput(s, p.id, 'hard')),
    );
  assert.equal(s.phase, 'over');
  assert.ok(s.score[s.winner] >= 11);
  assert.ok(s.score[s.winner] - s.score[1 - s.winner] >= 2);
  assert.equal(s.players.length, 4);
  assert.ok(s.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z)));
});
test('ranked attribute modifiers are effective but bounded; build budget cannot be exceeded', () => {
  let p = freshProgress(),
    baseline = buildModifiers(p, true);
  earn(p, 100000);
  for (let k of Object.keys(p.attributes)) for (let i = 0; i < 50; i++) upgradeBuild(p, k);
  assert.equal(spent(p), BUILD_BUDGET);
  assert.equal(ovr(p), 99);
  assert.equal(p.points, 0);
  let q = buildModifiers(p, true);
  assert.ok(q.speed > baseline.speed);
  assert.ok(q.speed <= 1.0975 + 1e-10);
  assert.ok(Object.values(q).every((v) => v >= 1 && v <= 1.0975 + 1e-10));
});
test('separate team Elo, shared HC and XP, duplicate results, no rewards for idle or forfeit; only leaver penalized', async () => {
  let a = new Accounts(':memory:'),
    n = ['team_aa', 'team_bb', 'team_cc', 'team_dd'];
  for (let name of n) await a.login(name, 'long-passphrase', true);
  let r = await a.settleTeam('team-one', n, 0, [11, 6]);
  assert.deepEqual(
    r.map((x) => x.coins),
    [100, 25, 100, 25],
  );
  assert.deepEqual(
    r.map((x) => x.win),
    [true, false, true, false],
  );
  assert.equal(r[0].profile.rp, 0);
  assert.equal(r[0].profile.team.rp, 32);
  assert.equal(r[0].profile.progress.xp, 120);
  await assert.rejects(
    async () => await a.settleTeam('team-one', n, 0, [11, 0]),
    /Conflicting result ID/,
  );
  assert.deepEqual(await a.settleTeam('team-one', n, 0, [11, 6]), r);
  let idle = await a.settleTeam('idle', n, 0, [11, 0], { active: [true, true, true, false] });
  assert.ok(idle.every((x) => x.coins === 0));
  let leave = await a.settleTeam('leave', n, 1, [4, 3], { forfeit: true, leavers: [0] });
  assert.equal(leave[2].delta, 0);
  assert.equal(leave[0].delta, -32);
  assert.ok(leave.every((x) => x.coins === 0));
  assert.equal((await a.leaders(2))[0].rp, 32);
  await a.close();
});
test('server-earned story and drill progress is transactional, bounded and replay-safe', async () => {
  let a = new Accounts(':memory:'),
    name = 'story_player';
  await a.login(name, 'long-passphrase', true);
  await assert.rejects(async () => await a.chooseStory(name, 1, 'learn'));
  await assert.rejects(async () => await a.upgradePlayer(name, 'speed'));
  await a.chooseStory(name, 0, 'learn');
  let result = await a.finishSolo(
    'story-0',
    name,
    'story',
    0,
    '11–5',
    true,
    { shots: 5, made: 4 },
    'A',
  );
  assert.equal(result.profile.progress.chapter, 1);
  assert.equal(result.profile.progress.xp, 300);
  assert.equal(result.profile.hc, 150);
  assert.equal((await a.finishSolo('story-replay', name, 'story', 0, '11–5', true, {}, 'A')).xp, 0);
  let training = await a.finishSolo(
    'drill-1',
    name,
    'training',
    'three',
    '5/5',
    true,
    { shots: 5, made: 5 },
    'S',
  );
  assert.equal(training.xp, 160);
  assert.deepEqual(
    await a.finishSolo(
      'drill-1',
      name,
      'training',
      'three',
      '5/5',
      true,
      { made: 5, shots: 5 },
      'S',
    ),
    training,
  );
  assert.equal((await a.upgradePlayer(name, 'speed')).progress.attributes.speed, 61);
  for (let i = 0; i < 8; i++)
    await a.finishSolo('drill-' + (i + 2), name, 'training', 'three', '5/5', true, {}, 'S');
  assert.equal((await a.profile(name)).progress.trainingXP, 600);
  assert.equal((await a.profile(name)).progress.xp, 900);
  await a.close();
});
