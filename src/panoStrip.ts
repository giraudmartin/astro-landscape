/**
 * Panorama strip layout.
 *
 * Slices are rectilinear (about 30°). They are resampled into a master grid:
 * one column is one azimuth step, one row is one altitude step, from +90°
 * down to −90°. That grid is what the slices paint.
 *
 * Cylindrical is the default way to read the grid: x stays azimuth (verticals
 * stay straight) and y is tan(altitude), so a degree of sky near the horizon
 * matches a degree of azimuth. Equirectangular reads the same grid with y
 * proportional to altitude, which is what reaches the zenith without a
 * blow-up. Switching projection does not re-render the slices.
 */
import type { TerrainQuality } from './terrainQuality'

export const PANO_STRIP_TOP_DEG = 90
export const PANO_STRIP_BOT_DEG = -90
export const PANO_STRIP_SPAN_DEG = PANO_STRIP_TOP_DEG - PANO_STRIP_BOT_DEG

/** Sharp slices. Draft uses a wider step so a coarse band appears first. */
export const PANO_STRIP_SHARP_SLICE_DEG = 30
export const PANO_STRIP_DRAFT_SLICE_DEG = 60
/** Extra half-angle so neighbouring slices overlap and the seam has samples. */
export const PANO_STRIP_SLICE_MARGIN_DEG = 0.8

export const PANO_STRIP_SLICES_PER_FRAME_MAX = 2

export type PanoStripProjection = 'cylindrical' | 'equirectangular'

export type PanoStripTier = {
  id: 'horizon' | 'sky' | 'ground' | 'nadir'
  /** Camera pitch, degrees. */
  elevDeg: number
  /** Altitudes this tier is allowed to write. */
  loDeg: number
  hiDeg: number
  /** Vertical half-angle of the perspective camera. */
  halfVDeg: number
}

/**
 * Four pitches so no slice is stretched from the zenith to the nadir.
 * Ranges meet: nadir −90..−50, ground −50..−12, horizon −12..+40, sky +40..+90.
 */
export const PANO_STRIP_TIERS: readonly PanoStripTier[] = [
  { id: 'horizon', elevDeg: 0, loDeg: -12, hiDeg: 40, halfVDeg: 42 },
  { id: 'sky', elevDeg: 64, loDeg: 40, hiDeg: PANO_STRIP_TOP_DEG, halfVDeg: 30 },
  { id: 'ground', elevDeg: -30, loDeg: -50, hiDeg: -12, halfVDeg: 28 },
  { id: 'nadir', elevDeg: -72, loDeg: PANO_STRIP_BOT_DEG, hiDeg: -50, halfVDeg: 28 },
]

export type PanoStripPass = 'draft' | 'sharp'

export type PanoStripSlice = {
  tier: PanoStripTier['id']
  /** Centre azimuth, degrees. */
  azimuthDeg: number
  elevDeg: number
  halfHDeg: number
  halfVDeg: number
  loDeg: number
  hiDeg: number
  /** Inclusive-exclusive columns of the master this slice may write. */
  x0: number
  x1: number
  y0: number
  y1: number
}

export type PanoStripJob = {
  pass: PanoStripPass
  width: number
  height: number
  ppd: number
  slices: PanoStripSlice[]
}

const D2R = Math.PI / 180
const R2D = 180 / Math.PI

/** Preferred sharp pixels per degree, before the byte budget pulls it down. */
function preferredSharpPpd(quality: TerrainQuality, phone: boolean): number {
  if (phone) return 3
  switch (quality) {
    case 'low':
      return 6
    case 'medium':
      return 8
    case 'standard':
      return 9
    default:
      return 11
  }
}

/** RGBA master plus one slice target. Phones stay lighter. */
function stripByteBudget(quality: TerrainQuality, phone: boolean): number {
  if (phone) return 6 * 1024 * 1024
  switch (quality) {
    case 'low':
      return 8 * 1024 * 1024
    case 'medium':
      return 12 * 1024 * 1024
    case 'standard':
      return 16 * 1024 * 1024
    default:
      return 24 * 1024 * 1024
  }
}

export function panoStripMasterSize(ppd: number): { width: number; height: number } {
  const safe = Math.max(1, ppd)
  return {
    width: Math.max(1, Math.round(360 * safe)),
    height: Math.max(1, Math.round(PANO_STRIP_SPAN_DEG * safe)),
  }
}

function masterBytes(ppd: number): number {
  const { width, height } = panoStripMasterSize(ppd)
  return width * height * 4
}

/**
 * Sharp pixels per degree that fit the device. Draft is half of that, at
 * least 2 on desktop and 1 on a phone.
 */
export function panoStripPixelsPerDegree(input: {
  quality: TerrainQuality
  phone: boolean
  pass: PanoStripPass
}): number {
  const budget = stripByteBudget(input.quality, input.phone)
  let sharp = preferredSharpPpd(input.quality, input.phone)
  while (sharp > 1 && masterBytes(sharp) > budget) sharp -= 1
  if (input.pass === 'draft') {
    return Math.max(input.phone ? 1 : 2, Math.round(sharp / 2))
  }
  return sharp
}

export function panoStripSlicesPerFrame(phone: boolean): number {
  return phone ? 1 : PANO_STRIP_SLICES_PER_FRAME_MAX
}

function wrap360(deg: number): number {
  const x = deg % 360
  return x < 0 ? x + 360 : x
}

function masterColumn(azimuthDeg: number, width: number): number {
  const u = wrap360(azimuthDeg) / 360
  return Math.min(width - 1, Math.max(0, Math.floor(u * width)))
}

function masterRow(altitudeDeg: number, height: number): number {
  const t = (PANO_STRIP_TOP_DEG - altitudeDeg) / PANO_STRIP_SPAN_DEG
  return Math.min(height - 1, Math.max(0, Math.floor(t * height)))
}

/**
 * Order that starts on the slice under `startAzimuthDeg` and walks outward,
 * so the direction you are looking at fills in first.
 */
function outwardOrder(count: number, startAzimuthDeg: number, sliceDeg: number): number[] {
  const start = Math.floor(wrap360(startAzimuthDeg) / sliceDeg) % count
  const order: number[] = []
  for (let j = 0; j < count; j += 1) {
    const i = (start + (j % 2 ? -((j + 1) / 2) : j / 2) + count) % count
    order.push(i)
  }
  return order
}

export function buildPanoStripJob(input: {
  quality: TerrainQuality
  phone: boolean
  pass: PanoStripPass
  startAzimuthDeg: number
}): PanoStripJob {
  const ppd = panoStripPixelsPerDegree(input)
  const { width, height } = panoStripMasterSize(ppd)
  const sliceDeg =
    input.pass === 'draft' ? PANO_STRIP_DRAFT_SLICE_DEG : PANO_STRIP_SHARP_SLICE_DEG
  const count = Math.round(360 / sliceDeg)
  const halfStep = sliceDeg / 2
  const slices: PanoStripSlice[] = []
  for (const tier of PANO_STRIP_TIERS) {
    // A pitched rectilinear camera sees a curved altitude parallel. Fit the
    // tier corners, including the draft's wider longitude interval.
    const basis = stripCameraBasis(0, tier.elevDeg)
    let halfH = halfStep
    let halfV = tier.halfVDeg
    for (const altitude of [tier.loDeg, tier.hiDeg]) {
      const corner = directionFromAltAz(halfStep, altitude)
      const depth = dot3(corner, basis.forward)
      halfH = Math.max(halfH, Math.atan2(Math.abs(corner.x), depth) * R2D)
      halfV = Math.max(halfV, Math.atan2(Math.abs(dot3(corner, basis.up)), depth) * R2D)
    }
    const y0 = masterRow(tier.hiDeg, height)
    const y1 = Math.min(height, masterRow(tier.loDeg, height) + 1)
    for (const index of outwardOrder(count, input.startAzimuthDeg, sliceDeg)) {
      const azimuthDeg = index * sliceDeg + sliceDeg / 2
      const xStart = Math.round((index / count) * width)
      const xEnd = Math.round(((index + 1) / count) * width)
      slices.push({
        tier: tier.id,
        azimuthDeg,
        elevDeg: tier.elevDeg,
        halfHDeg: halfH + PANO_STRIP_SLICE_MARGIN_DEG,
        halfVDeg: halfV + PANO_STRIP_SLICE_MARGIN_DEG,
        loDeg: tier.loDeg,
        hiDeg: tier.hiDeg,
        x0: xStart,
        x1: xEnd,
        y0,
        y1,
      })
    }
  }
  return { pass: input.pass, width, height, ppd, slices }
}

export type PanoStripBuild = {
  phase: 'draft' | 'sharp' | 'done'
  /** Index of the next slice inside the current phase. */
  cursor: number
  draft: PanoStripJob
  sharp: PanoStripJob
}

export function createPanoStripBuild(input: {
  quality: TerrainQuality
  phone: boolean
  startAzimuthDeg: number
}): PanoStripBuild {
  return {
    phase: 'draft',
    cursor: 0,
    draft: buildPanoStripJob({ ...input, pass: 'draft' }),
    sharp: buildPanoStripJob({ ...input, pass: 'sharp' }),
  }
}

/** At most `budget` slices. Draft finishes before sharp starts. */
export function takePanoStripSlices(
  build: PanoStripBuild,
  budget: number,
): { build: PanoStripBuild; slices: PanoStripSlice[] } {
  const limit = Math.max(0, Math.min(PANO_STRIP_SLICES_PER_FRAME_MAX, Math.floor(budget)))
  if (limit === 0 || build.phase === 'done') return { build, slices: [] }
  const slices: PanoStripSlice[] = []
  let phase = build.phase as 'draft' | 'sharp' | 'done'
  let cursor = build.cursor
  while (slices.length < limit && phase !== 'done') {
    const job = phase === 'draft' ? build.draft : build.sharp
    if (cursor >= job.slices.length) {
      if (phase === 'draft') {
        phase = 'sharp'
        cursor = 0
        continue
      }
      phase = 'done'
      break
    }
    const next = job.slices[cursor]
    if (next) slices.push(next)
    cursor += 1
  }
  return {
    slices,
    build: { ...build, phase, cursor },
  }
}

export type StripViewSample = {
  azimuthDeg: number
  altitudeDeg: number
}

/**
 * Cylindrical vertical limits. tan of ±90° is infinite, so this view stops
 * at ±78°. The master still stores ±90°. Equirectangular shows the poles.
 */
export const PANO_STRIP_CYL_TOP_DEG = 78
export const PANO_STRIP_CYL_BOT_DEG = -78

/**
 * View height for a given width so one degree at the horizon is as many
 * pixels as one degree of azimuth.
 */
export function cylindricalViewHeight(viewW: number): number {
  const yTop = Math.tan(PANO_STRIP_CYL_TOP_DEG * D2R)
  const yBot = Math.tan(PANO_STRIP_CYL_BOT_DEG * D2R)
  return Math.max(1, (viewW * (yTop - yBot)) / (2 * Math.PI))
}

/** 0 at the top of a cylindrical view, 1 at the bottom. */
export function cylindricalAltitudeT(altitudeDeg: number): number {
  const yTop = Math.tan(PANO_STRIP_CYL_TOP_DEG * D2R)
  const yBot = Math.tan(PANO_STRIP_CYL_BOT_DEG * D2R)
  const y = Math.tan(
    Math.min(PANO_STRIP_CYL_TOP_DEG, Math.max(PANO_STRIP_CYL_BOT_DEG, altitudeDeg)) *
      D2R,
  )
  return (y - yTop) / (yBot - yTop)
}

export function cylindricalViewSample(
  xPx: number,
  yPx: number,
  viewW: number,
  viewH: number,
  originAzimuthDeg: number,
): StripViewSample {
  const azimuthDeg = originAzimuthDeg + (xPx / Math.max(viewW, 1) - 0.5) * 360
  const yTop = Math.tan(PANO_STRIP_CYL_TOP_DEG * D2R)
  const yBot = Math.tan(PANO_STRIP_CYL_BOT_DEG * D2R)
  const t = Math.min(1, Math.max(0, yPx / Math.max(viewH, 1)))
  const altitudeDeg = Math.atan(yTop + (yBot - yTop) * t) * R2D
  return { azimuthDeg: wrap360(azimuthDeg), altitudeDeg }
}

/** Equirectangular read: pixel height is proportional to degrees. */
export function equirectViewSample(
  xPx: number,
  yPx: number,
  viewW: number,
  viewH: number,
  originAzimuthDeg: number,
): StripViewSample {
  const azimuthDeg = originAzimuthDeg + (xPx / Math.max(viewW, 1) - 0.5) * 360
  const t = Math.min(1, Math.max(0, yPx / Math.max(viewH, 1)))
  const altitudeDeg = PANO_STRIP_TOP_DEG - t * PANO_STRIP_SPAN_DEG
  return { azimuthDeg: wrap360(azimuthDeg), altitudeDeg }
}

export function viewSample(
  projection: PanoStripProjection,
  xPx: number,
  yPx: number,
  viewW: number,
  viewH: number,
  originAzimuthDeg: number,
): StripViewSample {
  return projection === 'equirectangular'
    ? equirectViewSample(xPx, yPx, viewW, viewH, originAzimuthDeg)
    : cylindricalViewSample(xPx, yPx, viewW, viewH, originAzimuthDeg)
}

export type Vec3 = { x: number; y: number; z: number }

/** Same aim as ImmersiveView: yaw from north, pitch up, world Y up. */
export function stripLookDirection(yawDeg: number, pitchDeg: number): Vec3 {
  const yaw = yawDeg * D2R
  const pitch = pitchDeg * D2R
  const cp = Math.cos(pitch)
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  }
}

export function stripCameraBasis(yawDeg: number, pitchDeg: number): {
  forward: Vec3
  right: Vec3
  up: Vec3
} {
  const forward = stripLookDirection(yawDeg, pitchDeg)
  const zAxis: Vec3 = { x: -forward.x, y: -forward.y, z: -forward.z }
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 }
  let right = normalize3(cross3(worldUp, zAxis))
  if (!right) {
    const yaw = yawDeg * D2R
    right = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) }
  }
  return { forward, right, up: cross3(zAxis, right) }
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

function normalize3(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z)
  if (len < 1e-8) return null
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}

export function directionFromAltAz(azimuthDeg: number, altitudeDeg: number): Vec3 {
  return stripLookDirection(azimuthDeg, altitudeDeg)
}

/**
 * Perspective UV of a sky direction inside a rectilinear slice.
 * Null when the direction is behind the camera or outside the frame.
 */
export function sliceSampleUv(
  azimuthDeg: number,
  altitudeDeg: number,
  slice: Pick<PanoStripSlice, 'azimuthDeg' | 'elevDeg' | 'halfHDeg' | 'halfVDeg' | 'loDeg' | 'hiDeg'>,
): { u: number; v: number } | null {
  if (altitudeDeg < slice.loDeg - 0.05 || altitudeDeg > slice.hiDeg + 0.05) return null
  const basis = stripCameraBasis(slice.azimuthDeg, slice.elevDeg)
  const dir = directionFromAltAz(azimuthDeg, altitudeDeg)
  const x = dot3(dir, basis.right)
  const y = dot3(dir, basis.up)
  const z = dot3(dir, basis.forward)
  if (z <= 0.02) return null
  const tanH = Math.tan(slice.halfHDeg * D2R)
  const tanV = Math.tan(slice.halfVDeg * D2R)
  const u = 0.5 + x / z / (2 * tanH)
  const v = 0.5 + y / z / (2 * tanV)
  if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) return null
  return { u, v }
}

/** Master pixel for an azimuth and altitude. y = 0 is +90°. */
export function masterPixel(
  azimuthDeg: number,
  altitudeDeg: number,
  width: number,
  height: number,
): { x: number; y: number } {
  return {
    x: masterColumn(azimuthDeg, width),
    y: masterRow(altitudeDeg, height),
  }
}
