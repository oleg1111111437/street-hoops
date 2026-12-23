import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { WebSocket } from 'ws';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrazyGamesVerifier } from '../server/crazygames-auth.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { readServerConfig } from '../server/config.mjs';
import { defaultSettings } from '../public/shared/settings.js';

const origin = 'https://test-game.example';
const gameId = '12345';

async function fixture() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'ingame-auth', alg: 'RS256' };
  const verify = createCrazyGamesVerifier(gameId, createLocalJWKSet({ keys: [jwk] }));
  /** @param {string} userId @param {string} username @param {string} [game] */
  const token = (userId, username, game = gameId) =>
    new SignJWT({ userId, username, gameId: game })
      .setProtectedHeader({ alg: 'RS256', kid: 'ingame-auth' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  return { verify, token };
}

/** @param {string} url @param {string} route @param {object|undefined} [body] @param {string} [token] @param {string} [source] */
async function call(url, route, body, token, source = origin) {
  return fetch(url + '/api/crazygames/' + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: source,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** @param {string} url @param {string} token */
async function connect(url, token) {
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws/crazygames', {
    headers: { Origin: origin },
  });
  /** @type {any[]} */
  const inbox = [];
  ws.on('message', (data) => inbox.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const send = (/** @type {object} */ message) => ws.send(JSON.stringify(message));
  const wait = async (/** @type {(m:any)=>boolean} */ predicate, timeout = 7500) => {
    for (let i = 0; i < timeout / 15; i++) {
      const index = inbox.findIndex(predicate);
      if (index >= 0) return inbox.splice(index, 1)[0];
      await delay(15);
    }
    throw Error('Timed out waiting for platform match');
  };
  await wait((m) => m.type === 'hello');
  send({ type: 'handshake', protocol: 3, inputCursor: true });
  await wait((m) => m.type === 'handshake-ok');
  send({ type: 'auth', token });
  await wait((m) => m.type === 'authenticated');
  return { ws, send, wait };
}

test(
  'verified platform identity is isolated and persists through an actual server restart',
  { timeout: 65000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'sh-platform-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const { verify, token } = await fixture();
    const config = {
      ...readServerConfig({}),
      host: '127.0.0.1',
      port: 0,
      dbFile: join(dir, 'hoops.sqlite'),
      crazyGames: { gameId, origin },
    };
    let server = createServer({ config, verifyCrazyGames: verify, report: () => {} });
    t.after(() => server.stop());
    const address = await server.start();
    assert.ok(address && typeof address !== 'string');
    let url = 'http://127.0.0.1:' + address.port;
    const legacy = await fetch(url + '/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'sameuser', password: 'password123' }),
    });
    assert.equal(legacy.status, 200);
    const old = await legacy.json();
    assert.equal((await call(url, 'session', { token: 'invalid' })).status, 401);
    assert.equal(
      (await call(url, 'session', { token: await token('user1', 'sameuser', '999') })).status,
      401,
    );
    assert.equal(
      (
        await call(
          url,
          'session',
          { token: await token('user1', 'sameuser') },
          undefined,
          'https://unrelated.example',
        )
      ).status,
      403,
    );
    assert.equal((await call(url, 'profile', undefined, old.token)).status, 401);
    const preflight = await fetch(url + '/api/crazygames/session', {
      method: 'OPTIONS',
      headers: { Origin: origin },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);

    const identities = await Promise.all(
      ['user1', 'user2', 'user3', 'user4'].map(async (id, i) => {
        const response = await call(url, 'session', {
          token: await token(id, i === 0 ? 'sameuser' : 'player.' + i),
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('set-cookie'), null);
        const session = await response.json();
        assert.equal(session.profile.crazyGamesKey, undefined);
        assert.ok(session.profile.name.startsWith('cg.'));
        return session;
      }),
    );
    assert.notEqual(identities[0].profile.name, old.profile.name);
    const peers = await Promise.all(identities.map((s) => connect(url, s.token)));
    t.after(() => peers.forEach((p) => p.ws.close()));
    for (const p of peers.slice(0, 2)) p.send({ type: 'ranked', teamSize: 1 });
    await Promise.all(peers.slice(0, 2).map((p) => p.wait((m) => m.type === 'start')));
    peers[1].send({ type: 'leave' });
    await peers[0].wait((m) => m.type === 'reward');
    await peers[0].wait((m) => m.type === 'ended');
    const choice = await call(
      url,
      'story/choice',
      { index: 0, choice: 'learn' },
      identities[0].token,
    );
    assert.equal(choice.status, 200);
    assert.equal((await choice.json()).progress.choices[0], 'learn');
    const settings = { ...defaultSettings(), volume: 0.23 };
    const settingsResponse = await call(url, 'settings', { settings }, identities[0].token);
    assert.equal(settingsResponse.status, 200);
    const appearance = await call(url, 'appearance', { jersey: '#ff9933' }, identities[0].token);
    assert.equal(appearance.status, 200);
    // Four real sockets enter the separate two-player-team queue.
    for (const p of peers) p.send({ type: 'ranked', teamSize: 2 });
    const starts = await Promise.all(peers.map((p) => p.wait((m) => m.type === 'start')));
    assert.equal(starts[0].matchId, starts[3].matchId);
    // A direct leave may settle the match as a forfeit; verify the authoritative record.
    peers[3].send({ type: 'leave' });
    await Promise.all(peers.slice(0, 3).map((p) => p.wait((m) => m.type === 'reward')));
    const saved = await (await call(url, 'profile', undefined, identities[0].token)).json();
    assert.equal(saved.history.length, 1);
    assert.equal(saved.team.history.length, 1);
    // Private parties are server-managed and never settle Ranked results.
    peers[0].send({ type: 'friend-create', teamSize: 1 });
    const party = await peers[0].wait((m) => m.type === 'friend-lobby' && m.joinable);
    peers[1].send({ type: 'friend-join', lobby: party.lobby });
    const friendlyStarts = await Promise.all(
      peers.slice(0, 2).map((p) => p.wait((m) => m.type === 'start' && !m.ranked)),
    );
    assert.equal(friendlyStarts[0].matchId, friendlyStarts[1].matchId);
    peers[1].send({ type: 'leave' });
    await peers[0].wait(
      (m) =>
        m.type === 'state' && m.matchId === friendlyStarts[0].matchId && m.state.phase === 'over',
    );
    await peers[0].wait((m) => m.type === 'friend-lobby' && m.joinable && m.members.length === 1);
    peers[1].send({ type: 'friend-join', lobby: party.lobby });
    peers[0].send({ type: 'friend-ready' });
    const rematch = await Promise.all(
      peers
        .slice(0, 2)
        .map((p) =>
          p.wait((m) => m.type === 'start' && !m.ranked && m.matchId !== friendlyStarts[0].matchId),
        ),
    );
    assert.equal(rematch[0].matchId, rematch[1].matchId);
    peers[0].send({ type: 'leave' });
    await peers[1].wait(
      (m) => m.type === 'state' && m.matchId === rematch[0].matchId && m.state.phase === 'over',
    );
    peers[1].send({ type: 'leave' });
    // The four-player friendly lobby also uses the real fixed-tick simulation.
    peers[0].send({ type: 'friend-create', teamSize: 2 });
    const teamParty = await peers[0].wait((m) => m.type === 'friend-lobby' && m.teamSize === 2);
    for (const p of peers.slice(1)) p.send({ type: 'friend-join', lobby: teamParty.lobby });
    const teamFriendly = await Promise.all(
      peers.map((p) => p.wait((m) => m.type === 'start' && !m.ranked && m.teamSize === 2)),
    );
    assert.ok(teamFriendly.every((m) => m.matchId === teamFriendly[0].matchId));
    peers[3].send({ type: 'leave' });
    await peers[0].wait(
      (m) =>
        m.type === 'state' && m.matchId === teamFriendly[0].matchId && m.state.phase === 'over',
    );
    const afterFriend = await (await call(url, 'profile', undefined, identities[0].token)).json();
    assert.deepEqual(afterFriend.history, saved.history);
    assert.deepEqual(afterFriend.team.history, saved.team.history);
    assert.equal(afterFriend.hc, saved.hc);
    const original = await (
      await fetch(url + '/api/profile', { headers: { Authorization: 'Bearer ' + old.token } })
    ).json();
    assert.equal(original.history.length, 0);
    assert.equal(original.team.history.length, 0);
    for (const p of peers) p.ws.close();
    await server.stop();
    server = createServer({ config, verifyCrazyGames: verify, report: () => {} });
    const restarted = await server.start();
    assert.ok(restarted && typeof restarted !== 'string');
    url = 'http://127.0.0.1:' + restarted.port;
    const restored = await (
      await call(url, 'session', { token: await token('user1', 'renamed.user') })
    ).json();
    assert.equal(restored.profile.name, saved.name);
    assert.equal(restored.profile.displayName, 'renamed.user');
    assert.deepEqual(restored.profile.history, saved.history);
    assert.deepEqual(restored.profile.team.history, saved.team.history);
    assert.deepEqual(restored.profile.progress, saved.progress);
    assert.equal(restored.profile.settings.volume, 0.23);
    assert.equal(restored.profile.appearance.jersey, '#ff9933');
    const ladder = await (await call(url, 'leaderboard?mode=1')).json();
    assert.ok(
      ladder.leaders.some(
        (/** @type {{name:string,displayName?:string}} */ p) =>
          p.name === saved.name && p.displayName === 'renamed.user',
      ),
    );
  },
);

test('draft-style UUID can be configured but must exactly match a signed game ID', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: 'ingame-auth', alg: 'RS256' }],
  });
  const uuid = '11111111-2222-4333-8444-555555555555';
  const verify = createCrazyGamesVerifier(uuid, keys);
  const sign = (/** @type {string} */ gameId) =>
    new SignJWT({ gameId, userId: 'test-user', username: 'player.1' })
      .setProtectedHeader({ alg: 'RS256', kid: 'ingame-auth' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  assert.deepEqual(await verify(await sign(uuid)), { userId: 'test-user', username: 'player.1' });
  await assert.rejects(verify(await sign(gameId)));
});
