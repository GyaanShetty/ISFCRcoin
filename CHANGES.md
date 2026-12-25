# Hardening pass (on top of the original build)

- **Fails closed:** with `NODE_ENV=production` (the Docker image) the node refuses to start without `ADMIN_TOKEN` (12+ chars), `FAUCET_SEED` and `INSTRUCTOR_SEED`. `ALLOW_INSECURE=1` overrides.
- **Join closed by default:** `OPEN_JOIN` now defaults to `0` (instructor-issued codes only), so students cannot mint unlimited faucet wallets. Setting it to `1` prints a warning.
- **Rate limits:** per-IP, in-memory, no new dependency. `RATE_JOIN_PER_MIN` (join + faucet, default 120) and `RATE_WRITE_PER_MIN` (other POSTs, default 1200); `0` turns a limit off (use for load tests from one machine).
- **Admin auth:** constant-time token comparison and a lockout after 10 failures in 5 minutes.
- **Input caps:** `/api/shares` accepts at most 500 nonces per request.
- **CORS** configurable via `CORS_ORIGINS`; `TRUST_PROXY=1` for tunnel-only deployments.
- **`/api/health`** endpoint for monitoring.
- New tests in `apps/node/test/hardening.test.ts`. All 43 core + 32 node tests pass.

Note: with the Cloudflare Tunnel and `TRUST_PROXY=0`, tunnel users share one rate-limit bucket; the defaults are generous enough for ~100 students.

# Second pass

- **Roster import (PESU stand-in):** `POST /api/admin/roster` plus a textarea on the admin page. Paste PESU IDs and each student joins with their own ID; with `OPEN_JOIN=0`, nobody else can join. This is weaker than real SSO (a student could type a classmate's ID), but it ties wallets to the class list without needing PESU access.
- **WebSocket cap** (1000 clients) and **join-code/name length caps**.
- **Security headers** (`nosniff`, `X-Frame-Options`, `Referrer-Policy`).
- **CI** workflow (`.github/workflows/ci.yml`): typecheck, tests, web build, Python vectors.
- Reviewed and left as is: gossip (only connects to operator-configured peers, and every block is validated), `/api/sessions` (leaderboards only, no tokens), CORS (open by default because the fork view calls the peer from the browser; set `CORS_ORIGINS` to restrict).
- Not built: real PESU SSO, BLE for Proof of Presence, Proof of Useful Work (all optional or stretch in the proposal).

# Ready for class

**Security**

- The node makes its own private keys and instructor password on first start (`secrets.json`, readable only by you). The public test keys are no longer used for new chains; a chain that still uses them says so on the instructor page until it is reset.
- Bot wallets now come from the faucet's private key, so nobody can work them out.
- Student logins can't be tied to the faucet, instructor or bot wallets.
- Students can choose their own password. The instructor can set it back.
- Strict content policy, no files loaded from other sites, smaller message limits, dropped slow connections.
- Dependencies updated: `npm audit` went from 15 known problems to 0.

**Reliability**

- A backup is saved before every reset, and `npm run backup` makes one at any time.
- A second node keeps retrying until it has caught up. Bad messages can't stop the node.

**Easier to use**

- `npm start` builds and runs everything.
- A "Ready for class" check, a join QR code for the projector, and readable names for every mode.
- Payments: pick a classmate by name instead of pasting an address.
- The projector shows the open class vote and who has voted.
- Quiz questions can be written as plain text.
- Each person on the projector map has their own colour until all 16 are used.

**Fixed**

- A balance of exactly 100 was shown as 1 on the home screen (150 as 15). Only the display was wrong.
- In Proof of Stake, a student with the app open in two tabs, or who reloaded at the wrong moment, could sign two blocks for one turn and lose half their stake without cheating. The node now offers one block per turn, and the browser resends the block it already signed. Signing two on purpose is still caught.
- A block refused only for its timing (a slow phone or a fast clock) is no longer shown as a cheating attempt.
- While a rule change was many blocks away, the projector scrolled to it and hid the live chain. The marker now stays beside the newest block and counts down. The newest block also stays in view when you press "By person" or go full screen.
- The vote card hides Yes and No once you have voted, and a quiz shows which answer you picked.
