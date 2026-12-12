import { DatabaseSync } from 'node:sqlite';
import { migrate } from './schema.mjs';
import { SQLAccountsRepository } from './sql-repository.mjs';

/** @typedef {import('./sql-repository.mjs').Credentials} Credentials */

export class SQLiteAccountsRepository extends SQLAccountsRepository {
  /** @param {string} file */
  constructor(file) {
    const db = new DatabaseSync(file);
    /** @param {string} sql @param {import('./sql-repository.mjs').SQLValue[]} args */
    const execute = async (sql, args) => {
      const rows = db.prepare(sql).all(...args);
      const rowsAffected = Number(db.prepare('SELECT changes() AS n').get()?.n ?? 0);
      return { rows, rowsAffected };
    };
    super(
      {
        execute,
        async begin() {
          db.exec('BEGIN IMMEDIATE');
          let closed = false;
          return {
            execute,
            async commit() {
              db.exec('COMMIT');
              closed = true;
            },
            async rollback() {
              if (!closed) db.exec('ROLLBACK');
              closed = true;
            },
            close() {
              if (!closed) db.exec('ROLLBACK');
              closed = true;
            },
          };
        },
        close() {
          db.close();
        },
      },
      { serializeQueries: true },
    );
    this.db = db;
    try {
      db.exec('PRAGMA foreign_keys=ON;');
      migrate(this);
      db.exec('PRAGMA journal_mode=WAL;');
    } catch (error) {
      db.close();
      throw error;
    }
  }
}
