import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TxType, UNIT, generateKeyPair, mineRange, signTx, txToJSON } from '@isfcr/core'
import { buildApi } from '../src/api'
import { devKeys, loadConfig } from '../src/config'
import { Peer } from '../src/gossip'
import { IsfcrNode } from '../src/node'
import { ensureSecrets } from '../src/secrets'
import { Store, backupFile } from '../src/store'
import { oldBotKeys } from '../src/txgen'

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => { while (cleanups.length) await cleanups.pop()!() })
const tmp = () => { const d = mkdtempSync(`${tmpdir()}/sec-`); cleanups.push(() => rmSync(d, { recursive: true, force: true })); return d }
const mode = (f: string) => (statSync(f).mode & 0o777).toString(8)

async function setup(env: Record<string, string> = {}) {
  const node = new IsfcrNode(loadConfig({ DB_PATH: ':memory:', TXGEN: '0', BOT_HASHRATE: '0', INITIAL_WORK: '16', ...env }).config)
  node.start()
  const app = await buildApi(node)
  cleanups.push(async () => { await app.close(); node.close() })
  const call = async (method: 'GET' | 'POST', url: string, payload?: unknown, session = '') => {
    const r = await app.inject({ method, url, payload: payload as any, headers: { 'x-session': session, authorization: `Bearer ${node.config.adminToken}` } })
    return { status: r.statusCode, body: r.json(), headers: r.headers }
  }
  return { node, app, call }
}

/** Mines one real block on `node`. */
function mine(node: IsfcrNode) {
  const { block } = node.template(generateKeyPair().address)
  for (let s = 0n; ; s += 1_000_000n) {
    const r = mineRange(block.header, s, 1_000_000)
    if (r) { block.header.nonce = r.nonce; return node.submitBlock(block) }
  }
}

describe('host keys', () => {
  it('are made once, kept private, and never the public test keys', () => {
    const dir = tmp()
    const a: NodeJS.ProcessEnv = {}, b: NodeJS.ProcessEnv = { ADMIN_TOKEN: 'chosen-by-hand' }
    const first = ensureSecrets(a, `${dir}/data/n.sqlite`)
    expect(first.created).toBe(true)
    expect(mode(first.file)).toBe('600')
    expect(a.ADMIN_TOKEN!.length).toBeGreaterThanOrEqual(12)
    expect(ensureSecrets(b, `${dir}/data/n.sqlite`).created).toBe(false)
    expect(b).toEqual({ ...a, ADMIN_TOKEN: 'chosen-by-hand' })
    expect(loadConfig(a).config.faucet.address).not.toBe(devKeys().faucet.address)
  })

  it('an older chain on test keys keeps working, says so, and a reset moves it to private keys', async () => {
    const DB_PATH = `${tmp()}/n.sqlite`
    const old = new IsfcrNode(loadConfig({ DB_PATH, TXGEN: '0', INITIAL_WORK: '16' }).config)
    old.start(); mine(old); old.close()
    const own: NodeJS.ProcessEnv = {}
    ensureSecrets(own, DB_PATH)
    const { node, call } = await setup({ ...(own as Record<string, string>), DB_PATH })
    expect(node.chain.height).toBe(1)
    expect((await call('GET', '/api/admin/status')).body.testKeys).toBe(true)
    expect(() => node.faucetSend(generateKeyPair().address, UNIT)).not.toThrow()
    await call('POST', '/api/admin/reset')
    expect((await call('GET', '/api/admin/status')).body.testKeys).toBe(false)
    expect(node.chain.genesis.faucetAddress).not.toBe(devKeys().faucet.address)
    expect(() => node.faucetSend(generateKeyPair().address, UNIT)).not.toThrow()
    expect(readdirSync(DB_PATH.replace('n.sqlite', 'backups'))).toHaveLength(1) // the old chain was copied first
    expect(mode(DB_PATH)).toBe('600')
  })

  it('bot keys cannot be worked out from the public chain id', async () => {
    const { node } = await setup()
    const guess = oldBotKeys(node.chain.genesis.chainId, 8).map((k) => k.address)
    expect(node.chain.genesis.nonVoters!.some((a) => guess.includes(a))).toBe(false)
    expect(node.txgen.bots()).toHaveLength(8)
  })
})

describe('accounts', () => {
  it('no student can sign in as the faucet, the instructor or a bot, even knowing the key', async () => {
    const { node, call } = await setup()
    await node.students.add('asha')
    const { faucet, instructor } = devKeys()
    for (const address of [faucet.address, instructor.address, node.txgen.bots()[0].address]) {
      expect((await call('POST', '/api/login', { username: 'asha', password: 'asha', address })).status).toBe(403)
    }
    const me = generateKeyPair()
    const { token } = (await call('POST', '/api/login', { username: 'asha', password: 'asha', address: me.address })).body
    const theft = signTx({ chainId: node.chain.genesis.chainId, nonce: 0, fee: UNIT, body: { type: TxType.Transfer, to: me.address, amount: 1000n * UNIT } }, faucet.privateKey, faucet.publicKey)
    expect((await call('POST', '/api/tx', txToJSON(theft), token)).status).toBe(403)
  })

  it('a student can choose their own password, and the instructor can undo a forgotten one', async () => {
    const { node, call } = await setup()
    await node.students.add('asha')
    const address = generateKeyPair().address
    const login = (password: string) => call('POST', '/api/login', { username: 'asha', password, address })
    const { token } = (await login('ASHA')).body
    expect((await call('POST', '/api/password', { password: 'My Secret 9' })).status).toBe(401)
    expect((await call('POST', '/api/password', { password: 'short' }, token)).status).toBe(400)
    expect((await call('POST', '/api/password', { password: 'My Secret 9' }, token)).status).toBe(200)
    expect((await call('GET', '/api/session', undefined, token)).status).toBe(200) // still signed in here
    expect((await login('asha')).status).toBe(401)
    expect((await login('my secret 9')).status).toBe(401)
    expect((await login('My Secret 9')).status).toBe(200)
    expect((await call('GET', '/api/admin/students')).body.students[0].ownPassword).toBe(true)
    await call('POST', '/api/admin/students/passwords', { usernames: ['asha'] })
    expect((await login('asha')).status).toBe(200)
    expect((await call('GET', '/api/admin/students')).body.students[0].ownPassword).toBe(false)
  })
})

describe('web', () => {
  it('sends a policy that blocks foreign scripts, and copes with odd numbers in queries', async () => {
    const { node, call } = await setup()
    mine(node)
    const csp = String((await call('GET', '/api/info')).headers['content-security-policy'])
    expect(csp).toContain("script-src 'self';")
    for (const q of ['chain?limit=abc', 'chain?limit=-5', 'chain?from=NaN&limit=1e99', 'tree?since=x', 'tree?since=-1', 'mempool?limit=-1']) {
      expect((await call('GET', `/api/${q}`)).status, q).toBe(200)
    }
    expect((await call('GET', '/api/chain?limit=-5')).body).toHaveLength(1)
  })
})

it('a backup taken while the node runs opens as a complete copy', async () => {
  const DB_PATH = `${tmp()}/n.sqlite`
  const { node } = await setup({ DB_PATH })
  mine(node); mine(node)
  const to = backupFile(DB_PATH)
  node.store.backup(to)
  expect(existsSync(to) && mode(to)).toBe('600')
  const copy = new Store(to)
  expect(copy.loadBlocks()).toHaveLength(2)
  copy.close()
})

it('a second node catches up even when the first drops requests', async () => {
  const main = await setup()
  for (let i = 0; i < 4; i++) mine(main.node)
  await main.app.listen({ port: 0, host: '127.0.0.1' })
  const upstream = `http://127.0.0.1:${(main.app.server.address() as any).port}`
  let failures = 2
  const flaky = createServer(async (req, res) => {
    if (req.url!.startsWith('/api/block') && failures-- > 0) return void res.destroy()
    const r = await fetch(upstream + req.url)
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text())
  })
  // The live feed goes straight through; only page requests are dropped.
  const net = await import('node:net')
  flaky.on('upgrade', (req, socket) => {
    const up = net.connect(Number(new URL(upstream).port), '127.0.0.1', () => {
      up.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
      up.pipe(socket); socket.pipe(up)
    })
    up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy())
  })
  await new Promise<void>((r) => flaky.listen(0, '127.0.0.1', r))
  const second = await setup({ FOLLOW_PEER: '1' })
  const peer = new Peer(second.node, `http://127.0.0.1:${(flaky.address() as any).port}`)
  cleanups.push(() => { peer.close(); flaky.closeAllConnections(); flaky.close() })
  peer.connect()
  await vi.waitFor(() => expect(second.node.chain.tip.hash).toBe(main.node.chain.tip.hash), { timeout: 15_000, interval: 50 })
  expect(failures).toBeLessThan(0)
}, 20_000)
