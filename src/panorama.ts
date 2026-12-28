import { rowSizes, type GridType } from './panoRows'
import { clamp, compositionGrids, maxShots, shotCount, wrapAz, readComposition, type Composition } from './panoComposition'
import { isCyclic, isOblique, isStripProjection } from './panoProjection'

/** Panorama planner — multi-shot grid with frame overlap (photographer style). */

/**
 * Tripod model: each shot is the camera FOV frustum at that aim.
 * Legacy `spherical` (az/alt cells) and `opticalDense` both migrate here.
 */
export type PanoramaProjectionMode = 'optical'

export type PanoramaEdit = {
  composition?: Composition
  sensorMp?: number
  projection: import('./panoProjection').StripProjection
  yawOffset: number
  pitch: number
  crop?: import('./panoAnalysis').Box
}

export function normalizePanoramaEditor(value: unknown): PanoramaPlan['editor'] {
  if (!value || typeof value !== 'object') return
  const e = value as Record<string, unknown>
  if (typeof e.geometry !== 'string' || !isStripProjection(e.projection) ||
      typeof e.pitch !== 'number' || !(Math.abs(e.pitch) <= 90) ||
      typeof e.yawOffset !== 'number' || !(Math.abs(e.yawOffset) <= 180)) return
  const c = e.crop as Partial<PanoramaEdit['crop']>
  const crop = c && [c.x, c.y, c.width, c.height].every(Number.isInteger)
    ? { x: Number(c.x), y: Number(c.y), width: Number(c.width), height: Number(c.height) } : undefined
  const sensorMp = typeof e.sensorMp==='number' && e.sensorMp>=1 && e.sensorMp<=500 ? e.sensorMp : undefined
  return { sensorMp, composition: readComposition(e.composition), geometry: e.geometry, projection: e.projection, pitch: e.pitch, yawOffset: e.yawOffset, crop }
}

// Size of the selected rectangle in stereographic projection units, independent of zoom.
export type DrawnFrame = { geometry: string; width: number; height: number }

export function readDrawnFrame(value: unknown): DrawnFrame | undefined {
  if (!value || typeof value !== 'object') return
  const { geometry, width, height } = value as Partial<DrawnFrame>
  if (typeof geometry === 'string' && typeof width === 'number' && typeof height === 'number'
    && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { geometry, width, height }
  }
}

export type PanoramaPlan = {
  drawnFrame?: DrawnFrame
  gridType?: GridType
  editor?: PanoramaEdit & { geometry: string }
  enabled: boolean
  /** Zero-based positions in the original grid, valid only for this geometry. */
  optimization?: { geometry: string; omitted: number[] }
  /** Horizontal shots (columns). */
  columns: number
  /** Vertical shots (rows). */
  rows: number
  /** Overlap between adjacent frames, 0–90 %. */
  overlapPercent: number
  /** Draw overlap tint on the viewfinder. */
  showOverlap: boolean
  /** Draw each photo frame outline. */
  showFrames: boolean
  /** Draw shot index badges on each frame. */
  showNumbers: boolean
  /** Landscape projection model. */
  projectionMode: PanoramaProjectionMode
}

/** Translate a drawn plan as one angular rectangle, stopping at either pole. */
export function aimPanorama(plan:PanoramaPlan, yaw:number, pitch:number):PanoramaPlan {
  const editor=plan.editor
  const composition=editor?.composition
  if(!editor||!composition)return plan
  const t=composition.target
  const height=t.high-t.low
  const low=clamp(pitch-height/2,-90,90-height)
  const target={...t,yaw:wrapAz(yaw),low,high:low+height}
  if(Math.abs(target.yaw-t.yaw)<1e-7&&Math.abs(low-t.low)<1e-7)return plan
  const moved={...composition,target}
  const shots=shotCount(compositionGrids(moved))
  if(!shots||shots>maxShots)return plan
  const level=isCyclic(editor.projection)&&!isOblique(editor.projection)
  return {...plan,editor:{...editor,composition:moved,
    pitch:level?editor.pitch:clamp(editor.pitch+low-t.low,-90,90),
    crop:undefined}}
}

export function classicRows(plan:{columns:number;rows:number;overlapPercent:number;gridType?:GridType},h:number,v:number,pitch:number) {
  const dy=panoramaRowStepDeg(v,plan.overlapPercent,plan.rows)
  return rowSizes(plan.gridType,{columns:plan.columns,rows:plan.rows,h,v,dy,
    dx:panoramaStepDeg(h,plan.overlapPercent),top:panoramaTopRowPitch(pitch,plan.rows,dy)},plan.overlapPercent)
}

export function geometryKey(plan: PanoramaPlan, h: number, v: number, pitch: number) {
  return [plan.columns, plan.rows, plan.overlapPercent, h, v, pitch].map(n => n.toFixed(5)).join('/')
}

export function skippedShots(plan: PanoramaPlan, h: number, v: number, pitch: number): number[] {
  if(plan.gridType && plan.gridType!=='regular')return []
  const opt = plan.optimization
  if (!opt || !Array.isArray(opt.omitted) || opt.geometry !== geometryKey(plan, h, v, pitch)) return []
  return [...new Set(opt.omitted.filter(i => Number.isInteger(i) && i >= 0 &&
    i < plan.rows * plan.columns && i % plan.columns > 0 && i % plan.columns < plan.columns - 1))]
}

export const DEFAULT_PANORAMA_PLAN: PanoramaPlan = {
  enabled: false,
  columns: 3,
  rows: 1,
  overlapPercent: 30,
  showOverlap: true,
  showFrames: true,
  showNumbers: true,
  projectionMode: 'optical',
}

export const PANORAMA_COUNT_MIN = 1
export const PANORAMA_OVERLAP_MIN = 5
export const PANORAMA_OVERLAP_MAX = 70
/** Max covered FOV horizontally (full circle around the tripod). */
export const PANORAMA_COVERAGE_MAX_DEG = 360
/** Max covered FOV vertically (horizon → zenith → opposite, ~hemisphere pair). */
export const PANORAMA_VERTICAL_COVERAGE_MAX_DEG = 180

/**
 * Stored plans, settings, and thumbs may still say `spherical` or `opticalDense`.
 * Both were the tripod frustum (dense was the same path after mesh densify).
 * Every stored value is optical now.
 */
export function normalizePanoramaProjectionMode(
  _value: unknown,
): PanoramaProjectionMode {
  return 'optical'
}

export function clampPanoramaOverlap(percent: number): number {
  if (!Number.isFinite(percent)) return DEFAULT_PANORAMA_PLAN.overlapPercent
  return Math.min(
    PANORAMA_OVERLAP_MAX,
    Math.max(PANORAMA_OVERLAP_MIN, Math.round(percent)),
  )
}

/**
 * Angular step (deg) between adjacent shot centres for a given FOV + overlap.
 * Matches photographer practice: rotate by fov × (1 − overlap).
 */
export function panoramaStepDeg(
  singleFovDeg: number,
  overlapPercent: number,
): number {
  return (
    Math.max(0, singleFovDeg) *
    (1 - clampPanoramaOverlap(overlapPercent) / 100)
  )
}

/**
 * Max shots along one axis so coverage stays ≤ 360°
 * (or `maxCoverageDeg`) for the given single-frame FOV + overlap.
 */
export function maxPanoramaCountForCoverage(
  singleFovDeg: number,
  overlapPercent: number,
  maxCoverageDeg = PANORAMA_COVERAGE_MAX_DEG,
): number {
  const fov = Math.max(0, singleFovDeg)
  if (!(fov > 0)) return PANORAMA_COUNT_MIN
  if (fov >= maxCoverageDeg) return PANORAMA_COUNT_MIN
  const step = panoramaStepDeg(fov, overlapPercent)
  if (!(step > 0)) return PANORAMA_COUNT_MIN
  return Math.max(
    PANORAMA_COUNT_MIN,
    Math.floor(1 + (maxCoverageDeg - fov) / step),
  )
}

export function clampPanoramaCount(n: number, maxCount: number): number {
  const max = Math.max(PANORAMA_COUNT_MIN, Math.floor(maxCount))
  if (!Number.isFinite(n)) return PANORAMA_COUNT_MIN
  return Math.min(max, Math.max(PANORAMA_COUNT_MIN, Math.round(n)))
}

/** Pixel step between frame centres for a given overlap. */
export function panoramaStepPx(frameSizePx: number, overlapPercent: number): number {
  const o = clampPanoramaOverlap(overlapPercent) / 100
  return Math.max(frameSizePx * (1 - o), 1)
}

export type PanoramaTile = {
  /** 1-based shooting order (L→R, top→bottom). */
  index: number
  col: number
  row: number
  /** Top-left of the tile on the stage. */
  x: number
  y: number
  isCenter: boolean
}

export type PanoramaOverlapBand = {
  key: string
  x: number
  y: number
  w: number
  h: number
  /** Adjacent pair along X (horizontal stitch) or Y (vertical). */
  axis: 'x' | 'y'
}

function rectIntersection(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } | null {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const w = x2 - x1
  const h = y2 - y1
  if (w <= 0.5 || h <= 0.5) return null
  return { x: x1, y: y1, w, h }
}

/**
 * Grid of viewfinder frames centred on the stage, stepped by overlap.
 * Centre tile coincides with the single-shot optical frame when cols/rows odd.
 */
export function buildPanoramaTiles(input: {
  stageW: number
  stageH: number
  frameW: number
  frameH: number
  columns: number
  rows: number
  overlapPercent: number
}): PanoramaTile[] {
  const columns = clampPanoramaCount(input.columns, Number.POSITIVE_INFINITY)
  const rows = clampPanoramaCount(input.rows, Number.POSITIVE_INFINITY)
  const stepX = panoramaStepPx(input.frameW, input.overlapPercent)
  const stepY = panoramaStepPx(input.frameH, input.overlapPercent)
  const originX = (input.stageW - input.frameW) / 2
  const originY = (input.stageH - input.frameH) / 2
  const midC = (columns - 1) / 2
  const midR = (rows - 1) / 2
  const centerCol = columns % 2 === 1 ? (columns - 1) / 2 : -1
  const centerRow = rows % 2 === 1 ? (rows - 1) / 2 : -1
  const tiles: PanoramaTile[] = []
  let index = 1
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      tiles.push({
        index,
        col,
        row,
        x: originX + (col - midC) * stepX,
        y: originY + (row - midR) * stepY,
        isCenter: col === centerCol && row === centerRow,
      })
      index += 1
    }
  }
  return tiles
}

/** Overlap strips between horizontally / vertically adjacent tiles. */
export function buildPanoramaOverlapBands(
  tiles: PanoramaTile[],
  frameW: number,
  frameH: number,
): PanoramaOverlapBand[] {
  const byKey = new Map(tiles.map((t) => [`${t.col},${t.row}`, t]))
  const bands: PanoramaOverlapBand[] = []
  for (const tile of tiles) {
    const right = byKey.get(`${tile.col + 1},${tile.row}`)
    if (right) {
      const hit = rectIntersection(
        { x: tile.x, y: tile.y, w: frameW, h: frameH },
        { x: right.x, y: right.y, w: frameW, h: frameH },
      )
      if (hit) {
        bands.push({
          key: `h-${tile.col}-${tile.row}`,
          ...hit,
          axis: 'x',
        })
      }
    }
    const below = byKey.get(`${tile.col},${tile.row + 1}`)
    if (below) {
      const hit = rectIntersection(
        { x: tile.x, y: tile.y, w: frameW, h: frameH },
        { x: below.x, y: below.y, w: frameW, h: frameH },
      )
      if (hit) {
        bands.push({
          key: `v-${tile.col}-${tile.row}`,
          ...hit,
          axis: 'y',
        })
      }
    }
  }
  return bands
}

/** Inverse of the angular coverage displayed by the 3D grid controls. */
export function gridForRectangle(width:number,height:number,hFov:number,vFov:number,overlap:number) {
  function count(span:number,fov:number,limit:number) {
    const step=panoramaStepDeg(fov,overlap)
    if(!(step>0))return 1
    const needed=1+Math.ceil((span-fov)/step-1e-10)
    return clampPanoramaCount(needed,maxPanoramaCountForCoverage(fov,overlap,limit))
  }
  return {
    columns:count(width,hFov,PANORAMA_COVERAGE_MAX_DEG),
    rows:count(height,vFov,PANORAMA_VERTICAL_COVERAGE_MAX_DEG),
  }
}

/** Covered FOV (deg) along one axis from one-shot FOV + grid + overlap. */
export function panoramaCoverageDeg(
  singleFovDeg: number,
  count: number,
  overlapPercent: number,
): number {
  if (count <= 1) return singleFovDeg
  return singleFovDeg + (count - 1) * panoramaStepDeg(singleFovDeg, overlapPercent)
}

export function panoramaShotCount(columns: number, rows: number): number {
  return (
    clampPanoramaCount(columns, Number.POSITIVE_INFINITY) *
    clampPanoramaCount(rows, Number.POSITIVE_INFINITY)
  )
}

/** Normalize azimuth to [0, 360). */
function wrapAzimuthDeg(deg: number): number {
  const x = deg % 360
  return x < 0 ? x + 360 : x
}

const PANO_AIM_PITCH_MAX_DEG = 89

/** Valid telephoto plans may span slightly more than the head's 178 degrees travel. */
export function panoramaRowStepDeg(vfov: number, overlap: number, rows: number): number {
  return Math.min(panoramaStepDeg(vfov, overlap),
    2 * PANO_AIM_PITCH_MAX_DEG / Math.max(1, rows - 1))
}

/** Shift the whole grid at the poles so successive rows keep their spacing. */
export function panoramaTopRowPitch(center: number, rows: number, step: number): number {
  const span = (rows - 1) * step
  return Math.min(PANO_AIM_PITCH_MAX_DEG, Math.max(
    -PANO_AIM_PITCH_MAX_DEG + span, center + span / 2,
  ))
}

/**
 * Head aim at the first and last shots (L→R, top→bottom) — the start / end
 * angles a motorized mount (e.g. Benro Polaris) needs for the sequence.
 * Centre = current framing lock (or live look when unlocked).
 */
export type PanoramaHeadRange = {
  /** Leftmost column aim (azimuth, deg). */
  yawStartDeg: number
  /** Rightmost column aim (azimuth, deg). */
  yawEndDeg: number
  /** Top row aim (altitude, deg; + = up). */
  pitchStartDeg: number
  /** Bottom row aim (altitude, deg; + = up). */
  pitchEndDeg: number
}

export function panoramaHeadRangeDeg(input: {
  centerYawDeg: number
  centerPitchDeg: number
  opticalHFovDeg: number
  opticalVFovDeg: number
  columns: number
  rows: number
  overlapPercent: number
}): PanoramaHeadRange {
  const columns = clampPanoramaCount(input.columns, Number.POSITIVE_INFINITY)
  const rows = clampPanoramaCount(input.rows, Number.POSITIVE_INFINITY)
  const stepYaw = panoramaStepDeg(input.opticalHFovDeg, input.overlapPercent)
  const stepPitch = panoramaRowStepDeg(input.opticalVFovDeg, input.overlapPercent, rows)
  const midC = (columns - 1) / 2
  const top = panoramaTopRowPitch(input.centerPitchDeg, rows, stepPitch)
  return {
    yawStartDeg: wrapAzimuthDeg(input.centerYawDeg - midC * stepYaw),
    yawEndDeg: wrapAzimuthDeg(input.centerYawDeg + midC * stepYaw),
    pitchStartDeg: top,
    pitchEndDeg: top - (rows - 1) * stepPitch,
  }
}

/**
 * Wall-clock capture length for a multi-shot panorama.
 * Interval = seconds between successive exposure starts (same as Timelapse).
 * Last shot still needs its full pose after the final trigger.
 */
export function panoramaCaptureDurationS(
  shotCount: number,
  poseS: number,
  intervalS: number,
): number {
  const n = Math.max(0, Math.floor(shotCount))
  if (n <= 0) return 0
  const pose = Math.max(0, poseS)
  const interval = Math.max(pose, intervalS)
  if (n === 1) return pose
  return (n - 1) * interval + pose
}
