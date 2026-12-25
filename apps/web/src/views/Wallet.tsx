import { useEffect, useState } from 'react'
import { type SignedTx, TxType, bytesToHex, isValidAddress, parseISFCR, signTx, txId, txSigningBytes } from '@isfcr/core'
import { api, type AccountView } from '../api'
import { Big } from '../components/Big'
import { coins, short } from '../format'
import { useLive } from '../live'
import { useWallet, wallet } from '../wallet'
import { ShowTipsAgain, Tip } from '../components/Tip'
import { Activity } from '../components/Activity'

export function Wallet() {
  const { key } = useWallet()
  const live = useLive()
  const [acct, setAcct] = useState<AccountView | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (key) api.account(key.address).then(setAcct).catch(() => {})
  }, [key?.address, live.tipVersion, live.mempoolVersion])
  if (!key) return null

  return (
    <div className="stack">
      <section className="card">
        <span className="muted">Balance</span>
        <div style={{ margin: '10px 0 14px' }}><Big v={acct ? coins(acct.balance) : '…'} small="ISFCR" size="xl" /></div>
        <div className="grid2">
          <div className="tile dark" style={{ minHeight: 96 }}>
            <span className="label">Staked</span>
            <Big v={acct ? coins(acct.stake) : '…'} size="md" />
          </div>
          <div className="tile dark" style={{ minHeight: 96 }}>
            <span className="label">Sent</span>
            <Big v={acct ? String(acct.nonce) : '…'} size="md" small="txs" />
          </div>
        </div>
      </section>

      <div className="wallet-grid">
      <div className="stack">
      <Tip id="wallet-send">To send coins, pick a classmate and an amount. Everyone in the room can see it land in a block.</Tip>
      <Send nextNonce={acct?.nextNonce ?? 0} chainId={live.info?.chainId} balance={acct?.balance} />

      <section className="card stack">
        <h3>Receive</h3>
        <p className="hint" style={{ margin: 0 }}>Share this address so classmates can send you ISFCR.</p>
        <code className="mono wrap">{key.address}</code>
        <button className="white" onClick={() => { navigator.clipboard?.writeText(key.address).then(() => setCopied(true)).catch(() => {}) }}>
          {copied ? 'Copied' : 'Copy address'}
        </button>
      </section>

      <KeyBackup />
      <ShowTipsAgain />
      </div>
      <Activity />
      </div>
    </div>
  )
}

function Send({ nextNonce, chainId, balance }: { nextNonce: number; chainId?: string; balance?: string }) {
  const { key } = useWallet()
  const live = useLive()
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => { api.names().then(setNames).catch(() => {}) }, [live.tipVersion])
  const [fee, setFee] = useState('0.1')
  const [review, setReview] = useState(false)
  const [last, setLast] = useState<SignedTx | null>(null)
  const [landed, setLanded] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  // Watch for the sent transaction to appear in a block.
  useEffect(() => {
    if (!last || landed !== null || !key) return
    const id = txId(last)
    api.history(key.address).then((h) => {
      const hit = h.find((x) => x.txid === id && x.height != null)
      if (hit) setLanded(hit.height!)
    }).catch(() => {})
  }, [live.tipVersion, last, landed])
  if (!key || !chainId) return null

  const bal = balance ? BigInt(balance) : 0n
  let amt = 0n, feeU = 0n
  try { amt = amount ? parseISFCR(amount) : 0n; feeU = parseISFCR(fee) } catch { /* shown below */ }
  const spendable = bal > feeU ? bal - feeU : 0n

  function check(): string {
    if (!isValidAddress(to)) return 'That address should start with isfcr1. Copy it from the Receive box on your classmate\'s phone.'
    if (to === key!.address) return 'That is your own address.'
    if (!amount || amt <= 0n) return 'Enter an amount above zero.'
    if (amt + feeU > bal) return `Not enough coins: you can send up to ${coins(spendable)} after the fee.`
    return ''
  }

  async function send() {
    setErr(''); setBusy(true)
    try {
      const tx = signTx({ chainId: chainId!, nonce: nextNonce, fee: feeU, body: { type: TxType.Transfer, to, amount: amt } }, key!.privateKey, key!.publicKey)
      await api.submitTx(tx)
      setLast(tx); setLanded(null); setAmount(''); setReview(false)
      setTimeout(() => document.querySelector('.tracker')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
    } catch (e) {
      const m = (e as Error).message
      setErr(/nonce/i.test(m) ? 'Your previous send is still being processed. Wait for the next block and try again.' : m)
    } finally {
      setBusy(false)
    }
  }

  const people = Object.entries(names).filter(([a, n]) => a !== key.address && !/^Bot \d+$/.test(n)).sort((a, b) => a[1].localeCompare(b[1]))
  const stage = !last ? -1 : landed !== null ? 2 : 1
  return (
    <section className="card stack">
      <h3>Send</h3>
      {!review ? (<>
        {people.length > 0 && (
          <label className="field"><span>Classmate</span>
            <select value={names[to] ? to : ''} onChange={(e) => setTo(e.target.value)}>
              <option value="">Pick someone</option>
              {people.map(([a, n]) => <option key={a} value={a}>{n}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>{people.length ? 'Or paste an address' : 'To'}</span><input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="isfcr1…" /></label>
        <label className="field"><span>Amount</span><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} placeholder="0.0" /></label>
        <div className="pills quick">
          {['1', '5', '10'].map((q) => <button key={q} onClick={() => setAmount(q)}>{q}</button>)}
          <button onClick={() => setAmount(coins(spendable).replace(/,/g, ''))}>Max</button>
        </div>
        <details>
          <summary>Fee: {fee} ISFCR</summary>
          <div className="pills" style={{ marginTop: 10 }}>
            {['0.1', '0.5', '1', '2'].map((f) => <button key={f} className={fee === f ? 'on' : ''} onClick={() => setFee(f)}>{f}</button>)}
          </div>
          <p className="hint">Miners pick the highest fees first, so a bigger fee gets your transaction in sooner.</p>
        </details>
        <button className="primary" disabled={!to || !amount} onClick={() => { const e = check(); setErr(e); if (!e) setReview(true) }}>Review</button>
      </>) : (
        <div className="review stack">
          <dl className="sheet-facts">
            <dt>To</dt><dd className="wrap">{names[to] && <><b>{names[to]}</b><br /></>}<span className="mono">{to}</span></dd>
            <dt>Amount</dt><dd>{coins(amt)} ISFCR</dd>
            <dt>Fee</dt><dd>{fee} ISFCR</dd>
            <dt>Total</dt><dd><b>{coins(amt + feeU)} ISFCR</b></dd>
          </dl>
          <p className="hint" style={{ margin: 0 }}>Once signed and sent this can't be undone.</p>
          <div className="grid2">
            <button onClick={() => setReview(false)}>Edit</button>
            <button className="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Sign & send'}</button>
          </div>
        </div>
      )}
      {err && <div className="error">{err}</div>}
      {last && (
        <div className="stack">
          <div className="tracker">
            {['Signed', 'Waiting', landed !== null ? `In block ${landed}` : 'In a block'].map((t, i) => <span key={i} className={i <= stage ? 'on' : ''}>{t}</span>)}
          </div>
          <details>
            <summary>See what you signed</summary>
            <p className="hint">Your key signed these exact bytes. Change one and the signature breaks.</p>
            <code className="mono wrap">{bytesToHex(txSigningBytes(last))}</code>
            <p className="hint">Signature: <span className="mono wrap">{short(bytesToHex(last.signature), 16)}</span><br />Tx id: <span className="mono">{short(txId(last), 12)}</span></p>
          </details>
        </div>
      )}
    </section>
  )
}

function KeyBackup() {
  const [reveal, setReveal] = useState(false)
  return (
    <section className="card">
      <details>
        <summary>Key backup</summary>
        <div className="stack" style={{ marginTop: 12 }}>
          <p className="hint" style={{ margin: 0 }}>Anyone with this key can spend your coins. Save it if you want to use another device.</p>
          {reveal ? <code className="mono wrap">{wallet.exportHex()}</code> : <button onClick={() => setReveal(true)}>Show private key</button>}
          <button className="ghost bad" onClick={() => {
            if (confirm('Sign out and forget this key on this device?')) { wallet.forget(); wallet.setName(null); wallet.setToken(null) }
          }}>Sign out &amp; forget key</button>
        </div>
      </details>
    </section>
  )
}
