# Street Hoops v0.5 — Quick Play

## For players
Once the game is publicly hosted, open the same game website on each computer and click **Play Online** on the home screen. The server searches for another player and starts a real casual 1v1 automatically. No account, room code or Ready Up is required. If no one else is searching, the waiting screen remains visible; it never substitutes a CPU opponent. You can cancel at any time. Play vs CPU, private rooms, and ranked matchmaking remain separate options. Ranked matches still require an account and award RP/HC; guest quickplay does not.

## For the game owner / hosting service
The complete existing Node.js application, static client, and SQLite account store are included. Deploy the `street-hoops` directory as a **single** Node.js 22+ web service, using `npm start` or the supplied Dockerfile. The platform must support long-lived WebSocket connections and HTTPS. Use a single running instance because matchmaking and live game state are held in memory. Configure `DB_PATH` to an absolute file path on a persistent writable volume to retain account data and purchases; keep the directory writable by the service user. The server binds to `0.0.0.0` and uses the platform's `PORT` environment variable (default 8080). `/health` is the health endpoint. The browser automatically connects to the same origin's `/ws` using WSS over HTTPS. No tunnel is needed after public deployment. Do not publish this development service to an unrestricted audience without reviewing its security, hosting limits, and privacy handling first. No hosted URL is included because a public service has not yet been provisioned.

## v0.5 verification
- Passed: 35 core tests covering career, motion, simulation, and account/competitive logic.
- Passed: 3 WebSocket integration tests (private room/scoring/reconnection, ranked authentication and forfeits, new automatic guest matchmaking). The new test verifies no bots, duplicate search handling, separate private rooms, automatic match start, synchronized state, reconnection, and waiting-player cancellation/cleanup.
- Passed: standalone Chromium UI smoke test (honest offline restriction and working CPU fallback).
- Not completed: full ranked match reward regression in this run; it exceeded the command time limit. Its prior implementation was not intentionally changed.
- Not completed: two hosted browser contexts (the environment blocks localhost navigation with ERR_BLOCKED_BY_ADMINISTRATOR). The exact test is in `tests/browser-quickplay.py` for execution in a normal environment.
- Not tested: public hosting or remote internet gameplay, physical Windows/Mac hardware. No production security or load audit.

This update is focused on matchmaking usability; it does not claim another graphics or gameplay-engine overhaul.
