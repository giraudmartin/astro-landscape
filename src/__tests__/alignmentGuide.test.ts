import { describe, expect, it } from 'vitest'
import { resizeAlignment, spotMatches } from '../alignmentGuide'

const box = { tolerance: 0.5, vertical: 0.5, offset: 0.5 }
const start = { az: 359.9, alt: 10 }
const end = { az: 0.1, alt: 10.3 }

describe('Find Spot signal', () => {
  const profile = { lat: 0, lon: 0, elevationM: 0, meters: 1000, ...start, horizons: [10, 10, 10] }
  const sky = { azimuthDeg: 0.4, altitudeDeg: 10.3 }
  const guide = { ...box, profile }

  it('includes the frame boundary across north and checks both tolerances', () => {
    expect(spotMatches(start.az, start.alt, guide, sky)).toBe(true)
    expect(spotMatches(start.az, start.alt, guide, { ...sky, azimuthDeg: 0.41 })).toBe(false)
    expect(spotMatches(start.az, start.alt, guide, { ...sky, altitudeDeg: 11.01 })).toBe(false)
    expect(spotMatches(start.az, start.alt, { ...guide, offset: 1 }, sky)).toBe(false)
  })

  it('requires a current profile, a clear foreground and a centre above the interpolated ridge', () => {
    expect(spotMatches(start.az, start.alt, { ...box, profile: null }, sky)).toBe(false)
    expect(spotMatches(start.az, start.alt, { ...box, profile: { ...profile, foregroundBlocked: true } }, sky)).toBe(false)
    expect(spotMatches(start.az, start.alt, { ...box, profile: { ...profile, horizons: [10, 10, 15] } }, sky)).toBe(false)
    expect(spotMatches(start.az, 10.1, guide, sky)).toBe(false)
  })
})

describe('alignment guide handles', () => {
  it('resizes across north without changing the other axis', () => {
    expect(resizeAlignment(box, 1, 0, start, end)).toEqual({ ...box, tolerance: 0.7 })
    expect(resizeAlignment(box, -1, 0, start, end)).toEqual({ ...box, tolerance: 0.3 })
    expect(resizeAlignment(box, 0, 1, start, end)).toEqual({ ...box, vertical: 0.8 })
    expect(resizeAlignment(box, 0, -1, start, end)).toEqual({ ...box, vertical: 0.2 })
  })

  it('keeps the midpoint fixed on corner drags and the size fixed on centre drags', () => {
    expect(resizeAlignment(box, -1, 1, start, end)).toEqual({ tolerance: 0.3, vertical: 0.8, offset: 0.5 })
    expect(resizeAlignment(box, 0, 0, start, end)).toEqual({ ...box, offset: 0.8 })
  })

  it('respects input limits without flipping the frame', () => {
    const far = { az: 15, alt: 45 }
    expect(resizeAlignment(box, 1, -1, start, far)).toEqual({ ...box, tolerance: 5, vertical: 0.05 })
    expect(resizeAlignment(box, 0, 0, start, far).offset).toBe(30)
    expect(resizeAlignment(box, 0, 0, far, start).offset).toBe(0)
  })
})
