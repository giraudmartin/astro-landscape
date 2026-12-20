import { describe, expect, it } from 'vitest'
import type { PersonalSpot } from '../personalSpots'
import { nearbyFramingSpot, savedSpotAt } from '../useTripodSavedSpot'

function spot(id: string, lat: number, lon: number): PersonalSpot {
  return {
    id,
    name: id,
    lat,
    lon,
    heightM: 0,
    bearingDeg: 0,
    pitchDeg: 0,
    createdAtIso: '2026-12-17T00:00:00.000Z',
    folderId: null,
    visible: true,
  }
}

describe('savedSpotAt', () => {
  const saved = spot('a', 48.85277791704243, 2.319547608212588)

  it('suggests the nearest spot with framings without attaching the tripod', () => {
    const near = spot('near', saved.lat + 0.0004, saved.lon)
    const far = spot('far', saved.lat + 0.0008, saved.lon)
    const counts = new Map([['near', 2], ['far', 3]])
    const result = nearbyFramingSpot([saved, near, far], saved, counts)
    expect(result?.spot).toBe(near)
    expect(result?.distanceM).toBeCloseTo(44.5, 1)
    expect(savedSpotAt([near, far], saved.lat, saved.lon)).toBeNull()
  })

  it('defaults new captures to the closest spot even when it has no framings', () => {
    const empty = spot('empty', saved.lat + 0.0015, saved.lon)
    const other = spot('other', saved.lat + 0.0025, saved.lon)
    const spots = [other, empty]
    expect(nearbyFramingSpot(spots, saved)?.spot).toBe(empty)
    expect(nearbyFramingSpot(spots, saved, new Map([['other', 1]]))?.spot).toBe(other)
  })

  it('stops suggesting spots beyond 300 metres for browsing and saving', () => {
    const counts = new Map([[saved.id, 2]])
    const at = (m: number) => ({ lat: saved.lat + m / 111320, lon: saved.lon })
    for (const filter of [counts, undefined]) {
      expect(nearbyFramingSpot([saved], at(299), filter)?.spot).toBe(saved)
      expect(nearbyFramingSpot([saved], at(301), filter)).toBeNull()
    }
  })

  it('matches the tripod reloaded from a share link rounded to 1e-5 deg', () => {
    expect(savedSpotAt([saved], 48.85278, 2.31955)?.id).toBe('a')
  })

  it('does not match a spot a few meters away', () => {
    expect(savedSpotAt([saved], 48.85284, 2.31955)).toBeNull()
  })

  it('keeps the opened spot when two spots overlap, but follows a new location', () => {
    const near = spot('b', 48.852781, 2.319551)
    expect(savedSpotAt([saved, near], near.lat, near.lon, saved.id)).toBe(saved)
    const other = spot('c', 49, 3)
    expect(savedSpotAt([saved, other], other.lat, other.lon, saved.id)).toBe(other)
  })

  it('prefers the nearest saved spot', () => {
    const near = spot('b', 48.852781, 2.319551)
    expect(savedSpotAt([saved, near], 48.85278, 2.31955)?.id).toBe('b')
  })
})
