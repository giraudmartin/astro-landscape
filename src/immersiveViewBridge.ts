/**
 * Imperative link between the immersive scene and its listeners (2D map dock,
 * share-link URL sync). Never goes through React props: an ImmersiveView
 * commit renders a 3D frame, so 10 Hz look updates must not re-render it.
 */

import type { StageProjection } from './stelProjector'

export type ImmersiveViewSnapshot = {
  /** Current eye position (region origin + walk / teleport offset). */
  lat: number
  lon: number
  /** DEM ground MSL under the eye (m). */
  groundElevM: number
  eyeHeightM: number
  /** Compass heading of the view center (° clockwise from north). */
  yawDeg: number
  pitchDeg: number
  stageVfovDeg: number
  /** Horizontal field of view on screen (≤ 360°). */
  hfovDeg: number
  projection: StageProjection
  focalMm: number
  /** Center of the loaded detailed terrain (region origin). */
  regionLat: number
  regionLon: number
  /** Radius of the detailed (near) terrain around the region origin (m). */
  nearRadiusM: number
  /** True while a far teleport waits for the target terrain. */
  teleportPending: boolean
}

export type TeleportOutcome = 'moved' | 'loading' | 'ignored'

export type ImmersiveViewCommands = {
  setYaw: (yawDeg: number) => void
  teleportTo: (lat: number, lon: number) => TeleportOutcome
  /**
   * Terrain horizon altitude (° above the astronomical horizon) for each
   * whole-degree azimuth 0…359, seen from the current eye. Sampled from the
   * DEM height field only, in idle slices. Null until terrain is ready.
   */
  horizonProfile: () => Promise<Float32Array | null>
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
