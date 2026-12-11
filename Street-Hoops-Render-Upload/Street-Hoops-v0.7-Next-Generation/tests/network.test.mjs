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
async function server() {
  let port = await freePort(),
    child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: ':memory:' },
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
  'ranked-only one-click matchmaking, auth, real peer, scoring, reconnect, cancel and forfeit',
  { timeout: 30000 },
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
    let a = await get(),
      b = await get(),
      g = await get();
    for (let type of ['quickplay', 'matchmake', 'create', 'join']) {
      g.send({ type, code: 'ABC123' });
      assert.match((await g.wait((m) => m.type === 'error')).message, /ranked only/);
    }
    g.send({ type: 'ranked' });
    assert.match((await g.wait((m) => m.type === 'error')).message, /Sign in/);
    let x = await register(url, 'rank_a'),
      y = await register(url, 'rank_b');
    await auth(a, x.token);
    await auth(b, y.token);
    a.send({ type: 'ranked', archetype: 'shooter', target: 21 });
    let aj = await a.wait((m) => m.type === 'joined');
    assert.equal(aj.quick, true);
    let room = await a.wait((m) => m.type === 'room');
    assert.equal(room.ranked, true);
    assert.equal(room.running, false);
    await delay(200);
    assert.equal(
      a.messages.some((m) => m.type === 'start'),
      false,
    );
    a.send({ type: 'ranked' });
    await a.wait((m) => m.type === 'room' && m.code === aj.code);
    assert.equal((await (await fetch(url + '/health')).json()).rooms, 1);
    let duplicate = await get();
    await auth(duplicate, x.token);
    duplicate.send({ type: 'ranked' });
    assert.match(
      (await duplicate.wait((m) => m.type === 'error')).message,
      /already in a ranked room/,
    );
    b.send({ type: 'ranked', archetype: 'slasher' });
    let bj = await b.wait((m) => m.type === 'joined' && m.code === aj.code);
    assert.notEqual(aj.id, bj.id);
    let [sa, sb] = await Promise.all([
      a.wait((m) => m.type === 'start'),
      b.wait((m) => m.type === 'start'),
    ]);
    assert.equal(sa.ranked, true);
    assert.equal(sa.quick, true);
    assert.equal(sa.state.target, 11);
    assert.ok(sa.state.players.every((p) => p.type === 'balanced'));
    assert.deepEqual(sa.state, sb.state);
    assert.deepEqual(sa.styles, sb.styles);
    let timer = setInterval(
      () => a.send({ type: 'input', input: { shoot: true }, score: [100, 0] }),
      100,
    );
    try {
      await a.wait((m) => m.type === 'state' && m.state.players[0].charge >= 0.64);
    } finally {
      clearInterval(timer);
    }
    a.send({ type: 'input', input: { shoot: false } });
    let pa = await a.wait((m) => m.type === 'state' && m.state.score[0] === 3, 7000),
      pb = await b.wait((m) => m.type === 'state' && m.state.score[0] === 3, 7000);
    assert.deepEqual(pa.state.score, pb.state.score);
    assert.ok(pa.state.feedback.perfect);
    b.close();
    await a.wait((m) => m.type === 'room' && m.slots[1]?.connected === false);
    let b2 = await get();
    b2.send({ type: 'resume', code: bj.code, token: bj.token });
    assert.match((await b2.wait((m) => m.type === 'error')).message, /expired/);
    await auth(b2, y.token);
    b2.send({ type: 'resume', code: bj.code, token: bj.token });
    await b2.wait((m) => m.type === 'joined');
    assert.deepEqual((await b2.wait((m) => m.type === 'start')).state.score, [3, 0]);
    b2.send({ type: 'leave' });
    let reward = await a.wait((m) => m.type === 'reward');
    assert.equal(reward.forfeit, true);
    assert.equal(reward.coins, 0);
    await a.wait((m) => m.type === 'ended');
    a.send({ type: 'leave' });
    await delay(100);
    let headers = { Authorization: 'Bearer ' + x.token };
    let profile = await (await fetch(url + '/api/profile', { headers })).json();
    assert.equal(profile.rp, reward.profile.rp);
    assert.equal(
      (
        await fetch(url + '/api/buy', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 'headband', hc: 999999 }),
        })
      ).status,
      400,
    );
    a.send({ type: 'ranked' });
    await a.wait((m) => m.type === 'joined');
    a.send({ type: 'leave' });
    await delay(100);
    assert.equal((await (await fetch(url + '/health')).json()).rooms, 0);
    a.send({ type: 'ranked' });
    await a.wait((m) => m.type === 'joined');
    a.close();
    await delay(200);
    assert.equal((await (await fetch(url + '/health')).json()).rooms, 0);
  },
);

test(
  'completed ranked match through real WebSockets awards server-validated RP and HC once',
  { timeout: 100000 },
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
    let tokens = [];
    for (let n of ['court_a', 'court_b']) {
      let res = await fetch(url + '/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: n, password: 'password123' }),
      });
      tokens.push((await res.json()).token);
    }
    let a = await get(),
      b = await get();
    for (let [i, c] of [a, b].entries()) {
      c.send({ type: 'auth', token: tokens[i] });
      await c.wait((m) => m.type === 'authenticated');
      c.send({ type: 'ranked' });
      await c.wait((m) => m.type === 'joined');
    }
    let start = await a.wait((m) => m.type === 'start');
    let last = start.state,
      shots = [0, 0],
      released = [false, false],
      prevPhase = '';
    const listener = (e) => {
      let m = JSON.parse(e.data);
      if (m.type === 'state') last = m.state;
    };
    a.ws.addEventListener('message', listener);
    let timer = setInterval(() => {
      let s = last,
        owner = s.ball.owner;
      if (s.phase !== 'play') {
        released = [false, false];
        a.send({ type: 'input', input: {} });
        b.send({ type: 'input', input: {} });
        return;
      }
      for (let [i, c] of [a, b].entries()) {
        let p = s.players[i],
          q = s.players[1 - i],
          inp = {};
        if (owner === i) {
          if (!released[i]) {
            if (p.charge >= 0.66) {
              released[i] = true;
              inp.shoot = false;
            } else inp.shoot = true;
          } else if (p.charging) inp.shoot = false;
          else if (s.ball.owner === i && p.stats.shots === shots[i]) inp.shoot = false;
          else if (p.stats.shots > shots[i] && s.ball.owner === i) {
            shots[i] = p.stats.shots;
            released[i] = false;
          }
        } else {
          released[i] = false;
          shots[i] = p.stats.shots;
          inp.block = s.tick % 120 < 12;
          inp.stance = true;
        }
        c.send({ type: 'input', input: inp, score: [999, 0] });
      }
    }, 30);
    try {
      let [ra, rb] = await Promise.all([
        a.wait((m) => m.type === 'reward', 90000),
        b.wait((m) => m.type === 'reward', 90000),
      ]);
      assert.ok(ra.eligible && rb.eligible, JSON.stringify([ra, rb]));
      assert.ok(ra.win !== rb.win);
      assert.equal(ra.win ? ra.coins : rb.coins, 100);
      assert.equal(ra.win ? rb.coins : ra.coins, 25);
      assert.equal(ra.win ? ra.delta : rb.delta, 32);
      assert.notEqual(ra.score, '999–0');
      let p = await (
        await fetch(url + '/api/profile', { headers: { Authorization: 'Bearer ' + tokens[0] } })
      ).json();
      assert.equal(p.hc, ra.coins);
      assert.equal(p.history.length, 1);
      a.send({ type: 'ready', ready: true });
      b.send({ type: 'ready', ready: true });
      assert.match((await a.wait((m) => m.type === 'error')).message, /start automatically/);
    } finally {
      clearInterval(timer);
      a.ws.removeEventListener('message', listener);
    }
  },
);
