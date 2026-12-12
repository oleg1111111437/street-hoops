import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readServerConfig } from '../server/config.mjs';
import { validateStorage } from '../server/persistence-policy.mjs';
import { createServer } from '../server/bootstrap.mjs';

test('free Render can use authoritative Turso storage without an ephemeral SQLite fallback', () => {
  const config = readServerConfig({
    RENDER: 'true',
    RENDER_EXTERNAL_URL: 'https://game.onrender.com',
    TURSO_DATABASE_URL: 'libsql://test-fixture.turso.io',
    TURSO_AUTH_TOKEN: 'test-only-token',
    DB_PATH: ':memory:',
  });
  assert.equal(config.storage, 'turso');
  assert.doesNotThrow(() => validateStorage(config));
  assert.throws(
    () => validateStorage({ ...config, turso: { ...config.turso, authToken: '' } }),
    /TURSO_AUTH_TOKEN/,
  );
  assert.throws(() => validateStorage({ ...config, publicOrigin: 'http://game.example' }), /HTTPS/);
  assert.throws(() => validateStorage({ ...config, secureCookies: false }), /Secure/);
  for (const url of [
    'file:hoops.sqlite',
    'http://test-fixture.turso.io',
    'https://attacker.example',
    'https://user:secret@test-fixture.turso.io',
    'https://test-fixture.turso.io?auth=secret',
    'https://test-fixture.turso.io/path',
    'https://test-fixture.turso.io.attacker.example',
  ])
    assert.throws(
      () => validateStorage({ ...config, turso: { ...config.turso, url } }),
      /secure Turso/,
    );
  assert.throws(() => validateStorage({ ...config, storage: 'sqlite' }), /credentials/);
  assert.throws(() => validateStorage({ ...config, storage: 'unknown' }), /DATABASE_PROVIDER/);
  assert.throws(
    () => validateStorage(readServerConfig({ TURSO_AUTH_TOKEN: 'test-only-token' })),
    /credentials/,
  );
});

test('production preflight fails before the accounts database is opened or migrated', async () => {
  let opened = false;
  const service = createServer({
    config: readServerConfig({
      NODE_ENV: 'production',
      DB_PATH: ':memory:',
      PUBLIC_ORIGIN: 'https://game.example',
    }),
    open: () => {
      opened = true;
      throw Error('Must not open a temporary production database');
    },
    report: () => {},
  });
  await assert.rejects(service.start(), /absolute DB_PATH/);
  assert.equal(opened, false);
  await service.stop();
});

test('production refuses temporary, relative, outside and symlink databases without opening them', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'hoops-persistent-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const persistent = path.join(root, 'disk');
  mkdirSync(persistent);
  const config = readServerConfig({
    NODE_ENV: 'production',
    DB_PATH: path.join(persistent, 'hoops.sqlite'),
    PERSISTENT_DATA_DIR: persistent,
    PUBLIC_ORIGIN: 'https://game.example',
  });
  assert.throws(() => validateStorage(config), /temporary directory/);
  // Remaining cases simulate a persistent location inside this isolated fixture.
  // The actual OS temporary directory is rejected by the default policy above.
  /** @param {typeof config} value */
  const validate = (value) => validateStorage(value, { temporaryRoots: [] });
  assert.doesNotThrow(() => validate(config));
  assert.doesNotThrow(() => validateStorage({ ...readServerConfig({}), dbFile: ':memory:' }));
  assert.throws(() => validateStorage({ ...config, dbFile: ':memory:' }), /absolute DB_PATH/);
  assert.throws(
    () => validateStorage({ ...config, dbFile: 'relative.sqlite' }),
    /absolute DB_PATH/,
  );
  assert.throws(() => validateStorage({ ...config, persistentDataDir: '' }), /PERSISTENT_DATA_DIR/);
  assert.throws(
    () => validateStorage({ ...config, dbFile: path.join(root, 'outside.sqlite') }),
    /inside/,
  );
  assert.throws(() => validate({ ...config, publicOrigin: 'http://game.example' }), /HTTPS/);
  assert.throws(() => validate({ ...config, publicOrigin: 'https://game.example/path' }), /HTTPS/);
  assert.throws(() => validate({ ...config, secureCookies: false }), /Secure/);
  if (process.platform !== 'win32') {
    const alias = path.join(root, 'temporary-alias');
    symlinkSync(root, alias);
    assert.throws(
      () => validateStorage(config, { temporaryRoots: [alias] }),
      /temporary directory/,
    );
    writeFileSync(path.join(root, 'outside.sqlite'), 'untouched');
    symlinkSync(path.join(root, 'outside.sqlite'), config.dbFile);
    assert.throws(() => validateStorage(config), /symlink/);
    rmSync(config.dbFile);
    symlinkSync(path.join(root, 'missing.sqlite'), config.dbFile);
    assert.throws(() => validateStorage(config), /symlink/);
  }
});

test('Render requires a dedicated non-ephemeral mount, not a Docker folder or root mount', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'hoops-render-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = readServerConfig({
    RENDER: 'true',
    DB_PATH: path.join(root, 'hoops.sqlite'),
    PERSISTENT_DATA_DIR: root,
    RENDER_EXTERNAL_URL: 'https://game.onrender.com',
  });
  assert.equal(config.production, true);
  assert.equal(config.secureCookies, true);
  const base = '1 0 0:1 / / rw - overlay overlay rw\n';
  const mount = realpathSync(root).replaceAll('\\', '\\134').replaceAll(' ', '\\040');
  assert.throws(
    () => validateStorage(config, { platform: 'linux', readMounts: () => base }),
    /attached persistent disk/,
  );
  assert.throws(
    () =>
      validateStorage(config, {
        platform: 'linux',
        readMounts: () => base + `2 1 0:2 / ${mount} rw - tmpfs tmpfs rw\n`,
      }),
    /attached persistent disk/,
  );
  assert.doesNotThrow(() =>
    validateStorage(config, {
      platform: 'linux',
      readMounts: () => base + `2 1 8:16 / ${mount} rw - ext4 /dev/test rw\n`,
    }),
  );
});
