import { useEffect, useState } from 'react'
import { api } from '../api'

interface Row { username: string; name: string; email: string | null; ready: boolean; joined: boolean; ownPassword: boolean; emailedAt: number | null; mailError: string | null }
interface Data { students: Row[]; mailReady: boolean; sending: boolean; simple: boolean; url: string | null }
interface Login { username: string; name: string; password: string }

/** Instructor: who may join, and getting each of them a username and password. */
export function Students({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')
  const [logins, setLogins] = useState<Login[]>([])
  const [ask, setAsk] = useState<{ user: string; what: 'reset-wallet' | 'remove' } | null>(null)
  const load = () => api.adminGet<Data>(token, 'students').then(setData).catch(() => {})
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (path: string, body: unknown) => {
    try { const r = await api.admin(token, path, body); load(); return r } catch (e) { setMsg((e as Error).message); return null }
  }
  if (!data) return <section className="card admin-wide"><h3>Students</h3></section>
  const { students, mailReady, sending, simple } = data
  // Simple passwords don't count as a login once emails are on: those students still need a real one.
  const waiting = simple ? [] : students.filter((s) => (mailReady ? s.email && !s.emailedAt : !s.ready) || s.mailError).map((s) => s.username)

  const add = async () => {
    const r = await run('students', { text })
    if (!r) return
    setText(r.rejected.map((x: { line: string }) => x.line).join('\n'))
    setMsg(`${r.added.length} added.${r.rejected.length ? ` ${r.rejected.length} left out: ${r.rejected.slice(0, 3).map((x: { line: string; why: string }) => `${x.line} (${x.why})`).join('; ')}` : ''}`)
  }
  const email = async (usernames: string[]) => {
    const r = await run('students/email', { usernames })
    if (r) setMsg(`Sending ${r.sending} ${r.sending === 1 ? 'email' : 'emails'}. The list updates as they go out.`)
  }
  const show = async (usernames: string[]) => {
    const r = await run('students/passwords', { usernames })
    if (r) { setLogins(r.logins); setMsg('') }
  }
  const status = (s: Row) => s.mailError ? `Email failed: ${s.mailError}` : s.joined ? (s.ownPassword ? 'Joined, own password' : 'Joined') : s.emailedAt ? 'Emailed' : s.ready ? (simple ? 'Not joined yet' : 'Has a password') : 'No login yet'

  return (
    <section className="card stack admin-wide admin-students">
      <div className="row between">
        <h3>Students</h3>
        <span className="hint">{students.filter((s) => s.joined).length} joined of {students.length}</span>
      </div>
      <p className="hint">{simple
        ? 'Only people on this list can join, and their first password is the same as their username. They can change it from the account menu. One per line: a username, or name, username.'
        : 'Only people on this list can join. One per line: name, email. The part before @ becomes the username, or add your own as a third item.'}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="Students to add" placeholder={simple ? 'PES1UG24CS001\nAsha Rao, asha' : 'Asha Rao, asha@example.edu\nRavi Kumar, ravi@example.edu, PES1UG24CS001'} />
      <div className="row">
        <button className="primary" onClick={add} disabled={!text.trim()}>Add students</button>
        {waiting.length > 0 && mailReady && <button className="white" onClick={() => email(waiting)} disabled={sending}>{sending ? 'Sending' : `Email ${waiting.length} ${waiting.length === 1 ? 'login' : 'logins'}`}</button>}
        {waiting.length > 0 && <button onClick={() => show(waiting)} disabled={sending}>Show {waiting.length === 1 ? 'login' : `${waiting.length} logins`} to print</button>}
        {simple && students.length > 0 && <button onClick={() => setLogins(students.map((s) => ({ username: s.username, name: s.name, password: s.ownPassword ? '(their own)' : s.username })))}>Print logins</button>}
      </div>
      {!simple && !mailReady && <div className="banner">Email is not set up yet. Copy <span className="mono">apps/node/.env.example</span> to <span className="mono">.env</span>, fill in the mailbox and restart the node. Until then you can print the logins.</div>}
      {mailReady && data.url && <p className="hint">The email links to {data.url}</p>}
      {msg && <p className="hint" aria-live="polite">{msg}</p>}
      {logins.length > 0 && (
        <div className="stack">
          <div className="row between">
            <b>{simple ? 'Name, username, password' : 'Shown once. Print or copy them now.'}</b>
            <div className="row"><button className="small" onClick={() => window.print()}>Print</button><button className="small" onClick={() => setLogins([])}>Done</button></div>
          </div>
          <div className="codes logins">{logins.map((l) => <span className="code" key={l.username}>{l.name}<br />{l.username}<br />{l.password}</span>)}</div>
        </div>
      )}
      {students.length > 0 && (
        <div className="student-list">
          {students.map((s) => (
            <div className="student" key={s.username}>
              <div><b>{s.name}</b><span className="hint">{s.username}{s.email ? ` · ${s.email}` : ''}</span></div>
              <span className={s.mailError ? 'error' : 'hint'}>{status(s)}</span>
              {ask?.user === s.username ? (
                <div className="row">
                  <span className="hint">{ask.what === 'remove' ? 'They lose access.' : 'New wallet, fresh coins.'}</span>
                  <button className="small primary" onClick={() => { run(`students/${ask.what}`, { usernames: [s.username] }); setAsk(null) }}>{ask.what === 'remove' ? 'Remove' : 'Reset'}</button>
                  <button className="small" onClick={() => setAsk(null)}>Cancel</button>
                </div>
              ) : (
                <div className="row">
                  {mailReady && s.email && <button className="small" disabled={sending} onClick={() => email([s.username])}>{s.emailedAt ? 'Email a new password' : 'Email login'}</button>}
                  {(!simple || s.ownPassword) && <button className="small" disabled={sending} onClick={() => show([s.username])}>{simple ? 'Forgot password' : 'New password'}</button>}
                  {s.joined && <button className="small" onClick={() => setAsk({ user: s.username, what: 'reset-wallet' })}>Lost device</button>}
                  <button className="small" onClick={() => setAsk({ user: s.username, what: 'remove' })}>Remove</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
