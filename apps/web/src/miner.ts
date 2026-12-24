import { useSyncExternalStore } from 'react'
import { ConsensusMode } from '@isfcr/core'
import { ApiError, api } from './api'
import { getLive, subscribeLive } from './live'
import type { MinerOut } from './miner.worker'
import { getWallet, subscribeWallet } from './wallet'
import './lottery' // follows the chain so lottery tickets are entered on any tab
import './validator'
import './round'
import { notify } from './notify'
import { progress } from './progress'

/**
 * Mining lives outside React so it keeps running while students switch tabs.
 * It follows the live feed: a new tip means a fresh template (and a restart
 * if mining); mempool changes refresh the template only while idle.
 */
export interface FoundBlock { height: number; status: string; at: number }
export type Picking = 'auto' | 'manual'

interface MinerState {
  mining: boolean
  rate: number
  tries: number
  nonce: string
  hash: string
  found: FoundBlock[]
  template: { block: any; reward: string; fees: string } | null
  picking: Picking
  picked: Set<string>
  hidden: boolean
  error: string
  /** Dynamic PoW: hashrate the host credits us with, from accepted shares. */
  creditedRate: number
  /** Set while building a competing chain: where it left the main one, its newest block, its length. */
  own: { from: number; tip: string; length: number } | null
}

let state: MinerState = {
  mining: false, rate: 0, tries: 0, nonce: '', hash: '', found: [], template: null,
  picking: 'auto', picked: new Set(), hidden: typeof document !== 'undefined' && document.hidden, error: '', creditedRate: 0, own: null,
}
const listeners = new Set<() => void>()
const set = (p: Partial<MinerState>) => {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}

let worker: Worker | null = null
let wakeLock: any = null

// Shares are only valid for the header they were mined on, so they're buffered per header.
let shareBuf: { header: any; nonces: string[] } | null = null

async function flushShares() {
  const buf = shareBuf
  if (!buf || buf.nonces.length === 0) return
  shareBuf = { header: buf.header, nonces: [] }
  try {
    const r = await api.submitShares(buf.header, buf.nonces)
    set({ creditedRate: r.hashrate })
  } catch {
    // stale tip or mode changed; shares are simply dropped
  }
}
setInterval(flushShares, 3000)

// Dynamic PoW tickets are sized from our hashrate at the time they were issued; refresh
// them while mining so a phone that slows down (or a laptop that wakes up) gets a fair target.
setInterval(() => {
  if (state.mining && state.template?.block.header.mode === ConsensusMode.DynamicPoW) refreshTemplate()
}, 20_000)

function post(block: any) {
  if (!worker) {
    worker = new Worker(new URL('./miner.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<MinerOut>) => onWorker(e.data)
  }
  flushShares()
  const dynamic = block.header.mode === ConsensusMode.DynamicPoW
  shareBuf = dynamic ? { header: block.header, nonces: [] } : null
  set({ tries: 0, hash: '', nonce: '' })
  worker.postMessage({
    type: 'start', block, startNonce: BigInt(Math.floor(Math.random() * 2 ** 48)).toString(),
    shareTarget: dynamic ? getLive().info?.params.shareTarget : undefined,
  })
}

async function onWorker(m: MinerOut) {
  if (shareBuf && m.shares.length) shareBuf.nonces.push(...m.shares)
  if (m.type === 'progress') return set({ rate: m.rate, tries: m.tries, nonce: m.nonce, hash: m.hash })
  const t = state.template
  if (!t) return
  const block = { ...t.block, header: { ...t.block.header, nonce: m.nonce } }
  let status: string
  let sent: { hash: string; main?: boolean } | null = null
  try {
    const r = await api.submitBlock(block)
    status = r.status
    if (status === 'added') {
      sent = r
      if (r.main === false) status = state.own ? 'on your chain' : 'came second'
    }
  } catch (e) {
    status = (e as Error).message
  }
  set({ found: [{ height: block.header.height, status, at: Date.now() }, ...state.found].slice(0, 20) })
  if (state.own && sent && block.header.prevHash === state.own.tip) {
    if (sent.main) {
      notify.toast({ title: 'Your chain took over', body: `It became the heavier one, so everyone switched to it. ${(getLive().info?.height ?? 0) - state.own.from} blocks of history are now yours.`, tone: 'win' })
      set({ own: null })
    } else set({ own: { ...state.own, tip: sent.hash, length: state.own.length + 1 } })
    return refreshTemplate()
  }
  // If the tip didn't move (our block lost a race), keep grinding the same template.
  const current = state.template
  if (state.mining && current && current.block.header.prevHash === block.header.prevHash) post(current.block)
}

async function refreshTemplate() {
  const key = getWallet().key
  if (!key) return
  const own = state.own
  // A competing chain ignores the main tip: keep grinding the block we are already on.
  if (own && state.mining && state.template?.block.header.prevHash === own.tip) return
  try {
    const t = await api.template(key.address, state.picking === 'manual' ? [...state.picked] : undefined, own?.tip)
    if (state.own?.tip !== own?.tip) return // superseded while loading
    set({ template: t, error: '' })
    const pow = t.block.header.mode === ConsensusMode.GlobalPoW || t.block.header.mode === ConsensusMode.DynamicPoW
    // The class switched to a mode without hashing: stop instead of grinding a useless nonce.
    if (state.mining && !pow) miner.stop()
    else if (state.mining) post(t.block)
  } catch (e) {
    set({ error: (e as Error).message })
    // The instructor switched it off, or a new session started: go back to the class chain.
    if (own && state.own === own && e instanceof ApiError && e.status === 400) {
      set({ own: null })
      refreshTemplate()
    }
  }
}

async function requestWakeLock() {
  try {
    wakeLock = await (navigator as any).wakeLock?.request('screen')
  } catch {
    // unsupported or not a secure context; the hidden-tab warning still helps
  }
}

let lastTip = ''
let lastMempool = -1
subscribeLive(() => {
  const live = getLive()
  const tip = live.info?.tip ?? ''
  if (tip !== lastTip) {
    lastTip = tip
    lastMempool = live.mempoolVersion
    refreshTemplate()
  } else if (live.mempoolVersion !== lastMempool) {
    lastMempool = live.mempoolVersion
    if (!state.mining) refreshTemplate()
  }
})
let lastAddr = ''
subscribeWallet(() => {
  const addr = getWallet().key?.address ?? ''
  if (addr !== lastAddr) {
    lastAddr = addr
    refreshTemplate()
  }
})

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    set({ hidden: document.hidden })
    if (!document.hidden && state.mining) requestWakeLock()
  })
}

export const miner = {
  start() {
    if (state.mining || !state.template) return
    set({ mining: true })
    const m = state.template.block.header.mode
    progress.tried(m)
    requestWakeLock()
    post(state.template.block)
  },
  stop() {
    worker?.postMessage({ type: 'stop' })
    wakeLock?.release?.()
    set({ mining: false, rate: 0, tries: 0 })
  },
  toggle() {
    state.mining ? miner.stop() : miner.start()
  },
  /** Go back `back` blocks and mine a different history from there. */
  async startOwn(back = 2) {
    try {
      const base = (await api.chain(back + 1))[0]
      set({ own: { from: base.height, tip: base.hash, length: 0 } })
      await refreshTemplate()
      if (state.own && !state.mining) miner.start()
    } catch (e) {
      set({ error: (e as Error).message, own: null })
    }
  },
  leaveOwn() {
    set({ own: null })
    refreshTemplate()
  },
  setPicking(picking: Picking) {
    set({ picking })
    refreshTemplate()
  },
  togglePick(id: string) {
    const picked = new Set(state.picked)
    picked.has(id) ? picked.delete(id) : picked.add(id)
    set({ picked })
    refreshTemplate()
  },
  refresh: refreshTemplate,
}

export function useMiner(): MinerState {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
}
