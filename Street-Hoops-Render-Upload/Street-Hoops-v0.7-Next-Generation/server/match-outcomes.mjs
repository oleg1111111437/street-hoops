import { RESULT_REPLAY_WINDOW } from './accounts/settlements.mjs';

/** @typedef {ReturnType<typeof import('./account-services.mjs').createAccountServices>['economy']} Economy */
/** @typedef {import('./accounts/settlements.mjs').ResultPayload} ResultPayload */
/** @typedef {import('./accounts/settlements.mjs').ReplayTicket} ReplayTicket */
/**
 * @typedef {ReplayTicket & {
 *   payload: ResultPayload,
 *   phase: 'unconfirmed'|'settlement-pending'|'closed',
 *   receipt: ReturnType<typeof persistResult>|null,
 *   retryAt: number,
 *   delay: number,
 *   expires: number,
 * }} Outcome
 */

const CLOSED_RESULT_LIMIT = 400;
const RETRY_MIN_DELAY = 250;
const RETRY_MAX_DELAY = 5000;

/** @param {Economy} economy @param {ResultPayload} result */
function persistResult(economy, result) {
  if (result.kind === 'ranked') {
    const { id, names, winner, score, forfeit, active, leavers } = result;
    return result.teamSize === 2
      ? economy.settleTeam(id, names, winner, score, { forfeit, active, leavers })
      : economy.settle(id, names, winner, score, { forfeit, active, leavers });
  }
  const { id, names, kind, index, summary, passed, stats, grade, engaged } = result;
  return [economy.finishSolo(id, names[0], kind, index, summary, passed, stats, grade, engaged)];
}

/** @param {Economy} economy @param {(outcome: Outcome) => void} notify */
export function createMatchOutcomes(economy, notify) {
  /** @type {Map<string, Outcome>} */
  const pending = new Map();
  /** @type {Map<string, Outcome>} */
  const closed = new Map();

  /** @param {Outcome} outcome @param {number} now */
  function attempt(outcome, now) {
    try {
      if (outcome.phase === 'unconfirmed') {
        const { code, tokens, start, finalState } = outcome;
        economy.stageResult(outcome.payload, { code, tokens, start, finalState });
        outcome.phase = 'settlement-pending';
      }
      outcome.receipt = persistResult(economy, outcome.payload);
    } catch {
      if (outcome.delay !== RETRY_MAX_DELAY) {
        console.error(JSON.stringify({ event: 'settlement-pending', phase: outcome.phase }));
      }
      outcome.retryAt = now + outcome.delay;
      outcome.delay = Math.min(outcome.delay * 2, RETRY_MAX_DELAY);
      if (outcome.phase === 'settlement-pending') notify(outcome);
      return;
    }

    pending.delete(outcome.code);
    outcome.phase = 'closed';
    outcome.expires = now + RESULT_REPLAY_WINDOW;
    closed.set(outcome.code, outcome);
    if (closed.size > CLOSED_RESULT_LIMIT) {
      const oldest = closed.keys().next();
      if (!oldest.done) closed.delete(oldest.value);
    }
    notify(outcome);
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
      attempt(outcome, now);
    },
    /** @param {number} now */
    retry(now) {
      for (const outcome of pending.values()) {
        if (outcome.retryAt <= now) attempt(outcome, now);
      }
    },
    /** @param {number} now */
    flush(now) {
      for (const outcome of pending.values()) attempt(outcome, now);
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
