import { backupDatabase, restoreDatabase, verifyDatabase } from '../server/database-backup.mjs';

const [action, source, destination, confirmation, ...extra] = process.argv.slice(2);
try {
  if (extra.length) throw Error('Unexpected arguments.');
  if (action === 'verify' && source && !destination) {
    console.log(JSON.stringify({ ok: true, ...verifyDatabase(source) }));
  } else if (action === 'backup' && source && destination && !confirmation) {
    console.log(JSON.stringify({ ok: true, ...(await backupDatabase(source, destination)) }));
  } else if (action === 'restore' && source && destination && confirmation === '--server-stopped') {
    console.log(JSON.stringify({ ok: true, ...(await restoreDatabase(source, destination)) }));
  } else {
    throw Error(
      'Usage: node scripts/database.mjs verify <file> | backup <source> <new-file> | restore <backup> <new-file> --server-stopped',
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Database operation failed.');
  process.exitCode = 1;
}
