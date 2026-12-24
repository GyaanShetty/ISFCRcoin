import { type Block, type SignedTx, TxType, UNIT, blockFromJSON, blockToJSON, computeMerkleRoot, isCoinbase, txFromJSON, txSender } from '@isfcr/core'
import { ApiError, api } from './api'

export type Trick = 'reward' | 'steal' | 'nowork'

export const TRICKS: { id: Trick; title: string; say: string }[] = [
  { id: 'reward', title: 'Pay myself 1,000', say: 'A block that gives its maker far more than the reward.' },
  { id: 'steal', title: "Take someone's coins", say: 'A payment to you with a made-up signature.' },
  { id: 'nowork', title: 'Skip the work', say: 'A normal block with a random number instead of a winning one.' },
]

/** Someone else's public key, from a payment they made. Public keys are public; signatures can't be copied. */
async function victim(me: string): Promise<SignedTx> {
  const pick = (txs: SignedTx[]) => txs.find((t) => txSender(t) !== me)
  const waiting = pick((await api.mempool(50)).txs.map((e) => txFromJSON(e.tx) as SignedTx))
  if (waiting) return waiting
  for (const b of (await api.chain(20)).reverse()) {
    if (!b.txCount) continue
    const hit = pick(blockFromJSON(await api.block(b.hash)).txs.filter((t): t is SignedTx => !isCoinbase(t)))
    if (hit) return hit
  }
  throw new Error('Nobody has sent a payment yet, so there is no one to copy. Try again after a block or two.')
}

/** Builds a block that breaks one rule and uploads it. The node should refuse it; returns its reasons. */
export async function uploadFalse(trick: Trick, me: string): Promise<{ refused: boolean; reasons: string[] }> {
  const t = await api.template(me)
  const block: Block = blockFromJSON(t.block)
  const h = block.header
  if (trick === 'reward') block.txs[0] = { type: TxType.Coinbase, height: h.height, to: me, amount: 1000n * UNIT }
  if (trick === 'steal') {
    const from = await victim(me)
    const fake: SignedTx = { ...from, fee: UNIT / 10n, body: { type: TxType.Transfer, to: me, amount: 50n * UNIT }, signature: crypto.getRandomValues(new Uint8Array(64)) }
    // The reward is honest here, so the theft is the only rule it breaks besides the missing work.
    block.txs = [{ type: TxType.Coinbase, height: h.height, to: me, amount: BigInt(t.reward) + fake.fee }, fake]
  }
  h.merkleRoot = computeMerkleRoot(block.txs)
  h.nonce = BigInt(Math.floor(Math.random() * 2 ** 48))
  try {
    await api.submitBlock(blockToJSON(block))
    return { refused: false, reasons: [] }
  } catch (e) {
    const reasons = e instanceof ApiError ? (e.body.reasons as string[] | undefined) : undefined
    if (!reasons) throw e
    return { refused: true, reasons }
  }
}
