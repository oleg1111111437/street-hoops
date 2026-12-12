export const migrations = [
  `
    CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, name TEXT NOT NULL REFERENCES players(name), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, day TEXT NOT NULL, result TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS pair_day ON matches(a,b,day);
    CREATE TABLE IF NOT EXISTS team_matches (id TEXT PRIMARY KEY, day TEXT NOT NULL, result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS team_pairs (id TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, day TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS team_pair_day ON team_pairs(a,b,day);
    CREATE TABLE IF NOT EXISTS solo_results (id TEXT PRIMARY KEY, name TEXT NOT NULL, result TEXT NOT NULL);

    CREATE TABLE settlement_log (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL CHECK (json_valid(payload)),
      rules_version INTEGER NOT NULL DEFAULT 1 CHECK (rules_version > 0),
      occurred_at TEXT NOT NULL,
      receipt TEXT CHECK (json_valid(receipt)),
      settled_at INTEGER,
      CHECK ((receipt IS NULL) = (settled_at IS NULL))
    );
    CREATE INDEX settlement_pending ON settlement_log(occurred_at, id) WHERE settled_at IS NULL;
    CREATE TABLE settlement_replay (
      id TEXT PRIMARY KEY NOT NULL REFERENCES settlement_log(id),
      code TEXT NOT NULL,
      wire TEXT NOT NULL CHECK (json_valid(wire))
    );
    CREATE INDEX settlement_replay_code ON settlement_replay(code);
    CREATE TABLE currency_ledger (
      operation TEXT NOT NULL CHECK (operation IN ('match', 'purchase')),
      reference TEXT NOT NULL,
      player TEXT NOT NULL REFERENCES players(name),
      delta INTEGER NOT NULL CHECK (delta <> 0),
      PRIMARY KEY (operation, reference, player)
    );
    CREATE TABLE purchase_receipts (
      player TEXT NOT NULL REFERENCES players(name),
      item TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      purchased_at TEXT NOT NULL,
      PRIMARY KEY (player, item)
    );
  `,
  `
    ALTER TABLE players ADD COLUMN profile_season TEXT GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.season'), ''));
    ALTER TABLE players ADD COLUMN solo_rp INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.rp'), 0));
    ALTER TABLE players ADD COLUMN solo_wins INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.wins'), 0));
    ALTER TABLE players ADD COLUMN solo_losses INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.losses'), 0));
    ALTER TABLE players ADD COLUMN team_rp INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.team.rp'), 0));
    ALTER TABLE players ADD COLUMN team_wins INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.team.wins'), 0));
    ALTER TABLE players ADD COLUMN team_losses INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(data,'$.team.losses'), 0));
    CREATE INDEX players_solo_leaders ON players(profile_season, solo_rp DESC, solo_wins DESC, name);
    CREATE INDEX players_team_leaders ON players(profile_season, team_rp DESC, team_wins DESC, name);
  `,
  `
    CREATE INDEX matches_by_day ON matches(day, a, b);
    CREATE INDEX team_pairs_by_day ON team_pairs(day, a, b);
  `,
  `
    ALTER TABLE players ADD COLUMN email TEXT COLLATE NOCASE;
    CREATE UNIQUE INDEX players_email ON players(email) WHERE email IS NOT NULL;
    ALTER TABLE players ADD COLUMN password_scheme TEXT NOT NULL DEFAULT 'scrypt'
      CHECK (password_scheme IN ('scrypt', 'argon2id'));
    ALTER TABLE players ADD COLUMN credentials_version INTEGER NOT NULL DEFAULT 0
      CHECK (credentials_version >= 0);
    ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 1
      CHECK (remember IN (0, 1));
    CREATE INDEX sessions_player ON sessions(name);
    CREATE TABLE password_resets (
      token TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE REFERENCES players(name),
      email TEXT NOT NULL,
      credentials_version INTEGER NOT NULL,
      expires INTEGER NOT NULL
    );
  `,
  `
    ALTER TABLE players ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 0
      CHECK (profile_version >= 0);
  `,
];

export const ACCOUNTS_SCHEMA_VERSION = migrations.length;

/** @param {import('./sqlite-repository.mjs').SQLiteAccountsRepository} store */
export function migrate(store) {
  const { db } = store;
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (!Number.isInteger(version) || version < 0 || version > ACCOUNTS_SCHEMA_VERSION)
    throw Error('Unsupported accounts database schema');
  if (version === ACCOUNTS_SCHEMA_VERSION) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    const current = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (!Number.isInteger(current) || current < version || current > ACCOUNTS_SCHEMA_VERSION)
      throw Error('Unsupported accounts database schema');
    for (let index = current; index < ACCOUNTS_SCHEMA_VERSION; index++) {
      db.exec(migrations[index]);
      db.exec(`PRAGMA user_version=${index + 1}`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
