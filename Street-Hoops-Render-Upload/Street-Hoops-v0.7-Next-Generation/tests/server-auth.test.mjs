import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Accounts, AuthenticationBusy } from '../accounts.mjs';
import { createAccountServices } from '../server/account-services.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { createCommandRouter } from '../server/command-router.mjs';
import { readServerConfig } from '../server/config.mjs';
import { createGameService } from '../server/game-service.mjs';

test('async password work is bounded and duplicate registration has one winner', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());

  const jobs = Promise.allSettled(
    ['same_test', 'same_test', 'other_test', 'third_test'].map((name) =>
      accounts.login(name, 'local-test-password', true),
    ),
  );
  await assert.rejects(
    accounts.login('capacity_test', 'local-test-password', true),
    AuthenticationBusy,
  );
  const receipts = await jobs;
  assert.equal(receipts.filter((entry) => entry.status === 'fulfilled').length, 3);
  assert.match(
    receipts.find((entry) => entry.status === 'rejected')?.reason.message,
    /already exists/,
  );
  const signedIn = await accounts.login('same_test', 'local-test-password');
  assert.equal(await accounts.auth(signedIn.token), 'same_test');
  await assert.rejects(accounts.login('same_test', 'bad-test-password'), /Invalid credentials/);
});

test('expired credentials cannot control an existing game or be reused', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  const services = createAccountServices(accounts);
  const { token } = await services.auth.login('expire_test', 'local-test-password', true);
  const session = await services.auth.sessionFor(token);
  assert.ok(session);
  const game = createGameService(services);
  const commands = createCommandRouter(game.commands);
  const events = /** @type {any[]} */ ([]);
  const peer = game.connect((event) => events.push(event));
  await commands(peer, { type: 'auth', token }, Date.now());
  await commands(peer, { type: 'solo', kind: 'training', index: 'three' }, Date.now());
  assert.equal(game.countRooms(), 1);
  await commands(peer, { type: 'input', input: { x: 1 } }, session.expires);
  assert.equal(events.at(-1).code, 'INVALID_SESSION');
  assert.equal(game.countRooms(), 0);
  accounts.db.prepare('UPDATE sessions SET expires=?').run(Date.now() - 1);
  assert.equal(await accounts.auth(token), null);
  await commands(peer, { type: 'auth', token }, Date.now());
  assert.match(events.at(-1).message, /expired/);
});

test(
  'HTTP and WS reject foreign origins, and forwarded headers do not reset login limits',
  { timeout: 8000 },
  async (t) => {
    const config = { ...readServerConfig({}), host: '127.0.0.1', port: 0, dbFile: ':memory:' };
    const reports = /** @type {any[]} */ ([]);
    const server = createServer({ config, report: (line) => reports.push(JSON.parse(line)) });
    t.after(() => server.stop());
    const address = await server.start();
    assert.ok(address && typeof address !== 'string');
    const url = 'http://127.0.0.1:' + address.port;
    const denied = await fetch(url + '/api/leaderboard', {
      headers: { Origin: 'https://other.invalid' },
    });
    assert.equal(denied.status, 403);
    const refusedUpgrade = await new Promise((resolve, reject) => {
      const req = request(
        url + '/ws',
        {
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
            Origin: 'https://other.invalid',
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      req.on('error', reject);
      req.on('upgrade', (_response, socket) => {
        socket.destroy();
        reject(Error('Unexpected foreign-origin upgrade'));
      });
      req.end();
    });
    assert.equal(refusedUpgrade, 403);
    const register = await fetch(url + '/api/register', {
      method: 'POST',
      headers: { Origin: url, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'allowed_test', password: 'local-test-password' }),
    });
    assert.equal(register.status, 200);
    const { token } = await register.json();
    const authorization = { Authorization: 'Bearer ' + token };
    assert.equal((await fetch(url + '/api/profile', { headers: authorization })).status, 200);
    assert.equal(
      (await fetch(url + '/api/logout', { method: 'POST', headers: authorization })).status,
      200,
    );
    assert.equal((await fetch(url + '/api/profile', { headers: authorization })).status, 401);

    for (let attempt = 1; attempt <= 10; attempt++) {
      const res = await fetch(url + '/api/login', {
        method: 'POST',
        headers: { 'X-Forwarded-For': '192.0.2.' + attempt, 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(res.status, attempt === 10 ? 429 : 400);
      await res.arrayBuffer();
    }
    await server.stop();
    const finalReport = reports.find((event) => event.event === 'server-stopped');
    assert.equal(finalReport?.auth.count, 10);
    assert.ok(finalReport.auth.meanMs > 0);
    const recorded = JSON.stringify(reports);
    for (const secret of [token, 'allowed_test', 'local-test-password']) {
      assert.equal(recorded.includes(secret), false);
    }
  },
);
