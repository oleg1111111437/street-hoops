import { createClient } from '@libsql/client/http';
import { SQLAccountsRepository } from './sql-repository.mjs';
import { ACCOUNTS_SCHEMA_VERSION, migrations } from './schema.mjs';
import { StorageUnavailableError } from './storage-error.mjs';

/** @typedef {import('@libsql/client/http').Client} Client */
/** @typedef {import('@libsql/client/http').Transaction} Transaction */
/** @typedef {import('@libsql/client/http').ResultSet} ResultSet */
/** @typedef {import('./sql-repository.mjs').SQLValue} SQLValue */

export const TURSO_REQUEST_TIMEOUT_MS = 8_000;

/** @param {string} value */
export function tursoHttpsUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error('Turso requires a valid secure database URL.');
  }
  if (
    !['libsql:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.port && url.port !== '443') ||
    !['', '/'].includes(url.pathname) ||
    !url.hostname.endsWith('.turso.io')
  )
    throw Error('Turso requires its HTTPS or libsql cloud URL without credentials or options.');
  return `https://${url.host}/`;
}

/** Native fetch keeps the deadline active until the response body is consumed.
 * Redirects and a protocol-provided base URL cannot send credentials elsewhere.
 * @param {{origin: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 */
export function createTursoFetch({
  origin,
  timeoutMs = TURSO_REQUEST_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const allowedOrigin = new URL(tursoHttpsUrl(origin)).origin;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > TURSO_REQUEST_TIMEOUT_MS)
    throw Error('Invalid Turso request timeout.');
  /** @param {Request} request */
  return async (request) => {
    const url = new URL(request.url);
    if (
      url.origin !== allowedOrigin ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443')
    )
      throw new StorageUnavailableError();
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([request.signal, deadline]);
    return fetchImpl(request, { signal, redirect: 'error' });
  };
}

/** @template T @param {() => T | Promise<T>} work */
async function safely(work) {
  try {
    return await work();
  } catch {
    // Provider errors can contain SQL, tokens or endpoints. Public errors never do.
    throw new StorageUnavailableError();
  }
}

/** @param {SQLValue[]} args @returns {import('@libsql/client/http').InValue[]} */
function values(args) {
  return args.map((value) =>
    ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : value,
  );
}

/** @param {ResultSet} result @returns {import('./sql-repository.mjs').QueryResult} */
function normalized(result) {
  return {
    rows: result.rows.map((row) =>
      Object.fromEntries(
        result.columns.map((name, index) => {
          const value = row[index];
          return [name, value instanceof ArrayBuffer ? new Uint8Array(value) : value];
        }),
      ),
    ),
    rowsAffected: result.rowsAffected,
  };
}

/** @param {Client | Transaction} connection @param {string} sql @param {SQLValue[]} [args] */
async function execute(connection, sql, args = []) {
  return safely(async () => normalized(await connection.execute({ sql, args: values(args) })));
}

/** Verify the connection's constraint enforcement before any writes. A PRAGMA
 * sent through a separate client.execute() would affect a different stream.
 * @param {Client} client
 */
async function beginChecked(client) {
  const tx = await safely(() => client.transaction('write'));
  try {
    const result = await execute(tx, 'PRAGMA foreign_keys');
    if (Number(result.rows[0]?.foreign_keys) !== 1) throw new StorageUnavailableError();
    return tx;
  } catch (error) {
    try {
      await tx.rollback();
    } catch {
      /* Preserve failure. */
    }
    tx.close();
    throw error;
  }
}

/** @param {Client} client @returns {import('./sql-repository.mjs').SQLDriver} */
function driverFor(client) {
  return {
    execute: (sql, args) => execute(client, sql, args),
    async begin() {
      const tx = await beginChecked(client);
      return {
        execute: (sql, args) => execute(tx, sql, args),
        commit: () => safely(() => tx.commit()),
        rollback: () => safely(() => tx.rollback()),
        close() {
          tx.close();
        },
      };
    },
    close() {
      client.close();
    },
  };
}

/**
 * Remote libSQL cannot write PRAGMA user_version. Refuse an unmanaged existing
 * database: importing its data and establishing metadata is an explicit action.
 * @param {Client} client
 */
async function migrateRemote(client) {
  const tx = await beginChecked(client);
  try {
    const tables = (
      await execute(
        tx,
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'",
      )
    ).rows.map((row) => String(row.name));
    const managed = tables.includes('street_hoops_schema');
    if (!managed && tables.length)
      throw Error('Existing Turso data requires an explicit verified import.');
    let version = 0;
    if (managed) {
      const rows = (await execute(tx, 'SELECT id, version FROM street_hoops_schema')).rows;
      if (rows.length !== 1 || rows[0].id !== 1)
        throw Error('Unsupported accounts database schema');
      version = Number(rows[0].version);
      if (!Number.isInteger(version) || version < 0 || version > ACCOUNTS_SCHEMA_VERSION)
        throw Error('Unsupported accounts database schema');
    }
    if (version < ACCOUNTS_SCHEMA_VERSION) {
      const sql = [
        !managed
          ? 'CREATE TABLE street_hoops_schema (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL CHECK(version>=0));'
          : '',
        ...migrations.slice(version),
        `INSERT INTO street_hoops_schema(id,version) VALUES(1,${ACCOUNTS_SCHEMA_VERSION}) ON CONFLICT(id) DO UPDATE SET version=excluded.version;`,
      ].join('\n');
      await safely(() => tx.executeMultiple(sql));
    }
    await safely(() => tx.commit());
  } catch (error) {
    try {
      await tx.rollback();
    } catch {
      /* Preserve original or unknown COMMIT outcome. */
    }
    throw error;
  } finally {
    tx.close();
  }
}

export class TursoAccountsRepository extends SQLAccountsRepository {
  /** @param {{url: string, authToken: string, client?: Client}} options */
  constructor({ url, authToken, client }) {
    const httpsUrl = tursoHttpsUrl(url);
    if (typeof authToken !== 'string' || !authToken.trim())
      throw Error('Turso requires a database authentication token.');
    const connection =
      client ??
      createClient({
        url: httpsUrl,
        authToken,
        tls: true,
        intMode: 'number',
        concurrency: 8,
        fetch: createTursoFetch({ origin: httpsUrl }),
      });
    super(driverFor(connection));
    this.ready = migrateRemote(connection);
    // Preserve rejection for startup while preventing a constructor-time
    // unhandled rejection before the owner can await .ready or close().
    void this.ready.catch(() => {});
  }
}
