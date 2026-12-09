/**
 * Shot plan for a rectilinear panorama.
 *
 * The crop is a box on the sky: left azimuth, width, bottom altitude, top
 * altitude (« up to »). Rows are spaced by the vertical field × (1 − overlap)
 * and centred on that box. A frame tilted off the horizon covers more azimuth
 * than its horizontal field, so each row gets its own step and frame count.
 * A full circle closes exactly (the step shrinks, the overlap grows).
 *
 * Near the gimbal poles the same pitch clamp as the column grid applies
 * (`panoramaRowStepDeg` / `panoramaTopRowPitch`): rows keep their spacing
 * and stay inside ±89°.
 *
 * Optical tiles in the 3D view still use the column × row grid until the
 * crop replaces that grid in the panel. This function is the plan both
 * will share.
 */
import {
  panoramaRowStepDeg,
  panoramaTopRowPitch,
} from './panorama'

const D2R = Math.PI / 180
const R2D = 180 / Math.PI

/** Overlap the shot plan accepts. The column slider still uses the wider range. */
export const PANO_PLAN_OVERLAP_MIN = 20
export const PANO_PLAN_OVERLAP_MAX = 60
export const PANO_PLAN_OVERLAP_DEFAULT = 30

export const PANO_PLAN_WIDTH_PRESETS_DEG = [90, 120, 180, 240, 360] as const
/** Top of the crop (« up to »), degrees above the horizon. */
export const PANO_PLAN_TOP_PRESETS_DEG = [20, 30, 45, 60, 90] as const

/** Default crop: 120° wide, from −8° up to +40°. */
export const PANO_PLAN_DEFAULT_WIDTH_DEG = 120
export const PANO_PLAN_DEFAULT_LO_ALT_DEG = -8
export const PANO_PLAN_DEFAULT_HI_ALT_DEG = 40

/** Strip the panorama band will cover. The crop cannot leave this range. */
export const PANO_STRIP_TOP_DEG = 90
export const PANO_STRIP_BOT_DEG = -90

const PITCH_LIMIT_DEG = 89

export type PanoShotPlanInput = {
  /** Left edge of the crop, degrees azimuth (may be outside 0–360). */
  azimuthDeg: number
  /** Crop width, degrees. 359° and above is a closed 360° circle. */
  widthDeg: number
  /** Bottom of the crop, degrees altitude. */
  loAltDeg: number
  /** Top of the crop, degrees altitude. */
  hiAltDeg: number
  /** Horizontal field of one frame, as the camera is held. */
  acrossDeg: number
  /** Vertical field of one frame, as the camera is held. */
  downDeg: number
  /** Requested overlap, percent. Clamped to 20–60. */
  overlapPercent: number
}

/** One row of the plan. Row 1 is the lowest tilt. */
export type PanoShotRow = {
  index: number
  /** Camera pitch, degrees (+ is up). */
  tiltDeg: number
  count: number
  /** Azimuth step between frame centres, degrees. */
  stepDeg: number
  /** Azimuth width of one frame at this tilt. */
  spanDeg: number
  /** First frame centre, degrees in [0, 360). */
  fromDeg: number
  /** Last frame centre, degrees in [0, 360). */
  toDeg: number
  /** Overlap this row actually shoots, percent. */
  actualOverlapPercent: number
  /** How many degrees of the crop this row fails to cover. 0 when it covers. */
  shortfallDeg: number
  azimuthsDeg: number[]
}

/** One exposure, top row first, left to right (motorized-head order). */
export type PanoShot = {
  /** 1-based, top-left to bottom-right. */
  index: number
  /** 0 is the top row. */
  row: number
  col: number
  yawDeg: number
  pitchDeg: number
}

export type PanoShotPlan = {
  rows: PanoShotRow[]
  shots: PanoShot[]
  total: number
  /** Pitch step between rows, after the pole clamp. */
  stepPitchDeg: number
  overlapPercent: number
  /** True when any row leaves a hole in the crop. */
  hasGap: boolean
  /** First shot (top, left) and last shot (bottom, right). */
  head: {
    yawStartDeg: number
    yawEndDeg: number
    pitchStartDeg: number
    pitchEndDeg: number
  }
}

export function clampPanoPlanOverlap(percent: number): number {
  if (!Number.isFinite(percent)) return PANO_PLAN_OVERLAP_DEFAULT
  return Math.min(
    PANO_PLAN_OVERLAP_MAX,
    Math.max(PANO_PLAN_OVERLAP_MIN, Math.round(percent)),
  )
}

function wrapAzimuthDeg(deg: number): number {
  const x = deg % 360
  return x < 0 ? x + 360 : x
}

/**
 * Azimuth a rectilinear frame covers when aimed at `tiltDeg`.
 * Level: this is the horizontal field. Tilted: the same sensor
 * subtends more azimuth because the sphere narrows.
 */
export function frameAzimuthSpanDeg(acrossDeg: number, tiltDeg: number): number {
  const across = Math.max(0, acrossDeg)
  if (!(across > 0) || !Number.isFinite(tiltDeg)) return 0
  const tilt = Math.min(84, Math.abs(tiltDeg))
  const span =
    2 *
    Math.atan(Math.tan((across / 2) * D2R) / Math.cos(tilt * D2R)) *
    R2D
  if (!Number.isFinite(span) || span <= 0) return Math.min(360, across)
  return Math.min(360, span)
}

function clampCrop(input: PanoShotPlanInput): {
  azimuthDeg: number
  widthDeg: number
  lo: number
  hi: number
  across: number
  down: number
  overlapPercent: number
} {
  const overlapPercent = clampPanoPlanOverlap(input.overlapPercent)
  const widthDeg = Math.min(360, Math.max(1, input.widthDeg))
  let lo = Number.isFinite(input.loAltDeg)
    ? input.loAltDeg
    : PANO_PLAN_DEFAULT_LO_ALT_DEG
  let hi = Number.isFinite(input.hiAltDeg)
    ? input.hiAltDeg
    : PANO_PLAN_DEFAULT_HI_ALT_DEG
  if (hi < lo) {
    const swap = lo
    lo = hi
    hi = swap
  }
  lo = Math.max(PANO_STRIP_BOT_DEG, Math.min(PITCH_LIMIT_DEG, lo))
  hi = Math.max(lo + 1, Math.min(PANO_STRIP_TOP_DEG, hi))
  return {
    azimuthDeg: Number.isFinite(input.azimuthDeg) ? input.azimuthDeg : 0,
    widthDeg: Number.isFinite(widthDeg) ? widthDeg : PANO_PLAN_DEFAULT_WIDTH_DEG,
    lo,
    hi,
    across: Math.max(0.5, input.acrossDeg),
    down: Math.max(0.5, input.downDeg),
    overlapPercent,
  }
}

export function buildPanoramaShotPlan(input: PanoShotPlanInput): PanoShotPlan {
  const crop = clampCrop(input)
  const ov = crop.overlapPercent / 100
  const height = crop.hi - crop.lo
  let stepPitch = crop.down * (1 - ov)
  const rowCount =
    height <= crop.down
      ? 1
      : Math.ceil((height - crop.down) / stepPitch - 1e-6) + 1
  const covered = crop.down + (rowCount - 1) * stepPitch
  let bottomTilt = crop.lo + crop.down / 2 - (covered - height) / 2
  const topTilt = bottomTilt + (rowCount - 1) * stepPitch
  const limitedStep = panoramaRowStepDeg(
    crop.down,
    crop.overlapPercent,
    rowCount,
  )
  if (
    topTilt > PITCH_LIMIT_DEG + 1e-6 ||
    bottomTilt < -PITCH_LIMIT_DEG - 1e-6 ||
    limitedStep < stepPitch - 1e-6
  ) {
    stepPitch = limitedStep
    const center = (crop.lo + crop.hi) / 2
    const top = panoramaTopRowPitch(center, rowCount, stepPitch)
    bottomTilt = top - (rowCount - 1) * stepPitch
  } else if (rowCount === 1) {
    bottomTilt = Math.min(
      PITCH_LIMIT_DEG,
      Math.max(-PITCH_LIMIT_DEG, bottomTilt),
    )
  }

  const closed = crop.widthDeg >= 359
  const rows: PanoShotRow[] = []
  for (let r = 0; r < rowCount; r += 1) {
    const tiltDeg = bottomTilt + r * stepPitch
    const spanDeg = frameAzimuthSpanDeg(crop.across, tiltDeg)
    let stepDeg = spanDeg * (1 - ov)
    let count: number
    let first: number
    if (closed) {
      count = Math.max(1, Math.ceil(360 / Math.max(stepDeg, 1e-6) - 1e-6))
      stepDeg = 360 / count
      first = crop.azimuthDeg
    } else if (crop.widthDeg <= spanDeg) {
      count = 1
      const coverage = spanDeg
      first = crop.azimuthDeg + spanDeg / 2 - (coverage - crop.widthDeg) / 2
    } else {
      count =
        Math.ceil((crop.widthDeg - spanDeg) / Math.max(stepDeg, 1e-6) - 1e-6) +
        1
      const coverage = spanDeg + (count - 1) * stepDeg
      first = crop.azimuthDeg + spanDeg / 2 - (coverage - crop.widthDeg) / 2
    }
    const azimuthsDeg = Array.from({ length: count }, (_, i) =>
      wrapAzimuthDeg(first + i * stepDeg),
    )
    const coverageDeg = closed
      ? count * stepDeg
      : count <= 1
        ? spanDeg
        : spanDeg + (count - 1) * stepDeg
    const target = closed ? 360 : crop.widthDeg
    const shortfallDeg = Math.max(0, target - coverageDeg)
    rows.push({
      index: r + 1,
      tiltDeg,
      count,
      stepDeg,
      spanDeg,
      fromDeg: azimuthsDeg[0] ?? wrapAzimuthDeg(first),
      toDeg: azimuthsDeg[count - 1] ?? wrapAzimuthDeg(first),
      actualOverlapPercent: spanDeg > 0 ? (1 - stepDeg / spanDeg) * 100 : 0,
      shortfallDeg,
      azimuthsDeg,
    })
  }

  const shots: PanoShot[] = []
  let shotIndex = 1
  for (let r = rows.length - 1; r >= 0; r -= 1) {
    const row = rows[r]!
    const shootingRow = rows.length - 1 - r
    row.azimuthsDeg.forEach((yawDeg, col) => {
      shots.push({
        index: shotIndex,
        row: shootingRow,
        col,
        yawDeg,
        pitchDeg: row.tiltDeg,
      })
      shotIndex += 1
    })
  }

  const firstShot = shots[0]
  const lastShot = shots[shots.length - 1]
  const hasGap = rows.some((row) => row.shortfallDeg > 0.05)
  return {
    rows,
    shots,
    total: shots.length,
    stepPitchDeg: rowCount > 1 ? stepPitch : 0,
    overlapPercent: crop.overlapPercent,
    hasGap,
    head: {
      yawStartDeg: firstShot?.yawDeg ?? wrapAzimuthDeg(crop.azimuthDeg),
      yawEndDeg: lastShot?.yawDeg ?? wrapAzimuthDeg(crop.azimuthDeg),
      pitchStartDeg: firstShot?.pitchDeg ?? bottomTilt,
      pitchEndDeg: lastShot?.pitchDeg ?? bottomTilt,
    },
  }
}
