import assert from 'node:assert/strict';
import test from 'node:test';
import { createAudioCues } from '../public/client/audio-cues.js';
import { normalizeInput } from '../public/client/input.js';
import { createLocalRuntime } from '../public/client/local-runtime.js';
import { createNavigation } from '../public/client/navigation.js';
import { createMatchSession } from '../public/client/match.js';
import { createRankedQueue } from '../public/client/ranked.js';
import { createSnapshotView } from '../public/client/snapshot-view.js';
import { createStorage } from '../public/client/storage.js';
import { createTransport } from '../public/client/transport.js';
import { emit } from '../public/shared/game/events.js';
import { blankInput, createGame, step } from '../public/simulation.js';

test('client storage works when accessing browser storage throws', () => {
  const storage = createStorage(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  assert.equal(storage.getItem('sh-settings'), null);
  storage.setItem('sh-settings', '{"quality":"low"}');
  assert.equal(storage.getItem('sh-settings'), '{"quality":"low"}');
  storage.removeItem('sh-settings');
  assert.equal(storage.getItem('sh-settings'), null);
});

test('client storage persists values and retains them if browser writes become unavailable', () => {
  const values = new Map([['sh-settings', 'original']]);
  let available = true;
  const storage = createStorage(() => ({
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (!available) throw new DOMException('Storage denied', 'SecurityError');
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  }));
  assert.equal(storage.getItem('sh-settings'), 'original');
  storage.setItem('sh-appearance', 'saved');
  assert.equal(values.get('sh-appearance'), 'saved');
  available = false;
  storage.setItem('sh-settings', 'temporary');
  assert.equal(storage.getItem('sh-settings'), 'temporary');
  assert.equal(values.get('sh-settings'), 'original');
  storage.removeItem('sh-appearance');
  assert.equal(storage.getItem('sh-appearance'), null);
});

test('an asynchronous response cannot reactivate a dismissed or replaced screen', () => {
  const navigation = createNavigation();
  const first = navigation.open('account');
  assert.equal(first(), true);
  const next = navigation.open('store');
  assert.equal(first(), false);
  assert.equal(next(), true);
  navigation.close();
  assert.equal(next(), false);
  assert.equal(navigation.kind, '');
});

test('ranked queue sends one command per search and discards late updates after cancel', () => {
  const queue = createRankedQueue(() => 123);
  const search = queue.begin(2, 'partner');
  assert.equal(search.started, 123);
  assert.deepEqual(queue.authenticated(), { type: 'ranked', teamSize: 2, partner: 'partner' });
  assert.equal(queue.authenticated(), null);
  queue.progress(3, 4);
  assert.equal(queue.current?.found, 3);
  queue.clear();
  queue.progress(4, 4);
  assert.equal(queue.current, null);
  assert.equal(queue.authenticated(), null);
});

test('match starts once, only accepts newer snapshots, and refreshes the same match on resume', () => {
  const match = createMatchSession();
  const matchId = 'ab'.repeat(24);
  const state = createGame({ seed: 33 });
  const first = { type: 'start', state, matchId, seq: 1, tick: 0 };
  assert.equal(match.start(first, 3), 'ignore');
  match.joined({ id: 0, token: 'abc', code: 'TEST' });
  assert.equal(match.start(first, 3), 'start');
  assert.deepEqual(match.inputCommand(blankInput()), {
    type: 'input',
    input: blankInput(),
    matchId,
    seq: 1,
  });
  assert.equal(match.start(first, 3), 'ignore');
  assert.equal(match.accepts({ ...first, seq: 3, tick: 4, state: { ...state, tick: 4 } }, 3), true);
  assert.equal(
    match.accepts({ ...first, seq: 2, tick: 3, state: { ...state, tick: 3 } }, 3),
    false,
  );
  assert.equal(match.start({ ...first, matchId: 'aa'.repeat(24), seq: 4 }, 3), 'ignore');
  assert.equal(
    match.start({ ...first, seq: 4, tick: 5, state: { ...state, tick: 5 } }, 3),
    'refresh',
  );
  match.joined({ id: 0, token: 'abc', code: 'TEST', inputSeq: 6 });
  assert.equal(match.inputCommand(blankInput()).seq, 7);
  match.clear();
  assert.deepEqual(match.inputCommand(blankInput()), { type: 'input', input: blankInput() });
  assert.equal(
    match.accepts({ ...first, seq: 5, tick: 6, state: { ...state, tick: 6 } }, 3),
    false,
  );
});

test('normalizes keyboard and gamepad, with keyboard priority per axis', () => {
  const pad = /** @type {Gamepad} */ (
    /** @type {unknown} */ ({
      axes: [-1, 0.1],
      buttons: Array.from({ length: 8 }, (_, index) => ({ pressed: index === 2 || index === 5 })),
    })
  );
  const input = normalizeInput(new Set(['KeyD']), { right: 'KeyD' }, pad);
  assert.equal(input.x, 1);
  assert.equal(input.z, 0);
  assert.equal(input.shoot, true);
  assert.equal(input.move, 'cross');
  assert.equal(normalizeInput(new Set(), {}, pad, 'spin').move, 'spin');
});

test('a late local frame runs a bounded fixed-tick budget with the same rules as direct stepping', () => {
  const state = createGame({ seed: 17, practice: true });
  const expected = structuredClone(state);
  const input = { ...blankInput(), x: 1 };
  let ticks = 0;
  const local = createLocalRuntime();
  const dropped = local.advance(state, 1, input, null, () => ticks++);
  assert.ok(dropped > 0);
  assert.ok(ticks > 0 && ticks < 60);
  for (let i = 0; i < ticks; i++) step(expected, [input, blankInput()]);
  assert.deepEqual(state, expected);
  local.reset();
  assert.equal(
    local.advance(state, 0, input, null, () => assert.fail('Unexpected tick')),
    0,
  );
});

test('snapshot smoothing never mutates the source and snaps at a possession boundary', () => {
  const view = createSnapshotView();
  const original = createGame({ seed: 19 });
  view.sample(original, 0, 100);
  const next = structuredClone(original);
  next.tick++;
  next.players[0].x += 2;
  const position = view.sample(next, 0, 116).players[0].x;
  assert.ok(position > original.players[0].x && position < next.players[0].x);
  assert.equal(next.players[0].x, original.players[0].x + 2);
  next.possession = 1 - original.possession;
  assert.deepEqual(view.sample(next, 0, 132), next);
});

test('audio emits a score once from structured totals, independently of notice text', () => {
  const { events, eventSeq, ...state } = createGame({ seed: 33 });
  /** @type {string[]} */
  const sounds = [];
  const audio = createAudioCues((sound) => sounds.push(sound));
  audio.reset(state);
  state.ball.owner = -1;
  state.event = 'BUCKET';
  audio.observe(state);
  assert.deepEqual(sounds, []);
  state.event = '任意の通知';
  state.score[0] += 2;
  audio.observe(state);
  audio.observe(structuredClone(state));
  assert.deepEqual(sounds, ['score']);
});

test('audio consumes each current game event once and resets at an authoritative snapshot', () => {
  const state = createGame();
  state.ball.owner = -1;
  const sounds = /** @type {string[]} */ ([]);
  const audio = createAudioCues((sound) => sounds.push(sound));
  audio.reset(state);
  emit(state, { type: 'ShotReleased', player: 0, perfect: true });
  emit(state, { type: 'ShotScored', player: 0, team: 0, points: 2 });
  audio.observe(state);
  audio.observe(structuredClone(state));
  assert.deepEqual(sounds, ['green', 'score']);
  const resumed = structuredClone(state);
  emit(resumed, { type: 'ShotScored', player: 0, team: 0, points: 3 });
  audio.reset(resumed);
  audio.observe(resumed);
  assert.deepEqual(sounds, ['green', 'score']);
});

/** @param {{handshakeMs?: number, url?: string|null, cookie?: boolean, account?: string}} [config] */
function transportHarness({
  handshakeMs = 50,
  url = 'ws://localhost/ws',
  cookie = false,
  account = '',
} = {}) {
  /** @type {{ readyState: number, send: (value: string) => void, close: () => void,
   * onmessage?: (event: MessageEvent) => void, onclose?: () => void }[]} */
  const sockets = [];
  /** @type {Record<string, unknown>[]} */
  const commands = [];
  /** @type {string[]} */
  const received = [];
  const transport = createTransport({
    url,
    token: () => '12'.repeat(32),
    cookieAuth: () => cookie,
    accountName: () => account,
    onReady: () => received.push('ready'),
    onDisconnect: () => received.push('disconnect'),
    onEvent: (event) => received.push(event.type),
    handshakeMs,
    createSocket() {
      const socket = {
        readyState: 1,
        /** @param {string} value */
        send(value) {
          commands.push(JSON.parse(value));
        },
        close() {
          socket.readyState = 3;
        },
      };
      sockets.push(socket);
      return /** @type {WebSocket} */ (/** @type {unknown} */ (socket));
    },
  });
  return { transport, sockets, commands, received };
}

test('transport negotiates v3, authenticates once, and ignores old-socket messages', async () => {
  const { transport, sockets, commands, received } = transportHarness();
  const ready = transport.connect();
  assert.equal(ready, transport.connect());
  const socket = sockets[0];
  assert.equal(transport.send({ type: 'input', input: blankInput() }), false);
  assert.deepEqual(commands, []);
  socket.onmessage?.(
    new MessageEvent('message', { data: '{"type":"hello","protocol":3,"versions":[3,2]}' }),
  );
  assert.deepEqual(commands, [{ type: 'handshake', protocol: 3, inputCursor: true }]);
  assert.equal(transport.send({ type: 'ping', t: 10 }), false);
  assert.equal(commands.length, 1);
  socket.onmessage?.(new MessageEvent('message', { data: '{"type":"handshake-ok","protocol":3}' }));
  await ready;
  assert.deepEqual(commands[1], { type: 'auth', token: '12'.repeat(32) });
  assert.equal(transport.send({ type: 'ping', t: 11 }), true);
  assert.deepEqual(commands[2], { type: 'ping', t: 11 });
  const command = { type: 'input', input: blankInput(), matchId: 'aa'.repeat(24), seq: 1 };
  assert.equal(transport.send(command), true);
  assert.deepEqual(commands[3], command);
  socket.onmessage?.(
    new MessageEvent('message', { data: '{"type":"authenticated","name":"player"}' }),
  );
  assert.deepEqual(received, ['ready', 'authenticated']);
  transport.close();
  socket.onmessage?.(
    new MessageEvent('message', { data: '{"type":"queue","found":2,"needed":2}' }),
  );
  socket.onclose?.();
  assert.deepEqual(received, ['ready', 'authenticated']);
});

test('transport distinguishes timeout, offline, cancellation and unsupported protocol', async () => {
  const { transport, sockets } = transportHarness();
  const stale = assert.rejects(transport.connect(), { code: 'UPDATE_REQUIRED' });
  sockets[0].onmessage?.(new MessageEvent('message', { data: '{"type":"hello","protocol":1}' }));
  await stale;
  const canceled = assert.rejects(transport.connect(), { code: 'CANCELED' });
  transport.close();
  await canceled;
  await assert.rejects(transport.connect(), { code: 'TIMEOUT' });
  const offline = transportHarness({ url: null });
  await assert.rejects(offline.transport.connect(), { code: 'OFFLINE' });
  assert.equal(offline.sockets.length, 0);
});

test('cookie transport authenticates only after handshake and never sends a bearer token', async () => {
  const { transport, sockets, commands } = transportHarness({ cookie: true, account: 'player' });
  const ready = transport.connect();
  const socket = sockets[0];
  socket.onmessage?.(
    new MessageEvent('message', { data: '{"type":"hello","protocol":3,"versions":[3,2]}' }),
  );
  assert.deepEqual(commands, [{ type: 'handshake', protocol: 3, inputCursor: true }]);
  socket.onmessage?.(new MessageEvent('message', { data: '{"type":"handshake-ok","protocol":3}' }));
  await ready;
  assert.deepEqual(commands[1], { type: 'auth', cookie: true, account: 'player' });
  assert.equal(
    commands.some((command) => Object.hasOwn(command, 'token')),
    false,
  );
  transport.close();
});

test('audio does not replay a bounce when a snapshot begins with the ball on the floor', () => {
  const state = createGame();
  const sounds = /** @type {string[]} */ ([]);
  state.ball.owner = 0;
  state.ball.y = 0.12;
  const audio = createAudioCues((sound) => sounds.push(sound));
  audio.reset(state);
  for (const height of [0.12, 0.22, 0.18, 0.21, 0.19]) {
    state.ball.y = height;
    audio.observe(state);
  }
  assert.deepEqual(sounds, []);
  state.ball.y = 0.4;
  audio.observe(state);
  state.ball.y = 0.12;
  audio.observe(state);
  assert.deepEqual(sounds, ['bounce']);
  state.ball.y = 0.4;
  audio.observe(state);
  state.ball.y = 0.12;
  audio.observe(state);
  assert.deepEqual(sounds, ['bounce']);
});
