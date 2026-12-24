# ISFCRcoin explained

ISFCRcoin is a real, small blockchain that a whole class runs together from laptops and phones. Students hold coins, send them, and compete to make blocks. The instructor, or the class by vote, can change the rules for making blocks while the chain is running, and everyone watches what happens.

The coins have no money value. They exist only on the class chain.

**Contents**

1. [What a lab session looks like](#1-what-a-lab-session-looks-like)
2. [The parts](#2-the-parts)
3. [What happens to a payment](#3-what-happens-to-a-payment)
4. [What happens to a block](#4-what-happens-to-a-block)
5. [The nine ways to choose who makes a block](#5-the-nine-ways-to-choose-who-makes-a-block)
6. [Changing the rules while the chain runs](#6-changing-the-rules-while-the-chain-runs)
7. [Forks: when the chain splits](#7-forks-when-the-chain-splits)
8. [Bots](#8-bots)
9. [Dishonest miners](#9-dishonest-miners)
10. [Accounts and wallets](#10-accounts-and-wallets)
11. [Hashrate: laptop or browser?](#11-hashrate-laptop-or-browser)
12. [Running it](#12-running-it)
13. [Security and known limits](#13-security-and-known-limits)
14. [Why it is useful](#14-why-it-is-useful)

## 1. What a lab session looks like

1. The instructor starts the node on one laptop. Bots begin mining and sending payments, so the chain is already moving.
2. The projector shows the live chain.
3. Students open the address in a browser and sign in with their username and password. Each new wallet gets 100 coins.
4. Students mine, send coins to each other and watch their blocks appear.
5. The instructor switches the rules, or the class votes to. The next blocks follow the new rules, and different people start winning.
6. Optionally, the instructor allows cheating, and students try to break the chain.

There are three screens, all served by the same node:

| Screen | Address | Who uses it |
|---|---|---|
| Student app | `/` | Mine, Wallet, Learn and Ranks tabs |
| Projector | `/#/projector` | The class: live chain map, block explorer, events |
| Instructor | `/#/admin` | Rules, bots, students, quiz questions, cheating, reset |

## 2. The parts

```mermaid
flowchart LR
  S["Student browsers<br/>keep keys, sign, mine"] -->|payments and blocks| N
  P["Projector"] -->|reads the chain| N
  A["Instructor page"] -->|settings| N
  B["Bots<br/>inside the node"] -->|payments and blocks| N
  N["Node<br/>checks everything"] -->|live updates| S
  N --> D[("SQLite file<br/>saved chain")]
  N <-->|blocks and payments| N2["Second node<br/>optional"]
```

| Part | Folder | Job |
|---|---|---|
| Rules | `packages/core` | Keys, signatures, payments, blocks, balances, votes and every consensus mode. The browser and the node run this same code. |
| Node | `apps/node` | Checks every payment and block, picks the main chain, saves it, tells everyone. Also runs the faucet, bots, logins and quiz rounds. |
| Web app | `apps/web` | The three screens. Mining runs in a background thread so the page stays smooth. |
| Python version | `cli-python` | The byte format and signing written a second time, checked against shared test files, plus a command-line client. |

The exact byte layouts are in [PROTOCOL.md](../PROTOCOL.md).

## 3. What happens to a payment

```mermaid
sequenceDiagram
  participant A as Asha's browser
  participant N as Node
  participant M as Miner
  A->>A: Sign with her private key
  A->>N: Send the signed payment
  N->>N: Check signature, order number, balance
  N-->>M: Waiting list updated
  M->>N: New block that includes the payment
  N->>N: Check the whole block
  N-->>A: Your payment is in a block
```

- The **private key never leaves the browser**. Only the signature is sent.
- The **waiting list** is called the mempool. A block holds at most 20 payments, so miners take the highest fees first.
- Each payment has an **order number** (nonce), so nobody can replay it.

## 4. What happens to a block

Each block contains the hash of the block before it. Changing an old block changes its hash, which breaks every block after it.

When a block arrives, the node checks that:

- it builds on a known block and has the right number and time
- it uses the consensus mode that applies at that height
- its proof is valid for that mode
- every payment in it is valid
- the maker is paid exactly the reward plus fees, no more

If any check fails, the block is refused and its maker earns nothing. If all pass, the balances are updated and every screen refreshes.

The target is one block about every 15 seconds. The reward starts at 10 coins and halves every 100 blocks.

## 5. The nine ways to choose who makes a block

| Mode | Who makes the next block | What the class can notice |
|---|---|---|
| Global PoW | Whoever finds a winning hash first. Same difficulty for all. | Fast laptops win most blocks |
| Dynamic PoW | Same race, but difficulty is scaled to each miner's measured speed | A phone has about the same chance as a laptop |
| PoS (Proof of Stake) | Picked at random, weighted by coins locked as stake | The rich win more. Signing two blocks at one height burns half the stake |
| VRF Lottery | Everyone gets one provable random ticket, and the lowest wins | One ticket per wallet, whatever its balance |
| PoK (Knowledge) | The earliest correct quiz answer | Answers are locked in secretly, then revealed |
| QtV (Quiz-to-Vote) | A correct answer earns a vote, and the most-voted candidate wins | Proposing and deciding are separate steps |
| PoP (Presence) | A random person among those who entered the projector's changing code | You have to be in the room |
| PoV (Peer Vouching) | The candidate vouched for by the most trusted classmates | Trust comes from trading with different people |
| PoET (simulated) | Whoever draws the shortest random wait | Nearly no computing power needed |

The last five depend on the node acting as a fair host: it runs the round and signs a certificate for the winner. That is easier to run in a class, but it means trusting the host, which is worth discussing.

## 6. Changing the rules while the chain runs

A rule change is itself a payment-like message on the chain. It says which mode, and from which block.

```mermaid
flowchart TD
  P["Someone proposes a new mode<br/>from block X"] --> Q{"Who proposed it?"}
  Q -->|Instructor| Y["Passes at once"]
  Q -->|Student| V["Class votes before block X"]
  V --> H{"Yes votes hold at least<br/>half of the class's coins?"}
  H -->|Yes| Y
  H -->|No| F["Nothing changes"]
  Y --> W["Block X and later<br/>use the new mode"]
```

- **The old blocks stay.** Every block is judged by the rules of its own height, so nothing is rewritten and no balance changes.
- **Everyone switches at the same block**, because every node reads the same message from the same chain.
- **Votes are weighted by coins** (balance plus stake). The faucet, the instructor's account and all bots are left out of both the votes and the total.

## 7. Forks: when the chain splits

| What happens | Why | How it ends |
|---|---|---|
| **Two blocks at once** | Two miners finish at nearly the same time | The next block settles it. The losing block is dropped. |
| **Reorganisation** | A side chain becomes heavier than the main one | Everyone moves to the heavier chain. Payments in the dropped blocks go back to the waiting list. |
| **Hard fork** | Some nodes refuse a rule change | Two chains for good. They never agree again. |

"Heavier" means more total work, not simply more blocks.

```mermaid
flowchart LR
  B1["Block 1"] --> B2["Block 2"] --> B3["Block 3"] --> B4["Block 4"]
  B1 --> S2["Side block 2<br/>dropped"]
```

The **projector map** draws all of this live. Click any block to see its contents. Colours show each block's maker, and **By person** gives every student their own row. Example buttons play each kind of split without touching the real chain.

To show a real hard fork, run a second node with `OLD_RULES=1` pointed at the first, then switch the mode.

## 8. Bots

Eight bots run inside the node so the network is alive before any student joins.

- They **really mine** in the two PoW modes, at a fixed total speed. The default is 150,000 hashes a second.
- They **send payments** to each other with different fees, which keeps the waiting list busy.
- They stake in PoS, enter the VRF Lottery, and join PoET.
- In PoK, QtV, PoP and PoV they don't compete. One makes the block only when no student wins the round.

**Bots never count in votes.** Their wallets are listed in the chain's settings, and the chain's own rules refuse their votes and proposals and leave their coins out of the total. They can't be candidates in QtV or PoV either. A chain that started before this rule existed applies it from its next block, so its history stays valid.

The instructor can turn bots off or choose None, Slow, Normal or Fast mining. Bots win blocks and appear in the rankings, so choose None if only students should win PoW blocks.

## 9. Dishonest miners

When the instructor turns this on, students get a card with two kinds of attack.

**Upload a false block.** Each breaks a rule, and the node refuses it and says why:

| Trick | Why it fails |
|---|---|
| Pay myself 1,000 | The reward is fixed by the rules |
| Take someone's coins | Only the owner's private key can make a valid signature |
| Skip the work | The hash does not meet the target |

Refused blocks appear in red on the projector, with the reasons.

**Build your own chain.** The student goes back two blocks and mines a different history. These blocks are valid, so nobody refuses them. They only count if that chain becomes the heavier one, which normally takes more hashing power than everyone else together. If it succeeds, the class chain really is replaced. This is the 51% attack, done live.

The lesson: rules stop false blocks, but only honest majority power protects history.

## 10. Accounts and wallets

- The instructor adds students on the admin page. Only listed students can join.
- **Emails are off by default**, and each password is the same as the username. This is convenient but easy to guess.
- With `EMAIL_LOGINS=1` and a mailbox set up, each student gets a random password by email instead.
- Each account is tied to one wallet. The wallet's key is made in the student's browser and stays there, so they should use the same browser for the whole lab.
- If a device is lost, the instructor presses **Lost device**. The student can then sign in with a new wallet, but the old wallet's coins are not moved.

## 11. Hashrate: laptop or browser?

Both. The processor sets the limit, and the browser decides how much of it you get.

- The miner uses one processor core and no graphics card.
- A hidden tab, battery saver or a hot phone slows it down.
- In one check on an Apple M2 laptop, the app showed about 191,000 hashes a second with the tab in front, and about 17,000 once it was in the background.

Keep the tab in front and the laptop plugged in. Dynamic PoW exists to even out these differences.

## 12. Running it

You need Node.js 22.13 or newer (tested on 26).

```bash
npm install
npm run build
npm run start -w @isfcr/node
```

The node prints two addresses. Use the `lan` one for students on the same Wi-Fi.

Settings go in `apps/node/.env`. Copy [`apps/node/.env.example`](../apps/node/.env.example) to start. The main ones:

| Setting | Meaning | Default |
|---|---|---|
| `ADMIN_TOKEN` | Password for the instructor page. **Set your own.** | a public test value |
| `FAUCET_SEED`, `INSTRUCTOR_SEED` | Secret keys for the two host accounts. **Set your own.** | public test values |
| `EMAIL_LOGINS` | `1` for random passwords by email | `0` |
| `SMTP_URL`, `MAIL_FROM` | The mailbox that sends them | empty |
| `BOT_HASHRATE` | Total bot mining speed; `0` for none | `150000` |
| `TXGEN` | `0` starts with bots off | `1` |
| `JOIN_CODES`, `OPEN_JOIN` | Join with printed codes, or with any name | `0` |

Choices made on the admin page for bots are remembered and win over these settings.

The chain is saved, so stopping and starting the node continues where it left off. **Reset session** on the admin page starts a new chain.

Tests:

```bash
npm test
```

## 13. Security and known limits

- **Change the defaults first.** The test admin token and keys are in this public code. Anyone who knows them could open the instructor page or spend the faucet's coins.
- **Simple passwords are guessable.** With emails off, a student who knows a classmate's username can sign in first and take the account.
- **No encryption by itself.** On plain Wi-Fi, logins travel over HTTP. Use HTTPS outside a trusted room; [`ops`](../ops) has a tunnel setup.
- **Bot keys are not secret.** They are worked out from the chain's name, so a determined student could spend bot coins. This gives no extra votes while the coins stay with bots, but coins moved to a student wallet do count.
- **The host is trusted** for the faucet, Dynamic PoW difficulty and the five hosted modes.
- **Not tested yet:** a full class of real phones, a live class vote, or sending login emails from a real mailbox.
- The lab manual PDF and the video in this folder were made before accounts, bots and the live chain map, so their joining steps are out of date.

## 14. Why it is useful

**For teaching.** Students see for themselves who wins under each rule, why a payment waits, why an old block can't be edited, and what it takes to attack a chain.

**For research.** The same people and devices can try nine mechanisms on one codebase. That makes it possible to compare fairness, block times, forks, reward concentration and voting under similar conditions, and to rehearse upgrades and hard forks safely.
