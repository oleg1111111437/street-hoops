import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { gamePixVerifier, pokiVerifier } from '../server/crazygames-auth.mjs';
import { portalAccount, crazyGamesIdentity } from '../server/accounts/crazygames-profile.mjs';
import { validatePortalOrigin } from '../server/crazygames-config.mjs';

test('Partner identities remain distinct for a shared external identifier', () => {
  const providers = ['gamepix', 'poki', 'gamepush', 'playgama', 'crazygames'];
  for (const a of providers)
    for (const b of providers)
      assert.equal(portalAccount(crazyGamesIdentity('player', a).name, b), a === b);
  assert.throws(() => crazyGamesIdentity('player', 'unknown'));
  for (const url of ['http://localhost', 'https://example.test/a', 'https://a.test?b', '*'])
    assert.throws(() => validatePortalOrigin(url, true, 'origin'));
});
test('GamePix checks audience, expiry and issuer before associating a profile', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const verify = gamePixVerifier('123', createLocalJWKSet({ keys: [await exportJWK(publicKey)] }));
  const signed = (overrides = {}) =>
    new SignJWT({
      sub: 'player',
      iss: 'https://auth.gamepix.com',
      aud: 'gpx:game:123',
      exp: Math.floor(Date.now() / 1000) + 120,
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .sign(privateKey);
  assert.equal((await verify(await signed())).userId, 'player');
  for (const bad of [
    { aud: 'gpx:game:2' },
    { iss: 'https://example.test' },
    { exp: 1 },
    { sub: '' },
  ])
    await assert.rejects(verify(await signed(bad)), /could not be verified/);
});
test('Poki uses a server credential and rejects unsuccessful or incomplete responses', async () => {
  let calls = 0;
  const verify = pokiVerifier('fixture', async (url, options) => {
    assert.equal(url, 'https://user-vault.poki.com/auth/verify-token');
    assert.equal(options?.redirect, 'error');
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('X-Poki-Team-Api-Key'), 'fixture');
    assert.equal(headers.get('Authorization'), 'Bearer test.token.fixture');
    calls++;
    return Response.json(calls === 2 ? {} : { user_id: 'player' }, {
      status: calls === 1 ? 401 : 200,
    });
  });
  await assert.rejects(verify('bad'));
  await assert.rejects(verify('test.token.fixture'));
  await assert.rejects(verify('test.token.fixture'));
  assert.equal((await verify('test.token.fixture')).userId, 'player');
  assert.equal(calls, 3);
});

test('Playgama accepts only save keys, never player names or portal IDs', async () => {
  const { playgamaSave } = await import('../server/crazygames-auth.mjs');
  for (const bad of [null, undefined, '', '1234', 'user-name', 'x'.repeat(64), {}, 'f'.repeat(65)])
    await assert.rejects(playgamaSave(bad), /Invalid save key/);
  const saved = await playgamaSave('a'.repeat(64));
  assert.equal(saved.provider, 'playgama');
  assert.equal(saved.userId.length, 64);
});
