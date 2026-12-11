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
async function server(dbPath = ':memory:', controlled = false) {
  let port = await freePort(),
    child = spawn(
      process.execPath,
      [controlled ? 'tests/fixtures/lifecycle-server.mjs' : 'server.mjs'],
      {
        cwd: new URL('..', import.meta.url),
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: dbPath },
        stdio: controlled ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
      },
    );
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
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws');
  /** @type {any[]} */
  const messages = [];
  ws.addEventListener('message', (e) => messages.push(JSON.parse(e.data)));
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return {
    ws,
    messages,
    send: (m) => ws.send(JSON.stringify(m)),
    wait: async (/** @type {(message: any) => boolean} */ pred, timeout = 5000) => {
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
  'a ranked room broadcasts the same live state in the negotiated wire formats',
  { timeout: 9000 },
  async (t) => {
    const { url, child } = await server();
    t.after(() => child.kill());
    const accounts = await Promise.all(
      ['mixed_current', 'mixed_legacy'].map((name) => register(url, name)),
    );
    const current = await client(url);
    t.after(() => current.close());
    const legacy = await client(url);
    t.after(() => legacy.close());
    current.send({ type: 'handshake', protocol: 3, inputCursor: true });
    await current.wait((message) => message.type === 'handshake-ok');
    await Promise.all([auth(current, accounts[0].token), auth(legacy, accounts[1].token)]);
    current.send({ type: 'ranked' });
    legacy.send({ type: 'ranked' });
    const joined = await current.wait((message) => message.type === 'joined');
    const start = await current.wait((message) => message.type === 'start');
    const legacyStart = await legacy.wait((message) => message.type === 'start');
    assert.ok(start.matchId);
    assert.equal(legacyStart.matchId, undefined);
    for (let i = 0; i < 2; i++) {
      const snapshot = await current.wait((message) => message.type === 'state');
      const priorFormat = await legacy.wait(
        (message) => message.type === 'state' && message.seq === snapshot.seq,
      );
      assert.equal(snapshot.matchId, start.matchId);
      assert.equal(priorFormat.matchId, undefined);
      assert.equal(snapshot.tick, priorFormat.state.tick);
      assert.deepEqual(snapshot.state.score, priorFormat.state.score);
      assert.equal(snapshot.state.rng, undefined);
      assert.equal(typeof priorFormat.state.rng, 'number');
      assert.deepEqual(snapshot.state.players[0].foot, priorFormat.state.players[0].foot);
    }
    current.send({ type: 'input', matchId: start.matchId, seq: 2, input: { x: 1 } });
    current.send({ type: 'input', matchId: start.matchId, seq: 1, input: { x: 0 } });
    current.send({ type: 'ping', t: 1 });
    await current.wait((message) => message.type === 'pong');
    current.close();
    await legacy.wait(
      (message) => message.type === 'room' && message.slots[joined.id]?.connected === false,
    );
    const resumed = await client(url);
    t.after(() => resumed.close());
    resumed.send({ type: 'handshake', protocol: 3, inputCursor: true });
    await resumed.wait((message) => message.type === 'handshake-ok');
    await auth(resumed, accounts[0].token);
    resumed.send({ type: 'resume', code: joined.code, token: joined.token });
    const restored = await resumed.wait((message) => message.type === 'joined');
    assert.equal(restored.inputSeq, 2);
    await resumed.wait((message) => message.type === 'start');
    legacy.send({ type: 'leave' });
    const final = await resumed.wait(
      (message) => message.type === 'state' && message.state.phase === 'over',
    );
    assert.deepEqual(
      final.state.events.filter(
        (/** @type {import('../public/shared/game/events.js').GameEvent} */ event) =>
          event.type === 'MatchFinished',
      ),
      [
        {
          type: 'MatchFinished',
          winner: joined.id,
          score: final.state.score,
          seq: final.state.eventSeq,
          tick: final.tick,
        },
      ],
    );
  },
);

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
      const buys = await Promise.all(
        index === 0
          ? [request('buy', { id, price: 1 }), request('buy', { id, price: 0, hc: 1_000_000 })]
          : [request('buy', { id, price: 1 })],
      );
      const [profile] = buys;
      if (buys.length === 2) assert.deepEqual(buys[1], profile);
      assert.equal(profile.hc, 4000 - (index + 1) * 1000);
      assert.equal(profile.purchases[0].id, id);
      assert.equal(profile.purchases[0].price, 1000);
      assert.equal(profile.equipped.skin, id);
      assert.equal(profile.style.face, id);
      assert.deepEqual(profile.progress, before.progress);
    }

    const receipts = new DatabaseSync(dbPath);
    try {
      assert.equal(
        receipts
          .prepare('SELECT count(*) AS n FROM purchase_receipts WHERE player=?')
          .get(legacy.name)?.n,
        4,
      );
      assert.equal(
        receipts
          .prepare(
            "SELECT sum(delta) AS total FROM currency_ledger WHERE operation='purchase' AND player=?",
          )
          .get(legacy.name)?.total,
        -4000,
      );
    } finally {
      receipts.close();
    }
    assert.equal(
      (
        await request('upgrade', { key: 'speed', points: 10, attributes: { speed: 99 } }, 400)
      ).error.includes('Upgrade unavailable'),
      true,
    );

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
test('A must search explicitly after B forfeits before C can start a fresh match', async (t) => {
  const { url, child } = await server();
  /** @type {Awaited<ReturnType<typeof client>>[]} */
  const peers = [];
  t.after(() => {
    peers.forEach((peer) => peer.close());
    child.kill();
  });
  for (const name of ['abc_alpha', 'abc_bravo', 'abc_charlie']) {
    const { token } = await register(url, name);
    const peer = await client(url);
    peers.push(peer);
    await auth(peer, token);
  }
  const [a, b, c] = peers;
  a.send({ type: 'ranked' });
  const first = await a.wait((message) => message.type === 'joined');
  b.send({ type: 'ranked' });
  await Promise.all([a, b].map((peer) => peer.wait((message) => message.type === 'start')));
  b.send({ type: 'leave' });
  await a.wait((message) => message.type === 'ended');
  c.send({ type: 'ranked' });
  const waiting = await c.wait((message) => message.type === 'joined');
  c.send({ type: 'ping', t: 1 });
  /** @type {{ type: string, code?: string }[]} */
  const events = [];
  await c.wait((message) => {
    events.push(message);
    return message.type === 'pong';
  });
  assert.notEqual(waiting.code, first.code);
  assert.ok(
    !events.some((message) => message.type === 'joined' && message.code === first.code),
    'C was moved into the closed A/B room before A requested a new match',
  );
  assert.ok(!events.some((message) => message.type === 'start'));
  a.send({ type: 'ranked' });
  const fresh = await a.wait((message) => message.type === 'joined');
  assert.notEqual(fresh.code, first.code);
  await Promise.all([a, c].map((peer) => peer.wait((message) => message.type === 'start')));
});

/** @typedef {Awaited<ReturnType<typeof client>>} TestPeer */
/** @typedef {Awaited<ReturnType<typeof server>>['child']} TestServer */
/** @param {TestServer} child @param {(message: any) => boolean} predicate */
function serverEvent(child, predicate) {
  return new Promise((resolve) => {
    const listener = (/** @type {any} */ message) => {
      if (!predicate(message)) return;
      child.off('message', listener);
      resolve(message);
    };
    child.on('message', listener);
  });
}
/** @param {TestServer} child @param {{ type: string, [key: string]: unknown }} message */
async function control(child, message) {
  const ack = serverEvent(child, (event) => event.type === 'ack' && event.command === message.type);
  child.send(message);
  await ack;
}
/** @param {import('node:test').TestContext} t */
async function lifecycle(t, dbPath = ':memory:') {
  const { url, child } = await server(dbPath, true);
  /** @type {TestPeer[]} */
  const sockets = [];
  t.after(async () => {
    sockets.forEach((peer) => peer.close());
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  async function connect(/** @type {string} */ token) {
    const peer = await client(url);
    sockets.push(peer);
    await auth(peer, token);
    return peer;
  }
  async function registerPeer(/** @type {string} */ name) {
    const { token } = await register(url, name);
    return { token, peer: await connect(token) };
  }
  async function profile(/** @type {string} */ token) {
    const res = await fetch(url + '/api/profile', {
      headers: { Authorization: 'Bearer ' + token },
    });
    assert.equal(res.status, 200);
    return res.json();
  }
  return { url, child, connect, registerPeer, profile };
}
/** @param {TestPeer} peer @param {{ code: string, token: string }} ticket */
function resume(peer, { code, token }) {
  peer.send({ type: 'resume', code, token });
}
/** @param {TestPeer} peer */
async function throughPong(peer) {
  /** @type {any[]} */
  const events = [];
  peer.send({ type: 'ping', t: 1 });
  await peer.wait((message) => {
    if (message.type === 'pong') return true;
    events.push(message);
    return false;
  });
  return events;
}
/** @param {TestPeer} peer */
async function disconnect(peer) {
  const closed = once(peer.ws, 'close');
  peer.close();
  await closed;
}
/** @param {TestPeer[]} peers @param {number} teamSize */
async function search(peers, teamSize) {
  peers[0].send({ type: 'ranked', teamSize });
  const first = await peers[0].wait((m) => m.type === 'joined');
  for (const peer of peers.slice(1)) peer.send({ type: 'ranked', teamSize });
  const tickets = await Promise.all([
    first,
    ...peers.slice(1).map((peer) => peer.wait((m) => m.type === 'joined' && m.code === first.code)),
  ]);
  await Promise.all(peers.map((peer) => peer.wait((m) => m.type === 'start')));
  await Promise.all(peers.map((peer) => peer.wait((m) => m.type === 'room' && m.running)));
  return tickets;
}

test(
  'queued cancellation is final and an account occupies one slot across connections and modes',
  { timeout: 10000 },
  async (t) => {
    const { child, connect, registerPeer } = await lifecycle(t);
    const a = await registerPeer('queue_alpha');
    const b = await registerPeer('queue_bravo');
    const duplicate = await connect(a.token);
    a.peer.send({ type: 'ranked' });
    const cancelled = await a.peer.wait((m) => m.type === 'joined');
    a.peer.send({ type: 'ranked' });
    assert.ok(!(await throughPong(a.peer)).some((m) => m.type === 'joined'));
    duplicate.send({ type: 'ranked', teamSize: 2 });
    assert.match((await duplicate.wait((m) => m.type === 'error')).message, /already/);
    duplicate.send({ type: 'solo', kind: 'training', index: 'three' });
    assert.match((await duplicate.wait((m) => m.type === 'error')).message, /active session/);
    a.peer.send({ type: 'leave' });
    await throughPong(a.peer);
    resume(duplicate, cancelled);
    assert.match((await duplicate.wait((m) => m.type === 'error')).message, /expired/);
    const [next] = await search([duplicate, b.peer], 1);
    assert.notEqual(next.code, cancelled.code);
    a.peer.send({ type: 'ranked' });
    assert.match((await a.peer.wait((m) => m.type === 'error')).message, /already/);
    await disconnect(duplicate);
    await b.peer.wait((m) => m.type === 'room' && !m.slots[next.id].connected);
    a.peer.send({ type: 'ranked', teamSize: 2 });
    assert.match((await a.peer.wait((m) => m.type === 'error')).message, /already/);
    await control(child, { type: 'advance', ms: 44000 });
    resume(a.peer, next);
    await a.peer.wait((m) => m.type === 'joined' && m.code === next.code);
  },
);

test(
  'one 2v2 expiry sweep handles both teams and frees every slot for a new match',
  { timeout: 14000 },
  async (t) => {
    const { child, connect, registerPeer, profile } = await lifecycle(t);
    const players = [];
    for (const name of ['expiry_alpha', 'expiry_bravo', 'expiry_charlie', 'expiry_delta']) {
      players.push(await registerPeer(name));
    }
    const peers = players.map(({ peer }) => peer);
    const tickets = await search(peers, 2);
    const roster = tickets.map(({ id }, index) => ({ index, id })).sort((a, b) => a.id - b.id);
    const [a, b, c, d] = roster.map(({ index }) => peers[index]);
    await Promise.all([disconnect(a), disconnect(b)]);
    await c.wait((m) => m.type === 'room' && !m.slots[0].connected && !m.slots[1].connected);
    c.send({ type: 'input', input: { x: 1 }, score: [999, 0] });
    assert.ok(!(await throughPong(c)).some((m) => m.type === 'state'));
    await control(child, { type: 'advance', ms: 46000 });
    const cReward = await c.wait((m) => m.type === 'reward');
    const dReward = await d.wait((m) => m.type === 'reward');
    assert.equal(cReward.win, false);
    assert.equal(dReward.win, true);
    for (const reward of [cReward, dReward]) {
      assert.equal(reward.forfeit, true);
      assert.equal(reward.eligible, false);
      assert.equal(reward.coins, 0);
      assert.equal(reward.delta, 0);
      assert.notEqual(reward.score, '999–0');
    }
    await Promise.all([c, d].map((peer) => peer.wait((m) => m.type === 'ended')));
    const replacement = await Promise.all(players.map((p) => connect(p.token)));
    for (const { index, id } of roster.slice(0, 2)) {
      /** @type {{ win: boolean, coins: number }[]} */
      const history = (await profile(players[index].token)).team.history;
      assert.equal(history.length, 1);
      assert.equal(history[0].win, id === 1);
      assert.equal(history[0].coins, 0);
      resume(replacement[index], tickets[index]);
      await replacement[index].wait((m) => m.type === 'joined');
      assert.equal((await replacement[index].wait((m) => m.type === 'start')).state.phase, 'over');
      assert.deepEqual((await replacement[index].wait((m) => m.type === 'reward')).id, cReward.id);
    }
    await control(child, { type: 'advance', ms: 46000 });
    resume(replacement[0], tickets[0]);
    assert.match((await replacement[0].wait((m) => m.type === 'error')).message, /expired/);
    const [fresh] = await search(replacement, 2);
    assert.notEqual(fresh.code, tickets[0].code);
  },
);

test(
  'Ranked confirms a result only after the first successful journal write',
  { timeout: 14000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'street-hoops-journal-'));
    const dbPath = join(dir, 'journal.sqlite');
    const { child, registerPeer, profile } = await lifecycle(t, dbPath);
    const db = new DatabaseSync(dbPath);
    t.after(async () => {
      db.close();
      await rm(dir, { recursive: true, force: true });
    });
    db.exec(`
      PRAGMA busy_timeout = 1000;
      CREATE TRIGGER reject_initial_result BEFORE INSERT ON settlement_log
      BEGIN SELECT RAISE(FAIL, 'test journal failure'); END;
    `);
    const a = await registerPeer('journal_alpha');
    const b = await registerPeer('journal_bravo');
    await search([a.peer, b.peer], 1);
    b.peer.send({ type: 'leave' });
    await throughPong(b.peer);
    assert.ok(
      !(await throughPong(a.peer)).some(
        (m) => m.type === 'reward' || (m.type === 'state' && m.state.phase === 'over'),
      ),
    );
    assert.equal(db.prepare('SELECT count(*) AS total FROM settlement_log').get()?.total, 0);
    assert.equal((await profile(a.token)).history.length, 0);
    assert.equal((await profile(b.token)).history.length, 0);

    db.exec('DROP TRIGGER reject_initial_result');
    await control(child, { type: 'advance', ms: 6000 });
    const receipt = await a.peer.wait((m) => m.type === 'reward');
    const rows = db.prepare('SELECT id, receipt FROM settlement_log').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, receipt.id);
    assert.ok(rows[0].receipt);
    for (const { token } of [a, b]) assert.equal((await profile(token)).history.length, 1);
  },
);

test(
  'Ranked retries a rollback and a lost committed receipt with the same result ID',
  { timeout: 14000 },
  async (t) => {
    const { child, connect, registerPeer, profile } = await lifecycle(t);
    const a = await registerPeer('retry_alpha');
    const b = await registerPeer('retry_bravo');
    const stranger = await registerPeer('retry_charlie');
    const [ticket] = await search([a.peer, b.peer], 1);
    await control(child, { type: 'fault', method: 'settle', stage: 'before-commit' });
    const before = serverEvent(child, (m) => m.type === 'fault' && m.stage === 'before-commit');
    b.peer.send({ type: 'leave' });
    const failed = /** @type {{ id: string }} */ (await before);
    const state = await a.peer.wait((m) => m.type === 'state' && m.state.phase === 'over');
    assert.equal(state.state.winner, 0);
    assert.equal((await profile(a.token)).history.length, 0);
    assert.equal((await profile(b.token)).history.length, 0);
    a.peer.send({ type: 'ranked' });
    assert.match((await a.peer.wait((m) => m.type === 'error')).message, /still being saved/);
    assert.ok(!(await throughPong(a.peer)).some((m) => m.type === 'reward'));
    await disconnect(a.peer);
    resume(stranger.peer, ticket);
    assert.match((await stranger.peer.wait((m) => m.type === 'error')).message, /expired/);
    await control(child, { type: 'fault', method: 'settle', stage: 'after-commit' });
    const after = serverEvent(child, (m) => m.type === 'fault' && m.stage === 'after-commit');
    await control(child, { type: 'advance', ms: 6000 });
    assert.equal(/** @type {{ id: string }} */ (await after).id, failed.id);
    assert.equal((await profile(a.token)).history[0].id, failed.id);
    const reconnected = await connect(a.token);
    resume(reconnected, ticket);
    await reconnected.wait((m) => m.type === 'start' && m.state.phase === 'over');
    assert.ok(!(await throughPong(reconnected)).some((m) => m.type === 'reward'));
    await control(child, { type: 'fault', method: 'settle' });
    await control(child, { type: 'advance', ms: 6000 });
    const receipt = await reconnected.wait((m) => m.type === 'reward');
    assert.equal(receipt.id, failed.id);
    await reconnected.wait((m) => m.type === 'ended');
    assert.ok(
      !(await throughPong(reconnected)).some((m) => m.type === 'ended' || m.type === 'reward'),
    );
    const replay = await connect(a.token);
    resume(replay, ticket);
    await replay.wait((m) => m.type === 'joined');
    assert.deepEqual(await replay.wait((m) => m.type === 'reward'), receipt);
    for (const { token } of [a, b]) assert.equal((await profile(token)).history.length, 1);
  },
);

test(
  'Story and Training recover progress after rollback and redeliver the committed receipt',
  { timeout: 42000 },
  async (t) => {
    const { child, url, connect, registerPeer, profile } = await lifecycle(t);
    for (const kind of /** @type {const} */ (['story', 'training'])) {
      const { token, peer } = await registerPeer('result_' + kind);
      const index = kind === 'story' ? 0 : 'three';
      if (kind === 'story') {
        const response = await fetch(url + '/api/story/choice', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ index, choice: 'learn' }),
        });
        assert.equal(response.status, 200);
      }
      await control(child, { type: 'fault', method: 'finishSolo', stage: 'before-commit' });
      const blocked = serverEvent(child, (m) => m.type === 'fault' && m.stage === 'before-commit');
      peer.send({ type: 'solo', kind, index });
      const ticket = await peer.wait((m) => m.type === 'joined');
      const start = await peer.wait((m) => m.type === 'start');
      assert.equal(start.solo.kind, kind);
      let timer;
      let latest = start.state;
      const updated = (/** @type {MessageEvent} */ event) => {
        const message = JSON.parse(event.data);
        if (message.type === 'state') latest = message.state;
      };
      if (kind === 'story') {
        peer.send({ type: 'skip-intro' });
        await control(child, { type: 'finish', winner: 0 });
      } else {
        peer.ws.addEventListener('message', updated);
        timer = setInterval(() => {
          const player = latest.players[0];
          peer.send({
            type: 'input',
            input: {
              shoot:
                latest.phase === 'play' &&
                latest.ball.owner === 0 &&
                (!player.charging || player.charge < 0.66),
            },
            xp: 999999,
          });
        }, 30);
      }
      try {
        await peer.wait((m) => m.type === 'state' && m.state.phase === 'over', 30000);
        await blocked;
        const before = await profile(token);
        assert.equal(before.progress.missions.length, 0);
        assert.equal(before.progress.xp, 0);
        assert.equal(before.hc, 0);
        assert.ok(!(await throughPong(peer)).some((m) => m.type === 'solo-result'));
      } finally {
        clearInterval(timer);
        peer.ws.removeEventListener('message', updated);
      }
      await disconnect(peer);
      const reconnected = await connect(token);
      resume(reconnected, ticket);
      await reconnected.wait((m) => m.type === 'start' && m.state.phase === 'over');
      await control(child, { type: 'fault', method: 'finishSolo' });
      await control(child, { type: 'advance', ms: 6000 });
      const receipt = await reconnected.wait((m) => m.type === 'solo-result');
      assert.equal(receipt.passed, true);
      assert.equal(receipt.xp, kind === 'story' ? 300 : 160);
      assert.equal(receipt.coins, kind === 'story' ? 150 : 0);
      const replay = await connect(token);
      resume(replay, ticket);
      assert.deepEqual(await replay.wait((m) => m.type === 'solo-result'), receipt);
      const after = await profile(token);
      assert.equal(after.progress.missions.length, 1);
      assert.equal(after.progress.xp, receipt.xp);
      assert.equal(after.hc, receipt.coins);
      assert.deepEqual(after.progress.cleared, kind === 'story' ? [0] : []);
    }
  },
);

test(
  'repeated matches reuse connections without retaining prior queue or match slots',
  { timeout: 14000 },
  async (t) => {
    const { child, registerPeer } = await lifecycle(t);
    const a = await registerPeer('repeated_alpha');
    const b = await registerPeer('repeated_bravo');
    const c = await registerPeer('repeated_charlie');
    const oldCodes = new Set();
    for (const [first, second] of [
      [a, b],
      [a, c],
      [b, c],
      [c, b],
      [b, a],
      [c, a],
    ]) {
      const [ticket] = await search([first.peer, second.peer], 1);
      assert.ok(!oldCodes.has(ticket.code));
      oldCodes.add(ticket.code);
      second.peer.send({ type: 'leave' });
      second.peer.send({ type: 'leave' });
      const receipt = await first.peer.wait((m) => m.type === 'reward');
      assert.equal(receipt.forfeit, true);
      assert.equal(receipt.win, true);
      await first.peer.wait((m) => m.type === 'ended');
      first.peer.send({ type: 'input', input: { x: 1 }, score: [999, 0] });
      assert.ok(
        !(await throughPong(first.peer)).some((m) => ['reward', 'ended', 'state'].includes(m.type)),
      );
    }
    await control(child, { type: 'advance', ms: 46000 });
    a.peer.send({ type: 'ranked', teamSize: 2 });
    const queued = await a.peer.wait((m) => m.type === 'joined');
    assert.ok(!oldCodes.has(queued.code));
  },
);

for (const stage of /** @type {const} */ (['before-commit', 'after-commit'])) {
  test(
    `Ranked resumes the same saved result across process death ${stage}`,
    { timeout: 15_000 },
    async (t) => {
      const dir = await mkdtemp(join(tmpdir(), 'street-hoops-restart-'));
      const path = join(dir, 'accounts.sqlite');
      const before = await lifecycle(t, path);
      let after;
      try {
        const a = await before.registerPeer('restart_alice');
        const b = await before.registerPeer('restart_bob');
        const outsider = await before.registerPeer('restart_outsider');
        const [ticket] = await search([a.peer, b.peer], 1);
        await control(before.child, { type: 'fault', method: 'settle', stage });
        const fault = serverEvent(
          before.child,
          (event) => event.type === 'fault' && event.stage === stage,
        );
        b.peer.send({ type: 'leave' });
        const { id } = /** @type {{ id: string }} */ (await fault);
        const exited = once(before.child, 'exit');
        before.child.kill('SIGKILL');
        await exited;
        const snapshot = new DatabaseSync(path, { readOnly: true });
        try {
          const row = snapshot.prepare('SELECT receipt FROM settlement_log WHERE id=?').get(id);
          assert.ok(row);
          assert.equal(row.receipt === null, stage === 'before-commit');
        } finally {
          snapshot.close();
        }

        after = await lifecycle(t, path);
        const active = await after.connect(a.token);
        const unrelated = await after.connect(outsider.token);
        resume(unrelated, ticket);
        assert.match((await unrelated.wait((m) => m.type === 'error')).message, /expired/);
        resume(active, ticket);
        assert.equal((await active.wait((m) => m.type === 'joined')).code, ticket.code);
        assert.equal((await active.wait((m) => m.type === 'start')).state.phase, 'over');
        const receipt = await active.wait((m) => m.type === 'reward');
        assert.equal(receipt.id, id);
        assert.equal((await after.profile(a.token)).history[0].id, id);
        assert.equal((await after.profile(b.token)).history.length, 1);
        const repeated = await after.connect(a.token);
        resume(repeated, ticket);
        assert.deepEqual(await repeated.wait((m) => m.type === 'reward'), receipt);
      } finally {
        for (const proc of [before, after]) {
          if (proc && proc.child.exitCode === null && proc.child.signalCode === null) {
            const exited = once(proc.child, 'exit');
            proc.child.kill();
            await exited;
          }
        }
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}
