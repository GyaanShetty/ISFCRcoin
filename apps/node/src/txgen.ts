import { type KeyPair, TxType, UNIT, bytesToHex, getAccount, keyPairFromPrivate, sha256, signTx, utf8ToBytes } from '@isfcr/core'
import type { IsfcrNode } from './node'

const BOT_FUNDING = 50n * UNIT
/** Bots stake part of their coins so Proof of Stake always has validators. */
const BOT_STAKE = 20n * UNIT

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1))
}

/** Top a bot up when it runs this low, but leave the faucet enough for a whole class. */
const BOT_LOW = 5n * UNIT
const FAUCET_RESERVE = 50_000n * UNIT
const TOPUP_BLOCKS = 10

/** Bot keys depend on the faucet's secret, so nobody outside this node can work them out and spend their coins. */
export function botKeys(chainId: string, count: number, secret: Uint8Array): KeyPair[] {
  return Array.from({ length: count }, (_, i) => keyPairFromPrivate(sha256(utf8ToBytes(`txgen:${bytesToHex(secret)}:${chainId}:${i}`))))
}

/** How bot keys were made at first: from the public chain id alone. Only for chains that already use them. */
export function oldBotKeys(chainId: string, count: number): KeyPair[] {
  return Array.from({ length: count }, (_, i) => keyPairFromPrivate(sha256(utf8ToBytes(`txgen:${chainId}:${i}`))))
}

/**
 * Bot wallets that keep the mempool busier than one block can hold, with a
 * spread of fees, so fee-priority selection is visible to students.
 */
export class TxGenerator {
  private timer: NodeJS.Timeout | null = null
  private funded = new Map<string, number>() // `${chainId}:${address}` → height of the last top-up
  private cache: { chainId: string; keys: KeyPair[] } | null = null
  private staked = new Set<string>()

  constructor(private node: IsfcrNode, private botCount: number, private intervalMs: number) {}

  get running(): boolean {
    return this.timer !== null
  }

  /** Only wallets the chain knows as bots, so none of them can ever count in a vote. */
  bots(): KeyPair[] {
    const g = this.node.chain.genesis
    if (this.cache?.chainId !== g.chainId) this.cache = { chainId: g.chainId, keys: [...botKeys(g.chainId, this.botCount, this.node.config.faucet.privateKey), ...oldBotKeys(g.chainId, this.botCount)] }
    return this.cache.keys.filter((k) => g.nonVoters?.includes(k.address))
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private fundBots(bots: KeyPair[]): void {
    const state = this.node.chain.tip.state
    if (getAccount(state, state.genesis.faucetAddress).balance < FAUCET_RESERVE) return
    for (const bot of bots) {
      const key = `${state.genesis.chainId}:${bot.address}`
      const last = this.funded.get(key)
      if (getAccount(state, bot.address).balance >= BOT_LOW || (last !== undefined && state.height < last + TOPUP_BLOCKS)) continue
      try {
        this.node.faucetSend(bot.address, BOT_FUNDING)
        this.funded.set(key, state.height)
      } catch {
        // faucet busy or empty; retry next tick
      }
    }
  }

  private stakeBots(bots: KeyPair[]): void {
    const state = this.node.chain.tip.state
    for (const bot of bots) {
      const key = `${state.genesis.chainId}:${bot.address}`
      const acc = getAccount(state, bot.address)
      if (this.staked.has(key) || acc.stake > 0n || acc.balance < BOT_STAKE + UNIT) continue
      try {
        this.node.submitTx(signTx(
          { chainId: state.genesis.chainId, nonce: this.node.mempool.nextNonce(state, bot.address), fee: UNIT / 10n, body: { type: TxType.Stake, amount: BOT_STAKE } },
          bot.privateKey, bot.publicKey))
        this.staked.add(key)
      } catch {
        // retry next tick
      }
    }
  }

  tick(): void {
    const bots = this.bots()
    if (!bots.length) return
    this.fundBots(bots)
    this.stakeBots(bots)
    const state = this.node.chain.tip.state
    const from = bots[randInt(0, bots.length - 1)]
    let to = bots[randInt(0, bots.length - 1)]
    if (to.address === from.address) to = bots[(bots.indexOf(from) + 1) % bots.length]
    if (getAccount(state, from.address).balance < UNIT) return
    // Mostly cheap fees with a long tail of expensive ones: 0.1 to 2.0 ISFCR.
    const feeTenths = Math.min(20, 1 + Math.floor(-Math.log(1 - Math.random()) * 4))
    const tx = signTx(
      {
        chainId: state.genesis.chainId,
        nonce: this.node.mempool.nextNonce(state, from.address),
        fee: (BigInt(feeTenths) * UNIT) / 10n,
        body: { type: TxType.Transfer, to: to.address, amount: (BigInt(randInt(1, 30)) * UNIT) / 10n },
      },
      from.privateKey,
      from.publicKey,
    )
    try {
      this.node.submitTx(tx)
    } catch {
      // out of balance with pending txs, or per-sender cap reached; skip
    }
  }
}
