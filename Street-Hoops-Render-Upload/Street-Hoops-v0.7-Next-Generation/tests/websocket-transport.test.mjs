import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { Accounts } from '../accounts.mjs';
import { createAccountServices } from '../server/account-services.mjs';
import { createServer } from '../server/bootstrap.mjs';
import { readServerConfig } from '../server/config.mjs';
import { createGameService } from '../server/game-service.mjs';
import { createWebSocketTransport } from '../server/websocket.mjs';

/** @param {import('node:test').TestContext} t */
async function application(t) {
  const app = createServer({
    config: { ...readServerConfig({}), host: '127.0.0.1', port: 0, dbFile: ':memory:' },
    report: () => {},
  });
  t.after(() => app.stop());
  const address = await app.start();
  assert.ok(address && typeof address !== 'string');
  return 'ws://127.0.0.1:' + address.port + '/ws';
}

/** @param {import('node:test').TestContext} t @param {string} url @param {{autoPong?: boolean}} [options] */
async function connect(t, url, options) {
  const socket = new WebSocket(url, options);
  t.after(() => socket.terminate());
  assert.equal((await receive(socket)).type, 'hello');
  return socket;
}

/** @param {WebSocket} socket */
async function receive(socket) {
  const [data] = await once(socket, 'message', { signal: AbortSignal.timeout(2000) });
  return JSON.parse(data.toString('utf8'));
}

/** @param {WebSocket} socket */
async function closeCode(socket) {
  const [code] = await once(socket, 'close', { signal: AbortSignal.timeout(3000) });
  return code;
}

test(
  'fragmented text, application errors and WebSocket ping, pong and close work',
  { timeout: 8000 },
  async (t) => {
    const socket = await connect(t, await application(t));
    let next = receive(socket);
    socket.send('{"type":"ping",', { fin: false });
    socket.send('"t":17}', { fin: true });
    assert.deepEqual(await next, { type: 'pong', t: 17 });

    next = receive(socket);
    socket.send('{');
    assert.equal((await next).code, 'INVALID_COMMAND');

    next = receive(socket);
    socket.send(JSON.stringify({ type: 'not-a-game-command' }));
    assert.equal((await next).code, 'UNKNOWN_COMMAND');

    const pong = once(socket, 'pong', { signal: AbortSignal.timeout(2000) });
    socket.ping('test');
    assert.equal((await pong)[0].toString(), 'test');

    const close = closeCode(socket);
    socket.close(1000);
    assert.equal(await close, 1000);
  },
);

test(
  'excess input, unsupported binary and invalid text close their own connection',
  { timeout: 8000 },
  async (t) => {
    const url = await application(t);
    const large = await connect(t, url);
    const tooBig = closeCode(large);
    large.send('a'.repeat(4500), { fin: false });
    large.send('b'.repeat(4500), { fin: true });
    assert.equal(await tooBig, 1009);

    const binary = await connect(t, url);
    const unsupported = closeCode(binary);
    binary.send(Buffer.from('ping'));
    assert.equal(await unsupported, 1003);

    const invalid = await connect(t, url);
    const badText = closeCode(invalid);
    invalid.send(Buffer.from([0xff]), { binary: false });
    assert.equal(await badText, 1007);

    const crowded = await connect(t, url);
    const limited = closeCode(crowded);
    for (let i = 0; i < 141; i++) crowded.send(JSON.stringify({ type: 'ping', t: i }));
    assert.equal(await limited, 1008);

    const normal = await connect(t, url);
    const result = receive(normal);
    normal.send('{"type":"ping","t":1}');
    assert.deepEqual(await result, { type: 'pong', t: 1 });
  },
);

test(
  'heartbeat reaps clients without pong and backpressure excludes a paused consumer',
  { timeout: 8000 },
  async (t) => {
    const accounts = new Accounts(':memory:');
    const service = createGameService(createAccountServices(accounts));
    /** @type {Parameters<typeof service.connect>[0] | undefined} */
    let transmit;
    /** @type {Parameters<typeof service.connect>[1]} */
    let available;
    const transport = createWebSocketTransport(
      {
        ...service,
        connect(send, isAvailable) {
          transmit = send;
          available = isAvailable;
          return service.connect(send, isAvailable);
        },
      },
      { received() {}, sent() {} },
      { pingEveryMs: 30, pongTimeoutMs: 400 },
    );
    const http = createHttpServer();
    http.on('upgrade', transport.upgrade);
    http.listen(0, '127.0.0.1');
    t.after(async () => {
      transport.close();
      await new Promise((resolve) => http.close(resolve));
      await accounts.close();
    });
    await once(http, 'listening');
    const address = http.address();
    assert.ok(address && typeof address !== 'string');
    const url = 'ws://127.0.0.1:' + address.port + '/ws';

    const unresponsive = await connect(t, url, { autoPong: false });
    const unresponsiveClosed = closeCode(unresponsive);
    await once(unresponsive, 'ping', { signal: AbortSignal.timeout(2000) });
    assert.equal(await unresponsiveClosed, 1006);

    const slow = await connect(t, url);
    const slowClosed = closeCode(slow);
    slow.pause();
    assert.ok(available && transmit);
    for (let i = 0; i < 512 && available(); i++) transmit({ payload: 'a'.repeat(16384) });
    assert.equal(available(), false);
    slow.resume();
    assert.equal(await slowClosed, 1006);
  },
);
