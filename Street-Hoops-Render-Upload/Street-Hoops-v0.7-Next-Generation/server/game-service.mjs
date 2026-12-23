import { TEAM_COUNT } from '../public/shared/game/roster.js';
import { randomBytes } from 'node:crypto';
import { createGame, step, blankInput, aiInput, teamOf } from '../public/simulation.js';
import { DEFAULT_SHOT_CLOCK, DEFAULT_TARGET, DT } from '../public/shared/game/config.js';
import { finishMatch } from '../public/shared/game/match-rules.js';
import { buildModifiers } from '../public/progress.js';
import { tickDrill } from '../public/shared/training.js';
import { CURRENT_PROTOCOL, LEGACY_PROTOCOL, wireErrors } from '../public/shared/protocol.js';
import { matchEventForWire } from './state-snapshot.mjs';
import { planSolo } from './solo-service.mjs';
import { createMatchOutcomes } from './match-outcomes.mjs';
import { portalAccount } from './accounts/crazygames-profile.mjs';
import { matchQueuedPlayers } from './matchmaking-service.mjs';

/** @typedef {ReturnType<typeof import('./account-services.mjs').createAccountServices>} AccountServices */

/** @param {AccountServices} dependencies */
export function createGameService({ auth, economy }) {
  /** @typedef {Awaited<ReturnType<AccountServices['economy']['profile']>>} Profile */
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
   * @property {string} cookieToken
   * @property {boolean|'poki'|'gamepix'|'gamepush'|'playgama'} platform
   * @property {number} authExpires
   * @property {number} operationVersion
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
   * @property {import('../public/shared/game/events.js').GameEvent[]} events
   * @property {number} teamSize
   * @property {boolean} ranked
   * @property {FriendLobby} [friendly]
   * @property {boolean} quick
   * @property {boolean} [public]
   * @property {number} [target]
   * @property {Profile['style'][]} styles
   * @property {{ kind: 'story'|'training', index: number|string }} [solo]
   * @property {Drill} [drill]
   * @property {string} [difficulty]
   */
  /**
   * @typedef {Pick<MatchSession, 'code'|'map'|'target'|'public'|'ranked'|'quick'|'teamSize'|'solo'> & {
   *   slots: (Pick<ReturnType<typeof makeSlot>, 'peer'|'type'|'account'|'style'|'displayName'> & {ready?: boolean} | null)[],
   *   game?: Game,
   * }} RoomStatus
   */
  /** @typedef {import('./match-outcomes.mjs').Outcome} Outcome */
  const /** @type {Map<string, MatchSession>} */
    rooms = new Map(),
    /** @type {Map<string, QueueEntry>} */
    rankedQueue = new Map(),
    /** @type {Set<Peer>} */
    peers = new Set();
  /** @typedef {{id: string, size: number, members: {peer: Peer, profile: Profile, ready: boolean}[], playing: boolean}} FriendLobby */
  /** @type {Map<string, FriendLobby>} */
  const friends = new Map();
  /** @type {Map<Peer, FriendLobby>} */
  const friendByPeer = new Map();
  /** @type {WeakMap<Peer, {tail: Promise<void>, pending: number}>} */
  const controlQueues = new WeakMap();
  /** @type {Set<Promise<void>>} */
  const controls = new Set();
  /** @type {Promise<void>|undefined} */
  let pairing;
  let stopping = false;
  /** @type {Set<{token: string, revoked: Set<string>}>} */
  const pendingAuthentication = new Set();
  const outcomes = createMatchOutcomes(economy, (outcome) => {
    for (const peer of peers) {
      if (peer.result?.code === outcome.code) deliverResult(peer, outcome);
    }
  });
  const keyActions = /** @type {const} */ (['shoot', 'steal', 'block', 'screen', 'pass']);
  const RECONNECT_GRACE = 45000;
  const SESSION_LIMIT = 200;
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
        outcomes.get(c) ||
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
   * @param {boolean|'poki'|'gamepix'|'gamepush'|'playgama'} [platform]
   * @param {string} [cookieToken]
   * @returns {Peer}
   */
  function connect(transmit, available = () => true, cookieToken = '', platform = false) {
    const peer = {
      transmit,
      available,
      protocol: LEGACY_PROTOCOL,
      closed: false,
      room: null,
      id: null,
      account: '',
      authToken: null,
      cookieToken,
      platform,
      authExpires: 0,
      operationVersion: 0,
    };
    peers.add(peer);
    return peer;
  }

  /** @param {Peer} peer */
  function disconnect(peer) {
    peer.operationVersion++;
    peer.closed = true;
    peers.delete(peer);
    detach(peer);
  }
  /** @param {MatchSession} r @param {unknown} m */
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
  /** @param {RoomStatus} r */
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
              name: p.displayName || p.account || 'Guest',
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
  /** @param {MatchSession} r */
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
        if (peer.protocol === CURRENT_PROTOCOL && !subscription.stateSent) {
          send(peer, finalState);
          subscription.stateSent = true;
        }
        send(peer, { type: 'ended', reason: 'A player left the match.' });
        return;
      }
    }
    if (!subscription.stateSent) {
      send(peer, finalState);
      subscription.stateSent = true;
    }
  }
  /** @param {MatchSession} r @param {number} winner @param {number[]} leavers */
  function finalize(r, winner, leavers = []) {
    if (r.phase !== 'playing' && r.phase !== 'reconnecting') return;
    r.phase = 'finalizing';
    if (r.friendly) {
      const lobby = r.friendly;
      const finished = finishMatch(r.game, winner);
      if (finished) r.events.push(finished);
      broadcast(r, stateMessage(r, ++r.seq));
      closeRoom(r);
      lobby.playing = false;
      for (const member of lobby.members) member.ready = false;
      reportFriends(lobby);
      return;
    }
    const payload = r.solo ? soloResult(r, r.solo) : rankedResult(r, winner, leavers);
    const finished = finishMatch(r.game, winner);
    if (finished) r.events.push(finished);
    const ticket = {
      code: r.code,
      tokens: r.slots.map((slot) => slot.token),
      start: startMessage(r),
      finalState: stateMessage(r, ++r.seq),
    };
    const now = Date.now();
    r.slots.forEach((slot, id) => {
      if (slot.peer && !slot.peer.closed) {
        slot.peer.result = { code: r.code, id, stateSent: false };
      }
    });
    closeRoom(r);
    outcomes.submit(payload, ticket, now);
  }
  /** @param {MatchSession} r */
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
  /** @param {Peer} p */
  function cancelSearch(p) {
    const entry = rankedQueue.get(p.account);
    if (!entry || entry.peer !== p || entry.phase !== 'queued') return;
    entry.phase = 'cancelled';
    rankedQueue.delete(p.account);
  }
  /** @param {Peer} p */
  function detach(p, explicit = false) {
    cancelSearch(p);
    const lobby = friendByPeer.get(p);
    if (lobby) {
      const r = p.room;
      const id = p.id;
      if (r && id !== null) finalize(r, 1 - teamOf(id), [id]);
      friendByPeer.delete(p);
      lobby.members = lobby.members.filter((member) => member.peer !== p);
      if (lobby.members.length) reportFriends(lobby);
      else friends.delete(lobby.id);
      return;
    }
    const r = p.room;
    const id = p.id;
    if (!r || id === null) return;
    const slot = r.slots[id];
    if (r.solo) {
      closeRoom(r);
    } else if (explicit) {
      finalize(r, 1 - teamOf(id), [id]);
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
      displayName: profile.displayName || peer.account,
      style: profile.style,
      build: profile.progress,
      gone: 0,
      activeTicks: 0,
      actions: 0,
      lastInput: Date.now(),
      inputSeq: 0,
    };
  }
  /** @param {Peer} peer @param {string} code @param {number} id @param {string} connectionToken @param {boolean} quick @param {number} [inputSeq] */
  function joined(peer, code, id, connectionToken, quick, inputSeq) {
    send(peer, {
      type: 'joined',
      id,
      token: connectionToken,
      code,
      quick,
      ...(peer.protocol === CURRENT_PROTOCOL && inputSeq !== undefined && { inputSeq }),
    });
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
            displayName: profile.displayName || peer.account,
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
      events: r.events,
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
      events: [],
      map: r.map,
      state: r.game,
      styles: r.styles,
      ranked: !!r.ranked,
      ...(r.solo ? { solo: r.solo } : { quick: !!r.quick }),
      teamSize: r.teamSize,
    };
  }
  /** @param {QueueEntry[]} entries @param {number} teamSize */
  async function startRanked(entries, teamSize) {
    /** @param {QueueEntry} entry */
    const eligible = (entry) =>
      !stopping &&
      entry.phase === 'queued' &&
      !entry.peer.closed &&
      entry.peer.available() &&
      !entry.peer.room &&
      entry.peer.authExpires > Date.now() &&
      entry.peer.account === entry.profile.name &&
      rankedQueue.get(entry.peer.account) === entry;
    if (!entries.every(eligible)) return;
    const verified = await Promise.all(
      entries.map(async (entry) => ({
        account: await auth.accountFor(entry.peer.authToken),
        profile: await economy.profile(entry.peer.account),
      })),
    );
    if (
      !entries.every(eligible) ||
      !verified.every((value, id) => value.account === entries[id].peer.account)
    )
      return;
    const slots = entries.map((entry, id) =>
      makeSlot(entry.peer, verified[id].profile, id === 0 ? entry.token : undefined),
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
      events: [],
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
    if (pairing) return pairing;
    if (stopping || !rankedQueue.size) return Promise.resolve();
    pairing = (async () => {
      await economy.rolloverSeason();
      if (stopping) return;
      await matchQueuedPlayers(
        rankedQueue.values(),
        economy,
        Date.now(),
        (entry, found, needed) => send(entry.peer, { type: 'queue', found, needed }),
        startRanked,
      );
    })()
      .catch(() => {
        console.error(JSON.stringify({ event: 'matchmaking-error' }));
      })
      .finally(() => {
        pairing = undefined;
      });
    return pairing;
  }
  function serverFull() {
    return rooms.size + rankedQueue.size + friends.size + outcomes.pendingCount >= SESSION_LIMIT;
  }
  /** @param {Peer} p */
  function otherSession(p) {
    const queued = rankedQueue.get(p.account);
    return (
      (queued && queued.peer !== p) ||
      [...friendByPeer.keys()].some((peer) => peer !== p && peer.account === p.account) ||
      [...rooms.values()].some((r) => r !== p.room && r.slots.some((s) => s.account === p.account))
    );
  }
  /** @param {Peer} p @param {string} message */
  function error(p, message) {
    send(p, { type: 'error', message });
  }
  /** @param {Peer} p */
  function rejectReady(p) {
    error(p, 'Ranked matches start automatically. Use Ranked 1v1 to find your next opponent.');
  }
  /** @param {Peer} p */
  function operation(p) {
    const version = p.operationVersion;
    const account = p.account;
    const authToken = p.authToken;
    return () =>
      !stopping &&
      !p.closed &&
      p.available() &&
      p.operationVersion === version &&
      p.account === account &&
      p.authToken === authToken;
  }
  /** @param {(p: Peer, m: any, now: number) => void | Promise<void>} handler */
  function serializeControl(handler) {
    /** @param {Peer} p @param {any} m @param {number} now */
    return (p, m, now) => {
      if (stopping || p.closed) return Promise.resolve();
      const state = controlQueues.get(p) ?? { tail: Promise.resolve(), pending: 0 };
      if (state.pending >= 8) {
        error(p, 'Please wait for your previous request to finish.');
        return Promise.resolve();
      }
      const version = p.operationVersion;
      state.pending++;
      const work = state.tail
        .then(async () => {
          if (stopping || p.closed || version !== p.operationVersion) return;
          await handler(p, m, now);
        })
        .catch(() => {
          if (!p.closed && version === p.operationVersion)
            error(p, 'Account storage is temporarily unavailable. Please try again.');
        })
        .finally(() => {
          state.pending--;
          controls.delete(work);
        });
      state.tail = work;
      controlQueues.set(p, state);
      controls.add(work);
      return work;
    };
  }
  /** @param {Peer} p @param {any} m */
  async function authenticate(p, m) {
    const current = operation(p);
    const token = m.cookie === true ? p.cookieToken : m.token;
    const pending = { token, revoked: new Set() };
    pendingAuthentication.add(pending);
    let session;
    try {
      session = await auth.sessionFor(token);
    } finally {
      pendingAuthentication.delete(pending);
    }
    if (!current()) return;
    if (m.cookie === true && m.account !== undefined && m.account !== session?.name) {
      send(p, { type: 'error', ...wireErrors.accountChanged });
      return;
    }
    if (
      !session ||
      (p.platform &&
        !portalAccount(session.name, p.platform === true ? 'crazygames' : p.platform)) ||
      pending.revoked.has(session.name) ||
      session.expires <= Date.now()
    ) {
      send(p, { type: 'error', ...wireErrors.auth });
      return;
    }
    if (p.room || friendByPeer.has(p) || rankedQueue.get(p.account)?.peer === p) {
      error(p, 'Leave the room before changing accounts');
      return;
    }
    if (p.account !== session.name) p.result = null;
    p.account = session.name;
    p.authToken = token;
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
    p.operationVersion++;
    p.result = null;
    detach(p, true);
    return;
  }
  /** @param {Peer} p @param {any} m @param {number} now */
  async function resume(p, m, now) {
    const current = operation(p);
    const code = m.code;
    const account = await auth.accountFor(p.authToken);
    if (!current()) return;
    now = Date.now();
    if (
      typeof code !== 'string' ||
      !p.account ||
      account !== p.account ||
      p.authExpires <= now ||
      p.room ||
      rankedQueue.has(p.account)
    ) {
      error(p, 'Room session expired. Join again.');
      return;
    }
    const outcome = outcomes.get(code);
    if (
      outcome &&
      (outcome.phase === 'settlement-pending' ||
        (outcome.phase === 'closed' && now <= outcome.expires))
    ) {
      const id = outcome.payload.names.indexOf(p.account);
      const pending = outcomes.pendingFor(p.account);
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
    if (
      !outcome &&
      !outcomes.pendingFor(p.account) &&
      !otherSession(p) &&
      typeof m.token === 'string'
    ) {
      const recovered = await outcomes.replay(code, p.account, m.token, now);
      if (!current()) return;
      now = Date.now();
      if (
        p.room ||
        rankedQueue.has(p.account) ||
        otherSession(p) ||
        outcomes.pendingFor(p.account) ||
        p.authExpires <= now
      ) {
        error(p, 'Room session expired. Join again.');
        return;
      }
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
    joined(p, r.code, id, slot.token, true, slot.inputSeq);
    send(p, startMessage(r));
    announce(r);
    return;
  }
  /** @param {Peer} p @param {any} m @param {number} now */
  async function ranked(p, m, now) {
    const current = operation(p);
    if (!p.account) {
      error(p, 'Sign in to enter ranked matchmaking');
      return;
    }
    const account = await auth.accountFor(p.authToken);
    if (!current()) return;
    if (account !== p.account || p.authExpires <= Date.now()) {
      error(p, 'Sign in to enter ranked matchmaking');
      return;
    }
    const existing = rankedQueue.get(p.account);
    if (existing && existing.peer === p) {
      announceSearch(existing);
      return;
    }
    if (p.room || friendByPeer.has(p)) {
      error(p, 'Finish or leave your current match first.');
      return;
    }
    if (otherSession(p)) {
      error(p, 'This account is already in a ranked room. Reconnect or leave it first.');
      return;
    }
    if (outcomes.pendingFor(p.account)) {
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
    if (
      partner &&
      ((!/^[a-z0-9_]{3,24}$/.test(partner) && !portalAccount(partner)) || partner === p.account)
    ) {
      error(p, 'Enter a different valid teammate username.');
      return;
    }
    const profile = await economy.profile(p.account);
    if (!current()) return;
    if (
      p.room ||
      otherSession(p) ||
      outcomes.pendingFor(p.account) ||
      p.authExpires <= Date.now() ||
      serverFull()
    ) {
      error(p, 'Your session changed while loading. Please try again.');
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
      joinedAt: Math.max(now, Date.now()),
      profile,
    };
    p.result = null;
    rankedQueue.set(p.account, entry);
    joined(p, entry.code, 0, entry.token, true);
    announceSearch(entry);
    await pairRanked();
    return;
  }
  /** @param {FriendLobby} lobby */
  function reportFriends(lobby) {
    for (const member of lobby.members)
      send(member.peer, {
        type: 'friend-lobby',
        lobby: lobby.id,
        teamSize: lobby.size,
        playing: lobby.playing,
        joinable: !lobby.playing && lobby.members.length < lobby.size * TEAM_COUNT,
        members: lobby.members.map((m) => ({
          name: m.profile.displayName || m.peer.account,
          ready: m.ready,
        })),
      });
  }
  /** @param {FriendLobby} lobby */
  function startFriends(lobby) {
    if (
      lobby.playing ||
      lobby.members.length !== lobby.size * TEAM_COUNT ||
      !lobby.members.every(
        (m) =>
          m.ready &&
          !m.peer.closed &&
          m.peer.available() &&
          m.peer.authExpires > Date.now() &&
          !m.peer.room,
      )
    )
      return;
    const slots = lobby.members.map((m) => makeSlot(m.peer, m.profile));
    /** @type {MatchSession} */
    const r = {
      ...rankedOptions,
      code: newCode(),
      matchId: token(),
      slots,
      styles: slots.map((slot) => slot.style),
      game: createGame({
        ...rankedOptions,
        teamSize: lobby.size,
        types: slots.map((slot) => slot.type),
        seed: randomBytes(4).readUInt32BE(0),
      }),
      teamSize: lobby.size,
      ranked: false,
      quick: false,
      public: false,
      friendly: lobby,
      phase: 'playing',
      seq: 0,
      events: [],
    };
    lobby.playing = true;
    rooms.set(r.code, r);
    reportFriends(lobby);
    slots.forEach((slot, id) => {
      if (!slot.peer) return;
      slot.peer.room = r;
      slot.peer.id = id;
      joined(slot.peer, r.code, id, slot.token, false);
    });
    broadcast(r, startMessage(r));
    announce(r);
  }
  /** @param {Peer} p @param {any} m */
  async function friend(p, m) {
    const current = operation(p);
    if (
      !p.platform ||
      p.platform === 'poki' ||
      p.platform === 'gamepush' ||
      p.platform === 'playgama' ||
      !p.account ||
      !portalAccount(p.account, p.platform === true ? 'crazygames' : p.platform) ||
      (await auth.accountFor(p.authToken)) !== p.account ||
      !current() ||
      p.authExpires <= Date.now()
    ) {
      if (current()) error(p, 'Sign in to join a friend match.');
      return;
    }
    const existing = friendByPeer.get(p);
    if (m.type === 'friend-ready') {
      if (!existing || existing.playing) {
        error(p, 'Join a waiting friend lobby first.');
        return;
      }
      const member = existing.members.find((member) => member.peer === p);
      if (member) member.ready = true;
      reportFriends(existing);
      startFriends(existing);
      return;
    }
    if (
      existing ||
      p.room ||
      rankedQueue.has(p.account) ||
      otherSession(p) ||
      outcomes.pendingFor(p.account)
    ) {
      error(p, 'Leave the current session first.');
      return;
    }
    const profile = await economy.profile(p.account);
    if (!current()) return;
    if (
      p.authExpires <= Date.now() ||
      friendByPeer.has(p) ||
      p.room ||
      rankedQueue.has(p.account) ||
      otherSession(p) ||
      outcomes.pendingFor(p.account)
    ) {
      error(p, 'Your session changed. Try again.');
      return;
    }
    let lobby = friends.get(m.lobby);
    if (m.type === 'friend-create') {
      if (serverFull()) {
        error(p, 'Server is full.');
        return;
      }
      lobby = { id: token(), size: m.teamSize, members: [], playing: false };
      friends.set(lobby.id, lobby);
    }
    if (
      !lobby ||
      lobby.members.some((member) => member.peer.platform !== p.platform) ||
      lobby.playing ||
      lobby.members.length >= lobby.size * TEAM_COUNT
    ) {
      error(p, 'Friend room is unavailable or full.');
      return;
    }
    p.result = null;
    lobby.members.push({ peer: p, profile, ready: true });
    friendByPeer.set(p, lobby);
    reportFriends(lobby);
    startFriends(lobby);
  }
  /** @param {Peer} p @param {any} m */
  async function solo(p, m) {
    const current = operation(p);
    if (!p.account) {
      error(p, 'Sign in to save training and story progress');
      return;
    }
    const account = await auth.accountFor(p.authToken);
    if (!current()) return;
    if (account !== p.account || p.authExpires <= Date.now()) {
      error(p, 'Sign in to save training and story progress');
      return;
    }
    if (p.room || friendByPeer.has(p)) {
      error(p, 'Finish or leave your current session first.');
      return;
    }
    if (otherSession(p)) {
      error(p, 'This account already has an active session.');
      return;
    }
    const profile = await economy.profile(p.account);
    if (!current()) return;
    if (p.room || otherSession(p) || p.authExpires <= Date.now()) {
      error(p, 'Your session changed while loading. Please try again.');
      return;
    }
    const plan = planSolo(profile, m.kind, m.index);
    if (plan.error !== undefined) {
      error(p, plan.error);
      return;
    }
    if (outcomes.pendingFor(p.account)) {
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
      events: [],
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
      const outcome = p.result && outcomes.get(p.result.code);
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
      if (p.protocol === CURRENT_PROTOCOL) {
        if (m.matchId !== r.matchId || m.seq <= s.inputSeq) return;
        s.inputSeq = m.seq;
      }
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
    peer.operationVersion++;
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
    outcomes.sweep(now);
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
        void pairRanked();
      }
      outcomes.retry(wall);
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
          if (r.game.events.length) r.events.push(...r.game.events);
          if (r.solo && r.drill) {
            tickDrill(r.drill, r.game);
            if (r.drill.done) {
              finalize(r, r.drill.passed ? 0 : 1);
              continue;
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
            const snapshot = stateMessage(r, r.seq);
            r.events = [];
            broadcast(r, snapshot);
          }
        }
        observeTick(performance.now() - tickStartedAt);
      }
    }, 8).unref();
  }

  /** @param {string} name @param {string} [token] */
  function revokeConnections(name, token) {
    // A session query can return its old snapshot after a password change or
    // logout. Invalidate those lookups without cancelling unrelated accounts.
    for (const pending of pendingAuthentication) {
      if (token === undefined || pending.token === token) pending.revoked.add(name);
    }
    for (const peer of peers) {
      if (peer.account === name && (token === undefined || peer.authToken === token)) {
        detach(peer, true);
        clearAuthentication(peer);
        send(peer, { type: 'error', ...wireErrors.auth });
      }
    }
  }

  return {
    countRooms: () => rooms.size + rankedQueue.size + friends.size,
    counts: () => ({
      rooms: rooms.size,
      queued: rankedQueue.size,
      pending: outcomes.pendingCount,
      wsConnections: peers.size,
    }),
    async drain() {
      stopping = true;
      for (const peer of peers) peer.operationVersion++;
      await Promise.all([...controls]);
      await pairing;
    },
    flushSettlements() {
      return outcomes.flush(Date.now());
    },
    revokeConnections,
    startLoop,
    connect,
    disconnect,
    commands: {
      authenticate: serializeControl(authenticate),
      ping,
      leave,
      resume: serializeControl(resume),
      ranked: serializeControl(ranked),
      solo: serializeControl(solo),
      friend: serializeControl(friend),
      removed,
      inRoom,
    },
  };
}
