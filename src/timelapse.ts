import { t } from './i18n'
import { cameraProfile } from './cameraProfiles'

/** Timelapse planner — exposure cadence + mount mode for sequence preview. */

export type TimelapseSupport = 'fixed' | 'equatorial' | 'motorized'

export const TIMELAPSE_SUPPORTS: readonly TimelapseSupport[] = [
  'fixed',
  'equatorial',
  'motorized',
] as const

/** Localized support label (call at render time). */
export function timelapseSupportLabel(support: TimelapseSupport): string {
  if (support === 'motorized') return t('viewfinder.tlapse.supportMotor')
  return t(
    support === 'equatorial'
      ? 'viewfinder.tlapse.supportEq'
      : 'viewfinder.tlapse.supportFixed',
  )
}

export type TimelapseAim = { yaw: number; pitch: number }
export type TimelapseMotion = {
  /** Equal endpoints can be intentional (rail shot or full turn). */
  confirmed?: boolean
  start: TimelapseAim
  end: TimelapseAim
  /** Take the complementary azimuth arc, including a full turn for equal bearings. */
  longPan?: boolean
  /** Total 3D travel and signed vertical component, in centimetres. */
  railCm: number
  railRiseCm?: number
  railAz: number
}

export type TimelapsePlan = {
  cameraModel?: string
  megapixels: number
  aperture: number
  /** Exposure length (seconds) — planning only; interval starts next pose. */
  poseS: number
  /** Seconds between successive exposure starts. */
  intervalS: number
  /** Total capture window (minutes). */
  durationMin: number
  /** Playback rate for the preview / resulting video (images per second). */
  playbackFps: number
  support: TimelapseSupport
  /** Confirmed sky framing, independent of subsequent viewfinder pans. */
  equatorialStart?: TimelapseAim
  motion?: TimelapseMotion
}

export function hasTimelapseFraming(plan: TimelapsePlan): boolean {
  if (plan.support === 'equatorial') return !!plan.equatorialStart
  const m = plan.motion
  if (plan.support !== 'motorized' || !m) return false
  // Older plans only recorded the two aims.
  return !!m.confirmed || !!m.longPan || m.start.yaw !== m.end.yaw || m.start.pitch !== m.end.pitch
}

export const DEFAULT_TIMELAPSE_PLAN: TimelapsePlan = {
  megapixels: 24,
  aperture: 2.8,
  poseS: 20,
  intervalS: 25,
  durationMin: 120,
  playbackFps: 25,
  support: 'fixed',
}

export const TIMELAPSE_POSE_MIN_S = 1
export const TIMELAPSE_POSE_MAX_S = 6 * 3600
export const TIMELAPSE_INTERVAL_MIN_S = 1
export const TIMELAPSE_INTERVAL_MAX_S = 24 * 3600
export const TIMELAPSE_DURATION_MIN_MIN = 1
export const TIMELAPSE_DURATION_MAX_MIN = 24 * 60
export const TIMELAPSE_FPS_MIN = 1
export const TIMELAPSE_FPS_MAX = 60
/** Soft cap so preview stays interactive on long plans. */
export const TIMELAPSE_PREVIEW_MAX_WALL_S = 20

export function normalizeTimelapseSupport(value: unknown): TimelapseSupport {
  return TIMELAPSE_SUPPORTS.includes(value as TimelapseSupport)
    ? (value as TimelapseSupport)
    : DEFAULT_TIMELAPSE_PLAN.support
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function clampTimelapsePoseS(value: number): number {
  return clampInt(
    value,
    TIMELAPSE_POSE_MIN_S,
    TIMELAPSE_POSE_MAX_S,
    DEFAULT_TIMELAPSE_PLAN.poseS,
  )
}

export function clampTimelapseIntervalS(value: number, poseS?: number): number {
  const pose = poseS == null ? TIMELAPSE_INTERVAL_MIN_S : clampTimelapsePoseS(poseS)
  const min = Math.max(TIMELAPSE_INTERVAL_MIN_S, pose)
  return clampInt(
    value,
    min,
    TIMELAPSE_INTERVAL_MAX_S,
    Math.max(min, DEFAULT_TIMELAPSE_PLAN.intervalS),
  )
}

export function clampTimelapseDurationMin(value: number): number {
  return clampInt(
    value,
    TIMELAPSE_DURATION_MIN_MIN,
    TIMELAPSE_DURATION_MAX_MIN,
    DEFAULT_TIMELAPSE_PLAN.durationMin,
  )
}

export function clampTimelapsePlaybackFps(value: number): number {
  return clampInt(
    value,
    TIMELAPSE_FPS_MIN,
    TIMELAPSE_FPS_MAX,
    DEFAULT_TIMELAPSE_PLAN.playbackFps,
  )
}

function azimuth(deg: number) {
  const wrapped = deg % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

export function timelapsePanDeg({ start, end, longPan }: TimelapseMotion) {
  const short = azimuth(end.yaw - start.yaw + 180) - 180
  if (!longPan) return short
  return short > 0 ? short - 360 : short + 360
}

function readAim(value: unknown): TimelapseAim | undefined {
  const aim = value as TimelapseAim | null
  if (!aim || !Number.isFinite(aim.yaw) || !Number.isFinite(aim.pitch)) return
  return { yaw: azimuth(aim.yaw), pitch: Math.max(-85, Math.min(85, aim.pitch)) }
}

// Only an explicit length edit changes travel. Rise consumes part of that length.
export function adjustRail(motion: TimelapseMotion, patch: Partial<Pick<TimelapseMotion, 'railCm' | 'railRiseCm' | 'railAz'>>) {
  const railCm = Math.max(1, Math.min(200, Math.round(patch.railCm ?? motion.railCm)))
  const rise = Math.round(patch.railRiseCm ?? motion.railRiseCm ?? 0)
  const railAz = azimuth(Number((patch.railAz ?? motion.railAz).toFixed(2)))
  return { ...motion, railCm, railAz, railRiseCm: Math.max(-railCm, Math.min(railCm, rise)) }
}

export function motionAtShot(motion: TimelapseMotion, index: number, count: number) {
  const fraction = count < 2 ? 0 : Math.max(0, Math.min(1, index / (count - 1)))
  const { start, end, railCm, railAz } = motion
  const pan = timelapsePanDeg(motion)
  const rise = Math.max(-railCm, Math.min(railCm, motion.railRiseCm ?? 0))
  const distance = Math.sqrt(railCm ** 2 - rise ** 2) * fraction / 100
  const bearing = railAz * Math.PI / 180
  return {
    yaw: azimuth(start.yaw + pan * fraction),
    pitch: start.pitch + (end.pitch - start.pitch) * fraction,
    up: rise * fraction / 100,
    east: distance * Math.sin(bearing),
    north: distance * Math.cos(bearing),
  }
}

export function normalizeTimelapsePlan(value: unknown): TimelapsePlan {
  const row =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : null
  if (!row) return { ...DEFAULT_TIMELAPSE_PLAN }
  const poseS = clampTimelapsePoseS(Number(row.poseS))
  const raw = row.motion as TimelapseMotion | undefined
  const start = readAim(raw?.start)
  const end = readAim(raw?.end)
  const railCm = raw && Number.isFinite(raw.railCm) ? Math.min(200, Math.max(0, Math.round(raw.railCm))) : 0
  const rawRise = raw?.railRiseCm ?? 0
  const rise = Number.isFinite(rawRise) ? Math.round(rawRise) : 0
  const motion = raw && start && end ? {
    start, end,
    ...(raw.confirmed === true && { confirmed: true }),
    ...(raw.longPan === true && { longPan: true }),
    railCm,
    railRiseCm: Math.max(-railCm, Math.min(railCm, rise)),
    railAz: Number.isFinite(raw.railAz) ? azimuth(raw.railAz) : 0,
  } : undefined
  const support = normalizeTimelapseSupport(row.support)
  const equatorialStart = readAim(row.equatorialStart)
  const mp = Number(row.megapixels)
  const model = cameraProfile(row.cameraModel)
  const aperture = Number(row.aperture)
  return {
    ...(model && { cameraModel: model.name }),
    megapixels: model?.megapixels ?? (mp >= 1 && mp <= 500 ? mp : DEFAULT_TIMELAPSE_PLAN.megapixels),
    aperture: aperture >= 0.5 && aperture <= 64 ? aperture : DEFAULT_TIMELAPSE_PLAN.aperture,
    poseS,
    intervalS: clampTimelapseIntervalS(Number(row.intervalS), poseS),
    durationMin: Math.max(Math.ceil(poseS / 60), clampTimelapseDurationMin(Number(row.durationMin))),
    playbackFps: clampTimelapsePlaybackFps(Number(row.playbackFps)),
    support: support === 'motorized' && !motion ? 'fixed' : support,
    ...(equatorialStart && { equatorialStart }),
    ...(motion && { motion }),
  }
}

/**
 * Camera / frame roll (deg) that freezes celestial orientation from t0.
 * q is Meeus parallactic angle (east negative); Δq = q0 − q_t.
 */
export function timelapseFieldRollDeg(q0Rad: number, qRad: number): number {
  return ((q0Rad - qRad) * 180) / Math.PI
}

/**
 * Camera roll (deg, `camera.rotateZ` convention) that shows a photo frame
 * tilted by `frameRollDeg` (SVG `rotate`, clockwise on screen) upright:
 * the landscape counter-rotates so the content of the tilted frame is kept.
 */
export function timelapseCameraRollFromFrameDeg(frameRollDeg: number): number {
  return Number.isFinite(frameRollDeg) && frameRollDeg !== 0 ? -frameRollDeg : 0
}

/** Shot count from capture window ÷ interval between starts. */
export function timelapseShotCount(
  durationMin: number,
  intervalS: number,
): number {
  const duration = clampTimelapseDurationMin(durationMin)
  const interval = clampTimelapseIntervalS(intervalS)
  if (interval <= 0) return 0
  return Math.max(1, Math.floor((duration * 60) / interval))
}

/** Resulting video length at the chosen playback rate. */
export function timelapseVideoSeconds(
  shotCount: number,
  playbackFps: number,
): number {
  const fps = clampTimelapsePlaybackFps(playbackFps)
  if (fps <= 0 || shotCount <= 0) return 0
  return shotCount / fps
}

export function formatTimelapseVideoSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 s'
  if (seconds < 10) return `${seconds.toFixed(1)} s`
  if (seconds < 60) return `${Math.round(seconds * 10) / 10} s`
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds - m * 60)
  return s > 0 ? `${m} min ${s} s` : `${m} min`
}

/**
 * Wall-clock delay between preview frames. Speeds up very long sequences
 * so preview finishes within TIMELAPSE_PREVIEW_MAX_WALL_S.
 */
export function timelapsePreviewFrameDelayMs(
  shotCount: number,
  playbackFps: number,
): number {
  const fps = clampTimelapsePlaybackFps(playbackFps)
  const naturalMs = 1000 / fps
  if (shotCount <= 1) return naturalMs
  const naturalWallS = shotCount / fps
  if (naturalWallS <= TIMELAPSE_PREVIEW_MAX_WALL_S) return naturalMs
  return (TIMELAPSE_PREVIEW_MAX_WALL_S * 1000) / shotCount
}

/** UTC of shot index `i` (0-based) from sequence start. */
export function timelapseShotUtcMs(
  startUtcMs: number,
  intervalS: number,
  shotIndex: number,
): number {
  return startUtcMs + shotIndex * clampTimelapseIntervalS(intervalS) * 1000
}

/** Sidereal day (IAU) — sky turns 2π in this many seconds. */
export const SIDEREAL_DAY_S = 86_164.0905

/** Earth rotation rate on the celestial equator (° / s). */
export const SIDEREAL_DEG_PER_S = 360 / SIDEREAL_DAY_S

/** Approximate threshold in seconds. Round only for display. */
export function timelapseRuleOf500PoseS(focalMm: number, cropFactor = 1): number {
  const f = Number.isFinite(focalMm) && focalMm > 0 ? focalMm : 24
  return 500 / (f * cropFactor)
}

/**
 * Sky arc (rad) swept during one exposure on a fixed tripod.
 * Equatorial tracking → 0 (no trail).
 */
export function timelapseStarTrailArcRad(
  poseS: number,
  support: TimelapseSupport,
): number {
  if (support === 'equatorial') return 0
  // Single-frame checks also support fractional seconds at long focal lengths.
  const pose = Number.isFinite(poseS) ? Math.max(0, Math.min(TIMELAPSE_POSE_MAX_S, poseS)) : 0
  return (pose * 2 * Math.PI) / SIDEREAL_DAY_S
}
