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

/**
 * Example night at the Mirador, pinned in UTC.
 * This used to be 01:00 on a longitude meridian (UTC−1). Legal Canary time
 * in May is UTC+1, so the same sky now reads 03:00. Keeping the instant
 * leaves the Milky Way where the tour framed it.
 */
export function tourDemoUtcMs(): number {
  return Date.UTC(2027, 4, 8, 2, 0, 0)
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
