import { AsyncLocalStorage } from 'node:async_hooks';

/** @typedef {import('node:sqlite').SQLInputValue} SQLValue */
/** @typedef {Record<string, import('node:sqlite').SQLOutputValue>} Row */
/** @typedef {{rows: Row[], rowsAffected: number}} QueryResult */
/** @typedef {{execute: (sql: string, args: SQLValue[]) => Promise<QueryResult>}} Executor */
/** @typedef {Executor & {commit: () => Promise<void>, rollback: () => Promise<void>, close: () => void}} SQLTransaction */
/** @typedef {Executor & {begin: () => Promise<SQLTransaction>, close: () => void | Promise<void>}} SQLDriver */
/** @typedef {{name:string, salt:string, password:string, scheme:string, email:string|null, version:number}} Credentials */
/** @typedef {{transaction: SQLTransaction, active: boolean, pending: Set<Promise<unknown>>, failed: boolean, failure: unknown}} TransactionScope */

/** Shared SQL and async transaction boundary for local SQLite and remote libSQL. */
export class SQLAccountsRepository {
  /** @type {AsyncLocalStorage<TransactionScope>} */
  #context = new AsyncLocalStorage();
  /** @type {Promise<unknown>} */
  #queue = Promise.resolve();
  /** @type {Set<Promise<unknown>>} */
  #pending = new Set();
  /** @type {Promise<void> | undefined} */
  #closing;

  /** @param {SQLDriver} driver @param {{serializeQueries?: boolean}} [options] */
  constructor(driver, { serializeQueries = false } = {}) {
    this.driver = driver;
    this.serializeQueries = serializeQueries;
    /** @type {Promise<void>} */
    this.ready = Promise.resolve();
  }

  /** @template T @param {() => Promise<T>} work */
  #exclusive(work) {
    const result = this.#queue.then(work, work);
    this.#queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  /** @template T @param {Promise<T>} result */
  #track(result) {
    this.#pending.add(result);
    result.then(
      () => this.#pending.delete(result),
      () => this.#pending.delete(result),
    );
    return result;
  }

  /** @template T @param {() => Promise<T>} work @param {boolean} serial */
  #schedule(work, serial) {
    if (this.#closing) return Promise.reject(Error('Accounts database is closed'));
    return this.#track(
      (async () => {
        await this.ready;
        return serial ? this.#exclusive(work) : work();
      })(),
    );
  }

  /** @param {string} sql @param {SQLValue[]} args */
  execute(sql, args = []) {
    const scope = this.#context.getStore();
    if (!scope) return this.#schedule(() => this.driver.execute(sql, args), this.serializeQueries);
    if (!scope.active) return Promise.reject(Error('Accounts transaction is closed'));
    return this.#within(scope, scope.transaction.execute(sql, args));
  }

  /** @template T @param {TransactionScope} scope @param {Promise<T>} result */
  #within(scope, result) {
    scope.pending.add(result);
    result.then(
      () => scope.pending.delete(result),
      (error) => {
        scope.pending.delete(result);
        if (!scope.failed) scope.failure = error;
        scope.failed = true;
      },
    );
    return result;
  }

  /** @param {string} sql @param {...SQLValue} args */
  async get(sql, ...args) {
    return (await this.execute(sql, args)).rows[0];
  }

  /** @param {string} sql @param {...SQLValue} args */
  async all(sql, ...args) {
    return (await this.execute(sql, args)).rows;
  }

  /** @param {string} sql @param {...SQLValue} args */
  async run(sql, ...args) {
    return { changes: (await this.execute(sql, args)).rowsAffected };
  }

  /**
   * A callback's queries use the same transaction across awaits. Queries outside
   * it use a separate remote stream, or wait for the local SQLite connection.
   * No writes are automatically retried after an unknown COMMIT outcome.
   * @template T @param {() => T | Promise<T>} fn
   */
  transaction(fn) {
    const existing = this.#context.getStore();
    if (existing) {
      if (!existing.active) return Promise.reject(Error('Accounts transaction is closed'));
      return this.#within(existing, Promise.resolve().then(fn));
    }
    return this.#schedule(async () => {
      const transaction = await this.driver.begin();
      /** @type {TransactionScope} */
      const scope = {
        transaction,
        active: true,
        pending: new Set(),
        failed: false,
        failure: undefined,
      };
      try {
        const result = await this.#context.run(scope, fn);
        while (scope.pending.size) await Promise.all([...scope.pending]);
        if (scope.failed) throw scope.failure;
        scope.active = false;
        await transaction.commit();
        return result;
      } catch (error) {
        scope.active = false;
        await Promise.allSettled([...scope.pending]);
        try {
          await transaction.rollback();
        } catch {
          // COMMIT may already have succeeded remotely. Preserve the original
          // failure; the caller must reconcile using its stable operation ID.
        }
        throw error;
      } finally {
        scope.active = false;
        transaction.close();
      }
    }, true);
  }

  close() {
    if (this.#context.getStore()?.active)
      return Promise.reject(Error('Cannot close accounts inside a transaction'));
    this.#closing ??= (async () => {
      await this.ready.catch(() => {});
      await Promise.allSettled([...this.#pending]);
      await this.#queue;
      await this.driver.close();
    })();
    return this.#closing;
  }

  /** Read the profile JSON and optimistic version from one database snapshot.
   * @param {string} name
   */
  async profileRecord(name) {
    const row = await this.get('SELECT data, profile_version FROM players WHERE name=?', name);
    if (typeof row?.data !== 'string') throw Error('Account not found');
    return { profile: JSON.parse(row.data), version: Number(row.profile_version) };
  }
  /** @param {string} name */
  async readProfile(name) {
    const row = await this.get('SELECT data FROM players WHERE name=?', name);
    if (typeof row?.data !== 'string') throw Error('Account not found');
    return JSON.parse(row.data);
  }
  /** @param {string} name */
  async profileVersion(name) {
    const row = await this.get('SELECT profile_version FROM players WHERE name=?', name);
    if (!row) throw Error('Account not found');
    return Number(row.profile_version);
  }
  /** @param {{ name: string, [key: string]: unknown }} profile */
  async saveProfile(profile) {
    const data = JSON.stringify(profile);
    await this.run(
      'UPDATE players SET data=?,profile_version=profile_version+1 WHERE name=? AND data<>?',
      data,
      profile.name,
      data,
    );
  }
  /** @param {string} season */
  async outOfSeason(season) {
    return (
      await this.all(
        "SELECT name FROM players WHERE (profile_season > '' AND profile_season < ?) OR profile_season > ?",
        season,
        season,
      )
    ).map((row) => String(row.name));
  }
  /** @param {string} season @param {number} mode */
  async leaders(season, mode) {
    const ladder = mode === 2 ? 'team' : 'solo';
    return (
      await this.all(
        `
      WITH current AS (
        SELECT name, json_extract(data,'$.displayName') AS displayName, ${ladder}_rp AS rp, ${ladder}_wins AS wins, ${ladder}_losses AS losses
        FROM players WHERE profile_season=?
        ORDER BY ${ladder}_rp DESC, ${ladder}_wins DESC, name LIMIT 50
      ), undated AS (
        SELECT name, json_extract(data,'$.displayName') AS displayName, ${ladder}_rp AS rp, ${ladder}_wins AS wins, ${ladder}_losses AS losses
        FROM players WHERE profile_season=''
        ORDER BY ${ladder}_rp DESC, ${ladder}_wins DESC, name LIMIT 50
      ), previous AS (
        SELECT name, json_extract(data,'$.displayName') AS displayName, CAST(${ladder}_rp * 0.6 AS INTEGER) AS rp, 0 AS wins, 0 AS losses
        FROM players WHERE (profile_season > '' AND profile_season < ?) OR profile_season > ?
        ORDER BY rp DESC, name LIMIT 50
      )
      SELECT * FROM current UNION ALL SELECT * FROM undated UNION ALL SELECT * FROM previous
      ORDER BY rp DESC, wins DESC, name LIMIT 50
    `,
        season,
        season,
        season,
      )
    ).map((row) => ({
      name: String(row.name),
      ...(typeof row.displayName === 'string' ? { displayName: row.displayName } : {}),
      rp: Number(row.rp),
      wins: Number(row.wins),
      losses: Number(row.losses),
    }));
  }
  /** @param {string[]} names */
  async matchmakingRows(names) {
    if (!names.length) return [];
    const placeholders = names.map(() => '?').join(',');
    return await this.all(
      `
      SELECT name, profile_season, solo_rp, team_rp, json_extract(data, '$.progress.attributes') AS attributes
      FROM players WHERE name IN (${placeholders})
    `,
      ...names,
    );
  }
  /** @param {string} identifier @returns {Promise<Credentials | null>} */
  async credentialsFor(identifier) {
    const row = await this.get(
      'SELECT name,salt,password,password_scheme,email,credentials_version FROM players WHERE name=? OR email=?',
      identifier,
      identifier,
    );
    if (!row) return null;
    return {
      name: String(row.name),
      salt: String(row.salt),
      password: String(row.password),
      scheme: String(row.password_scheme),
      email: typeof row.email === 'string' ? row.email : null,
      version: Number(row.credentials_version),
    };
  }
  /** @param {Credentials} expected */
  async credentialsMatch(expected) {
    const current = await this.credentialsFor(expected.name);
    return (
      current !== null &&
      current.version === expected.version &&
      current.password === expected.password &&
      current.salt === expected.salt &&
      current.scheme === expected.scheme &&
      current.email === expected.email
    );
  }
  /** @param {string} name @param {string|null} email @param {string} password @param {object} profile */
  async register(name, email, password, profile) {
    return (
      await this.run(
        "INSERT INTO players (name,salt,password,data,email,password_scheme) VALUES(?,'',?,?,?,'argon2id') ON CONFLICT DO NOTHING",
        name,
        password,
        JSON.stringify(profile),
        email,
      )
    ).changes;
  }
  /** @param {string} name @param {string} password */
  async replacePassword(name, password) {
    await this.run(
      "UPDATE players SET salt='',password=?,password_scheme='argon2id',credentials_version=credentials_version+1 WHERE name=?",
      password,
      name,
    );
  }
  /** @param {string} name @param {string} email */
  async setEmail(name, email) {
    await this.run(
      'UPDATE players SET email=?,credentials_version=credentials_version+1 WHERE name=?',
      email,
      name,
    );
  }
  /** @param {string} token @param {string} name @param {number} now @param {number} expires @param {boolean} remember */
  async addSession(token, name, now, expires, remember = true) {
    await this.run('DELETE FROM sessions WHERE expires < ?', now);
    await this.run(
      'INSERT INTO sessions (token,name,expires,remember) VALUES(?,?,?,?)',
      token,
      name,
      expires,
      Number(remember),
    );
  }
  /** @param {string} token @param {number} now */
  async sessionFor(token, now) {
    return await this.get(
      'SELECT name, expires, remember FROM sessions WHERE token=? AND expires>?',
      token,
      now,
    );
  }
  /** @param {string} token */
  async revokeSession(token) {
    await this.run('DELETE FROM sessions WHERE token=?', token);
  }
  /** @param {string} name */
  async revokeSessions(name) {
    await this.run('DELETE FROM sessions WHERE name=?', name);
  }
  /** @param {string} token @param {Credentials} row @param {number} expires */
  async addReset(token, row, expires) {
    await this.run('DELETE FROM password_resets WHERE expires<=? OR name=?', Date.now(), row.name);
    await this.run(
      'INSERT INTO password_resets (token,name,email,credentials_version,expires) VALUES(?,?,?,?,?)',
      token,
      row.name,
      row.email,
      row.version,
      expires,
    );
  }
  /** @param {string} token @param {number} now */
  async resetFor(token, now) {
    const row = await this.get(
      'SELECT name,email,credentials_version FROM password_resets WHERE token=? AND expires>?',
      token,
      now,
    );
    return row && typeof row.name === 'string' && typeof row.email === 'string'
      ? { name: row.name, email: row.email, version: Number(row.credentials_version) }
      : null;
  }
  /** @param {string} name */
  async revokeResets(name) {
    await this.run('DELETE FROM password_resets WHERE name=?', name);
  }
  /** @param {string} token */
  async revokeReset(token) {
    await this.run('DELETE FROM password_resets WHERE token=?', token);
  }
  /** @param {1 | 2} mode @param {string} a @param {string} b @param {string} day */
  async pairCount(mode, a, b, day) {
    const table = mode === 1 ? 'matches' : 'team_pairs';
    const row = await this.get(
      `SELECT count(*) n FROM ${table} WHERE ((a=? AND b=?) OR (a=? AND b=?)) AND day=?`,
      a,
      b,
      b,
      a,
      day,
    );
    return Number(row?.n ?? 0);
  }
  /** @param {1|2} mode @param {string[]} names @param {string} day */
  async blockedPairs(mode, names, day) {
    if (names.length < 2) return [];
    const table = mode === 1 ? 'matches' : 'team_pairs';
    const placeholders = names.map(() => '?').join(',');
    return (
      await this.all(
        `
      SELECT min(a,b) AS first, max(a,b) AS second
      FROM ${table}
      WHERE day=? AND a IN (${placeholders}) AND b IN (${placeholders})
      GROUP BY first, second HAVING count(*) >= 3
    `,
        day,
        ...names,
        ...names,
      )
    ).map((row) => [String(row.first), String(row.second)]);
  }
  /** @param {'matches'|'team_matches'|'solo_results'} table @param {string} id */
  async readResult(table, id) {
    const row = await this.get(`SELECT result FROM ${table} WHERE id=?`, id);
    return typeof row?.result === 'string' ? JSON.parse(row.result) : undefined;
  }
  /** @param {string} id @param {readonly string[]} names @param {string} day */
  async insertSoloRankedPair(id, names, day) {
    await this.run('INSERT INTO matches VALUES(?,?,?,?,?)', id, names[0], names[1], day, '{}');
  }

  /** @param {string} id */
  async settlement(id) {
    const row = await this.get(
      'SELECT payload, rules_version, occurred_at, receipt FROM settlement_log WHERE id=?',
      id,
    );
    return typeof row?.payload === 'string' && typeof row.occurred_at === 'string'
      ? {
          payload: row.payload,
          rulesVersion: Number(row.rules_version),
          occurredAt: row.occurred_at,
          receipt: typeof row.receipt === 'string' ? JSON.parse(row.receipt) : null,
        }
      : undefined;
  }
  /** @param {string} id @param {string} payload @param {string} occurredAt */
  async stageSettlement(id, payload, occurredAt) {
    await this.run(
      'INSERT INTO settlement_log (id,payload,occurred_at) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',
      id,
      payload,
      occurredAt,
    );
  }
  /** @param {string} id @param {string} code @param {object} wire */
  async stageReplay(id, code, wire) {
    await this.run(
      'INSERT INTO settlement_replay VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',
      id,
      code,
      JSON.stringify(wire),
    );
  }
  async pendingSettlements() {
    return (
      await this.all(
        'SELECT payload FROM settlement_log WHERE settled_at IS NULL ORDER BY occurred_at, rowid',
      )
    ).map((row) => JSON.parse(String(row.payload)));
  }
  /** @param {string} id @param {{ coins: number }[]} receipt */
  async commitSettlement(id, receipt) {
    const result = await this.run(
      'UPDATE settlement_log SET receipt=?, settled_at=? WHERE id=? AND settled_at IS NULL',
      JSON.stringify(receipt),
      Date.now(),
      id,
    );
    if (!result.changes) throw Error('Pending result missing');
  }
  /** @param {string} code @param {number} since */
  async replays(code, since) {
    return await this.all(
      `
      SELECT payload, wire, receipt FROM settlement_replay AS r
      JOIN settlement_log AS s ON s.id=r.id
      WHERE r.code=? AND s.settled_at>=?
      ORDER BY s.settled_at DESC
    `,
      code,
      since,
    );
  }
  /** @param {number} before */
  async pruneReplays(before) {
    await this.run(
      `
        DELETE FROM settlement_replay AS r
        WHERE EXISTS (SELECT 1 FROM settlement_log AS s WHERE s.id=r.id AND s.settled_at < ?)
      `,
      before,
    );
  }
  /**
   * @param {'match'|'purchase'} operation @param {string} reference
   * @param {string} player @param {number} delta
   */
  async recordCurrency(operation, reference, player, delta) {
    if (delta)
      await this.run(
        'INSERT INTO currency_ledger VALUES(?,?,?,?)',
        operation,
        reference,
        player,
        delta,
      );
  }
  /**
   * @param {string} name @param {string} item @param {number} price @param {string} date
   */
  async recordPurchase(name, item, price, date) {
    await this.run('INSERT INTO purchase_receipts VALUES(?,?,?,?)', name, item, price, date);
    await this.recordCurrency('purchase', item, name, -price);
  }
  /** @param {string} id @param {string} a @param {string} b @param {string} day */
  async insertTeamPair(id, a, b, day) {
    await this.run('INSERT INTO team_pairs VALUES(?,?,?,?)', id, a, b, day);
  }
}
