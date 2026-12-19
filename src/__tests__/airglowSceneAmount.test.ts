import { describe, expect, it } from 'vitest'
import { airglowSceneAmount } from '../skyLighting'

describe('airglowSceneAmount', () => {
  it('gradually fades with local sky brightness, including across class 4', () => {
    const auto = (b: number) => airglowSceneAmount(0, b, false)
    for (let b = 1; b < 8; b++) expect(auto(b)).toBeGreaterThan(auto(b + 1))
    expect(auto(3.5)).toBeCloseTo((auto(3) + auto(4)) / 2)
    expect(auto(9)).toBe(0)
  })

  it('honours manual adjustments, including off and while loading', () => {
    expect(airglowSceneAmount(0.35, 9, true)).toBe(0.35)
    expect(airglowSceneAmount(0, 1, true)).toBe(0)
    expect(airglowSceneAmount(0.7, null, true)).toBe(0.7)
  })

  it('never applies a previous manual preview in auto mode', () => {
    expect(airglowSceneAmount(1, null, false)).toBe(0)
    expect(airglowSceneAmount(1, 2, false)).toBe(airglowSceneAmount(0, 2, false))
  })
})
