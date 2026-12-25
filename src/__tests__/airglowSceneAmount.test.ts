import { afterEach, describe, expect, it, vi } from 'vitest'
import { autoAirglow } from '../skyLighting'
import { loadAppSettings } from '../appSettings'

afterEach(() => vi.unstubAllGlobals())

describe('airglow layers', () => {
  it.each(['airglowGreen', 'airglowRed'] as const)('interpolates %s by Bortle class', key => {
    const auto = (b: number | null) => autoAirglow(b)[key]
    expect(auto(null)).toBe(0)
    expect(auto(9)).toBe(0)
    expect(auto(1)).toBeGreaterThan(auto(2))
    expect(auto(3.5)).toBeCloseTo((auto(3) + auto(4)) / 2)
  })

  it('lets the weaker red emission fade before green', () => {
    expect(autoAirglow(6).airglowGreen).toBeGreaterThan(0)
    expect(autoAirglow(6).airglowRed).toBe(0)
  })

  it('converts the old smoothstep mix and prefers independent saved strengths', () => {
    const immersive = { airglowAmount: 0.8, airglowHue: 0.25 }
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ immersive }) })
    const saved = loadAppSettings().immersive
    expect(saved.airglowGreen).toBeCloseTo(0.675)
    expect(saved.airglowRed).toBeCloseTo(0.125)
    Object.assign(immersive, { airglowGreen: 0, airglowRed: 1.5 })
    expect(loadAppSettings().immersive).toMatchObject({ airglowGreen: 0, airglowRed: 1 })
  })
})
