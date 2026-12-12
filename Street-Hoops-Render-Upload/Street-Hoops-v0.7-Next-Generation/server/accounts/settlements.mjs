import { TEAM_COUNT } from '../../public/shared/game/roster.js';
import { createHash } from 'node:crypto';
import { RankedResults } from './ranked-results.mjs';
import { SoloProgress } from './solo-progress.mjs';

/**
 * @typedef {{
 *   kind: 'ranked', id: string, teamSize: number, names: readonly string[], winner: number,
 *   score: readonly number[], forfeit: boolean, active: readonly boolean[], leavers: readonly number[]
 * }} RankedResult
 * @typedef {{
 *   kind: 'story'|'training', id: string, names: readonly string[], index: number|string,
 *   summary: string, passed: boolean, stats: Record<string, number>, grade: string, engaged: boolean
 * }} SoloResult
 * @typedef {RankedResult | SoloResult} ResultPayload
 * @typedef {{ code: string, tokens: string[], start: object, finalState: object }} ReplayTicket
 */

export const RESULT_REPLAY_WINDOW = 45_000;

/** @param {string} token */
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

/** @param {ResultPayload} result */
function encode(result) {
  const { id, kind, names } = result;
  if (!id || !Array.isArray(names) || names.some((name) => typeof name !== 'string' || !name))
    throw Error('Invalid result participants');
  if (kind === 'ranked') {
    const { teamSize, winner, score, forfeit, active, leavers } = result;
    if (
      ![1, 2].includes(teamSize) ||
      names.length !== teamSize * TEAM_COUNT ||
      new Set(names).size !== names.length ||
      ![0, 1].includes(winner)
    )
      throw Error('Invalid ranked result');
    return JSON.stringify({ id, kind, names, teamSize, winner, score, forfeit, active, leavers });
  }
  if (!['story', 'training'].includes(kind) || names.length !== 1)
    throw Error('Invalid solo result');
  const { index, summary, passed, stats, grade, engaged } = result;
  const values = Object.fromEntries(
    Object.keys(stats ?? {})
      .sort()
      .map((key) => [key, stats[key]]),
  );
  return JSON.stringify({ id, kind, names, index, summary, passed, stats: values, grade, engaged });
}

/** @param {ResultPayload} result */
function legacyTable(result) {
  return result.kind === 'ranked'
    ? result.teamSize === 2
      ? 'team_matches'
      : 'matches'
    : 'solo_results';
}

export class Settlements {
  /**
   * @param {import('./sql-repository.mjs').SQLAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
    this.ranked = new RankedResults(store, profiles);
    this.solo = new SoloProgress(store, profiles);
  }

  /** @param {ResultPayload} result @param {ReplayTicket} [replay] */
  async stage(result, replay) {
    const payload = encode(result);
    let prior = await this.store.settlement(result.id);
    if (!prior && replay) {
      await this.store.transaction(async () => {
        await this.store.stageSettlement(result.id, payload, new Date().toISOString());
        if ((await this.store.settlement(result.id))?.payload !== payload)
          throw Error('Conflicting result ID');
        await this.store.pruneReplays(Date.now() - RESULT_REPLAY_WINDOW);
        const { code, tokens, start, finalState } = replay;
        await this.store.stageReplay(result.id, code, {
          tokens: tokens.map(tokenHash),
          start,
          finalState,
        });
      });
      prior = await this.store.settlement(result.id);
    } else if (!prior) {
      await this.store.stageSettlement(result.id, payload, new Date().toISOString());
      prior = await this.store.settlement(result.id);
    }
    if (!prior || prior.payload !== payload) throw Error('Conflicting result ID');
    return prior;
  }

  /** @param {ResultPayload} result */
  async settle(result) {
    if (!(await this.store.settlement(result.id))) {
      const legacy = await this.store.readResult(legacyTable(result), result.id);
      if (legacy) return result.kind === 'ranked' ? legacy : [legacy];
    }
    const staged = await this.stage(result);
    const receipt =
      staged.receipt ??
      (await this.store.transaction(async () => {
        const pending = await this.store.settlement(result.id);
        if (!pending) throw Error('Pending result missing');
        if (pending.receipt) return pending.receipt;
        if (pending.rulesVersion !== 1) throw Error('Unsupported result rules version');
        const at = new Date(pending.occurredAt);
        const entries =
          result.kind === 'ranked'
            ? await this.ranked.apply(result, at)
            : [await this.solo.apply(result, at)];
        for (const [index, entry] of entries.entries())
          await this.store.recordCurrency('match', result.id, result.names[index], entry.coins);
        await this.store.commitSettlement(result.id, entries);
        return entries;
      }));
    return this.withProfiles(result, receipt);
  }

  /** @template T @param {ResultPayload} result @param {T[]} receipt */
  async withProfiles(result, receipt) {
    const entries = [];
    for (const [index, entry] of receipt.entries())
      entries.push({
        ...entry,
        profile: await this.profiles.profile(result.names[index]),
      });
    return entries;
  }

  async recover() {
    await this.store.pruneReplays(Date.now() - RESULT_REPLAY_WINDOW);
    for (const result of await this.store.pendingSettlements()) await this.settle(result);
  }

  /** @param {string} code @param {string} account @param {string} token @param {number} since */
  async replay(code, account, token, since) {
    for (const row of await this.store.replays(code, since)) {
      const payload = /** @type {ResultPayload} */ (JSON.parse(String(row.payload)));
      const wire = JSON.parse(String(row.wire));
      const id = payload.names.indexOf(account);
      if (id >= 0 && wire.tokens[id] === tokenHash(token))
        return {
          payload,
          id,
          start: wire.start,
          finalState: wire.finalState,
          receipt: await this.withProfiles(payload, JSON.parse(String(row.receipt))),
        };
    }
  }
}
