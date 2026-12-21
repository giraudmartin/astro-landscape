import { describe, expect, it } from 'vitest'
import { suggestedPose } from '../npf'
import { normalizeTimelapsePlan } from '../timelapse'

describe('framing preview', () => {
  it('keeps older plans usable and bounds ISO', () => {
    expect(normalizeTimelapsePlan({}).iso).toBe(1600)
    expect(normalizeTimelapsePlan({ iso: 6400 }).iso).toBe(6400)
    expect(normalizeTimelapsePlan({ iso: -3 }).iso).toBe(25)
  })

  it('suggests a shutter time no longer than the strict NPF limit', () => {
    expect(suggestedPose(6.32)).toBe(6)
    expect(suggestedPose(9.99)).toBe(8)
    expect(suggestedPose(15)).toBe(15)
    expect(suggestedPose(0.7)).toBe(0.6)
    expect(suggestedPose(59.6)).toBe(59)
  })
})
