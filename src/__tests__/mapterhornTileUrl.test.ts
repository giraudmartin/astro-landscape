import { describe, expect, it } from 'vitest'
import { mapterhornTileUrl } from '../mapterhornTileUrl'

describe('mapterhornTileUrl', () => {
  it('uses the Vite proxy path in development', () => {
    // Vitest runs with import.meta.env.DEV === true.
    expect(mapterhornTileUrl(14, 8882, 9210)).toBe(
      '/__mapterhorn/14/8882/9210.webp',
    )
  })
})
