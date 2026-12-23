# CrazyGames readiness — initial development change

Baseline: GitHub dev revision `3676344c891955b330cdf811b114ee910604129d`.
The corresponding source ZIP SHA-256 is `c3e505881e3aa8de62d137b89be247a73ebebfef18a76e0b1dbd2a1be8cf7f48`.
Owner's product decision: retain real Ranked 1v1 and 2v2 and compatible
accounts on the first platform submission; do not remove modes from the main site.
This change does not constitute a submission or release.

## Acceptance and scope

- A guest can begin a CPU game directly from the home screen with one click.
  The court configuration entry and prior modes remain available.
- On devices advertising a coarse pointer, the court provides a circular analog
  stick and action controls (shoot/dunk, sprint, crossover, spin, stepback,
  fake, guard, steal, block, pass). They use the existing buffered input and
  shared game actions. Mouse/keyboard/gamepad input keeps its existing mapping.
- Opening a dialog, changing mode, losing focus, or starting a replay clears
  held input. The CPU/practice simulation pauses when the game loses focus;
  the authoritative Ranked room continues, with neutral input, as before.
- The optional CrazyGames SDK lifecycle adapter reports start/stop and honors
  platform mute. It has no effect when the SDK is absent. Its adapter is tested
  with a mock, not with the real developer portal. There is deliberately no
  SDK script in the regular web build.

## Remaining release gates

1. Obtain the actual CrazyGames developer game ID and preview environment.
   Review the Basic/Full launch route with QA. The initial Basic launch
   disallows external login options; the Full integration requires guest
   access and the CrazyGames user identity. Do not send a guest-only build as
   the final candidate elected by the owner.
2. Agree a dedicated platform entry and backend deployment. CrazyGames allows
   independent externally hosted games via iframe, but recommends uploading
   game files. Evaluate iframe storage/cookie behavior before choosing either;
   the current web client uses same-origin HTTP and WebSocket session cookies.
   A separate static upload cannot use those implicit URLs unchanged.
3. Integrate SDK user identities, server-side token verification for the
   actual game ID, safe session lifecycle and reconnects. Never identify an
   account using a display name or trust a client-supplied profile ID. Agree
   explicitly whether existing Street Hoops accounts can be linked; do not
   silently merge or migrate anyone's profile, items, or ranking.
4. Validate Ranked queue/rooms, guest flow, authentication, user switches,
   logout, reconnect, failed requests, and result idempotency within the real
   CrazyGames preview. Review private invitations/room reporting and chat
   settings as applicable. Preserve current web and standalone behavior.
5. Verify frame rate, readability and touch input at 907×510 and 1216×684
   desktop iframe sizes and mobile sizes. Check keyboard, touch and gamepad,
   browser focus, replays, shot timing, WebGL and fallback, mute and device
   performance on real hardware. A passing Node test is not a visual QA pass.
6. Measure the actual platform build and initial download; within CrazyGames'
   current requirements: initial ≤50 MB, total ≤250 MB with SDK (otherwise
   ≤50 MB), file count ≤1500. No external ads or purchases in Basic.
7. Produce truthful promo media from the final gameplay: three cover shapes
   (landscape, portrait, square), plus both preview videos; verify current
   specifications and rights. No claims of acceptance or promised revenue.
8. Owner authorizes release separately. Submit through the developer portal
   only after the platform variant and its backend pass QA. Keep the existing
   main website unchanged until an approved rollout.

## Official reference

- https://docs.crazygames.com/requirements/intro/
- https://docs.crazygames.com/requirements/gameplay/
- https://docs.crazygames.com/requirements/technical/
- https://docs.crazygames.com/requirements/account-integration/
- https://docs.crazygames.com/requirements/multiplayer/
- https://docs.crazygames.com/requirements/game-covers/
- https://docs.crazygames.com/sdk/intro/
- https://docs.crazygames.com/sdk/game/
- https://docs.crazygames.com/faq/

## Verification for this patch

- Node 22.24.0, lockfile install via npm ci.
- Full npm run check passed: format, lint, type check (183 pre-existing
  diagnostics, zero new), architecture (114 modules / 275 imports, zero
  violations), 289 passing tests, and both normal builds.
- Web artifacts are about 11 MiB uncompressed; this is not yet a measurement
  of the CrazyGames release build or its network download.
- Browser scenario was attempted, but the installed Chromium launcher points
  to a missing executable on this environment. No browser, real GPU, mobile
  device, or official SDK preview validation is claimed.

## Stage 2 — isolated platform preview (supersedes the initial preview status)

- `npm run build:crazygames-preview` produces a dedicated static build in
  `dist/crazygames-preview` with the official SDK v3 script, explicit build
  identity and an in-memory local profile. It does not contact the production
  API, WebSocket or health endpoint; account, shop and Ranked controls are
  hidden in this **internal guest-only prototype**. Neither main web nor the
  existing standalone target is converted into this prototype.
- The SDK adapter uses CrazyGames systemInfo when available; touch buttons
  change with possession and preserve held actions through touch release.
  The compact landscape HUD and home play CTA were adjusted after review.
- Four actual Chromium 158/WebGL software-rendered browser tests passed:
  907×510 and 1216×684 desktop (including touchscreen laptop), 844×390 and
  390×844 mobile. Test covers direct access, movement via keyboard/joystick,
  mocked SDK start/stop and mute, no production requests and no page errors.
  Run separately from npm with Python Playwright, Chromium path set in
  CHROMIUM_PATH and `python tests/browser-crazygames-preview.py`.
  This supersedes the stage 1 missing-browser result, but not physical GPU
  testing or official portal testing.
- Local WebGL practice capture verified a green-release dunk, two points and
  instant replay. The recorded practice clips are internal evidence only,
  not a finished trailer.
- Promo artwork is original separately generated illustration, not gameplay:
  1920×1080, 800×1200 and 800×800 JPEG. The final promotional videos remain
  a release gate; they must depict representative final gameplay.
- Local preview payload is approximately 10.75 MB (uncompressed static files;
  not a measured portal download). Preview may be tested in a local browser
  but must NOT be submitted as the final Ranked + accounts release.
- The owner confirms there is no CrazyGames developer account or game ID.
  The current SDK account integration requires server-side validation of
  tokens for the correct game using the official key/JWKS instructions:
  https://docs.crazygames.com/sdk/user/. A proposed identity namespace,
  token library, session design, account-linking/migration decision and
  platform backend integration still need explicit agreement and live QA.
  Existing user data and production deployment have not been touched.

Final stage 2 verification: full `npm run check` passed (292 tests,
zero failures; 183 baseline type diagnostics, zero new; architecture checks
and all three builds passed). Cumulative patch checked on a fresh baseline.

## Stage 3 — phone/tablet-only touch interface

The owner now has a CrazyGames developer account but no game draft or game ID.
The product requirement is explicit: touch controls must appear only on phones
and tablets, never on a desktop or touchscreen laptop. The starting tree is
the verified stage 2 patch (SHA-256
`c95978b100ab2fb118faf01d78e296f2f166727f9c85c70768839e54c1953fdc`)
on the same original dev revision; stage 3 is cumulative.

Root cause: when the SDK device classification was unavailable, a coarse
pointer was considered a mobile device. This also matched touchscreen PCs.
The SDK's explicit desktop/mobile/tablet classification still takes priority.
Outside the platform, the fallback now requires a recognised mobile/tablet
browser identity and touch capability, recognising iPadOS desktop browsing.
Unknown or ambiguous desktop identities default to keyboard controls. Some
tablets (notably Windows tablets or Android desktop-mode UA) may expose the
same identity as a desktop PC; without a platform classification, they cannot
be reliably distinguished. Window size and pointer media alone never enable
touch controls. Hidden controls cannot accept game input.

No changes to simulation, Ranked, saves, dependencies or production data.
Test scope: explicit desktop (with and without touch), mobile and tablet SDK
identities; unknown SDK identity with Windows, Android phone, Android tablet
and iPadOS browser signatures; narrow desktop and SDK priority; menu visibility,
keyboard/joystick movement and SDK lifecycle. Tests emulate device identities
in local Chromium with software WebGL and a mock SDK, not physical hardware.

Final stage 3 results: `npm run check` passed (293 tests, zero failures,
183 existing TypeScript diagnostics and zero new; architecture checks and
all three builds passed). Chromium 158, 10 emulated device scenarios passed
with actual keyboard/touch movement and mocked SDK lifecycle, no errors or
production requests. Physical device and actual CrazyGames preview QA remain
open. Local static preview payload: 10,746,425 bytes uncompressed.

### Optional Windows PowerShell — original dev revision only

From the repository root with the cumulative stage 3 patch in that directory.
Do not apply on top of a previously applied patch. Stop if dev differs.

```powershell
$ErrorActionPreference = 'Stop'
if ((git branch --show-current) -ne 'dev') { throw 'Expected dev' }
if ((git rev-parse HEAD) -ne '3676344c891955b330cdf811b114ee910604129d') { throw 'Unexpected revision' }
if (git status --porcelain --untracked-files=no) { throw 'Local changes' }
git apply --check .\Street-Hoops-CrazyGames-stage3.patch
if ($LASTEXITCODE -ne 0) { throw 'Patch check failed' }
git apply .\Street-Hoops-CrazyGames-stage3.patch
if ($LASTEXITCODE -ne 0) { throw 'Patch apply failed' }
Set-Location Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }
npm run check
if ($LASTEXITCODE -ne 0) { throw 'Checks failed' }
```

The owner commits after separate acceptance; no publication is implied.

## Stage 4 — platform online profiles and Ranked (development candidate)

Owner decision: create separate CrazyGames profiles automatically, never merge
or modify existing Street Hoops accounts, and add JOSE for server verification.
The owner has a developer account, but no Game ID yet; publish only the final
version. Starting point: cumulative stage 3 patch SHA-256
`c20f5e8423960df98d170e72ca6323b21d55ecdd542d8dd340f776b669e59750` on
the original dev revision stated above.

### Scope and acceptance

- Separate **crazygames-online** build; guest CPU/practice, direct official login
  prompt, automatic server profile restoration for a signed-in CrazyGames player.
  No email/password forms, no automatic guest-to-account transfer.
- Existing Ranked 1v1/2v2 account-backed simulation, results, store, story, training
  and settings are reused. The online variant shares the current matchmaking
  pool; the identities and their saved progress are separate.
- SDK user module requests the recommended IN_GAME_AUTH key; official RS256 JWKS
  verification using JOSE 6.3.1 (MIT) happens only on the backend, including the
  configured game ID and expiry. No client-supplied identity can authorize a
  session. The platform client keeps its opaque server session in memory only.
- Provider profiles use a reserved, deterministic internal ID derived from the
  verified subject, with a full collision guard in the existing profile JSON.
  Password login is unavailable for these accounts; no schema migration is
  required, and no existing rows are re-keyed. Display names update separately.
- Dedicated platform HTTP/WS endpoints require the exact configured game
  client origin; no wildcard CORS and no dependence on third-party cookies.
  Unconfigured server rejects platform requests. Main web cookie/legacy flows
  are unchanged. Standard web client modes and guest preview remain separate.
- Touch controls continue to follow explicit platform device classification.
- Platform selection uses automatic teammates; custom web invite links are
  hidden in the platform variant. The integrated CrazyGames invite API remains
  outside this scope.

### Local test evidence

- Local RSA key fixture and SDK mock; real server and SQLite, four authenticated
  sockets, 1v1 and 2v2 server-settled match records, separate histories,
  story decision, settings, appearance, rename and profile restoration across
  server restart. Rejected invalid credential, wrong game, unrelated origin and
  ordinary website credential on platform endpoint. The immediate forfeits
  intentionally test settlement/persistence, not eligible competitive RP gains.
  Existing complete Ranked, solo progression and economy tests continue to
  exercise their full rules.
- Chromium WebGL using software renderer; two browser contexts connect to
  separate local HTTP/WS origin, official SDK script is replaced with test double.
  Guest CPU game, real Ranked start, result/history after reload. This is not a
  live SDK or a physical mobile/desktop test.
- Source development server now serves the required browser modules without
  exposing server files; direct browser run confirmed WebGL and CPU mode.

### Configuration for a future approved release

The real Game ID and exact game client origin must come from the actual
CrazyGames developer draft / preview. Do not invent either. The backend
stays disabled without these two environment variables:
```
CRAZYGAMES_GAME_ID=<real numeric developer Game ID>
CRAZYGAMES_CLIENT_ORIGIN=<exact CrazyGames game iframe origin, HTTPS>
```
Only after separate release approval, deploy the checked code to the existing
backend and configure those values. Verify backup, environment, production DB,
public origin, commit and health; test real user switching, reconnects, progress
and Ranked. Observe auth throttling behind Render and verify capacity under
permitted load. No live data or existing website has been changed in this task.

Build the upload candidate using the real approved HTTPS backend (no secrets):
```powershell
$env:CRAZYGAMES_BACKEND_ORIGIN = 'https://<approved-backend-host>'
npm run build:crazygames
if ($LASTEXITCODE -ne 0) { throw 'Platform build failed' }
```
ZIP only index.html, style.css and game.js at root from dist/crazygames-online.
Do not upload an archive pointing to localhost or the older guest-only preview.
Select backend-associated CrazyGames user progress, multiplayer, mobile and
SDK mute in the portal only after official end-to-end testing succeeds. The
first public submission also needs platform QA, loading/performance validation
on physical devices, moderation review and final marketing videos. Acceptance
is not guaranteed.

### Windows maintainer commands (cumulative patch from original dev only)

```powershell
$ErrorActionPreference = 'Stop'
if ((git branch --show-current) -ne 'dev') { throw 'Expected dev' }
if ((git rev-parse HEAD) -ne '3676344c891955b330cdf811b114ee910604129d') { throw 'Unexpected revision' }
if (git status --porcelain --untracked-files=no) { throw 'Local changes' }
git apply --check .\Street-Hoops-CrazyGames-stage4.patch
if ($LASTEXITCODE -ne 0) { throw 'Patch check failed' }
git apply .\Street-Hoops-CrazyGames-stage4.patch
if ($LASTEXITCODE -ne 0) { throw 'Patch apply failed' }
Set-Location Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }
npm run check
if ($LASTEXITCODE -ne 0) { throw 'Checks failed' }
```
Owner accepts the patch and creates the commit separately. Do not apply twice
or on top of the earlier cumulative development patches without reconciliation.

### Final local checks (2026-12-19)

- On original dev baseline `3676344c891955b330cdf811b114ee910604129d`,
  candidate passed `npm run check`: 298 tests passed, zero failed,
  lint and format passed, 183 existing TypeScript diagnostics, zero new.
- Local online build and Chromium end-to-end test passed with simulated SDK
  and local test signing keys; official platform integration remains unverified.
- After owner validation, from the repository root, stage and commit the reviewed
  changes: `git add Street-Hoops-Render-Upload docs/crazygames-readiness.md`
  then `git commit -m "Integrate CrazyGames accounts and ranked progression"`.

## Stage 5 — friends parties and audio (development candidate)

Owner explicitly approved private unranked 1v1/2v2 with no RP or currency
rewards, while leaving public Ranked unchanged. The draft identifier from
the developer portal is `3d93670a-f3b8-456f-bc9f-4a95e2e87854`; this is
not yet confirmed as the signed-token gameId. The backend accepts a numeric
or UUID-shaped configured identifier but still requires exact signed equality.
Exact game iframe origin and official sign-in verification are outstanding.
The draft remains unpublished.

The new platform-only friend commands require an authenticated platform
connection, keep parties separate from Ranked queues and never submit
reward settlements. Room presence, join listener, copy-invite link and
instant-multiplayer launch use the v3 SDK, reporting joinability while
waiting. A party can play another round together after all members ready;
a disconnection ends the friendly round and the player can rejoin through
the party invitation (not transparent in-match reconnect). A full or
active room rejects incoming joins. Public Ranked rules are unchanged.

The latest developer-preview build exposes the Story opening and the
Ranked/Training menu again, but honestly reports that profile-dependent
play requires an enabled backend. It does not direct players to an
external website. The full online build contains Story, Training, store,
friend rooms, and Ranked. The preview is not a submission-ready product.

Sound changes: a master gain honors the platform mute and volume controls,
event duplicates and threshold oscillations are suppressed, simultaneous
sound voices are capped, envelopes have attack/release ramps, audio
resources are disposed, and the audio context resumes on user interaction.
This addresses likely persistent noise; subjective listening on the
user's real device remains required.

Verification: 299 tests passed in the full check before the final
small preview/UI/source-route and UUID verification adjustments; the
final focused suite of 16 tests passed after preview/UI adjustments.
Two additional server checks passed for friend/Ranked persistence and
strict UUID signed-game verification; type check reports 183 pre-existing
diagnostics and zero new. In real local Chromium with a mock SDK, two
users completed an invited friend match following a Ranked result; the
friend match did not add Ranked history. Unit tests cover the instant flag,
room status, invite parsing, and bounce suppression. Real SDK, production
database, physical device audio, and full platform QA remain unverified.

Use the Windows commands above with
`Street-Hoops-CrazyGames-stage5.patch` instead of the stage4 filename,
only on the untouched original dev baseline. Earlier patches are cumulative
and must not be applied again. The owner performs the commit after local
acceptance. This is not a production deployment.

Desktop preview Chromium smoke passed at 907x510 with Story opening,
Ranked availability notice, CPU/practice input and SDK lifecycle.
