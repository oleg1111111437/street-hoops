import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../accounts.mjs';
import { frameBudget, renderScale } from '../public/performance.js';
import { division, appearance } from '../public/competitive.js';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
test('fixed timestep independent of 30/60/144Hz including 200ms stalls', () => {
  for (let hz of [30, 60, 144, 5]) {
    let acc = 0,
      n = 0;
    for (let i = 0; i < hz * 10; i++) {
      let b = frameBudget(acc, 1 / hz);
      acc = b.acc;
      n += b.ticks;
    }
    assert.equal(n, 600);
  }
  assert.equal(frameBudget(0, 2).ticks, 30);
  assert.equal(frameBudget(0, 2).dropped, 1.5);
});
test('pixel caps limit 4K and high-DPI software renderer', () => {
  for (let quality of ['low', 'medium', 'high', 'ultra']) {
    let s = renderScale(quality, 2, 3840, 2160, 1, true);
    assert.ok(3840 * 2160 * s * s <= 900001);
  }
  assert.ok(renderScale('low', 1, 1280, 720, 0.5) < renderScale('high', 1, 1280, 720, 1));
});
test('account auth, reward transaction idempotency, purchase, persistent DB, cosmetic sanitization', async () => {
  let dir = mkdtempSync(path.join(os.tmpdir(), 'hoops-'));
  try {
    let file = path.join(dir, 'data.sqlite'),
      a = new Accounts(file),
      x = await a.login('player_one', 'long-password', true),
      y = await a.login('player_two', 'long-password', true);
    assert.equal(a.auth(x.token), 'player_one');
    await assert.rejects(a.login('player_one', 'wrongpass'));
    assert.throws(() => a.purchase('player_one', 'headband'));
    assert.equal(
      a.cosmetic('player_one', { jersey: '#ff0000', speed: 999 }).style.jersey,
      '#ff0000',
    );
    let r = a.settle('one', ['player_one', 'player_two'], 0, [11, 7]);
    assert.equal(r[0].coins, 100);
    assert.equal(r[1].coins, 25);
    assert.equal(r[0].delta, 32);
    assert.deepEqual(a.settle('one', ['player_one', 'player_two'], 0, [11, 7]), r);
    assert.equal(a.get('player_one').hc, 100);
    a.settle('two', ['player_one', 'player_two'], 0, [11, 5]);
    let p = a.purchase('player_one', 'headband');
    assert.ok(p.inventory.includes('headband'));
    let hc = p.hc;
    assert.equal(a.purchase('player_one', 'headband').hc, hc);
    assert.equal(p.style.headband, '#eee9df');
    a.settle('three', ['player_one', 'player_two'], 0, [0, 0], { forfeit: true });
    let after = a.get('player_one');
    assert.equal(after.hc, hc);
    a.settle('four', ['player_one', 'player_two'], 0, [11, 0]);
    assert.equal(a.get('player_one').rp, after.rp);
    a.db.close();
    let b = new Accounts(file);
    assert.equal(b.auth(x.token), 'player_one');
    assert.equal(b.profile('player_one').hc, hc);
    assert.ok(b.profile('player_one').inventory.includes('headband'));
    b.logout(x.token);
    assert.equal(b.auth(x.token), null);
    b.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('inactive player yields no currency; division ladder and cosmetic separation', async () => {
  let a = new Accounts(':memory:');
  for (let n of ['player_a', 'player_b']) await a.login(n, 'password123', true);
  let r = a.settle('one', ['player_a', 'player_b'], 0, [11, 0], { active: [true, false] });
  assert.equal(r[0].coins, 0);
  assert.equal(r[1].coins, 0);
  assert.equal(division(0), 'Bronze III');
  assert.equal(division(1700), 'Legend');
  assert.equal(appearance({ height: 300, speed: 900 }).height, undefined);
  a.db.close();
});
test('monthly season rollover archives previous stats, resets RP and preserves inventory/coins', async () => {
  let { seasonFor } = await import('../accounts.mjs'),
    a = new Accounts(':memory:');
  await a.login('season_player', 'password123', true);
  let p = a.get('season_player');
  p.season = '2020-01';
  p.rp = 1500;
  p.peak = 1500;
  p.wins = 50;
  p.losses = 20;
  p.hc = 500;
  p.inventory = ['headband'];
  a.save(p);
  let current = a.profile(p.name);
  assert.equal(current.season, seasonFor().id);
  assert.equal(current.rp, 900);
  assert.equal(current.wins, 0);
  assert.equal(current.hc, 500);
  assert.ok(current.inventory.includes('headband'));
  assert.equal(current.seasonHistory[0].rp, 1500);
  assert.equal(current.seasonHistory[0].wins, 50);
  assert.equal(a.profile(p.name).seasonHistory.length, 1);
  a.db.close();
});
