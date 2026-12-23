/** Density slider 0…2 → absolute mag depth (primary star-count control). */
export const STAR_MAG_DEPTH_MIN = 0
export const STAR_MAG_DEPTH_MAX = 2
export const STAR_MAG_DEPTH_DEFAULT = STAR_MAG_DEPTH_MAX

/**
 * Multiplier on how much zooming adds stars beyond the density floor.
 * 0 = density alone (same limit at every FOV); 1 = default zoom reveal.
 */
export const STAR_ZOOM_SPAN_MIN = 0
export const STAR_ZOOM_SPAN_MAX = 1.5
export const STAR_ZOOM_SPAN_DEFAULT = 1

/** FOV anchors for the secondary zoom reveal. */
export const STAR_MAG_WIDE_FOV_DEG = 100
export const STAR_MAG_TELE_FOV_DEG = 8
/** Mag limit at density=0, wide FOV (naked-eye bright set). */
export const STAR_MAG_WIDE_DEFAULT = 4.0
/** Mag limit at density=max or full tele reveal (full HYG bright extract). */
export const STAR_MAG_TELE_DEFAULT = 7

export function clampStarMagDepth(value: number): number {
  if (!Number.isFinite(value)) return STAR_MAG_DEPTH_DEFAULT
  return Math.min(STAR_MAG_DEPTH_MAX, Math.max(STAR_MAG_DEPTH_MIN, value))
}

export function clampStarZoomSpan(value: number): number {
  if (!Number.isFinite(value)) return STAR_ZOOM_SPAN_DEFAULT
  return Math.min(STAR_ZOOM_SPAN_MAX, Math.max(STAR_ZOOM_SPAN_MIN, value))
}

/** Global star luminance multiplier (1 = default). */
export const STAR_BRIGHTNESS_MIN = 0.15
export const STAR_BRIGHTNESS_MAX = 2.5
export const STAR_BRIGHTNESS_DEFAULT = 1

export function clampStarBrightness(value: number): number {
  if (!Number.isFinite(value)) return STAR_BRIGHTNESS_DEFAULT
  return Math.min(STAR_BRIGHTNESS_MAX, Math.max(STAR_BRIGHTNESS_MIN, value))
}

/** Halo / bloom on bright stars (0 = pinpricks only, 1 = soft max / default). */
export const STAR_GLOW_MIN = 0
export const STAR_GLOW_MAX = 1
export const STAR_GLOW_DEFAULT = 0.65

export function clampStarGlow(value: number): number {
  if (!Number.isFinite(value)) return STAR_GLOW_DEFAULT
  return Math.min(STAR_GLOW_MAX, Math.max(STAR_GLOW_MIN, value))
}

export function clampStarMagLimit(value: number): number {
  return Number.isFinite(value) ? Math.min(STAR_MAG_TELE_DEFAULT, Math.max(STAR_MAG_WIDE_DEFAULT, value)) : STAR_MAG_TELE_DEFAULT
}

export type StarRevealOptions = {
  twilightCutoff?: number
  nakedEye?: boolean
  limit?: number
  /** Density 0…2 — primary control of how many stars are shown. */
  depth?: number
  /** How much zooming adds stars above the density floor (1 = default). */
  zoomSpan?: number
  /**
   * Subtract from the FOV mag limit (light pollution / NELM crush).
   * Keeps at least mag ~1.8 so planets & brightest stars remain.
   */
  magPenalty?: number
}

/** Brightest stars / planets still visible under heavy urban wash. */
export const STAR_MAG_LIMIT_FLOOR = 1.8

// Visual approximation. First magnitude admitted at zero intensity, then
// fade each star in over 1.5 mag. Leave the entire catalogue intact at night.
export const TWILIGHT_FADE = 1.5
export const DARK_SKY_CUTOFF = STAR_MAG_TELE_DEFAULT + TWILIGHT_FADE
export function twilightStarCutoff(sunAltitudeDeg: number) {
  const t = Math.min(1, Math.max(0, -sunAltitudeDeg / 16))
  // Roughly mag 3 at -6°, mag 7.5 at -12°, flattening at -16°.
  return -2 + (DARK_SKY_CUTOFF + 2) * t * (1.25 + t * (0.5 - 0.75 * t))
}

// Separate screen-density cap for the normal preview. Fade the last 0.6 mag
// before culling so the catalogue doesn't pop when crossing a zoom threshold.
export const STAR_WIDE_FADE = 0.6
export function previewStarCutoff(fov: number, opts?: StarRevealOptions & { photoCapture?: boolean }) {
  const full = STAR_MAG_TELE_DEFAULT + STAR_WIDE_FADE
  if (opts?.nakedEye || opts?.photoCapture || fov <= 40) return full
  const gain = clampStarZoomSpan(opts?.zoomSpan ?? STAR_ZOOM_SPAN_DEFAULT)
  return Math.max(STAR_MAG_WIDE_DEFAULT, full - 1.05 * gain * Math.log2(fov / 40))
}

// Visual calibration relative to a dark sky. Moon strength already includes
// phase, horizon fade, eclipse, atmosphere and twilight. Continue the altitude
// response above the first 15° and add light in linear units before taking logs.
export function moonStarBackground(strength: number, up: number, siteLoss: number) {
  if (!(strength > 0 && up > 0)) return 0
  const moon = strength * Math.sqrt(Math.min(1, up))
  const existingSky = 10 ** (Math.max(0, siteLoss) / 1.25)
  return 12 * moon / existingSky
}

function mapLinear(
  x: number,
  a1: number,
  a2: number,
  b1: number,
  b2: number,
): number {
  if (a2 === a1) return b1
  return b1 + ((x - a1) * (b2 - b1)) / (a2 - a1)
}

/**
 * Faintest magnitude revealed at this FOV.
 *
 * Density is the primary control (always changes the limit at wide FOV).
 * Zoom span only adds extra stars when zooming in, if density isn't already maxed.
 */
export function starMagLimitForFov(
  fovYDeg: number,
  opts?: StarRevealOptions,
): number {
  const rawPenalty = opts?.magPenalty ?? 0
  const penalty = Number.isFinite(rawPenalty) ? Math.max(0, rawPenalty) : 0
  if (opts?.nakedEye) {
    return Math.max(STAR_MAG_LIMIT_FLOOR, STAR_MAG_TELE_DEFAULT - penalty)
  }
  const density = clampStarMagDepth(opts?.depth ?? STAR_MAG_DEPTH_DEFAULT)
  const zoomSpan = clampStarZoomSpan(opts?.zoomSpan ?? STAR_ZOOM_SPAN_DEFAULT)

  // Density 0 → wide default; density 2 → full catalog. Always.
  const densityLimit = opts?.limit != null ? clampStarMagLimit(opts.limit) : mapLinear(
    density,
    STAR_MAG_DEPTH_MIN,
    STAR_MAG_DEPTH_MAX,
    STAR_MAG_WIDE_DEFAULT,
    STAR_MAG_TELE_DEFAULT,
  )

  const fov = Math.min(
    STAR_MAG_WIDE_FOV_DEG,
    Math.max(STAR_MAG_TELE_FOV_DEG, fovYDeg),
  )
  const zoomT = mapLinear(
    fov,
    STAR_MAG_WIDE_FOV_DEG,
    STAR_MAG_TELE_FOV_DEG,
    0,
    1,
  )
  const headroom = STAR_MAG_TELE_DEFAULT - densityLimit
  const limit = densityLimit + headroom * zoomT * zoomSpan

  return Math.min(
    STAR_MAG_TELE_DEFAULT,
    Math.max(STAR_MAG_LIMIT_FLOOR, limit - penalty),
  )
}
