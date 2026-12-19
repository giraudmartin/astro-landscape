import { EARTH_RADIUS_M } from './globeConstants'
import { angleGap, landscapeOffset, type GroundPoint } from './landscapeTarget'
import type { HorizontalPosition } from './celestialObjects/types'
import { spotContours, type SpotPreview, type SpotWindow } from './spotCorridor'

const rad = Math.PI / 180
export const sectionLength = 1000
export const levels = 8
export const unknown = 255
// Keep rejection reasons until aggregation. Both render as transparent cells.
export const targetBlocked = -1
export const skyBlocked = -2
type Height = (east: number, north: number) => number
type Sky = (lat: number, lon: number, altitude: number) => HorizontalPosition | null

export function sectionGrid(section: number, tolerance: number) {
  const inner = Math.max(50, section * sectionLength)
  const outer = (section + 1) * sectionLength
  const rows = Math.ceil((outer - inner) / 50)
  const cols = Math.ceil(outer * 2 * tolerance * rad / 50)
  const point = (row: number, col: number) => ({
    distance: inner + row * (outer - inner) / rows,
    offset: (2 * col / cols - 1) * tolerance * rad,
  })
  return { rows, cols, point }
}

export function spotScorer(origin: GroundPoint, target: GroundPoint, preview: SpotPreview,
  eye: number, box: SpotWindow, height: Height, sky: Sky, allowRidge = false) {
  const { east, north } = landscapeOffset(origin, target)
  const summit = height(east, north)
  const drop = (d: number) => d * d / (2 * EARTH_RADIUS_M)
  return (distance: number, offset: number) => {
    const angle = preview.bearing + preview.turn * distance + offset
    const x = distance * Math.sin(angle), y = distance * Math.cos(angle)
    const z = height(east + x, north + y) + eye
    if (!Number.isFinite(z + summit)) return unknown
    const object = sky(target.lat + y / 111320, target.lon + x / preview.lonScale, z)
    if (!object) return unknown
    const alt = Math.atan2(summit - z - drop(distance), distance) / rad
    const horizontal = angleGap(object.azimuthDeg, angle / rad - 180) / box.tolerance
    let error = Math.max(horizontal,
      Math.abs(object.altitudeDeg - alt - box.offset) / box.vertical)
    if (!Number.isFinite(error)) return unknown
    if (error > 1) return 0
    const sx = Math.sin(object.azimuthDeg * rad), sy = Math.cos(object.azimuthDeg * rad)
    const rise = Math.tan(object.altitudeDeg * rad)
    const slope = Math.tan((alt + 0.01) * rad) // same clearance as Find Alignment
    // Restrict the substitute skyline to the target's immediate surroundings.
    const reach = allowRidge ? Math.min(250, distance * 0.02) : 0
    let crest = slope
    // Stop only once even a 9 km peak cannot reach the ray. Grazing rays
    // need distant terrain. Never substitute sea level for missing tiles.
    const limit = Math.min(300000, Math.max(distance, 9000 > z && rise > 0 ? (9000 - z) / rise : 300000))
    for (let t = 1; t <= limit;) {
      const base = z + drop(t)
      if (t < distance) {
        const ground = height(east + x * (1 - t / distance), north + y * (1 - t / distance))
        if (!Number.isFinite(ground)) return unknown
        if (ground > base + t * crest) {
          if (distance - t > reach) return targetBlocked
          crest = (ground - base) / t
        }
      }
      const ridge = height(east + x + t * sx, north + y + t * sy)
      if (!Number.isFinite(ridge)) return unknown
      if (ridge > base + t * rise) return skyBlocked
      // Resolve the foreground and summit closely. Beyond the target
      // use a coarser step consistent with the distant terrain mesh.
      const step = Math.abs(t - distance) <= Math.max(150, reach + 30) || t < 150 ? 5
        : t < distance + 150 ? 30 : Math.min(250, Math.max(30, t * 0.005))
      t = t < distance ? Math.min(distance, t + step) : t + step
    }
    if (crest > slope) {
      error = Math.max(horizontal, Math.abs(object.altitudeDeg - Math.atan(crest) / rad - box.offset) / box.vertical)
      if (error > 1) return 0
    }
    const score = Math.max(1, Math.ceil((1 - error) * levels))
    return crest > slope ? { ridgeScore: score } : score
  }
}

// Intersect each sampling column with the same even-odd outline as the map.
// For a clipped edge cell, test the midpoint of its visible part.
export function clipScore(preview: SpotPreview, grid: ReturnType<typeof sectionGrid>,
  score: ReturnType<typeof spotScorer>) {
  const rings = spotContours(preview.bands)
  const half = (grid.point(1, 0).distance - grid.point(0, 0).distance) / 2
  const columns = new Map<number, number[]>()
  return (distance: number, offset: number) => {
    let crossings = columns.get(offset)
    if (!crossings) {
      crossings = []
      for (const ring of rings) {
        let [d, a] = ring[ring.length - 1]!
        for (const [next, b] of ring) {
          if ((a > offset) !== (b > offset)) crossings.push(d + (next - d) * (offset - a) / (b - a))
          d = next
          a = b
        }
      }
      crossings.sort((a, b) => a - b)
      columns.set(offset, crossings)
    }
    for (let i = 0; i < crossings.length; i += 2) {
      const start = Math.max(distance - half, crossings[i]!)
      const end = Math.min(distance + half, crossings[i + 1]!)
      if (start < end) return score((start + end) / 2, offset)
    }
    return 0
  }
}

export type Heat = {
  scores: Uint8Array; done: number; valid: number; missing: number
  blockedTarget: number; blockedSky: number; ridgeCount: number
}

// Share the scene's DEM without cloning tiles or keeping a second cache.
// Yield after each short slice, and publish at most one update per 50 ms.
export function analyzeSection(grid: ReturnType<typeof sectionGrid>, score: ReturnType<typeof spotScorer>,
  publish: (heat: Heat) => void) {
  const scores = new Uint8Array(grid.rows * grid.cols)
  let done = 0, valid = 0, missing = 0, last = -Infinity
  let blockedTarget = 0, blockedSky = 0, ridgeCount = 0
  let handle: number
  const idle = typeof window.requestIdleCallback === 'function'
  const schedule = () => {
    handle = idle ? window.requestIdleCallback(run, { timeout: 60 }) : window.setTimeout(run, 4)
  }
  function run(deadline?: IdleDeadline) {
    const end = performance.now() + Math.min(2, deadline?.didTimeout ? 1 : deadline?.timeRemaining() ?? 2)
    do {
      const { distance, offset } = grid.point(Math.floor(done / grid.cols) + 0.5, done % grid.cols + 0.5)
      const result = score(distance, offset)
      const value = typeof result === 'number' ? result : result.ridgeScore
      if (typeof result !== 'number') ridgeCount++
      scores[done++] = Math.max(0, value)
      if (value === unknown) missing++
      else if (value === targetBlocked) blockedTarget++
      else if (value === skyBlocked) blockedSky++
      else if (value > 0) valid++
    } while (done < scores.length && performance.now() < end)
    const now = performance.now()
    if (done === scores.length || now - last >= 50) {
      publish({ scores: scores.slice(), done, valid, missing, blockedTarget, blockedSky, ridgeCount })
      last = now
    }
    if (done < scores.length) schedule()
  }
  schedule()
  return () => idle ? window.cancelIdleCallback(handle) : window.clearTimeout(handle)
}
