import { describe, expect, it } from 'vitest'
import { airglowSceneAmount } from '../skyLighting'

describe('airglowSceneAmount', () => {
  it('keeps the saved amount on dark sites', () => {
    expect(airglowSceneAmount(0.7, 1, false)).toBe(0.7)
    expect(airglowSceneAmount(0.7, 3, false)).toBe(0.7)
  })

  it('sends 0 to the sky from Bortle 4 up until the slider moves', () => {
    expect(airglowSceneAmount(0.7, 4, false)).toBe(0)
    expect(airglowSceneAmount(0.7, 9, false)).toBe(0)
  })

  it('keeps a slider value the user set on that site', () => {
    expect(airglowSceneAmount(0.35, 6, true)).toBe(0.35)
    expect(airglowSceneAmount(0, 8, true)).toBe(0)
  })

  it('keeps the saved amount while the Bortle sample is still out', () => {
    expect(airglowSceneAmount(0.7, null, false)).toBe(0.7)
  })
})
