# ISFCRcoin

A classroom blockchain. Students join from their phones, mine or stake ISFCR on a live campus testnet,
and the instructor switches the consensus rules mid-session, so the class tries several mechanisms
back to back on one chain.

**Consensus modes:** Global PoW, Dynamic PoW (difficulty scaled per miner), Proof of Stake with slashing,
VRF Lottery, Proof of Knowledge, Quiz-to-Vote, Proof of Presence (rotating projector QR), Proof of Peer Vouching
and Simulated PoET. Switching is itself an on-chain transaction: the instructor key, or a coin-weighted class vote.

![The projector showing the live chain](docs/images/projector.jpg)

**New here?**

- Read [ISFCRcoin explained](docs/ISFCRcoin_Explained.md) ([PDF](docs/ISFCRcoin_Explained.pdf)): how it all works, with pictures and diagrams, and how to run a lab.
- Watch the [student guide](docs/video/ISFCRcoin_Student_Guide.mp4) or the [instructor guide](docs/video/ISFCRcoin_Instructor_Guide.mp4).
- Print the [lab manual](docs/ISFCRcoin_Lab_Manual.pdf).

## Layout

| Path | What |
|---|---|
| `packages/core` | The protocol: encoding, signatures, Merkle trees, blocks, state, every consensus mode |
| `apps/node` | The node: chain, mempool, REST + WebSocket API, faucet, bots, consensus games, peer gossip |
| `apps/web` | The phone app, plus `/#/projector` for the big screen and `/#/admin` for the instructor |
| `cli-python` | The protocol in readable Python and a command-line client |
| `ops` | Docker and Cloudflare Tunnel deployment |
| `PROTOCOL.md` | Byte layouts; `test-vectors/` keeps every implementation byte-identical |

## Run it

```
npm install
npm start            # builds the app and starts the node on http://localhost:8080
```

Bots start mining and sending payments right away. Students open the node's address on the same network
and sign in; add them on the instructor page first. The instructor page is `/#/admin`.
The first start makes private keys and an instructor password, prints the password once, and keeps them in
`apps/node/data/secrets.json` (ignored by git). `npm run backup` copies the chain while it runs.

Headless miners and a classroom load test:

```
npm run miner -w @isfcr/node -- --name rig --stake 30
npm run loadtest -w @isfcr/node -- --clients 150
```

Hardening notes: see `CHANGES.md`. Load test from one machine: set `RATE_JOIN_PER_MIN=0`.

Tests: `npm test` (TypeScript) and `python -m unittest discover -s cli-python/tests`.
