# ISFCRcoin explained

ISFCRcoin is a real, small blockchain that a whole class runs together from laptops and phones. Students hold coins, send them, and compete to make blocks. The instructor, or the class by vote, can change the rules for making blocks while the chain is running, and everyone watches what happens.

The coins have no money value. They exist only on the class chain.

Prefer to watch? There are two short guides with narration and captions: [for students](video/ISFCRcoin_Student_Guide.mp4) and [for instructors](video/ISFCRcoin_Instructor_Guide.mp4). A printable copy of this page is [here](ISFCRcoin_Explained.pdf).

The people in the pictures are made up.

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

What a student sees, from signing in to making blocks:

| Sign in | One-minute tour | Mine |
|---|---|---|
| <img src="images/signin.jpg" width="230" alt="Sign in"> | <img src="images/tutorial.jpg" width="230" alt="One-minute tour"> | <img src="images/home.jpg" width="230" alt="Mine"> |

| Check a payment | Learn | Account |
|---|---|---|
| <img src="images/wallet-review.jpg" width="230" alt="Check a payment"> | <img src="images/learn.jpg" width="230" alt="Learn"> | <img src="images/account.jpg" width="230" alt="Account"> |

There are three screens, all served by the same node:

| Screen | Address | Who uses it |
|---|---|---|
| Student app | `/` | Mine, Wallet, Learn and Ranks tabs |
| Projector | `/#/projector` | The class: live chain map, block explorer, events |
| Instructor | `/#/admin` | Rules, bots, students, quiz questions, cheating, reset |

The projector, with every block and who made it:

![Projector showing the live chain](images/projector.jpg)

The instructor page checks the setup first, then holds every control:

![Instructor page](images/admin.jpg)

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
| Proof of Stake | Picked at random, weighted by coins locked as stake | The rich win more. Signing two blocks at one height burns half the stake |
| VRF Lottery | Everyone gets one provable random ticket, and the lowest wins | One ticket per wallet, whatever its balance |
| Proof of Knowledge | The earliest correct quiz answer | Answers are locked in secretly, then revealed |
| Quiz-to-Vote | A correct answer earns a vote, and the most-voted candidate wins | Proposing and deciding are separate steps |
| Proof of Presence | A random person among those who entered the projector's changing code | You have to be in the room |
| Peer Vouching | The candidate vouched for by the most trusted classmates | Trust comes from trading with different people |
| PoET (simulated) | Whoever draws the shortest random wait | Nearly no computing power needed |

| Proof of Work: guess | Proof of Stake: lock coins | Proof of Knowledge: answer |
|---|---|---|
| <img src="images/home.jpg" width="230" alt="Proof of Work: guess"> | <img src="images/stake.jpg" width="230" alt="Proof of Stake: lock coins"> | <img src="images/quiz.jpg" width="230" alt="Proof of Knowledge: answer"> |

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
- **One change can wait at a time.** If another one passes before the first has started, the newer one replaces it.
- **Votes are weighted by coins** (balance plus stake). The faucet, the instructor's account and all bots are left out of both the votes and the total.

While a vote is open, students get a card with Yes and No, and the projector shows the count:

![Class vote on the projector](images/projector-vote.jpg)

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

The **projector map** draws all of this live. Click any block to see its contents. Colours show each block's maker, and **By person** gives every student their own row:

![The chain with one row per person](images/projector-people.jpg)

Real splits are quick and easy to miss, so example buttons play each kind without touching the real chain. A small chain being dropped:

![A small chain is dropped](images/projector-dropped.jpg)

And a hard fork, with both sides carrying on:

![A hard fork](images/projector-hardfork.jpg)

To show a real hard fork, run a second node with `OLD_RULES=1` pointed at the first, then switch the mode.

## 8. Bots

Eight bots run inside the node so the network is alive before any student joins.

- They **really mine** in the two PoW modes, at a fixed total speed. The default is 150,000 hashes a second.
- They **send payments** to each other with different fees, which keeps the waiting list busy.
- They stake in Proof of Stake, enter the VRF Lottery, and join PoET.
- In the quiz, presence and vouching modes they don't compete. One makes the block only when no student wins the round.

**Bots never count in votes.** Their wallets are listed in the chain's settings, and the chain's own rules refuse their votes and proposals and leave their coins out of the total. They can't be candidates in Quiz-to-Vote or Peer Vouching either. A chain that started before this rule existed applies it from its next block, so its history stays valid.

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

![False blocks refused, in red](images/projector-cheat.jpg)

**Build your own chain.** The student goes back two blocks and mines a different history. These blocks are valid, so nobody refuses them. They only count if that chain becomes the heavier one, which normally takes more hashing power than everyone else together. If it succeeds, the class chain really is replaced. This is the 51% attack, done live.

The lesson: rules stop false blocks, but only honest majority power protects history.

## 10. Accounts and wallets

- The instructor adds students on the admin page. Only listed students can join.
- **Emails are off by default**, and each first password is the same as the username. This is convenient but easy to guess, so students can choose their own under **Account → Change password**. If they forget it, the instructor presses **Forgot password** to set it back.
- With `EMAIL_LOGINS=1` and a mailbox set up, each student gets a random password by email instead.
- Each account is tied to one wallet. The wallet's key is made in the student's browser and stays there, so they should use the same browser for the whole lab.
- The wallets of the faucet, the instructor and the bots can't be used by a student account.
- If a device is lost, the instructor presses **Lost device**. The student can then sign in with a new wallet, but the old wallet's coins are not moved.

![Student list on the instructor page](images/students.jpg)

## 11. Hashrate: laptop or browser?

Both. The processor sets the limit, and the browser decides how much of it you get.

- The miner uses one processor core and no graphics card.
- A hidden tab, battery saver or a hot phone slows it down.
- In one check on an Apple M2 laptop, the app showed about 191,000 hashes a second with the tab in front, and about 17,000 once it was in the background.

Keep the tab in front and the laptop plugged in. Dynamic PoW exists to even out these differences.

## 12. Running it

You need Node.js 22.13 or newer (tested on 26). Once, in the project folder:

```bash
npm install
```

Then, for every class:

```bash
npm start
```

That builds the app and starts the node. The first time, it also makes private keys and an **instructor password**, prints the password once, and keeps everything in `apps/node/data/secrets.json`. That file stays on your laptop and git ignores it.

**Before class**

1. Connect the laptop to the Wi-Fi the students will use, then run `npm start`. The `lan` address it prints is the one students need.
2. Open `http://localhost:8080/#/admin` and sign in.
3. Read the **Ready for class** card. Green is fine; anything else says what to do.
4. Paste your students, one per line: a username, or `Name, username`.
5. Open the projector page and press **Show join code**.

Some campus networks stop devices from reaching each other. Try one phone before the class. If it can't connect, use a phone hotspot or the tunnel in [`ops`](../ops).

**After class**, press **Reset session** for a new chain. The old one is backed up first, and logins stay valid. For a copy at any other time, even while the node runs:

```bash
npm run backup
```

Stopping and starting the node continues the same chain. If a class used an older version with the public test keys, the instructor page says so until you reset the session, which moves it to your private keys.

Nothing has to be configured, but settings can go in `apps/node/.env`. Copy [`apps/node/.env.example`](../apps/node/.env.example) to start.

| Setting | Meaning | Default |
|---|---|---|
| `ADMIN_TOKEN` | Your own instructor password | made for you |
| `FAUCET_SEED`, `INSTRUCTOR_SEED` | Secret keys for the two host accounts | made for you |
| `EMAIL_LOGINS` | `1` for random passwords by email | `0` |
| `SMTP_URL`, `MAIL_FROM` | The mailbox that sends them | empty |
| `BOT_HASHRATE` | Total bot mining speed; `0` for none | `150000` |
| `TXGEN` | `0` starts with bots off | `1` |
| `PUBLIC_URL` | Address shown in the join code | the Wi-Fi address |
| `JOIN_CODES`, `OPEN_JOIN` | Join with printed codes, or with any name | `0` |

Choices made on the admin page for bots are remembered and win over these settings. In production mode (`NODE_ENV=production`, used by the Docker setup) nothing is made automatically: the node refuses to start until you set the password and both keys.

Tests:

```bash
npm test
```

## 13. Security and known limits

What protects the class:

| Risk | What stops it |
|---|---|
| Forged payments or blocks | Every signature, balance and rule is checked by the node before it counts, and again by any second node |
| Guessing the instructor password | A random password, and a lockout after 10 wrong tries |
| Guessing or flooding logins | Limits on tries per device, and limits on message sizes and connections |
| Stolen files | Password hashes instead of passwords; key and database files readable only by you |
| Scripts slipped into the page | A strict content policy: the page only runs its own code and loads nothing from other sites |
| Losing a session | Saved after every block, and backed up before each reset |

What to know:

- **Simple passwords are guessable.** With emails off, a student who knows a classmate's username can sign in first and take the account. Ask everyone to join at the start and change their password.
- **No encryption by itself.** On plain Wi-Fi, logins travel over HTTP. Use HTTPS outside a trusted room; [`ops`](../ops) has a tunnel setup.
- **The host is trusted** for the faucet, Dynamic PoW difficulty and the five hosted modes.
- **One laptop runs the class.** If it stops, the chain pauses until it is back.
- **Not tested yet:** a full class of real phones, sending login emails from a real mailbox, and the Docker and tunnel setup.

## 14. Why it is useful

**For teaching.** Students see for themselves who wins under each rule, why a payment waits, why an old block can't be edited, and what it takes to attack a chain.

**For research.** The same people and devices can try nine mechanisms on one codebase. That makes it possible to compare fairness, block times, forks, reward concentration and voting under similar conditions, and to rehearse upgrades and hard forks safely.
