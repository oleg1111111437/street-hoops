import assert from 'node:assert/strict';
import test from 'node:test';
import { readServerConfig } from '../server/config.mjs';
import { createRecoveryMailer } from '../server/recovery-mailer.mjs';

test('recovery is unavailable without configuration and rejects an unsafe link origin', () => {
  assert.equal(createRecoveryMailer(readServerConfig({})), null);
  assert.throws(
    () => createRecoveryMailer(readServerConfig({ RESEND_API_KEY: 'test-only' })),
    /requires/,
  );
  assert.throws(
    () =>
      createRecoveryMailer(
        readServerConfig({
          RESEND_API_KEY: 'test-only',
          MAIL_FROM: 'test@example.test',
          PUBLIC_ORIGIN: 'https://attacker.example/path',
        }),
      ),
    /trusted HTTPS/,
  );
});

test('recovery adapter sends only to its fixed HTTPS provider and uses a fragment token', async () => {
  const config = readServerConfig({
    RESEND_API_KEY: 'test-only',
    MAIL_FROM: 'Game <test@example.test>',
    PUBLIC_ORIGIN: 'https://game.example.test',
  });
  let calls = 0;
  const mailer = createRecoveryMailer(config, {
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(options?.method, 'POST');
      assert.equal(options?.redirect, 'error');
      const body = JSON.parse(String(options?.body));
      assert.deepEqual(body.to, ['player@example.test']);
      assert.match(body.text, /https:\/\/game\.example\.test\/#reset=[A-Za-z0-9_-]+/);
      assert.equal(new URL(body.text.match(/https:\/\/\S+/)[0]).search, '');
      return new Response(JSON.stringify({ id: 'local-receipt' }), { status: 200 });
    },
  });
  assert.ok(mailer);
  await mailer({ email: 'player@example.test', token: 'a'.repeat(43) });
  assert.equal(calls, 1);
  await assert.rejects(mailer({ email: 'player@example.test', token: 'invalid' }), /Invalid/);
  assert.equal(calls, 1);
  const failing = createRecoveryMailer(config, {
    fetchImpl: async () => new Response('private provider details', { status: 503 }),
  });
  assert.ok(failing);
  await assert.rejects(
    failing({ email: 'player@example.test', token: 'b'.repeat(43) }),
    /temporarily unavailable/,
  );
});
