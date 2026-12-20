import { useEffect, useState } from 'react'
import { useLive } from '../live'
import { modeName } from '../format'

/**
 * "How the app works inside": the path a coin transfer and a mined block take
 * through the browser, the seed node and back, plus a step-through of forks.
 */
const LANES = ['Your browser', 'Seed node', 'Everyone'] as const

interface Step { lane: 0 | 1 | 2; title: string; what: string; code: string }

const TX_STEPS: Step[] = [
  { lane: 0, title: 'Sign', what: 'The wallet builds the transfer (to, amount, fee, nonce, chain id) and signs its exact bytes with your Ed25519 key. The key never leaves the browser.', code: 'packages/core/src/tx.ts → signTx()' },
  { lane: 0, title: 'Submit', what: 'The signed transaction is posted as JSON to the node.', code: 'POST /api/tx' },
  { lane: 1, title: 'Check', what: 'The node re-checks the signature, the nonce and that you can afford amount + fee, using the same core library the browser used.', code: 'apps/node/src/mempool.ts' },
  { lane: 1, title: 'Queue', what: 'Valid transactions wait in the mempool, highest fee first. They are saved to SQLite so a restart doesn\'t lose them.', code: 'apps/node/src/store.ts (node:sqlite)' },
  { lane: 2, title: 'Broadcast', what: 'The node pushes a "tx" message over WebSocket to every open app and relays it to peer seed nodes.', code: 'GET /ws · apps/node/src/gossip.ts' },
]

const BLOCK_STEPS: Step[] = [
  { lane: 0, title: 'Get a template', what: 'The miner asks for the parent block, the target and the transactions to include.', code: 'GET /api/template' },
  { lane: 0, title: 'Hash in a worker', what: 'A Web Worker tries nonces with SHA-256 so the page stays smooth. Phones and laptops run the same code.', code: 'apps/web/src/miner.worker.ts' },
  { lane: 1, title: 'Validate', what: 'The node checks the header: parent, height, the consensus mode expected at that height, the proof (hash, stake signature or VRF), and every transaction.', code: 'packages/core/src/consensus/*' },
  { lane: 1, title: 'Apply', what: 'applyBlock returns a new state (balances, stakes, votes). The block joins a tree; the heaviest branch is the main chain.', code: 'packages/core/src/state.ts · apps/node/src/chain.ts' },
  { lane: 2, title: 'Announce', what: 'A "tip" message goes to every app. Screens refresh, toasts explain what happened, the projector updates.', code: 'apps/web/src/live.ts' },
]

function Pipeline({ steps, label }: { steps: Step[]; label: string }) {
  const [i, setI] = useState(0)
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => setI((x) => (x + 1) % steps.length), 3200)
    return () => clearInterval(t)
  }, [auto, steps.length])
  const s = steps[i]
  return (
    <section className="card stack">
      <div className="row between"><h3 style={{ margin: 0 }}>{label}</h3><span className="muted">{i + 1}/{steps.length}</span></div>
      <div className="lanes">
        {LANES.map((l, li) => (
          <div key={l} className={`lane ${s.lane === li ? 'on' : ''}`}>
            <span className="lane-name">{l}</span>
            <div className="lane-track">
              {steps.map((st, j) => st.lane === li && (
                <button key={j} className={`lane-step ${j === i ? 'on' : j < i ? 'past' : ''}`} onClick={() => { setAuto(false); setI(j) }}>{st.title}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="inside-detail" key={i}>
        <b>{s.title}</b>
        <p style={{ margin: '4px 0 8px' }}>{s.what}</p>
        <code className="mono">{s.code}</code>
      </div>
      <div className="row">
        <button className="small" onClick={() => { setAuto(false); setI((i - 1 + steps.length) % steps.length) }}>Back</button>
        <button className="small" onClick={() => { setAuto(false); setI((i + 1) % steps.length) }}>Next</button>
        <button className="small ghost" onClick={() => setAuto(!auto)}>{auto ? 'Pause' : 'Play'}</button>
      </div>
    </section>
  )
}

const FORK_SCENES = [
  { title: 'One chain', text: 'Everyone agrees on blocks 1 to 4.', main: [1, 2, 3, 4], side: [] as number[], cut: null as number | null },
  { title: 'Two blocks at once', text: 'Two miners find block 5 at nearly the same moment. Half the class sees 5a first, half sees 5b. That is a temporary fork.', main: [1, 2, 3, 4, 5], side: [5], cut: null },
  { title: 'One side grows', text: 'Block 6 is built on 5a. That branch now has more total work, so every node switches to it.', main: [1, 2, 3, 4, 5, 6], side: [5], cut: null },
  { title: 'Reorg', text: '5b is dropped. Its transactions go back into the mempool and are usually included in the next block. Nothing is lost; it just waits.', main: [1, 2, 3, 4, 5, 6], side: [], cut: null },
  { title: 'Rules switch', text: 'The class votes for new rules at block 7. Blocks before 7 stay valid under the old rules; blocks from 7 on must follow the new ones.', main: [1, 2, 3, 4, 5, 6, 7, 8], side: [], cut: 7 },
  { title: 'Hard fork', text: 'A node started with OLD_RULES=1 ignores the vote. From block 7 it rejects every new-rule block and builds its own chain. The two can never agree again.', main: [1, 2, 3, 4, 5, 6, 7, 8], side: [7, 8], cut: 7 },
]

function Forks() {
  const [i, setI] = useState(0)
  const s = FORK_SCENES[i]
  return (
    <section className="card stack">
      <div className="row between"><h3 style={{ margin: 0 }}>Forks, reorgs and rule changes</h3><span className="muted">{i + 1}/{FORK_SCENES.length}</span></div>
      <div className="fork-stage">
        <div className="fork-row">
          {s.main.map((h, j) => <span key={j} className={`fblock ${s.cut !== null && h >= s.cut ? 'new' : ''}`}>{h === 5 && s.side.includes(5) ? '5a' : h}</span>)}
        </div>
        <div className="fork-row side">
          {s.main.map((h, j) => <span key={j} className={`fblock ${s.side.includes(h) ? (s.cut !== null ? 'old' : 'alt') : 'ghost'}`}>{s.side.includes(h) ? (h === 5 && s.cut === null ? '5b' : h) : ''}</span>)}
        </div>
      </div>
      <b>{s.title}</b>
      <p style={{ margin: 0 }}>{s.text}</p>
      <div className="row">
        <button className="small" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
        <button className="small primary" disabled={i === FORK_SCENES.length - 1} onClick={() => setI(i + 1)}>Next</button>
      </div>
    </section>
  )
}

export function Inside() {
  const live = useLive()
  const info = live.info
  return (
    <div className="stack">
      <section className="card stack">
        <p style={{ margin: 0 }}>Three parts share one protocol library, so a phone, the server and the Python CLI all compute the same hashes and signatures byte for byte.</p>
        <div className="grid3">
          <div className="tile orange"><span className="label">Frontend</span><span className="foot">React app in your browser: wallet, miner worker, live feed</span></div>
          <div className="tile blue"><span className="label">Seed node</span><span className="foot">Fastify + WebSocket + SQLite: checks, stores and relays</span></div>
          <div className="tile paper"><span className="label">Core</span><span className="foot">Blocks, transactions, state, consensus rules</span></div>
        </div>
        {info && <p className="hint" style={{ margin: 0 }}>Right now: block {info.height}, rules {modeName(info.mode)}, {live.connected ? 'live connection open' : 'reconnecting'}.</p>}
      </section>
      <Pipeline steps={TX_STEPS} label="A transfer, end to end" />
      <Pipeline steps={BLOCK_STEPS} label="A block, end to end" />
      <Forks />
    </div>
  )
}
