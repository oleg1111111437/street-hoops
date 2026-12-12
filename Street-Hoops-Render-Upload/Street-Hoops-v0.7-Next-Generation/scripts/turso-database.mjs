import { TursoAccountsRepository } from '../server/accounts/turso-repository.mjs';
import {
  exportSQLiteDatabase,
  importSQLiteDatabase,
  inspectTransfer,
} from '../server/accounts/data-transfer.mjs';

const [action, file, confirmation, ...extra] = process.argv.slice(2);
let database;
try {
  const valid =
    !extra.length &&
    ((action === 'inspect' && !file && !confirmation) ||
      (action === 'backup' && file && !confirmation) ||
      (action === 'import' && file && confirmation === '--server-stopped'));
  if (!valid)
    throw Error(
      'Usage: turso-database.mjs inspect | backup <new-file> | import <sqlite-backup> --server-stopped',
    );
  database = new TursoAccountsRepository({
    url: process.env.TURSO_DATABASE_URL || '',
    authToken: process.env.TURSO_AUTH_TOKEN || '',
  });
  await database.ready;
  const result =
    action === 'inspect'
      ? await inspectTransfer(database)
      : action === 'backup'
        ? await exportSQLiteDatabase(database, file)
        : await importSQLiteDatabase(file, database);
  console.log(JSON.stringify({ ok: true, ...result }));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Database transfer failed.');
  process.exitCode = 1;
} finally {
  await database?.close();
}
