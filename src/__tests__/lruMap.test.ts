import { describe, expect, it } from 'vitest'
import { cacheSetBounded } from '../lruMap'

describe('cacheSetBounded', () => {
  it('evicts oldest when over limit', () => {
    const m = new Map<string, number>()
    cacheSetBounded(m, 'a', 1, 2)
    cacheSetBounded(m, 'b', 2, 2)
    cacheSetBounded(m, 'c', 3, 2)
    expect([...m.keys()]).toEqual(['b', 'c'])
  })

  it('refresh moves key to newest', () => {
    const m = new Map<string, number>()
    cacheSetBounded(m, 'a', 1, 2)
    cacheSetBounded(m, 'b', 2, 2)
    cacheSetBounded(m, 'a', 11, 2)
    cacheSetBounded(m, 'c', 3, 2)
    expect([...m.keys()]).toEqual(['a', 'c'])
    expect(m.get('a')).toBe(11)
  })
})
