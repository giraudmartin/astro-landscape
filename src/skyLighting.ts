import { sampleAtmospherePalette, twilightEnvelope } from './atmosphereSky'
import { t } from './i18n'

export type SkyEventId =
  | 'day'
  | 'golden'
  | 'sunset'
  | 'sunrise'
  | 'blue_hour'
  | 'nautical'
  | 'astronomical'
  | 'night'

export type SkyEvent = {
  id: SkyEventId
  label: string
}

export function skyEventFromSunAltitude(
  sunAltitudeDeg: number,
  opts?: { morning?: boolean },
): SkyEvent {
  const alt = sunAltitudeDeg
  const morning = opts?.morning ?? false

  if (alt >= 6) return { id: 'day', label: t('sky.period.day') }
  if (alt >= 0.5) return { id: 'golden', label: t('sky.period.golden') }
  if (alt >= -4) {
    return morning
      ? { id: 'sunrise', label: t('sky.period.sunrise') }
      : { id: 'sunset', label: t('sky.period.sunset') }
  }
  if (alt >= -8) return { id: 'blue_hour', label: t('sky.period.blueHour') }
  if (alt >= -12) return { id: 'nautical', label: t('sky.period.nautical') }
  if (alt >= -18) {
    return { id: 'astronomical', label: t('sky.period.astronomical') }
  }
  return { id: 'night', label: t('sky.period.night') }
}

export type SkyPalette = {
  zenith: string
  horizon: string
  belt: string
  earthShadow: string
  fog: number
  clear: number
  exposure: number
  twilightStrength: number
  /** 0 = full day imagery, 1 = night dim */
  nightAmount: number
}

function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t))
}

export function skyPaletteFromSunAltitude(sunAltitudeDeg: number): SkyPalette {
  const alt = sunAltitudeDeg
  const atmos = sampleAtmospherePalette(alt)
  const tw = twilightEnvelope(alt)
  const nightAmount = clamp01((-alt - 2) / 16)

  return {
    zenith: atmos.zenith,
    horizon: atmos.horizonSun,
    belt: atmos.belt,
    earthShadow: atmos.earthShadow,
    fog: atmos.fog,
    clear: atmos.clear,
    exposure: atmos.exposure,
    twilightStrength: tw.beltFactor,
    nightAmount,
  }
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '')
  return {
    r: Number.parseInt(h.slice(0, 2), 16) || 0,
    g: Number.parseInt(h.slice(2, 4), 16) || 0,
    b: Number.parseInt(h.slice(4, 6), 16) || 0,
  }
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex)
  return { r: r / 255, g: g / 255, b: b / 255 }
}

/** 0 = sol tout noir la nuit ; défaut 1 = comportement historique. */
export const GROUND_NIGHT_BRIGHTNESS_MIN = 0
export const GROUND_NIGHT_BRIGHTNESS_MAX = 2
export const GROUND_NIGHT_BRIGHTNESS_DEFAULT = 1

export const GROUND_NIGHT_CONTRAST_MIN = 0.15
export const GROUND_NIGHT_CONTRAST_MAX = 3.5
export const GROUND_NIGHT_CONTRAST_DEFAULT = 1

/** −2 = cool, 0 = neutral, +2 = warm */
export const GROUND_NIGHT_TEMPERATURE_MIN = -2
export const GROUND_NIGHT_TEMPERATURE_MAX = 2
export const GROUND_NIGHT_TEMPERATURE_DEFAULT = 0

/** −2 = green, 0 = neutral, +2 = violet / magenta */
export const GROUND_NIGHT_TINT_MIN = -2
export const GROUND_NIGHT_TINT_MAX = 2
export const GROUND_NIGHT_TINT_DEFAULT = 0

export function clampGroundNightBrightness(value: number): number {
  if (!Number.isFinite(value)) return GROUND_NIGHT_BRIGHTNESS_DEFAULT
  return Math.min(
    GROUND_NIGHT_BRIGHTNESS_MAX,
    Math.max(GROUND_NIGHT_BRIGHTNESS_MIN, value),
  )
}

export function clampGroundNightContrast(value: number): number {
  if (!Number.isFinite(value)) return GROUND_NIGHT_CONTRAST_DEFAULT
  return Math.min(
    GROUND_NIGHT_CONTRAST_MAX,
    Math.max(GROUND_NIGHT_CONTRAST_MIN, value),
  )
}

export function clampGroundNightTemperature(value: number): number {
  if (!Number.isFinite(value)) return GROUND_NIGHT_TEMPERATURE_DEFAULT
  return Math.min(
    GROUND_NIGHT_TEMPERATURE_MAX,
    Math.max(GROUND_NIGHT_TEMPERATURE_MIN, value),
  )
}

export function clampGroundNightTint(value: number): number {
  if (!Number.isFinite(value)) return GROUND_NIGHT_TINT_DEFAULT
  return Math.min(
    GROUND_NIGHT_TINT_MAX,
    Math.max(GROUND_NIGHT_TINT_MIN, value),
  )
}

/** Rayleigh sky amount (0 = space / stars only, 1 = full atmosphere). */
export const ATMOSPHERE_AMOUNT_MIN = 0
export const ATMOSPHERE_AMOUNT_MAX = 1
export const ATMOSPHERE_AMOUNT_DEFAULT = 1

export function clampAtmosphereAmount(value: number): number {
  if (!Number.isFinite(value)) return ATMOSPHERE_AMOUNT_DEFAULT
  return Math.min(
    ATMOSPHERE_AMOUNT_MAX,
    Math.max(ATMOSPHERE_AMOUNT_MIN, value),
  )
}

/**
 * Additive night airglow (OI) on top of Rayleigh — never replaces atmosphere.
 * 0 = off; 1 = strong van-Rhijn limb glow.
 */
export const AIRGLOW_AMOUNT_MIN = 0
export const AIRGLOW_AMOUNT_MAX = 1
export const AIRGLOW_AMOUNT_DEFAULT = 0

// Display strengths by local Bortle class, not a forecast of oxygen emission.
// Give red more presence under dark skies and let it fade sooner than green.
const GREEN_BY_BORTLE = [0.57, 0.42, 0.28, 0.14, 0.05, 0.02, 0.01, 0, 0]
const RED_BY_BORTLE = [0.54, 0.40, 0.26, 0.13, 0.005, 0, 0, 0, 0]
export const AIRGLOW_AUTO_WAVES = 0.76

/**
 * 0 = van Rhijn gradient only; 1 = full gravity-wave bands.
 * Mid values = quiet nights with a hint of structure.
 */
export const AIRGLOW_WAVES_MIN = 0
export const AIRGLOW_WAVES_MAX = 1
export const AIRGLOW_WAVES_DEFAULT = 0.55

export function clampAirglowAmount(value: number): number {
  if (!Number.isFinite(value)) return AIRGLOW_AMOUNT_DEFAULT
  return Math.min(AIRGLOW_AMOUNT_MAX, Math.max(AIRGLOW_AMOUNT_MIN, value))
}

export function autoAirglow(bortle: number | null) {
  // Remain neutral until the local sample arrives.
  const index = bortle == null || !Number.isFinite(bortle)
    ? 8
    : Math.max(0, Math.min(8, bortle - 1))
  const low = Math.floor(index)
  const interpolate = (curve: number[]) =>
    curve[low] + (curve[Math.ceil(index)] - curve[low]) * (index - low)
  return {
    airglowGreen: interpolate(GREEN_BY_BORTLE),
    airglowRed: interpolate(RED_BY_BORTLE),
    airglowWaves: AIRGLOW_AUTO_WAVES,
  }
}

export function clampAirglowWaves(value: number): number {
  if (!Number.isFinite(value)) return AIRGLOW_WAVES_DEFAULT
  return Math.min(AIRGLOW_WAVES_MAX, Math.max(AIRGLOW_WAVES_MIN, value))
}

/**
 * Additive zodiacal light (interplanetary dust along the ecliptic).
 * 0 = off; 1 = strong false-dawn / false-dusk pyramid + Gegenschein.
 */
export const ZODIACAL_AMOUNT_MIN = 0
export const ZODIACAL_AMOUNT_MAX = 1
export const ZODIACAL_AMOUNT_DEFAULT = 0

export function clampZodiacalAmount(value: number): number {
  if (!Number.isFinite(value)) return ZODIACAL_AMOUNT_DEFAULT
  return Math.min(ZODIACAL_AMOUNT_MAX, Math.max(ZODIACAL_AMOUNT_MIN, value))
}

/**
 * Immersive light-pollution display intensity (horizon glow + sky wash).
 * 0 = ignore local Bortle; 1 = full effect for the spot’s estimated class.
 */
export const LIGHT_POLLUTION_AMOUNT_MIN = 0
export const LIGHT_POLLUTION_AMOUNT_MAX = 1
export const LIGHT_POLLUTION_AMOUNT_DEFAULT = 0.85

export function clampLightPollutionAmount(value: number): number {
  if (!Number.isFinite(value)) return LIGHT_POLLUTION_AMOUNT_DEFAULT
  return Math.min(
    LIGHT_POLLUTION_AMOUNT_MAX,
    Math.max(LIGHT_POLLUTION_AMOUNT_MIN, value),
  )
}

export type GroundAlbedoOpts = {
  atmosphereOn?: boolean
  /** Dusk/night brightness gain (1 = default). Day unchanged. */
  nightBrightness?: number
  /** Dusk/night contrast (1 = default). Day unchanged. */
  nightContrast?: number
  /** Dusk/night temperature −2…+2 (0 = neutral). Day unchanged. */
  nightTemperature?: number
  /** Dusk/night tint −2…+2 (green ↔ violet). Day unchanged. */
  nightTint?: number
}

/**
 * Ground dusk amount for terrain / fill lights.
 * 0 at +4° (late afternoon), 1 at −6° (end of civil) — starts before the
 * geometric sunset so ortho does not stay noon-bright while the sky is already
 * purple.
 */
export function groundDuskAmount(sunAltitudeDeg: number): number {
  return clamp01((4 - sunAltitudeDeg) / 10)
}

/**
 * Multiply colour for terrain / ortho albedo from the current sky.
 * Day stays near white; golden hour picks up a soft warm cast; blue hour /
 * night cools and dims. Kept gentle so satellite textures stay readable
 * (MeshBasic ignores lights — this is the only skylight path for ortho).
 *
 * Night dials (`nightBrightness` / `nightContrast` / `nightTemperature` /
 * `nightTint`) only blend in after sunset.
 */
export function groundAlbedoFromSky(
  palette: SkyPalette,
  sunAltitudeDeg: number,
  opts?: GroundAlbedoOpts,
): { r: number; g: number; b: number } {
  const atmosphereOn = opts?.atmosphereOn !== false
  const nightBrightness = clampGroundNightBrightness(
    opts?.nightBrightness ?? GROUND_NIGHT_BRIGHTNESS_DEFAULT,
  )
  const nightContrast = clampGroundNightContrast(
    opts?.nightContrast ?? GROUND_NIGHT_CONTRAST_DEFAULT,
  )
  const nightTemperature = clampGroundNightTemperature(
    opts?.nightTemperature ?? GROUND_NIGHT_TEMPERATURE_DEFAULT,
  )
  const nightTint = clampGroundNightTint(
    opts?.nightTint ?? GROUND_NIGHT_TINT_DEFAULT,
  )
  const night = palette.nightAmount
  const zenith = hexToRgb01(palette.zenith)
  const horizon = hexToRgb01(palette.horizon)

  // Skylight bathing the ground: more horizon near sunset, more zenith otherwise.
  const nearHorizon =
    sunAltitudeDeg > -8 && sunAltitudeDeg < 12
      ? clamp01(1 - Math.abs(sunAltitudeDeg - 1) / 12)
      : 0
  const horizW = 0.32 + nearHorizon * 0.38
  const skyR = horizon.r * horizW + zenith.r * (1 - horizW)
  const skyG = horizon.g * horizW + zenith.g * (1 - horizW)
  const skyB = horizon.b * horizW + zenith.b * (1 - horizW)
  const lum = Math.max(0.05, 0.2126 * skyR + 0.7152 * skyG + 0.0722 * skyB)
  const chromaR = skyR / lum
  const chromaG = skyG / lum
  const chromaB = skyB / lum

  // Brightness: dusk from late afternoon (before nightAmount / geometric sunset).
  // Old 0@sunset→1@−8° left −1° terrain ~94% noon while sky was already night.
  const dusk = atmosphereOn ? groundDuskAmount(sunAltitudeDeg) : 0
  let dim: number
  if (atmosphereOn) {
    // Stronger late-golden / post-sunset crush so civil matches the sky.
    dim = 1 - dusk * 0.72 - night * 0.52
    dim *= 0.78 + 0.22 * clamp01(palette.exposure / 0.85)
  } else {
    dim = 1 - night * 0.48
  }
  dim = Math.max(atmosphereOn ? 0.12 : 0.48, Math.min(1, dim))
  // Night dials stay post-sunset (not late afternoon), even though visual dusk
  // starts earlier so the sky and ground stay in sync.
  const nightMix = atmosphereOn
    ? Math.max(clamp01(-sunAltitudeDeg / 8), night)
    : night
  dim *= 1 + (nightBrightness - 1) * nightMix
  dim = Math.max(0, Math.min(1.6, dim))

  // Hue strength: almost none at noon; warm at golden; cool after sunset.
  let chromaAmt = 0
  if (atmosphereOn) {
    const warm =
      sunAltitudeDeg < 8 && sunAltitudeDeg > -4
        ? Math.max(0, 1 - Math.abs(sunAltitudeDeg - 1) / 7)
        : 0
    const cool = clamp01((-sunAltitudeDeg - 0.5) / 12)
    chromaAmt = Math.min(0.58, warm * 0.32 + cool * 0.48 + night * 0.2)
  }

  let r = dim * (1 + (chromaR - 1) * chromaAmt)
  let g = dim * (1 + (chromaG - 1) * chromaAmt)
  let b = dim * (1 + (chromaB - 1) * chromaAmt)

  if (nightMix > 0.001) {
    const contrast = 1 + (nightContrast - 1) * nightMix
    const mid = dim * 0.55
    r = mid + (r - mid) * contrast
    g = mid + (g - mid) * contrast
    b = mid + (b - mid) * contrast

    // Temperature: cool ↔ warm (blue ↔ orange). Wider ±2 dial.
    const temp = nightTemperature * nightMix
    r *= 1 + temp * 0.28
    g *= 1 + temp * 0.05
    b *= 1 - temp * 0.36

    // Tint: green ↔ violet / magenta (orthogonal to temperature).
    const tint = nightTint * nightMix
    r *= 1 + tint * 0.22
    g *= 1 - tint * 0.32
    b *= 1 + tint * 0.26
  }

  return {
    r: Math.max(0, Math.min(1.6, r)),
    g: Math.max(0, Math.min(1.6, g)),
    b: Math.max(0, Math.min(1.6, b)),
  }
}

export const DEFAULT_GROUND_NIGHT = {
  saturation: 1,
  brightness: GROUND_NIGHT_BRIGHTNESS_DEFAULT,
  contrast: GROUND_NIGHT_CONTRAST_DEFAULT,
  temperature: GROUND_NIGHT_TEMPERATURE_DEFAULT,
  tint: GROUND_NIGHT_TINT_DEFAULT,
}
export type GroundNight = typeof DEFAULT_GROUND_NIGHT

export function readGroundNight(value: unknown): GroundNight | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as GroundNight
  return {
    saturation: Number.isFinite(row.saturation) ? Math.min(2, Math.max(0, row.saturation)) : 1,
    brightness: clampGroundNightBrightness(row.brightness),
    contrast: clampGroundNightContrast(row.contrast),
    temperature: clampGroundNightTemperature(row.temperature),
    tint: clampGroundNightTint(row.tint),
  }
}
