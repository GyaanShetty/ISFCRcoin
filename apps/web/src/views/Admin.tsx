import { useEffect, useState } from 'react'
import { api } from '../api'
import { modeName } from '../format'
import { useLive } from '../live'
import { Students } from '../components/Students'
import { readPeer, writePeer } from '../peer'
import { JoinQr } from '../components/JoinQr'
import { parseQuestions } from '../questions'

const KEY = 'isfcr.admin.v1'
const read = () => { try { return localStorage.getItem(KEY) ?? '' } catch { return '' } }
const write = (t: string) => { try { localStorage.setItem(KEY, t) } catch { /* private mode */ } }

interface Status { bots: { on: boolean; count: number; hashrate: number; mining: boolean }; openJoin: boolean; login: string; dishonest: boolean; testKeys: boolean; weakToken: boolean; simplePasswords: boolean; students: number; joinCodes: number; sessions: number }

/** Hashes per second for all bots together. One student laptop does roughly 200,000. */
const BOT_SPEEDS: [string, number][] = [['None', 0], ['Slow', 50_000], ['Normal', 150_000], ['Fast', 500_000]]

/** Instructor page: sign in with the admin token, then run the session from here. */
export function Admin() {
  const [token, setToken] = useState(read())
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')

  const check = async (t = token) => {
    try {
      setStatus(await api.adminGet<Status>(t, 'status'))
      write(t)
      setError('')
    } catch (e) {
      setStatus(null)
      setError((e as Error).message)
    }
  }
  useEffect(() => { if (token) check() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!status) {
    return (
      <div className="admin">
        <h1>Instructor</h1>
        <section className="card stack" style={{ maxWidth: 420 }}>
          <label className="field"><span>Instructor password</span>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && check()} />
          </label>
          <button className="primary" onClick={() => check()} disabled={!token}>Sign in</button>
          <p className="hint" style={{ margin: 0 }}>It was shown in the terminal when the node first started, and is saved in <span className="mono">apps/node/data/secrets.json</span>.</p>
          {error && <div className="error" role="alert">{/token/.test(error) ? 'That password is not right.' : error}</div>}
        </section>
      </div>
    )
  }
  return (
    <div className="admin">
      <div className="row between" style={{ padding: '24px 0 16px' }}>
        <h1>Instructor</h1>
        <a href="#/projector"><button className="white">Open projector</button></a>
      </div>
      <div className="admin-grid">
        <Ready status={status} />
        <Consensus token={token} />
        <Session token={token} status={status} refresh={() => check()} />
        <ForkDemo />
        <Questions token={token} />
        {status.login === 'accounts' ? <Students token={token} /> : <JoinCodes token={token} openJoin={status.openJoin} />}
      </div>
    </div>
  )
}

/** What to look at before students arrive. Red items matter, the others are choices. */
function Ready({ status }: { status: Status }) {
  const live = useLive()
  const accounts = status.login === 'accounts'
  const items: { state: 'ok' | 'fix' | 'note'; text: string; hint?: string }[] = [
    status.testKeys
      ? { state: 'fix', text: 'This chain uses public test keys', hint: 'Anyone could spend the faucet. Press Reset session below to start a safe one.' }
      : { state: 'ok', text: 'Host keys are private' },
    status.weakToken
      ? { state: 'fix', text: 'The instructor password is too short', hint: 'Set ADMIN_TOKEN to 12 characters or more, then restart the node.' }
      : { state: 'ok', text: 'Instructor password is strong' },
    ...(accounts ? [status.students
      ? { state: 'ok' as const, text: `${status.students} ${status.students === 1 ? 'student' : 'students'} on the list` }
      : { state: 'fix' as const, text: 'No students on the list yet', hint: 'Add them at the bottom of this page.' }] : []),
    status.openJoin
      ? { state: 'note', text: 'Anyone can join with any name', hint: 'Fine for a demo. Leave out OPEN_JOIN for a real class.' }
      : { state: 'ok', text: accounts ? 'Only listed students can join' : 'Joining needs a code' },
    ...(accounts && status.simplePasswords ? [{ state: 'note' as const, text: 'First passwords match usernames', hint: 'Easy to hand out, easy to guess. Ask students to change theirs from the account menu.' }] : []),
    location.protocol === 'https:'
      ? { state: 'ok', text: 'Connection is encrypted' }
      : { state: 'note', text: 'Connection is not encrypted', hint: 'Fine on Wi-Fi you trust. Use HTTPS anywhere else.' },
    status.bots.on
      ? { state: 'ok', text: 'Bots are keeping the network alive' }
      : { state: 'note', text: 'Bots are off', hint: 'Nothing happens until students mine.' },
    ...(status.dishonest ? [{ state: 'note' as const, text: 'Cheating is allowed', hint: 'Turn off Dishonest miners unless today is about attacks.' }] : []),
  ]
  const fix = items.filter((i) => i.state === 'fix').length
  return (
    <section className="card admin-wide ready">
      <div className="stack">
        <h3>{fix ? `${fix} ${fix === 1 ? 'thing' : 'things'} to fix before class` : 'Ready for class'}</h3>
        <ul className="ready-list">
          {items.map((i) => (
            <li key={i.text} className={i.state}>
              <span className="ready-mark" aria-label={{ ok: 'Good', fix: 'Fix this', note: 'Note' }[i.state]} />
              <div><b>{i.text}</b>{i.hint && <span className="hint">{i.hint}</span>}</div>
            </li>
          ))}
        </ul>
      </div>
      {live.info?.url && <JoinQr url={live.info.url} />}
    </section>
  )
}

function Consensus({ token }: { token: string }) {
  const live = useLive()
  const info = live.info
  const [msg, setMsg] = useState('')
  const modes = info?.implementedModes ?? []
  const go = async (mode: number) => {
    try {
      await api.admin(token, 'consensus', { mode, activateIn: 3 })
      setMsg(`${modeName(mode)} starts 3 blocks from now.`)
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  return (
    <section className="card stack">
      <h3>Consensus</h3>
      <div className="kv"><span className="muted">Now</span><span>{info ? modeName(info.mode) : '…'} at block {info?.height ?? '…'}</span></div>
      {info?.scheduledSwitch && <div className="banner switch">{modeName(info.scheduledSwitch.mode)} from block {info.scheduledSwitch.activateAt}</div>}
      <div className="pills">
        {modes.map((m) => (
          <button key={m} className={info?.mode === m ? 'on' : ''} disabled={info?.mode === m} onClick={() => go(m)}>{modeName(m)}</button>
        ))}
      </div>
      <p className="hint" style={{ margin: 0 }}>Signed with the instructor key, so it skips the class vote. Every node switches at the same block.</p>
      {msg && <div className="hint">{msg}</div>}
    </section>
  )
}

function Session({ token, status, refresh }: { token: string; status: Status; refresh: () => void }) {
  const [msg, setMsg] = useState('')
  const [confirming, setConfirming] = useState(false)
  const run = async (path: string, body: unknown, done: string) => {
    try {
      await api.admin(token, path, body)
      setMsg(done)
      refresh()
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  return (
    <section className="card stack">
      <h3>Session</h3>
      <div className="row between">
        <span>Bots</span>
        <button className={status.bots.on ? 'white' : ''} aria-pressed={status.bots.on} onClick={() => run('bots', { on: !status.bots.on }, status.bots.on ? 'Bots stopped.' : 'Bots are running the network.')}>
          {status.bots.on ? 'On' : 'Off'}
        </button>
      </div>
      <p className="hint" style={{ margin: 0 }}>{status.bots.count} bots mine blocks and send transactions, so the network runs before anyone joins. They never vote, and their coins don't count in votes.</p>
      {status.bots.on && (
        <div className="row between">
          <span>Bot mining speed</span>
          <div className="pills" role="group" aria-label="Bot mining speed">
            {BOT_SPEEDS.map(([name, rate]) => (
              <button key={name} className={status.bots.hashrate === rate ? 'on' : ''} aria-pressed={status.bots.hashrate === rate}
                onClick={() => run('bots', { hashrate: rate }, rate ? `Bots now mine at ${rate / 1000} kH/s in total. Difficulty adjusts over the next few blocks.` : 'Bots stopped mining, but still send transactions.')}>{name}</button>
            ))}
          </div>
        </div>
      )}
      <div className="row between">
        <span>Dishonest miners</span>
        <button className={status.dishonest ? 'white' : ''} aria-pressed={status.dishonest} onClick={() => run('dishonest', { on: !status.dishonest }, status.dishonest ? 'Cheating is off.' : 'Students now have a Dishonest miner card on the Mine tab.')}>
          {status.dishonest ? 'On' : 'Off'}
        </button>
      </div>
      <p className="hint" style={{ margin: 0 }}>Lets students upload false blocks and build their own chain. False blocks are always refused, but a chain that gets heavier really does replace the class one.</p>
      <div className="row between">
        <span>Past sessions</span><span className="fee">{status.sessions}</span>
      </div>
      {!confirming ? (
        <button onClick={() => setConfirming(true)}>Reset session</button>
      ) : (
        <div className="stack">
          <p className="hint" style={{ margin: 0 }}>Starts a new chain. Balances go back to zero, the leaderboard is archived, logins stay valid.</p>
          <div className="grid2">
            <button className="primary" onClick={() => { setConfirming(false); run('reset', {}, 'New session started.') }}>Reset now</button>
            <button onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <div className="hint">{msg}</div>}
    </section>
  )
}

function Questions({ token }: { token: string }) {
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')
  const upload = async (list: unknown[]) => {
    try {
      const r = await api.admin(token, 'questions', { questions: list })
      setMsg(list.length ? `${r.questions} questions loaded.` : 'Back to the built-in questions.')
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  return (
    <section className="card stack">
      <h3>Quiz questions</h3>
      <p className="hint" style={{ margin: 0 }}>Used by Proof of Knowledge and Quiz-to-Vote. Write a question, then one choice per line with a star before the right one. Leave an empty line between questions.</p>
      <textarea rows={7} aria-label="Quiz questions" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={'What links blocks together?\n* Hashes\nNames\n\nWho can move your coins?\nThe instructor\n* Whoever has your key'} />
      <div className="grid2">
        <button className="primary" disabled={!text.trim()} onClick={() => {
          try { upload(parseQuestions(text)) } catch (e) { setMsg((e as Error).message) }
        }}>Load questions</button>
        <button onClick={() => upload([])}>Use built-in</button>
      </div>
      {msg && <div className="hint">{msg}</div>}
    </section>
  )
}

function ForkDemo() {
  const [url, setUrl] = useState(readPeer())
  const [saved, setSaved] = useState(readPeer())
  return (
    <section className="card stack">
      <h3>Hard-fork demo</h3>
      <p className="hint" style={{ margin: 0 }}>
        Run a second node with OLD_RULES=1 pointed at this one. When you switch consensus here, it refuses the new rules and its chain splits off.
        Add its address and the projector shows both chains side by side.
      </p>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://10.0.0.5:8080" />
      <div className="grid2">
        <button className="primary" onClick={() => { writePeer(url.trim()); setSaved(url.trim()) }} disabled={!url.trim()}>Show on projector</button>
        <button onClick={() => { writePeer(''); setSaved(''); setUrl('') }} disabled={!saved}>Hide</button>
      </div>
      {saved && <div className="hint">Projector compares with {saved}</div>}
    </section>
  )
}

function JoinCodes({ token, openJoin }: { token: string; openJoin: boolean }) {
  const [codes, setCodes] = useState<{ code: string; joined: boolean }[]>([])
  const [count, setCount] = useState('30')
  const load = () => api.adminGet<{ code: string; joined: boolean }[]>(token, 'joincodes').then(setCodes).catch(() => {})
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const issue = async () => {
    await api.admin(token, 'joincodes', { count: Number(count) || 1 }).catch(() => {})
    load()
  }
  const [roster, setRoster] = useState('')
  const [rosterMsg, setRosterMsg] = useState('')
  const importRoster = async () => {
    const r = await api.admin(token, 'roster', { ids: roster }).catch(() => null)
    setRosterMsg(r ? `${r.added} added${r.rejected.length ? `, ${r.rejected.length} rejected (${r.rejected.slice(0, 3).join(', ')})` : ''}` : 'failed')
    if (r) { setRoster(''); load() }
  }
  const fresh = codes.filter((c) => !c.joined)
  return (
    <section className="card stack admin-codes">
      <div className="row between">
        <h3>Join codes</h3>
        <span className="hint">{codes.length - fresh.length} used · {fresh.length} free</span>
      </div>
      {openJoin && <p className="hint" style={{ margin: 0 }}>Open join is on: any name works without a code. Set OPEN_JOIN=0 on the node to require codes.</p>}
      <div className="row">
        <input value={count} onChange={(e) => setCount(e.target.value)} inputMode="numeric" style={{ maxWidth: 100 }} />
        <button className="primary" onClick={issue}>Issue codes</button>
        {fresh.length > 0 && <button onClick={() => window.print()}>Print</button>}
      </div>
      <textarea value={roster} onChange={(e) => setRoster(e.target.value)} rows={3} placeholder="Or paste a roster (PESU IDs, one per line): each student then joins with their own ID" />
      <div className="row">
        <button onClick={importRoster} disabled={!roster.trim()}>Import roster</button>
        {rosterMsg && <span className="hint">{rosterMsg}</span>}
      </div>
      <div className="codes">
        {codes.map((c) => <span key={c.code} className={`code ${c.joined ? 'used' : ''}`}>{c.code}</span>)}
      </div>
    </section>
  )
}

