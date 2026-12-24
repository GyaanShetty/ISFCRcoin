import { useState } from 'react'
import { ConsensusMode } from '@isfcr/core'
import { TRICKS, type Trick, uploadFalse } from '../falseblock'
import { useLive } from '../live'
import { miner, useMiner } from '../miner'
import { useWallet } from '../wallet'

/** Shown only while the instructor allows it: try to cheat, and see what the network does about it. */
export function DishonestPanel() {
  const live = useLive()
  const m = useMiner()
  const { key } = useWallet()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ refused: boolean; reasons: string[] } | null>(null)
  const [err, setErr] = useState('')
  if (!live.info?.dishonest || !key) return null
  const pow = live.info.nextMode === ConsensusMode.GlobalPoW || live.info.nextMode === ConsensusMode.DynamicPoW

  const upload = async (t: Trick) => {
    setBusy(true); setErr(''); setResult(null)
    try { setResult(await uploadFalse(t, key.address)) } catch (e) { setErr((e as Error).message) }
    // A short pause keeps the map readable when many people try at once.
    setTimeout(() => setBusy(false), 2000)
  }

  return (
    <section className="card stack cheat">
      <div className="row between">
        <h3>Dishonest miner</h3>
        <button className="small" aria-expanded={open || !!m.own} onClick={() => setOpen(!open)} disabled={!!m.own}>{open || m.own ? 'Close' : 'Try to cheat'}</button>
      </div>
      {!open && !m.own && <p className="hint">Break the rules on purpose and see if the class falls for it. Your name shows on the projector.</p>}
      {(open || m.own) && (
        <>
          <b>Upload a false block</b>
          <div className="cheat-tricks">
            {TRICKS.map((t) => (
              <button key={t.id} disabled={busy} onClick={() => upload(t.id)}><b>{t.title}</b><span>{t.say}</span></button>
            ))}
          </div>
          {result && (
            <div className="banner warn" aria-live="polite">
              <b>{result.refused ? 'Refused. You earned nothing.' : 'Accepted. By sheer luck it was a valid block.'}</b>
              {result.reasons.map((r) => <div key={r}>{r}</div>)}
            </div>
          )}
          {err && <p className="error">{err}</p>}

          <b>Build your own chain</b>
          {m.own ? (
            <>
              <p className="hint">
                Your chain left the main one after block {m.own.from}. It has {m.own.length} {m.own.length === 1 ? 'block' : 'blocks'}; the main chain added {Math.max(0, live.info.height - m.own.from)} in that time.
                {m.mining ? ' Get ahead and everyone switches to yours.' : ' Mining is paused, so you are falling behind.'}
              </p>
              <button onClick={miner.leaveOwn}>Give up and rejoin the class</button>
            </>
          ) : pow ? (
            <>
              <p className="hint">Go back 2 blocks and mine a different history. These blocks are valid, so nobody refuses them, but they only count if your chain becomes the heavier one. You need more hashing power than everyone else together.</p>
              <button onClick={() => miner.startOwn()} disabled={live.info.height < 2}>Start my own chain</button>
            </>
          ) : <p className="hint">This one needs mining. It opens when the class is in GlobalPoW or DynamicPoW.</p>}
        </>
      )}
    </section>
  )
}
