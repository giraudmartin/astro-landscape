/**
 * Imperative link between the immersive scene and its listeners (2D map dock,
 * share-link URL sync). Never goes through React props: an ImmersiveView
 * commit renders a 3D frame, so 10 Hz look updates must not re-render it.
 */

import type { StageProjection } from './stelProjector'
import type { GroundPoint } from './landscapeTarget'
import type { LightPollutionSample } from './lightPollution/types'

export type ImmersiveViewSnapshot = {
  stripProjection?: import('./panoProjection').StripProjection
  panoMode?: boolean
  /** Shared projection choice, including while the terrain is still loading. */
  stripRequested?: boolean
  /** Current eye position (region origin + walk / teleport offset). */
  lat: number
  lon: number
  /** DEM ground MSL under the eye (m). */
  groundElevM: number
  eyeHeightM: number
  aurora?: import('./auroraSettings').AuroraSettings
  water?: import('./waterSettings').WaterSettings
  nakedEye?: boolean
  /** Compass heading of the view center (° clockwise from north). */
  yawDeg: number
  pitchDeg: number
  stageVfovDeg: number
  /** Horizontal field of view on screen (≤ 360°). */
  hfovDeg: number
  cylindrical?: boolean
  projection: StageProjection
  focalMm: number
  /** Center of the loaded detailed terrain (region origin). */
  regionLat: number
  regionLon: number
  /** Radius of the detailed (near) terrain around the region origin (m). */
  nearRadiusM: number
  /** Actual patch centre stays fixed during small adjustments of the reticle. */
  targetDetail?: GroundPoint & { radiusM: number }
  /** True while a far place reloads terrain behind the immersive loader. */
  teleportPending: boolean
  /** The terrain preview is enough to place the tripod. */
  canMoveTripod: boolean
  /** Light pollution sampled at the region origin; null while it is (re)sampled. */
  siteLight?: SiteLightPollution | null
}

export type SiteLightPollution = {
  lat: number
  lon: number
  /** Observer ground elevation used for the sample (m MSL). */
  elevM: number
  sample: LightPollutionSample
}

export type TeleportOutcome = 'moved' | 'loading' | 'ignored'

export type ImmersiveViewCommands = {
  alignmentSite?: (tolerance: number, signal: AbortSignal) => Promise<import('./alignmentSearch').AlignmentSite | null>
  setSpotGuide?: (guide: import('./alignmentGuide').AlignmentGuideState | null) => void
  spotTerrain?: () => ((east: number, north: number) => number) | undefined
  landscapeAim: (point: GroundPoint, preview?: GroundPoint) => { az: number; alt: number } | undefined
  setYaw: (yawDeg: number) => void
  /** With loadedOnly, leave the scene untouched if the destination needs new terrain. */
  teleportTo: (lat: number, lon: number, options?: { loadedOnly?: boolean }) => TeleportOutcome
  /**
   * Terrain horizon altitude (° above the astronomical horizon) for each
   * whole-degree azimuth 0…359, seen from the current eye. Sampled from the
   * DEM height field only, in idle slices. Null until terrain is ready.
   */
  horizonProfile: () => Promise<Float32Array | null>
  /**
   * Multiply the stage vertical FOV (same factors as the canvas wheel). Used
   * when the floating mini-map sits over the 3D and would otherwise swallow
   * the wheel.
   */
  zoomStageByFactor: (factor: number) => void
}

// Separate from the camera snapshot: progress must not wake map/URL listeners.
type TerrainStatus = number | 'ready' | 'failed' | 'flat'
let terrainStatus: TerrainStatus = 0
const terrainListeners = new Set<() => void>()
export const getTerrainStatus = () => terrainStatus
export function subscribeTerrainStatus(listener: () => void) {
  terrainListeners.add(listener)
  return () => { terrainListeners.delete(listener) }
}
export function publishTerrainStatus(status: TerrainStatus) {
  if (status === terrainStatus) return
  terrainStatus = status
  for (const listener of terrainListeners) listener()
}

type Listener = (snap: ImmersiveViewSnapshot | null) => void

let current: ImmersiveViewSnapshot | null = null
let commands: ImmersiveViewCommands | null = null
const listeners = new Set<Listener>()

export function publishImmersiveView(snap: ImmersiveViewSnapshot | null): void {
  current = snap
  for (const fn of listeners) fn(snap)
}

export function getImmersiveView(): ImmersiveViewSnapshot | null {
  return current
}

export function subscribeImmersiveView(fn: Listener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function registerImmersiveCommands(next: ImmersiveViewCommands | null): void {
  commands = next
}

export function getImmersiveCommands(): ImmersiveViewCommands | null {
  return commands
}

/**
 * Horizontal FOV for a vertical stage FOV on an `aspect` (w/h) viewport.
 * Stereographic: r = 2·tan(θ/2) on the image plane; capped at a full turn.
 */
export function horizontalFovDeg(
  vfovDeg: number,
  aspect: number,
  projection: StageProjection,
): number {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  const v = (Math.max(0.1, vfovDeg) * Math.PI) / 180
  let h: number
  if (projection === 'rectilinear') {
    h = 2 * Math.atan(Math.tan(Math.min(v, Math.PI * 0.999) / 2) * a)
  } else if (projection === 'equirectangular') {
    h = v * a
  } else {
    const rh = 2 * Math.tan(v / 4) * a
    h = 4 * Math.atan(rh / 2)
  }
  return Math.min(360, (h * 180) / Math.PI)
}

/**
 * Azimuth span of the ground footprint for the dock FOV cone.
 * Screen HFOV alone misses pitch: looking toward nadir (little-planet /
 * sphere) or zenith wraps the surround into a full circle.
 *
 * Pitch: 0 = horizon, −90 = nadir, +90 = zenith (clamped in the view to ±85).
 */
export function groundViewSpanDeg(
  hfovDeg: number,
  vfovDeg: number,
  pitchDeg: number,
): number {
  const hfov = Math.min(360, Math.max(1, Number.isFinite(hfovDeg) ? hfovDeg : 60))
  if (hfov >= 359.5) return 360
  const halfV = Math.max(0.5, (Number.isFinite(vfovDeg) ? vfovDeg : 60) / 2)
  const pitch = Number.isFinite(pitchDeg) ? pitchDeg : 0

  const wrapTowardPole = (angleFromPoleDeg: number): number | null => {
    if (angleFromPoleDeg >= halfV) return null
    // 0 at the FOV edge, 1 when the pole is centered in the view.
    const depth = Math.min(1, Math.max(0, 1 - angleFromPoleDeg / halfV))
    // How much vertical FOV continues past the pole (fills azimuth).
    const past = halfV - angleFromPoleDeg
    const wrap = Math.min(1, past / Math.max(12, halfV * 0.35))
    const t = Math.min(1, depth * 0.65 + wrap * 0.55)
    return Math.min(360, hfov + t * (360 - hfov))
  }

  // Nadir (−90°) in frame: sphere / little-planet looking at the feet.
  const fromNadir = wrapTowardPole(90 + pitch)
  if (fromNadir != null) return fromNadir
  // Zenith (+90°) in frame: overhead sphere wrap.
  const fromZenith = wrapTowardPole(90 - pitch)
  if (fromZenith != null) return fromZenith
  return hfov
}
