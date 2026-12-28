import { describe, expect, it } from 'vitest'
import { adjust, distance, elongation, fraction, freeSample } from '../lunarLab/geometry'
import { sunDirectionFromAltAz } from '../skyDome'

describe('lunar simulator', () => {
  const scene = { moon: 32, sun: -3, angle: 139, km: 384400, right: false }
  it('keeps both directions consistent when dragging any slider', () => {
    for (const moon of [0, 22, 89.9]) {
      for (const angle of [0, .1, 30, 90, 139, 179, 180]) {
        const adjusted = adjust({ ...scene, moon }, { angle })
        for (const g of [adjusted, adjust(adjusted, { sun: 45 }), adjust(adjusted, { moon: 0 })]) {
          const sample = freeSample(g, 0)
          const a = sunDirectionFromAltAz(sample.altitudeApparentDeg, sample.azimuthDeg)
          const b = sunDirectionFromAltAz(sample.sunAltitudeDeg, sample.sunAzimuthDeg)
          expect(a.angleTo(b) * 180 / Math.PI).toBeCloseTo(g.angle, 5)
        }
      }
    }
  })
  it('converts angular diameter and illuminated fraction in both directions', () => {
    expect(distance(freeSample(scene, 0).angularDiameterDeg)).toBeCloseTo(scene.km)
    for (const pct of [0, 5, 50, 93, 100]) expect(fraction(elongation(pct)) * 100).toBeCloseTo(pct)
  })
})
