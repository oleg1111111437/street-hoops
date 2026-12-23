/** Loopback fixtures, no vendor credentials or production users. */
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { createServer } from '../../server/bootstrap.mjs';
import { gamePixVerifier, pokiVerifier } from '../../server/crazygames-auth.mjs';
import { readServerConfig } from '../../server/config.mjs';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }],
});
const origin = 'http://127.0.0.1:' + process.env.TEST_CLIENT_PORT;
const channel = process.env.TEST_PROVIDER;
const config = {
  ...readServerConfig({
    STORE_REWARDS: process.env.STREET_TEST_REWARDS,
    REWARDED_AD_PROVIDERS: channel,
  }),
  host: '127.0.0.1',
  port: Number(process.env.TEST_BACKEND_PORT),
  dbFile: ':memory:',
};
if (channel === 'playgama') config.playgamaOrigin = origin;
else if (channel !== 'gamepix' && channel !== 'poki' && channel !== 'gamepush')
  throw Error('Missing fixture channel');
if (channel !== 'playgama')
  config.partners[channel] = {
    origin,
    credential: channel === 'gamepush' ? 'test-only-secret-for-local-players' : 'test',
  };
const users = ['browserA', 'browserB', 'browserC', 'browserD'];
const tokens = await Promise.all(
  users.map((id) =>
    channel === 'gamepush'
      ? new SignJWT({})
          .setSubject(id)
          .setIssuedAt()
          .setExpirationTime('5m')
          .setProtectedHeader({ alg: 'HS256' })
          .sign(new TextEncoder().encode('test-only-secret-for-local-players'))
      : new SignJWT({})
          .setSubject(id)
          .setAudience('gpx:game:test')
          .setIssuer('https://auth.gamepix.com')
          .setIssuedAt()
          .setExpirationTime('5m')
          .setProtectedHeader({ alg: 'RS256', kid: 'test' })
          .sign(privateKey),
  ),
);
const verifyPartners = {
  gamepix: gamePixVerifier('test', keys),
  poki: pokiVerifier('fixture', async (_url, options) => {
    const t = new Headers(options?.headers).get('Authorization')?.slice(7) ?? '';
    const user_id = users[tokens.indexOf(t)];
    return Response.json({ user_id }, { status: user_id ? 200 : 401 });
  }),
};
const server = createServer({ config, verifyPartners, report: () => {} });
await server.start();
console.log(JSON.stringify({ tokens }));
process.on('SIGTERM', () => void server.stop().then(() => process.exit(0)));
