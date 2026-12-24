import {
  type Address, type Block, type ChainState, ConsensusMode, TxType, bytesToHex, cappedReward, formatISFCR, hashMeetsTarget, headerHash,
  isCoinbase, txSender, verifyTxSignature,
} from '@isfcr/core'

export interface FalseBlock {
  hash: string
  height: number
  prevHash: string
  timestamp: number
  mode: number
  proposer: Address
  txCount: number
  coinbase: string
  reasons: string[]
}

/** Everything wrong with a refused block, in plain words. `error` is the first rule it broke. */
export function whyFalse(block: Block, parent: ChainState, error: string, name: (a: Address) => string): string[] {
  const h = block.header
  const out: string[] = []
  const cb = block.txs[0]
  if (cb && isCoinbase(cb)) {
    const fees = block.txs.slice(1).reduce((s, t) => (isCoinbase(t) ? s : s + t.fee), 0n)
    const allowed = cappedReward(parent, h.height) + fees
    if (cb.amount > allowed) out.push(`It pays its maker ${formatISFCR(cb.amount)} ISFCR. The rules allow ${formatISFCR(allowed)}.`)
  }
  for (const tx of block.txs.slice(1)) {
    if (isCoinbase(tx) || verifyTxSignature(tx)) continue
    const from = name(txSender(tx))
    out.push(tx.body.type === TxType.Transfer
      ? `It moves ${formatISFCR(tx.body.amount)} ISFCR out of ${from}'s wallet without ${from}'s signature.`
      : `It holds a transaction from ${from} that ${from} never signed.`)
  }
  const pow = h.mode === ConsensusMode.GlobalPoW || h.mode === ConsensusMode.DynamicPoW
  if (pow && !hashMeetsTarget(headerHash(h), h.target)) out.push('The work was never done: its hash does not have enough zeros.')
  return out.length ? out : [`It broke a rule: ${error}.`]
}

export const summarize = (block: Block, reasons: string[]): FalseBlock => {
  const h = block.header
  const cb = block.txs[0]
  return {
    hash: bytesToHex(headerHash(h)), height: h.height, prevHash: bytesToHex(h.prevHash), timestamp: h.timestamp, mode: h.mode,
    proposer: h.proposer, txCount: Math.max(0, block.txs.length - 1), coinbase: cb && isCoinbase(cb) ? cb.amount.toString() : '0', reasons,
  }
}
