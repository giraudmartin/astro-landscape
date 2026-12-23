import { describe, expect, it } from 'vitest'
import { suggestedPose } from '../npf'
import { normalizeTimelapsePlan } from '../timelapse'

describe('framing preview', () => {
  it('ignores legacy ISO values without changing exposure settings', () => {
    const plan = normalizeTimelapsePlan({ iso: 6400, aperture: 1.8, poseS: 10 })
    expect(plan).not.toHaveProperty('iso')
    expect(plan).toMatchObject({ aperture: 1.8, poseS: 10 })
  })

  it('suggests a shutter time no longer than the strict NPF limit', () => {
    expect(suggestedPose(6.32)).toBe(6)
    expect(suggestedPose(9.99)).toBe(8)
    expect(suggestedPose(15)).toBe(15)
    expect(suggestedPose(0.7)).toBe(0.6)
    expect(suggestedPose(59.6)).toBe(59)
  })
})
