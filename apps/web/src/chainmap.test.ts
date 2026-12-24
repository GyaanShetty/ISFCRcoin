import { describe, expect, it } from 'vitest'
import { ConsensusMode } from '@isfcr/core'
import type { TreeBlock } from './api'
import { EXAMPLES, branches, exampleBlocks, kindsOf, lanes, layout, mergeTrees, ruleBands, statsOf, type MapBlock } from './chainmap'

const b = (hash: string, height: number, prevHash: string, main = true, mode = 0): TreeBlock =>
  ({ hash, height, prevHash, main, mode, timestamp: 0, proposer: 'p', txCount: 0, coinbase: '0', work: '0' })
const trunk = [b('0', 0, ''), b('1', 1, '0'), b('2', 2, '1'), b('3', 3, '2'), b('4', 4, '3')]
const kinds = (bs: ReturnType<typeof mergeTrees>) => Object.fromEntries(kindsOf(bs))

describe('chain map', () => {
  it('tells a race at the tip from a branch that already lost', () => {
    const m = mergeTrees([...trunk, b('2x', 2, '1', false), b('4x', 4, '3', false)])
    expect(kinds(m)).toMatchObject({ 4: 'tip', 3: 'main', '2x': 'dropped', '4x': 'racing' })
    expect(statsOf(m, 0)).toEqual({ dropped: 1, branches: 1, longest: 1, splitAt: null })
  })

  it('keeps a whole branch in the race while its newest block is level with the tip', () => {
    const m = mergeTrees([...trunk, b('3x', 3, '2', false), b('4x', 4, '3x', false)])
    expect(kinds(m)).toMatchObject({ '3x': 'racing', '4x': 'racing' })
    expect(statsOf(m, 0).dropped).toBe(0)
  })

  it('shows a chain built on an old block as its own chain until the class leaves it behind', () => {
    const at = (x: MapBlock, timestamp: number) => ({ ...x, timestamp })
    const main = [b('0', 0, ''), b('1', 1, '0'), b('2', 2, '1'), b('3', 3, '2'), b('4', 4, '3')].map((x) => at(mergeTrees([x])[0], x.height * 10))
    const own = [at(mergeTrees([b('2x', 2, '1', false)])[0], 45)]
    expect(kindsOf([...main, ...own]).get('2x')).toBe('own')
    const later = [5, 6, 7].map((h) => at(mergeTrees([b(String(h), h, String(h - 1))])[0], h * 10))
    expect(kindsOf([...main, ...own, ...later]).get('2x')).toBe('dropped')
  })

  it('marks refused blocks false, and they never count as a branch', () => {
    const bad = { ...b('4f', 4, '3', false), reasons: ['paid too much'] }
    const m = mergeTrees([...trunk], [], [bad])
    expect(kindsOf(m).get('4f')).toBe('false')
    expect(statsOf(m, 0)).toMatchObject({ dropped: 0, branches: 0 })
    expect(branches(m)).toEqual([])
  })

  it('gives each person a lane and keeps two of their blocks at one height apart', () => {
    const p = (x: MapBlock, proposer: string) => ({ ...x, proposer })
    const m = mergeTrees([b('0', 0, ''), b('1', 1, '0'), b('1x', 1, '0', false), b('2', 2, '1')]).map((x) => p(x, x.hash === '2' ? 'ravi' : 'asha'))
    const { rows, people } = lanes(m)
    expect(people.map((x) => x.address)).toEqual(['asha', 'ravi'])
    expect(rows.get('1')).not.toBe(rows.get('1x'))
    expect(rows.get('2')).toBe(2)
    expect(branches(m)).toMatchObject([{ makers: ['asha'], length: 1 }])
  })

  it('never puts two blocks in the same place, including forks of forks', () => {
    const m = mergeTrees([...trunk, b('2x', 2, '1', false), b('3x', 3, '2x', false), b('3y', 3, '2x', false), b('2z', 2, '1', false)])
    const rows = layout(m)
    const spots = m.map((q) => `${q.height}:${rows.get(q.hash)}`)
    expect(new Set(spots).size).toBe(m.length)
    expect(statsOf(m, 0)).toMatchObject({ dropped: 4, branches: 2, longest: 2 })
  })

  it('calls it a hard fork only when the rules differ', () => {
    const same = mergeTrees(trunk, [...trunk.slice(0, 4), b('4r', 4, '3')])
    expect(kinds(same)['4r']).toBe('rival')
    expect(statsOf(same, 0).splitAt).toBeNull()
    const ours = [...trunk.slice(0, 4), b('4', 4, '3', true, ConsensusMode.PoS)]
    expect(statsOf(mergeTrees(ours, [...trunk.slice(0, 4), b('4r', 4, '3')]), ConsensusMode.PoS).splitAt).toBe(4)
    // The new-rule side has no block yet, but the old-rule side already moved on.
    expect(statsOf(mergeTrees(trunk, [...trunk, b('5r', 5, '4')]), ConsensusMode.PoS).splitAt).toBe(5)
  })

  it('copes with a branch whose parent is outside the window', () => {
    const m = mergeTrees(trunk.slice(3), [b('3r', 3, 'gone'), b('4r', 4, '3r')])
    expect(layout(m).get('3r')).toBe(1)
  })

  it('marks where the rule changed', () => {
    expect(ruleBands(mergeTrees([...trunk, b('5', 5, '4', true, 2)]))).toEqual([{ mode: 0, from: 0, to: 4 }, { mode: 2, from: 5, to: 5 }])
  })

  it('plays every example to the ending it describes', () => {
    const end = EXAMPLES.map((e) => statsOf(exampleBlocks(e, e.steps.length), e.switchAt?.mode ?? 0))
    expect(end.map((s) => [s.dropped, s.longest, s.splitAt])).toEqual([[1, 1, null], [2, 2, null], [0, 0, null], [0, 0, 5]])
  })
})
