import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { Accounts } from '../accounts.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { readServerConfig } from '../server/config.mjs';

test('importing and constructing the service does not start Node resources', async (t) => {
  const temp = await mkdtemp(join(process.env.TMPDIR ?? '/tmp', 'street-hoops-import-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const dbFile = join(temp, 'db', 'hoops.sqlite');
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import assert from 'node:assert/strict';
       import { existsSync } from 'node:fs';
       import { createServer } from './server/bootstrap.mjs';
       const server = createServer();
       assert.equal(existsSync(process.env.DB_PATH), false);
       await server.stop();`,
    ],
    {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, HOST: '127.0.0.1', DB_PATH: dbFile },
      timeout: 5000,
    },
  );
});

test(
  'server starts on a temporary port, serves HTTP and WS, and closes SQLite and sockets',
  { timeout: 8000 },
  async (t) => {
    const temp = await mkdtemp(join(process.env.TMPDIR ?? '/tmp', 'street-hoops-start-'));
    t.after(() => rm(temp, { recursive: true, force: true }));
    const config = {
      ...readServerConfig({}),
      host: '127.0.0.1',
      port: 0,
      dbFile: join(temp, 'hoops.sqlite'),
    };
    /** @type {Accounts | undefined} */
    let accounts;
    const metrics = /** @type {any[]} */ ([]);
    const server = createServer({
      config,
      open: (file) => (accounts = new Accounts(file)),
      report: (line) => metrics.push(JSON.parse(line)),
    });
    t.after(() => server.stop());
    const startup = server.start();
    assert.equal(server.start(), startup);
    const address = await startup;
    assert.ok(address && typeof address !== 'string');
    assert.ok(accounts?.db.isOpen);
    const url = `http://127.0.0.1:${address.port}`;
    const readiness = await fetch(url + '/ready');
    assert.deepEqual(await readiness.json(), { ok: true });
    const health = await fetch(url + '/health');
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.rooms, 0);
    assert.equal(
      healthBody.release.schemaVersion,
      accounts.db.prepare('PRAGMA user_version').get()?.user_version,
    );
    const page = await fetch(url + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Street Hoops/i);
    const tag = page.headers.get('etag');
    assert.ok(tag);
    const cached = await fetch(url + '/index.html', { headers: { 'If-None-Match': tag } });
    assert.equal(cached.status, 304);
    assert.equal((await fetch(url + '/api/profile')).status, 401);
    assert.equal((await fetch(url + '/assets/models')).status, 410);
    assert.equal((await fetch(url + '/accounts.mjs')).status, 404);
    for (const route of [
      '/graphics/court-themes.js',
      '/shared/content/chapters.js',
      '/shared/content/drills.js',
      '/shared/content/moves.js',
    ]) {
      const module = await fetch(url + route);
      assert.equal(module.status, 200, route);
      assert.match(module.headers.get('content-type') ?? '', /javascript/);
      assert.match(await module.text(), /export const/);
    }

    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    const [greeting] = await once(socket, 'message', { signal: AbortSignal.timeout(2000) });
    assert.deepEqual(JSON.parse(greeting.data), {
      type: 'hello',
      protocol: 2,
      versions: [3, 2],
    });
    for (const [command, code] of [
      [{ type: 'input', input: { x: 2 } }, 'INVALID_COMMAND'],
      [{ type: 'declare-winner', winner: 0 }, 'UNKNOWN_COMMAND'],
    ]) {
      const error = once(socket, 'message', { signal: AbortSignal.timeout(2000) });
      socket.send(JSON.stringify(command));
      const [event] = await error;
      assert.equal(JSON.parse(event.data).code, code);
    }
    const pong = once(socket, 'message', { signal: AbortSignal.timeout(2000) });
    socket.send(JSON.stringify({ type: 'ping', t: 1 }));
    assert.deepEqual(JSON.parse((await pong)[0].data), { type: 'pong', t: 1 });
    const current = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    await once(current, 'message', { signal: AbortSignal.timeout(2000) });
    const handshake = once(current, 'message', { signal: AbortSignal.timeout(2000) });
    current.send(
      JSON.stringify({
        type: 'handshake',
        protocol: healthBody.release.protocolVersion,
        inputCursor: true,
      }),
    );
    assert.deepEqual(JSON.parse((await handshake)[0].data), { type: 'handshake-ok', protocol: 3 });
    current.close();

    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    const stop = server.stop();
    assert.equal(server.stop(), stop);
    await stop;
    const [shutdown] = await closed;
    assert.equal(shutdown.code, 1001);
    assert.equal(accounts?.db.isOpen, false);
    const metricsEvent = metrics.find((event) => event.event === 'server-stopped');
    assert.ok(metricsEvent);
    assert.ok(metricsEvent.tick.count > 0);
    assert.ok(metricsEvent.wsRxBytesPerSecond > 0);
    assert.ok(metricsEvent.wsTxBytesPerSecond > 0);
    assert.ok(metricsEvent.rssBytes > 0);
    assert.equal(metricsEvent.pending, 0);

    const replacement = createServer({
      config: { ...config, port: address.port },
      report: () => {},
    });
    t.after(() => replacement.stop());
    await replacement.start();
    assert.equal((await fetch(url + '/health')).status, 200);
  },
);

test(
  'web output serves build files and excludes hidden paths, sources, and external symlinks',
  { timeout: 8000 },
  async (t) => {
    const temp = await mkdtemp(join(process.env.TMPDIR ?? '/tmp', 'street-hoops-static-'));
    t.after(() => rm(temp, { recursive: true, force: true }));
    const built = join(temp, 'web');
    await mkdir(join(built, 'components'), { recursive: true });
    await writeFile(join(built, 'index.html'), '<title>Build output</title>');
    await writeFile(join(built, 'components', 'app.js'), 'export const buildComponent = 42;');
    await writeFile(join(built, '.private.js'), 'closed');
    await writeFile(join(temp, 'outside.js'), 'closed');
    await symlink(join(temp, 'outside.js'), join(built, 'external.js'));
    const server = createServer({
      config: {
        ...readServerConfig({}),
        webBase: built,
        host: '127.0.0.1',
        port: 0,
        dbFile: ':memory:',
      },
      report: () => {},
    });
    t.after(() => server.stop());
    const address = await server.start();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}`;
    assert.match(await (await fetch(url + '/')).text(), /Build output/);
    const component = await fetch(url + '/components/app.js');
    assert.match(component.headers.get('content-type') ?? '', /javascript/);
    assert.match(await component.text(), /buildComponent/);
    for (const target of [
      '/.private.js',
      '/external.js',
      '/accounts.mjs',
      '/components%2Fapp.js',
    ]) {
      assert.equal((await fetch(url + target)).status, 404, target);
    }
  },
);

test('development server serves the browser modules required by the game entry', async (t) => {
  const server = createServer({
    config: { ...readServerConfig({}), host: '127.0.0.1', port: 0, dbFile: ':memory:' },
    report: () => {},
  });
  t.after(() => server.stop());
  const address = await server.start();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  for (const module of [
    'app',
    'crazygames-lifecycle',
    'crazygames-user',
    'touch-input',
    'instant-replay',
  ]) {
    const response = await fetch(url + '/client/' + module + '.js');
    assert.equal(response.status, 200, module);
    assert.match(response.headers.get('content-type') ?? '', /javascript/);
  }
  assert.equal((await fetch(url + '/server/accounts/auth.mjs')).status, 404);
});
