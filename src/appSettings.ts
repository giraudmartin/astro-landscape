import type { BasemapMode } from './basemapMode'
import { DEFAULT_WATER, normalizeWater } from './waterSettings'
import { detectBrowserLocale, isLocale, type Locale } from './i18n'
import { TRIPOD_HEIGHT_M, clampEyeHeightM } from './presets'
import { TIMELINE_VISIBLE_RADIUS_STEPS_MS } from './DayTimeline'
import {
  clampFocalLengthMm,
  clampFrameRollDeg,
  DEFAULT_FOCAL_LENGTH_MM,
  DEFAULT_FRAME_MODE,
  DEFAULT_FRAME_ROLL_DEG,
  DEFAULT_ORIENTATION,
  DEFAULT_SENSOR_FORMAT,
  SENSOR_FORMATS,
  STAGE_VFOV_DEFAULT_DEG,
  STAGE_VFOV_MAX_DEG,
  STAGE_VFOV_MIN_DEG,
  type SensorFormat,
  type ViewfinderFrameMode,
  type ViewfinderOrientation,
} from './lensFov'
import {
  clampPanoramaCount,
  clampPanoramaOverlap,
  DEFAULT_PANORAMA_PLAN,
  normalizePanoramaProjectionMode,
  normalizePanoramaEditor,
  type PanoramaPlan,
} from './panorama'
import {
  DEFAULT_TIMELAPSE_PLAN,
  TIMELAPSE_POSE_MAX_S,
  normalizeTimelapsePlan,
  type TimelapsePlan,
} from './timelapse'
import {
  clampStarBrightness,
  clampStarGlow,
  clampStarMagLimit,
  STAR_MAG_TELE_DEFAULT,
  clampStarZoomSpan,
  STAR_BRIGHTNESS_DEFAULT,
  STAR_GLOW_DEFAULT,
  STAR_ZOOM_SPAN_DEFAULT,
} from './starRevealSettings'
import {
  AIRGLOW_AMOUNT_DEFAULT,
  AIRGLOW_WAVES_DEFAULT,
  ATMOSPHERE_AMOUNT_DEFAULT,
  clampAirglowAmount,
  clampAirglowWaves,
  clampAtmosphereAmount,
  clampGroundNightBrightness,
  clampGroundNightContrast,
  clampGroundNightTemperature,
  clampGroundNightTint,
  clampLightPollutionAmount,
  clampZodiacalAmount,
  GROUND_NIGHT_BRIGHTNESS_DEFAULT,
  GROUND_NIGHT_CONTRAST_DEFAULT,
  GROUND_NIGHT_TEMPERATURE_DEFAULT,
  GROUND_NIGHT_TINT_DEFAULT,
  LIGHT_POLLUTION_AMOUNT_DEFAULT,
  ZODIACAL_AMOUNT_DEFAULT,
} from './skyLighting'
import {
  normalizeStageProjection,
  type StageProjection,
} from './stelProjector'
import {
  clampLocalHaloHaze,
  clampLocalHaloHeightKm,
  clampLocalHaloIntensity,
  clampLocalHaloTempK,
  clampLocalHaloViirsOpacity,
  LOCAL_HALO_ENABLED_DEFAULT,
  LOCAL_HALO_HAZE_DEFAULT,
  LOCAL_HALO_HEIGHT_KM_DEFAULT,
  LOCAL_HALO_INTENSITY_DEFAULT,
  LOCAL_HALO_TEMP_K_DEFAULT,
  LOCAL_HALO_VIIRS_GROUND_DEFAULT,
  LOCAL_HALO_VIIRS_OPACITY_DEFAULT,
} from './lightPollution/localHalo/localHaloSettings'
import {
  clampCloudCoverPct,
  clampCloudWind,
  DEFAULT_VIEWFINDER_WEATHER,
  normalizeWeatherLayer,
  WEATHER_LAYER_DEFAULTS,
  type WeatherCloudLayer,
} from './viewfinderWeather'
import {
  normalizeCompositionGuideMode,
  type CompositionGuideMode,
} from './compositionGuides'
import {
  DEFAULT_TERRAIN_QUALITY,
  normalizeTerrainQuality,
  type TerrainQuality,
} from './terrainQuality'
import {
  DEFAULT_IMMERSIVE_MAP_SETTINGS,
  normalizeImmersiveMap,
  type ImmersiveMapSettings,
} from './immersiveMapSettings'

export const APP_SETTINGS_STORAGE_KEY = 'astro-landscape.settings.v1'

export type ImmersiveSettings = {
  focalMm: number
  orientation: ViewfinderOrientation
  /** Photo-frame roll in degrees (CCW), on top of paysage/portrait. */
  frameRollDeg: number
  sensorFormat: SensorFormat
  /** Which viewfinder overlay to draw: none / single shot / panorama grid. */
  frameMode: ViewfinderFrameMode
  panorama: PanoramaPlan
  timelapse: TimelapsePlan
  projection: StageProjection
  stageVfovDeg: number
  /** Camera height above the spot ground, metres. */
  eyeHeightM: number
  /**
   * Dusk/night ground brightness multiplier (1 = default curve).
   * Daytime albedo is unchanged.
   */
  groundNightBrightness: number
  /** Dusk/night ground contrast (1 = default). */
  groundNightContrast: number
  /** Dusk/night ground temperature −2…+2 (0 = neutral). */
  groundNightTemperature: number
  /** Dusk/night ground tint −2…+2 (green ↔ violet). */
  groundNightTint: number
  /** Normal-mode wide-field magnitude before zoom and light pollution. */
  starMagLimit: number
  /**
   * Wide↔tele magnitude-span multiplier (1 = default).
   * 0 = flat limit at every FOV; higher = more stars unlocked when zooming.
   */
  starZoomSpan: number
  /** Star luminance multiplier (1 = default). */
  starBrightness: number
  /** Halo on bright stars (0 = cores only, 1 = default). */
  starGlow: number
  showMilkyWay: boolean
  /** Sun + Moon day-arc guides in the immersive sky. */
  showTrajectories: boolean
  /** Rayleigh sky amount 0…1 (replaces the old on/off Atmo toggle). */
  atmosphereAmount: number
  moonlightEnabled: boolean
  /** Independent OI emission strengths, each 0…1. */
  airglowGreen: number
  airglowRed: number
  /** Airglow structure 0…1 (van Rhijn gradient → gravity waves). */
  airglowWaves: number
  /** Additive zodiacal light 0…1 (ecliptic dust glow). */
  zodiacalAmount: number
  /**
   * Sky light-pollution intensity 0…1 (horizon glow / sky wash).
   * Scales the spot’s estimated Bortle in immersive view.
   */
  lightPollutionAmount: number
  /** Local volumetric halo above VIIRS emitters (24 × 24 km zone). */
  water: import('./waterSettings').WaterSettings
  localHaloEnabled: boolean
  /** Halo intensity 0…2.5 (slider %/100). */
  localHaloIntensity: number
  /** Halo scale height (km). */
  localHaloHeightKm: number
  /** Haze 0.05…1 (slider %/100). */
  localHaloHaze: number
  /** Artistic tint control (K), prototype mapping. */
  localHaloTempK: number
  /** Native VIIRS pixels drawn on the relief — diagnostic only. */
  localHaloViirsGround: boolean
  localHaloViirsOpacity: number
  photoPoseChosen: boolean
  photoApertureChosen: boolean
  photoPoseS: number
  photoAperture: number
  showConstellations: boolean
  showCelestialGrid: boolean
  showAzimuthGrid: boolean
  /** Photo Sightline composition guide on the sensor FOV. */
  compositionGuide: CompositionGuideMode
  /** Volumetric clouds (Chamonix prototype model) in the Three.js immersif. */
  weatherEnabled: boolean
  weatherAnimateClouds: boolean
  weatherWind: number
  weatherFollowForecast: boolean
  weatherLowClouds: number
  weatherMidClouds: number
  weatherHighClouds: number
  weatherLow: WeatherCloudLayer
  weatherMid: WeatherCloudLayer
  weatherHigh: WeatherCloudLayer
  /** DEM / ortho download budget for immersive terrain. */
  terrainQuality: TerrainQuality
  showBuildings: boolean
  buildingQuality: 'low' | 'high'
  /** True once the user picked a quality (popup or Settings). */
  terrainQualityChosen: boolean
}

export type MapSettings = {
  threeDimensional: boolean
  basemapMode: BasemapMode
  /** Coloured Bortle heatmap overlay (independent of basemap). */
  plHeatmapEnabled: boolean
  plHeatmapOpacity: number
}

export type TimelineSettings = {
  zoomIndex: number
  collapsed: boolean
  /** Expanded altitude curves (sun / moon / galactic center). */
  advanced: boolean
}

export type AppSettings = {
  /** UI language (fr / en). Falls back to browser detection when unset. */
  locale: Locale
  map: MapSettings
  immersive: ImmersiveSettings
  timeline: TimelineSettings
  /** 2D map docked in the immersive view (mini / large / phone half). */
  immersiveMap: ImmersiveMapSettings
}

export const DEFAULT_MAP_SETTINGS: MapSettings = {
  threeDimensional: true,
  basemapMode: 'satellite',
  plHeatmapEnabled: false,
  plHeatmapOpacity: 0.82,
}

export const DEFAULT_IMMERSIVE_SETTINGS: ImmersiveSettings = {
  focalMm: DEFAULT_FOCAL_LENGTH_MM,
  orientation: DEFAULT_ORIENTATION,
  frameRollDeg: DEFAULT_FRAME_ROLL_DEG,
  sensorFormat: DEFAULT_SENSOR_FORMAT,
  frameMode: DEFAULT_FRAME_MODE,
  panorama: { ...DEFAULT_PANORAMA_PLAN },
  timelapse: { ...DEFAULT_TIMELAPSE_PLAN },
  projection: 'stereographic',
  stageVfovDeg: STAGE_VFOV_DEFAULT_DEG,
  eyeHeightM: TRIPOD_HEIGHT_M,
  groundNightBrightness: GROUND_NIGHT_BRIGHTNESS_DEFAULT,
  groundNightContrast: GROUND_NIGHT_CONTRAST_DEFAULT,
  groundNightTemperature: GROUND_NIGHT_TEMPERATURE_DEFAULT,
  groundNightTint: GROUND_NIGHT_TINT_DEFAULT,
  starMagLimit: STAR_MAG_TELE_DEFAULT,
  starZoomSpan: STAR_ZOOM_SPAN_DEFAULT,
  starBrightness: STAR_BRIGHTNESS_DEFAULT,
  starGlow: STAR_GLOW_DEFAULT,
  showMilkyWay: true,
  showTrajectories: true,
  atmosphereAmount: ATMOSPHERE_AMOUNT_DEFAULT,
  moonlightEnabled: true,
  airglowGreen: AIRGLOW_AMOUNT_DEFAULT,
  airglowRed: AIRGLOW_AMOUNT_DEFAULT,
  airglowWaves: AIRGLOW_WAVES_DEFAULT,
  zodiacalAmount: ZODIACAL_AMOUNT_DEFAULT,
  lightPollutionAmount: LIGHT_POLLUTION_AMOUNT_DEFAULT,
  water: DEFAULT_WATER,
  localHaloEnabled: LOCAL_HALO_ENABLED_DEFAULT,
  localHaloIntensity: LOCAL_HALO_INTENSITY_DEFAULT,
  localHaloHeightKm: LOCAL_HALO_HEIGHT_KM_DEFAULT,
  localHaloHaze: LOCAL_HALO_HAZE_DEFAULT,
  localHaloTempK: LOCAL_HALO_TEMP_K_DEFAULT,
  localHaloViirsGround: LOCAL_HALO_VIIRS_GROUND_DEFAULT,
  localHaloViirsOpacity: LOCAL_HALO_VIIRS_OPACITY_DEFAULT,
  photoPoseChosen: false,
  photoApertureChosen: false,
  photoPoseS: DEFAULT_TIMELAPSE_PLAN.poseS,
  photoAperture: DEFAULT_TIMELAPSE_PLAN.aperture,
  showConstellations: true,
  showCelestialGrid: false,
  showAzimuthGrid: false,
  compositionGuide: 'off',
  weatherEnabled: DEFAULT_VIEWFINDER_WEATHER.enabled,
  weatherAnimateClouds: DEFAULT_VIEWFINDER_WEATHER.animateClouds,
  weatherWind: DEFAULT_VIEWFINDER_WEATHER.wind,
  weatherFollowForecast: DEFAULT_VIEWFINDER_WEATHER.followForecast === true,
  weatherLowClouds: DEFAULT_VIEWFINDER_WEATHER.low.cover,
  weatherMidClouds: DEFAULT_VIEWFINDER_WEATHER.mid.cover,
  weatherHighClouds: DEFAULT_VIEWFINDER_WEATHER.high.cover,
  weatherLow: { ...WEATHER_LAYER_DEFAULTS.low },
  weatherMid: { ...WEATHER_LAYER_DEFAULTS.mid },
  weatherHigh: { ...WEATHER_LAYER_DEFAULTS.high },
  terrainQuality: DEFAULT_TERRAIN_QUALITY,
  showBuildings: false,
  buildingQuality: 'high',
  terrainQualityChosen: false,
}

export const DEFAULT_TIMELINE_SETTINGS: TimelineSettings = {
  zoomIndex: 2,
  collapsed: false,
  advanced: false,
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  locale: detectBrowserLocale(),
  map: { ...DEFAULT_MAP_SETTINGS },
  immersive: {
    ...DEFAULT_IMMERSIVE_SETTINGS,
    panorama: { ...DEFAULT_PANORAMA_PLAN },
    timelapse: { ...DEFAULT_TIMELAPSE_PLAN },
  },
  timeline: { ...DEFAULT_TIMELINE_SETTINGS },
  immersiveMap: { ...DEFAULT_IMMERSIVE_MAP_SETTINGS },
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null
  return value as Record<string, unknown>
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function normalizeBasemapMode(value: unknown): BasemapMode {
  return value === 'satellite' || value === 'hybrid' || value === 'plan'
    ? value
    : DEFAULT_MAP_SETTINGS.basemapMode
}

function normalizeOrientation(value: unknown): ViewfinderOrientation {
  return value === 'portrait' || value === 'landscape'
    ? value
    : DEFAULT_ORIENTATION
}

function normalizeSensorFormat(value: unknown): SensorFormat {
  return (SENSOR_FORMATS as readonly string[]).includes(value as string)
    ? (value as SensorFormat)
    : DEFAULT_SENSOR_FORMAT
}

function normalizePanorama(value: unknown): PanoramaPlan {
  const row = asRecord(value)
  if (!row) return { ...DEFAULT_PANORAMA_PLAN }
  const editor = normalizePanoramaEditor(row.editor)
  const opt = asRecord(row.optimization)
  const optimization = opt && typeof opt.geometry === 'string' && Array.isArray(opt.omitted)
    ? { geometry: opt.geometry, omitted: opt.omitted.filter(Number.isInteger) }
    : undefined
  return {
    enabled: readBoolean(row.enabled, DEFAULT_PANORAMA_PLAN.enabled),
    columns: clampPanoramaCount(
      Number(row.columns),
      36,
    ),
    rows: clampPanoramaCount(Number(row.rows), 36),
    overlapPercent: clampPanoramaOverlap(Number(row.overlapPercent)),
    showOverlap: readBoolean(row.showOverlap, DEFAULT_PANORAMA_PLAN.showOverlap),
    showFrames: readBoolean(row.showFrames, DEFAULT_PANORAMA_PLAN.showFrames),
    ...(editor && { editor }),
    ...(optimization && { optimization }),
    ...(row.gridType==='adaptive'||row.gridType==='optimized' ? {gridType:row.gridType} : {}),
    showNumbers: readBoolean(row.showNumbers, DEFAULT_PANORAMA_PLAN.showNumbers),
    projectionMode: normalizePanoramaProjectionMode(row.projectionMode),
  }
}

function normalizeStageVfov(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return STAGE_VFOV_DEFAULT_DEG
  return Math.min(STAGE_VFOV_MAX_DEG, Math.max(STAGE_VFOV_MIN_DEG, n))
}

function normalizeZoomIndex(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return DEFAULT_TIMELINE_SETTINGS.zoomIndex
  return Math.min(
    TIMELINE_VISIBLE_RADIUS_STEPS_MS.length - 1,
    Math.max(0, n),
  )
}

function normalizePlHeatmapOpacity(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_MAP_SETTINGS.plHeatmapOpacity
  return Math.min(1, Math.max(0, n))
}

function normalizeMap(value: unknown): MapSettings {
  const row = asRecord(value)
  if (!row) return { ...DEFAULT_MAP_SETTINGS }
  const basemapMode = normalizeBasemapMode(row.basemapMode)
  // Migrate: older builds implied heatmap whenever basemap was "plan".
  const plHeatmapEnabled =
    typeof row.plHeatmapEnabled === 'boolean'
      ? row.plHeatmapEnabled
      : basemapMode === 'plan'
  return {
    threeDimensional: readBoolean(
      row.threeDimensional,
      DEFAULT_MAP_SETTINGS.threeDimensional,
    ),
    basemapMode,
    plHeatmapEnabled,
    plHeatmapOpacity: normalizePlHeatmapOpacity(row.plHeatmapOpacity),
  }
}

function normalizeImmersive(value: unknown): ImmersiveSettings {
  const row = asRecord(value)
  if (!row) {
    return {
      ...DEFAULT_IMMERSIVE_SETTINGS,
      panorama: { ...DEFAULT_PANORAMA_PLAN },
      timelapse: { ...DEFAULT_TIMELAPSE_PLAN },
    }
  }
  // Recover the two weights from the legacy shader's smoothstep hue mix.
  const amount = clampAirglowAmount(Number(row.airglowAmount ?? 0))
  const hue = clampAirglowAmount(Number(row.airglowHue ?? 0.38))
  const redShare = hue * hue * (3 - 2 * hue)
  const panorama = normalizePanorama(row.panorama)
  const timelapse = normalizeTimelapsePlan(row.timelapse)
  // Immersive always opens in Libre — Photo / Pano are in-session only.
  const frameMode = DEFAULT_FRAME_MODE
  return {
    focalMm: clampFocalLengthMm(Number(row.focalMm)),
    orientation: normalizeOrientation(row.orientation),
    frameRollDeg: clampFrameRollDeg(
      Number(row.frameRollDeg ?? DEFAULT_FRAME_ROLL_DEG),
    ),
    sensorFormat: normalizeSensorFormat(row.sensorFormat),
    frameMode,
    panorama: {
      ...panorama,
      enabled: false,
    },
    timelapse,
    projection: normalizeStageProjection(row.projection),
    stageVfovDeg: normalizeStageVfov(row.stageVfovDeg),
    eyeHeightM: clampEyeHeightM(
      Number(row.eyeHeightM ?? DEFAULT_IMMERSIVE_SETTINGS.eyeHeightM),
    ),
    groundNightBrightness: clampGroundNightBrightness(
      Number(
        row.groundNightBrightness ??
          DEFAULT_IMMERSIVE_SETTINGS.groundNightBrightness,
      ),
    ),
    groundNightContrast: clampGroundNightContrast(
      Number(
        row.groundNightContrast ??
          DEFAULT_IMMERSIVE_SETTINGS.groundNightContrast,
      ),
    ),
    groundNightTemperature: clampGroundNightTemperature(
      Number(
        row.groundNightTemperature ??
          DEFAULT_IMMERSIVE_SETTINGS.groundNightTemperature,
      ),
    ),
    groundNightTint: clampGroundNightTint(
      Number(
        row.groundNightTint ?? DEFAULT_IMMERSIVE_SETTINGS.groundNightTint,
      ),
    ),
    // Keep custom densities from older saves. The old default (0) now starts at 7.
    starMagLimit: clampStarMagLimit(Number(row.starMagLimit ??
      (Number(row.starMagDepth) > 0 ? 4 + 1.25 * Number(row.starMagDepth) : STAR_MAG_TELE_DEFAULT))),
    starZoomSpan: clampStarZoomSpan(
      Number(row.starZoomSpan ?? DEFAULT_IMMERSIVE_SETTINGS.starZoomSpan),
    ),
    starBrightness: clampStarBrightness(
      Number(row.starBrightness ?? DEFAULT_IMMERSIVE_SETTINGS.starBrightness),
    ),
    starGlow: clampStarGlow(
      Number(row.starGlow ?? DEFAULT_IMMERSIVE_SETTINGS.starGlow),
    ),
    showMilkyWay: readBoolean(
      row.showMilkyWay,
      DEFAULT_IMMERSIVE_SETTINGS.showMilkyWay,
    ),
    showTrajectories: readBoolean(
      row.showTrajectories,
      DEFAULT_IMMERSIVE_SETTINGS.showTrajectories,
    ),
    atmosphereAmount: clampAtmosphereAmount(
      Number(
        row.atmosphereAmount ??
          (row.showAtmosphere === false
            ? 0
            : DEFAULT_IMMERSIVE_SETTINGS.atmosphereAmount),
      ),
    ),
    moonlightEnabled: row.moonlightEnabled !== false,
    airglowGreen: clampAirglowAmount(Number(row.airglowGreen ?? amount * (1 - redShare))),
    airglowRed: clampAirglowAmount(Number(row.airglowRed ?? amount * redShare)),
    airglowWaves: clampAirglowWaves(
      Number(row.airglowWaves ?? DEFAULT_IMMERSIVE_SETTINGS.airglowWaves),
    ),
    zodiacalAmount: clampZodiacalAmount(
      Number(row.zodiacalAmount ?? DEFAULT_IMMERSIVE_SETTINGS.zodiacalAmount),
    ),
    lightPollutionAmount: clampLightPollutionAmount(
      Number(
        row.lightPollutionAmount ??
          DEFAULT_IMMERSIVE_SETTINGS.lightPollutionAmount,
      ),
    ),
    water: normalizeWater(row.water),
    localHaloEnabled: readBoolean(
      row.localHaloEnabled,
      DEFAULT_IMMERSIVE_SETTINGS.localHaloEnabled,
    ),
    localHaloIntensity: clampLocalHaloIntensity(
      Number(
        row.localHaloIntensity ?? DEFAULT_IMMERSIVE_SETTINGS.localHaloIntensity,
      ),
    ),
    localHaloHeightKm: clampLocalHaloHeightKm(
      Number(
        row.localHaloHeightKm ?? DEFAULT_IMMERSIVE_SETTINGS.localHaloHeightKm,
      ),
    ),
    localHaloHaze: clampLocalHaloHaze(
      Number(row.localHaloHaze ?? DEFAULT_IMMERSIVE_SETTINGS.localHaloHaze),
    ),
    localHaloTempK: clampLocalHaloTempK(
      Number(row.localHaloTempK ?? DEFAULT_IMMERSIVE_SETTINGS.localHaloTempK),
    ),
    localHaloViirsGround: readBoolean(
      row.localHaloViirsGround,
      DEFAULT_IMMERSIVE_SETTINGS.localHaloViirsGround,
    ),
    localHaloViirsOpacity: clampLocalHaloViirsOpacity(
      Number(
        row.localHaloViirsOpacity ??
          DEFAULT_IMMERSIVE_SETTINGS.localHaloViirsOpacity,
      ),
    ),
    photoPoseChosen: row.photoPoseChosen === true,
    photoApertureChosen: row.photoApertureChosen === true,
    photoPoseS: typeof row.photoPoseS === 'number' && row.photoPoseS >= 0.001 && row.photoPoseS <= TIMELAPSE_POSE_MAX_S
      ? row.photoPoseS : timelapse.poseS,
    photoAperture: typeof row.photoAperture === 'number' && row.photoAperture >= 0.5 && row.photoAperture <= 64
      ? row.photoAperture : timelapse.aperture,
    showConstellations: readBoolean(
      row.showConstellations,
      DEFAULT_IMMERSIVE_SETTINGS.showConstellations,
    ),
    showCelestialGrid: readBoolean(
      row.showCelestialGrid,
      DEFAULT_IMMERSIVE_SETTINGS.showCelestialGrid,
    ),
    showAzimuthGrid: readBoolean(
      row.showAzimuthGrid,
      DEFAULT_IMMERSIVE_SETTINGS.showAzimuthGrid,
    ),
    compositionGuide: normalizeCompositionGuideMode(row.compositionGuide),
    weatherEnabled: readBoolean(
      row.weatherEnabled,
      DEFAULT_IMMERSIVE_SETTINGS.weatherEnabled,
    ),
    weatherAnimateClouds: readBoolean(
      row.weatherAnimateClouds,
      DEFAULT_IMMERSIVE_SETTINGS.weatherAnimateClouds,
    ),
    weatherWind: clampCloudWind(
      Number(row.weatherWind ?? DEFAULT_IMMERSIVE_SETTINGS.weatherWind),
    ),
    weatherFollowForecast: readBoolean(
      row.weatherFollowForecast,
      DEFAULT_IMMERSIVE_SETTINGS.weatherFollowForecast,
    ),
    weatherLowClouds: clampCloudCoverPct(
      Number(
        row.weatherLowClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherLowClouds,
      ),
    ),
    weatherMidClouds: clampCloudCoverPct(
      Number(
        row.weatherMidClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherMidClouds,
      ),
    ),
    weatherHighClouds: clampCloudCoverPct(
      Number(
        row.weatherHighClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherHighClouds,
      ),
    ),
    weatherLow: normalizeWeatherLayer(row.weatherLow, {
      ...WEATHER_LAYER_DEFAULTS.low,
      cover: clampCloudCoverPct(
        Number(
          row.weatherLowClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherLowClouds,
        ),
      ),
    }),
    weatherMid: normalizeWeatherLayer(row.weatherMid, {
      ...WEATHER_LAYER_DEFAULTS.mid,
      cover: clampCloudCoverPct(
        Number(
          row.weatherMidClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherMidClouds,
        ),
      ),
    }),
    weatherHigh: normalizeWeatherLayer(row.weatherHigh, {
      ...WEATHER_LAYER_DEFAULTS.high,
      cover: clampCloudCoverPct(
        Number(
          row.weatherHighClouds ?? DEFAULT_IMMERSIVE_SETTINGS.weatherHighClouds,
        ),
      ),
    }),
    terrainQuality: normalizeTerrainQuality(row.terrainQuality),
    showBuildings: row.showBuildings === true,
    buildingQuality: row.buildingQuality === 'low' ? 'low' : 'high',
    // Only an explicit true counts — a bare `terrainQuality` write (defaults /
    // slow-link "standard" suggestion) must not block the phone low default.
    terrainQualityChosen: row.terrainQualityChosen === true,
  }
}

function normalizeTimeline(value: unknown): TimelineSettings {
  const row = asRecord(value)
  if (!row) return { ...DEFAULT_TIMELINE_SETTINGS }
  return {
    zoomIndex: normalizeZoomIndex(row.zoomIndex),
    collapsed: readBoolean(row.collapsed, DEFAULT_TIMELINE_SETTINGS.collapsed),
    advanced: readBoolean(row.advanced, DEFAULT_TIMELINE_SETTINGS.advanced),
  }
}

function normalizeLocale(value: unknown): Locale {
  return isLocale(value) ? value : detectBrowserLocale()
}

function defaultAppSettings(): AppSettings {
  return {
    ...structuredClone(DEFAULT_APP_SETTINGS),
    locale: detectBrowserLocale(),
  }
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(APP_SETTINGS_STORAGE_KEY)
    if (!raw) return defaultAppSettings()
    const parsed = asRecord(JSON.parse(raw) as unknown)
    if (!parsed) return defaultAppSettings()
    return {
      locale: normalizeLocale(parsed.locale),
      map: normalizeMap(parsed.map),
      immersive: normalizeImmersive(parsed.immersive),
      timeline: normalizeTimeline(parsed.timeline),
      immersiveMap: normalizeImmersiveMap(parsed.immersiveMap),
    }
  } catch {
    return defaultAppSettings()
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* quota / private mode */
  }
}

/** Merge a partial patch into stored settings and persist. */
export function patchAppSettings(
  patch: Partial<{
    locale: Locale
    map: Partial<MapSettings>
    immersive: Partial<ImmersiveSettings>
    timeline: Partial<TimelineSettings>
    immersiveMap: Partial<ImmersiveMapSettings>
  }>,
): AppSettings {
  const current = loadAppSettings()
  const next: AppSettings = {
    locale: isLocale(patch.locale) ? patch.locale : current.locale,
    map: { ...current.map, ...patch.map },
    immersive: {
      ...current.immersive,
      ...patch.immersive,
      panorama: patch.immersive?.panorama
        ? { ...patch.immersive.panorama }
        : { ...current.immersive.panorama },
      timelapse: patch.immersive?.timelapse
        ? { ...patch.immersive.timelapse }
        : { ...current.immersive.timelapse },
    },
    timeline: { ...current.timeline, ...patch.timeline },
    immersiveMap: normalizeImmersiveMap({
      ...current.immersiveMap,
      ...patch.immersiveMap,
    }),
  }
  saveAppSettings(next)
  return next
}
