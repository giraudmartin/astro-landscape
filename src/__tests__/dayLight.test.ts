import { describe, expect, it } from 'vitest'
import { moonFractionAt, timelineColor } from '../dayLight'

describe('timeline sky colors', () => {
  it('stays dark below the lunar horizon or at new moon', () => {
    expect(timelineColor(-31, -13, 1)).toBe('#12192c')
    expect(timelineColor(-18, 60, 0)).toBe('#12192c')
  })

  it('dims steadily through twilight with the Moon already high', () => {
    for (const fraction of [0, 0.58, 1]) {
      const channels = (sun: number) =>
        timelineColor(sun, 64.9, fraction).slice(1).match(/../g)!.map(hex => parseInt(hex, 16))
      let previous = channels(-5)
      for (let sun = -5.5; sun >= -19; sun -= 0.5) {
        const current = channels(sun)
        current.forEach((value, i) => expect(value).toBeLessThanOrEqual(previous[i]!))
        previous = current
      }
    }
  })

  it('brightens as the Moon rises and its illuminated fraction increases', () => {
    const blue = (alt: number, fraction: number) =>
      parseInt(timelineColor(-25, alt, fraction).slice(-2), 16)
    const crescent = moonFractionAt(Date.parse('2027-05-07T23:37Z'))
    const full = moonFractionAt(Date.parse('2027-05-20T23:37Z'))
    expect(blue(50, full)).toBeGreaterThan(blue(50, crescent))
    expect(blue(50, full)).toBeGreaterThan(blue(5, full))
  })

  it('keeps daylight independent of moonlight', () => {
    expect(timelineColor(15, 70, 1)).toBe(timelineColor(15, -20, 0))
  })
})
