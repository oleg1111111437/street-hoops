import { RESULT_REPLAY_WINDOW } from './accounts/settlements.mjs';

/** @typedef {ReturnType<typeof import('./account-services.mjs').createAccountServices>['economy']} Economy */
/** @typedef {import('./accounts/settlements.mjs').ResultPayload} ResultPayload */
/** @typedef {import('./accounts/settlements.mjs').ReplayTicket} ReplayTicket */
/**
 * @typedef {ReplayTicket & {
 *   payload: ResultPayload,
 *   phase: 'unconfirmed'|'settlement-pending'|'closed',
 *   receipt: Awaited<ReturnType<typeof persistResult>>|null,
 *   retryAt: number,
 *   delay: number,
 *   expires: number,
 * }} Outcome
 */

const CLOSED_RESULT_LIMIT = 400;
const RETRY_MIN_DELAY = 250;
const RETRY_MAX_DELAY = 5000;

/** @param {Economy} economy @param {ResultPayload} result */
async function persistResult(economy, result) {
  if (result.kind === 'ranked') {
    const { id, names, winner, score, forfeit, active, leavers } = result;
    return result.teamSize === 2
      ? economy.settleTeam(id, names, winner, score, { forfeit, active, leavers })
      : economy.settle(id, names, winner, score, { forfeit, active, leavers });
  }
  const { id, names, kind, index, summary, passed, stats, grade, engaged } = result;
  return [
    await economy.finishSolo(id, names[0], kind, index, summary, passed, stats, grade, engaged),
  ];
}

/** @param {Economy} economy @param {(outcome: Outcome) => void} notify */
export function createMatchOutcomes(economy, notify) {
  /** @type {Map<string, Outcome>} */
  const pending = new Map();
  /** @type {Map<string, Outcome>} */
  const closed = new Map();
  /** @type {WeakMap<Outcome, Promise<void>>} */
  const inFlight = new WeakMap();

  /** @param {Outcome} outcome @param {number} now */
  async function persist(outcome, now) {
    try {
      if (outcome.phase === 'unconfirmed') {
        const { code, tokens, start, finalState } = outcome;
        await economy.stageResult(outcome.payload, { code, tokens, start, finalState });
        outcome.phase = 'settlement-pending';
      }
      outcome.receipt = await persistResult(economy, outcome.payload);
    } catch {
      if (outcome.delay !== RETRY_MAX_DELAY) {
        console.error(JSON.stringify({ event: 'settlement-pending', phase: outcome.phase }));
      }
      outcome.retryAt = Math.max(now, Date.now()) + outcome.delay;
      outcome.delay = Math.min(outcome.delay * 2, RETRY_MAX_DELAY);
      if (outcome.phase === 'settlement-pending') notify(outcome);
      return;
    }

    pending.delete(outcome.code);
    outcome.phase = 'closed';
    outcome.expires = Math.max(now, Date.now()) + RESULT_REPLAY_WINDOW;
    closed.set(outcome.code, outcome);
    if (closed.size > CLOSED_RESULT_LIMIT) {
      const oldest = closed.keys().next();
      if (!oldest.done) closed.delete(oldest.value);
    }
    notify(outcome);
  }

  /** @param {Outcome} outcome @param {number} now */
  function attempt(outcome, now) {
    const active = inFlight.get(outcome);
    if (active) return active;
    const work = persist(outcome, now)
      .catch(() => {
        // Transport notification errors must never turn a committed result into
        // another award or escape from the non-blocking simulation loop.
        console.error(JSON.stringify({ event: 'result-delivery-error' }));
      })
      .finally(() => inFlight.delete(outcome));
    inFlight.set(outcome, work);
    return work;
  }

  return {
    get pendingCount() {
      return pending.size;
    },
    /** @param {string} code */
    get(code) {
      return pending.get(code) ?? closed.get(code);
    },
    /** @param {string} account */
    pendingFor(account) {
      for (const outcome of pending.values()) {
        if (outcome.payload.names.includes(account)) return outcome;
      }
    },
    /** @param {ResultPayload} payload @param {ReplayTicket} ticket @param {number} now */
    submit(payload, ticket, now) {
      /** @type {Outcome} */
      const outcome = {
        ...ticket,
        payload,
        phase: 'unconfirmed',
        receipt: null,
        retryAt: now,
        delay: RETRY_MIN_DELAY,
        expires: 0,
      };
      pending.set(ticket.code, outcome);
      void attempt(outcome, now);
    },
    /** @param {number} now */
    retry(now) {
      for (const outcome of pending.values()) {
        if (outcome.retryAt <= now) void attempt(outcome, now);
      }
    },
    /** @param {number} now */
    async flush(now) {
      await Promise.all([...pending.values()].map((outcome) => attempt(outcome, now)));
      return {
        pending: pending.size,
        unconfirmed: [...pending.values()].filter((outcome) => outcome.phase === 'unconfirmed')
          .length,
      };
    },
    /** @param {number} now */
    sweep(now) {
      for (const [code, outcome] of closed) {
        if (outcome.expires < now) closed.delete(code);
      }
    },
    /** @param {string} code @param {string} account @param {string} token @param {number} now */
    replay(code, account, token, now) {
      return economy.replayResult(code, account, token, now - RESULT_REPLAY_WINDOW);
    },
  };
}
