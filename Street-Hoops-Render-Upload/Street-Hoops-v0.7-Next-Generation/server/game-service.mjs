import { TEAM_COUNT } from '../public/shared/game/roster.js';
import { randomBytes } from 'node:crypto';
import { createGame, step, blankInput, aiInput, teamOf } from '../public/simulation.js';
import { DEFAULT_SHOT_CLOCK, DEFAULT_TARGET, DT } from '../public/shared/game/config.js';
import { buildModifiers } from '../public/progress.js';
import { tickDrill } from '../public/shared/training.js';
import { LEGACY_PROTOCOL, wireErrors } from '../public/shared/protocol.js';
import { matchEventForWire } from './state-snapshot.mjs';
import { planSolo } from './solo-service.mjs';
import { RESULT_REPLAY_WINDOW } from './accounts/settlements.mjs';
import { matchQueuedPlayers } from './matchmaking-service.mjs';

/** @typedef {ReturnType<typeof import('./account-services.mjs').createAccountServices>} AccountServices */

/** @param {AccountServices} dependencies */
export function createGameService({ auth, economy }) {
  /** @typedef {ReturnType<AccountServices['economy']['profile']>} Profile */
  /** @typedef {Omit<ReturnType<typeof createGame>, 'winner'> & { winner: number|null }} Game */
  /** @typedef {ReturnType<typeof import('../public/shared/training.js').startDrill>} Drill */
  /**
   * @typedef {object} Peer
   * @property {(event: unknown, shared?: boolean) => void} transmit
   * @property {() => boolean} available
   * @property {boolean} closed
   * @property {number} protocol
   * @property {string} account
   * @property {string|null} authToken
   * @property {number} authExpires
   * @property {MatchSession|null} room
   * @property {number|null} id
   * @property {{ code: string, id: number, stateSent: boolean }|null} [result]
   */
  /**
   * @typedef {object} QueueEntry
   * @property {string} code
   * @property {string} token
   * @property {'queued'|'reserved'|'cancelled'} phase
   * @property {Peer} peer
   * @property {number} size
   * @property {string} partner
   * @property {number} joinedAt
   * @property {Profile} profile
   */
  /**
   * @typedef {object} MatchSession
   * @property {string} code
   * @property {string} matchId
   * @property {'playing'|'reconnecting'|'finalizing'|'closed'} phase
   * @property {ReturnType<typeof makeSlot>[]} slots
   * @property {Game} game
   * @property {string} map
   * @property {number} seq
   * @property {number} teamSize
   * @property {boolean} ranked
   * @property {boolean} quick
   * @property {Profile['style'][]} styles
   * @property {{ kind: 'story'|'training', index: number|string }} [solo]
   * @property {Drill} [drill]
   * @property {string} [difficulty]
   */
  /** @typedef {import('./accounts/settlements.mjs').ResultPayload} ResultPayload */
  /**
   * @typedef {object} Outcome
   * @property {string} code
   * @property {'settlement-pending'|'closed'} phase
   * @property {ResultPayload} payload
   * @property {string[]} tokens
   * @property {ReturnType<typeof startMessage>} start
   * @property {ReturnType<typeof stateMessage>} finalState
   * @property {number} retryAt
   * @property {number} delay
   * @property {number} expires
   * @property {boolean} journaled
   * @property {ReturnType<typeof persistResult>|null} receipt
   */
  const /** @type {Map<string, MatchSession>} */
    rooms = new Map(),
    /** @type {Map<string, QueueEntry>} */
    rankedQueue = new Map(),
    /** @type {Map<string, Outcome>} */
    pendingResults = new Map(),
    /** @type {Map<string, Outcome>} */
    closedResults = new Map(),
    peers = new Set();
  const keyActions = /** @type {const} */ (['shoot', 'steal', 'block', 'screen', 'pass']);
  const RECONNECT_GRACE = 45000;
  const SESSION_LIMIT = 200;
  const CLOSED_RESULT_LIMIT = 400;
  const RETRY_MIN_DELAY = 250;
  const RETRY_MAX_DELAY = 5000;
  const rankedOptions = {
    map: 'arena',
    target: DEFAULT_TARGET,
    clock: DEFAULT_SHOT_CLOCK,
    makeItTakeIt: false,
    winByTwo: true,
  };
  const codes = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    newCode = () => {
      let c = '';
      do {
        c = Array.from(randomBytes(6), (v) => codes[v % codes.length]).join('');
      } while (
        rooms.has(c) ||
        pendingResults.has(c) ||
        closedResults.has(c) ||
        [...rankedQueue.values()].some((entry) => entry.code === c)
      );
      return c;
    };
  const token = () => randomBytes(24).toString('hex');
  /** @param {Peer | null | undefined} peer @param {unknown} event */
  function send(peer, event) {
    if (peer && !peer.closed) peer.transmit(matchEventForWire(event, peer.protocol));
  }

  /**
   * @param {(event: unknown, shared?: boolean) => void} transmit
   * @param {() => boolean} [available]
   * @returns {Peer}
   */
  function connect(transmit, available = () => true) {
    const peer = {
      transmit,
      available,
      protocol: LEGACY_PROTOCOL,
      closed: false,
      room: null,
      id: null,
      account: '',
      authToken: null,
      authExpires: 0,
    };
    peers.add(peer);
    return peer;
  }

  /** @param {Peer} peer */
  function disconnect(peer) {
    peer.closed = true;
    peers.delete(peer);
    detach(peer);
  }
  function broadcast(r, m) {
    const eventsByProtocol = new Map();
    for (const slot of r.slots) {
      const peer = slot?.peer;
      if (!peer || peer.closed) continue;
      let event = eventsByProtocol.get(peer.protocol);
      if (!event) {
        event = matchEventForWire(m, peer.protocol);
        eventsByProtocol.set(peer.protocol, event);
      }
      peer.transmit(event, true);
    }
  }
  function status(r) {
    return {
      type: 'room',
      code: r.code,
      slots: r.slots.map((p) =>
        p
          ? {
              connected: !!p.peer,
              ready: !!p.ready,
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
  /** @param {MatchSession} r @param {number} winner @param {number[]} leavers */
  function rankedResult(r, winner, leavers) {
    return Object.freeze({
      kind: /** @type {const} */ ('ranked'),
      id: r.matchId,
      teamSize: r.teamSize,
      names: Object.freeze(r.slots.map((s) => s.account)),
      winner,
      score: Object.freeze([...r.game.score]),
      forfeit: leavers.length > 0,
      active: Object.freeze(r.slots.map((s) => s.activeTicks >= 120 && s.actions >= 2)),
      leavers: Object.freeze([...leavers]),
    });
  }
  /** @param {MatchSession} r @param {NonNullable<MatchSession['solo']>} solo */
  function soloResult(r, solo) {
    const player = r.game.players[0],
      { kind, index } = solo,
      drill = r.drill;
    const passed =
      kind === 'story'
        ? r.game.winner === 0
        : drill
          ? drill.passed
          : r.game.winner === 0 && player.stats.steals + player.stats.blocks >= 1;
    const summary = drill ? drill.summary : r.game.score.join('–');
    const grade = passed
      ? drill?.attempts
        ? drill.made === drill.attempts
          ? 'S'
          : 'A'
        : kind === 'story' && r.game.score[0] - r.game.score[1] >= 6
          ? 'S'
          : 'A'
      : (drill?.made ?? 0) >= 2 || (drill?.cone ?? 0) >= 4 || r.game.score[0] >= 7
        ? 'B'
        : (drill?.made ?? 0) > 0 || (drill?.cone ?? 0) > 2 || r.game.score[0] > 4
          ? 'C'
          : 'D';
    return Object.freeze({
      kind,
      id: r.matchId,
      names: Object.freeze([r.slots[0].account]),
      index,
      summary,
      passed,
      stats: Object.freeze({ ...player.stats }),
      grade,
      engaged: r.slots[0].activeTicks >= 120 || passed,
    });
  }
  /** @param {ResultPayload} result */
  function persistResult(result) {
    if (result.kind === 'ranked') {
      const { id, names, winner, score, forfeit, active, leavers } = result;
      return result.teamSize === 2
        ? economy.settleTeam(id, names, winner, score, { forfeit, active, leavers })
        : economy.settle(id, names, winner, score, { forfeit, active, leavers });
    }
    const { id, names, kind, index, summary, passed, stats, grade, engaged } = result;
    return [economy.finishSolo(id, names[0], kind, index, summary, passed, stats, grade, engaged)];
  }
  /** @param {Peer} peer @param {Pick<Outcome, 'receipt'|'payload'|'finalState'>} outcome */
  function deliverResult(peer, outcome) {
    const subscription = peer.result;
    if (!subscription) return;
    const { receipt, payload, finalState } = outcome;
    if (receipt) {
      const { id } = subscription;
      const type = payload.kind === 'ranked' ? 'reward' : 'solo-result';
      send(peer, { type, ...receipt[id] });
      if (payload.kind === 'ranked' && payload.forfeit && !payload.leavers.includes(id)) {
        send(peer, { type: 'ended', reason: 'A player left the match.' });
        return;
      }
    }
    if (!subscription.stateSent) {
      send(peer, finalState);
      subscription.stateSent = true;
    }
  }
  /** @param {Outcome} outcome @param {number} now */
  function attemptSettlement(outcome, now) {
    try {
      if (!outcome.journaled) {
        const { code, tokens, start, finalState } = outcome;
        economy.stageResult(outcome.payload, { code, tokens, start, finalState });
        outcome.journaled = true;
      }
      outcome.receipt = persistResult(outcome.payload);
    } catch {
      if (outcome.delay !== RETRY_MAX_DELAY) {
        console.error(JSON.stringify({ event: 'settlement-pending' }));
      }
      outcome.retryAt = now + outcome.delay;
      outcome.delay = Math.min(outcome.delay * 2, RETRY_MAX_DELAY);
      if (outcome.journaled) {
        for (const peer of peers) {
          if (peer.result?.code === outcome.code) deliverResult(peer, outcome);
        }
      }
      return;
    }
    pendingResults.delete(outcome.code);
    outcome.phase = 'closed';
    outcome.expires = now + RESULT_REPLAY_WINDOW;
    closedResults.set(outcome.code, outcome);
    if (closedResults.size > CLOSED_RESULT_LIMIT) {
      const oldest = closedResults.keys().next();
      if (!oldest.done) closedResults.delete(oldest.value);
    }
    for (const peer of peers) {
      if (peer.result?.code === outcome.code) deliverResult(peer, outcome);
    }
  }
  /** @param {MatchSession} r @param {number} winner @param {number[]} leavers */
  function finalize(r, winner, leavers = []) {
    if (r.phase !== 'playing' && r.phase !== 'reconnecting') return;
    r.phase = 'finalizing';
    const payload = r.solo ? soloResult(r, r.solo) : rankedResult(r, winner, leavers);
    r.game.phase = 'over';
    r.game.winner = winner;
    /** @type {Outcome} */
    const outcome = {
      code: r.code,
      phase: 'settlement-pending',
      payload,
      tokens: r.slots.map((slot) => slot.token),
      start: startMessage(r),
      finalState: stateMessage(r, ++r.seq),
      delay: RETRY_MIN_DELAY,
      retryAt: Date.now(),
      receipt: null,
      journaled: false,
      expires: 0,
    };
    r.slots.forEach((slot, id) => {
      if (slot.peer && !slot.peer.closed) {
        slot.peer.result = { code: r.code, id, stateSent: false };
      }
    });
    pendingResults.set(r.code, outcome);
    closeRoom(r);
    attemptSettlement(outcome, outcome.retryAt);
  }
  function closeRoom(r) {
    r.phase = 'closed';
    rooms.delete(r.code);
    for (const slot of r.slots) {
      if (slot.peer) {
        slot.peer.room = null;
        slot.peer.id = null;
      }
    }
    r.slots.length = 0;
  }
  function cancelSearch(p) {
    const entry = rankedQueue.get(p.account);
    if (!entry || entry.peer !== p || entry.phase !== 'queued') return;
    entry.phase = 'cancelled';
    rankedQueue.delete(p.account);
  }
  function detach(p, explicit = false) {
    cancelSearch(p);
    const r = p.room;
    if (!r) return;
    const slot = r.slots[p.id];
    if (r.solo) {
      closeRoom(r);
    } else if (explicit) {
      finalize(r, 1 - teamOf(p.id), [p.id]);
    } else {
      slot.peer = null;
      slot.input = blankInput();
      slot.gone = Date.now();
      r.phase = 'reconnecting';
      p.room = null;
      p.id = null;
      announce(r);
    }
  }
  /** @param {Peer} peer @param {Profile} profile */
  function makeSlot(peer, profile, connectionToken = token()) {
    return {
      peer: /** @type {Peer|null} */ (peer),
      token: connectionToken,
      input: blankInput(),
      type: profile.progress.type,
      account: peer.account,
      style: profile.style,
      build: profile.progress,
      gone: 0,
      activeTicks: 0,
      actions: 0,
      lastInput: Date.now(),
    };
  }
  /** @param {Peer} peer @param {string} code @param {number} id @param {string} connectionToken @param {boolean} quick */
  function joined(peer, code, id, connectionToken, quick) {
    send(peer, { type: 'joined', id, token: connectionToken, code, quick });
  }
  /** @param {QueueEntry} entry */
  function announceSearch(entry) {
    const { peer, code, size, profile } = entry;
    send(
      peer,
      status({
        ...rankedOptions,
        code,
        slots: [
          {
            peer,
            account: peer.account,
            type: profile.progress.type,
            style: profile.style,
            ready: true,
          },
          ...Array(size * TEAM_COUNT - 1).fill(null),
        ],
        public: true,
        ranked: true,
        quick: true,
        teamSize: size,
      }),
    );
  }
  /** @param {MatchSession} r @param {number} seq */
  function stateMessage(r, seq) {
    return {
      type: 'state',
      state: r.game,
      seq,
      drill: r.drill || null,
      cursor: { matchId: r.matchId, seq, tick: r.game.tick },
    };
  }
  /** @param {MatchSession} r */
  function startMessage(r) {
    return {
      type: 'start',
      cursor: { matchId: r.matchId, seq: r.seq, tick: r.game.tick },
      map: r.map,
      state: r.game,
      styles: r.styles,
      ranked: !!r.ranked,
      ...(r.solo ? { solo: r.solo } : { quick: !!r.quick }),
      teamSize: r.teamSize,
    };
  }
  /** @param {QueueEntry[]} entries @param {number} teamSize */
  function startRanked(entries, teamSize) {
    if (!entries.every((entry) => entry.phase === 'queued' && !entry.peer.closed)) return;
    const slots = entries.map((entry, id) =>
      makeSlot(entry.peer, economy.profile(entry.peer.account), id === 0 ? entry.token : undefined),
    );
    const game = createGame({
      ...rankedOptions,
      teamSize,
      modifiers: slots.map((slot) => buildModifiers(slot.build, true)),
      types: slots.map((slot) => slot.type),
      seed: randomBytes(4).readUInt32BE(0),
    });
    /** @type {MatchSession & typeof rankedOptions & { public: boolean }} */
    const r = {
      ...rankedOptions,
      code: entries[0].code,
      matchId: token(),
      slots,
      styles: slots.map((slot) => slot.style),
      game,
      public: true,
      ranked: true,
      quick: true,
      teamSize,
      phase: 'playing',
      seq: 0,
    };
    for (const entry of entries) entry.phase = 'reserved';
    rooms.set(r.code, r);
    entries.forEach((entry, id) => {
      rankedQueue.delete(entry.peer.account);
      entry.peer.room = r;
      entry.peer.id = id;
    });
    slots.forEach((slot, id) => {
      if (id > 0 && slot.peer) joined(slot.peer, r.code, id, slot.token, true);
    });
    broadcast(r, startMessage(r));
    announce(r);
  }
  function pairRanked() {
    matchQueuedPlayers(
      rankedQueue.values(),
      economy,
      Date.now(),
      (entry, found, needed) => send(entry.peer, { type: 'queue', found, needed }),
      startRanked,
    );
  }
  /** @param {string} account */
  function pendingFor(account) {
    return [...pendingResults.values()].find((outcome) => outcome.payload.names.includes(account));
  }
  function serverFull() {
    return rooms.size + rankedQueue.size + pendingResults.size >= SESSION_LIMIT;
  }
  /** @param {Peer} p */
  function otherSession(p) {
    const queued = rankedQueue.get(p.account);
    return (
      (queued && queued.peer !== p) ||
      [...rooms.values()].some((r) => r !== p.room && r.slots.some((s) => s.account === p.account))
    );
  }
  function error(p, message) {
    send(p, { type: 'error', message });
  }
  /** @param {Peer} p */
  function rejectReady(p) {
    error(p, 'Ranked matches start automatically. Use Ranked 1v1 to find your next opponent.');
  }
  /** @param {Peer} p @param {any} m */
  function authenticate(p, m) {
    const session = auth.sessionFor(m.token);
    if (!session) {
      error(p, 'Account session expired');
      return;
    }
    if (p.room || rankedQueue.get(p.account)?.peer === p) {
      error(p, 'Leave the room before changing accounts');
      return;
    }
    if (p.account !== session.name) p.result = null;
    p.account = session.name;
    p.authToken = m.token;
    p.authExpires = session.expires;
    send(p, { type: 'authenticated', name: session.name });
    return;
  }
  /** @param {Peer} p @param {any} m */
  function ping(p, m) {
    send(p, { type: 'pong', t: m.t });
    return;
  }
  /** @param {Peer} p */
  function leave(p) {
    p.result = null;
    detach(p, true);
    return;
  }
  /** @param {Peer} p @param {any} m @param {number} now */
  function resume(p, m, now) {
    const code = m.code;
    if (
      typeof code !== 'string' ||
      !p.account ||
      auth.accountFor(p.authToken) !== p.account ||
      p.room ||
      rankedQueue.has(p.account)
    ) {
      error(p, 'Room session expired. Join again.');
      return;
    }
    const outcome = pendingResults.get(code) ?? closedResults.get(code);
    if (outcome?.journaled && (outcome.phase === 'settlement-pending' || now <= outcome.expires)) {
      const id = outcome.payload.names.indexOf(p.account);
      const pending = pendingFor(p.account);
      if (
        id >= 0 &&
        outcome.tokens[id] === m.token &&
        !otherSession(p) &&
        (!pending || pending === outcome)
      ) {
        p.result = { code, id, stateSent: false };
        joined(p, code, id, outcome.tokens[id], outcome.payload.kind === 'ranked');
        send(p, outcome.start);
        deliverResult(p, outcome);
        return;
      }
    }
    if (!outcome && !pendingFor(p.account) && !otherSession(p) && typeof m.token === 'string') {
      const recovered = economy.replayResult(code, p.account, m.token, now - RESULT_REPLAY_WINDOW);
      if (recovered) {
        p.result = { code, id: recovered.id, stateSent: false };
        joined(p, code, recovered.id, m.token, recovered.payload.kind === 'ranked');
        send(p, recovered.start);
        deliverResult(p, recovered);
        return;
      }
    }
    const r = rooms.get(code);
    const id = r?.slots.findIndex((slot) => slot.token === m.token) ?? -1;
    const slot = r?.slots[id];
    if (
      r?.phase !== 'reconnecting' ||
      !slot ||
      slot.peer ||
      now - slot.gone > RECONNECT_GRACE ||
      slot.account !== p.account
    ) {
      error(p, 'Room session expired. Join again.');
      return;
    }
    p.result = null;
    slot.peer = p;
    slot.gone = 0;
    slot.lastInput = now;
    p.room = r;
    p.id = id;
    if (r.slots.every((/** @type {ReturnType<typeof makeSlot>} */ s) => s.peer))
      r.phase = 'playing';
    joined(p, r.code, id, slot.token, true);
    send(p, startMessage(r));
    announce(r);
    return;
  }
  /** @param {Peer} p @param {any} m @param {number} now */
  function ranked(p, m, now) {
    if (!p.account || auth.accountFor(p.authToken) !== p.account) {
      error(p, 'Sign in to enter ranked matchmaking');
      return;
    }
    const existing = rankedQueue.get(p.account);
    if (existing && existing.peer === p) {
      announceSearch(existing);
      return;
    }
    if (p.room) {
      error(p, 'Finish or leave your current match first.');
      return;
    }
    if (otherSession(p)) {
      error(p, 'This account is already in a ranked room. Reconnect or leave it first.');
      return;
    }
    if (pendingFor(p.account)) {
      error(p, 'Your previous result is still being saved. Try again shortly.');
      return;
    }
    if (serverFull()) {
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
    /** @type {QueueEntry} */
    const entry = {
      code: newCode(),
      token: token(),
      phase: 'queued',
      peer: p,
      size,
      partner,
      joinedAt: now,
      profile: economy.profile(p.account),
    };
    p.result = null;
    rankedQueue.set(p.account, entry);
    joined(p, entry.code, 0, entry.token, true);
    announceSearch(entry);
    pairRanked();
    return;
  }
  /** @param {Peer} p @param {any} m */
  function solo(p, m) {
    if (!p.account || auth.accountFor(p.authToken) !== p.account) {
      error(p, 'Sign in to save training and story progress');
      return;
    }
    if (p.room) {
      error(p, 'Finish or leave your current session first.');
      return;
    }
    if (otherSession(p)) {
      error(p, 'This account already has an active session.');
      return;
    }
    const profile = economy.profile(p.account);
    const plan = planSolo(profile, m.kind, m.index);
    if (!plan.create) {
      error(p, plan.error);
      return;
    }
    if (pendingFor(p.account)) {
      error(p, 'Your previous result is still being saved. Try again shortly.');
      return;
    }
    if (serverFull() && rankedQueue.get(p.account)?.peer !== p) {
      error(p, 'Server is full');
      return;
    }
    const slot = makeSlot(p, profile);
    /** @type {MatchSession} */
    const r = {
      ...plan.create(),
      code: newCode(),
      slots: [slot],
      ranked: false,
      quick: false,
      seq: 0,
      phase: 'playing',
      matchId: token(),
    };
    cancelSearch(p);
    p.result = null;
    rooms.set(r.code, r);
    p.room = r;
    p.id = 0;
    joined(p, r.code, 0, slot.token, false);
    announce(r);
    send(p, startMessage(r));
    return;
  }
  /** @param {Peer} p */
  function removed(p) {
    error(p, 'Online play is ranked only. Sign in and select Ranked 1v1 or 2v2.');
  }
  /** @param {Peer} p @param {any} m @param {number} now */
  function inRoom(p, m, now) {
    if (expirePeer(p, now)) return;
    let r = p.room,
      s = p.id === null ? undefined : r?.slots[p.id];
    if (!r || !s || s.peer !== p) {
      if (m.type === 'input') return;
      const outcome =
        p.result && (closedResults.get(p.result.code) ?? pendingResults.get(p.result.code));
      if (
        m.type === 'ready' &&
        (outcome?.payload.kind === 'ranked' || rankedQueue.get(p.account)?.peer === p)
      )
        rejectReady(p);
      else error(p, 'Join a room first.');
      return;
    }
    if (m.type === 'skip-intro' && r.solo?.kind === 'story' && r.game?.phase === 'intro') {
      r.game.pause = 0;
      return;
    }
    if (m.type === 'ready') {
      if (r.quick) {
        rejectReady(p);
        return;
      }
      announce(r);
    } else if (m.type === 'input' && (r.phase === 'playing' || r.phase === 'reconnecting')) {
      const input = /** @type {ReturnType<typeof blankInput>} */ (m.input);
      if (
        keyActions.some((k) => input[k] && !s.input[k]) ||
        (input.move && input.move !== s.input.move)
      )
        s.actions++;
      s.input = input;
      s.lastInput = now;
    }
  }
  /** @param {Peer} peer */
  function clearAuthentication(peer) {
    peer.account = '';
    peer.authToken = null;
    peer.authExpires = 0;
    peer.result = null;
  }
  /** @param {Peer} peer @param {number} now */
  function expirePeer(peer, now) {
    if (!peer.account || peer.authExpires > now) return false;
    detach(peer);
    clearAuthentication(peer);
    send(peer, { type: 'error', ...wireErrors.auth });
    return true;
  }
  /** @param {number} now */
  function sweep(now) {
    for (const peer of peers) expirePeer(peer, now);
    for (const r of rooms.values()) {
      if (r.phase !== 'reconnecting') continue;
      /** @type {number[]} */
      const expired = [];
      r.slots.forEach((slot, id) => {
        if (!slot.peer && now - slot.gone > RECONNECT_GRACE) expired.push(id);
      });
      // Preserve the existing roster-order tie break when one sweep expires both teams.
      if (expired.length) finalize(r, 1 - teamOf(expired[0]), expired);
    }
    for (const [code, outcome] of closedResults) {
      if (outcome.expires < now) closedResults.delete(code);
    }
  }
  /** @param {(now: number) => void} expireAuthRate @param {(ms: number) => void} observeTick */
  function startLoop(expireAuthRate, observeTick) {
    let last = performance.now(),
      acc = 0,
      nextPairing = last + 1000,
      nextSweep = last + 5000;
    return setInterval(() => {
      const now = performance.now();
      const wall = Date.now();
      if (now >= nextSweep) {
        nextSweep = now + 5000;
        sweep(wall);
        expireAuthRate(wall);
      }
      if (now >= nextPairing) {
        nextPairing = now + 1000;
        try {
          economy.rolloverSeason();
          pairRanked();
        } catch {
          console.error(JSON.stringify({ event: 'matchmaking-error' }));
        }
      }
      for (const outcome of pendingResults.values()) {
        if (outcome.retryAt <= wall) attemptSettlement(outcome, wall);
      }
      acc = Math.min(0.15, acc + (now - last) / 1000);
      last = now;
      while (acc >= DT) {
        const tickStartedAt = performance.now();
        acc -= DT;
        for (let r of rooms.values()) {
          if (r.phase !== 'playing') continue;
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
            }
          }
          if (r.game.phase === 'over') {
            if (r.drill && !r.drill.done) {
              r.drill.done = true;
              r.drill.passed = false;
              r.drill.summary = 'Match finished before the drill objective';
            }
            if (r.game.winner !== null) finalize(r, r.game.winner);
          } else if (++r.seq % 3 === 0) {
            broadcast(r, stateMessage(r, r.seq));
          }
        }
        observeTick(performance.now() - tickStartedAt);
      }
    }, 8).unref();
  }

  /** @param {string} name @param {string} token */
  function revokeConnections(name, token) {
    for (const peer of peers) {
      if (peer.account === name && peer.authToken === token) {
        detach(peer, true);
        clearAuthentication(peer);
      }
    }
  }

  return {
    countRooms: () => rooms.size + rankedQueue.size,
    counts: () => ({
      rooms: rooms.size,
      queued: rankedQueue.size,
      pending: pendingResults.size,
      wsConnections: peers.size,
    }),
    flushSettlements() {
      const now = Date.now();
      for (const outcome of pendingResults.values()) attemptSettlement(outcome, now);
    },
    revokeConnections,
    startLoop,
    connect,
    disconnect,
    commands: { authenticate, ping, leave, resume, ranked, solo, removed, inRoom },
  };
}
