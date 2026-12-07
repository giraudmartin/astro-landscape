import { describe, expect, it } from 'vitest'
import {
  horizontalFovDegFromFocalMm,
  verticalFovDegFromFocalMm,
} from '../lensFov'
import { buildPanoramaShotPlan } from '../panoShotPlan'
import { normalizePanoramaProjectionMode } from '../panorama'

function lens(
  focalMm: number,
  orientation: 'landscape' | 'portrait',
) {
  return {
    acrossDeg: horizontalFovDegFromFocalMm(focalMm, orientation),
    downDeg: verticalFovDegFromFocalMm(focalMm, orientation),
  }
}

describe('normalizePanoramaProjectionMode', () => {
  it('maps spherical and opticalDense onto optical', () => {
    expect(normalizePanoramaProjectionMode('spherical')).toBe('optical')
    expect(normalizePanoramaProjectionMode('opticalDense')).toBe('optical')
    expect(normalizePanoramaProjectionMode('optical')).toBe('optical')
    expect(normalizePanoramaProjectionMode('nope')).toBe('optical')
  })
})

describe('buildPanoramaShotPlan', () => {
  it('20 mm landscape, 180° up to +45°, 30%: 3 frames, step 60.9°, tilt +18.5°', () => {
    const plan = buildPanoramaShotPlan({
      azimuthDeg: 0,
      widthDeg: 180,
      loAltDeg: -8,
      hiAltDeg: 45,
      overlapPercent: 30,
      ...lens(20, 'landscape'),
    })
    expect(plan.total).toBe(3)
    expect(plan.rows).toHaveLength(1)
    expect(plan.hasGap).toBe(false)
    const row = plan.rows[0]!
    expect(row.count).toBe(3)
    expect(row.tiltDeg).toBeCloseTo(18.5, 5)
    expect(row.stepDeg).toBeCloseTo(60.9033, 3)
    expect(row.actualOverlapPercent).toBeCloseTo(30, 5)
    expect(row.fromDeg).toBeCloseTo(29.0967, 3)
    expect(row.toDeg).toBeCloseTo(150.9033, 3)
    expect(plan.head.pitchStartDeg).toBeCloseTo(18.5, 5)
    expect(plan.head.pitchEndDeg).toBeCloseTo(18.5, 5)
    expect(plan.head.yawStartDeg).toBeCloseTo(row.fromDeg, 5)
    expect(plan.head.yawEndDeg).toBeCloseTo(row.toDeg, 5)
    expect(plan.shots.map((shot) => shot.index)).toEqual([1, 2, 3])
  })

  it('20 mm landscape, 360° up to +90°, 30%: two rows, circle closes, overlap grows', () => {
    const plan = buildPanoramaShotPlan({
      azimuthDeg: 10,
      widthDeg: 360,
      loAltDeg: -8,
      hiAltDeg: 90,
      overlapPercent: 30,
      ...lens(20, 'landscape'),
    })
    expect(plan.rows).toHaveLength(2)
    expect(plan.total).toBe(11)
    expect(plan.hasGap).toBe(false)

    const low = plan.rows[0]!
    expect(low.index).toBe(1)
    expect(low.tiltDeg).toBeCloseTo(19.3254, 3)
    expect(low.count).toBe(6)
    expect(low.stepDeg).toBeCloseTo(60, 5)
    expect(low.fromDeg).toBeCloseTo(10, 5)
    expect(low.toDeg).toBeCloseTo(310, 5)
    expect(low.actualOverlapPercent).toBeGreaterThan(30)
    expect(low.actualOverlapPercent).toBeCloseTo(31.2614, 3)
    expect(low.count * low.stepDeg).toBeCloseTo(360, 5)

    const high = plan.rows[1]!
    expect(high.tiltDeg).toBeCloseTo(62.6746, 3)
    expect(high.count).toBe(5)
    expect(high.stepDeg).toBeCloseTo(72, 5)
    expect(high.actualOverlapPercent).toBeCloseTo(42.8356, 3)
    expect(high.spanDeg).toBeGreaterThan(low.spanDeg)

    // Top row is shot first (motorized head), bottom row last.
    expect(plan.head.pitchStartDeg).toBeCloseTo(high.tiltDeg, 5)
    expect(plan.head.pitchEndDeg).toBeCloseTo(low.tiltDeg, 5)
    expect(plan.head.yawStartDeg).toBeCloseTo(10, 5)
    expect(plan.head.yawEndDeg).toBeCloseTo(310, 5)
    expect(plan.shots[0]?.row).toBe(0)
    expect(plan.shots[0]?.pitchDeg).toBeCloseTo(high.tiltDeg, 5)
    expect(plan.shots[plan.shots.length - 1]?.pitchDeg).toBeCloseTo(low.tiltDeg, 5)
  })

  it('14 mm portrait, 180° up to +45°, 30%: the short side is across, 3 frames', () => {
    const plan = buildPanoramaShotPlan({
      azimuthDeg: 0,
      widthDeg: 180,
      loAltDeg: -8,
      hiAltDeg: 45,
      overlapPercent: 30,
      ...lens(14, 'portrait'),
    })
    expect(plan.rows).toHaveLength(1)
    expect(plan.total).toBe(3)
    const row = plan.rows[0]!
    expect(row.tiltDeg).toBeCloseTo(18.5, 5)
    expect(row.stepDeg).toBeCloseTo(58.9524, 3)
    expect(row.actualOverlapPercent).toBeCloseTo(30, 5)
    expect(row.spanDeg).toBeCloseTo(84.2177, 3)
    expect(plan.hasGap).toBe(false)
  })

  it('keeps row spacing and stays inside ±89° when a tiny lens would pass the pole', () => {
    const plan = buildPanoramaShotPlan({
      azimuthDeg: 0,
      widthDeg: 90,
      loAltDeg: -40,
      hiAltDeg: 90,
      acrossDeg: 12,
      downDeg: 1,
      overlapPercent: 30,
    })
    const tilts = plan.rows.map((row) => row.tiltDeg)
    expect(Math.max(...tilts)).toBeLessThanOrEqual(89)
    expect(Math.min(...tilts)).toBeGreaterThanOrEqual(-89)
    const step = plan.stepPitchDeg
    for (let i = 1; i < tilts.length; i += 1) {
      expect(tilts[i]! - tilts[i - 1]!).toBeCloseTo(step, 6)
    }
    expect(tilts[tilts.length - 1]).toBeCloseTo(89, 5)
    expect(tilts[0]).toBeCloseTo(-40.5, 5)
  })
})
