import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCareer,
  overall,
  requirements,
  advanceStage,
  recordMatch,
  recordDrill,
  upgrade,
  validateSave,
  modifiers,
  purchase,
  talk,
  acceptContract,
  STAGES,
  DRILLS,
  CONES,
  startDrill,
  tickDrill,
} from '../public/career.js';
import { createGame, step, blankInput, aiInput } from '../public/simulation.js';
const B = blankInput;
const result = (won = true, stats = {}) => ({
  phase: 'over',
  winner: won ? 0 : 1,
  score: won ? [11, 5] : [5, 11],
  players: [
    {
      stats: {
        shots: 6,
        made: 4,
        threes: 1,
        steals: 2,
        blocks: 0,
        rebounds: 2,
        turnovers: 1,
        contested: 1,
        ...stats,
      },
    },
  ],
});
test('new career begins at 60; promotion requires earned wins, trust and rating; incomplete match rejected', () => {
  let c = createCareer({ name: 'Test' });
  assert.equal(overall(c), 60);
  assert.equal(c.money, 0);
  assert.equal(advanceStage(c), false);
  assert.throws(() => recordMatch(c, createGame()));
  recordMatch(c, result());
  assert.equal(c.wins, 1);
  assert.ok(c.points > 0);
  assert.ok(Object.values(requirements(c)).every(Boolean));
  assert.ok(advanceStage(c));
  assert.equal(c.stage, 1);
  assert.equal(c.stageWins, 0);
  assert.equal(advanceStage(c), false);
});
test('a lost match and abandoned match cannot produce wins or unlock a stage', () => {
  let c = createCareer();
  recordMatch(
    c,
    result(false, { shots: 9, made: 1, steals: 0, blocks: 0, rebounds: 0, turnovers: 5 }),
  );
  assert.equal(c.losses, 1);
  assert.ok(c.trust < 50);
  let money = c.money,
    points = c.points;
  recordMatch(c, createGame(), { forfeit: true });
  assert.equal(c.losses, 2);
  assert.equal(c.money, money);
  assert.equal(c.points, points);
  assert.equal(advanceStage(c), false);
});
test('coaching decisions react to real defense and shot stats; no dialogue farming', () => {
  let a = createCareer(),
    b = createCareer();
  assert.ok(talk(a, 'defense'));
  assert.equal(talk(a, 'shooting'), false);
  assert.equal(a.trust, 50);
  talk(b, 'defense');
  recordMatch(a, result(true, { steals: 3, rebounds: 1 }));
  recordMatch(b, result(true, { steals: 0, rebounds: 0 }));
  assert.ok(a.trust > b.trust);
  assert.equal(a.commitment, '');
  assert.ok(talk(a, 'training'));
  let trust = a.trust;
  recordDrill(a, 'three', true, '3/5');
  assert.equal(a.trust, Math.min(100, trust + 8));
  assert.equal(a.commitment, '');
});
test('career upgrade spends earned points and clamps at 99; attributes affect simulation speed', () => {
  let c = createCareer();
  recordDrill(c, 'three', true, '5/5');
  assert.ok(upgrade(c, 'speed', 5));
  assert.equal(c.attributes.speed, 65);
  assert.ok(!upgrade(c, 'unknown', 1));
  let a = createCareer(),
    s1 = createGame({ practice: true, careerModifiers: modifiers(a) });
  a.attributes.speed = 99;
  a.attributes.acceleration = 99;
  a.attributes.agility = 99;
  let s2 = createGame({ practice: true, careerModifiers: modifiers(a) });
  for (let n = 0; n < 45; n++) {
    step(s1, [{ ...B(), z: -1, sprint: true }, B()]);
    step(s2, [{ ...B(), z: -1, sprint: true }, B()]);
  }
  assert.ok(s2.players[0].z < s1.players[0].z - 0.3);
  let standard = createGame();
  assert.equal(standard.players[0].career, undefined);
});
test('all 10 career stages have real rules, contracts and final champion unlock', () => {
  let c = createCareer();
  for (let i = 0; i < STAGES.length; i++) {
    assert.equal(c.stage, i);
    for (let k of Object.keys(c.attributes)) c.attributes[k] = 99;
    c.trust = 100;
    for (let j = 0; j < STAGES[i].wins; j++) recordMatch(c, result());
    assert.ok(advanceStage(c));
    if (c.pendingOffer) {
      let m = c.money;
      assert.ok(acceptContract(c));
      assert.ok(c.money > m);
      assert.equal(acceptContract(c), false);
    }
  }
  assert.ok(c.champion);
  assert.equal(advanceStage(c), false);
  assert.ok(c.history.some((h) => h.kind === 'contract'));
});
test('shop purchase uses fictional earned credits and does not charge to re-equip', () => {
  let c = createCareer();
  assert.equal(purchase(c, 'ember'), false);
  c.money = 200;
  assert.ok(purchase(c, 'ember'));
  assert.equal(c.money, 20);
  assert.ok(purchase(c, 'ember'));
  assert.equal(c.money, 20);
  assert.equal(c.equipped.shoe, 'ember');
});
test('save round-trip retains profile, ratings, contract, coach, inventory, stats; invalid data sanitized', () => {
  let c = createCareer({ name: '<test>', characterId: 'model-a' });
  c.money = 1000;
  purchase(c, 'ocean');
  recordMatch(c, result());
  talk(c, 'shooting');
  upgrade(c, 'speed', 5);
  let d = validateSave(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(d, c);
  let bad = JSON.parse(JSON.stringify(c));
  bad.stage = 100;
  bad.attributes.speed = 999;
  bad.money = -5;
  bad.inventory = ['ocean', 'not-real'];
  bad.trust = -90;
  let v = validateSave(bad);
  assert.equal(v.stage, 9);
  assert.equal(v.attributes.speed, 99);
  assert.equal(v.money, 0);
  assert.deepEqual(v.inventory, ['ocean']);
  assert.equal(v.trust, 0);
  assert.throws(() => validateSave({ version: 2 }));
});
function simulateDrill(id) {
  let d = DRILLS[id],
    r = startDrill(id),
    s = createGame({
      practice: true,
      practiceSpot: d.spot,
      seed: 1,
      careerModifiers: modifiers(createCareer()),
    });
  let tick = (i) => {
    step(s, [i, B()]);
    tickDrill(r, s);
  };
  for (let k = 0; k < 5 && !r.done; k++) {
    for (let j = 0; j < 35; j++) tick({ ...B(), shoot: true });
    tick(B());
    for (let n = 0; n < 320 && !r.done; n++) {
      tick(B());
      if (s.phase === 'play' && s.ball.owner === 0) break;
    }
  }
  return { r, s };
}
test('all four shooting drills award only valid physical baskets at their specified zone', () => {
  for (let id of ['three', 'mid', 'free', 'finish']) {
    let { r, s } = simulateDrill(id);
    assert.ok(r.done, id);
    assert.ok(r.passed, id + ': ' + r.summary);
    assert.equal(r.attempts, 5, id);
    assert.equal(s.players[0].stats.shots, 5, id);
    assert.equal(r.made, 5, id);
  }
});
test('wrong shooting zone does not count; abandoned drills do not grant XP', () => {
  let r = startDrill('mid'),
    s = createGame({ practice: true, seed: 3 });
  for (let i = 0; i < 35; i++) {
    step(s, [{ ...B(), shoot: true }, B()]);
    tickDrill(r, s);
  }
  step(s);
  tickDrill(r, s);
  for (let i = 0; i < 140; i++) {
    step(s);
    tickDrill(r, s);
  }
  assert.equal(s.score[0], 3);
  assert.equal(r.made, 0);
  let c = createCareer();
  recordDrill(c, 'three', false, 'abandoned', true);
  assert.equal(c.xp, 0);
  assert.equal(c.trust, 46);
});
test('dribble gauntlet tracks actual distinct skills and buffered combos', () => {
  let s = createGame({ practice: true }),
    r = startDrill('handles');
  for (let move of ['cross', 'legs', 'behind', 'spin', 'hesitate', 'shamgod']) {
    step(s, [{ ...B(), move }, B()]);
    tickDrill(r, s);
    for (let j = 0; j < 40 && !r.done; j++) {
      step(s);
      tickDrill(r, s);
    }
    if (r.done) break;
  }
  assert.ok(r.done && r.passed, JSON.stringify(r));
});
test('agility course requires reaching all actual checkpoints in order', () => {
  let s = createGame({ practice: true }),
    r = startDrill('agility');
  for (let t = 0; t < 1800 && !r.done; t++) {
    let p = s.players[0],
      dest = CONES[r.cone],
      dx = dest[0] - p.x,
      dz = dest[1] - p.z,
      l = Math.hypot(dx, dz) || 1;
    step(s, [{ ...B(), x: dx / l, z: dz / l, sprint: true }, B()]);
    tickDrill(r, s);
  }
  assert.ok(r.done && r.passed, JSON.stringify(r));
});
test('a complete real AI match records a career outcome and lifetime stats', () => {
  let c = createCareer();
  let s = createGame({
    careerModifiers: modifiers(c),
    types: ['balanced', 'playmaker'],
    makeItTakeIt: false,
    seed: 44,
  });
  for (let t = 0; t < 90000 && s.phase !== 'over'; t++)
    step(s, [aiInput(s, 0, 'hard'), aiInput(s, 1, 'easy')]);
  assert.equal(s.phase, 'over');
  recordMatch(c, s);
  assert.equal(c.wins + c.losses, 1);
  assert.equal(c.stats.shots, s.players[0].stats.shots);
  assert.ok(c.points > 0);
});
test('shot gather starts the jump before release and launches from the held ball', () => {
  for (let z of [3.1, -4.85]) {
    let s = createGame({ practice: true, seed: 1 });
    s.players[0].z = z;
    for (let i = 0; i < 35; i++) step(s, [{ ...B(), shoot: true }, B()]);
    let p = s.players[0],
      before = { ...s.ball };
    assert.ok(p.gatherLift > 0);
    step(s);
    assert.equal(s.ball.owner, -1);
    assert.ok(Math.hypot(s.ball.x - before.x, s.ball.z - before.z) < 0.22);
    assert.ok(Math.abs(s.ball.y - before.y) < 0.22);
    assert.ok(p.jump > 0);
    for (let t = 0; t < 150; t++) step(s);
    assert.ok(s.score[0] > 0);
  }
});
test('legacy custom model id removed without losing stats, condition drops and recovery restores it without rewards', async () => {
  let { recover } = await import('../public/career.js'),
    c = createCareer();
  recordDrill(c, 'three', true, '5/5');
  assert.equal(c.condition, 91);
  let stamina = modifiers(c).stamina,
    xp = c.xp,
    money = c.money,
    day = c.day;
  assert.ok(recover(c));
  assert.equal(c.condition, 100);
  assert.ok(modifiers(c).stamina > stamina);
  assert.equal(c.day, day + 1);
  assert.equal(c.xp, xp);
  assert.equal(c.money, money);
  assert.equal(recover(c), false);
  let raw = JSON.parse(JSON.stringify(c));
  raw.profile.characterId = 'old-custom';
  delete raw.condition;
  let migrated = validateSave(raw);
  assert.equal(migrated.profile.characterId, '');
  assert.equal(migrated.condition, 100);
  assert.equal(migrated.drillWins, c.drillWins);
});
