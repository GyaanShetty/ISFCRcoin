import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { ConsensusMode, circulatingSupply, getAccount } from '@isfcr/core'
import { buildApi } from '../src/api'
import { loadConfig } from '../src/config'
import { IsfcrNode } from '../src/node'
import { genesisToJSON } from '../src/store'

const cleanups: (() => void)[] = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })

function start(env: Record<string, string> = {}) {
  const node = new IsfcrNode(loadConfig({ DB_PATH: ':memory:', INITIAL_WORK: '2000', TXGEN_INTERVAL_MS: '20', BOT_HASHRATE: '40000', ...env }).config)
  node.start()
  cleanups.push(() => node.close())
  return node
}
const wait = (ok: () => boolean) => vi.waitFor(() => { if (!ok()) throw new Error('not yet') }, { timeout: 15_000, interval: 25 })

it('with nobody connected, bots mine real blocks full of their own transactions', async () => {
  const node = start()
  await wait(() => node.chain.height >= 5 && node.mempool.size > 0)
  const bots = node.txgen.bots().map((b) => b.address)
  const blocks = node.chain.range(1, node.chain.height)
  expect(blocks.every((n) => bots.includes(n.block.header.proposer))).toBe(true)
  expect(blocks.some((n) => n.block.txs.length > 1)).toBe(true)
  // Rich bots, but no votes among them.
  expect(bots.some((b) => getAccount(node.chain.tip.state, b).balance > 0n)).toBe(true)
  expect(circulatingSupply(node.chain.tip.state)).toBe(0n)
}, 20_000)

it('bots keep mining after a switch to Dynamic PoW, at difficulties that add up to a block every 15 s', async () => {
  const node = start()
  await wait(() => node.chain.height >= 1)
  node.proposeConsensus(ConsensusMode.DynamicPoW, 3)
  await wait(() => node.nextMode() === ConsensusMode.DynamicPoW && node.botMiner.mining && node.difficulty.table().length === 8)
  const { scale } = node.difficulty
  const perSecond = node.difficulty.table().reduce((s, m) => s + m.hashrate / m.work, 0)
  expect(1 / perSecond / scale).toBeCloseTo(15, 0)
  node.difficulty.scale = 1 / 64 // easier, so the test needn't wait for a normal block
  node.botMiner.refresh()
  await wait(() => node.chain.tip.block.header.mode === ConsensusMode.DynamicPoW)
  expect(node.txgen.bots().map((b) => b.address)).toContain(node.chain.tip.block.header.proposer)
}, 20_000)

it('the instructor can slow bots down or stop them, and a restart remembers it', async () => {
  const dir = mkdtempSync(`${tmpdir()}/bots-`)
  const env = { DB_PATH: `${dir}/n.sqlite` }
  const node = start(env)
  const app = await buildApi(node)
  const post = (payload: object) => app.inject({ method: 'POST', url: '/api/admin/bots', payload, headers: { authorization: 'Bearer dev-admin' } })
  expect((await post({ hashrate: 0 })).json()).toEqual({ on: true, hashrate: 0 })
  expect(node.botMiner.mining).toBe(false)
  expect((await post({ on: false })).json().on).toBe(false)
  expect((await app.inject({ method: 'POST', url: '/api/admin/bots', payload: { on: true } })).statusCode).toBe(401)
  await app.close()
  node.close()
  cleanups.pop()
  const again = start(env)
  cleanups.unshift(() => rmSync(dir, { recursive: true }))
  expect([again.txgen.running, again.botMiner.hashrate]).toEqual([false, 0])
})

it('a chain from before the rule keeps every block and leaves bots out from the next one', async () => {
  const dir = mkdtempSync(`${tmpdir()}/bots-`)
  const env = { DB_PATH: `${dir}/n.sqlite` }
  const node = start(env)
  await wait(() => node.chain.height >= 3)
  node.setBots({ on: false })
  const { nonVoters: _, nonVotersFrom: __, ...old } = genesisToJSON(node.chain.genesis)
  node.store.setMeta('genesis', JSON.stringify(old))
  const { height, hash } = { height: node.chain.height, hash: node.chain.tip.hash }
  node.close()
  cleanups.pop()
  const again = start(env)
  cleanups.unshift(() => rmSync(dir, { recursive: true }))
  expect(again.chain.tip.hash).toBe(hash)
  expect(again.chain.genesis.nonVotersFrom).toBe(height + 1)
  expect(again.chain.genesis.nonVoters).toHaveLength(8)
}, 20_000)

it('bots never stand in Quiz-to-Vote or Peer Vouching, but fill in when nobody votes', async () => {
  for (const mode of [ConsensusMode.QtV, ConsensusMode.PoV]) {
    const node = start()
    await wait(() => node.chain.height >= 1)
    node.proposeConsensus(mode, 3)
    await wait(() => node.nextMode() === mode)
    const s = node.rounds.status() as any
    expect(Array.isArray(s.candidates) ? s.candidates : Object.keys(s.candidates)).toEqual([])
    // Jump past the voting time with no votes cast: a bot makes the block, not a voted winner.
    const before = node.chain.height
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
    try { (node.rounds as any).tick() } finally { vi.useRealTimers() }
    expect(node.chain.height).toBe(before + 1)
    expect(node.txgen.bots().map((x) => x.address)).toContain(node.chain.tip.block.header.proposer)
  }
}, 30_000)
