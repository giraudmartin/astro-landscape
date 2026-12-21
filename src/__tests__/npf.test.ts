import { describe, expect, it } from 'vitest'
import { cameraProfiles } from '../cameraProfiles'
import { frameDriftFactor, npfLimits, pixelPitchUm } from '../npf'
import { DEFAULT_TIMELAPSE_PLAN, normalizeTimelapsePlan } from '../timelapse'

const frame = { lat: 45, focalMm: 20, orientation: 'landscape' as const, crop: 1, frameRollDeg: 0 }
const equator = { yaw: 180, pitch: 45 }
const pole = { yaw: 0, pitch: 45 }
const plan = { ...DEFAULT_TIMELAPSE_PLAN, aperture: 1.8 }

describe('NPF limits', () => {
  it('uses the full formula and distinguishes both thresholds', () => {
    expect(pixelPitchUm(plan, 1)).toBe(6)
    expect(pixelPitchUm(plan, 1.5)).toBe(4)
    const result = npfLimits(plan, frame, equator)!
    expect(result.strict).toBeCloseTo(5.731, 4)
    expect(result.standard).toBeCloseTo(11.462, 4)
    expect(result.level).toBe('over')
    expect(npfLimits({ ...plan, poseS: 10 }, frame, equator)?.level).toBe('standard')
    expect(npfLimits({ ...plan, poseS: 5 }, frame, equator)?.level).toBe('strict')
    expect(npfLimits({ ...plan, support: 'equatorial' }, frame, equator)).toBeNull()
  })

  it('uses the fastest part of the rotated frame, including an equator crossing', () => {
    expect(frameDriftFactor(frame, { yaw: 180, pitch: 32 })).toBe(1)
    const radius = Math.hypot(18, 12)
    expect(frameDriftFactor(frame, pole)).toBeCloseTo(Math.sin(Math.atan(radius / 20)), 8)
    const aim = { yaw: 0, pitch: 22 }
    expect(frameDriftFactor({ ...frame, frameRollDeg: 90 }, aim)).toBeCloseTo(
      frameDriftFactor({ ...frame, orientation: 'portrait' }, aim), 8)
  })

  it('checks intermediate exposures and ignores the current view in motorized mode', () => {
    const path = { ...plan, support: 'motorized' as const, durationMin: 1, intervalS: 20,
      motion: { start: { yaw: 180, pitch: 0 }, end: { yaw: 180, pitch: 80 }, railAz: 90, railCm: 200 } }
    const tele = { ...frame, focalMm: 100 }
    const worst = npfLimits(path, tele, pole)!
    expect(worst.strict).toBeCloseTo(npfLimits(plan, tele, equator)!.strict)
    expect(npfLimits(path, tele, pole, 0)!.strict).toBeGreaterThan(worst.strict)
    expect(npfLimits(path, tele, pole, 2)!.strict).toBeGreaterThan(worst.strict)
  })

  it('restores profiles and keeps unknown cameras editable', () => {
    expect(new Set(cameraProfiles.map(c => c.name)).size).toBe(cameraProfiles.length)
    for (const profile of cameraProfiles) {
      const loaded = normalizeTimelapsePlan({ cameraModel: profile.name, megapixels: 99 })
      expect(loaded.megapixels).toBe(profile.megapixels)
      expect(pixelPitchUm(loaded, 1)).toBeCloseTo(Math.sqrt(profile.width * profile.height / profile.megapixels))
      expect(profile.source).toMatch(/^https:/)
    }
    const fallback = normalizeTimelapsePlan({ cameraModel: 'unknown', megapixels: 33 })
    expect(fallback.cameraModel).toBeUndefined()
    expect(fallback.megapixels).toBe(33)
    expect(fallback.aperture).toBe(2.8)
  })
})
