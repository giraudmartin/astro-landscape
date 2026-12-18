import { Body, Illumination, MoonPhase } from 'astronomy-engine'
import { bodyToHorizontal, objectHorizontalAt } from './celestialObjects/position'
import type { CelestialObject } from './celestialObjects/types'
import { sunAltitudeDegAt } from './solarPosition'

export type AlignmentSite = {
  lat: number
  lon: number
  elevationM: number
  az: number
  alt: number
  meters: number
  horizons: number[]
  foregroundBlocked?: boolean
  visibleSurface?: { lat: number; lon: number }
}
export type AlignmentQuery = {
  site: AlignmentSite
  object: CelestialObject
  start: number
  end: number // exclusive
  tolerance: number
  offset: number
  vertical: number
  minMoonIlluminationPct?: number
  maxMoonIlluminationPct?: number
  minMoonSeparationDeg?: number
  moonBelowOnly?: boolean
  light: 'any' | 'night' | 'blue' | 'dark'
}
type Candidate = {
  utc: number
  deltaAz: number
  above: number
  sun: number
}
export type AlignmentHit = Candidate & {
  illuminationFraction: number
  waxing: boolean
  moonBelow: boolean
  moonSeparationDeg: number | null
}
export type AlignmentWindow = Pick<AlignmentQuery, 'offset' | 'vertical' | 'tolerance'>
export type AlignmentDiagnostic =
  | { reason: 'azimuth' | 'relief' | 'light' | 'moon' }
  | { reason: 'low' | 'high'; above: number; gap: number }
export type AlignmentUpdate = { progress: number; hits?: AlignmentHit[]; diagnostic?: AlignmentDiagnostic }

/** Sample the same curved surface used to place the reticle, across the search cone. */
export function sampleAlignmentHorizon(
  ground: (east: number, north: number) => number,
  eye: { x: number; y: number; z: number },
  az: number, meters: number, radius: number,
  detailedTarget = false,
) {
  const rad = az * Math.PI / 180
  const dx = Math.sin(rad)
  const dn = Math.cos(rad)
  const slope = (d: number) => (ground(eye.x + dx * d, -eye.z + dn * d) - eye.y) / d
  let highest = slope(meters)
  // The main sweep steps by up to 250 m at long range. Sample the summit
  // at mesh spacing too, so a narrow ridge in front of it can block a hit.
  if (detailedTarget) {
    for (let offset = 5; offset <= 1000; offset += offset < 500 ? 5 : 20) {
      if (meters > offset) highest = Math.max(highest, slope(meters - offset))
      if (meters + offset <= radius) highest = Math.max(highest, slope(meters + offset))
    }
  }
  for (let d = 1; d <= radius; d += Math.max(1, Math.min(250, d * 0.008))) {
    highest = Math.max(highest, slope(d))
  }
  return Math.atan(highest) * 180 / Math.PI
}

function visibleLight(light: AlignmentQuery['light'], sun: number) {
  if (light === 'night') return sun <= -18
  if (light === 'dark') return sun <= -6
  if (light === 'blue') return sun >= -8 && sun <= -4
  return true
}

/** One closest visible centre per continuous passage. All times are UTC. */
export function findAlignments(q: AlignmentQuery, progress?: (fraction: number) => void) {
  return searchAlignments(q, progress).hits
}

export function searchAlignments(q: AlignmentQuery, progress?: (fraction: number) => void):
  { hits: AlignmentHit[]; diagnostic?: AlignmentDiagnostic } {
  const { site, object, tolerance, offset, vertical, start, end } = q
  const { lat, lon, elevationM, az, alt, horizons } = site
  const hits: AlignmentHit[] = []
  if (site.foregroundBlocked) return { hits, diagnostic: { reason: 'relief' } }
  // Keep the last filter reached by any sample, independent of traversal order.
  let closestAbove: number | undefined
  let inWindow = false
  let clearsTerrain = false
  let matchesLight = false
  const targetIsMoon = object.type === 'moon'
  const rad = Math.PI / 180
  function moonPosition(utc: number, deltaAz: number, above: number) {
    if (targetIsMoon) return { moonBelow: alt + above < 0, moonSeparationDeg: null }
    const moon = bodyToHorizontal(Body.Moon, lat, lon, elevationM, utc)
    const a = (alt + above) * rad
    const b = moon.altitudeDeg * rad
    const dot = Math.sin(a) * Math.sin(b) +
      Math.cos(a) * Math.cos(b) * Math.cos((az + deltaAz - moon.azimuthDeg) * rad)
    return {
      moonBelow: moon.altitudeDeg < 0,
      moonSeparationDeg: Math.acos(Math.max(-1, Math.min(1, dot))) / rad,
    }
  }
  let best: Candidate | undefined
  let score = Infinity
  let lastProgress = 0

  function consider(utc: number, deltaAz: number, above: number) {
    if (Math.abs(deltaAz) > tolerance) return false
    if (closestAbove == null || Math.abs(above - offset) < Math.abs(closestAbove - offset)) closestAbove = above
    if (Math.abs(above - offset) > vertical) return false
    inWindow = true
    const index = Math.max(0, Math.min(horizons.length - 1,
      (deltaAz / tolerance + 1) * (horizons.length - 1) / 2))
    const i = Math.floor(index)
    const a = horizons[i]!
    const horizon = a + ((horizons[i + 1] ?? a) - a) * (index - i)
    if (above + alt < horizon) return false
    clearsTerrain = true
    const sun = sunAltitudeDegAt(lat, lon, elevationM, utc)
    if (!visibleLight(q.light, sun)) return false
    matchesLight = true
    // Filter before ranking so a nearby valid instant can still win the pass.
    if (q.minMoonIlluminationPct != null || q.maxMoonIlluminationPct != null) {
      const pct = Illumination(Body.Moon, new Date(utc)).phase_fraction * 100
      if (pct < (q.minMoonIlluminationPct ?? 0) || pct > (q.maxMoonIlluminationPct ?? 100)) return false
    }
    if (!targetIsMoon && (q.moonBelowOnly || q.minMoonSeparationDeg != null)) {
      const moon = moonPosition(utc, deltaAz, above)
      if (q.moonBelowOnly && !moon.moonBelow) return false
      if (q.minMoonSeparationDeg != null && moon.moonSeparationDeg! < q.minMoonSeparationDeg) return false
    }
    const error = (deltaAz / tolerance) ** 2 + ((above - offset) / vertical) ** 2
    if (error < score) {
      best = { utc, deltaAz, above, sun }
      score = error
    }
    return true
  }
  function finish() {
    if (!best) return
    const center = best.utc
    for (let t = Math.max(start, center - 5000); t < end && t <= center + 5000; t += 1000) {
      const p = objectHorizontalAt(object, lat, lon, elevationM, t)
      if (p) consider(t, ((p.azimuthDeg - az + 540) % 360) - 180, p.altitudeDeg - alt)
    }
    const date = new Date(best.utc)
    hits.push({
      ...best,
      ...moonPosition(best.utc, best.deltaAz, best.above),
      illuminationFraction: Illumination(Body.Moon, date).phase_fraction,
      waxing: MoonPhase(date) < 180,
    })
    best = undefined
    score = Infinity
  }

  for (let utc = start; utc < end;) {
    const pos = objectHorizontalAt(object, lat, lon, elevationM, utc)
    if (!pos) break
    const deltaAz = ((pos.azimuthDeg - az + 540) % 360) - 180
    const above = pos.altitudeDeg - alt
    if (!consider(utc, deltaAz, above)) finish()
    // Lower bound on angular distance to the acceptable box. Scale azimuth
    // near the zenith, where even a slow transit can cover many degrees of az.
    const azGap = Math.max(0, Math.abs(deltaAz) - tolerance)
    const crossTrack = Math.asin(Math.cos(pos.altitudeDeg * Math.PI / 180) *
      Math.sin(Math.min(90, azGap) * Math.PI / 180)) * 180 / Math.PI
    // Until we have a height in the horizontal band, do not jump over a
    // narrow azimuth crossing just because the object is far above/below it.
    const gap = closestAbove == null ? crossTrack : Math.max(crossTrack, Math.abs(above - offset) - vertical)
    // Conservative 0.5°/minute approach speed, down to 5s inside the box.
    utc += Math.max(5, Math.min(600, Math.floor(gap * 120))) * 1000
    const fraction = (utc - start) / (end - start)
    if (fraction - lastProgress >= 0.02 && fraction < 1) {
      progress?.(fraction)
      lastProgress = fraction
    }
  }
  finish()
  if (hits.length) return { hits }
  if (inWindow) return { hits, diagnostic: { reason: matchesLight ? 'moon' : clearsTerrain ? 'light' : 'relief' } }
  if (closestAbove == null) return { hits, diagnostic: { reason: 'azimuth' } }
  return { hits, diagnostic: {
    reason: closestAbove < offset ? 'low' : 'high',
    above: closestAbove,
    gap: Math.abs(closestAbove - offset) - vertical,
  } }
}
