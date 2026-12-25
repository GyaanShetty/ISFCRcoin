import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TxType, addressFromPublicKey, blockFromJSON, isCoinbase, type Tx } from '@isfcr/core'
import { api, type FalseBlock, type TreeBlock } from '../api'
import { EXAMPLES, type Kind, type MapBlock, branches, exampleBlocks, kindsOf, lanes, layout, mergeTrees, ruleBands, statsOf, tipOf } from '../chainmap'
import { initials, isfcr, modeName, short, shortAddr } from '../format'
import { useLive } from '../live'
import { allow } from '../motion'
import { readPeer } from '../peer'

const STEP = 118, W = 84, H = 58, ROW = 88, TOP = 46, PAD = 28
const RECENT = 40

const LABEL: Record<Kind, string> = { main: 'Main chain', tip: 'Newest block', racing: 'Racing', dropped: 'Dropped', rival: 'Second node', own: 'Own chain', false: 'False block' }
const WHY: Record<Kind, string> = {
  main: 'On the main chain. Its payments and reward count.',
  tip: 'The newest block. The next one will point to it.',
  racing: 'Two branches of equal length. Whichever gets the next block on top stays.',
  dropped: 'A heavier branch won. Its payments went back to the waiting pool and its reward is gone.',
  own: 'Someone is building a different history on an older block. It only counts if it becomes heavier than the main chain.',
  false: 'Every node refused this block. It never joined the chain and its maker earned nothing.',
  rival: "Only on the second node's chain. This node does not have it.",
}

// Steady colour per person, picked from their address. Kept clear of the state colours (orange, blue, red).
const COLOURS = ['#2fbf8f', '#f2b632', '#b77cf0', '#38b6d9', '#ef7fb1', '#8fbf3f', '#c98d5b', '#7f9cc7', '#e3d96b', '#5ee0c4', '#d98fe8', '#a9b18f', '#5c8df0', '#f0a58f', '#9adf6a', '#b5a0d8']
const given = new Map<string, string>()
function colourOf(a: string): string {
  const had = given.get(a)
  if (had) return had
  const start = [...a].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLOURS.length
  // Two people only share a colour once all of them are taken.
  const used = new Set(given.values())
  const mine = COLOURS.map((_, i) => COLOURS[(start + i) % COLOURS.length]).find((c) => !used.has(c)) ?? COLOURS[start]
  given.set(a, mine)
  return mine
}

/** Every block the node knows, forks included, drawn live, with an explorer for the selected one. */
export function ChainMap({ names: people }: { names: Record<string, string> }) {
  const live = useLive()
  const [host, setHost] = useState<Record<string, string>>({})
  useEffect(() => {
    api.genesis().then((g) => setHost({ [g.faucetAddress]: 'Faucet', [g.instructorAddress]: 'Instructor' })).catch(() => {})
  }, [live.info?.chainId])
  const names = useMemo(() => ({ ...host, ...people }), [host, people])
  const peer = readPeer()
  const [ours, setOurs] = useState<TreeBlock[]>([])
  const [theirs, setTheirs] = useState<TreeBlock[]>([])
  const [refused, setRefused] = useState<FalseBlock[]>([])
  const [byPerson, setByPerson] = useState(false)
  const [person, setPerson] = useState<string | null>(null)
  const [peerErr, setPeerErr] = useState('')
  const [all, setAll] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [ex, setEx] = useState<{ i: number; step: number } | null>(null)
  const height = live.info?.height ?? 0
  const since = all ? 0 : Math.max(0, height - RECENT)

  useEffect(() => {
    let stale = false
    api.tree(since).then((t) => { if (!stale) setOurs(t) }).catch(() => {})
    api.falseBlocks().then((f) => { if (!stale) setRefused(f) }).catch(() => {})
    return () => { stale = true }
  }, [live.treeVersion, live.tipVersion, since])

  useEffect(() => {
    if (!peer) return
    let stale = false
    const load = () => api.tree(since, peer)
      .then((t) => { if (!stale) { setTheirs(t); setPeerErr('') } })
      .catch(() => { if (!stale) { setTheirs([]); setPeerErr(`Can't reach the second node at ${peer}`) } })
    load()
    const t = setInterval(load, 3000)
    return () => { stale = true; clearInterval(t) }
  }, [peer, since])

  // Examples play one step at a time and stop on the last one.
  useEffect(() => {
    if (!ex || ex.step >= EXAMPLES[ex.i].steps.length) return
    const t = setTimeout(() => setEx({ ...ex, step: ex.step + 1 }), 3500)
    return () => clearTimeout(t)
  }, [ex])

  const example = ex && EXAMPLES[ex.i]
  const blocks = useMemo(() => (example ? exampleBlocks(example, ex.step) : mergeTrees(ours, theirs, refused)), [example, ex, ours, theirs, refused])
  const makers = useMemo(() => lanes(blocks).people, [blocks])
  const sw = example ? example.switchAt : live.info?.scheduledSwitch && !live.info.oldRules && { height: live.info.scheduledSwitch.activateAt, mode: live.info.scheduledSwitch.mode }
  const tip = tipOf(blocks)
  const kinds = useMemo(() => kindsOf(blocks), [blocks])
  const kindsShown = new Set(kinds.values())
  const stats = statsOf(blocks, example ? example.switchAt?.mode ?? 0 : live.info?.nextMode ?? 0)
  const selected = blocks.find((b) => b.hash === picked) ?? tip
  const nameOf = (a: string) => (example ? a : names[a] ?? shortAddr(a))
  const who = (b: TreeBlock) => (b.height === 0 ? 'Genesis' : nameOf(b.proposer))
  const falses = blocks.filter((b) => b.reasons).length

  const play = (i: number) => { setPicked(null); setEx({ i, step: 1 }) }
  const stop = () => { setPicked(null); setEx(null) }

  return (
    <section className="card cmap">
      <div className="row between">
        <h2>The chain{example ? `: ${example.title}` : ''}</h2>
        <div className="row" style={{ gap: 8 }}>
          <button className={`small ${byPerson ? 'white' : ''}`} aria-pressed={byPerson} onClick={() => setByPerson(!byPerson)}>By person</button>
          {falses > 0 && <span className="chip bad">{falses} false {falses === 1 ? 'block' : 'blocks'} refused</span>}
          {stats.splitAt !== null && <span className="chip bad">Hard fork at block {stats.splitAt}</span>}
          <span className="chip">{stats.branches} {stats.branches === 1 ? 'branch' : 'branches'} dropped · {stats.dropped} {stats.dropped === 1 ? 'block' : 'blocks'}</span>
          {!example && height > RECENT && <button className="small" onClick={() => setAll(!all)}>{all ? `Last ${RECENT}` : 'Whole chain'}</button>}
        </div>
      </div>
      {example && <p className="cmap-say" aria-live="polite"><b>Example, not the live chain.</b> {example.steps[ex.step - 1].say}</p>}
      {!example && live.reorgDepth > 0 && <div className="banner warn" style={{ marginTop: 10 }}>A heavier branch just took over: {live.reorgDepth} {live.reorgDepth === 1 ? 'block was' : 'blocks were'} dropped.</div>}
      {peerErr && !example && <p className="error">{peerErr}</p>}

      {tip ? <Canvas blocks={blocks} kinds={kinds} tipHeight={tip.height} selected={selected?.hash ?? ''} onPick={setPicked} who={who} nameOf={nameOf} byPerson={byPerson} person={person} sw={sw && sw.height > tip.height ? sw : null} live={!example} /> : <p className="muted">Loading the chain…</p>}

      {makers.length > 0 && (
        <div className="cmap-people" role="group" aria-label="Show one person's blocks">
          {makers.slice(0, 24).map((p) => (
            <button key={p.address} className={`small ${person === p.address ? 'white' : ''}`} aria-pressed={person === p.address} onClick={() => setPerson(person === p.address ? null : p.address)}>
              <i style={{ background: colourOf(p.address) }} />{nameOf(p.address)} <b>{p.count}</b>
            </button>
          ))}
          {makers.length > 24 && <span className="hint">and {makers.length - 24} more</span>}
        </div>
      )}
      <div className="row between cmap-foot">
        <div className="cmap-legend">
          {(['tip', 'main', 'racing', 'dropped', ...(kindsShown.has('own') ? ['own'] : []), ...(kindsShown.has('false') ? ['false'] : []), ...(peer || example?.switchAt ? ['rival'] : [])] as Kind[]).map((k) => <span key={k}><i className={k} />{LABEL[k]}</span>)}
        </div>
        <div className="row" style={{ gap: 6 }}>
          {example ? (
            <>
              <button className="small" onClick={() => play(ex.i)}>Play again</button>
              <button className="small white" onClick={stop}>Back to the live chain</button>
            </>
          ) : (
            <>
              <span className="hint">Show an example:</span>
              {EXAMPLES.map((e, i) => <button className="small" key={e.title} onClick={() => play(i)}>{e.title}</button>)}
            </>
          )}
        </div>
      </div>

      {selected && tip && (
        <Detail block={selected} kind={kinds.get(selected.hash)!} blocks={blocks} who={who} names={names} base={selected.here ? '' : peer}
          example={!!example} following={!picked} onPick={setPicked} />
      )}
    </section>
  )
}

function Canvas({ blocks, kinds, tipHeight, selected, onPick, who, nameOf, byPerson, person, sw, live }: {
  blocks: MapBlock[]; kinds: Map<string, Kind>; tipHeight: number; selected: string; onPick: (h: string) => void
  who: (b: MapBlock) => string; nameOf: (a: string) => string; byPerson: boolean; person: string | null; sw: { height: number; mode: number } | null; live: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const entered = useRef(new Map<string, boolean>())
  const [behind, setBehind] = useState(false)
  const lane = useMemo(() => (byPerson ? lanes(blocks) : null), [blocks, byPerson])
  const rows = useMemo(() => lane?.rows ?? layout(blocks), [blocks, lane])
  const sides = useMemo(() => (byPerson ? [] : branches(blocks)), [blocks, byPerson])
  const byHash = useMemo(() => new Map(blocks.map((b) => [b.hash, b])), [blocks])
  const first = blocks[0].height
  const newest = Math.max(...blocks.map((b) => b.height))
  // A change can be 20 blocks away. Its marker stays close, or following it would scroll the chain out of view.
  const swAt = sw ? Math.min(sw.height, newest + 2) : 0
  const last = Math.max(swAt, newest)
  const x = (h: number) => PAD + (h - first) * STEP
  const y = (row: number) => TOP + row * ROW
  const width = x(last) + W + PAD + 56 // room for a long rule name over the last block
  const heightPx = y(Math.max(0, ...rows.values())) + H + 18

  // Stay on the newest block unless someone scrolled back to look at something.
  const toNewest = () => { if (follow.current && box.current) box.current.scrollLeft = box.current.scrollWidth }
  useLayoutEffect(toNewest, [width, live])
  // The box itself changes width too: going full screen, or making room for the names in "By person".
  useEffect(() => {
    const seen = new ResizeObserver(toNewest)
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])
  const onScroll = () => {
    const el = box.current!
    follow.current = el.scrollWidth - el.clientWidth - el.scrollLeft < 60
    setBehind(!follow.current)
  }

  return (
    <div className={`cmap-wrap ${lane ? 'lanes' : ''}`}>
      {lane && (
        <div className="cmap-names" style={{ height: heightPx }} aria-hidden="true">
          {lane.people.map((p) => <span key={p.address} style={{ top: y(p.row) + H / 2 }}><i style={{ background: colourOf(p.address) }} />{nameOf(p.address)}</span>)}
        </div>
      )}
      <div className="cmap-scroll" ref={box} onScroll={onScroll} tabIndex={0} aria-label="Map of the chain, scrolls sideways">
        <svg width={width} height={heightPx} role="group" aria-label={`Chain up to block ${tipHeight}`}>
          {ruleBands(blocks).map((r) => (
            <g key={r.from}>
              <line x1={x(r.from)} x2={x(r.to) + W} y1={26} y2={26} className="cmap-band" />
              {/* Long runs repeat the name every few blocks, so it stays in view while scrolled. */}
              {Array.from({ length: Math.floor((r.to - r.from) / 4) + 1 }, (_, i) => (
                <text key={i} x={x(r.from + i * 4)} y={17} className="cmap-rule">{modeName(r.mode)}</text>
              ))}
            </g>
          ))}
          {blocks.filter((b) => b.rival && !byHash.get(b.prevHash)?.rival).map((b) => (
            <text key={b.hash} x={x(b.height)} y={y(rows.get(b.hash)!) - 9} className="cmap-rule rival">Second node: {modeName(b.mode)}</text>
          ))}
          {sides.map((s) => (
            <text key={s.first.hash} x={x(s.first.height)} y={y(rows.get(s.first.hash)!) - 9} className="cmap-rule side">
              {s.makers.length === 1 ? `${nameOf(s.makers[0])}'s ${s.length > 1 ? 'chain' : 'block'}` : `Chain by ${s.makers.slice(0, 2).map(nameOf).join(', ')}${s.makers.length > 2 ? ` +${s.makers.length - 2}` : ''}`}
            </text>
          ))}
          {sw && (
            <g className="cmap-next">
              <rect x={x(swAt)} y={y(0)} width={W} height={H} rx={16} />
              <text x={x(swAt)} y={17} className="cmap-rule">{modeName(sw.mode)}</text>
              <text x={x(swAt) + W / 2} y={y(0) + 25} textAnchor="middle">#{sw.height}</text>
              <text x={x(swAt) + W / 2} y={y(0) + 44} textAnchor="middle" className="cmap-who">{sw.height - tipHeight > 2 ? `in ${sw.height - tipHeight} blocks` : 'new rule'}</text>
            </g>
          )}
          {blocks.map((b) => {
            if (b.height === 0) return null
            const p = byHash.get(b.prevHash)
            const y2 = y(rows.get(b.hash)!) + H / 2
            const x2 = x(b.height)
            const x1 = p ? x(p.height) + W : x2 - 22
            const y1 = p ? y(rows.get(p.hash)!) + H / 2 : y2
            const mid = (x1 + x2) / 2
            return <path key={b.hash} d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`} className={`cmap-link ${kinds.get(b.hash)} ${p ? '' : 'cut'}`} />
          })}
          {blocks.map((b) => {
            if (!entered.current.has(b.hash)) entered.current.set(b.hash, entered.current.size >= blocks.length - 3 && allow('cmap', live ? 2000 : 0))
            const kind = kinds.get(b.hash)!
            const name = who(b)
            return (
              <g key={b.hash} className={`cmap-block ${kind} ${b.hash === selected ? 'sel' : ''} ${person && person !== b.proposer ? 'faded' : ''}`} style={{ transform: `translate(${x(b.height)}px, ${y(rows.get(b.hash)!)}px)` }}
                role="button" tabIndex={0} aria-label={`Block ${b.height} by ${name}, ${LABEL[kind]}`}
                onClick={() => onPick(b.hash)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(b.hash) } }}>
                <g className={entered.current.get(b.hash) ? 'enter' : ''}>
                  <rect width={W} height={H} rx={16} />
                  {b.height > 0 && <line className="cmap-tag" x1={26} x2={W - 26} y1={H - 6} y2={H - 6} stroke={colourOf(b.proposer)} />}
                  {kind === 'false' && <path className="cmap-x" d={`M${W - 14} -5 l12 12 m0 -12 l-12 12`} />}
                  <text x={W / 2} y={25} textAnchor="middle">#{b.height}</text>
                  <text x={W / 2} y={44} textAnchor="middle" className="cmap-who">{name.startsWith('isfcr1') ? name.slice(6, 12) : name.length > 10 ? initials(name) : name}</text>
                </g>
              </g>
            )
          })}
        </svg>
      </div>
      {behind && <button className="small white cmap-latest" onClick={() => { follow.current = true; setBehind(false); box.current!.scrollLeft = box.current!.scrollWidth }}>Newest block</button>}
    </div>
  )
}

function txText(tx: Tx, name: (a: string) => string): string {
  if (isCoinbase(tx)) return `${name(tx.to)} earned ${isfcr(tx.amount)}`
  const from = name(addressFromPublicKey(tx.publicKey))
  const b = tx.body
  switch (b.type) {
    case TxType.Transfer: return `${from} sent ${isfcr(b.amount)} to ${name(b.to)}`
    case TxType.Stake: return `${from} locked ${isfcr(b.amount)} as stake`
    case TxType.Unstake: return `${from} unlocked ${isfcr(b.amount)}`
    case TxType.ProposeConsensus: return `${from} proposed ${modeName(b.mode)} from block ${b.activateAt}`
    case TxType.Vote: return `${from} voted ${b.approve ? 'yes' : 'no'}`
    default: return `${from} reported double-signing`
  }
}

function Detail({ block, kind, blocks, who, names, base, example, following, onPick }: {
  block: MapBlock; kind: Kind; blocks: MapBlock[]; who: (b: MapBlock) => string; names: Record<string, string>
  base: string; example: boolean; following: boolean; onPick: (h: string | null) => void
}) {
  const [json, setJson] = useState<any | null>(null)
  const [find, setFind] = useState('')
  const [miss, setMiss] = useState(false)
  useEffect(() => {
    if (example || block.reasons) return
    let stale = false
    setMiss(false)
    api.block(block.hash, base).then((j) => { if (!stale) setJson(j) }).catch(() => {})
    return () => { stale = true }
  }, [block.hash, base, example, block.reasons])

  const name = (a: string) => names[a] ?? shortAddr(a)
  const txs = !example && json?.hash === block.hash ? blockFromJSON(json).txs : null
  const parent = blocks.find((b) => b.hash === block.prevHash)
  const kids = blocks.filter((b) => b.prevHash === block.hash && !b.reasons)
  const next = kids.find((b) => b.main) ?? kids[0]
  const search = (e: React.FormEvent) => {
    e.preventDefault()
    const q = find.trim().replace(/^#/, '').toLowerCase()
    const hit = /^\d{1,7}$/.test(q)
      ? blocks.find((b) => b.main && b.height === Number(q)) ?? blocks.find((b) => b.height === Number(q))
      : q.length >= 4 ? blocks.find((b) => b.hash.startsWith(q)) : undefined
    setMiss(!hit)
    if (hit) onPick(hit.hash)
  }

  return (
    <div className="cmap-detail">
      <div>
        <div className="row" style={{ gap: 10 }}>
          <h3 style={{ fontSize: 26 }}>Block #{block.height}</h3>
          <span className={`chip cmap-chip ${kind}`}>{LABEL[kind]}</span>
        </div>
        <p className="hint" style={{ margin: '6px 0 12px', fontSize: 16 }}>{WHY[kind]}</p>
        {block.reasons && <ul className="cmap-reasons">{block.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        <dl className="kv">
          <dt>made by</dt><dd>{who(block)}</dd>
          <dt>rule</dt><dd>{modeName(block.mode)}</dd>
          {!example && block.height > 0 && <><dt>time</dt><dd>{new Date(block.timestamp).toLocaleTimeString()}</dd></>}
          <dt>hash</dt><dd className="mono">{example ? block.hash : short(block.hash, 10)}</dd>
          {block.height > 0 && <><dt>points to</dt><dd className="mono">{example ? block.prevHash : short(block.prevHash, 10)}</dd></>}
        </dl>
        <div className="row" style={{ gap: 6, marginTop: 14 }}>
          <button className="small" disabled={!parent} onClick={() => parent && onPick(parent.hash)}>Previous</button>
          <button className="small" disabled={!next} onClick={() => next && onPick(next.hash)}>Next</button>
          {!following && <button className="small white" onClick={() => onPick(null)}>Follow newest</button>}
        </div>
      </div>
      <div>
        {!example && (
          <form className="row" style={{ gap: 6, flexWrap: 'nowrap' }} onSubmit={search}>
            <input value={find} onChange={(e) => { setFind(e.target.value); setMiss(false) }} placeholder="Block number or start of a hash" aria-label="Find a block" />
            <button className="small">Find</button>
          </form>
        )}
        {miss && !example && <p className="error">Not on this map. Try "Whole chain" first.</p>}
        {example ? <p className="hint" style={{ fontSize: 16 }}>These blocks are made up, so there are no payments inside. Go back to the live chain to open real ones.</p>
          : block.reasons ? <p className="hint" style={{ fontSize: 16 }}>Nothing in it was carried out: no payments, no reward.</p>
          : !txs ? <p className="muted">Loading…</p>
          : txs.length === 0 ? <p className="muted">The first block. It has no payments.</p> : (
            <ul className="cmap-txs">
              {txs.map((tx, i) => <li key={i}>{txText(tx, name)}</li>)}
            </ul>
          )}
      </div>
    </div>
  )
}
