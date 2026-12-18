import { EARTH_RADIUS_M } from './globeConstants'
import { landscapeOffset, type GroundPoint } from './landscapeTarget'
import type { HorizontalPosition } from './celestialObjects/types'
import type { AlignmentWindow } from './alignmentSearch'

export type SpotWindow = AlignmentWindow
export type SpotBand = { inner: number; outer: number; left: number; right: number }
export type SpotPreview = {
  rangeM: number
  bands: SpotBand[]
  partial: boolean
  bearing: number
  turn: number
  lonScale: number
}

export const spotLimits = {
  startM: 50, minRangeM: 30_000, stepM: 10_000, maxTargetM: 300_000,
} as const
const { minRangeM: localRange, stepM } = spotLimits
const corridorRange = (distance: number) => Math.max(localRange, Math.ceil(distance / stepM) * stepM + stepM)
export const maxCorridorRangeM = corridorRange(spotLimits.maxTargetM)
const rad = Math.PI / 180
const lanes = 5

/** Trace only the exposed perimeter, including holes. Each corner has one
 * crosswise neighbour and one radial neighbour. On a shared ray, adjacent
 * sorted endpoint pairs delimit the portions covered on just one side. */
export function spotContours(bands: SpotBand[]) {
  const corners: [distance: number, angle: number][] = []
  const rays = new Map<number, number[]>()
  function add(distance: number, angle: number) {
    let ray = rays.get(angle)
    if (!ray) rays.set(angle, ray = [])
    ray.push(corners.length)
    corners.push([distance, angle])
  }
  for (const { inner, outer, left, right } of bands) {
    add(inner, left)
    add(inner, right)
    add(outer, left)
    add(outer, right)
  }
  const radial = new Int32Array(corners.length)
  for (const ray of rays.values()) {
    ray.sort((a, b) => corners[a]![0] - corners[b]![0])
    for (let i = 0; i < ray.length; i++) radial[ray[i]!] = ray[i ^ 1]!
  }
  const rings = []
  for (let start = 0; start < corners.length; start += 2) {
    if (radial[start] === -1) continue
    const ring: [number, number][] = []
    let i = start
    do {
      // The distance was sampled at the middle of this cross-section.
      // Connect adjacent samples there instead of outlining rectangular
      // strips. Keep the actual corners on exposed sides and around gaps.
      const a = corners[i]!
      const b = corners[i ^ 1]!
      const next = radial[i ^ 1]!
      const exposedA = corners[radial[i]! ^ 1]![1] === b[1]
      const exposedB = corners[next ^ 1]![1] === a[1]
      if (exposedA) ring.push(a)
      if (!exposedA || !exposedB) ring.push([a[0], (a[1] + b[1]) / 2])
      if (exposedB) ring.push(b)
      radial[i & ~1] = -1
      i = next
    } while (i !== start)
    rings.push(ring)
  }
  return rings
}

/** Approximate azimuth/height agreement only. No line-of-sight claim. */
export function spotCorridor(
  origin: GroundPoint, target: GroundPoint, eyeHeight: number,
  height: (east: number, north: number) => number,
  sky: (lat: number, lon: number, elevation: number) => HorizontalPosition | null,
  box: SpotWindow,
): SpotPreview | null {
  const { east, north } = landscapeOffset(origin, target)
  // Anchor the extent to the loaded region, not each camera movement. Allow
  // room to explore beyond the tripod without invalidating heatmaps on a walk.
  const distance = Math.hypot(east, north)
  if (!Number.isFinite(distance) || distance > spotLimits.maxTargetM) return null
  const rangeM = corridorRange(distance)
  const summit = height(east, north)
  const lonScale = 111320 * Math.cos(origin.lat * rad)
  if (!Number.isFinite(summit) || lonScale < 1) return null
  const start = sky(target.lat, target.lon, summit)
  if (!start) return null
  const bearing = (start.azimuthDeg + 180) * rad
  // Approximate the sky's spatial variation across the search radius with two
  // ephemeris calls, wrapping north. Avoid thousands of Moon calculations.
  const end = sky(target.lat + Math.cos(bearing) * rangeM / 111320,
    target.lon + Math.sin(bearing) * rangeM / lonScale, summit)
  if (!end || !Number.isFinite(bearing + end.azimuthDeg + end.altitudeDeg + start.altitudeDeg)) return null
  const turn = ((end.azimuthDeg - start.azimuthDeg + 540) % 360 - 180) * rad / rangeM
  const bands: SpotBand[] = []
  let partial = false
  const width = 2 * box.tolerance * rad / lanes
  const errors = new Float64Array(lanes).fill(NaN)
  const active: (SpotBand | undefined)[] = []
  let last = 0
  // Sweep across the corridor at each range, independently of map zoom.
  for (let d: number = spotLimits.startM; ;) {
    const altitude = start.altitudeDeg + (end.altitudeDeg - start.altitudeDeg) * d / rangeM
    for (let lane = 0; lane < lanes; lane++) {
      const left = lane * width - box.tolerance * rad
      const right = (lane + 1) * width - box.tolerance * rad
      const previous = errors[lane]!
      const open = active[lane]
      const angle = bearing + turn * d + (left + right) / 2
      const ground = height(east + d * Math.sin(angle), north + d * Math.cos(angle))
      const targetAlt = Math.atan2(summit - ground - eyeHeight - d * d / (2 * EARTH_RADIUS_M), d) / rad
      const error = altitude - targetAlt - box.offset
      if (!Number.isFinite(error)) partial = true
      // Clip each radial segment against both tolerance boundaries, even
      // if the two samples straddle an extremely narrow compatible interval.
      if (Number.isFinite(previous + error) &&
          Math.min(previous, error) <= box.vertical && Math.max(previous, error) >= -box.vertical) {
        const crossing = (value: number) => last + (d - last) * (value - previous) / (error - previous)
        const inner = Math.abs(previous) <= box.vertical ? last : crossing(Math.sign(previous) * box.vertical)
        const outer = Math.abs(error) <= box.vertical ? d : crossing(Math.sign(error) * box.vertical)
        if (open && open.outer === inner) open.outer = outer
        else if (outer > inner) {
          const band = { inner, outer, left, right }
          active[lane] = band
          bands.push(band)
        }
      } else active[lane] = undefined
      errors[lane] = error
    }
    if (d === rangeM) break
    last = d
    // Keep the original close-range density and sample the tripod distance
    // explicitly. Coarsen only the distant part of a long preview.
    const step = d < localRange ? Math.min(150, d * 0.035)
      : Math.min(1000, d * 0.01, 150 + Math.max(0, Math.abs(d - distance) - 2000) * 0.05)
    d = Math.min(d + step, rangeM, d < distance ? distance : rangeM)
  }
  return { rangeM, bands, partial, bearing, turn, lonScale }
}
