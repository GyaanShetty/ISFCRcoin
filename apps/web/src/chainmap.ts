import { ConsensusMode as M } from '@isfcr/core'
import type { FalseBlock, TreeBlock } from './api'

/** A block on the map. `here` = this node has it; `rival` = only on the second node's main chain. */
export interface MapBlock extends TreeBlock { here: boolean; rival: boolean; /** Why it was refused; only on false blocks. */ reasons?: string[] }

export type Kind = 'main' | 'tip' | 'racing' | 'dropped' | 'rival' | 'own' | 'false'

/** Joins this node's blocks with the second node's, matching them by hash. */
export function mergeTrees(ours: TreeBlock[], theirs: TreeBlock[] = [], refused: FalseBlock[] = []): MapBlock[] {
  const known = new Set(ours.map((b) => b.hash))
  return [
    ...ours.map((b) => ({ ...b, here: true, rival: false })),
    ...theirs.filter((b) => !known.has(b.hash)).map((b) => ({ ...b, main: false, here: false, rival: b.main })),
    ...refused.filter((b) => known.has(b.prevHash)).map((b) => ({ ...b, work: '0', main: false, here: false, rival: false })),
  ].sort((a, b) => a.height - b.height)
}

export const tipOf = (blocks: MapBlock[]) => blocks.reduce<MapBlock | null>((t, b) => (b.main && (!t || b.height > t.height) ? b : t), null)

export function kindsOf(blocks: MapBlock[]): Map<string, Kind> {
  const tip = tipOf(blocks)?.height ?? 0
  // A whole branch is still in the race while its newest block is level with the tip.
  const reach = new Map<string, number>()
  const mainAt = new Map(blocks.filter((b) => b.main).map((b) => [b.height, b.timestamp]))
  const mainTimes = [...mainAt.values()]
  // Someone is building on an old block on purpose if their block is newer than the main one after it.
  // It stays "own chain" until the main chain has added three blocks since the last one.
  const deliberate = new Set<string>()
  for (const b of [...blocks].sort((p, q) => q.height - p.height)) {
    if (b.reasons) continue
    const r = Math.max(b.height, reach.get(b.hash) ?? 0)
    reach.set(b.hash, r)
    if (!b.main) reach.set(b.prevHash, Math.max(r, reach.get(b.prevHash) ?? 0))
    const after = mainAt.get(b.height + 1)
    const late = !b.main && !b.rival && after !== undefined && b.timestamp > after && mainTimes.filter((t) => t > b.timestamp).length < 3
    if (late || deliberate.has(b.hash)) { deliberate.add(b.hash); if (!b.main) deliberate.add(b.prevHash) }
  }
  return new Map(blocks.map((b) => [b.hash,
    b.reasons ? 'false' : b.main ? (b.height === tip ? 'tip' : 'main') : b.rival ? 'rival' : reach.get(b.hash)! >= tip ? 'racing' : deliberate.has(b.hash) ? 'own' : 'dropped']))
}

/** Row for each block: the main chain is row 0, every branch gets the first free row below it. */
export function layout(blocks: MapBlock[]): Map<string, number> {
  const byHash = new Map(blocks.map((b) => [b.hash, b]))
  const rows = new Map<string, number>()
  for (const b of blocks) if (b.main) rows.set(b.hash, 0)
  const isParent = new Set(blocks.filter((b) => !b.main).map((b) => b.prevHash))
  const taken: [number, number][][] = []
  const leaves = blocks.filter((b) => !b.main && !isParent.has(b.hash))
    .sort((a, b) => Number(b.rival) - Number(a.rival) || b.height - a.height)
  for (const leaf of leaves) {
    const path: MapBlock[] = []
    let b: MapBlock | undefined = leaf
    while (b && !rows.has(b.hash)) {
      path.push(b)
      b = byHash.get(b.prevHash)
    }
    const from = path[path.length - 1].height - 1
    let row = 1
    while ((taken[row] ?? []).some(([s, e]) => s <= leaf.height && from <= e)) row++
    ;(taken[row] ??= []).push([from, leaf.height])
    for (const p of path) rows.set(p.hash, row)
  }
  return rows
}

/** One lane per person: every block they made, wherever it ended up. Busiest first. */
export function lanes(blocks: MapBlock[]): { rows: Map<string, number>; people: { address: string; row: number; count: number }[] } {
  const by = new Map<string, MapBlock[]>()
  for (const b of blocks) if (b.height > 0) by.set(b.proposer, [...(by.get(b.proposer) ?? []), b])
  const rows = new Map<string, number>()
  const people: { address: string; row: number; count: number }[] = []
  let row = 0
  for (const [address, mine] of [...by].sort((p, q) => q[1].length - p[1].length || (p[0] < q[0] ? -1 : 1))) {
    people.push({ address, row, count: mine.filter((b) => b.main).length })
    // Two blocks of theirs at one height sit under each other.
    const used = new Map<number, number>()
    for (const b of [...mine].sort((p, q) => Number(q.main) - Number(p.main))) {
      const n = used.get(b.height) ?? 0
      used.set(b.height, n + 1)
      rows.set(b.hash, row + n)
    }
    row += Math.max(...used.values())
  }
  for (const b of blocks) if (b.height === 0) rows.set(b.hash, 0)
  return { rows, people }
}

/** Side chains with the people who built them, for the labels on the map. */
export function branches(blocks: MapBlock[]): { first: MapBlock; makers: string[]; length: number }[] {
  const byHash = new Map(blocks.map((b) => [b.hash, b]))
  const side = (b?: MapBlock) => !!b && !b.main && !b.rival && !b.reasons
  const parents = new Set(blocks.filter(side).map((b) => b.prevHash))
  return blocks.filter((b) => side(b) && !parents.has(b.hash)).map((leaf) => {
    const path = [leaf]
    for (let p = byHash.get(leaf.prevHash); side(p); p = byHash.get(p!.prevHash)) path.unshift(p!)
    return { first: path[0], makers: [...new Set(path.map((b) => b.proposer))], length: path.length }
  })
}

export interface Stats { dropped: number; branches: number; longest: number; splitAt: number | null }

/**
 * `splitAt` is the height of a hard fork: the first block of the second node's chain made
 * under a rule this node does not accept there. Same-rule differences are ordinary forks.
 */
export function statsOf(blocks: MapBlock[], nextMode: number): Stats {
  const kinds = kindsOf(blocks)
  const lost = blocks.filter((b) => kinds.get(b.hash) === 'dropped' && b.here)
  const lostHashes = new Set(lost.map((b) => b.hash))
  const len = new Map<string, number>()
  for (const b of lost) len.set(b.hash, (len.get(b.prevHash) ?? 0) + 1)
  const mainMode = new Map(blocks.filter((b) => b.main).map((b) => [b.height, b.mode]))
  const bad = blocks.find((b) => b.rival && b.mode !== (mainMode.get(b.height) ?? nextMode))
  return {
    dropped: lost.length,
    branches: lost.filter((b) => !lostHashes.has(b.prevHash)).length,
    longest: Math.max(0, ...len.values()),
    splitAt: bad?.height ?? null,
  }
}

/** Runs of consecutive main-chain blocks made under the same rule, for the band above the chain. */
export function ruleBands(blocks: MapBlock[]): { mode: number; from: number; to: number }[] {
  const out: { mode: number; from: number; to: number }[] = []
  for (const b of blocks) {
    if (!b.main) continue
    const last = out[out.length - 1]
    if (last && last.mode === b.mode) last.to = b.height
    else out.push({ mode: b.mode, from: b.height, to: b.height })
  }
  return out
}

// ---- examples: made-up blocks that play a situation on the same map ----

interface ExampleBlock { id: string; height: number; parent: string; who: string; mode: number; rival?: boolean }
export interface Example { title: string; steps: { add: ExampleBlock[]; say: string }[]; switchAt?: { height: number; mode: number } }

const x = (id: string, height: number, parent: string, who: string, mode = M.GlobalPoW, rival = false): ExampleBlock => ({ id, height, parent, who, mode, rival })
const base = [x('1', 1, '0', 'Asha'), x('2', 2, '1', 'Ravi'), x('3', 3, '2', 'Meera')]

export const EXAMPLES: Example[] = [
  {
    title: 'Two blocks at once',
    steps: [
      { add: base, say: 'Everyone agrees on one chain.' },
      { add: [x('4a', 4, '3', 'Asha'), x('4b', 4, '3', 'Ravi')], say: 'Asha and Ravi both find block 4. Half the class sees one first, half sees the other.' },
      { add: [x('5', 5, '4b', 'Meera')], say: "Meera builds on Ravi's block. That branch is now heavier, so everyone moves to it." },
      { add: [x('6', 6, '5', 'Dev')], say: "Asha's block 4 is dropped. Its payments go back to the waiting pool, and Asha loses that reward." },
    ],
  },
  {
    title: 'A small chain gets dropped',
    steps: [
      { add: base, say: 'One chain. Then part of the class loses its connection.' },
      { add: [x('4a', 4, '3', 'Asha'), x('4b', 4, '3', 'Ravi')], say: 'Both groups keep mining and cannot see each other.' },
      { add: [x('5a', 5, '4a', 'Asha'), x('5b', 5, '4b', 'Dev')], say: 'Each side has its own chain and thinks it is the real one.' },
      { add: [x('6b', 6, '5b', 'Ravi'), x('7b', 7, '6b', 'Meera')], say: 'The bigger group is faster. Its chain pulls ahead.' },
      { add: [x('8', 8, '7b', 'Dev')], say: 'They reconnect. The small chain is dropped in one go: two blocks undone.' },
    ],
  },
  {
    title: 'Rule change, no split',
    switchAt: { height: 5, mode: M.PoS },
    steps: [
      { add: base, say: 'The class votes to switch to Proof of Stake at block 5.' },
      { add: [x('4', 4, '3', 'Ravi')], say: 'Block 4 is the last one under the old rule.' },
      { add: [x('5', 5, '4', 'Asha', M.PoS)], say: 'Block 5 follows the new rule. Every node read the same vote, so all of them switch here.' },
      { add: [x('6', 6, '5', 'Dev', M.PoS), x('7', 7, '6', 'Asha', M.PoS)], say: 'Still one chain. Balances and history carry on.' },
    ],
  },
  {
    title: 'Hard fork',
    switchAt: { height: 5, mode: M.PoS },
    steps: [
      { add: [...base, x('4', 4, '3', 'Ravi')], say: 'The class votes for Proof of Stake from block 5. One node refuses.' },
      { add: [x('5', 5, '4', 'Asha', M.PoS), x('5r', 5, '4', 'Dev', M.GlobalPoW, true)], say: 'Two different block 5s. Each side calls the other one invalid.' },
      { add: [x('6', 6, '5', 'Meera', M.PoS), x('6r', 6, '5r', 'Dev', M.GlobalPoW, true)], say: 'Being heavier does not help: a block that breaks the rules never counts.' },
      { add: [x('7', 7, '6', 'Asha', M.PoS), x('7r', 7, '6r', 'Ravi', M.GlobalPoW, true), x('8r', 8, '7r', 'Dev', M.GlobalPoW, true)], say: 'Two chains with a shared past, and no way back to one. That is a hard fork.' },
    ],
  },
]

/** The map after the first `n` steps. Main chain = highest block, first seen wins a tie. */
export function exampleBlocks(ex: Example, n: number): MapBlock[] {
  const start: ExampleBlock = x('0', 0, '', 'Genesis')
  const all = [start, ...ex.steps.slice(0, n).flatMap((s) => s.add)]
  let best = start
  for (const b of all) if (!b.rival && b.height > best.height) best = b
  const byId = new Map(all.map((b) => [b.id, b]))
  const main = new Set<string>()
  for (let b: ExampleBlock | undefined = best; b; b = byId.get(b.parent)) main.add(b.id)
  return all.map((b) => ({
    hash: b.id, prevHash: b.parent, height: b.height, timestamp: 0, mode: b.mode, proposer: b.who, txCount: 0, coinbase: '0', work: '0',
    main: main.has(b.id), here: !b.rival, rival: !!b.rival,
  })).sort((p, q) => p.height - q.height)
}
