import type { SkyPick } from './celestialObjects/skyPick'
import { Vector3 } from 'three'
import { getStageProjection, perspectiveFovDeg } from './stelProjector'
import { requestRender } from './renderInvalidation'

export type GroundPoint = { lat: number; lon: number }
type ScenePick = { origin: GroundPoint; eye: Vector3; dir: Vector3 }
export type LandscapeTarget = GroundPoint & { locked: boolean; scenePick?: ScenePick }
let target: LandscapeTarget | null = null
const listeners = new Set<() => void>()
export const getLandscapeTarget = () => target
export function subscribeLandscapeTarget(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function setLandscapeTarget(next: LandscapeTarget | null) {
  target = next
  for (const listener of listeners) listener()
  requestRender()
}
export function unlockLandscape() {
  if (target?.locked) setLandscapeTarget({ ...target, locked: false })
}

export type LandscapeMenuRequest = {
  x: number
  y: number
  point: GroundPoint | null
  scenePick?: ScenePick
  sky?: SkyPick
  existing?: boolean
  moveTripod?: () => void
  info?: string
}
export const landscapeMenus = new EventTarget()
export function openLandscapeMenu(request: LandscapeMenuRequest) {
  landscapeMenus.dispatchEvent(new CustomEvent('open', { detail: request }))
}

export const reticleSvg = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="13" cy="13" r="8"/><path d="M13 1v7m0 10v7M1 13h7m10 0h7"/></svg>`

/** Inverse of stelProjectEye, in Three's camera coordinates (forward is -Z). */
export function landscapeEyeRay(nx: number, ny: number, fov: number, aspect: number) {
  const scale = Math.tan(perspectiveFovDeg(fov) * Math.PI / 360)
  const x = nx * scale * aspect
  const y = ny * scale
  switch (getStageProjection()) {
    case 'rectilinear': return new Vector3(x, y, -1).normalize()
    case 'equirectangular':
      if (Math.abs(y) > Math.PI / 2 || Math.abs(x) > Math.PI) return null
      return new Vector3(Math.sin(x) * Math.cos(y), Math.sin(y), -Math.cos(x) * Math.cos(y))
    default: return new Vector3(x, y, (x * x + y * y) / 4 - 1).normalize()
  }
}

/** First crossing of the displayed, curvature-corrected DEM. Only run on selection. */
export function pickLandscape(
  eye: Vector3, dir: Vector3, ground: (east: number, north: number) => number, radius: number,
  detail?: { east: number; north: number },
) {
  const clearance = (d: number) => eye.y + dir.y * d -
    ground(eye.x + dir.x * d, -eye.z - dir.z * d)
  // The detailed patch has 5 m cells. Resolve narrow ridges there without
  // marching across the entire 300 km sky search at that resolution.
  const center = detail ? (detail.east - eye.x) * dir.x - (detail.north + eye.z) * dir.z : Infinity
  let near = 0
  while (near < radius) {
    const step = Math.abs(near - center) < 1000 ? 2 : 120
    let far = Math.min(radius, near + Math.min(step, Math.max(0.5, near * 0.001)))
    if (clearance(far) <= 0) {
      for (let i = 0; i < 14; i++) {
        const mid = (near + far) / 2
        if (clearance(mid) > 0) near = mid
        else far = mid
      }
      return eye.clone().addScaledVector(dir, far)
    }
    near = far
  }
  return null
}

export function landscapeOffset(origin: GroundPoint, point: GroundPoint) {
  const lon = ((point.lon - origin.lon + 540) % 360) - 180
  return {
    east: lon * 111320 * Math.cos(origin.lat * Math.PI / 180),
    north: (point.lat - origin.lat) * 111320,
  }
}

export function angleGap(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180)
}

/** Same terrain coordinates and eye clearance for the scene and map drag previews. */
export function landscapeDirection(
  origin: GroundPoint, point: GroundPoint, eye: Vector3,
  ground: (east: number, north: number) => number, radius: number,
  preview?: GroundPoint, eyeHeight = 0,
) {
  const { east, north } = landscapeOffset(origin, point)
  if (Math.hypot(east, north) > radius) return
  if (preview) {
    const p = landscapeOffset(origin, preview)
    if (Math.hypot(p.east, p.north) > radius) return
    eye = new Vector3(p.east, ground(p.east, p.north) + eyeHeight, -p.north)
  }
  const dir = new Vector3(east, ground(east, north), -north).sub(eye)
  const meters = Math.hypot(dir.x, dir.z)
  if (meters < 0.1 || !Number.isFinite(meters + dir.y)) return
  const az = (Math.atan2(dir.x, -dir.z) * 180 / Math.PI + 360) % 360
  const alt = Math.atan2(dir.y, meters) * 180 / Math.PI
  return { dir, meters, az, alt, east, north }
}

export function landscapeAlignment(sky: { azimuthDeg: number; altitudeDeg: number },
  target: { az: number; alt: number }) {
  const deltaAz = angleGap(sky.azimuthDeg, target.az)
  const deltaAlt = sky.altitudeDeg - target.alt
  // The map is a visual guide. The finder applies its own precise search limits.
  return { deltaAz, deltaAlt, aligned: deltaAz <= 0.5 && Math.abs(deltaAlt) <= 2 }
}

export function sightLabel(meters: number, az: number) {
  const distance = meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(2) + ' km'
  return distance + ' · ' + az.toFixed(1) + '°'
}
