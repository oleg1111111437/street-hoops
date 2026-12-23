/** Local test fixture only, deliberately not a production server entry. */
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { createServer } from '../../server/bootstrap.mjs';
import { createCrazyGamesVerifier } from '../../server/crazygames-auth.mjs';
import { readServerConfig } from '../../server/config.mjs';

const gameId = '12345';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'ingame-auth', alg: 'RS256' }],
});
const verifyCrazyGames = createCrazyGamesVerifier(gameId, keys);
const config = {
  ...readServerConfig({ STORE_REWARDS: '1', REWARDED_AD_PROVIDERS: 'crazygames' }),
  host: '127.0.0.1',
  port: Number(process.env.TEST_BACKEND_PORT),
  dbFile: ':memory:',
  crazyGames: { gameId, origin: 'http://127.0.0.1:' + process.env.TEST_CLIENT_PORT },
};
const server = createServer({ config, verifyCrazyGames, report: () => {} });
await server.start();
const tokens = await Promise.all(
  ['browserA', 'browserB'].map((userId) =>
    new SignJWT({ userId, gameId, username: userId })
      .setProtectedHeader({ alg: 'RS256', kid: 'ingame-auth' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey),
  ),
);
console.log(JSON.stringify({ tokens }));
process.on('SIGTERM', () => void server.stop().then(() => process.exit(0)));
