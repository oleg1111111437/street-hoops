import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Accounts } from '../accounts.mjs';
import { freshProgress } from '../public/progress.js';
const monday = new Date('2026-03-16T12:00:00Z');
const names = ['alice', 'bob', 'claire', 'david'];
/** @param {import('node:test').TestContext} t */
async function fixture(t, profiles = names.map(() => ({}))) {
  t.mock.timers.enable({ apis: ['Date'], now: monday });
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => await accounts.close());
  const insert = accounts.db.prepare(
    'INSERT INTO players (name,salt,password,data) VALUES(?,?,?,?)',
  );
  for (const [index, overrides] of profiles.entries()) {
    const name = names[index];
    const profile = {
      name,
      season: '2026-03',
      seasonHistory: [],
      rp: 0,
      hc: 0,
      wins: 0,
      losses: 0,
      streak: 0,
      peak: 0,
      rewardPeak: 0,
      inventory: [],
      equipped: {},
      history: [],
      purchases: [],
      daily: {},
      weekly: {},
      ...overrides,
    };
    insert.run(name, 'fixture', 'fixture', JSON.stringify(profile));
  }
  return accounts;
}
/** @param {{ delta: number, coins: number, eligible: boolean }[]} entries */
function rewards(entries) {
  return entries.map(({ delta, coins, eligible }) => [delta, coins, eligible]);
}
for (const mode of [1, 2]) {
  /**
   * @param {Accounts} accounts
   * @param {string} id
   * @param {{ forfeit?: boolean, active?: boolean[], leavers?: number[] }} [options]
   */
  const match = async (accounts, id, options) =>
    mode === 1
      ? await accounts.settle(id, names.slice(0, 2), 0, [21, 12], options)
      : await accounts.settleTeam(id, names, 0, [21, 12], options);
  test(`ranked ${mode}v${mode}: base rewards, daily/weekly, streaks and repeat cap`, async (t) => {
    const accounts = await fixture(t);
    const outcomes = [
      { day: 0, coins: 100, delta: 32, bonuses: [] },
      {
        day: 0,
        coins: mode === 1 ? 300 : 100,
        delta: 29,
        bonuses: mode === 1 ? ['Daily: 2 wins'] : [],
      },
      { day: 0, coins: 250, delta: 26, bonuses: ['Win streak'] },
      { day: 0, coins: 0, delta: 0, bonuses: [] },
      { day: 1, coins: 600, delta: 24, bonuses: ['Promotion'] },
      {
        day: 1,
        coins: mode === 1 ? 600 : 400,
        delta: 22,
        bonuses: mode === 1 ? ['Win streak', 'Daily: 2 wins'] : ['Win streak'],
      },
      { day: 1, coins: 100, delta: 13, bonuses: [] },
      { day: 2, coins: 100, delta: 12, bonuses: [] },
      {
        day: 2,
        coins: mode === 1 ? 300 : 100,
        delta: 11,
        bonuses: mode === 1 ? ['Daily: 2 wins'] : [],
      },
      { day: 2, coins: 100, delta: 11, bonuses: [] },
      {
        day: 3,
        coins: mode === 1 ? 850 : 100,
        delta: 10,
        bonuses: mode === 1 ? ['Weekly: 10 wins'] : [],
      },
      { day: 7, coins: 600, delta: 10, bonuses: ['Promotion'] },
    ];
    let wins = 0;
    let hc = 0;
    for (const [index, outcome] of outcomes.entries()) {
      t.mock.timers.setTime(monday.getTime() + outcome.day * 86400000);
      const entries = await match(accounts, `match-${index}`);
      const eligible = outcome.coins > 0;
      hc += outcome.coins;
      wins += Number(eligible);
      assert.equal(entries.length, mode * 2);
      for (const [player, entry] of entries.entries()) {
        assert.equal(entry.eligible, eligible);
        assert.equal(
          entry.coins,
          player % 2 === 0 ? outcome.coins : eligible ? 25 : 0,
          `match ${index}, player ${player}`,
        );
        assert.equal(entry.profile.progress.xp, wins * (player % 2 === 0 ? 120 : 60));
      }
      assert.equal(entries[0].delta, outcome.delta);
      assert.deepEqual(entries[0].bonuses, outcome.bonuses);
      assert.deepEqual(await match(accounts, `match-${index}`), entries);
    }
    const profile = await accounts.profile('alice');
    assert.equal(profile.hc, hc);
    assert.equal(profile[mode === 1 ? 'wins' : 'rp'], mode === 1 ? wins : 0);
    assert.equal(profile.team.wins, mode === 2 ? wins : 0);
    assert.deepEqual(
      profile.daily,
      mode === 1 ? { date: '2026-03-23', wins: 1, claimed: false } : {},
    );
    assert.deepEqual(
      profile.weekly,
      mode === 1 ? { date: '2026-03-23', wins: 1, claimed: false } : {},
    );
  });
  test(`ranked ${mode}v${mode}: forfeit and inactivity preserve the current mode-specific rating rules`, async (t) => {
    const team = {
      rp: 180,
      wins: 3,
      losses: 2,
      streak: 2,
      peak: 180,
      rewardPeak: 180,
      history: [],
      seasonHistory: [],
    };
    const accounts = await fixture(
      t,
      names.map(() => ({
        rp: 180,
        wins: 3,
        losses: 2,
        streak: 2,
        peak: 180,
        rewardPeak: 180,
        team,
      })),
    );
    const forfeit = await match(accounts, 'forfeit', { forfeit: true, leavers: [1] });
    assert.deepEqual(
      rewards(forfeit),
      mode === 1
        ? [
            [20, 0, false],
            [-20, 0, false],
          ]
        : [
            [0, 0, false],
            [-20, 0, false],
            [0, 0, false],
            [0, 0, false],
          ],
    );
    const inactive = await match(accounts, 'inactive', { active: [true, false, true, true] });
    assert.deepEqual(
      rewards(inactive),
      mode === 1
        ? [
            [0, 0, false],
            [-18, 0, false],
          ]
        : names.map(() => [0, 0, false]),
    );
    assert.ok([...forfeit, ...inactive].every(({ profile }) => profile.progress.xp === 0));
  });
}
test('legacy profile initializes shared progress and team rating; UTC rollover preserves account economy', async (t) => {
  const accounts = await fixture(t, [
    {
      season: '2026-02',
      rp: 900,
      peak: 1200,
      hc: 5000,
      inventory: ['retro'],
      equipped: { skin: 'retro' },
      wins: 7,
      losses: 1,
    },
    {
      season: '2026-02',
      rp: 900,
      peak: 1199,
      team: {
        rp: 1600,
        peak: 1800,
        wins: 9,
        losses: 3,
        streak: 3,
        rewardPeak: 1800,
        history: [],
        seasonHistory: [],
      },
    },
  ]);
  t.mock.timers.setTime(Date.parse('2026-02-28T23:59:59.999Z'));
  const current = await accounts.profile('alice');
  assert.deepEqual(current.progress, freshProgress());
  assert.equal(current.team.rp, 0);
  assert.equal(current.ovr, 60);
  assert.deepEqual(current.inventory, ['retro']);
  t.mock.timers.setTime(Date.parse('2026-03-01T00:00:00.000Z'));
  const rolled = await accounts.profile('alice');
  assert.equal(rolled.rp, 540);
  assert.equal(rolled.hc, 5000);
  assert.deepEqual(rolled.inventory, ['retro', 'legend']);
  assert.deepEqual(rolled.equipped, { skin: 'retro' });
  assert.deepEqual(rolled.seasonHistory, [
    { season: '2026-02', rp: 900, peak: 1200, division: 'Diamond III', wins: 7, losses: 1 },
  ]);
  assert.deepEqual(await accounts.profile('alice'), rolled);
  const below = await accounts.profile('bob');
  assert.deepEqual(below.inventory, []);
  assert.equal(below.team.rp, 960);
  assert.deepEqual(below.team.seasonHistory, [
    { season: '2026-02', rp: 1600, peak: 1800, wins: 9, losses: 3 },
  ]);
});
test('server catalog charges once at the solo RP gate and keeps equipment visual', async (t) => {
  const accounts = await fixture(t, [{ rp: 1699, hc: 50000 }]);
  await assert.rejects(async () => await accounts.purchase('alice', 'legend'), /Rank requirement/);
  const player = await accounts.get('alice');
  player.rp = 1700;
  await accounts.save(player);
  const legend = await accounts.purchase('alice', 'legend');
  assert.equal(legend.hc, 50000);
  assert.equal(legend.equipped.ball, 'legend');
  const bought = await accounts.purchase('alice', 'retro');
  assert.equal(bought.equipped.ball, 'legend');
  assert.equal(bought.purchases[0].price, 750);
  assert.equal(bought.hc, 49250);
  assert.deepEqual(bought.progress, freshProgress());
  assert.deepEqual(await accounts.purchase('alice', 'retro'), bought);
});
