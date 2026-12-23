# Store rewards and portal ads

Development base 10a7112195384c205ac1c591787fd3b299d69b7f, game 0.7.0. No new dependencies, paid services or payment credentials.

## Server settings

Deploy the server before enabling a portal build. STORE_REWARDS=1 enables signed-in players to collect 100 HC in Store once per UTC day. Players can skip the ad and still collect these coins. Allow the 50 HC video bonus only on approved providers using REWARDED_AD_PROVIDERS, a comma-separated subset of crazygames,playgama,gamepush. Both settings default to off. Disable rewards by removing STORE_REWARDS. Existing balances and inventories remain intact.

The optional storeBonus field records last claim days separately from Ranked. Old profiles work without a migration. The server checks session, provider, UTC date and a five-minute permit and serializes claims with purchases. One cosmetic bonus per profile per UTC day, including retries. SDK completion is a client signal. A modified client can simulate it. The permit only establishes that this session requested an offer. Use platform-signed verification if offered before expanding the reward value. Permits expire on server restart and are scoped to one process. A server restart, day change or network failure during a video may require reopening the store. Never use these permits for cash or competitive rewards.

## Build and rollout

Keep preview, Basic and all initial submissions ad-free. After provider permission, use the normal portal origin and credentials for the approved game. Add only the corresponding build flag in a clean shell.

| Target | Additional environment setting | Build command |
| --- | --- | --- |
| CrazyGames Full | CRAZYGAMES_FULL_LAUNCH=1 | npm run build:crazygames |
| Playgama | PORTAL_ADS=playgama | node build-offline.mjs portal-online playgama |
| GamePush | PORTAL_ADS=gamepush | node build-offline.mjs portal-online gamepush |

Use the portal's test mode first. Verify login, ad availability, completed and skipped video, sound restore, reload, ad-free Ranked and Story and the provider impression dashboard. Interstitials may run on rematch after each third completed CPU game with a 180-second cooldown. To stop interstitials, rebuild without the build flag and replace the portal package. Removing a server allowlist entry alone only stops rewarded offers. Never upload local browser fixtures, which contain loopback URLs. Production activation and payout setup require separate verification.

## Local QA

With Node 22, locked dependencies and Python Playwright, set CHROMIUM_PATH to a local Chromium executable. Run npm run check and python tests/browser-crazygames-online.py without STREET_TEST_REWARDS for Basic. With STREET_TEST_REWARDS=1 run the same browser test for Full, then python tests/browser-partners.py playgama and python tests/browser-partners.py gamepush. Fixtures use isolated SQLite, local sessions and simulated SDK events. No production impressions are generated.
