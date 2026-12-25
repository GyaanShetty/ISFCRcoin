import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import cors from '@fastify/cors'
import { timingSafeEqual } from 'node:crypto'
import { RateLimiter } from './ratelimit'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import {
  type Block, type GenesisConfig, type SignedTx, addressFromPublicKey, txSender, ConsensusMode, PARAMS, SHARE_TARGET, SHARE_WORK, ValidationError,
  circulatingSupply, expectedMode, votingWeight, blockFromJSON, blockReward,
  blockToJSON, bytesToHex, difficulty, formatISFCR, hexToBytes, implementedModes, isValidAddress, txFromJSON, txToJSON,
} from '@isfcr/core'
import type { ChainNode } from './chain'
import type { IsfcrNode } from './node'
import type { Peer } from './gossip'
import { genesisToJSON } from './store'

type WS = { send(data: string): void; readyState: number; bufferedAmount: number; ping(): void; terminate(): void; close(code?: number, reason?: string): void; on(ev: string, fn: () => void): void }

function blockSummary(n: ChainNode) {
  const h = n.block.header
  const cb = n.block.txs[0] as { amount: bigint } | undefined // genesis has no coinbase
  return {
    hash: n.hash,
    height: h.height,
    prevHash: bytesToHex(h.prevHash),
    timestamp: h.timestamp,
    mode: h.mode,
    proposer: h.proposer,
    txCount: n.block.txs.length - 1,
    coinbase: (cb?.amount ?? 0n).toString(),
    work: n.state.totalWork.toString(),
  }
}

const MAX_WS_CLIENTS = 1000
/** A client this far behind (a phone that left the room) is dropped; the app reconnects by itself. */
const MAX_WS_BACKLOG = 4 << 20

/**
 * Only our own scripts run. Inline styles are used throughout the app, and connections to other
 * addresses are needed to show a second node beside this one in the hard-fork demo.
 */
const CSP = [
  "default-src 'self'", "script-src 'self'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self' http: https: ws: wss:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'self'",
].join('; ')

/** A whole number within bounds, or the fallback when the query says something else. */
const int = (v: unknown, fallback: number, min: number, max: number) => {
  const n = Number(v ?? NaN)
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export async function buildApi(node: IsfcrNode, peers: Peer[] = []): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 1 << 20, trustProxy: node.config.trustProxy })
  await app.register(cors, { origin: node.config.corsOrigins.length ? node.config.corsOrigins : true })

  app.addHook('onSend', async (_req, reply) => {
    reply.header('Content-Security-Policy', CSP)
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('X-Frame-Options', 'SAMEORIGIN')
    reply.header('Referrer-Policy', 'no-referrer')
  })

  // ---- abuse guards: per-IP rate limits on writes, tighter on join/faucet ----
  const limiter = new RateLimiter()
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST' || !req.url.startsWith('/api/')) return
    const joinLike = req.url.startsWith('/api/join') || req.url.startsWith('/api/login') || req.url.startsWith('/api/password') || req.url.startsWith('/api/faucet')
    const ok = joinLike
      ? limiter.allow(`join:${req.ip}`, node.config.rateJoinPerMin, 60_000)
      : limiter.allow(`write:${req.ip}`, node.config.rateWritePerMin, 60_000)
    if (!ok) return reply.code(429).send({ error: 'too many requests, slow down' })
  })
  await app.register(websocket, { options: { maxPayload: 1024 } }) // browsers only listen

  // ---- live feed ----
  const clients = new Set<WS>()
  const broadcast = (msg: unknown) => {
    const data = JSON.stringify(msg)
    for (const c of clients) {
      if (c.bufferedAmount > MAX_WS_BACKLOG) c.terminate()
      else if (c.readyState === 1) c.send(data)
    }
  }
  const info = () => {
    const s = node.chain.tip.state
    return {
      chainId: s.genesis.chainId,
      genesisHash: node.chain.genesisHash,
      height: s.height,
      tip: node.chain.tip.hash,
      mode: s.mode,
      modeName: ConsensusMode[s.mode],
      // The rules the *next* block must follow; differs from `mode` right at a switch.
      nextMode: expectedMode(s, s.height + 1, { ignoreGovernance: node.config.oldRules }),
      target: s.target.toString(16),
      difficulty: difficulty(s.target),
      nextReward: blockReward(s.height + 1).toString(),
      emitted: s.emitted.toString(),
      scheduledSwitch: s.scheduledSwitch,
      mempoolSize: node.mempool.size,
      implementedModes: implementedModes(),
      oldRules: node.config.oldRules,
      openJoin: node.config.openJoin,
      login: node.config.login,
      dishonest: node.dishonest,
      /** What students type to open the app. */
      url: node.config.publicUrl ?? null,
      txgen: node.txgen.running,
      peers: peers.map((p) => ({ url: p.baseUrl, connected: p.connected })),
      clients: clients.size,
      params: {
        targetBlockMs: PARAMS.TARGET_BLOCK_MS,
        maxTxsPerBlock: PARAMS.MAX_TXS_PER_BLOCK,
        minFee: PARAMS.MIN_FEE.toString(),
        halvingInterval: PARAMS.HALVING_INTERVAL,
        faucetAmount: PARAMS.FAUCET_AMOUNT.toString(),
        shareTarget: SHARE_TARGET.toString(16),
        shareWork: Number(SHARE_WORK),
      },
    }
  }

  node.on('block', (n: ChainNode) => broadcast({ type: 'block', block: blockToJSON(n.block), main: node.chain.isMain(n.hash) }))
  node.on('tip', ({ tip, reorgDepth }: { tip: ChainNode; reorgDepth: number }) =>
    broadcast({ type: 'tip', height: tip.state.height, hash: tip.hash, reorgDepth, info: info() }))
  node.on('tx', (tx: SignedTx, id: string) => broadcast({ type: 'tx', id, tx: txToJSON(tx) }))
  node.on('reset', (g: GenesisConfig) => broadcast({ type: 'reset', chainId: g.chainId }))
  node.on('slash', (e: { height: number; proposer: string }) => broadcast({ type: 'slash', ...e }))
  node.on('settings', () => broadcast({ type: 'info', info: info() }))
  node.on('event', (e: unknown) => broadcast({ type: 'event', event: e }))

  // Phones that lose Wi-Fi never say goodbye, so ask now and then who is still there.
  const alive = new WeakSet<WS>()
  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!alive.has(c)) { c.terminate(); continue }
      alive.delete(c)
      c.ping()
    }
  }, 30_000)
  heartbeat.unref()
  app.addHook('onClose', async () => clearInterval(heartbeat))

  app.get('/ws', { websocket: true }, (socket: WS) => {
    if (clients.size >= MAX_WS_CLIENTS) { socket.close(1013, 'server full'); return }
    clients.add(socket)
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    socket.on('error', () => socket.terminate())
    socket.send(JSON.stringify({ type: 'hello', info: info() }))
    socket.on('close', () => clients.delete(socket))
  })

  // ---- errors ----
  app.setErrorHandler((err: Error, _req, reply) => {
    if (err instanceof ValidationError || (err as any).name === 'ValidationError') {
      return reply.code(400).send({ error: err.message })
    }
    if ((err as any).statusCode) return reply.code((err as any).statusCode).send({ error: err.message })
    console.error(err)
    return reply.code(500).send({ error: 'internal error' })
  })

  const bad = (msg: string) => new ValidationError(msg)
  const requireAddress = (a: unknown) => {
    if (typeof a !== 'string' || !isValidAddress(a)) throw bad('invalid address')
    return a
  }

  const limited = (msg: string, statusCode: number) => Object.assign(new Error(msg), { statusCode })
  /**
   * With accounts on, taking part needs a login, and only as the wallet that login owns.
   * Reading the chain stays open, and other nodes still sync: they don't come through here.
   */
  const member = (req: FastifyRequest, address: string) => {
    if (node.config.login !== 'accounts') return
    const s = node.students.byToken(String(req.headers['x-session'] ?? ''))
    if (!s) throw limited('sign in first', 401)
    if (s.address !== address) throw limited('this login belongs to another wallet', 403)
  }

  // ---- public read API ----
  app.get('/api/info', async () => info())
  app.get('/api/health', async () => ({ ok: true, chainId: node.chain.genesis.chainId, height: node.chain.height }))
  app.get('/api/genesis', async () => genesisToJSON(node.chain.genesis))

  app.get('/api/chain', async (req: FastifyRequest<{ Querystring: { from?: string; limit?: string } }>) => {
    const limit = int(req.query.limit, 50, 1, 200)
    const to = node.chain.height
    const from = int(req.query.from, Math.max(0, to - limit + 1), 0, to)
    return node.chain.range(from, Math.min(to, from + limit - 1)).map(blockSummary)
  })

  /** Every known block including side branches, for the fork-tree view. */
  app.get('/api/tree', async (req: FastifyRequest<{ Querystring: { since?: string } }>) => {
    // Capped, so one request can't ask for a very long chain in full.
    const since = int(req.query.since, Math.max(0, node.chain.height - 50), Math.max(0, node.chain.height - 3000), node.chain.height)
    return node.chain.allNodes()
      .filter((n) => n.state.height >= since)
      .map((n) => ({ ...blockSummary(n), main: node.chain.isMain(n.hash) }))
      .sort((a, b) => a.height - b.height)
  })

  /** Refused blocks, kept only to show the class what was tried. */
  app.get('/api/falseblocks', async () => node.falseBlocks)

  app.get('/api/block/:id', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const id = req.params.id
    const n = /^\d+$/.test(id) ? node.chain.atHeight(Number(id)) : node.chain.get(id)
    if (!n) return reply.code(404).send({ error: 'block not found' })
    return { ...blockToJSON(n.block), main: node.chain.isMain(n.hash) }
  })

  app.get('/api/state/:addr', async (req: FastifyRequest<{ Params: { addr: string } }>) =>
    node.balanceOf(requireAddress(req.params.addr)))

  app.get('/api/mempool', async (req: FastifyRequest<{ Querystring: { limit?: string } }>) => {
    const entries = node.mempool.list(int(req.query.limit, 200, 1, 1000))
    return { size: node.mempool.size, txs: entries.map((e) => ({ id: e.id, sender: e.sender, receivedAt: e.receivedAt, tx: txToJSON(e.tx) })) }
  })

  app.get('/api/leaderboard', async () => node.leaderboard())

  /** Everything that touched an address: mined, sent, received, staked… newest first, pending included. */
  app.get('/api/history/:addr', async (req: FastifyRequest<{ Params: { addr: string } }>) => node.activity.history(requireAddress(req.params.addr)))

  /** Recent class-wide events, for the projector feed. */
  app.get('/api/events', async () => node.activity.recent())
  app.get('/api/sessions', async () => node.store.listSessions())

  /** Block template for miners. `txs` (comma-separated ids) restricts selection to the miner's picks. */
  app.get('/api/template', async (req: FastifyRequest<{ Querystring: { proposer?: string; txs?: string; parent?: string } }>) => {
    const proposer = requireAddress(req.query.proposer)
    const ids = req.query.txs ? req.query.txs.split(',').filter(Boolean) : undefined
    // Building on an older block is how a student starts a competing chain.
    if (req.query.parent && !node.dishonest) throw bad('building your own chain is switched off')
    const now = Date.now()
    const make = () => node.template(proposer, ids, now, req.query.parent || undefined)
    const t = node.pos.nextIsPos() && !ids && !req.query.parent ? node.pos.oncePerTurn(proposer, now, make) : make()
    return { block: blockToJSON(t.block), reward: t.reward.toString(), fees: t.fees.toString() }
  })

  // ---- submissions ----
  app.post('/api/tx', async (req: FastifyRequest<{ Body: any }>) => {
    let tx
    try {
      tx = txFromJSON(req.body)
    } catch (e) {
      throw bad(`malformed tx: ${(e as Error).message}`)
    }
    if ((tx as any).type === 0) throw bad('coinbase txs cannot be submitted')
    member(req, txSender(tx as SignedTx))
    return node.submitTx(tx as SignedTx)
  })

  app.post('/api/block', async (req: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
    let block: Block
    try {
      block = blockFromJSON(req.body)
    } catch (e) {
      throw bad(`malformed block: ${(e as Error).message}`)
    }
    member(req, block.header.proposer)
    let r
    try {
      r = node.submitBlock(block)
    } catch (e) {
      const seen = (e as Error).name === 'ValidationError' || e instanceof ValidationError
      const limitOk = seen && limiter.allow(`false:${block.header.proposer}`, 10, 60_000)
      const f = limitOk ? node.recordFalse(block, (e as Error).message) : null
      if (f) return reply.code(400).send({ error: (e as Error).message, reasons: f.reasons })
      throw e
    }
    return { ...r, tip: node.chain.tip.hash, height: node.chain.height }
  })

  /** Dynamic PoW: `header` is the template header the shares were mined on, `nonces` the share nonces. */
  app.post('/api/shares', async (req: FastifyRequest) => {
    const b = (req.body ?? {}) as Record<string, any>
    let header
    let nonces: bigint[]
    try {
      header = blockFromJSON({ header: b.header, txs: [] }).header
      if (!Array.isArray(b.nonces) || b.nonces.length > 500) throw new Error('nonces must be an array of at most 500')
      nonces = (b.nonces as unknown[]).map((n) => BigInt(String(n)))
    } catch (e) {
      throw bad(`malformed shares: ${(e as Error).message}`)
    }
    requireAddress(header.proposer)
    member(req, header.proposer)
    return node.submitShares(header, nonces)
  })

  /** Consensus-switch proposals with live tallies (weights are balance + stake, as on-chain). */
  app.get('/api/proposals', async () => {
    const st = node.chain.tip.state
    const total = circulatingSupply(st)
    return [...st.proposals.values()]
      .map((p) => ({
        id: p.id,
        proposer: p.proposer,
        byInstructor: p.proposer === st.genesis.instructorAddress,
        mode: p.mode,
        modeName: ConsensusMode[p.mode],
        activateAt: p.activateAt,
        passed: p.passed,
        open: !p.passed && st.height + 1 < p.activateAt,
        votesFor: [...p.votesFor],
        votesAgainst: [...p.votesAgainst],
        support: votingWeight(st, p.votesFor).toString(),
        against: votingWeight(st, p.votesAgainst).toString(),
        circulating: total.toString(),
      }))
      .sort((a, b) => b.activateAt - a.activateAt)
  })

  /** Host-run games (PoK, QtV, PoP, PoV, PoET): round status, personalised when `who` is given. */
  app.get('/api/round', async (req: FastifyRequest<{ Querystring: { who?: string } }>) =>
    node.rounds.status(req.query.who && isValidAddress(req.query.who) ? req.query.who : undefined))

  const signer = (b: Record<string, any>) => {
    try { return addressFromPublicKey(hexToBytes(String(b.publicKey))) } catch { throw bad('invalid public key') }
  }

  /** A signed player action: { action, body, publicKey, signature }. */
  app.post('/api/round/act', async (req: FastifyRequest) => {
    const b = (req.body ?? {}) as Record<string, any>
    member(req, signer(b))
    try {
      return node.rounds.act(String(b.action), hexToBytes(String(b.publicKey)), hexToBytes(String(b.signature)), (b.body ?? {}) as Record<string, any>)
    } catch (e) {
      throw bad((e as Error).message)
    }
  })

  app.get('/api/lottery', async () => node.lottery.status())

  app.post('/api/lottery/enter', async (req: FastifyRequest) => {
    const b = (req.body ?? {}) as Record<string, any>
    member(req, signer(b))
    try {
      return node.lottery.enter(hexToBytes(String(b.publicKey)), hexToBytes(String(b.ticket)))
    } catch (e) {
      throw bad((e as Error).message)
    }
  })

  app.get('/api/pos', async () => node.pos.status())

  app.post('/api/attest', async (req: FastifyRequest) => {
    const b = (req.body ?? {}) as Record<string, any>
    member(req, signer(b))
    try {
      return { attestations: node.pos.attest(String(b.blockHash), hexToBytes(String(b.publicKey)), hexToBytes(String(b.signature))) }
    } catch (e) {
      throw bad((e as Error).message)
    }
  })

  app.get('/api/difficulty', async () => ({
    mode: node.chain.tip.state.mode,
    activeMiners: node.difficulty.activeMiners().length,
    scale: node.difficulty.scale,
    miners: node.difficulty.table(),
  }))

  app.post('/api/join', async (req: FastifyRequest<{ Body: { code?: string; name?: string } }>) =>
    ({ token: node.join(String(req.body?.code ?? ''), req.body?.name ? String(req.body.name) : undefined) }))
  /** Username and password from the instructor's email, plus the wallet address this browser holds. */
  app.post('/api/login', async (req: FastifyRequest) => {
    const b = (req.body ?? {}) as Record<string, any>
    const user = String(b.username ?? '').trim().toLowerCase().slice(0, 64)
    const lock = `loginfail:${req.ip}:${user}`
    // Counted before checking, so guesses sent in parallel can't slip past the limit.
    if (!limiter.allow(lock, 10, 300_000)) throw limited('too many wrong passwords, try again in 5 minutes', 429)
    const r = await node.students.login(user, String(b.password ?? ''), requireAddress(b.address))
    limiter.clear(lock)
    return r
  })
  app.post('/api/password', async (req: FastifyRequest) => {
    await node.students.changePassword(String(req.headers['x-session'] ?? ''), String(((req.body ?? {}) as Record<string, any>).password ?? ''))
    return { ok: true }
  })
  /** Is this browser still signed in? */
  app.get('/api/session', async (req) => {
    const s = node.students.byToken(String(req.headers['x-session'] ?? ''))
    if (!s) throw limited('sign in first', 401)
    return { username: s.username, name: s.name, address: s.address }
  })
  app.get('/api/names', async () => ({
    ...Object.fromEntries(node.txgen.bots().map((b, i) => [b.address, `Bot ${i + 1}`])),
    ...node.store.names(),
  }))

  app.post('/api/faucet', async (req: FastifyRequest<{ Body: { token?: string; address?: string } }>) => {
    const txid = node.claimFaucet(String(req.body?.token ?? ''), requireAddress(req.body?.address))
    return { txid, amount: formatISFCR(PARAMS.FAUCET_AMOUNT) }
  })

  // ---- admin (instructor) ----
  const admin = async (req: FastifyRequest, reply: FastifyReply) => {
    const lock = `adminfail:${req.ip}`
    if (limiter.blocked(lock, 10)) return reply.code(429).send({ error: 'too many failed admin attempts, try again in 5 minutes' })
    const given = Buffer.from(String(req.headers.authorization ?? ''))
    const want = Buffer.from(`Bearer ${node.config.adminToken}`)
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      limiter.allow(lock, 10, 300_000)
      return reply.code(401).send({ error: 'admin token required' })
    }
  }

  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, any>

  app.post('/api/admin/joincodes', { preHandler: admin }, async (req: FastifyRequest) =>
    ({ codes: node.createJoinCodes(int(body(req).count, 10, 1, 500)) }))
  app.post('/api/admin/roster', { preHandler: admin }, async (req: FastifyRequest) => {
    const ids = body(req).ids
    const list = Array.isArray(ids) ? ids : String(ids ?? '').split(/[\s,;]+/)
    return node.importRoster(list)
  })
  app.get('/api/admin/joincodes', { preHandler: admin }, async () => node.store.listJoinCodes())

  // Student accounts
  const users = (req: FastifyRequest) => (Array.isArray(body(req).usernames) ? body(req).usernames : []).map(String).slice(0, 1000) as string[]
  app.get('/api/admin/students', { preHandler: admin }, async () =>
    ({ students: node.students.list(), mailReady: node.students.mailReady, sending: node.students.busy, simple: node.students.simple, url: node.config.publicUrl ?? null }))
  app.post('/api/admin/students', { preHandler: admin }, async (req) => node.students.add(String(body(req).text ?? '')))
  app.post('/api/admin/students/email', { preHandler: admin }, async (req) => ({ sending: node.students.startSending(users(req)) }))
  app.post('/api/admin/students/passwords', { preHandler: admin }, async (req) => ({ logins: await node.students.passwords(users(req)) }))
  app.post('/api/admin/students/reset-wallet', { preHandler: admin }, async (req) => { users(req).forEach((u) => node.students.resetWallet(u)); return { ok: true } })
  app.post('/api/admin/students/remove', { preHandler: admin }, async (req) => { users(req).forEach((u) => node.students.remove(u)); return { ok: true } })

  app.post('/api/admin/dishonest', { preHandler: admin }, async (req) => { node.setDishonest(!!body(req).on); return { on: node.dishonest } })

  app.post('/api/admin/consensus', { preHandler: admin }, async (req: FastifyRequest) =>
    ({ txid: node.proposeConsensus(Number(body(req).mode), Number(body(req).activateIn ?? 5)) }))

  app.post('/api/admin/bots', { preHandler: admin }, async (req: FastifyRequest) => {
    const { on, hashrate } = body(req)
    if (hashrate !== undefined && !(Number(hashrate) >= 0)) throw bad('hashrate must be a number')
    node.setBots({ on: on === undefined ? undefined : !!on, hashrate: hashrate === undefined ? undefined : Number(hashrate) })
    return { on: node.txgen.running, hashrate: node.botMiner.hashrate }
  })

  app.post('/api/admin/reset', { preHandler: admin }, async () => ({ genesis: genesisToJSON(node.reset()) }))

  /** The rotating Proof of Presence code, for the projector only. */
  app.get('/api/admin/presence', { preHandler: admin }, async () => ({ code: node.rounds.presenceCode() }))

  /** Replace the quiz bank: [{ text, choices: [..], answer: index }]. Empty list restores the default. */
  app.post('/api/admin/questions', { preHandler: admin }, async (req: FastifyRequest) => {
    const qs = ((req.body ?? {}) as Record<string, any>).questions
    if (!Array.isArray(qs)) throw bad('questions must be a list')
    for (const q of qs) {
      if (typeof q?.text !== 'string' || !Array.isArray(q.choices) || q.choices.length < 2 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) {
        throw bad('each question needs text, at least two choices and the index of the right one')
      }
    }
    node.rounds.setQuestions(qs)
    return { questions: qs.length }
  })

  /** Lets the admin page check a token before showing controls. */
  app.get('/api/admin/status', { preHandler: admin }, async () => ({
    bots: { on: node.txgen.running, count: node.txgen.bots().length, hashrate: node.botMiner.hashrate, mining: node.botMiner.mining },
    openJoin: node.config.openJoin,
    login: node.config.login,
    /** For the instructor's check before class. */
    testKeys: node.testKeys,
    weakToken: node.config.adminToken.length < 12,
    simplePasswords: node.students.simple,
    students: node.students.list().length,
    dishonest: node.dishonest,
    joinCodes: node.store.listJoinCodes().length,
    sessions: node.store.listSessions().length,
  }))

  // ---- static web client ----
  const dist = node.config.webDist && resolve(node.config.webDist)
  if (dist && existsSync(dist)) {
    await app.register(fastifyStatic, {
      root: dist,
      preCompressed: true,
      cacheControl: false,
      // Built files have their contents in their names; everything else must be checked for a new version.
      setHeaders: (res, path) => { res.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache') },
    })
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api') ? reply.code(404).send({ error: 'not found' }) : reply.sendFile('index.html'))
  }

  return app
}
