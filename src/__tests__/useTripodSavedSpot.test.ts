import { describe, expect, it } from 'vitest'
import type { PersonalSpot } from '../personalSpots'
import { savedSpotAt } from '../useTripodSavedSpot'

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
