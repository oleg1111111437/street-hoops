import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@libsql/client/http';
import { Accounts } from '../accounts.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { readServerConfig } from '../server/config.mjs';
import { TursoAccountsRepository } from '../server/accounts/turso-repository.mjs';
import { libsqlHttpServer } from './fixtures/libsql-http-server.mjs';

test(
  'HTTP accounts survive replacing the entire game server using a remote database; quota errors never fake success',
  { timeout: 20000 },
  async (t) => {
    const fixture = await libsqlHttpServer();
    t.after(() => fixture.close());
    const config = {
      ...readServerConfig({
        DATABASE_PROVIDER: 'turso',
        TURSO_DATABASE_URL: 'libsql://test.turso.io',
        TURSO_AUTH_TOKEN: 'test-only-token',
      }),
      host: '127.0.0.1',
      port: 0,
    };
    const start = () =>
      createServer({
        config,
        open: () =>
          new Accounts(
            new TursoAccountsRepository({
              ...config.turso,
              client: createClient({ url: fixture.url }),
            }),
          ),
        report: () => {},
      });
    let server = start();
    t.after(() => server.stop());
    let address = await server.start();
    assert.ok(address && typeof address !== 'string');
    let origin = `http://127.0.0.1:${address.port}`;
    let cookie = '';
    /** @param {string} route @param {object} body */
    const post = (route, body) =>
      fetch(origin + route, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          Cookie: cookie,
          'X-Account-Name': 'remote_player',
        },
        body: JSON.stringify(body),
      });
    const registered = await post('/api/account/register', {
      name: 'remote_player',
      email: 'remote@example.invalid',
      password: 'remote-local-password',
      remember: true,
    });
    assert.equal(registered.status, 200);
    cookie = registered.headers.get('set-cookie')?.split(';')[0] || '';
    assert.ok(cookie);
    const registeredData = await registered.json();
    const changed = await post('/api/appearance', { skin: '#a06642', hair: 'short', jersey: 17 });
    assert.equal(changed.status, 200);
    const settings = await post('/api/account/settings', {
      settings: { ...registeredData.profile.settings, volume: 0.35 },
    });
    assert.equal(settings.status, 200);
    const before = await (
      await fetch(origin + '/api/profile', { headers: { Cookie: cookie } })
    ).json();
    assert.equal(before.name, 'remote_player');
    assert.ok(before.profileVersion > registeredData.profile.profileVersion);
    await server.stop();
    server = start();
    address = await server.start();
    assert.ok(address && typeof address !== 'string');
    origin = `http://127.0.0.1:${address.port}`;
    const restored = await (
      await fetch(origin + '/api/account/session', { headers: { Cookie: cookie } })
    ).json();
    assert.deepEqual(restored.profile, before);
    assert.equal(restored.account.email, 'remote@example.invalid');
    fixture.faults.block = true;
    const unavailable = await post('/api/appearance', {
      skin: '#b07449',
      hair: 'short',
      jersey: 23,
    });
    assert.equal(unavailable.status, 503);
    const failure = await unavailable.json();
    assert.equal(failure.code, 'STORAGE_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(failure), /secret|turso\.io|SELECT|UPDATE/);
    fixture.faults.block = false;
    const unchanged = await (
      await fetch(origin + '/api/profile', { headers: { Cookie: cookie } })
    ).json();
    assert.deepEqual(unchanged, before);
    assert.equal((await post('/api/account/logout', {})).status, 200);
    const login = await post('/api/account/login', {
      identifier: 'remote@example.invalid',
      password: 'remote-local-password',
      remember: true,
    });
    assert.equal(login.status, 200);
    assert.deepEqual((await login.json()).profile, before);
  },
);
