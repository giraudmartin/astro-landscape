import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { pitchTape } from '../ViewPitchHud'
import { refractSkyRay } from '../skyRefraction'
import { j2000ToNasaMapDirection } from '../celestialVectors'
import { getNasaCelestialToThreeLocalMatrix } from '../nightSky'
import { j2000ToHorizontal } from '../celestialObjects/position'

const rad = Math.PI / 180

describe('apparent sky', () => {
  it('aligns the M31 catalogue and NASA directions throughout a day', () => {
    for (let hour = 0; hour < 24; hour++) {
      const t = Date.UTC(2026, 11, 14, hour)
      const target = j2000ToHorizontal(0.712319, 41.269056, 57.38, 0, 0, t)
      const ray = j2000ToNasaMapDirection(0.712319, 41.269056)
        .applyMatrix4(getNasaCelestialToThreeLocalMatrix(new Date(t), 57.38, 0))
      const apparent = refractSkyRay(ray.clone())
      expect(Math.asin(apparent.y) / rad).toBeCloseTo(target.altitudeDeg, 6)
      expect((360 + Math.atan2(apparent.x, -apparent.z) / rad) % 360).toBeCloseTo(target.azimuthDeg, 6)
      expect(refractSkyRay(apparent, true).distanceTo(ray)).toBeLessThan(1e-9)
    }
  })

  it('lifts the horizon once and leaves vertical rays stable', () => {
    const ray = refractSkyRay(new Vector3(0, 0, -1))
    expect(Math.asin(ray.y) / rad).toBeCloseTo(0.483, 3)
    expect(refractSkyRay(new Vector3(0, 1, 0)).y).toBe(1)
    expect(refractSkyRay(new Vector3(0, -1, 0)).y).toBe(-1)
  })
})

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
