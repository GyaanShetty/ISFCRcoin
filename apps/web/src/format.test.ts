import { describe, expect, it } from 'vitest'
import { coins, twoPlaces } from './format'

describe('amounts', () => {
  it('keeps the zeros of whole numbers', () => {
    // 100 once showed as 1 on the home screen, right after the faucet paid out.
    expect([100, 150, 20, 0, 116.8, 116.8001, 99.999].map(twoPlaces)).toEqual(['100', '150', '20', '0', '116.8', '116.8', '100'])
  })
  it('shortens stored amounts without inventing decimals', () => {
    expect([100_000_000n, 5_100_000n, 5_001_000n, 10_250_000n].map(coins)).toEqual(['100', '5.1', '5', '10.25'])
  })
})
