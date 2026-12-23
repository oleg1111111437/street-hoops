import test from 'node:test';
import assert from 'node:assert/strict';
import { sculptAthlete } from '../public/graphics/athlete-sculpt.js';
import { getAthleteResource } from '../public/graphics/athlete-resource.js';
import { createRematchAds } from '../public/client/crazygames-ads.js';

test('both athlete LODs change shape without altering the source, weights or UVs', () => {
  const r = getAthleteResource();
  for (const batches of [r.batches, r.lowBatches]) {
    const changed = new Set();
    for (const b of batches) {
      const before = b.vertices.slice(),
        after = sculptAthlete(b, r);
      assert.deepEqual(b.vertices, before);
      assert.equal(after.length, before.length);
      assert.ok(after.every(Number.isFinite));
      for (let i = 0; i < after.length; i++) {
        if (after[i] === before[i]) continue;
        assert.ok(i % 16 < 3 && Math.abs(after[i] - before[i]) < 0.05);
        changed.add(r.materials[b.material].name);
      }
    }
    for (const name of ['Skin', 'Basketball jersey', 'Buzz cut'])
      assert.ok(changed.has(name), name);
  }
});
test('rematch waits for ad, mutes on start, resumes once and respects cooldown', () => {
  let calls = 0,
    games = 0;
  /** @type {boolean[][]} */
  const states = [];
  /** @type {import('../public/client/crazygames-ads.js').Events[]} */
  const recorded = [];
  const ads = createRematchAds(
    () => ({
      requestAd(kind, e) {
        assert.equal(kind, 'midgame');
        calls++;
        recorded.push(e);
      },
    }),
    (b, m) => states.push([b, m]),
  );
  const start = () => games++;
  ads.request(start);
  ads.request(start);
  assert.ok(ads.blocked && !ads.playing);
  const [events] = recorded;
  events.adStarted();
  events.adStarted();
  assert.equal(games, 0);
  assert.ok(ads.playing);
  events.adFinished();
  events.adError();
  events.adStarted();
  assert.equal(games, 1);
  assert.deepEqual(states, [
    [true, false],
    [true, true],
    [false, false],
  ]);
  ads.request(start);
  assert.equal(calls, 1);
  assert.equal(games, 2);
});
test('missing, blocked, failed and silent SDK cannot strand a rematch', async () => {
  for (const sdk of [
    undefined,
    {
      requestAd() {
        throw Error();
      },
    },
    {
      requestAd() {
        return Promise.reject(Error());
      },
    },
    { requestAd() {} },
    {
      /** @param {string} k @param {import('../public/client/crazygames-ads.js').Events} e */
      requestAd(k, e) {
        e.adStarted();
        e.adError();
      },
    },
  ]) {
    let games = 0;
    const ads = createRematchAds(
      () => sdk,
      () => {},
      5,
    );
    ads.request(() => games++);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(games, 1);
    assert.ok(!ads.blocked && !ads.playing);
  }
});
