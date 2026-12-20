# ISFCRcoin: what it is and how it works

ISFCRcoin is a live blockchain that a whole class runs from their phones. The instructor, or the class by vote, can change the rules for making blocks while the chain is running, and everyone sees what happens: block times shift, a different group of people starts winning, forks appear and resolve, and a node that refuses the new rules splits off.

## The pieces

| Part | Where | What it does |
|---|---|---|
| Frontend | `apps/web` (React 18, Vite, PWA) | Creates and stores your key in the browser, signs transactions, mines in a Web Worker, shows live state over a WebSocket, and teaches (tutorial, lessons, labs, the "How it works inside" page). |
| Seed node | `apps/node` (Fastify, WebSocket, `node:sqlite`) | Validates every transaction and block, keeps the mempool and block tree, picks the main chain, saves to SQLite, broadcasts to apps and peer nodes, and serves the built web app. |
| Core | `packages/core` | The protocol: byte encoding, SHA-256 hashing, Ed25519 keys, transactions, blocks, Merkle roots, state transitions, and every consensus rule. Phone and server run the same code. |
| Python CLI | `cli-python` | A separate implementation checked against `test-vectors`, which shows the protocol is well specified and not tied to one codebase. |

## A transfer, end to end
1. **Sign (browser).** The wallet builds `{chainId, nonce, fee, to, amount}` and signs those exact bytes with your Ed25519 key (`core/tx.ts`). The private key never leaves the browser.
2. **Submit.** `POST /api/tx`.
3. **Check (node).** The node re-verifies the signature, checks the nonce is next in line and that balance covers amount plus fee (`node/mempool.ts`).
4. **Queue.** The transaction waits in the mempool, highest fee first, and is saved to SQLite so a restart keeps it.
5. **Broadcast.** A `tx` message goes over `/ws` to every open app and is relayed to peer seed nodes (`node/gossip.ts`).
6. **Included.** When a block containing it lands, the Send card's tracker moves from Signed to Waiting to "In block N".

## A block, end to end
1. **Template.** `GET /api/template` returns the parent block, the target and the transactions to include.
2. **Prove.** Depending on the mode: hash nonces (PoW), sign as the stake-selected validator (PoS), present a verifiable random ticket (VRF), or be attested by the host after a quiz, presence check or vouch (host-attested modes).
3. **Validate.** The node checks parent, height, timestamp, that the header's `mode` equals `expectedMode(state, height)`, the proof for that mode, and every transaction.
4. **Apply.** `applyBlock` returns a new state (balances, stakes, votes, scheduled switch). The block joins a tree of blocks.
5. **Fork choice.** The branch with the greatest cumulative weight is the main chain. Weights are shifted by 32 bits; Global PoW weighs its own target, other modes weigh the parent's, and VRF adds a tiebreak.
6. **Announce.** A `tip` message refreshes every screen; toasts explain what happened and the projector updates.

## Consensus modes
Global PoW, Dynamic PoW (target scaled to each miner's measured speed), PoS with slashing for double-signing, VRF Lottery, Proof of Knowledge, Quiz-to-Vote, Proof of Presence (QR code on the projector), Peer Vouching, and simulated PoET. Proof of Useful Work is a stretch goal.

## Changing the rules (governance)
- A `ProposeConsensus` transaction sets `scheduledSwitch = {mode, activateAt}`.
- The instructor's proposal passes immediately. Otherwise, votes weighted by balance plus stake must reach 50% of circulating supply (the faucet and instructor are excluded).
- From `activateAt` on, `expectedMode` returns the new mode. Every block is validated by the rules of its own height, so blocks before the switch stay valid.

## Forks
- **Temporary fork:** two producers make the same height at once. The node keeps both and follows the heavier branch.
- **Reorg:** when the other branch becomes heavier, the node switches. Transactions in dropped blocks go back to the mempool. Blocks that arrive before their parent are parked as orphans until it shows up.
- **Hard fork:** a node started with `OLD_RULES=1` ignores governance. After the switch height it rejects new-rule blocks and grows its own chain, and the two never reconcile. The admin page can show both chains side by side on the projector.

## Screens
- **Students:** Mine (checklist, balance, chain strip, block-time chart, mining or mode-specific panel), Wallet (send with review and tracker, receive, key backup, activity), Learn (How it works inside, lessons with checks, glossary, hash lab, mine by hand, 51% attack race, inside your block, explorer, tamper lab, sign and verify, change the rules), Ranks. The account menu (tap your avatar) has profile, badges, modes tried, calm mode, replay tutorial, and sign out.
- **Instructor:** `#/admin` for consensus switching, background transactions, quiz questions, join codes and roster import, and the hard-fork demo.
- **Room:** `#/projector` for live height, fairness, block time, winners and an event feed.

## Safety for a real class
Join codes or an imported roster (`OPEN_JOIN` defaults to off). Per-IP rate limits, an admin lockout after failed tokens (timing-safe compare), a 500-nonce cap on share batches, a 1000-client WebSocket cap, CORS allow-list, security headers, and `/api/health`. With `NODE_ENV=production` the node refuses to start without `ADMIN_TOKEN` (12+ characters), `FAUCET_SEED` and `INSTRUCTOR_SEED`. See `ops/.env.example` and `CHANGES.md`.

## Running it
```bash
npm install
npm run build
cd apps/node && OPEN_JOIN=1 npx tsx src/main.ts
```
Open the printed LAN address on phones, `#/projector` on the projector, and `#/admin` on the instructor laptop.

## Why it's useful
- **Teaching:** students feel each mechanism instead of reading about it: who wins under work versus stake, why difficulty adjusts, why a reorg returns transactions, why a refused upgrade becomes a permanent split.
- **Research:** many mechanisms run on one codebase with real heterogeneous devices, real latency and real people, so fairness, block-time stability, fork rate, reward concentration and governance participation can be compared under identical conditions. Upgrades and hard forks can be rehearsed and measured safely.
