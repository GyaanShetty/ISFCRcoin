import { Worker } from 'node:worker_threads'
import { type Block, ConsensusMode, headerPrefixBytes } from '@isfcr/core'
import type { IsfcrNode } from './node'

const REFRESH_MS = 10_000 // fresh transactions, timestamp and Dynamic PoW ticket
/** Bots differ in speed, like real devices. Averages to 1 over eight bots. */
const SPEEDS = [1.7, 1.4, 1.2, 1, 0.9, 0.7, 0.6, 0.5]
export const MAX_BOT_HASHRATE = 1_000_000

const hex64 = (n: bigint) => n.toString(16).padStart(64, '0')

/**
 * Real mining by the bot wallets, at a fixed total speed, so the chain has a hashrate and
 * keeps moving before (and while) students mine. Only runs in the two Proof of Work modes;
 * in the others the bots take part through the stake, lottery and round services.
 */
export class BotMiner {
  private worker: Worker | null = null
  private timer: NodeJS.Timeout | null = null
  private round = 0
  private blocks = new Map<string, Block>()
  private queued = false

  constructor(private node: IsfcrNode, public hashrate: number) {}

  get mining(): boolean { return this.blocks.size > 0 }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.refresh(), REFRESH_MS)
    this.refresh()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.blocks.clear()
    this.node.difficulty.setKnown(new Map())
    void this.worker?.terminate()
    this.worker = null
  }

  setHashrate(rate: number): void {
    this.hashrate = Math.min(MAX_BOT_HASHRATE, Math.max(0, Math.round(rate) || 0))
    if (this.timer) this.refresh()
  }

  onTip(): void {
    if (!this.timer || this.queued) return
    this.queued = true
    setImmediate(() => { this.queued = false; if (this.timer) this.refresh() })
  }

  /** Hands every bot a new block to work on, on top of the current tip. */
  refresh(): void {
    this.blocks.clear()
    this.round++
    const mode = this.node.nextMode()
    const bots = this.node.txgen.running && this.hashrate > 0 && (mode === ConsensusMode.GlobalPoW || mode === ConsensusMode.DynamicPoW) ? this.node.txgen.bots() : []
    if (!bots.length && !this.worker) return
    const total = bots.reduce((s, _, i) => s + SPEEDS[i % SPEEDS.length], 0)
    const rate = (i: number) => (this.hashrate * SPEEDS[i % SPEEDS.length]) / total
    this.node.difficulty.setKnown(new Map(bots.map((b, i) => [b.address, rate(i)])))
    const jobs = bots.map((b, i) => {
      const { block } = this.node.template(b.address)
      this.blocks.set(b.address, block)
      const prefix = headerPrefixBytes(block.header)
      const buf = new Uint8Array(prefix.length + 8)
      buf.set(prefix)
      return {
        bot: b.address, prefix: buf, target: hex64(block.header.target),
        rate: rate(i),
      }
    })
    this.thread().postMessage({ round: this.round, jobs })
  }

  private thread(): Worker {
    if (this.worker) return this.worker
    const w = new Worker(new URL('./botworker.mjs', import.meta.url), { execArgv: [] })
    w.unref()
    w.on('message', (m) => this.onResult(m))
    w.on('error', (e) => {
      console.warn(`[bots] mining thread stopped: ${e.message}`)
      if (this.worker === w) this.worker = null // the next refresh starts another
    })
    return (this.worker = w)
  }

  private onResult(m: { round: number; bot: string; found: bigint }): void {
    const block = m.round === this.round ? this.blocks.get(m.bot) : undefined
    if (!block) return
    try {
      block.header.nonce = m.found
      this.node.submitBlock(block)
    } catch (e) {
      console.warn(`[bots] ${(e as Error).message}`)
    }
    // A found block normally moves the tip, which hands out new work; this covers one that didn't.
    this.onTip()
  }
}
