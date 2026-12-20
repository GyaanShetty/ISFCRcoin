import { useEffect, useState } from 'react'
import { api } from '../api'
import { useLive } from '../live'
import { prefs, usePrefs } from '../prefs'
import { useProgress } from '../progress'
import { useWallet } from '../wallet'

/** Getting-started list on the Mine tab. Each item ticks itself off from real activity. */
export function Checklist() {
  const { key } = useWallet()
  const live = useLive()
  const p = useProgress()
  const pr = usePrefs()
  const [acct, setAcct] = useState<{ balance: string; nonce: number; stake: string } | null>(null)
  const [blocks, setBlocks] = useState(0)
  useEffect(() => {
    if (!key) return
    api.account(key.address).then(setAcct).catch(() => {})
    api.leaderboard().then((r) => setBlocks(r.find((x) => x.address === key.address)?.blocks ?? 0)).catch(() => {})
  }, [key?.address, live.tipVersion])
  if (pr.checklistHidden || !acct) return null

  const items = [
    { done: pr.tutorialDone, text: 'Watch the 1-minute tutorial', href: null as string | null },
    { done: BigInt(acct.balance) > 0n || acct.nonce > 0, text: 'Get your first coins', href: null },
    { done: blocks > 0, text: 'Make a block (press Start below)', href: null },
    { done: acct.nonce > 0, text: 'Send coins to a classmate', href: '#/wallet' },
    { done: p.passed.length > 0, text: 'Pass one lesson check', href: '#/learn/lessons' },
  ]
  const n = items.filter((i) => i.done).length
  if (n === items.length) return null
  return (
    <section className="card checklist">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Getting started</h3>
        <span className="muted">{n}/{items.length}</span>
      </div>
      <div className="check-bar"><span style={{ width: `${(n / items.length) * 100}%` }} /></div>
      <ul>
        {items.map((i) => (
          <li key={i.text} className={i.done ? 'done' : ''}>
            <span className="tick">{i.done ? '✓' : ''}</span>
            {i.href && !i.done ? <a href={i.href}>{i.text} ›</a> : i.text}
          </li>
        ))}
      </ul>
      <button className="ghost small" onClick={() => prefs.set({ checklistHidden: true })}>Hide</button>
    </section>
  )
}
