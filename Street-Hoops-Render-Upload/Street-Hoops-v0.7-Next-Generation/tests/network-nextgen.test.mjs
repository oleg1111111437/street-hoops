import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const freePort = async () => {
  let s = net.createServer();
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  let port = s.address().port;
  s.close();
  await once(s, 'close');
  return port;
};
async function server(dbPath = ':memory:') {
  let port = await freePort(),
    child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: dbPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  let url = `http://127.0.0.1:${port}`;
  let ok = false;
  for (let i = 0; i < 70; i++) {
    try {
      let r = await fetch(url + '/health');
      if (r.ok) {
        ok = true;
        break;
      }
    } catch {}
    await delay(40);
  }
  if (!ok) {
    child.kill();
    throw Error('Server did not start');
  }
  return { url, child };
}
async function client(url) {
  let ws = new WebSocket(url.replace('http', 'ws') + '/ws'),
    messages = [];
  ws.addEventListener('message', (e) => messages.push(JSON.parse(e.data)));
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return {
    ws,
    messages,
    send: (m) => ws.send(JSON.stringify(m)),
    wait: async (pred, timeout = 5000) => {
      let end = Date.now() + timeout;
      while (Date.now() < end) {
        let idx = messages.findIndex(pred);
        if (idx >= 0) {
          let m = messages[idx];
          messages.splice(0, idx + 1);
          return m;
        }
        await delay(12);
      }
      throw Error('Timed out waiting for server message');
    },
    close: () => ws.close(),
  };
}
async function register(url, name) {
  let r = await fetch(url + '/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password: 'password123' }),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function auth(c, token) {
  c.send({ type: 'auth', token });
  await c.wait((m) => m.type === 'authenticated');
}

test(
  'four real WebSocket clients complete ranked 2v2 with a selected teammate, separate rating and synchronized state',
  { timeout: 110000 },
  async (t) => {
    let { url, child } = await server(),
      all = [];
    t.after(() => {
      all.forEach((c) => c.close());
      child.kill();
    });
    let get = async () => {
      let c = await client(url);
      all.push(c);
      return c;
    };
    let names = ['team_alpha', 'team_beta', 'team_gamma', 'team_delta'],
      tokens = [];
    for (let n of names) tokens.push((await register(url, n)).token);
    let clients = [];
    for (let i = 0; i < 4; i++) {
      let c = await get();
      clients.push(c);
      await auth(c, tokens[i]);
    }
    clients[0].send({ type: 'ranked', teamSize: 2, partner: names[2] });
    await clients[0].wait((m) => m.type === 'joined');
    await delay(150);
    assert.ok(!clients[0].messages.some((m) => m.type === 'start'));
    clients[1].send({ type: 'ranked', teamSize: 2 });
    await clients[1].wait((m) => m.type === 'joined');
    clients[2].send({ type: 'ranked', teamSize: 2, partner: names[0] });
    await clients[2].wait((m) => m.type === 'joined');
    await delay(150);
    assert.ok(!clients[0].messages.some((m) => m.type === 'start'));
    clients[3].send({ type: 'ranked', teamSize: 2 });
    let starts = await Promise.all(clients.map((c) => c.wait((m) => m.type === 'start')));
    assert.ok(starts.every((x) => x.ranked && x.teamSize === 2 && x.state.players.length === 4));
    assert.deepEqual(
      starts.map((x) => x.state),
      Array(4).fill(starts[0].state),
    );
    let room = await clients[0].wait((m) => m.type === 'room' && m.running);
    let byId = room.slots.map((s) => clients[names.indexOf(s.name)]);
    assert.equal(room.slots[0].name, names[0]);
    assert.equal(room.slots[2].name, names[2]);
    let last = starts[0].state,
      listener = (e) => {
        let m = JSON.parse(e.data);
        if (m.type === 'state') last = m.state;
      };
    clients[0].ws.addEventListener('message', listener);
    let timer = setInterval(() => {
      let s = last;
      for (let i = 0; i < 4; i++) {
        let p = s.players[i],
          inp = {};
        if (s.phase === 'play') {
          if (s.ball.owner === i) {
            inp.shoot = !p.charging || p.charge < 0.66;
          } else {
            inp.stance = true;
            inp.block = s.tick % 120 < 12;
            if (i >= 2) {
              inp.x = p.x > 0 ? 0.2 : -0.2;
            }
          }
        }
        byId[i].send({ type: 'input', input: inp, score: [1000, 0], attributes: { speed: 99 } });
      }
    }, 30);
    try {
      let rewards = await Promise.all(
        clients.map((c) => c.wait((m) => m.type === 'reward', 100000)),
      );
      assert.ok(
        rewards.every((x) => x.mode === 2 && x.eligible),
        JSON.stringify(rewards),
      );
      assert.equal(rewards[0].win, rewards[2].win);
      assert.equal(rewards[1].win, rewards[3].win);
      assert.notEqual(rewards[0].win, rewards[1].win);
      assert.ok(rewards.every((x) => x.profile.rp === 0 && x.profile.progress.xp > 0));
      assert.ok(rewards.every((x) => x.coins === (x.win ? 100 : 25)));
      for (let i = 0; i < 4; i++) {
        let profile = await (
          await fetch(url + '/api/profile', { headers: { Authorization: 'Bearer ' + tokens[i] } })
        ).json();
        assert.equal(profile.team.history.length, 1);
        assert.equal(profile.hc, rewards[i].coins);
        assert.equal(profile.team.rp, rewards[i].profile.team.rp);
      }
      assert.equal(last.players.length, 4);
    } finally {
      clearInterval(timer);
      clients[0].ws.removeEventListener('message', listener);
    }
  },
);

test(
  'server validates story choice and physical training; earned attribute carries into ranked matchmaking',
  { timeout: 40000 },
  async (t) => {
    let { url, child } = await server(),
      all = [];
    t.after(() => {
      all.forEach((c) => c.close());
      child.kill();
    });
    let r = await register(url, 'progress_a'),
      q = await register(url, 'progress_b'),
      a = await client(url),
      b = await client(url);
    all.push(a, b);
    await auth(a, r.token);
    let headers = { Authorization: 'Bearer ' + r.token, 'Content-Type': 'application/json' };
    let resp = await fetch(url + '/api/upgrade', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'speed', points: 10000 }),
    });
    assert.equal(resp.status, 400);
    a.send({ type: 'solo', kind: 'story', index: 4 });
    assert.match((await a.wait((m) => m.type === 'error')).message, /unlocked chapter/);
    a.send({ type: 'solo', kind: 'training', index: 'three' });
    await a.wait((m) => m.type === 'joined');
    let start = await a.wait((m) => m.type === 'start');
    assert.equal(start.solo.kind, 'training');
    assert.equal(start.state.practice, true);
    let latest = start.state,
      listener = (e) => {
        let m = JSON.parse(e.data);
        if (m.type === 'state') latest = m.state;
      };
    a.ws.addEventListener('message', listener);
    let timer = setInterval(() => {
      let p = latest.players[0];
      a.send({
        type: 'input',
        input: {
          shoot:
            latest.phase === 'play' && latest.ball.owner === 0 && (!p.charging || p.charge < 0.66),
        },
        xp: 999999,
        points: 999999,
      });
    }, 30);
    try {
      let result = await a.wait((m) => m.type === 'solo-result', 30000);
      assert.equal(result.passed, true, JSON.stringify(result));
      assert.equal(result.grade, 'S');
      assert.equal(result.xp, 160);
      assert.equal(result.profile.progress.points, 4);
      let upgraded = await (
        await fetch(url + '/api/upgrade', {
          method: 'POST',
          headers,
          body: JSON.stringify({ key: 'speed' }),
        })
      ).json();
      assert.equal(upgraded.progress.attributes.speed, 61);
      assert.equal(upgraded.progress.points, 3);
      clearInterval(timer);
      a.send({ type: 'leave' });
      a.send({ type: 'ranked' });
      await a.wait((m) => m.type === 'joined');
      await auth(b, q.token);
      b.send({ type: 'ranked' });
      let match = await a.wait((m) => m.type === 'start');
      assert.equal(match.ranked, true);
      assert.ok(match.state.players[0].career.speed > 1);
      assert.ok(match.state.players[0].career.speed <= 1.0975);
    } finally {
      clearInterval(timer);
      a.ws.removeEventListener('message', listener);
    }
  },
);

test(
  'existing Ranked snapshots deliver foot orientation and phase to both peers',
  { timeout: 14000 },
  async (t) => {
    const { url, child } = await server();
    const clients = [];
    t.after(() => {
      clients.forEach((peer) => peer.close());
      child.kill();
    });

    for (const name of ['snapshot_fixture_a', 'snapshot_fixture_b']) {
      const { token } = await register(url, name);
      const peer = await client(url);
      clients.push(peer);
      await auth(peer, token);
      peer.send({ type: 'ranked', teamSize: 1 });
    }
    const joins = await Promise.all(
      clients.map((peer) => peer.wait((message) => message.type === 'joined')),
    );
    const starts = await Promise.all(
      clients.map((peer) => peer.wait((message) => message.type === 'start')),
    );
    assert.ok(starts.every((message) => message.ranked && message.teamSize === 1));
    assert.deepEqual(starts[0].state, starts[1].state);

    const local = joins[0].id;
    function hasMotion(message) {
      if (message.type !== 'state' || message.state.phase !== 'play') return false;
      const player = message.state.players[local];
      return (
        Number.isFinite(player.gait) &&
        Number.isFinite(player.dribblePhase) &&
        player.foot.length === 2 &&
        player.foot.every(
          (foot) => foot && Number.isFinite(foot.yaw) && Number.isFinite(foot.duration),
        )
      );
    }

    const settled = await clients[0].wait(hasMotion);
    const startX = settled.state.players[local].x;
    clients[0].send({ type: 'input', input: { x: 1, z: 0, sprint: true } });
    const moved = (peer) =>
      peer.wait(
        (message) =>
          hasMotion(message) &&
          message.state.tick > settled.state.tick &&
          message.state.players[local].x > startX + 0.05,
      );
    const updates = await Promise.all(clients.map(moved));
    assert.ok(updates.every((update) => update.state.players[local].foot.length === 2));
  },
);

test(
  'v0.8 store preserves legacy profiles and exposes equipped skins to Ranked peers',
  { timeout: 20000 },
  async (t) => {
    const temp = await mkdtemp(join(tmpdir(), 'hoops-store-'));
    const dbPath = join(temp, 'accounts.sqlite');
    const peers = [];
    let child;
    t.after(async () => {
      for (const peer of peers) peer.close();
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
      await rm(temp, { recursive: true, force: true });
    });
    const running = await server(dbPath);
    child = running.child;
    const { url } = running;
    const buyer = await register(url, 'store_buyer');
    const opponent = await register(url, 'store_opponent');

    // Load a v0.7-shaped saved profile with an existing item and enough coins.
    const legacy = {
      ...buyer.profile,
      hc: 4000,
      inventory: ['jersey'],
      equipped: { jersey: 'jersey' },
    };
    for (const key of ['progress', 'team', 'style', 'ovr', 'division', 'placement', 'seasonEnds'])
      delete legacy[key];
    const db = new DatabaseSync(dbPath);
    try {
      db.prepare('UPDATE players SET data = ? WHERE name = ?').run(
        JSON.stringify(legacy),
        legacy.name,
      );
    } finally {
      db.close();
    }

    async function request(route, body, status = 200) {
      const response = await fetch(url + '/api/' + route, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Authorization: 'Bearer ' + buyer.token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json();
      assert.equal(response.status, status, route + ': ' + JSON.stringify(data));
      return data;
    }

    const before = await request('profile');
    assert.equal(before.style.jersey, '#e9e5d7');
    assert.equal(before.ovr, 60);
    assert.equal(before.team.rp, 0);
    const sanitized = await request('appearance', {
      face: 'putin',
      jersey: 'invalid-color',
      hairStyle: 'fade',
    });
    assert.equal(sanitized.appearance.face, undefined);
    assert.equal(sanitized.style.face, undefined);
    assert.equal(sanitized.appearance.jersey, before.appearance.jersey);
    assert.equal(sanitized.appearance.hairStyle, 'fade');

    const skins = ['putin', 'sanchez', 'trump', 'macron'];
    for (const [index, id] of skins.entries()) {
      const profile = await request('buy', { id, price: 1 });
      assert.equal(profile.hc, 4000 - (index + 1) * 1000);
      assert.equal(profile.purchases[0].id, id);
      assert.equal(profile.purchases[0].price, 1000);
      assert.equal(profile.equipped.skin, id);
      assert.equal(profile.style.face, id);
      assert.deepEqual(profile.progress, before.progress);
    }

    const equipped = await request('buy', { id: 'putin' });
    assert.equal(equipped.hc, 0);
    assert.equal(equipped.purchases.length, skins.length);
    assert.equal(equipped.style.face, 'putin');
    assert.match((await request('buy', { id: 'nonexistent_skin' }, 400)).error, /Unknown item/);
    assert.match((await request('buy', { id: 'retro' }, 400)).error, /Not enough Hoops Coins/);
    assert.deepEqual(await request('profile'), equipped);
    const removed = await request('equip/remove', { slot: 'skin' });
    assert.equal(removed.style.face, undefined);
    assert.deepEqual(await request('equip/remove', { slot: 'skin' }), removed);
    const reequipped = await request('buy', { id: 'putin' });
    assert.equal(reequipped.hc, 0);
    assert.deepEqual(reequipped.inventory, ['jersey', ...skins]);
    assert.equal(reequipped.purchases.length, skins.length);

    for (const account of [buyer, opponent]) {
      const peer = await client(url);
      peers.push(peer);
      await auth(peer, account.token);
      peer.send({ type: 'ranked', teamSize: 1 });
    }
    const joins = await Promise.all(
      peers.map((peer) => peer.wait((message) => message.type === 'joined')),
    );
    const starts = await Promise.all(
      peers.map((peer) => peer.wait((message) => message.type === 'start')),
    );
    assert.ok(starts.every((message) => message.ranked && message.teamSize === 1));
    assert.deepEqual(starts[0].state, starts[1].state);
    const buyerId = joins[0].id;
    assert.deepEqual(starts[1].styles[buyerId], reequipped.style);
    assert.equal(starts[1].styles[1 - buyerId].face, undefined);
    assert.deepEqual(
      starts[1].state.players[buyerId].career,
      starts[1].state.players[1 - buyerId].career,
    );

    await t.test(
      'rejects unknown and missing equipment slots without altering the profile',
      async () => {
        for (const slot of ['nonexistent_slot', undefined, ['skin']]) {
          assert.match(
            (await request('equip/remove', { slot }, 400)).error,
            /Unknown equipment slot/,
          );
        }
        assert.deepEqual(await request('profile'), reequipped);
      },
    );
  },
);
