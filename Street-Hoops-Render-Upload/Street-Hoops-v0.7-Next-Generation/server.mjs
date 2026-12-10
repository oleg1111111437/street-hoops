import { Accounts } from './accounts.mjs';
import { mkdirSync } from 'node:fs';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  createGame,
  step,
  blankInput,
  cleanInput,
  TYPES,
  aiInput,
  teamOf,
} from './public/simulation.js';
import { CHAPTERS, buildModifiers } from './public/progress.js';
import { DRILLS, startDrill, tickDrill } from './public/career.js';
import { loadReleaseInfo } from './server/release-info.mjs';
const base = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public'),
  rooms = new Map(),
  peers = new Set();
const builtWeb = process.env.STREET_HOOPS_WEB_BUILD === '1';
const webBase = builtWeb ? path.join(path.dirname(base), 'dist', 'web') : base;
const release = await loadReleaseInfo(builtWeb);
const builtWebFiles = new Set(['index.html', 'style.css', 'game.js']);
const PORT = Number(process.env.PORT) || 8080,
  HOST = process.env.HOST || '0.0.0.0';
const codes = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  newCode = () => {
    let c;
    do {
      c = Array.from(randomBytes(6), (v) => codes[v % codes.length]).join('');
    } while (rooms.has(c));
    return c;
  };
const token = () => randomBytes(24).toString('hex');
const allowedFiles = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/style.css': 'style.css',
  '/game.js': 'game.js',
  '/simulation.js': 'simulation.js',
  '/render.js': 'render.js',
  '/motion.js': 'motion.js',
  '/competitive.js': 'competitive.js',
  '/performance.js': 'performance.js',
  '/career.js': 'career.js',
  '/progress.js': 'progress.js',
};
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
const dbFile = process.env.DB_PATH || path.join(path.dirname(base), 'data', 'hoops.sqlite');
if (dbFile !== ':memory:') mkdirSync(path.dirname(dbFile), { recursive: true });
const accounts = new Accounts(dbFile),
  authRate = new Map();
function json(res, code, body) {
  res
    .writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    .end(JSON.stringify(body));
}
async function body(req) {
  let chunks = [],
    size = 0;
  for await (let c of req) {
    size += c.length;
    if (size > 16384) throw Error('Request too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
async function api(req, res, url) {
  try {
    let method = req.method,
      route = url.pathname,
      token = String(req.headers.authorization || '').replace(/^Bearer /, ''),
      name = accounts.auth(token);
    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
      json(res, 403, { error: 'Origin mismatch' });
      return;
    }
    if (route === '/api/leaderboard' && method === 'GET') {
      json(res, 200, { leaders: accounts.leaders(url.searchParams.get('mode') === '2' ? 2 : 1) });
      return;
    }
    if (['/api/register', '/api/login'].includes(route) && method === 'POST') {
      let key = req.socket.remoteAddress,
        now = Date.now(),
        limit = authRate.get(key) || { since: now, n: 0 };
      if (now - limit.since > 60000) limit = { since: now, n: 0 };
      authRate.set(key, limit);
      if (++limit.n > 10) {
        json(res, 429, { error: 'Too many login attempts' });
        req.resume();
        return;
      }
      let b = await body(req);
      json(res, 200, accounts.login(b.name, b.password, route === '/api/register'));
      return;
    }
    if (!name) {
      json(res, 401, { error: 'Sign in first' });
      req.resume();
      return;
    }
    if (route === '/api/profile' && method === 'GET') {
      json(res, 200, accounts.profile(name));
      return;
    }
    if (method === 'POST') {
      let b = await body(req);
      if (route === '/api/upgrade') {
        json(res, 200, accounts.upgradePlayer(name, b.key));
        return;
      }
      if (route === '/api/build') {
        json(res, 200, accounts.setBuild(name, b.type));
        return;
      }
      if (route === '/api/story/choice') {
        json(res, 200, accounts.chooseStory(name, b.index, b.choice));
        return;
      }
      if (route === '/api/buy') {
        json(res, 200, accounts.purchase(name, b.id));
        return;
      }
      if (route === '/api/equip/remove') {
        json(res, 200, accounts.unequip(name, b.slot));
        return;
      }
      if (route === '/api/appearance') {
        json(res, 200, accounts.cosmetic(name, b));
        return;
      }
      if (route === '/api/logout') {
        accounts.logout(token);
        for (let p of peers)
          if (p.account === name && p.authToken === token) {
            detach(p, true);
            p.account = null;
            p.authToken = null;
          }
        json(res, 200, { ok: true });
        return;
      }
    }
    json(res, 404, { error: 'Unknown endpoint' });
  } catch (e) {
    if (!res.headersSent && !res.destroyed)
      json(res, 400, { error: String(e.message).slice(0, 200) });
  }
}
const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (url.pathname === '/health') {
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ ok: true, rooms: rooms.size, release }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    await api(req, res, url);
    return;
  }
  if (url.pathname.startsWith('/assets')) {
    json(res, 410, { error: 'Custom models removed' });
    req.resume();
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405).end();
    return;
  }
  let file = allowedFiles[url.pathname];
  if (!file) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const data = await readFile(path.join(builtWebFiles.has(file) ? webBase : base, file));
    const etag = `"${createHash('sha256').update(data).digest('hex')}"`;
    const matches = req.headers['if-none-match']
      ?.split(',')
      .some((value) => ['*', etag, `W/${etag}`].includes(value.trim()));
    if (matches) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }).end();
      return;
    }
    res.writeHead(200, {
      ETag: etag,
      'Content-Type': mime[path.extname(file)],
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy':
        "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(500).end('Server error');
  }
});
function frame(data, opcode = 1) {
  let b = Buffer.isBuffer(data) ? data : Buffer.from(data),
    h;
  if (b.length < 126) {
    h = Buffer.from([0x80 | opcode, b.length]);
  } else if (b.length <= 65535) {
    h = Buffer.alloc(4);
    h[0] = 0x80 | opcode;
    h[1] = 126;
    h.writeUInt16BE(b.length, 2);
  } else {
    h = Buffer.alloc(10);
    h[0] = 0x80 | opcode;
    h[1] = 127;
    h.writeBigUInt64BE(BigInt(b.length), 2);
  }
  return Buffer.concat([h, b]);
}
function send(p, m) {
  if (p && !p.closed && !p.socket.destroyed) {
    if (p.socket.writableLength > 256 * 1024) {
      p.socket.destroy();
      return;
    }
    p.socket.write(frame(JSON.stringify(m)));
  }
}
function broadcast(r, m) {
  for (let p of r.slots) if (p?.peer) send(p.peer, m);
}
function status(r) {
  return {
    type: 'room',
    code: r.code,
    slots: r.slots.map((p) =>
      p
        ? {
            connected: !!p.peer,
            ready: p.ready,
            type: p.type,
            name: p.account || 'Guest',
            style: p.style,
          }
        : null,
    ),
    map: r.map,
    target: r.target,
    public: r.public,
    ranked: !!r.ranked,
    quick: !!r.quick,
    running: !!r.game,
    teamSize: r.teamSize || 1,
    solo: r.solo || null,
  };
}
function announce(r) {
  broadcast(r, status(r));
}
function settleRoom(r, winner, forfeit = false, leavers = []) {
  if (!r.ranked || !r.matchId || r.settled || !r.slots.every((s) => s?.account)) return;
  try {
    let active = r.slots.map((s) => s.activeTicks >= 120 && s.actions >= 2),
      names = r.slots.map((s) => s.account),
      result =
        r.teamSize === 2
          ? accounts.settleTeam(r.matchId, names, winner, r.game.score, {
              forfeit,
              active,
              leavers,
            })
          : accounts.settle(r.matchId, names, winner, r.game.score, { forfeit, active });
    r.settled = true;
    r.slots.forEach((s, i) => {
      s.reward = result[i];
      send(s.peer, { type: 'reward', ...result[i] });
    });
  } catch (e) {
    r.settled = true;
    console.error('Settlement failed', e);
    broadcast(r, { type: 'error', message: 'Ranked result could not be saved.' });
  }
}
function finishSolo(r) {
  if (r.settled || !r.solo) return;
  let p = r.game.players[0],
    kind = r.solo.kind,
    idx = r.solo.index,
    drill = r.drill;
  let passed =
      kind === 'story'
        ? r.game.winner === 0
        : drill
          ? drill.passed
          : r.game.winner === 0 && p.stats.steals + p.stats.blocks >= 1,
    summary = drill ? drill.summary : r.game.score.join('–');
  let grade = passed
    ? drill?.attempts
      ? drill.made === drill.attempts
        ? 'S'
        : 'A'
      : kind === 'story' && r.game.score[0] - r.game.score[1] >= 6
        ? 'S'
        : 'A'
    : drill?.made >= 2 || drill?.cone >= 4 || r.game.score[0] >= 7
      ? 'B'
      : drill?.made > 0 || drill?.cone > 2 || r.game.score[0] > 4
        ? 'C'
        : 'D';
  try {
    let result = accounts.finishSolo(
      r.matchId,
      r.slots[0].account,
      kind,
      idx,
      summary,
      passed,
      p.stats,
      grade,
      r.slots[0].activeTicks >= 120 || passed,
    );
    r.settled = true;
    r.slots[0].reward = result;
    send(r.slots[0].peer, { type: 'solo-result', ...result });
  } catch (e) {
    r.settled = true;
    send(r.slots[0].peer, { type: 'error', message: 'Progress could not be saved.' });
  }
}
function abandon(r, ids) {
  if (r.game && r.game.phase !== 'over' && r.ranked && !r.settled)
    settleRoom(r, 1 - teamOf(ids[0]), true, ids);
  for (let i of ids) r.slots[i] = null;
  r.game = null;
  for (let s of r.slots) if (s) s.ready = false;
  broadcast(r, { type: 'ended', reason: 'A player left the match.' });
}
function detach(p, explicit = false) {
  let r = p.room;
  if (!r) return;
  let slot = r.slots[p.id];
  if (slot?.peer === p) {
    if (explicit || (r.quick && !r.game) || r.solo) {
      if (r.game && r.ranked) abandon(r, [p.id]);
      else r.slots[p.id] = null;
    } else {
      slot.peer = null;
      slot.input = blankInput();
      slot.gone = Date.now();
    }
  }
  p.room = null;
  p.id = null;
  r.updated = Date.now();
  if (r.slots.every((s) => !s)) rooms.delete(r.code);
  else announce(r);
}
function join(p, r, id, type) {
  detach(p, true);
  let profile = p.account ? accounts.profile(p.account) : null,
    s = {
      peer: p,
      token: token(),
      ready: !!r.quick,
      input: blankInput(),
      type: profile?.progress?.type || (TYPES[type] ? type : 'balanced'),
      account: p.account || null,
      style: profile?.style || {},
      build: profile?.progress || null,
      gone: 0,
      activeTicks: 0,
      actions: 0,
    };
  r.slots[id] = s;
  p.room = r;
  p.id = id;
  send(p, { type: 'joined', id, token: s.token, code: r.code, quick: !!r.quick });
  announce(r);
}
function start(r) {
  if (r.slots.every((s) => s?.peer && s.ready) && (!r.game || r.game.phase === 'over')) {
    if (r.ranked && r.game) {
      broadcast(r, { type: 'error', message: 'Ranked matches require a new matchmaking search.' });
      return;
    }
    r.game = createGame({
      target: r.target,
      teamSize: r.teamSize,
      modifiers: r.slots.map((s) => (s.build ? buildModifiers(s.build, true) : null)),
      types: r.slots.map((s) => s.type),
      clock: r.clock,
      makeItTakeIt: r.makeItTakeIt,
      winByTwo: r.winByTwo,
      seed: randomBytes(4).readUInt32BE(0),
    });
    r.seq = 0;
    r.matchId = token();
    r.settled = false;
    for (let s of r.slots) {
      s.ready = false;
      s.input = blankInput();
      s.activeTicks = 0;
      s.actions = 0;
      s.lastInput = Date.now();
    }
    broadcast(r, {
      type: 'start',
      map: r.map,
      state: r.game,
      styles: r.slots.map((s) => s.style),
      ranked: !!r.ranked,
      quick: !!r.quick,
      teamSize: r.teamSize || 1,
    });
    announce(r);
  }
}
function pairRanked() {
  let now = Date.now();
  for (let size of [1, 2]) {
    let waiting = [...rooms.values()]
      .filter(
        (r) =>
          r.ranked &&
          r.quick &&
          !r.game &&
          (r.teamSize || 1) === size &&
          r.slots.filter(Boolean).length === 1 &&
          r.slots[0]?.peer,
      )
      .sort((a, b) => a.updated - b.updated);
    let used = new Set(),
      data = new Map(waiting.map((r) => [r, accounts.profile(r.slots[0].account)])),
      byName = new Map(waiting.map((r) => [data.get(r).name, r]));
    let rating = (p) => (size === 2 ? p.team.rp : p.rp);
    let limit = (r) => Math.min(600, 150 + (now - r.updated) / 200),
      ovrLimit = (r) => Math.min(39, 10 + (now - r.updated) / 2500),
      compatible = (x, y) => {
        let p = data.get(x),
          q = data.get(y);
        return (
          p.name !== q.name &&
          Math.abs(rating(p) - rating(q)) <= Math.min(limit(x), limit(y)) &&
          Math.abs(p.ovr - q.ovr) <= Math.min(ovrLimit(x), ovrLimit(y)) &&
          (size === 1
            ? accounts.pairCount(p.name, q.name)
            : accounts.teamPairCount(p.name, q.name)) < 3
        );
      };
    for (let a of waiting) {
      if (used.has(a) || !rooms.has(a.code)) continue;
      let sa = data.get(a),
        choices = waiting
          .filter((b) => b !== a && !used.has(b) && rooms.has(b.code) && compatible(a, b))
          .sort(
            (x, y) =>
              Math.abs(rating(data.get(x)) - rating(sa)) -
              Math.abs(rating(data.get(y)) - rating(sa)),
          );
      let found = [a],
        chosen = null;
      if (size === 1) {
        if (choices[0]) chosen = [a, choices[0]];
      } else {
        let available = (r) => r && !used.has(r) && rooms.has(r.code),
          mate = (r) => {
            let b = byName.get(r.partner);
            return available(b) && b.partner === data.get(r).name ? b : null;
          },
          canMate = (r, b) =>
            r !== b && available(b) && ((!r.partner && !b.partner) || mate(r) === b),
          mates = a.partner ? [mate(a)].filter(Boolean) : choices.filter((b) => canMate(a, b));
        for (let m of mates) {
          if (!canMate(a, m) || !compatible(a, m)) continue;
          found = [a, m];
          for (let b of choices) {
            if (b === m || !compatible(m, b)) continue;
            found = [a, m, b];
            let opp = choices.find(
              (c) => c !== m && c !== b && canMate(b, c) && compatible(m, c) && compatible(b, c),
            );
            if (opp) {
              chosen = [a, b, m, opp];
              break;
            }
          }
          if (chosen) break;
        }
      }
      if (!chosen) {
        let n = size === 2 ? Math.max(found.length, 1) : 1;
        send(a.slots[0].peer, { type: 'queue', found: n, needed: size * 2 });
        continue;
      }
      if (size === 2 && chosen.every((r) => !r.partner)) {
        let sorted = chosen
            .slice()
            .sort(
              (x, y) =>
                rating(data.get(x)) +
                data.get(x).ovr * 4 -
                rating(data.get(y)) -
                data.get(y).ovr * 4,
            ),
          mate = sorted[3 - sorted.indexOf(a)],
          opp = sorted.filter((r) => r !== a && r !== mate);
        chosen = [a, opp[0], mate, opp[1]];
      }
      chosen.forEach((r) => used.add(r));
      for (let i = 1; i < chosen.length; i++) join(chosen[i].slots[0].peer, a, i, 'balanced');
      start(a);
    }
  }
}
setInterval(() => {
  try {
    pairRanked();
  } catch (e) {
    console.error('Matchmaking error', e.message);
  }
}, 1000).unref();
function error(p, message) {
  send(p, { type: 'error', message });
}
function message(p, m) {
  if (!m || typeof m !== 'object') return;
  let now = Date.now();
  if (now - p.window > 1000) {
    p.window = now;
    p.count = 0;
  }
  if (++p.count > 140) {
    p.socket.destroy();
    return;
  }
  if (m.type === 'auth') {
    let name = accounts.auth(m.token);
    if (!name) {
      error(p, 'Account session expired');
      return;
    }
    if (p.room) {
      error(p, 'Leave the room before changing accounts');
      return;
    }
    p.account = name;
    p.authToken = m.token;
    send(p, { type: 'authenticated', name });
    return;
  }
  if (m.type === 'ping') {
    send(p, { type: 'pong', t: m.t });
    return;
  }
  if (m.type === 'leave') {
    detach(p, true);
    return;
  }
  if (m.type === 'resume') {
    let r = rooms.get(String(m.code || '').toUpperCase());
    let id = r?.slots.findIndex((s) => s && !s.peer && s.token === m.token);
    if (
      r?.ranked &&
      id >= 0 &&
      r.slots[id].account === p.account &&
      accounts.auth(p.authToken) === p.account
    ) {
      detach(p, true);
      let s = r.slots[id];
      s.peer = p;
      s.gone = 0;
      p.room = r;
      p.id = id;
      send(p, { type: 'joined', id, token: s.token, code: r.code, quick: !!r.quick });
      if (r.game)
        send(p, {
          type: 'start',
          map: r.map,
          state: r.game,
          styles: r.slots.map((s) => s?.style || {}),
          ranked: !!r.ranked,
          quick: !!r.quick,
          teamSize: r.teamSize || 1,
        });
      if (s.reward) send(p, { type: 'reward', ...s.reward });
      announce(r);
    } else error(p, 'Room session expired. Join again.');
    return;
  }
  if (['create', 'matchmake', 'quickplay', 'join'].includes(m.type)) {
    error(p, 'Online play is ranked only. Sign in and select Ranked 1v1 or 2v2.');
    return;
  }
  if (m.type === 'ranked') {
    if (!p.account || accounts.auth(p.authToken) !== p.account) {
      error(p, 'Sign in to enter ranked matchmaking');
      return;
    }
    if (p.room?.ranked && !p.room.game) {
      announce(p.room);
      return;
    }
    if (p.room?.game && p.room.game.phase !== 'over') {
      error(p, 'Finish or leave your current match first.');
      return;
    }
    if (
      [...rooms.values()].some(
        (r) => r !== p.room && r.ranked && r.slots.some((s) => s?.account === p.account),
      )
    ) {
      error(p, 'This account is already in a ranked room. Reconnect or leave it first.');
      return;
    }
    detach(p, true);
    if (rooms.size >= 200) {
      error(p, 'Server is full. Try again later.');
      return;
    }
    let size = m.teamSize === 2 ? 2 : 1,
      partner =
        size === 2
          ? String(m.partner || '')
              .trim()
              .toLowerCase()
          : '';
    if (partner && (!/^[a-z0-9_]{3,24}$/.test(partner) || partner === p.account)) {
      error(p, 'Enter a different valid teammate username.');
      return;
    }
    let r = {
      code: newCode(),
      teamSize: size,
      partner,
      slots: Array(size * 2).fill(null),
      public: true,
      ranked: true,
      quick: true,
      map: 'arena',
      target: 11,
      clock: 24,
      makeItTakeIt: false,
      winByTwo: true,
      game: null,
      updated: now,
      seq: 0,
    };
    rooms.set(r.code, r);
    join(p, r, 0, 'balanced');
    pairRanked();
    return;
  }
  if (m.type === 'solo') {
    if (!p.account || accounts.auth(p.authToken) !== p.account) {
      error(p, 'Sign in to save training and story progress');
      return;
    }
    if (p.room?.game && p.room.game.phase !== 'over' && !p.room.settled) {
      error(p, 'Finish or leave your current session first.');
      return;
    }
    if (
      [...rooms.values()].some((r) => r !== p.room && r.slots.some((s) => s?.account === p.account))
    ) {
      error(p, 'This account already has an active session.');
      return;
    }
    let profile = accounts.profile(p.account),
      kind = m.kind,
      index = m.index,
      ch = CHAPTERS[index],
      d = DRILLS[index];
    if (
      kind === 'story' &&
      (!Number.isInteger(index) ||
        !ch ||
        index > profile.progress.chapter ||
        !profile.progress.choices[index])
    ) {
      error(p, 'Select an unlocked chapter and a story choice.');
      return;
    }
    if (
      (kind === 'training' && !Object.hasOwn(DRILLS, index)) ||
      !['story', 'training'].includes(kind)
    ) {
      error(p, 'Unknown training session');
      return;
    }
    detach(p, true);
    if (rooms.size >= 200) {
      error(p, 'Server is full');
      return;
    }
    let story = kind === 'story',
      practice = !story && !['match', 'team'].includes(d.kind),
      size = story ? ch.teamSize : d.kind === 'team' ? 2 : 1,
      map = story ? ch.map : 'arena',
      difficulty = story ? ch.difficulty : 'normal';
    let r = {
      code: newCode(),
      slots: [null],
      ranked: false,
      quick: false,
      solo: { kind, index },
      teamSize: size,
      map,
      game: null,
      updated: now,
      seq: 0,
      difficulty,
      matchId: token(),
      settled: false,
    };
    rooms.set(r.code, r);
    join(p, r, 0, 'balanced');
    let types = [profile.progress.type, story ? ch.type : 'balanced', 'playmaker', 'defender'];
    r.game = createGame({
      teamSize: size,
      target: 11,
      types,
      modifiers: [buildModifiers(profile.progress, false)],
      practice,
      practiceSpot: practice ? d.spot : undefined,
      makeItTakeIt: profile.progress.choices[index] === 'challenge',
      seed: randomBytes(4).readUInt32BE(0),
    });
    if (!story && d.kind !== 'match') r.drill = startDrill(index);
    if (story) {
      r.game.phase = 'intro';
      r.game.pause = 3;
      r.game.event = 'CHAPTER ' + (index + 1) + ' · ' + ch.name.toUpperCase();
      r.game.eventT = 3.1;
    }
    send(p, {
      type: 'start',
      map,
      state: r.game,
      styles: [
        profile.style,
        { jersey: '#e18f47', trim: '#fcddaf' },
        { jersey: profile.style.jersey, trim: profile.style.trim },
        { jersey: '#e18f47', trim: '#fcddaf' },
      ],
      ranked: false,
      solo: r.solo,
      teamSize: size,
    });
    return;
  }
  let r = p.room,
    s = r?.slots[p.id];
  if (!r || !s || s.peer !== p) {
    error(p, 'Join a room first.');
    return;
  }
  if (m.type === 'skip-intro' && r.solo?.kind === 'story' && r.game?.phase === 'intro') {
    r.game.pause = 0;
    return;
  }
  if (m.type === 'ready') {
    if (r.quick) {
      error(p, 'Ranked matches start automatically. Use Ranked 1v1 to find your next opponent.');
      return;
    }
    s.ready = !!m.ready;
    announce(r);
    start(r);
  } else if (m.type === 'input' && r.game) {
    let input = cleanInput(m.input);
    if (
      ['shoot', 'steal', 'block', 'screen', 'pass'].some((k) => input[k] && !s.input[k]) ||
      (input.move && input.move !== s.input.move)
    )
      s.actions++;
    s.input = input;
    s.lastInput = now;
  }
}
server.on('upgrade', (req, socket, head) => {
  let key = req.headers['sec-websocket-key'],
    origin = req.headers.origin;
  let validOrigin = false;
  try {
    validOrigin = !origin || new URL(origin).host === req.headers.host;
  } catch {}
  if (
    req.url !== '/ws' ||
    !validOrigin ||
    req.headers.upgrade?.toLowerCase() !== 'websocket' ||
    req.headers['sec-websocket-version'] !== '13' ||
    typeof key !== 'string' ||
    !/^[A-Za-z0-9+/]{22}==$/.test(key) ||
    peers.size >= 400
  ) {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  let accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.setNoDelay(true);
  socket.setTimeout(90000, () => socket.destroy());
  let p = {
    socket,
    closed: false,
    room: null,
    id: null,
    buffer: Buffer.alloc(0),
    window: Date.now(),
    count: 0,
  };
  peers.add(p);
  let cleanup = () => {
    if (p.closed) return;
    p.closed = true;
    peers.delete(p);
    detach(p);
  };
  socket.on('error', cleanup);
  socket.on('close', cleanup);
  function data(chunk) {
    if (p.closed) return;
    if (p.buffer.length + chunk.length > 65536) {
      socket.destroy();
      return;
    }
    p.buffer = Buffer.concat([p.buffer, chunk]);
    while (p.buffer.length >= 2) {
      let b = p.buffer,
        fin = !!(b[0] & 128),
        op = b[0] & 15,
        masked = !!(b[1] & 128),
        len = b[1] & 127,
        off = 2;
      if (!fin || !masked || b[0] & 112 || ![1, 8, 9, 10].includes(op)) {
        socket.destroy();
        return;
      }
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        socket.destroy();
        return;
      }
      if (len > 8192 || (op >= 8 && len > 125)) {
        socket.destroy();
        return;
      }
      if (b.length < off + 4 + len) return;
      let mask = b.subarray(off, off + 4),
        payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      p.buffer = b.subarray(off + 4 + len);
      for (let i = 0; i < len; i++) payload[i] ^= mask[i % 4];
      if (op === 8) {
        socket.end(frame(payload, 8));
        return;
      }
      if (op === 9) {
        socket.write(frame(payload, 10));
        continue;
      }
      if (op === 10) continue;
      try {
        message(p, JSON.parse(payload.toString('utf8')));
      } catch {
        error(p, 'Invalid message.');
      }
    }
  }
  socket.on('data', data);
  if (head.length) data(head);
  send(p, { type: 'hello', protocol: 2 });
});
let last = performance.now(),
  acc = 0;
setInterval(() => {
  let now = performance.now();
  acc = Math.min(0.15, acc + (now - last) / 1000);
  last = now;
  while (acc >= 1 / 60) {
    acc -= 1 / 60;
    let wall = Date.now();
    for (let r of rooms.values()) {
      if (!r.game || r.settled || !r.slots.every((s) => s?.peer) || r.game.phase === 'over')
        continue;
      for (let s of r.slots) if (wall - (s.lastInput || wall) > 500) s.input = blankInput();
      for (let s of r.slots)
        if (
          r.game.phase === 'play' &&
          (s.input.x ||
            s.input.z ||
            s.input.shoot ||
            s.input.stance ||
            s.input.move ||
            s.input.steal ||
            s.input.block ||
            s.input.pass ||
            s.input.screen)
        )
          s.activeTicks++;
      let inputs = r.slots.map((s) => s.input);
      if (r.solo)
        for (let i = 1; i < r.game.players.length; i++)
          inputs.push(r.game.practice ? blankInput() : aiInput(r.game, i, r.difficulty));
      step(r.game, inputs);
      if (r.solo && r.drill) {
        tickDrill(r.drill, r.game);
        if (r.drill.done) {
          r.game.phase = 'over';
          r.game.winner = r.drill.passed ? 0 : 1;
          finishSolo(r);
        }
      }
      if (r.game.phase === 'over') {
        if (r.drill && !r.drill.done) {
          r.drill.done = true;
          r.drill.passed = false;
          r.drill.summary = 'Match finished before the drill objective';
        }
        if (r.solo) finishSolo(r);
        else settleRoom(r, r.game.winner);
      }
      if (++r.seq % 3 === 0 || r.game.phase === 'over')
        broadcast(r, { type: 'state', state: r.game, seq: r.seq, drill: r.drill || null });
    }
  }
}, 8);
setInterval(() => {
  let now = Date.now();
  for (let r of rooms.values()) {
    let expired = [];
    for (let i = 0; i < r.slots.length; i++) {
      let s = r.slots[i];
      if (s && !s.peer && now - s.gone > 45000) expired.push(i);
    }
    if (expired.length) {
      if (r.ranked && r.game) abandon(r, expired);
      else for (let i of expired) r.slots[i] = null;
      announce(r);
    }
    if (!r.slots.some(Boolean)) rooms.delete(r.code);
  }
  for (let [k, v] of authRate) if (now - v.since > 60000) authRate.delete(k);
}, 5000).unref();
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(PORT, HOST, () => console.log(`Street Hoops running at http://localhost:${PORT}`));
