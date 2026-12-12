import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** A local Hrana v2 HTTP endpoint backed by real SQLite, for driver boundary tests.
 * It exercises the official HTTP client without sending test accounts externally.
 * @param {{foreignKeys?: boolean}} [options]
 */
export async function libsqlHttpServer({ foreignKeys = true } = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'street-hoops-libsql-'));
  const file = path.join(directory, 'accounts.sqlite');
  const seed = new DatabaseSync(file);
  seed.exec('PRAGMA journal_mode=WAL');
  seed.close();
  /** @type {Map<string, {db: DatabaseSync, sql: Map<number,string>}>} */
  const sessions = new Map();
  /** @type {string[]} */
  const statements = [];
  const faults = { block: false, loseCommitResponse: false, delayMs: 0 };
  let serial = 0;

  /** @param {any} value */
  function input(value) {
    if (value.type === 'null') return null;
    if (value.type === 'integer') return Number(value.value);
    if (value.type === 'blob') return Buffer.from(value.base64, 'base64');
    return value.value;
  }
  /** @param {any} value */
  function output(value) {
    if (value === null) return { type: 'null' };
    if (typeof value === 'string') return { type: 'text', value };
    if (typeof value === 'bigint' || Number.isInteger(value))
      return { type: 'integer', value: String(value) };
    if (typeof value === 'number') return { type: 'float', value };
    return { type: 'blob', base64: Buffer.from(value).toString('base64') };
  }
  /** @param {{db: DatabaseSync, sql: Map<number,string>}} session @param {any} stmt */
  function statement(session, stmt) {
    const sql = stmt.sql ?? session.sql.get(stmt.sql_id);
    if (typeof sql !== 'string') throw Error('SQL statement missing');
    statements.push(sql);
    if (/PRAGMA\s+(user_version\s*=|journal_mode)/i.test(sql))
      throw Error('Unsupported Turso pragma');
    const prepared = session.db.prepare(sql);
    const columns = prepared.columns().map((column) => column.name);
    const rows = prepared.all(...(stmt.args ?? []).map(input));
    return {
      cols: columns.map((name) => ({ name })),
      rows: stmt.want_rows ? rows.map((row) => columns.map((name) => output(row[name]))) : [],
      affected_row_count: Number(session.db.prepare('SELECT changes() n').get()?.n ?? 0),
      last_insert_rowid: String(session.db.prepare('SELECT last_insert_rowid() n').get()?.n ?? 0),
    };
  }
  /** @param {any} condition @param {any[]} results @param {any[]} errors @returns {boolean} */
  function matches(condition, results, errors) {
    if (!condition) return true;
    if (condition.type === 'ok') return results[condition.step] !== null;
    if (condition.type === 'error') return errors[condition.step] !== null;
    if (condition.type === 'not') return !matches(condition.cond, results, errors);
    if (condition.type === 'and')
      return condition.conds.every((/** @type {any} */ c) => matches(c, results, errors));
    if (condition.type === 'or')
      return condition.conds.some((/** @type {any} */ c) => matches(c, results, errors));
    throw Error('Unknown batch condition');
  }
  /** @param {{db: DatabaseSync, sql: Map<number,string>}} session @param {any} request */
  function handle(session, request) {
    if (request.type === 'store_sql') session.sql.set(request.sql_id, request.sql);
    else if (request.type === 'close_sql') session.sql.delete(request.sql_id);
    else if (request.type === 'execute')
      return { type: 'execute', result: statement(session, request.stmt) };
    else if (request.type === 'sequence') {
      statements.push(request.sql);
      if (/PRAGMA\s+(user_version\s*=|journal_mode)/i.test(request.sql))
        throw Error('Unsupported Turso pragma');
      session.db.exec(request.sql);
    } else if (request.type === 'batch') {
      /** @type {any[]} */ const step_results = [];
      /** @type {any[]} */ const step_errors = [];
      for (const step of request.batch.steps) {
        let result = null,
          error = null;
        if (matches(step.condition, step_results, step_errors)) {
          try {
            result = statement(session, step.stmt);
          } catch (cause) {
            error = { message: String(cause), code: 'SQLITE_ERROR' };
          }
        }
        step_results.push(result);
        step_errors.push(error);
      }
      return { type: 'batch', result: { step_results, step_errors } };
    } else if (request.type !== 'close') throw Error('Unknown request type');
    return { type: request.type };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (faults.delayMs) await new Promise((resolve) => setTimeout(resolve, faults.delayMs));
      let baton = body.baton;
      let session = sessions.get(baton);
      if (!session) {
        baton = String(++serial);
        const db = new DatabaseSync(file);
        db.exec(`PRAGMA foreign_keys=${foreignKeys ? 'ON' : 'OFF'}`);
        session = { db, sql: new Map() };
        sessions.set(baton, session);
      }
      let closes = false,
        committed = false;
      const results = body.requests.map((/** @type {any} */ request) => {
        try {
          if (faults.block && request.type !== 'close')
            throw Error('BLOCKED fake-secret-token database.turso.io');
          const response = handle(session, request);
          if (request.type === 'close') closes = true;
          if (request.type === 'execute' && /^COMMIT\b/i.test(request.stmt.sql ?? ''))
            committed = true;
          return { type: 'ok', response };
        } catch (error) {
          return {
            type: 'error',
            error: { code: faults.block ? 'BLOCKED' : 'SQLITE_ERROR', message: String(error) },
          };
        }
      });
      if (closes) {
        session.db.close();
        sessions.delete(baton);
        baton = null;
      }
      if (committed && faults.loseCommitResponse) {
        faults.loseCommitResponse = false;
        res.writeHead(503).end('Lost commit response fake-secret-token');
      } else
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ baton, base_url: null, results }));
    } catch {
      res.writeHead(500).end('Fixture request failed');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${address.port}`,
    file,
    faults,
    statements,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
      for (const session of sessions.values()) session.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
