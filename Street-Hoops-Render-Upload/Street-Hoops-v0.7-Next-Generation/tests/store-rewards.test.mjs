import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../accounts.mjs';
import { issueVideo, validVideo } from '../server/accounts/store-rewards.mjs';
import { createRematchAds, portalAds } from '../public/client/crazygames-ads.js';
import { readServerConfig } from '../server/config.mjs';
import { ITEMS } from '../public/competitive.js';

test('daily and video claims are independent, atomic and limited per profile', async (t) => {
  const db = new Accounts(':memory:');
  t.after(() => db.close());
  const name = 'locker_player';
  const { token, profile } = await db.login(name, 'local-only-concurrency-password', true);
  const { today } = await db.rewards(name, true);
  const ticket = issueVideo(token);
  await assert.rejects(db.claimBonus(name, '2000-01-01'));
  await assert.rejects(db.claimBonus(name, today, token, {}));
  await assert.rejects(db.claimBonus(name, today, 'another-session', ticket));
  await Promise.all(
    Array.from({ length: 4 }, () =>
      Promise.all([db.claimBonus(name, today), db.claimBonus(name, today, token, ticket)]),
    ),
  );
  const p = await db.profile(name);
  assert.equal(p.hc, profile.hc + 150);
  assert.equal(p.storeBonus, undefined);
  for (const key of ['daily', 'progress', 'team', 'rp']) assert.deepEqual(p[key], profile[key]);
  assert.equal((await db.rewards(name, false)).videoHC, 0);
  assert.equal((await db.rewards(name, true)).watched, true);
  const item = ITEMS.find((i) => !i.rank && i.price >= 250 && i.price <= 300);
  assert.ok(item);
  await assert.rejects(db.purchase(name, item.id));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86400000 });
  const next = await db.rewards(name, true);
  assert.equal(next.claimed, false);
  assert.equal(next.watched, false);
  assert.equal(validVideo(token, ticket), false);
  await db.claimBonus(name, next.today);
  await db.claimBonus(name, next.today, token, issueVideo(token));
  const bought = await db.purchase(name, item.id);
  assert.equal(bought.hc, profile.hc + 300 - item.price);
  assert.ok(bought.inventory.includes(item.id));
  assert.equal((await db.purchase(name, item.id)).hc, bought.hc);
});
test('rewards are opt-in and permits expire within the same day', (t) => {
  assert.equal(readServerConfig({}).storeRewards, false);
  assert.deepEqual(readServerConfig({ REWARDED_AD_PROVIDERS: 'web,*' }).rewardedProviders, []);
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 1, 1, 12) });
  const ticket = issueVideo('one');
  assert.equal(validVideo('one', ticket), true);
  t.mock.timers.tick(300001);
  assert.equal(validVideo('one', ticket), false);
});
test('Playgama needs rewarded even when close arrives first and always removes the listener', async () => {
  for (const states of [['opened', 'rewarded'], ['closed', 'rewarded'], ['failed'], ['closed']]) {
    let removed = false;
    const host = {
      streetBridgeReady: true,
      bridge: {
        EVENT_NAME: { REWARDED_STATE_CHANGED: 'video' },
        advertisement: {
          isRewardedSupported: true,
          /** @param {string} _ @param {(state:string)=>void} fn */
          on(_, fn) {
            for (const state of states) queueMicrotask(() => fn(state));
          },
          off() {
            removed = true;
          },
          showRewarded() {},
        },
      },
    };
    const ads = createRematchAds(
      () => portalAds('playgama', host),
      () => {},
      25,
    );
    assert.equal(await ads.reward(), states.includes('rewarded'));
    assert.ok(removed && !ads.blocked);
  }
});
test('GamePush needs explicit success and CrazyGames ignores duplicate callbacks', async () => {
  for (const result of [false, true, undefined]) {
    const ads = createRematchAds(
      () =>
        portalAds('gamepush', {
          streetGP: { ads: { isRewardedAvailable: true, showRewardedVideo: async () => result } },
        }),
      () => {},
    );
    assert.equal(await ads.reward(), result === true);
  }
  const host = {
    CrazyGames: {
      SDK: {
        ad: {
          /** @param {string} kind @param {import('../public/client/crazygames-ads.js').Events} e */
          requestAd(kind, e) {
            assert.equal(kind, 'rewarded');
            e.adStarted();
            e.adError();
            e.adFinished();
          },
        },
      },
    },
  };
  const ads = createRematchAds(
    () => portalAds('crazygames', host),
    () => {},
  );
  assert.equal(await ads.reward(), false);
  assert.equal(ads.blocked, false);
});
