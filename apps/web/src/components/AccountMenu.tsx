import React, { useEffect, useState } from 'react'
import { api } from '../api'
import { initials, modeName } from '../format'
import { useLive } from '../live'
import { miner } from '../miner'
import { notify, useNotify } from '../notify'
import { prefs, usePrefs } from '../prefs'
import { useProgress } from '../progress'
import { tips } from './Tip'
import { wallet, useWallet } from '../wallet'

/** Badges are earned from what this browser has actually done. */
function useBadges() {
  const p = useProgress()
  const { key } = useWallet()
  const live = useLive()
  const [blocks, setBlocks] = useState(0)
  const [sent, setSent] = useState(0)
  useEffect(() => {
    if (!key) return
    api.leaderboard().then((r) => setBlocks(r.find((x) => x.address === key.address)?.blocks ?? 0)).catch(() => {})
    api.account(key.address).then((a) => setSent(a.nonce)).catch(() => {})
  }, [key?.address, live.tipVersion])
  const wins = Object.values(p.wins).reduce((a, b) => a + b, 0)
  return [
    { id: 'first-send', title: 'First send', got: sent > 0, how: 'Send coins to a classmate' },
    { id: 'first-block', title: 'Block maker', got: blocks > 0, how: 'Make a block in any mode' },
    { id: 'ten-blocks', title: 'Ten blocks', got: blocks >= 10, how: 'Make 10 blocks' },
    { id: 'explorer', title: 'Rule tourist', got: p.tried.length >= 3, how: 'Take part in 3 consensus modes' },
    { id: 'scholar', title: 'Scholar', got: p.passed.length >= 3, how: 'Pass 3 lesson checks' },
    { id: 'all-rounder', title: 'All-rounder', got: Object.keys(p.wins).length >= 3, how: 'Win blocks in 3 different modes' },
    { id: 'veteran', title: 'Veteran', got: wins >= 25, how: 'Win 25 blocks' },
  ]
}

export function AccountButton() {
  const { name } = useWallet()
  return (
    <button className="avatar avatar-btn" aria-label="Account" onClick={() => notify.openAccount()}>
      {initials(name ?? '?')}
    </button>
  )
}

/** A password only the student knows. The first one comes from the instructor and is easy to guess. */
function ChangePassword() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    try {
      await api.changePassword(password)
      setPassword(''); setOpen(false); setMsg('Password changed. Use the new one next time you sign in.')
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <>
      <button onClick={() => { setOpen(!open); setMsg(''); setErr('') }} aria-expanded={open}>Change password</button>
      {open && (
        <form className="stack" onSubmit={save}>
          <label className="field"><span>New password, at least 8 characters</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} autoFocus />
          </label>
          <button className="primary" disabled={password.length < 8}>Save password</button>
        </form>
      )}
      {err && <div className="error" role="alert">{err}</div>}
      {msg && <p className="hint" role="status">{msg}</p>}
    </>
  )
}

export function AccountMenu() {
  const { account } = useNotify()
  const { key, name } = useWallet()
  const p = useProgress()
  const pr = usePrefs()
  const badges = useBadges()
  const live = useLive()
  const [copied, setCopied] = useState(false)
  if (!account || !key) return null
  const close = () => notify.closeAccount()
  const got = badges.filter((b) => b.got).length
  const signOut = () => {
    if (live.info?.login === 'accounts') {
      // The key stays here, so the same login gets the same wallet back.
      if (!confirm('Sign out? Your wallet stays in this browser, so sign in here again to get it back.')) return
      miner.stop(); wallet.setName(null); wallet.setToken(null); close()
      return
    }
    if (!confirm('Sign out and forget this key on this device? Back up your key first (Wallet → Key backup) if you want these coins later.')) return
    wallet.forget(); wallet.setName(null); wallet.setToken(null); close()
  }
  return (
    <div className="sheet-backdrop" onClick={close}>
      <section className="sheet account" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Account">
        <div className="sheet-grip" />
        <div className="row">
          <div className="avatar big">{initials(name ?? '?')}</div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0 }}>{name}</h2>
            <button className="linkish mono" onClick={() => navigator.clipboard?.writeText(key.address).then(() => setCopied(true)).catch(() => {})}>
              {copied ? 'Address copied' : `${key.address.slice(0, 14)}…${key.address.slice(-4)}`}
            </button>
          </div>
        </div>

        <h3>Badges <span className="muted">{got}/{badges.length}</span></h3>
        <div className="badges">
          {badges.map((b) => (
            <div key={b.id} className={`badge ${b.got ? 'got' : ''}`} title={b.how}>
              <span className="badge-mark">{b.got ? '✓' : ''}</span>
              <b>{b.title}</b>
              <span className="hint">{b.how}</span>
            </div>
          ))}
        </div>

        <h3>Modes you've tried</h3>
        <div className="pills">
          {p.tried.length ? p.tried.map((m) => <span key={m} className="pill">{modeName(m)}{p.wins[m] ? ` · ${p.wins[m]} won` : ''}</span>) : <span className="hint">None yet. Start mining on the Mine tab.</span>}
        </div>

        <h3>Settings</h3>
        <label className="toggle-row">
          <span><b>Calm mode</b><br /><span className="hint">Turns off celebrations and moving animations</span></span>
          <input type="checkbox" className="toggle-sw" checked={pr.calm} onChange={(e) => prefs.set({ calm: e.target.checked })} />
        </label>
        <label className="toggle-row">
          <span><b>Getting-started list</b><br /><span className="hint">Show the checklist on the Mine tab</span></span>
          <input type="checkbox" className="toggle-sw" checked={!pr.checklistHidden} onChange={(e) => prefs.set({ checklistHidden: !e.target.checked })} />
        </label>
        <div className="grid2">
          <button onClick={() => notify.openTutorial()}>Replay tutorial</button>
          <button onClick={() => { tips.showAll(); close() }}>Show tips again</button>
        </div>
        {live.info?.login === 'accounts' && <ChangePassword />}
        <a href="#/learn/inside" onClick={close}><button style={{ width: '100%' }}>How the app works inside</button></a>
        <button className="ghost bad" onClick={signOut}>Sign out</button>
      </section>
    </div>
  )
}
