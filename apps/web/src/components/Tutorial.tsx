import { useEffect, useState, type ReactNode } from 'react'
import { prefs } from '../prefs'
import { notify, useNotify } from '../notify'

/**
 * First-run walkthrough: six short animated scenes showing how the app works,
 * from your key to a block on the chain to a rule change. Replayable from the
 * account menu. Each scene is an SVG that animates once (and not at all in calm mode).
 */
interface Scene { title: string; text: string; art: ReactNode }

const Key = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    <rect x="20" y="40" width="110" height="80" rx="18" className="t-phone" />
    <text x="75" y="70" className="t-lbl">your phone</text>
    <g className="t-pop" style={{ animationDelay: '.3s' }}>
      <circle cx="60" cy="95" r="12" className="t-orange" />
      <text x="60" y="99" className="t-ink">K</text>
    </g>
    <path d="M140 80 H190" className="t-dash t-draw" style={{ animationDelay: '.8s' }} />
    <g className="t-pop" style={{ animationDelay: '1.3s' }}>
      <rect x="196" y="58" width="110" height="44" rx="14" className="t-paper" />
      <text x="251" y="85" className="t-ink">isfcr1…a9f2</text>
    </g>
    <text x="160" y="148" className="t-cap">private key stays here · address is public</text>
  </svg>
)

const Tx = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    <g className="t-slide" style={{ animationDelay: '.2s' }}>
      <rect x="16" y="56" width="92" height="48" rx="12" className="t-paper" />
      <text x="62" y="78" className="t-ink">send 5</text>
      <text x="62" y="94" className="t-ink small">signed</text>
    </g>
    <path d="M112 80 H180" className="t-dash t-draw" style={{ animationDelay: '.9s' }} />
    <rect x="186" y="30" width="118" height="100" rx="18" className="t-card" />
    <text x="245" y="52" className="t-lbl">waiting room</text>
    {[0, 1, 2].map((i) => (
      <rect key={i} x={202} y={64 + i * 20} width={86} height={14} rx={6} className="t-blue t-pop" style={{ animationDelay: `${1.3 + i * 0.25}s` }} />
    ))}
    <text x="160" y="152" className="t-cap">every node checks the signature, then queues it</text>
  </svg>
)

const Block = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    <rect x="30" y="24" width="150" height="112" rx="18" className="t-orange-soft" />
    <text x="105" y="46" className="t-lbl">new block</text>
    {[0, 1, 2].map((i) => (
      <rect key={i} x={48} y={58 + i * 18} width={114} height={12} rx={5} className="t-blue t-pop" style={{ animationDelay: `${0.2 + i * 0.2}s` }} />
    ))}
    <text x="250" y="58" className="t-lbl">try nonce</text>
    <text x="250" y="86" className="t-mono t-spin">8f3a…</text>
    <text x="250" y="112" className="t-mono t-ok t-pop" style={{ animationDelay: '1.6s' }}>0000c1…</text>
    <text x="160" y="152" className="t-cap">change the nonce until the hash starts with zeros</text>
  </svg>
)

const Chain = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    {[0, 1, 2, 3].map((i) => (
      <g key={i} className="t-slide" style={{ animationDelay: `${i * 0.3}s` }}>
        <rect x={14 + i * 76} y={52} width={60} height={56} rx={14} className={i === 3 ? 't-orange' : 't-paper'} />
        <text x={44 + i * 76} y={85} className="t-ink">#{40 + i}</text>
        {i > 0 && <path d={`M${i * 76 + 2} 80 H${14 + i * 76}`} className="t-link" />}
      </g>
    ))}
    <text x="160" y="140" className="t-cap">each block holds the hash of the one before it</text>
  </svg>
)

const Modes = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    {[['Work', 't-orange'], ['Stake', 't-blue'], ['Lottery', 't-paper']].map(([l, c], i) => (
      <g key={l} className="t-pop" style={{ animationDelay: `${0.2 + i * 0.35}s` }}>
        <rect x={20 + i * 100} y={44} width={80} height={64} rx={18} className={c} />
        <text x={60 + i * 100} y={82} className={c === 't-blue' ? 't-white' : 't-ink'}>{l}</text>
      </g>
    ))}
    <text x="160" y="140" className="t-cap">the class decides who makes the next block</text>
  </svg>
)

const Switch = () => (
  <svg viewBox="0 0 320 160" className="tut-art">
    {[0, 1, 2, 3, 4].map((i) => (
      <rect key={i} x={14 + i * 60} y={60} width={48} height={40} rx={12} className={`${i < 3 ? 't-orange' : 't-blue'} t-slide`} style={{ animationDelay: `${i * 0.25}s` }} />
    ))}
    <path d="M190 40 V120" className="t-dash t-draw" style={{ animationDelay: '1.4s' }} />
    <text x="190" y="32" className="t-lbl">switch height</text>
    <text x="160" y="140" className="t-cap">a vote schedules new rules; old blocks stay valid</text>
  </svg>
)

const SCENES: Scene[] = [
  { title: 'You get a key', text: 'Your phone makes a secret key. Your address comes from it, and that is what classmates send coins to. The key never leaves this browser.', art: <Key /> },
  { title: 'You sign a send', text: 'A transfer is a small message signed with your key. Every node checks the signature, then puts it in the waiting room (the mempool).', art: <Tx /> },
  { title: 'Someone builds a block', text: 'A producer packs waiting transactions into a block. In Proof of Work that means guessing nonces until the hash starts with enough zeros.', art: <Block /> },
  { title: 'Blocks form a chain', text: 'Each block stores the previous block\'s hash. Change anything old and every hash after it breaks, so history can\'t be quietly rewritten.', art: <Chain /> },
  { title: 'Rules decide who wins', text: 'Work, stake, a lottery, a quiz, being in the room: each consensus mode picks the next producer differently. You\'ll try several today.', art: <Modes /> },
  { title: 'The class can change the rules', text: 'A vote schedules new rules at a future block. Blocks before it keep the old rules. A node that refuses the vote splits off: a hard fork.', art: <Switch /> },
]

export function Tutorial() {
  const { tutorial } = useNotify()
  const [i, setI] = useState(0)
  useEffect(() => { if (tutorial) setI(0) }, [tutorial])
  if (!tutorial) return null
  const s = SCENES[i]
  const last = i === SCENES.length - 1
  const done = () => { prefs.set({ tutorialDone: true }); notify.closeTutorial() }
  return (
    <div className="tut-backdrop" role="dialog" aria-label="How ISFCRcoin works">
      <section className="tut">
        <div className="tut-dots">{SCENES.map((_, j) => <button key={j} aria-label={`Step ${j + 1}`} className={j === i ? 'on' : j < i ? 'past' : ''} onClick={() => setI(j)} />)}</div>
        <div className="tut-stage" key={i}>{s.art}</div>
        <span className="muted">Step {i + 1} of {SCENES.length}</span>
        <h1>{s.title}</h1>
        <p>{s.text}</p>
        <div className="row between">
          <button className="ghost" onClick={done}>Skip</button>
          <div className="row">
            {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
            <button className="primary" onClick={() => (last ? done() : setI(i + 1))}>{last ? 'Start' : 'Next'}</button>
          </div>
        </div>
      </section>
    </div>
  )
}
