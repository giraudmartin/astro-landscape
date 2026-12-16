/**
 * Sun / Moon rise-set azimuths for the docked map, with the time the body
 * actually clears (or drops behind) the terrain horizon. The terrain side is
 * a per-azimuth altitude profile from DEM height samples (never meshes);
 * this module only scans the body track against it.
 */

import { Body, Equator, Horizon, Observer, SearchRiseSet } from 'astronomy-engine'
import { civilDayStartUtcMs, ensureGalacticCenterStar } from './celestial'

export type DockSkyBody = 'sun' | 'moon' | 'gc'
export type CrossingKind = 'rise' | 'set'

export type SkyPosition = { altitudeDeg: number; azimuthDeg: number }

export type FlatCrossing = {
  body: 'sun' | 'moon'
  kind: CrossingKind
  utcMs: number
  azimuthDeg: number
}

export type ObserverSite = { lat: number; lon: number; elevationM: number }

/** Upper-limb offset: rise / set are when the top edge meets the horizon. */
const SEMI_DIAMETER_DEG = { sun: 0.267, moon: 0.259 } as const
const SCAN_STEP_MS = 2 * 60_000
const SCAN_BEFORE_MS = 4 * 3600_000
const SCAN_AFTER_MS = 4 * 3600_000
const REFINE_MS = 15_000

function bodyOf(body: DockSkyBody): Body {
  if (body === 'sun') return Body.Sun
  if (body === 'moon') return Body.Moon
  ensureGalacticCenterStar()
  return Body.Star1
}

function observerOf(site: ObserverSite): Observer {
  return new Observer(site.lat, site.lon, site.elevationM / 1000)
}

/** Apparent (refracted) topocentric altitude / azimuth. */
export function skyPositionAt(
  body: DockSkyBody,
  site: ObserverSite,
  utcMs: number,
  observer = observerOf(site),
): SkyPosition {
  const at = new Date(utcMs)
  const eq = Equator(bodyOf(body), at, observer, true, true)
  const horiz = Horizon(at, observer, eq.ra, eq.dec, 'normal')
  return { altitudeDeg: horiz.altitude, azimuthDeg: horiz.azimuth }
}

/**
 * Flat-horizon rise / set for the civil day, searched from the same starts as
 * the timeline (`buildDayInfo`) so both show the same times.
 */
export function flatCrossings(date: string, site: ObserverSite): FlatCrossing[] {
  const observer = observerOf(site)
  const searchFrom = civilDayStartUtcMs(date, { lat: site.lat, lon: site.lon }) - 3 * 3600_000
  const searches: Array<[FlatCrossing['body'], CrossingKind, number]> = [
    ['sun', 'rise', searchFrom],
    ['sun', 'set', searchFrom + 6 * 3600_000],
    ['moon', 'rise', searchFrom],
    ['moon', 'set', searchFrom + 2 * 3600_000],
  ]
  const out: FlatCrossing[] = []
  for (const [body, kind, from] of searches) {
    const found = SearchRiseSet(bodyOf(body), observer, kind === 'rise' ? 1 : -1, new Date(from), 1.2)
    if (!found) continue
    const utcMs = found.date.getTime()
    out.push({ body, kind, utcMs, azimuthDeg: skyPositionAt(body, site, utcMs, observer).azimuthDeg })
  }
  return out
}

/**
 * When the body's upper limb crosses the terrain horizon near a flat-horizon
 * event: first clearing for a rise, last disappearance for a set. Null when
 * the terrain hides it for the whole window around the event.
 */
export function reliefCrossingUtcMs(
  crossing: FlatCrossing,
  site: ObserverSite,
  terrainAltitudeAt: (azimuthDeg: number) => number,
): number | null {
  const observer = observerOf(site)
  const semi = SEMI_DIAMETER_DEG[crossing.body]
  const clearance = (utcMs: number) => {
    const pos = skyPositionAt(crossing.body, site, utcMs, observer)
    return pos.altitudeDeg + semi - terrainAltitudeAt(pos.azimuthDeg)
  }
  const start = crossing.utcMs - SCAN_BEFORE_MS
  const end = crossing.utcMs + SCAN_AFTER_MS
  const refine = (below: number, above: number) => {
    let lo = below
    let hi = above
    while (Math.abs(hi - lo) > REFINE_MS) {
      const mid = (lo + hi) / 2
      if (clearance(mid) >= 0) hi = mid
      else lo = mid
    }
    return Math.round(hi)
  }
  if (crossing.kind === 'rise') {
    let prevT = start
    let prev = clearance(prevT)
    for (let t = start + SCAN_STEP_MS; t <= end; t += SCAN_STEP_MS) {
      const cur = clearance(t)
      if (prev < 0 && cur >= 0) return refine(prevT, t)
      prevT = t
      prev = cur
    }
    return null
  }
  let nextT = end
  let next = clearance(nextT)
  for (let t = end - SCAN_STEP_MS; t >= start; t -= SCAN_STEP_MS) {
    const cur = clearance(t)
    if (cur >= 0 && next < 0) return refine(nextT, t)
    nextT = t
    next = cur
  }
  return null
}
