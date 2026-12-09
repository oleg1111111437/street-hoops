# v0.5 Quick Play

See [QUICKPLAY.md](QUICKPLAY.md) for the new one-click guest matchmaking flow, hosting requirements, and this release's verification results. The historical v0.4 instructions below remain applicable to local setup and advanced modes.

# STREET HOOPS v0.4 — Competitive Edition

A working incremental release of the original Street Hoops project, based on v0.3. This release adds a persistent competitive ladder and cosmetics economy, removes custom asset importing, expands courts and upgrades the rendering, performance and career systems. It remains a procedural browser basketball game, not a feature-complete AAA commercial game. Do not treat this build as publicly security-audited or certified on Windows/macOS hardware.

## Start playing

### Offline (Windows or macOS)

Open `Street-Hoops-Offline.html` in a recent Chrome or Edge (Windows), Chrome or Safari (macOS), or Firefox where supported. No npm libraries are required. The file provides real AI/practice/Move Lab gameplay, the built-in appearance editor, and local career saves. Ranked play, accounts and the online HC shop require the server. If direct file URLs cause storage issues, use the local server. Browser storage is tied to the origin and browser profile; export your career first from your old build, and import the JSON into an empty slot in the new build.

### Recommended Windows launch

1. Install Node.js **22 or newer** from https://nodejs.org/.
2. Extract the complete ZIP into a normal folder. Do not run the launcher from inside the ZIP.
3. Double-click `Start-Windows.cmd`, keep its terminal open, then navigate to `http://localhost:8080` in Chrome/Edge. The launcher binds to localhost only.
4. If the launcher is blocked, open PowerShell in the extracted `street-hoops` folder and run `npm start` instead. Set `$env:HOST='127.0.0.1'` first if you only want local access.

### macOS launch

Install Node.js 22+, extract the complete ZIP, and open `Start-macOS.command` if macOS permits. Alternatively, in Terminal `cd` to the extracted folder and run `HOST=127.0.0.1 npm start`. Open `http://localhost:8080`. Use the same stable URL and browser profile each time to preserve local career saves.

## Windows issue: evidence and diagnostics

No Windows PC or Mac GPU was available in the development environment. The specific cause of the reported Windows problem is **not confirmed**. Source inspection identified expensive Canvas 2D rendering, full-resolution fallback on large displays, an overly short 100 ms offline frame catch-up limit, and failure handling that could stop rendering after WebGL initialization errors. The current build:

- uses WebGL 1 with hardware-performance preference, and a Canvas 2D perspective fallback when a usable context cannot be created or is lost;
- separates the 60 Hz fixed simulation from presentation, permits bounded catch-up for stalls of up to 500 ms, records discarded time above that limit, and resets the accumulator after visibility changes;
- limits framebuffer pixels per quality preset and uses adaptive resolution during gameplay; caps menus at 30 draws/s and gameplay at 60 draws/s; uses lower-detail dynamic geometry and fewer crowd/net primitives on the fallback;
- culls back-facing box faces in Canvas 2D, projects vertices once and caches stable ground/distant scenery; lowers HUD update frequency and smooths network snapshots based on elapsed time;
- includes Graphics Quality, Adaptive Resolution, Performance Overlay, Reduced Menu Motion, and a manual software-renderer option. Reload to try WebGL again after selecting software mode.

For Windows troubleshooting: open Settings → Performance Overlay. Play a practice match for 20 seconds. Choose **Copy Performance Report** and share the JSON. It contains actual rendered FPS, requestAnimationFrame rate, frame time, rendering CPU time, resolution, device pixel ratio, browser user agent, renderer string (when exposed), recent errors, lost-context status, 60 Hz physics rate, and ping. Check `chrome://gpu` or `edge://gpu` for Graphics Feature Status and browser GPU information. In browser Settings → System, enable graphics/hardware acceleration and restart the browser if disabled. Try the stable HTTP URL rather than a file URL. Compare Chrome and Edge at the same resolution and preset. The report does not measure OS-level GPU utilization; use Windows Task Manager's GPU graphs for that. Try Medium + adaptive resolution initially; keep High if it performs well.

FPS is not the same as simulation frequency. Severe browser stalls or tab suspension still cannot be fully hidden. The software renderer deliberately trades some visual detail and perfect painter-order occlusion for compatibility. The actual Windows/Chrome/Edge/macOS/Safari/Firefox matrix and GPU performance have not been verified. See TEST-RESULTS.md for measured evidence from the available environment.

## Game features

- Main navigation: Home, Play, Career, Online, My Player, Store, Settings. Home shows the actual built-in athlete, rank and HC account balance. The Play page has all court and game settings.
- 12 courts: Neon Tokyo, Brooklyn Street, Barcelona Rooftop, Venice Beach, Underground Arena, Luxury Penthouse, Professional Arena, Winter Court, New York Rooftop, University Arena, Rainy Night Court and Mediterranean Coastal Court. The four additions have their own palette and geometry/weather elements; the competitive playing field is unchanged. Choose a court in Play to preview it.
- Offline 1v1, training, Move Lab, six balanced archetypes, 16 individually authored dribble skills, buffered combos, fatigue, takeover, contextual shots and finishes, shot contests, steals, blocks, rebounds and server-shared ball physics. v0.4 adds directional stance and braking animation blending, narrower/longer stride changes, AI anticipation/decision improvements and rim contact normals rather than snapping the ball above the rim. Procedural animation is not motion capture.
- Built-in customization: skin and hair colors, four haircuts, beard, jersey/shorts/sneakers/trim colors, shop headbands, sleeves, clothing collections and ball skins. Rotatable 3D preview. All appearances are cosmetic. Registered account style is persisted server-side, and both online clients receive their equipped styles. The ball uses the current ball-handler/shooter's equipped cosmetic; collision and flight are unchanged. Facial models/skin and fabric materials remain procedural. No custom uploads, FBX/glTF/GLB importer, bone mapping, animation imports or external asset URLs. Old model upload endpoints return HTTP 410. Legacy career save JSON is migrated to a built-in athlete; old model bytes are ignored and old IndexedDB libraries are no longer read. No destructive deletion of old browser data is attempted.
- MyCareer keeps ten 1v1 competition stages, 60–99 ratings, six stat-driven coaches, seven playable drills, objectives, coach trust, contract and local credit economy, three saves, and walkable five-destination District hub. New Calendar tab gives a real recovery-day choice. Physical condition decreases after matches/drills, affects stamina recovery, and can be restored by a recovery day without granting XP/currency. Career stats remain local and cannot be submitted as online currency or ranked attributes.

## Controls

WASD move; Shift sprint; Option/Alt walk; hold and release Space to shoot; C defensive stance; F steal; G block/rebound; T takeover. Mouse drag on the court adjusts camera. Keys can be rebound in Settings. Q crossover, E spin, R step-back, Z behind the back, X between the legs, V hesitation, H pump fake, 1 double crossover, 2 in-and-out, 3 Shamgod, 4 snatch back, 5 half-spin, 6 jab step, 7 fake drive, 8 size-up, 9 escape dribble. In District, E interacts with a nearby destination. Standard gamepad gameplay mapping (not hardware-tested): left stick move, RT sprint, LT defend, X/Square shoot, A/Cross block, B/Circle steal, RB crossover, LB spin, Y/Triangle step-back. Controller menu navigation is not implemented.

## Ranked, accounts and store

Open the **hosted** version, then Online → Sign in / Create account. Username 3–24 ASCII letters/digits/underscore; unique password 8–128 characters. Use a unique password. Registration/login are same-origin APIs, using salted scrypt password hashes, random expiring bearer sessions stored as hashes in SQLite, and basic IP-based login rate limiting. The browser remembers its bearer session in local storage when permitted. Public deployments require HTTPS. No real-money payments.

- **Ranked matchmaking** requires authentication. Rating proximity starts at 150 RP and expands up to 600 while waiting; search again if no opponent arrives. Ranked uses a standardized balanced build, the arena, first to 11, 24-second clock, alternate possession, win-by-two. No joining a ranked room by invitation code, no ranked rematches in place. The server processes inputs and calculates all scores. The 18-division ladder is Bronze III/II/I, Silver III/II/I, Gold III/II/I, Platinum III/II/I, Diamond III/II/I, Elite, Superstar, Legend. Thresholds are 100 RP per division, Legend at 1700. First five rated results use a higher Elo-style adjustment. Rating floor is zero. Leaderboard is top 50; history is last 100 results.
- **Season:** UTC calendar months. On the first account access in a new month, archive last active season (peak, end RP, wins/losses), retain 60% of RP, reset seasonal wins/losses/streak, preserve inventory and HC. Peak Diamond or above unlocks the season reward described in the store rules. History capped to 24 active seasons. New profiles start in the current season. No live-service administration dashboard.
- **HC** is separate from RP. Eligible completed ranked win 100 HC; eligible loss 25 HC; three-win streak +150, five-win streak +300; daily 2 wins +200; weekly 10 wins +750; first promotion into a new high-water division in the season +500. Daily/weekly counts use UTC. RP cannot be spent. Tournament and career HC awards are not implemented (career local saves are editable and not trusted by ranked).
- **Fairness:** each match has a unique server-generated settlement ID and a SQLite transaction. Repeating settlement cannot duplicate rewards. Both players need at least 120 active gameplay ticks and two action edges for HC eligibility; idle players and forfeits earn no HC. An idle/instant-forfeit victory does not grant RP; the forfeiter can lose RP. A disconnect allows 45 seconds to reconnect; if the other player remains, unresolved expiry is a forfeit. At most three rated pairings between the same two accounts per UTC day. Private/casual matches award no RP/HC. Input clamping, state authority, bounded message sizes, origin checks, room/session tokens and connection/rate caps remain in place. These are basic protections, not complete anti-cheat or anti-collusion; coordinated multi-account abuse, bot detection, infrastructure security and public load remain unverified.
- **Store:** 15 original catalogue items across skins, balls, clothing, sneakers, headbands, sleeves and ranked rewards. Five rarity levels, categories and owned filter, rendered previews, price/HC balance, buy confirmation, equip/unequip and purchase history. Purchases use only server-side prices, balances and ownership, and repeat equipping costs nothing. Currency and inventory survive server restart if the SQLite database remains intact. No paid loot boxes or actual money. No separate animation marketplace or celebrations yet.

## Play with friends over the internet

The ZIP includes a real Node.js HTTP/WebSocket server. Friends need one reachable common server. A room code on localhost is not internet hosting. To test locally, open two separate browser profiles on `http://localhost:8080`, register distinct accounts for ranked, create/join a private room for casual, or search for ranked, then ready up. Separate browser profiles avoid sharing one account/session.

For a Linux VPS: install Node 22+, copy the project, run `HOST=127.0.0.1 PORT=8080 npm start` behind a reverse proxy such as Caddy. Point your DNS hostname to the host, replace `hoops.example.com` in `Caddyfile.example` with that hostname, and use HTTPS. Caddy forwards WebSockets. Allow ports 80/443; keep 8080 private. Use a persistent `DB_PATH` (default `data/hoops.sqlite`) and back up the database using SQLite's backup procedure rather than copying a live WAL database blindly. For Docker, mount persistent data:

```sh
docker build -t street-hoops:0.4 .
docker volume create hoops-data
docker run -d --name street-hoops --restart unless-stopped -p 127.0.0.1:8080:8080 -v hoops-data:/app/data street-hoops:0.4
```

Once your own server is deployed, players visit `https://YOUR-DOMAIN`, share invitation links, or use ranked matchmaking. No public game URL has been deployed for this release. The server is a single-process development/reference deployment; active games/room tokens are in memory. Server restart preserves accounts, coins, inventory and completed match records, but ends active rooms. Before opening it to the public, review authentication, transport, rate limiting behind proxies, resource/connection caps, abuse handling, and load/security tests. Protect account backups and database files. No third-party runtime libraries are required; Node 22's built-in `node:sqlite` is experimental in that Node series.

## Tests and source

```sh
npm test
node build-offline.mjs
# Optional browser tests with Python Playwright and Chromium:
python tests/browser-smoke.py
python tests/browser-career.py
python tests/browser-release.py
# Comparison requires the actual previous HTML:
BASELINE_HTML=/path/to/Street-Hoops-v0.3-Offline.html python tests/browser-performance.py
```

The Node suite exercises the shared deterministic simulation, all existing motion and career regression tests, legacy migration/recovery, accounts, rank/HC/store transactions, database reopening, monthly rollover, real private-room networking, real ranked match completion with two independent WebSocket clients, and unauthorized inputs. Chromium tests use the exact standalone build; the environment blocks direct local HTTP/file navigation and WebGL hardware acceleration, so they cannot verify real hosted browser networking, browser-restart persistence, specific OS hardware, or actual gamepad hardware. See TEST-RESULTS.md. `public/simulation.js` is shared by client and server; `public/motion.js` defines procedural animation; `render.js` is WebGL/Canvas; `performance.js` contains fixed-step and framebuffer budgets; `competitive.js` is the cosmetic catalogue; `accounts.mjs` stores authoritative account and settlement data; `server.mjs` is HTTP/WS; `career.js` contains offline career state; `game.js` is UI/controller; `build-offline.mjs` produces the standalone file.

## Not finished / intentional scope

This version implements core ranked, store and performance improvements, not every item in the AAA specification. Professional rigged athlete meshes, realistic facial/cloth rendering, true PBR and reflection pipelines, motion-capture/motion matching, complete basketball move/shot/finishing variety, team gameplay (2v2/3v3/5v5), professional league seasons, full team careers/playing time, NPC story/cinematics, advanced commentary, building interiors, cloud career saves, all requested cosmetic categories, store collections/advanced sorting, tournaments, complete controller navigation/accessibility, client-side prediction and full lag compensation, enterprise anti-cheat, publicly hosted infrastructure and the OS/browser/hardware verification matrix remain unfinished. Current online clients interpolate server snapshots rather than predict the whole simulation locally. No placeholders for these are marketed as finished features. The previous working 1v1 career and offline controls are preserved. The final quality target requires substantial art/animation production and real-device QA beyond this incremental build.
