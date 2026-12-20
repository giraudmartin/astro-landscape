import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getImmersiveView,
  subscribeImmersiveView,
  type ImmersiveViewSnapshot,
} from './immersiveViewBridge'
import type { PersonalSpot } from './personalSpots'

/**
 * Share links round the tripod to 1e-5 deg (about 1 m), so a reloaded 3D view
 * sits next to its saved spot, not on it. Within this radius it is the same spot.
 */
export const SAME_SPOT_M = 3

const M_PER_DEG = 111_320
const FRAMING_SEARCH_M = 300

export function tripodDistanceM(row: { lat: number; lon: number }, lat: number, lon: number, cosLat = Math.cos(lat * Math.PI / 180)) {
  const deltaLon = ((row.lon - lon + 540) % 360) - 180
  return Math.hypot(row.lat - lat, deltaLon * cosLat) * M_PER_DEG
}

/** Browsing supplies counts to skip empty spots. New captures can use any saved spot. */
export function nearbyFramingSpot(
  spots: readonly PersonalSpot[],
  position: { lat: number; lon: number },
  counts?: ReadonlyMap<string, number>,
) {
  const { lat, lon } = position
  const cosLat = Math.cos(lat * Math.PI / 180)
  let best: { spot: PersonalSpot; distanceM: number } | null = null
  for (const spot of spots) {
    if (counts && !counts.get(spot.id)) continue
    const distanceM = tripodDistanceM(spot, lat, lon, cosLat)
    if (distanceM <= FRAMING_SEARCH_M && (!best || distanceM < best.distanceM)) {
      best = { spot, distanceM }
    }
  }
  return best
}

export function savedSpotAt(
  spots: readonly PersonalSpot[],
  lat: number,
  lon: number,
  preferredId?: string | null,
): PersonalSpot | null {
  const cosLat = Math.cos((lat * Math.PI) / 180)
  let best: PersonalSpot | null = null
  let bestM = SAME_SPOT_M
  for (const row of spots) {
    const d = tripodDistanceM(row, lat, lon, cosLat)
    if (row.id === preferredId && d <= SAME_SPOT_M) return row
    if (d <= bestM) {
      best = row
      bestM = d
    }
  }
  return best
}

/** Live tripod lat / lon while `enabled` (spot relocation readout). */
export function useTripodPosition(enabled: boolean): { lat: number; lon: number } | null {
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null)

  useEffect(() => {
    if (!enabled) {
      setPos(null)
      return
    }
    const sync = (view: ImmersiveViewSnapshot | null) => {
      setPos((prev) => {
        if (!view) return null
        if (prev && Math.abs(prev.lat - view.lat) < 1e-7 && Math.abs(prev.lon - view.lon) < 1e-7) {
          return prev
        }
        return { lat: view.lat, lon: view.lon }
      })
    }
    sync(getImmersiveView())
    return subscribeImmersiveView(sync)
  }, [enabled])

  return pos
}

/**
 * Saved spot under the immersive tripod, or null. The bridge publishes at up
 * to 10 Hz while walking; state only changes when the match itself changes.
 */
export function useTripodSavedSpot(
  spots: readonly PersonalSpot[],
  enabled: boolean,
  preferredId?: string | null,
): PersonalSpot | null {
  const spotsRef = useRef(spots)
  spotsRef.current = spots
  const [matchId, setMatchId] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      setMatchId(null)
      return
    }
    const sync = (view: ImmersiveViewSnapshot | null) => {
      const id = view ? (savedSpotAt(spotsRef.current, view.lat, view.lon, preferredId)?.id ?? null) : null
      setMatchId((prev) => (prev === id ? prev : id))
    }
    sync(getImmersiveView())
    return subscribeImmersiveView(sync)
  }, [enabled, spots, preferredId])

  return useMemo(
    () => (matchId ? (spots.find((row) => row.id === matchId) ?? null) : null),
    [matchId, spots],
  )
}
