import { describe, expect, it } from 'vitest'
import { signOnce } from './signonce'

const storage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }

describe('signing for a turn', () => {
  it('gives a second tab, or a reloaded page, the block already signed', () => {
    const shared = storage()
    const who = { chainId: 'c', address: 'isfcr1a', height: 59 }
    const first = signOnce(shared, who, () => ({ timestamp: 1 }))
    const again = signOnce(shared, who, () => ({ timestamp: 2 }))
    expect(again).toEqual(first)
  })
  it('signs afresh for the next height, another wallet or a new chain', () => {
    const shared = storage()
    const who = { chainId: 'c', address: 'isfcr1a', height: 59 }
    let n = 0
    const sign = () => ++n
    expect([who, { ...who, height: 60 }, { ...who, address: 'isfcr1b' }, { ...who, chainId: 'd' }].map((w) => signOnce(shared, w, sign))).toEqual([1, 2, 3, 4])
  })
  it('still works when storage is blocked', () => {
    const blocked = { getItem: () => { throw new Error('no') }, setItem: () => { throw new Error('no') } }
    expect(signOnce(blocked, { chainId: 'c', address: 'a', height: 1 }, () => 'x')).toBe('x')
  })
})
