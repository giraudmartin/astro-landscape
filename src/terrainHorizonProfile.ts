/**
 * Terrain horizon altitude per azimuth, from DEM height samples only
 * (never mesh raycasts). Sliced across idle callbacks so it stays off the
 * render path.
 */

const EARTH_RADIUS_M = 6_371_000
/** Standard terrestrial refraction coefficient (curvature reads ~13 % flatter). */
const REFRACTION_K = 0.13
const START_DISTANCE_M = 30
const DISTANCE_GROWTH = 1.06
export const HORIZON_MAX_DISTANCE_M = 150_000
/** Budget per idle slice before yielding. */
const SLICE_BUDGET_MS = 6

export type HorizonProfileInput = {
  /** True MSL elevation at local ENU (east, north) in meters. */
  sampleElevationMsl: (east: number, north: number) => number
  eyeEast: number
  eyeNorth: number
  eyeElevationMsl: number
  maxDistanceM?: number
  isCancelled?: () => boolean
}

function horizonDistances(maxDistanceM: number): Float64Array {
  const out: number[] = []
  for (let d = START_DISTANCE_M; d <= maxDistanceM; d *= DISTANCE_GROWTH) out.push(d)
  return Float64Array.from(out)
}

/** Altitude (°) of terrain `riseM` above eye level, `distanceM` away. */
export function terrainAltitudeDeg(riseM: number, distanceM: number): number {
  const drop = ((distanceM * distanceM) / (2 * EARTH_RADIUS_M)) * (1 - REFRACTION_K)
  return (Math.atan2(riseM - drop, distanceM) * 180) / Math.PI
}

/** Synchronous core (tests / workers): one azimuth row. */
export function horizonAltitudeForAzimuth(
  input: HorizonProfileInput,
  azimuthDeg: number,
  distances = horizonDistances(input.maxDistanceM ?? HORIZON_MAX_DISTANCE_M),
): number {
  const az = (azimuthDeg * Math.PI) / 180
  const dx = Math.sin(az)
  const dy = Math.cos(az)
  let best = -90
  for (let i = 0; i < distances.length; i += 1) {
    const d = distances[i]!
    const elev = input.sampleElevationMsl(input.eyeEast + dx * d, input.eyeNorth + dy * d)
    if (!Number.isFinite(elev)) continue
    const alt = terrainAltitudeDeg(elev - input.eyeElevationMsl, d)
    if (alt > best) best = alt
  }
  return best
}

type IdleDeadlineLike = { timeRemaining: () => number }

export function nextIdle(): Promise<IdleDeadlineLike> {
  return new Promise((resolve) => {
    const w = globalThis as typeof globalThis & {
      requestIdleCallback?: (cb: (d: IdleDeadlineLike) => void, opts?: { timeout: number }) => number
    }
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(resolve, { timeout: 500 })
    } else {
      setTimeout(() => {
        const start = performance.now()
        resolve({ timeRemaining: () => Math.max(0, SLICE_BUDGET_MS - (performance.now() - start)) })
      }, 16)
    }
  })
}

/** 360 entries (whole-degree azimuths). Null when cancelled. */
export async function computeHorizonProfile(
  input: HorizonProfileInput,
): Promise<Float32Array | null> {
  const distances = horizonDistances(input.maxDistanceM ?? HORIZON_MAX_DISTANCE_M)
  const out = new Float32Array(360)
  let az = 0
  while (az < 360) {
    const deadline = await nextIdle()
    if (input.isCancelled?.()) return null
    const sliceStart = performance.now()
    do {
      out[az] = horizonAltitudeForAzimuth(input, az, distances)
      az += 1
    } while (
      az < 360 &&
      performance.now() - sliceStart < Math.min(SLICE_BUDGET_MS, Math.max(1, deadline.timeRemaining()))
    )
  }
  return out
}

/** Linear interpolation of the profile at any azimuth. */
export function horizonAltitudeAt(profile: Float32Array, azimuthDeg: number): number {
  const a = ((azimuthDeg % 360) + 360) % 360
  const i0 = Math.floor(a) % 360
  const i1 = (i0 + 1) % 360
  const f = a - Math.floor(a)
  return profile[i0]! * (1 - f) + profile[i1]! * f
}
