import { DatabaseSync } from 'node:sqlite';
import { migrate } from './schema.mjs';

export class SQLiteAccountsRepository {
  /** @param {string} file */
  constructor(file) {
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA foreign_keys=ON;');
      migrate(this);
      this.db.exec('PRAGMA journal_mode=WAL;');
    } catch (error) {
      this.close();
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  /** @template T @param {() => T} fn */
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** @param {string} name */
  readProfile(name) {
    const row = this.db.prepare('SELECT data FROM players WHERE name=?').get(name);
    if (typeof row?.data !== 'string') throw Error('Account not found');
    return JSON.parse(row.data);
  }
  /** @param {{ name: string }} profile */
  saveProfile(profile) {
    this.db
      .prepare('UPDATE players SET data=? WHERE name=?')
      .run(JSON.stringify(profile), profile.name);
  }
  /** @param {string} season */
  outOfSeason(season) {
    return this.db
      .prepare(
        "SELECT name FROM players WHERE (profile_season > '' AND profile_season < ?) OR profile_season > ?",
      )
      .all(season, season)
      .map((row) => String(row.name));
  }
  /** @param {string} season @param {number} mode */
  leaders(season, mode) {
    const ladder = mode === 2 ? 'team' : 'solo';
    return this.db
      .prepare(
        `
      WITH current AS (
        SELECT name, ${ladder}_rp AS rp, ${ladder}_wins AS wins, ${ladder}_losses AS losses
        FROM players WHERE profile_season=?
        ORDER BY ${ladder}_rp DESC, ${ladder}_wins DESC, name LIMIT 50
      ), undated AS (
        SELECT name, ${ladder}_rp AS rp, ${ladder}_wins AS wins, ${ladder}_losses AS losses
        FROM players WHERE profile_season=''
        ORDER BY ${ladder}_rp DESC, ${ladder}_wins DESC, name LIMIT 50
      ), previous AS (
        SELECT name, CAST(${ladder}_rp * 0.6 AS INTEGER) AS rp, 0 AS wins, 0 AS losses
        FROM players WHERE (profile_season > '' AND profile_season < ?) OR profile_season > ?
        ORDER BY rp DESC, name LIMIT 50
      )
      SELECT * FROM current UNION ALL SELECT * FROM undated UNION ALL SELECT * FROM previous
      ORDER BY rp DESC, wins DESC, name LIMIT 50
    `,
      )
      .all(season, season, season)
      .map((row) => ({
        name: String(row.name),
        rp: Number(row.rp),
        wins: Number(row.wins),
        losses: Number(row.losses),
      }));
  }
  /** @param {string[]} names */
  matchmakingRows(names) {
    if (!names.length) return [];
    const placeholders = names.map(() => '?').join(',');
    return this.db
      .prepare(
        `
      SELECT name, profile_season, solo_rp, team_rp, json_extract(data, '$.progress.attributes') AS attributes
      FROM players WHERE name IN (${placeholders})
    `,
      )
      .all(...names);
  }
  /** @param {string} name */
  passwordFor(name) {
    return this.db.prepare('SELECT salt,password FROM players WHERE name=?').get(name);
  }
  /** @param {string} name @param {string} salt @param {string} password @param {object} profile */
  register(name, salt, password, profile) {
    return this.db
      .prepare(
        'INSERT INTO players (name,salt,password,data) VALUES(?,?,?,?) ON CONFLICT(name) DO NOTHING',
      )
      .run(name, salt, password, JSON.stringify(profile)).changes;
  }
  /** @param {string} token @param {string} name @param {number} now @param {number} expires */
  addSession(token, name, now, expires) {
    this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(now);
    this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(token, name, expires);
  }
  /** @param {string} token @param {number} now */
  sessionFor(token, now) {
    return this.db
      .prepare('SELECT name, expires FROM sessions WHERE token=? AND expires>?')
      .get(token, now);
  }
  /** @param {string} token */
  revokeSession(token) {
    this.db.prepare('DELETE FROM sessions WHERE token=?').run(token);
  }
  /** @param {1 | 2} mode @param {string} a @param {string} b @param {string} day */
  pairCount(mode, a, b, day) {
    const table = mode === 1 ? 'matches' : 'team_pairs';
    const row = this.db
      .prepare(`SELECT count(*) n FROM ${table} WHERE ((a=? AND b=?) OR (a=? AND b=?)) AND day=?`)
      .get(a, b, b, a, day);
    return Number(row?.n ?? 0);
  }
  /** @param {1|2} mode @param {string[]} names @param {string} day */
  blockedPairs(mode, names, day) {
    if (names.length < 2) return [];
    const table = mode === 1 ? 'matches' : 'team_pairs';
    const placeholders = names.map(() => '?').join(',');
    return this.db
      .prepare(
        `
      SELECT min(a,b) AS first, max(a,b) AS second
      FROM ${table}
      WHERE day=? AND a IN (${placeholders}) AND b IN (${placeholders})
      GROUP BY first, second HAVING count(*) >= 3
    `,
      )
      .all(day, ...names, ...names)
      .map((row) => [String(row.first), String(row.second)]);
  }
  /** @param {'matches'|'team_matches'|'solo_results'} table @param {string} id */
  readResult(table, id) {
    const row = this.db.prepare(`SELECT result FROM ${table} WHERE id=?`).get(id);
    return typeof row?.result === 'string' ? JSON.parse(row.result) : undefined;
  }
  /** @param {string} id @param {readonly string[]} names @param {string} day */
  insertSoloRankedPair(id, names, day) {
    this.db.prepare('INSERT INTO matches VALUES(?,?,?,?,?)').run(id, names[0], names[1], day, '{}');
  }

  /** @param {string} id */
  settlement(id) {
    const row = this.db
      .prepare('SELECT payload, rules_version, occurred_at, receipt FROM settlement_log WHERE id=?')
      .get(id);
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
  stageSettlement(id, payload, occurredAt) {
    this.db
      .prepare(
        'INSERT INTO settlement_log (id,payload,occurred_at) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',
      )
      .run(id, payload, occurredAt);
  }
  /** @param {string} id @param {string} code @param {object} wire */
  stageReplay(id, code, wire) {
    this.db
      .prepare('INSERT INTO settlement_replay VALUES(?,?,?) ON CONFLICT(id) DO NOTHING')
      .run(id, code, JSON.stringify(wire));
  }
  pendingSettlements() {
    return this.db
      .prepare(
        'SELECT payload FROM settlement_log WHERE settled_at IS NULL ORDER BY occurred_at, rowid',
      )
      .all()
      .map((row) => JSON.parse(String(row.payload)));
  }
  /** @param {string} id @param {{ coins: number }[]} receipt */
  commitSettlement(id, receipt) {
    const result = this.db
      .prepare(
        'UPDATE settlement_log SET receipt=?, settled_at=? WHERE id=? AND settled_at IS NULL',
      )
      .run(JSON.stringify(receipt), Date.now(), id);
    if (!result.changes) throw Error('Pending result missing');
  }
  /** @param {string} code @param {number} since */
  replays(code, since) {
    return this.db
      .prepare(
        `
      SELECT payload, wire, receipt FROM settlement_replay AS r
      JOIN settlement_log AS s ON s.id=r.id
      WHERE r.code=? AND s.settled_at>=?
      ORDER BY s.settled_at DESC
    `,
      )
      .all(code, since);
  }
  /** @param {number} before */
  pruneReplays(before) {
    this.db
      .prepare(
        `
        DELETE FROM settlement_replay AS r
        WHERE EXISTS (SELECT 1 FROM settlement_log AS s WHERE s.id=r.id AND s.settled_at < ?)
      `,
      )
      .run(before);
  }
  /**
   * @param {'match'|'purchase'} operation @param {string} reference
   * @param {string} player @param {number} delta
   */
  recordCurrency(operation, reference, player, delta) {
    if (delta)
      this.db
        .prepare('INSERT INTO currency_ledger VALUES(?,?,?,?)')
        .run(operation, reference, player, delta);
  }
  /**
   * @param {string} name @param {string} item @param {number} price @param {string} date
   */
  recordPurchase(name, item, price, date) {
    this.db.prepare('INSERT INTO purchase_receipts VALUES(?,?,?,?)').run(name, item, price, date);
    this.recordCurrency('purchase', item, name, -price);
  }
  /** @param {string} id @param {string} a @param {string} b @param {string} day */
  insertTeamPair(id, a, b, day) {
    this.db.prepare('INSERT INTO team_pairs VALUES(?,?,?,?)').run(id, a, b, day);
  }
}
