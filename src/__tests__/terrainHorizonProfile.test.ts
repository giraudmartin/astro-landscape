import { describe, expect, it } from 'vitest'
import {
  computeHorizonProfile,
  horizonAltitudeAt,
  horizonAltitudeForAzimuth,
  terrainAltitudeDeg,
} from '../terrainHorizonProfile'

describe('terrain horizon profile', () => {
  it('flat sea-level ground dips below the astronomical horizon', () => {
    const alt = horizonAltitudeForAzimuth(
      { sampleElevationMsl: () => 0, eyeEast: 0, eyeNorth: 0, eyeElevationMsl: 2 },
      90,
    )
    expect(alt).toBeLessThan(0)
    expect(alt).toBeGreaterThan(-1)
  })

  it('sees a ridge to the east but not to the west', () => {
    // 1000 m wall from 5 km east onward.
    const input = {
      sampleElevationMsl: (east: number) => (east > 5_000 ? 1_000 : 0),
      eyeEast: 0,
      eyeNorth: 0,
      eyeElevationMsl: 0,
    }
    const east = horizonAltitudeForAzimuth(input, 90)
    const west = horizonAltitudeForAzimuth(input, 270)
    expect(east).toBeCloseTo(terrainAltitudeDeg(1_000, 5_000 * 1.0), 0)
    expect(east).toBeGreaterThan(10)
    expect(west).toBeLessThan(0)
  })

  it('computes 360 azimuths asynchronously and interpolates', async () => {
    const profile = await computeHorizonProfile({
      sampleElevationMsl: (_east, north) => (north > 2_000 ? 500 : 0),
      eyeEast: 0,
      eyeNorth: 0,
      eyeElevationMsl: 0,
      maxDistanceM: 20_000,
    })
    expect(profile).not.toBeNull()
    expect(profile!.length).toBe(360)
    expect(profile![0]).toBeGreaterThan(5)
    expect(profile![180]).toBeLessThan(0)
    expect(horizonAltitudeAt(profile!, 359.5)).toBeCloseTo(
      (profile![359]! + profile![0]!) / 2,
      5,
    )
  })

  it('stops when cancelled', async () => {
    const profile = await computeHorizonProfile({
      sampleElevationMsl: () => 0,
      eyeEast: 0,
      eyeNorth: 0,
      eyeElevationMsl: 0,
      isCancelled: () => true,
    })
    expect(profile).toBeNull()
  })
})
