import { objectHorizontalAt } from './celestialObjects/position'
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
}
export type AlignmentQuery = {
  site: AlignmentSite
  object: CelestialObject
  start: number
  end: number // exclusive
  tolerance: number
  offset: number
  vertical: number
  light: 'any' | 'night' | 'blue' | 'dark'
}
export type AlignmentHit = {
  utc: number
  deltaAz: number
  above: number
  sun: number
}
export type AlignmentUpdate = { progress: number; hits?: AlignmentHit[] }

/** Sample the same curved surface used to place the reticle, across the search cone. */
export function sampleAlignmentHorizon(
  ground: (east: number, north: number) => number,
  eye: { x: number; y: number; z: number },
  az: number, meters: number, radius: number,
) {
  const rad = az * Math.PI / 180
  const dx = Math.sin(rad)
  const dn = Math.cos(rad)
  const slope = (d: number) => (ground(eye.x + dx * d, -eye.z + dn * d) - eye.y) / d
  let highest = slope(meters)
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
  const { site, object, tolerance, offset, vertical, start, end } = q
  const { lat, lon, elevationM, az, alt, horizons } = site
  const hits: AlignmentHit[] = []
  if (site.foregroundBlocked) return hits
  let best: AlignmentHit | undefined
  let score = Infinity
  let lastProgress = 0

  function consider(utc: number, deltaAz: number, above: number) {
    if (Math.abs(deltaAz) > tolerance || Math.abs(above - offset) > vertical) return false
    const index = Math.max(0, Math.min(horizons.length - 1,
      (deltaAz / tolerance + 1) * (horizons.length - 1) / 2))
    const i = Math.floor(index)
    const a = horizons[i]!
    const horizon = a + ((horizons[i + 1] ?? a) - a) * (index - i)
    if (above + alt < horizon) return false
    const sun = sunAltitudeDegAt(lat, lon, elevationM, utc)
    if (!visibleLight(q.light, sun)) return false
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
    hits.push(best)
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
    const gap = Math.max(crossTrack, Math.abs(above - offset) - vertical)
    // Conservative 0.5°/minute approach speed, down to 5s inside the box.
    utc += Math.max(5, Math.min(600, Math.floor(gap * 120))) * 1000
    const fraction = (utc - start) / (end - start)
    if (fraction - lastProgress >= 0.02 && fraction < 1) {
      progress?.(fraction)
      lastProgress = fraction
    }
  }
  finish()
  return hits
}
