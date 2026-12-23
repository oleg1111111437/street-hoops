# GamePix, Poki and GamePush online QA

Base review/arcade-portals a045c54a507a8f28461de78e653adde78371de23. The GamePix and Poki targets include server-backed Ranked and Story. Keep arcade targets separate. An uploaded ZIP alone cannot activate the server.

From the game directory with locked dependencies, Node 22, Python Playwright and CHROMIUM_PATH set:

```bash
set -eu
npm ci
npm run check
for provider in gamepix poki; do
  python tests/browser-partners.py "$provider"
  python tests/browser-partners.py "$provider" team
  PORTAL_BACKEND_ORIGIN=https://street-hoops.onrender.com node build-offline.mjs portal-online "$provider"
done
```

Local Chromium with Canvas fallback passed guest CPU, 1v1 and 2v2 queue and settlement on exit, history after reload, entry into chapter one and choice after reload. The tests use separate browser contexts, local SDK doubles, a local signing key for GamePix and a simulated Poki verification service. The database is in memory. The independent experience test covered controlled wins in all five chapters, defeat, finale, journal and replay. No proof of real portal identity, sustained performance or persistence across a production restart.

## Activation

- Stage the reviewed server with a persistent database. Keep both variables for each unused provider unset. Each client origin is the exact HTTPS origin of the iframe, without a path or trailing slash. Check preview and production separately.
- GamePix requires GAMEPIX_CLIENT_ORIGIN and GAMEPIX_GAME_ID. Verify the SDK user, account switching and invite flow against https://partners.gamepix.com/sdk/doc/javascript.
- Poki requires POKI_CLIENT_ORIGIN and POKI_TEAM_API_KEY. Obtain the team key through the account manager and store it only as a server secret. Check https://developers.poki.com/guide/accounts. Private invites are disabled for Poki.
- Keep index.html, style.css, game.js and model.js at the ZIP root. Use only the corresponding dist/portal-online subdirectory. Do not send server code, keys, portal tokens or QA URLs to publishers.
- Before submission verify real platform login, signed-out CPU, correct origin, rejected foreign session, two and four real clients, completed matches and reconnect, stable RP and chapter progress after restart. Check desktop, mobile, audio pause and commercial requirements on each portal. Confirm the production release separately.
- Disable a provider by removing both settings together and restarting the server. Retain profiles. Account keys are scoped to each provider with no migration or linking to web passwords.

## GamePush

Third target for projects using GamePush, based on https://docs.gamepush.com/tutorials/game-with-own-backend/. Configure GAMEPUSH_CLIENT_ORIGIN and GAMEPUSH_SECRET_KEY on the server. Use the project-specific signing secret only on the server. At build time provide only GAMEPUSH_PROJECT_ID and GAMEPUSH_PUBLIC_TOKEN alongside PORTAL_BACKEND_ORIGIN. Run the same command with gamepush as provider. Use the two browser test commands above with gamepush for local tests, which generate their own test credentials and simulate a delayed SDK. The GamePush client requires an authenticated platform player for server play and has no private invitation UI. Validate real SDK loading, account switching and logout with an approved project before use.

## Playgama

Use PORTAL_BACKEND_ORIGIN with node build-offline.mjs portal-online playgama. Include playgama-bridge-config.json. Set PLAYGAMA_CLIENT_ORIGIN only to the actual verified game iframe origin. Remove it to disable this channel. No migration. Bridge storage holds a private random 256-bit capability for one anonymous save. This does not claim a verified Playgama identity. Never log the key. Clearing the save or losing access to Bridge storage can make the profile inaccessible. Do not recover from a public player ID. The server owns match results, history, RP and story progression. Configure ranked_solo and ranked_team for external board display when supported. CPU remains available if storage fails. Verify two and four clients, reload, and a denied storage read with tests/browser-partners.py playgama and its team option. No third-party SDK keys are part of this package.
