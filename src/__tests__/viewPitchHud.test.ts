import { describe, expect, it } from 'vitest'
import { pitchTape } from '../ViewPitchHud'

const rad = Math.PI / 180

describe('altitude scale', () => {
  const view = { stageVfovDeg: 10, viewportHeight: 1000, pitchDeg: 9 }
  it('projects the 8° tick below 9° and refines the spacing at high zoom', () => {
    const { ticks } = pitchTape(view)
    expect(ticks.find(t => t.value === 8)?.top).toBeCloseTo(500 * Math.tan(rad / 2) / Math.tan(2.5 * rad))
    const zoom = pitchTape({ ...view, stageVfovDeg: 1 })
    expect(zoom.ticks.some(t => t.value === 8.95)).toBe(true)
    expect(zoom.ticks.length).toBeLessThan(30)
    expect(pitchTape({ ...view, pitchDeg: -0.001 }).label).toBe('0° · horizon')
    expect(pitchTape({ ...view, pitchDeg: 8.903 }).label).toBe('+8.90°')
  })

  it('keeps the shifted panorama horizon on its actual row', () => {
    const { ticks } = pitchTape({ ...view, stripView: {
      projection: 'equirectangular', centerAzDeg: 356, centerTan: 0, pxPerDeg: 40, originShift: 0.05,
    } })
    expect(ticks.find(t => t.value === 0)?.top).toBeCloseTo(50)
  })
})
