/** Initial map framing when no spot is selected yet (globe-friendly zoom). */
export const DEFAULT_MAP_VIEW = {
  lat: 46.2,
  lon: 2.2,
  bearingDeg: 0,
  pitchDeg: 45,
  zoom: 3.4,
} as const

/** Default lens / tripod height above ground (m). Also used when eye height is null. */
export const TRIPOD_HEIGHT_M = 1.7
/** Stepper / nudge interval for lens elevation above ground (m). */
export const EYE_HEIGHT_STEP_M = 0.5
/** Floor for eye / tripod elevation above ground (m). Never below this. */
export const EYE_HEIGHT_MIN_M = 1.0

/** Base horizontal step distance in immersive 3D (m) at ×1. */
export const MOVE_STEP_BASE_M = 1
/** Cycle of horizontal movement step multipliers in immersive 3D. */
export const MOVE_STEP_MULTIPLIERS = [1, 2, 5, 10] as const
export type MoveStepMultiplier = (typeof MOVE_STEP_MULTIPLIERS)[number]

/** Return the next movement multiplier in the ×1 → ×2 → ×5 → ×10 → ×1 cycle. */
export function nextMoveStepMultiplier(
  current: MoveStepMultiplier,
): MoveStepMultiplier {
  const idx = MOVE_STEP_MULTIPLIERS.indexOf(current)
  return MOVE_STEP_MULTIPLIERS[(idx + 1) % MOVE_STEP_MULTIPLIERS.length]
}

/**
 * Resolve lens elevation above ground for UI + Three.js.
 * `null` / non-finite → {@link TRIPOD_HEIGHT_M} (1.7 m).
 * Anything below {@link EYE_HEIGHT_MIN_M} → 1.0 m.
 */
export function clampEyeHeightM(
  meters: number | null | undefined,
): number {
  if (meters == null || !Number.isFinite(meters)) return TRIPOD_HEIGHT_M
  return Math.max(EYE_HEIGHT_MIN_M, meters)
}
