import { civilDayStartUtcMs } from '../celestial'

/**
 * Demo spot seeded on first launch: Mirador de Los Andenes (La Palma).
 * Look matches the example framing (valley to the south, Milky Way up).
 */
export const TOUR_DEMO_SPOT = {
  lat: 28.7611,
  lon: -17.8673,
  heightM: 2276,
  bearingDeg: 165,
  pitchDeg: 12,
  zoom: 13.5,
} as const

/** Civil night of the example framing (local at Mirador). */
export const TOUR_DEMO_DATE = '2027-05-08'
export const TOUR_DEMO_LOCAL_HOUR = 1

/** UTC ms for TOUR_DEMO_DATE at TOUR_DEMO_LOCAL_HOUR, civil local at lon. */
export function tourDemoUtcMs(lon: number = TOUR_DEMO_SPOT.lon): number {
  return (
    civilDayStartUtcMs(TOUR_DEMO_DATE, lon) + TOUR_DEMO_LOCAL_HOUR * 3600_000
  )
}

/** ~11 m — same place as rounded UI coords, not a whole cliff neighborhood. */
const SAME_PLACE_EPS = 1e-4

/** True when lat/lon is the tour Mirador (same place). */
export function isSameTourDemoPlace(lat: number, lon: number): boolean {
  return (
    Math.abs(lat - TOUR_DEMO_SPOT.lat) < SAME_PLACE_EPS &&
    Math.abs(lon - TOUR_DEMO_SPOT.lon) < SAME_PLACE_EPS
  )
}

/** Existing personal spot at the tour Mirador, if any. */
export function findExistingTourDemoSpot<
  T extends { lat: number; lon: number },
>(spots: readonly T[]): T | null {
  return spots.find((row) => isSameTourDemoPlace(row.lat, row.lon)) ?? null
}
