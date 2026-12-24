import { useState } from 'react'
import { hexToBytes, keyPairFromPrivate } from '@isfcr/core'
import { api } from '../api'
import { useLive } from '../live'
import { useWallet, wallet } from '../wallet'
import { Tip } from '../components/Tip'
import { Logo } from '../components/Logo'

export function Onboarding() {
  const live = useLive()
  if (!live.info) return <Shell><p className="muted">Connecting to the class…</p></Shell>
  return live.info.login === 'accounts' ? <SignIn /> : <JoinByName />
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="welcome stack">
      <div className="hero">
        <div className="hero-logo"><Logo size={88} animate /></div>
        <h1>ISFCRcoin</h1>
        <p>The class blockchain. Everyone in the room takes turns making the next block.</p>
      </div>
      {children}
    </div>
  )
}

/** Username and password from the instructor's email. The wallet key is made here and never sent. */
function SignIn() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [backup, setBackup] = useState('')
  const [elsewhere, setElsewhere] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function go(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const k = elsewhere && backup.trim() ? keyPairFromPrivate(hexToBytes(backup.trim())) : wallet.forUser(username)
      const r = await api.login(username, password, k.address)
      wallet.adopt(r.username, k)
      await api.faucet(r.token, k.address).catch((e) => { if (!/already claimed/.test(e.message)) throw e })
      wallet.setToken(r.token)
      wallet.setName(r.name)
    } catch (e) {
      const m = (e as Error).message
      if (/another device/.test(m)) setElsewhere(true)
      setErr(/another device/.test(m)
        ? 'Your password is right, but your wallet is in another browser. Go back to that one, paste your key backup below, or ask your instructor to reset your wallet.'
        : /another student/.test(m) ? 'This browser holds another student’s wallet. Use a different browser or device.' : m)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell>
      <Tip id="onboard-login">Your username and password are in the email from your instructor.</Tip>
      <form className="card stack" onSubmit={go}>
        <label className="field"><span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
        </label>
        <label className="field"><span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {elsewhere && (
          <label className="field"><span>Key backup (Wallet, then Key backup, on your other device)</span>
            <input className="mono" value={backup} onChange={(e) => setBackup(e.target.value)} autoComplete="off" />
          </label>
        )}
        <button className="primary mine-btn" disabled={busy || !username.trim() || !password}>{busy ? 'Signing in' : 'Sign in'}</button>
        {err && <div className="error" role="alert">{err}</div>}
        <p className="hint">Your wallet is made in this browser and stays here. Use the same one for the whole lab.</p>
      </form>
    </Shell>
  )
}

/** Without accounts: pick a name (and a join code, if the instructor uses those). */
function JoinByName() {
  const live = useLive()
  const { key, token } = useWallet()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const needsCode = live.info ? !live.info.openJoin : false

  async function go() {
    setBusy(true)
    setErr('')
    try {
      const k = key ?? wallet.create()
      const joinNow = async () => (await api.join(needsCode ? code : name, name.trim())).token
      let t = token ?? (await joinNow())
      wallet.setToken(t)
      const claim = async () => {
        try {
          await api.faucet(t, k.address)
        } catch (e) {
          const m = (e as Error).message
          if (!/already claimed/.test(m)) throw e
          // Claimed by this same key before (rejoining) is fine; by another device means the name is taken.
          if (!m.includes(k.address)) {
            wallet.setToken(null)
            throw new Error(`The name “${name.trim()}” is already used on another device. Pick a different name.`)
          }
        }
      }
      try {
        await claim()
      } catch (e) {
        // A saved token from an older session (server reset): join again and retry once.
        if (!/not joined/.test((e as Error).message)) throw e
        t = await joinNow()
        wallet.setToken(t)
        await claim()
      }
      wallet.setName(name.trim())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell>
      <Tip id="onboard-name">Pick any name. No email or password needed.</Tip>
      <div className="card stack">
        <label className="field"><span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Asha" autoFocus />
        </label>
        {needsCode && (
          <label className="field"><span>Join code from your instructor</span>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" />
          </label>
        )}
        <button className="primary mine-btn" disabled={busy || !name.trim() || (needsCode && !code)} onClick={go}>
          {busy ? 'Joining' : 'Join'}
        </button>
        {err && <div className="error">{err}</div>}
        <p className="hint">We create a private key that stays in this browser. Your address is derived from it.</p>
      </div>
    </Shell>
  )
}
