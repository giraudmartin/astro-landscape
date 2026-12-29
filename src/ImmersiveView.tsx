import { ForegroundTools } from './ForegroundTools'
import { PolarAlignment, type PolarCamera } from './PolarAlignment'
import { ForegroundStore } from './foregroundStore'
import { createForegroundScene } from './foregroundScene'
import type { RailView } from './railScene'
import { flushSync } from 'react-dom'
import type { RenderSequenceFrame } from './simulationExport'
import { LoaderProgress } from './LoaderProgress'
import { isCyclic, isOblique, isStripProjection, projections, skyAt, type StripProjection } from './panoProjection'
import { sphereHeight } from './panoProjectionMath'
import { solarEclipse } from "./solarEclipse"
import { lunarShadowAt } from "./lunarEclipse"
import { sampleMoonSkyAt } from "./skySamples"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import * as THREE from 'three'
import { createWaterDamage } from './waterDamage'
import { readInitialShareLink } from './shareLinkSync'
import { AuroraSkyControl, useAuroraForecast } from './AuroraSkyControl'
import { useForecastTime } from './useForecastTime'
import { createAurora } from './immersiveAurora'
import { defaultAurora, encodeAurora } from './auroraSettings'
import { magneticSite } from './ovation'
import { encodeWater, type WaterSettings, type WaterStatus } from './waterSettings'
import { DEFAULT_IMMERSIVE_SETTINGS, loadAppSettings, patchAppSettings } from './appSettings'
import {
  SCENE_MARK_INTERVAL_MS,
  clearSceneActive,
  createAdaptivePixelRatio,
  createViewMotion,
  deviceGuardEnabled,
  markSceneActive,
  recordContextLost,
  sessionTerrainQuality,
} from './deviceGuard'
import { CelestialSearchPanel } from './CelestialSearchPanel'
import { CelestialTargetCard } from './CelestialTargetCard'
import {
  objectHorizontalAt,
  type CelestialObject,
} from './celestialObjects'
import { sunPositionAt } from './celestial'
import {
  clampFrameRollDeg,
  horizontalFovDegFromFocalMm,
  SENSOR_CROP_FACTOR,
  STAGE_VFOV_DEFAULT_DEG,
  verticalFovDegFromFocalMm,
  type SensorFormat,
  type ViewfinderFrameMode,
  type ViewfinderOrientation,
} from './lensFov'
import {
  installFrustumCullingControl,
  setFrustumCullingEnabled,
} from './frustumCullingControl'
import {
  clearParkedLocalTerrain,
  createFlatLocalTerrainMesh,
  createLocalTerrainMesh,
  needsTargetTerrain,
  refineTargetTerrain,
  TargetTileCache,
  NEAR_TERRAIN_RADIUS_M,
  FAR_TERRAIN_RADIUS_M,
  OFFSHORE_ALBEDO,
  parkLocalTerrain,
  pruneTileCachesToWorkingSet,
  takeParkedLocalTerrain,
  reviveLocalTerrainTextures,
  type LocalTerrainHandle,
  terrainPhaseLabel,
  type TerrainLoadPhase,
  TRAVEL_RELOAD_RADIUS_M,
  TRIPOD_REUSE_RADIUS_M,
  canReuseTripodTerrain,
} from './localTerrainMesh'
import { coversTarget, TARGET_DETAIL } from './targetTerrain'
import {
  clearLegacyTerrainDownloadEstimates,
  getApproxTerrainDownloadMb,
} from './terrainDownloadEstimate'
import {
  DEFAULT_TERRAIN_QUALITY,
  emitTerrainQualityChange,
  type TerrainQuality,
} from './terrainQuality'
import {
  createRenderDiagLive,
  RENDER_DIAG_DEFAULTS,
  type RenderDiagLive,
} from './renderDiagnostic'
import { shuffleAstroLoaderTips } from './astroLoaderTips'
import { useLocale } from './i18n'
import {
  IMMERSIVE_CHROME_OVERLAP_GAP_PX,
  OPERATE_PHONE_MQ,
  useMatchMedia,
} from './useMatchMedia'

/** Extra free air before the bearing tape climbs back onto the top row. */
const BEARING_BELOW_EXIT_HYST_PX = 48
import {
  horizontalFovDeg,
  publishImmersiveView,
  publishTerrainStatus,
  getImmersiveView,
  getImmersiveCommands,
  registerImmersiveCommands,
  type ImmersiveViewSnapshot,
  type SiteLightPollution,
  type TeleportOutcome,
} from './immersiveViewBridge'
import { computeHorizonProfile, horizonAltitudeAt } from './terrainHorizonProfile'
import {
  formatMegabytes,
  getNetworkBytesTotal,
  subscribeNetworkBytes,
} from './networkBytesMeter'

/** Footer terrain status — stored as a key so it re-renders on locale change. */
type TerrainStatusLabel = {
  key: string
  params?: Record<string, string | number>
}

const LOADER_TIP_ROTATE_MS = 15000
import {
  clampStarBrightness,
  clampStarGlow,
  clampStarZoomSpan,
} from './starRevealSettings'
import { createNightSky } from './nightSky'
import {
  DEFAULT_MILKY_WAY_NEB_LOOK,
  normalizeMilkyWayNebLook,
  type MilkyWayNebLook,
} from './milkyWayNebLook'
import { createSkyBodies } from './skyBodies'
import { TelescopeInspector, type TelescopeObservation } from './TelescopeInspector'
import { frameKey } from './panoScreenFrame'
import { PanoDraw } from './PanoDraw'
import { PanoReview } from './PanoReview'
import { PhotoFrameOverlay } from './PhotoFrameOverlay'
import { PanoStripOverlay, type PanoStripOverlayHandle } from './PanoStripOverlay'
import {
  createPanoStripSession,
  type PanoStripSession,
} from './panoStripSession'
import type { PanoStripView } from './panoStripView'
import type { ConstellationAltAz } from './constellationHtmlLabels'
import { createCelestialTargetSkyMarker } from './celestialTargetSkyMarker'
import { createMeteorLayer } from './meteorLayer'
import type { MeteorControl } from './useMeteorShowers'
import { createLandscapeOverlay } from './landscapeOverlay'
import { watchBuildings } from './BuildingToggle'
import { createDecorativeBuildings } from './decorativeBuildings'
import { getLandscapeTarget, landscapeDirection, landscapeOffset, pickLandscape, setLandscapeTarget, subscribeLandscapeTarget, unlockLandscape } from './landscapeTarget'
import { LandscapeMenu } from './LandscapeMenu'
import { AlignmentFinder, type AlignmentControls } from './AlignmentFinder'
import { sampleAlignmentHorizon, type AlignmentSite } from './alignmentSearch'
import type { AlignmentGuideState } from './alignmentGuide'
import {
  compositionGuideLabel,
  nextCompositionGuideMode,
  type CompositionGuideMode,
} from './compositionGuides'
import {
  clampEyeHeightM,
  EYE_HEIGHT_MIN_M,
  EYE_HEIGHT_STEP_M,
  MOVE_BASE_SPEED_MPS,
  nextMoveStepMultiplier,
  type MoveStepMultiplier,
} from './presets'
import { ViewBearingHud } from './ViewBearingHud'
import { panoramaCoverageDeg, classicRows, aimPanorama, geometryKey, skippedShots, panoramaTopRowPitch, panoramaRowStepDeg, type PanoramaPlan } from './panorama'
import {
  DEFAULT_TIMELAPSE_PLAN,
  normalizeTimelapsePlan,
  hasTimelapseFraming,
  timelapseCameraRollFromFrameDeg,
  timelapseStarTrailArcRad,
  type TimelapsePlan,
} from './timelapse'
import { TimelapsePreviewHud } from './TimelapsePreviewHud'
import type { MotionGuides } from './TimelapseMotionEditor'
import { TimelapsePhoto } from './TimelapsePhoto'
import { PhotoShutter } from './PhotoShutter'
import { createSkyFocusOverlay, updateTerrainFocus, type FocusPass } from './terrainFocus'
import { npfLimits } from './npf'
import { useTimelapsePreview } from './useTimelapsePreview'
import { useTimelineRange } from './TimelineRangeContext'
import {
  OPEN_TIMELAPSE_SETTINGS_EVENT,
  ViewfinderCaptureCapsule,
} from './ViewfinderCaptureCapsule'
import {
  encodeFramingThumbWebp,
} from './framingThumbStore'
import type {
  PersonalFraming,
  FramingCaptureMode,
  FramingViewSnapshot,
} from './personalFramings'
import { TripodShots } from './FramingTripods'
import { createFramingGroundMarker, tripodSites, type TripodSite } from './framingGroundMarker'
import { CompactCloseIcon, FramingsFocusIcon } from './psIcons'
import { ViewfinderSceneSettingsControl } from './ViewfinderSceneSettingsControl'
import { type LocalHaloControls } from './ViewfinderSkyControl'
import {
  ViewfinderWeatherControl,
  weatherControlsFromSettings,
  type WeatherForecastUiStatus,
} from './ViewfinderWeatherControl'
import {
  CLOSE_CELESTIAL_SEARCH_EVENT,
  openImmersiveScenePanel,
} from './onboarding/immersiveTourUi'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { usePanelCoach } from './onboarding/coach/useCoachTrigger'
import { dismissToast, pushToast } from './toastStore'
import { fetchWeatherForecast } from './weatherForecast'
import {
  DEFAULT_VIEWFINDER_WEATHER,
  getWeatherDayFactor,
  getWeatherGroundLightFactor,
  getWeatherGroundSunWarmth,
  normalizeWeatherLayer,
  resolveViewfinderWeatherAt,
  weatherForecastSnapshot,
  weatherWantsVolumePass,
  WEATHER_LAYER_DEFAULTS,
  type ViewfinderWeather,
  type ViewfinderWeatherForecast,
} from './viewfinderWeather'
import { ViewPitchHud } from './ViewPitchHud'
import { TripodMarker } from './TripodMarker'
import {
  AzimuthGridIcon,
  ConstellationsIcon,
  FrameLockIcon,
  FrameRecenterIcon,
  MilkyWayIcon,
  NakedEyeIcon,
  RaDecGridIcon,
} from './psIcons'
import {
  createAstroSkyDome,
  eclipticNorthPoleThreeLocal,
  setLightPollutionProfile,
  renderImmersiveLightPollution,
  sunDirectionFromAltAz,
  updateAstroSkyDome,
} from './skyDome'
import {
  buildHorizonGlowProfile,
  peakIntensity01,
} from './lightPollution/horizonGlowProfile'
import {
  lightPollutionMilkyWayMul,
  lightPollutionStarBrightMul,
  lightPollutionStarMagPenalty,
} from './lightPollution/lpVisual'
import {
  loadAppHaloDataset,
  loadReferenceHaloDataset,
  prepareHalo,
  type HaloDataSourceId,
  type HaloDataset,
} from './lightPollution/localHalo/haloData'
import { requestHaloField } from './lightPollution/localHalo/haloFieldClient'
import {
  createLocalHaloPass,
  LOCAL_HALO_PASS_REV,
  type LocalHaloField,
  type LocalHaloTuning,
} from './lightPollution/localHalo/localHaloPass'
import { ENU_M_PER_DEG } from './lightPollution/localHalo/haloFieldCore'
import { localHaloNight, nightGlowGain } from './lightPollution/localHalo/localHaloSettings'
import {
  formatLocalHaloProbe,
  probeLocalHalo,
} from './lightPollution/localHalo/localHaloProbe'
import {
  applyStageProjection,
  getStageProjection,
  setStageProjection,
  stelModeUniform,
  type StageProjection,
} from './stelProjector'
import { createStereoCubemapPass } from './stereoCubemapPass'
import {
  autoAirglow,
  clampAirglowAmount,
  AIRGLOW_AUTO_WAVES,
  clampAirglowWaves,
  clampAtmosphereAmount,
  clampLightPollutionAmount,
  clampZodiacalAmount,
  DEFAULT_GROUND_NIGHT,
  type GroundNight,
  groundAlbedoFromSky,
  groundDuskAmount,
  hexToRgb01,
  skyPaletteFromSunAltitude,
} from './skyLighting'
import { bortlePollutionFactor } from './lightPollution/bortleFromRadiance'
import { sampleLightPollution } from './lightPollution/sampleLightPollution'
import {
  QA_HOOKS_ENABLED,
  type QaImmersiveApi,
  type QaPerfApi,
  type QaPerfSamples,
} from './qaTestHooks'
import { onRenderRequest, requestRender } from './renderInvalidation'
import { holdTileStoreWrites } from './tileStore'

type MoveDir = 'up' | 'down' | 'left' | 'right'

type LocalHaloDebug = {
  source: HaloDataSourceId
  status: string
  label: string
  sources: number
  referenceAltitudeKm: number
  yMinKm: number
  yMaxKm: number
  progress: number
  cacheKey: string
  readyMs: number
  centerScene: { x: number; z: number }
  active: boolean
}

const LOCAL_HALO_DEBUG_IDLE: LocalHaloDebug = {
  source: 'app',
  status: 'idle',
  label: '',
  sources: 0,
  referenceAltitudeKm: 0,
  yMinKm: 0,
  yMaxKm: 0,
  progress: 0,
  cacheKey: '',
  readyMs: 0,
  centerScene: { x: 0, z: 0 },
  active: false,
}

const MOVE_DIRS: MoveDir[] = ['up', 'down', 'left', 'right']
const MOVE_KEYS: Record<string, MoveDir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

function emptyMoveHeld(): Record<MoveDir, boolean> {
  return { up: false, down: false, left: false, right: false }
}

type ImmersiveViewProps = {
  meteorControl: MeteorControl
  celestialSearchOpen: boolean
  setCelestialSearchOpen: (open:boolean)=>void
  lat: number
  lon: number
  groundElevationM: number
  onTravelSiteChange: (site: { lat: number; lon: number; elevation: number } | null) => void
  /** Initial look bearing (MapLibre-style, deg clockwise from north). */
  bearingDeg: number
  /** Optional initial pitch when entering from a celestial center request. */
  initialPitchDeg?: number
  skyUtcMs: number
  /** Drive the shared timeline playhead (timelapse preview, etc.). */
  onSkyUtcChange?: (utcMs: number) => void
  date: string
  selectedCelestial: CelestialObject | null
  onSelectCelestial: (object: CelestialObject | null) => void
  onExit: () => void
  onTripodPlaceRequest: (lat: number, lon: number, distanceFromRegionM: number) => void
  /** True once full terrain LOD is ready (timeline can show). */
  onTerrainReadyChange?: (ready: boolean) => void
  onStormKpChange?: (kp: number | null) => void
  /** So App can hide the timeline dock while playback mode is active. */
  onTimelapsePreviewPlayingChange?: (active: boolean) => void
  /** Phone: move pad replaces the timeline dock while open. */
  onMovePadOpenChange?: (open: boolean) => void
  /** Phone map half: hide the move pad and its toggle (open state kept). */
  movePadSuppressed?: boolean
  /** Strip view: App hides the map dock (mini / large / half) while open. */
  onStripOpenChange?: (open: boolean) => void
  /**
   * When false, the WebGL scene stays mounted (same-spot cache) but skips
   * rendering — used while the user is back on the orbit map.
   */
  active?: boolean
  groundNight: GroundNight
  onGroundNightChange: (value?: GroundNight) => void
  /**
   * Skip DEM/ortho — mount a flat disc instantly for sky / night testing.
   */
  flatTerrain?: boolean
  /** DEM / ortho download budget (from Settings / slow-link picker). */
  terrainQuality?: TerrainQuality
  framingsOpen?: boolean
  alignment: AlignmentControls
  railWidthPx: number
  onRailWidthChange: (width: number) => void
  onFramingsOpenChange?: (open: boolean) => void
  onFramingCanSaveChange?: (canSave: boolean) => void
  /** Imperative snapshot / restore / thumb capture for cadrages. */
  selectedShot?: PersonalFraming
  tripodShots: PersonalFraming[] | null
  onPickTripodShot: (shot: PersonalFraming) => void
  framingApiRef?: MutableRefObject<ImmersiveFramingApi | null>
  /** Share link: stage FOV / projection / lens / eye height on first open. */
  initialView?: ImmersiveInitialView
  /** Extra toolbar buttons (map dock, share link), before the framings button. */
  onShareView: () => void
  toolbarExtras?: ReactNode
}

export type ImmersiveInitialView = {
  nakedEye?: boolean
  stripProjection?: StripProjection
  panoMode?: boolean
  strip?: boolean
  stageVfovDeg?: number
  projection?: StageProjection
  focalMm?: number
  eyeHeightM?: number
}

export type ImmersiveFramingApi = {
  canSave: () => boolean
  locked: boolean
  lockSnapshot: (view: FramingViewSnapshot, locked?: boolean) => void
  getEditSnapshot: () => FramingViewSnapshot | null
  getSnapshot: (includeFreeView?: boolean) => FramingViewSnapshot | null
  applySnapshot: (view: FramingViewSnapshot, freeView?: boolean, vfov?: number) => void
  captureThumb: (view: FramingViewSnapshot) => Promise<Blob | null>
}

const LOOK_PITCH_MIN = -85
const LOOK_PITCH_MAX = 85
/** Frames keep running this long after an input, so late consequences land. */
const RENDER_SETTLE_MS = 400
/** Desktop: start building the next walking region this far from the origin. */
const REGION_PRELOAD_START_M = 1_200
/** A preload aimed this far from the current heading is rebuilt. */
const REGION_PRELOAD_REAIM_M = 700
/** Walked this far before the preload is held: swap at whatever stage it reached. */
const REGION_PRELOAD_LATE_M = 2_600
/** Past this the preload lost the race: classic reload behind the loader. */
const REGION_FORCE_RELOAD_M = TRIPOD_REUSE_RADIUS_M
const PRELOAD_WARM_LAYER = 30
/** Idle night redraw period for the drifting airglow. */
const AIRGLOW_REFRESH_MS = 250
/** Drag look gain at default stage FOV (72°). Scales down when zoomed in. */
const LOOK_DEG_PER_PX_AT_DEFAULT_FOV = 0.14

/**
 * Degrees of yaw/pitch per pointer pixel. Smaller stage FOV (zoomed in)
 * → slower look so the view does not whip past the frame.
 */
function lookDegPerPixel(stageVfovDeg: number): number {
  const fov = Number.isFinite(stageVfovDeg) && stageVfovDeg > 0
    ? stageVfovDeg
    : STAGE_VFOV_DEFAULT_DEG
  return LOOK_DEG_PER_PX_AT_DEFAULT_FOV * (fov / STAGE_VFOV_DEFAULT_DEG)
}

function shortestYawDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function localHaloControls(settings: typeof DEFAULT_IMMERSIVE_SETTINGS): LocalHaloControls {
  return {
    enabled: settings.localHaloEnabled,
    intensity: settings.localHaloIntensity,
    heightKm: settings.localHaloHeightKm,
    haze: settings.localHaloHaze,
    tempK: settings.localHaloTempK,
    // Diagnostic VIIRS-au-sol UI removed — keep off even if an old setting was saved.
    viirsGround: false,
    viirsOpacity: settings.localHaloViirsOpacity,
  }
}

const NAKED_EYE_HALO = localHaloControls(DEFAULT_IMMERSIVE_SETTINGS)

export function ImmersiveView({
  meteorControl,
  celestialSearchOpen, setCelestialSearchOpen,
  lat,
  lon,
  groundElevationM,
  onTravelSiteChange,
  bearingDeg,
  initialPitchDeg = 0,
  skyUtcMs,
  onSkyUtcChange,
  date,
  selectedCelestial,
  onSelectCelestial,
  onExit,
  onTripodPlaceRequest,
  onTerrainReadyChange,
  onStormKpChange,
  onTimelapsePreviewPlayingChange,
  onMovePadOpenChange,
  movePadSuppressed = false,
  onStripOpenChange,
  active = true,
  groundNight,
  onGroundNightChange,
  flatTerrain = false,
  terrainQuality: requestedTerrainQuality = DEFAULT_TERRAIN_QUALITY,
  framingsOpen = false,
  alignment,
  railWidthPx,
  onRailWidthChange,
  onFramingsOpenChange,
  onFramingCanSaveChange,
  framingApiRef,
  selectedShot, tripodShots, onPickTripodShot,
  initialView,
  toolbarExtras, onShareView,
}: ImmersiveViewProps) {
  const { t, locale } = useLocale()
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const [foreground] = useState(() => new ForegroundStore())
  const stripPhoneRef = useRef(isPhone)
  stripPhoneRef.current = isPhone
  const stripWantedRef = useRef(false)
  const stripSessionRef = useRef<PanoStripSession | null>(null)
  const stripOverlayRef = useRef<PanoStripOverlayHandle>(null)
  const stripMarksRef = useRef<ConstellationAltAz[]>([])
  const [stripFrameView, setStripFrameView] = useState<PanoStripView | null>(null)
  const [manualPreview, setManualPreview] = useState<PanoramaPlan | null>(null)
  const [drawFrame,setDrawFrame] = useState<{ plan: PanoramaPlan; onApplied: () => void } | 'reframe' | null>(null)

  const [preferStrip, setPreferStrip] = useState(initialView?.panoMode === true && initialView.strip === true)
  const immersiveRootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    return () => {
      dismissToast('pl-site')
      dismissToast('quality-cap')
    }
  }, [])
  /**
   * Desktop cramped Three pane (map dock): drop bearing under the top bar,
   * hide bottom-left hints, and park move/elevation behind the mobile toggle.
   * Does not copy the phone capsule / tools layout.
   */
  const [chromeAdapted, setChromeAdapted] = useState(false)
  const chromeAdaptedRef = useRef(false)
  const bearingBudgetRef = useRef({ cap: 570, tools: 330, bear: 280 })
  useEffect(() => {
    const el = immersiveRootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    if (isPhone) {
      chromeAdaptedRef.current = false
      setChromeAdapted(false)
      return
    }
    let raf = 0
    let resizePoll = 0
    let settleTimer = 0
    const gap = IMMERSIVE_CHROME_OVERLAP_GAP_PX
    const overlapsX = (a: DOMRect, b: DOMRect, pad: number) =>
      a.right + pad > b.left && b.right + pad > a.left

    const topRowCollides = (hostW: number, pad: number) => {
      const { cap, tools, bear } = bearingBudgetRef.current
      const side = 12
      return hostW < side + cap + pad + bear + pad + tools + side
    }

    const evaluate = () => {
      const hostEl = (el.closest('.immersive-host') as HTMLElement | null) ?? el
      const hostW = hostEl.getBoundingClientRect().width
      if (hostW <= 0) return
      const capsule = el.querySelector('.vf-capture-capsule')
      const tools = el.querySelector('.immersive__top-bar__tools')
      const bearing = el.querySelector('.moon-preview-bearing-tape')
      if (
        !(capsule instanceof HTMLElement) ||
        !(tools instanceof HTMLElement) ||
        !(bearing instanceof HTMLElement)
      ) {
        return
      }

      const wasAdapted = chromeAdaptedRef.current
      const cap = capsule.getBoundingClientRect()
      const tool = tools.getBoundingClientRect()
      const bear = bearing.getBoundingClientRect()

      // Sample desktop widths only while not adapted — the move toggle would
      // inflate tools and flap enter/exit.
      if (!wasAdapted && cap.width > 40 && tool.width > 40) {
        bearingBudgetRef.current = {
          cap: Math.round(cap.width),
          tools: Math.round(tool.width),
          bear: bear.width > 40 ? Math.round(bear.width) : bearingBudgetRef.current.bear,
        }
      }

      let next = wasAdapted
      if (!wasAdapted) {
        next =
          (bear.width > 40 &&
            (overlapsX(cap, bear, gap) || overlapsX(bear, tool, gap))) ||
          topRowCollides(hostW, gap)
      } else {
        next = topRowCollides(hostW, gap + BEARING_BELOW_EXIT_HYST_PX)
      }

      if (next === wasAdapted) return
      chromeAdaptedRef.current = next
      setChromeAdapted(next)
    }
    const schedule = () => {
      window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(evaluate)
    }
    schedule()
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    const toolbar = el.querySelector('.immersive__top-bar')
    const barObserver = new ResizeObserver(([entry]) => {
      if (entry) el.style.setProperty('--toolbar-height', entry.contentRect.height + 'px')
    })
    if (toolbar) barObserver.observe(toolbar)
    const hostNode = el.closest('.immersive-host')
    if (hostNode) ro.observe(hostNode)

    const onResizeClass = () => {
      window.clearInterval(resizePoll)
      window.clearTimeout(settleTimer)
      if (document.documentElement.classList.contains('is-rail-resizing')) {
        resizePoll = window.setInterval(schedule, 50)
      } else {
        schedule()
        settleTimer = window.setTimeout(schedule, 80)
      }
    }
    const mo = new MutationObserver(onResizeClass)
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })

    return () => {
      window.cancelAnimationFrame(raf)
      window.clearInterval(resizePoll)
      window.clearTimeout(settleTimer)
      barObserver.disconnect()
      el.style.removeProperty('--toolbar-height')
      ro.disconnect()
      mo.disconnect()
    }
  }, [active, isPhone])
  /** Phone keeps its own compact chrome; desktop never copies that layout. */
  const chromeCompact = isPhone
  /** Phone, or desktop Three pane tight enough to adapt chrome. */
  const movePadOptIn = chromeCompact || chromeAdapted
  const onTerrainReadyChangeRef = useRef(onTerrainReadyChange)
  onTerrainReadyChangeRef.current = onTerrainReadyChange
  const [travelSite, setTravelSite] = useState<{lat: number; lon: number; elevation: number} | null>(null)
  const travelSiteRef = useRef(travelSite)
  travelSiteRef.current = travelSite
  // Share the sky's observing site without forwarding every camera movement.
  useLayoutEffect(() => {
    onTravelSiteChange(active ? travelSite : null)
  }, [active, travelSite, onTravelSiteChange])
  /**
   * Last published eye site. Survives quality / flatTerrain remounts so a
   * minimap teleport is not wiped back to the App `spot` props.
   */
  const liveSiteRef = useRef<{ lat: number; lon: number; elevation: number } | null>(null)
  const propOriginKeyRef = useRef(`${lat},${lon}`)
  const observerLat = travelSite?.lat ?? lat
  const observerLon = travelSite?.lon ?? lon
  const observerElevation = travelSite?.elevation ?? groundElevationM
  const activeRef = useRef(active)
  activeRef.current = active
  /**
   * Request frames (also restarts the RAF after park without remounting).
   * `settleMs` 0 draws one frame; the default rides out an input.
   */
  const wakeRenderLoopRef = useRef<(settleMs?: number) => void>(() => {})
  const tripodLayer = useRef<HTMLDivElement>(null)
  const [pickedSites, setPickedSites] = useState<TripodSite[] | null>(null)
  const sites = useMemo(() => tripodShots ? tripodSites(tripodShots) : [], [tripodShots])
  const markerSettings = useRef({ sites, activeId: selectedShot?.id })
  useEffect(() => {
    if (!active) setPickedSites(null)
    markerSettings.current = { sites, activeId: selectedShot?.id }
    wakeRenderLoopRef.current()
  }, [active, sites, selectedShot?.id])
  const alignmentWindow = useRef<AlignmentGuideState | null>(null)
  const showAlignmentWindow = useCallback((box: AlignmentGuideState | null) => {
    alignmentWindow.current = box
    wakeRenderLoopRef.current()
  }, [])
  /** Re-publish the view to the bridge (map dock, share link). */
  const publishViewRef = useRef<() => void>(() => {})
  type PhotoLens = Pick<FramingViewSnapshot, 'sensorFormat' | 'focalMm' | 'orientation'> & {
    railView?: RailView
    output?: HTMLCanvasElement
    focus?: FocusPass | null
    frame?: { yaw: number; pitch: number; roll: number; trail: number; exposureS: number }
  }
  const savedImmersive = useMemo(() => loadAppSettings().immersive, [])
  const [singlePhoto, setSinglePhoto] = useState<{ yaw: number; pitch: number; roll: number } | null>(null)
  const [focusPass, setFocusPass] = useState<FocusPass | null>(null)
  const [focusedPhoto, setFocusedPhoto] = useState<HTMLCanvasElement | null>(null)
  const terrainDepth = useRef<(u:number, v:number) => number>(() => 0)
  const reviewLock = useRef<{ utc:number; now:number; camera:THREE.PerspectiveCamera; cleanTrail?:number; cleanExposure?:number } | null>(null)
  const [photoTracked, setPhotoTracked] = useState(savedImmersive.timelapse.support === 'equatorial')
  const [photoTrails, setPhotoTrails] = useState(false)
  const [photoPoseChosen, setPhotoPoseChosen] = useState(savedImmersive.photoPoseChosen)
  const [photoApertureChosen, setPhotoApertureChosen] = useState(savedImmersive.photoApertureChosen)
  const [photoPoseS, setPhotoPoseS] = useState(savedImmersive.photoPoseS)
  const [photoAperture, setPhotoAperture] = useState(savedImmersive.photoAperture)
  const renderThumbRef = useRef<((view: FramingViewSnapshot | PhotoLens) => HTMLCanvasElement | null) | null>(null)
  const photoRequest = useRef<PhotoLens | null>(null)
  const [photoSource, setPhotoSource] = useState<HTMLCanvasElement | null>()
  /** DEM height updates from the map must NOT rebuild the WebGL scene. */
  const groundElevationRef = useRef(groundElevationM)
  groundElevationRef.current = groundElevationM
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })

  const [auroraSettings,setAuroraSettings] = useState(() => readInitialShareLink()?.aurora ?? defaultAurora)
  const stormKp = active && auroraSettings.enabled && !auroraSettings.forecast && auroraSettings.peaks
    ? auroraSettings.kp : null
  useEffect(() => {
    onStormKpChange?.(stormKp)
    return () => onStormKpChange?.(null)
  }, [stormKp,onStormKpChange])
  const auroraForecast = useAuroraForecast(active && auroraSettings.enabled && auroraSettings.forecast,
    auroraSettings.forecast && magneticSite(observerLat,observerLon,skyUtcMs).latitude<0)
  const auroraRef = useRef({settings:auroraSettings, field:auroraForecast.field})
  auroraRef.current = {settings:auroraSettings, field:auroraForecast.field}
  const [waterSettings, setWaterSettings] = useState<WaterSettings>(() => {
    const shared = readInitialShareLink()?.water
    if (shared) return shared
    const params = new URLSearchParams(location.search)
    if (QA_HOOKS_ENABLED && params.has('wet')) {
      return {...savedImmersive.water, wet: Math.round(Math.min(100, Math.max(0, Number(params.get('wet')) || 0)))}
    }
    return savedImmersive.water
  })
  const waterRef = useRef(waterSettings)
  waterRef.current = waterSettings
  const [waterStatus, setWaterStatus] = useState<WaterStatus>('loading')
  const initialViewRef = useRef(initialView)
  const [focalMm, setFocalMm] = useState(
    () => initialViewRef.current?.focalMm ?? savedImmersive.focalMm,
  )
  const focalMmRef = useRef(focalMm)
  focalMmRef.current = focalMm
  const [orientation, setOrientation] = useState<ViewfinderOrientation>(
    savedImmersive.orientation,
  )
  const [sensorFormat, setSensorFormat] = useState<SensorFormat>(
    savedImmersive.sensorFormat,
  )
  const [requestedFrameMode, setFrameMode] = useState<ViewfinderFrameMode>(
    initialView?.panoMode ? 'pano' : savedImmersive.frameMode,
  )
  // Keep the requested framing in settings and the URL. A strip captures the
  // scene into an atlas, so wait for the first terrain mesh and loader exit.
  const [terrainUnlocked, setTerrainUnlocked] = useState(false)
  const [loaderVisible, setLoaderVisible] = useState(true)
  const frameMode = terrainUnlocked && !loaderVisible ? requestedFrameMode : 'off'
  const panoMode = requestedFrameMode === 'pano'
  const panoModeRef = useRef(panoMode)
  const stripRequestedRef = useRef(panoMode && preferStrip)
  const stripOpen = active && frameMode === 'pano' && preferStrip
  useLayoutEffect(() => {
    panoModeRef.current = panoMode
    stripRequestedRef.current = panoMode && preferStrip
    stripWantedRef.current = stripOpen
    publishViewRef.current()
    requestRender()
  }, [panoMode, preferStrip, stripOpen])
  useEffect(() => {
    onStripOpenChange?.(stripOpen)
  }, [stripOpen, onStripOpenChange])
  const [panorama, setPanorama] = useState<PanoramaPlan>(
    initialView?.panoMode ? { ...savedImmersive.panorama, enabled: true } : savedImmersive.panorama,
  )
  const [timelapse, setTimelapse] = useState<TimelapsePlan>(
    savedImmersive.timelapse,
  )
  /**
   * Sticky cadrage kind for save/restore.
   * Opening Timelapse locks this to `timelapse` until Libre / Photo / Pano is
   * chosen again — panel close alone must not fall back to Photo.
   */
  const [cadrageSaveMode, setCadrageSaveMode] =
    useState<FramingCaptureMode | null>(() =>
      requestedFrameMode === 'pano'
        ? 'pano'
        : savedImmersive.frameMode === 'dslr'
          ? 'dslr'
          : null,
    )
  const cadrageSaveModeRef = useRef(cadrageSaveMode)
  cadrageSaveModeRef.current = cadrageSaveMode
  const [frameRollDeg, setFrameRollDeg] = useState(() =>
    clampFrameRollDeg(savedImmersive.frameRollDeg),
  )
  /**
   * Composition frame roll for cadrage save.
   * Timelapse preview parks the angle in `savedFrameRollRef` and forces
   * `frameRollDeg` to 0 — without this ref, snapshots would store 0°.
   */
  const compositionFrameRollRef = useRef(
    clampFrameRollDeg(savedImmersive.frameRollDeg),
  )
  /** Extra overlay roll from equatorial timelapse « Cadre seul ». */
  const [timelapseFrameRollDeg, setTimelapseFrameRollDeg] = useState(0)
  /**
   * Preview-only screen rotation of the render (0/90/180/270).
   * Does not touch DSLR orientation / focal settings.
   */
  const [previewRenderRollDeg, setPreviewRenderRollDeg] = useState(0)
  /**
   * Scene roll applied for the whole preview (snapped from photo frame roll).
   * Added on top of per-shot look roll so EQ tracking keeps the snap.
   */
  const previewSceneRollRef = useRef(0)
  /** Restore photo-settings frame roll when leaving preview. */
  const savedFrameRollRef = useRef(0)
  const [yawDeg, setYawDeg] = useState(bearingDeg)
  const [pitchDeg, setPitchDeg] = useState(
    Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, initialPitchDeg)),
  )
  const [manualLock, setFramesLocked] = useState(false)
  useEffect(()=>{
    if(!active||frameMode!=='pano')setDrawFrame(null)
  },[active,frameMode])
  const [followPano,setFollowPano]=useState(false)
  // Follow the live camera without writing settings on every pointer move.
  const activePanorama=useMemo(()=>followPano && frameMode==='pano'
    ? aimPanorama(panorama,yawDeg,pitchDeg) : panorama,
    [followPano,frameMode,panorama,yawDeg,pitchDeg])
  const composed = frameMode==='pano' ? activePanorama.editor?.composition?.target : undefined
  const framesLocked = composed ? !followPano : manualLock
  const [lockLook, setLockLook] = useState({
    yaw: bearingDeg,
    pitch: Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, initialPitchDeg)),
  })
  /** Latest camera look — kept in sync with the WebGL camera (not only React). */
  const lookRef = useRef({
    yaw: bearingDeg,
    pitch: Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, initialPitchDeg)),
    roll: 0,
  })
  const skyUtcLiveRef = useRef(skyUtcMs)
  skyUtcLiveRef.current = skyUtcMs
  const [startWithEvents] = useState(()=>new URLSearchParams(location.search).get('explore')==='events')
  const openedEvents = useRef(false)
  useEffect(()=>{
    if (!startWithEvents || openedEvents.current || !active || loaderVisible) return
    openedEvents.current = true
    setCelestialSearchOpen(true)
    const url = new URL(location.href)
    url.searchParams.delete('explore')
    history.replaceState(history.state,'',url)
  },[active,loaderVisible,startWithEvents,setCelestialSearchOpen])
  const [targetMinimized, setTargetMinimized] = useState(false)
  const landmark = useSyncExternalStore(subscribeLandscapeTarget, getLandscapeTarget)
  const restoreTarget = targetMinimized && selectedCelestial != null
  const searchLabel = restoreTarget ? t('celestial.target.restore') : t('immersive.searchCelestial')
  /** Keep the view aimed at the selected target while the timeline moves. */
  const [targetLocked, setTargetLocked] = useState(false)
  const targetLockedRef = useRef(false)
  targetLockedRef.current = targetLocked
  const selectedCelestialRef = useRef(selectedCelestial)
  selectedCelestialRef.current = selectedCelestial
  const unlockTargetFollowRef = useRef(() => {})
  unlockTargetFollowRef.current = () => {
    if (!targetLockedRef.current) return
    targetLockedRef.current = false
    setTargetLocked(false)
  }
  const lookAnimRef = useRef<number | null>(null)
  const [terrainLabel, setTerrainLabel] = useState<TerrainStatusLabel | null>({
    key: 'immersive.terrain.label.loading',
  })
  const [terrainPhase, setTerrainPhase] = useState<TerrainLoadPhase>('dem')
  const [terrainDemFromCache, setTerrainDemFromCache] = useState(false)
  const [terrainProgress, setTerrainProgress] = useState(0)
  const [terrainReady, setTerrainReady] = useState(false)
  const [targetPhase, setTargetPhase] = useState<'waiting' | 'loading' | null>(null)
  const targetPending = targetPhase !== null
  const [profileLoading, setProfileLoading] = useState(false)
  const [buildingsLoading, setBuildingsLoading] = useState(false)
  const [haloProgress, setHaloProgress] = useState<number | null>(null)
  /** First DEM+preview mesh mounted — user may look / walk; upgrades continue. */
  const terrainUnlockedRef = useRef(false)
  const [sceneFailure, setSceneFailure] = useState<'graphicsLost' | 'loadFailed' | null>(null)
  const [sceneAttempt, setSceneAttempt] = useState(0)
  // Device guard: the stored choice stays as is; this session may run lower.
  const sessionQuality = useMemo(
    () => sessionTerrainQuality(requestedTerrainQuality),
    // sceneAttempt: a retry after a lost context picks up the new cap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requestedTerrainQuality, sceneAttempt],
  )
  const terrainQuality = sessionQuality.quality
  const temporaryCap = sessionQuality.reason === 'crash' || sessionQuality.reason === 'contextLost'
  const qualityNotice = sessionQuality.reason
    ? t(`immersive.terrain.qualityCap.${temporaryCap ? 'temporary' : sessionQuality.reason}`, {
        quality: t(`terrainQuality.level.${terrainQuality}`),
      })
    : undefined
  /** Re-evaluates the crash-watchdog mark (scene shown / parked). */
  const sceneAliveRef = useRef<() => void>(() => {})
  const sessionMaxPixelRatioRef = useRef(sessionQuality.maxPixelRatio)
  sessionMaxPixelRatioRef.current = sessionQuality.maxPixelRatio
  const qualityNoticeKey =
    sessionQuality.reason && !flatTerrain
      ? `${sessionQuality.reason}:${sessionQuality.quality}:${sessionQuality.requested}`
      : ''
  const [dismissedQualityNotice, setDismissedQualityNotice] = useState('')
  const qualityNoticeVisible = qualityNoticeKey !== '' && qualityNoticeKey !== dismissedQualityNotice
  const [reloadingRegion, setReloadingRegion] = useState(false)
  useEffect(() => {
    if (!qualityNoticeKey || loaderVisible) return
    const timer = window.setTimeout(() => setDismissedQualityNotice(qualityNoticeKey), 12_000)
    return () => window.clearTimeout(timer)
  }, [qualityNoticeKey, loaderVisible])
  const [movePadOpen, setMovePadOpen] = useState(false)
  const [loaderTip, setLoaderTip] = useState('')
  const [loaderTipKey, setLoaderTipKey] = useState(0)
  const loaderTipDeckRef = useRef<string[]>([])
  const loaderTipRef = useRef('')
  const [netBytes, setNetBytes] = useState(0)
  const netBytesBaseRef = useRef(getNetworkBytesTotal())
  useEffect(() => {
    clearLegacyTerrainDownloadEstimates()
  }, [])
  useEffect(() => {
    return subscribeNetworkBytes((total) => {
      setNetBytes(Math.max(0, total - netBytesBaseRef.current))
    })
  }, [])
  /** Locked to stereographic in product UI; QA can still switch via hooks. */
  const [projection, setProjection] = useState<StageProjection>(
    () => initialViewRef.current?.projection ?? 'stereographic',
  )
  /**
   * Independent stage zoom (mouse wheel) — not tied to focal length.
   * Ephemeral for the session: never restore a saved telephoto FOV on open.
   */
  const initialStageVfov = initialViewRef.current?.stageVfovDeg ?? STAGE_VFOV_DEFAULT_DEG
  const [stageVfovDeg, setStageVfovDeg] = useState(initialStageVfov)
  const stageVfovInitRef = useRef(initialStageVfov)
  const stageVfovLiveRef = useRef(initialStageVfov)
  stageVfovLiveRef.current = stageVfovDeg
  const initialEyeHeight = clampEyeHeightM(
    initialViewRef.current?.eyeHeightM ?? savedImmersive.eyeHeightM,
  )
  const [eyeHeightM, setEyeHeightM] = useState(initialEyeHeight)
  const eyeHeightRef = useRef(initialEyeHeight)
  // Always keep Three on a resolved height (≥ 1 m; null path never reaches here).
  eyeHeightRef.current = clampEyeHeightM(eyeHeightM)
  /** Draft while typing in the elevation field (`null` = show committed value). */
  const [eyeHeightDraft, setEyeHeightDraft] = useState<string | null>(null)

  const [starMagLimit, setStarMagLimit] = useState(savedImmersive.starMagLimit)
  const [starZoomSpan, setStarZoomSpan] = useState(() =>
    clampStarZoomSpan(savedImmersive.starZoomSpan),
  )
  const starZoomSpanRef = useRef(
    clampStarZoomSpan(savedImmersive.starZoomSpan),
  )
  starZoomSpanRef.current = starZoomSpan
  const [starBrightness, setStarBrightness] = useState(() =>
    clampStarBrightness(savedImmersive.starBrightness),
  )
  const starBrightnessRef = useRef(
    clampStarBrightness(savedImmersive.starBrightness),
  )
  starBrightnessRef.current = starBrightness
  const [starGlow, setStarGlow] = useState(() =>
    clampStarGlow(savedImmersive.starGlow),
  )
  const starGlowRef = useRef(clampStarGlow(savedImmersive.starGlow))
  starGlowRef.current = starGlow
  const [keyHeld, setKeyHeld] = useState(emptyMoveHeld)
  const [pointerHeld, setPointerHeld] = useState(emptyMoveHeld)
  const [moveStepMult, setMoveStepMult] = useState<MoveStepMultiplier>(1)
  const moveStepMultRef = useRef<MoveStepMultiplier>(1)
  const keyboard = useRef(emptyMoveHeld())
  const pad = useRef(emptyMoveHeld())
  // Temporary preview only. Never write the visual overrides into saved settings.
  const [nakedEye, setNakedEye] = useState(initialView?.nakedEye === true)
  const [showMilkyWay, setShowMilkyWay] = useState(savedImmersive.showMilkyWay)
  const [milkyStatus, setMilkyStatus] = useState<'loading' | 'missing' | 'ready'>('ready')
  const [milkyWayNebLook, setMilkyWayNebLook] = useState<MilkyWayNebLook>(
    DEFAULT_MILKY_WAY_NEB_LOOK,
  )
  const patchMilkyWayNebLook = (patch: Partial<MilkyWayNebLook>) => {
    setMilkyWayNebLook((prev) => normalizeMilkyWayNebLook({ ...prev, ...patch }))
  }
  const [atmosphereAmount, setAtmosphereAmount] = useState(() =>
    clampAtmosphereAmount(savedImmersive.atmosphereAmount),
  )
  const [autoSatellite, setAutoSatellite] = useState(savedImmersive.autoSatellite)
  const [satelliteSettings, setSatelliteSettings] = useState(DEFAULT_GROUND_NIGHT)
  const effectiveGround = autoSatellite ? satelliteSettings : groundNight
  const groundNightRef = useRef(effectiveGround)
  groundNightRef.current = effectiveGround
  const [moonlightEnabled, setMoonlightEnabled] = useState(savedImmersive.moonlightEnabled)
  const [sunGlare, setSunGlare] = useState(savedImmersive.sunGlare)
  const [moonGlare, setMoonGlare] = useState(savedImmersive.moonGlare)
  const [classicMoon, setClassicMoon] = useState(savedImmersive.classicMoon)
  const [inspection, setInspection] = useState<TelescopeObservation | null>(null)
  useEffect(() => { if (!active) setInspection(null) }, [active])
  const [showTrajectories, setShowTrajectories] = useState(
    savedImmersive.showTrajectories,
  )
  const [airglowGreen, setAirglowGreen] = useState(() =>
    clampAirglowAmount(savedImmersive.airglowGreen),
  )
  /** Estimated class for this site. Null until the VIIRS sample returns. */
  const [siteBortle, setSiteBortle] = useState<number | null>(null)
  /** Region the Bortle was sampled for: a tripod move resamples it. */
  const [bortleSiteKey, setBortleSiteKey] = useState<string | null>(null)
  /** True after the airglow slider moves on the current site. */
  const [airglowUserAdjusted, setAirglowUserAdjusted] = useState(false)
  const siteBortleRef = useRef<number | null>(null)
  const airglowUserAdjustedRef = useRef(false)
  const automaticGlow = autoAirglow(siteBortle)
  /** Bortle 5+ is suburban or brighter: warn, do not change the pollution look. */
  const plSiteKey = bortleSiteKey ?? `${lat.toFixed(3)},${lon.toFixed(3)}`
  const [plNoticeDismissed, setPlNoticeDismissed] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const showPlNotice =
    siteBortle != null && siteBortle >= 5 && !plNoticeDismissed.has(plSiteKey)
  const plNoticeSettings = t('viewfinder.sky.pollutionNoticeSettings')
  const plToastLead = t('viewfinder.sky.pollutionNotice')
  useLayoutEffect(() => {
    if (!showPlNotice || loaderVisible) {
      dismissToast('pl-site')
      return
    }
    pushToast({
      id: 'pl-site',
      tone: 'info',
      message: plToastLead,
      action: {
        label: plNoticeSettings,
        onClick: () => openImmersiveScenePanel('sky', 'pollution'),
      },
      durationMs: null,
      onClose: () => {
        setPlNoticeDismissed((prev) => {
          const next = new Set(prev)
          next.add(plSiteKey)
          return next
        })
      },
    })
  }, [showPlNotice, loaderVisible, plSiteKey, plToastLead, plNoticeSettings])
  useEffect(() => {
    const visible =
      qualityNoticeVisible &&
      sessionQuality.reason &&
      !sceneFailure &&
      !loaderVisible
    if (!visible || !sessionQuality.reason) {
      dismissToast('quality-cap')
      return
    }
    const reason = sessionQuality.reason
    pushToast({
      id: 'quality-cap',
      tone: 'warning',
      message: t(`immersive.terrain.qualityCap.${reason}`, {
        quality: t(`terrainQuality.level.${sessionQuality.quality}`),
      }),
      action: {
        label: t('immersive.terrain.qualityCap.settings'),
        onClick: () => {
          setDismissedQualityNotice(qualityNoticeKey)
          openImmersiveScenePanel('quality')
        },
      },
      durationMs: null,
      onClose: () => setDismissedQualityNotice(qualityNoticeKey),
    })
  }, [
    qualityNoticeVisible,
    qualityNoticeKey,
    sessionQuality.reason,
    sessionQuality.quality,
    sceneFailure,
    loaderVisible,
    t,
  ])
  const setAirglowAuto = (auto: boolean) => {
    airglowUserAdjustedRef.current = !auto
    setAirglowUserAdjusted(!auto)
  }
  const resetSiteLight = () => {
    siteBortleRef.current = null
    setAirglowAuto(true)
    setSiteBortle(null)
    setBortleSiteKey(null)
  }
  useLayoutEffect(resetSiteLight, [lat, lon])
  const [airglowRed, setAirglowRed] = useState(() =>
    clampAirglowAmount(savedImmersive.airglowRed),
  )
  const [airglowWaves, setAirglowWaves] = useState(() =>
    clampAirglowWaves(savedImmersive.airglowWaves),
  )
  const [zodiacalAmount, setZodiacalAmount] = useState(() =>
    clampZodiacalAmount(savedImmersive.zodiacalAmount),
  )
  const [lightPollutionAmount, setLightPollutionAmount] = useState(() =>
    clampLightPollutionAmount(savedImmersive.lightPollutionAmount),
  )
  const [localHalo, setLocalHalo] = useState(() => localHaloControls(savedImmersive))
  const activeHalo = nakedEye ? NAKED_EYE_HALO : localHalo
  const localHaloRef = useRef(activeHalo)
  localHaloRef.current = activeHalo
  const patchLocalHalo = useCallback(
    (patch: Partial<LocalHaloControls>) =>
      setLocalHalo((prev) => ({ ...prev, ...patch })),
    [],
  )
  const [localHaloSource, setLocalHaloSource] = useState<HaloDataSourceId>(
    () =>
      new URLSearchParams(window.location.search).get('localHalo') ===
      'reference'
        ? 'reference'
        : 'app',
  )
  const localHaloSourceRef = useRef(localHaloSource)
  localHaloSourceRef.current = localHaloSource
  const reloadLocalHaloRef = useRef<(() => void) | null>(null)
  const localHaloDebugRef = useRef<LocalHaloDebug>({ ...LOCAL_HALO_DEBUG_IDLE })
  const localHaloProbeRef = useRef<
    ((u: number, v: number) => string | null) | null
  >(null)
  const [localHaloProbe, setLocalHaloProbe] = useState<string | null>(null)
  const [showConstellations, setShowConstellations] = useState(
    savedImmersive.showConstellations,
  )
  const [showCelestialGrid, setShowCelestialGrid] = useState(
    savedImmersive.showCelestialGrid,
  )
  const [showAzimuthGrid, setShowAzimuthGrid] = useState(
    savedImmersive.showAzimuthGrid,
  )
  const [compositionGuide, setCompositionGuide] =
    useState<CompositionGuideMode>(savedImmersive.compositionGuide)
  const [weatherSettings, setWeatherSettings] = useState<ViewfinderWeather>(
    () => ({
      // Always start with weather off when entering Three.js — never restore on.
      enabled: false,
      animateClouds: savedImmersive.weatherAnimateClouds,
      wind: savedImmersive.weatherWind ?? DEFAULT_VIEWFINDER_WEATHER.wind,
      followForecast: savedImmersive.weatherFollowForecast,
      low: normalizeWeatherLayer(savedImmersive.weatherLow, {
        ...WEATHER_LAYER_DEFAULTS.low,
        cover: savedImmersive.weatherLowClouds,
      }),
      mid: normalizeWeatherLayer(savedImmersive.weatherMid, {
        ...WEATHER_LAYER_DEFAULTS.mid,
        cover: savedImmersive.weatherMidClouds,
      }),
      high: normalizeWeatherLayer(savedImmersive.weatherHigh, {
        ...WEATHER_LAYER_DEFAULTS.high,
        cover: savedImmersive.weatherHighClouds,
      }),
      forecast: null,
    }),
  )
  const [weatherPanelOpen, setWeatherPanelOpen] = useState(false)
  const wantsForecast = weatherSettings.followForecast && (weatherPanelOpen || weatherSettings.enabled)
  const [weatherForecast, setWeatherForecast] =
    useState<ViewfinderWeatherForecast | null>(null)
  const [weatherForecastStatus, setWeatherForecastStatus] =
    useState<WeatherForecastUiStatus>('idle')

  const [weatherActivation, setWeatherActivation] = useState<'announce' | 'render' | null>(null)
  const weatherActivationRef = useRef(weatherActivation)
  weatherActivationRef.current = weatherActivation
  useEffect(() => {
    if (weatherActivation !== 'announce') return
    // Let the busy spinner paint before shader compilation.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setWeatherActivation('render'))
    })
    return () => cancelAnimationFrame(frame)
  }, [weatherActivation])
  const weatherSettingsLive = useMemo<ViewfinderWeather>(
    () => ({ ...weatherSettings, forecast: weatherForecast }),
    [weatherSettings, weatherForecast],
  )
  const renderWeather = useMemo(
    () => weatherActivation === 'announce' ? { ...weatherSettingsLive, enabled: false } : weatherSettingsLive,
    [weatherActivation, weatherSettingsLive],
  )
  const weatherSettingsRef = useRef(renderWeather)
  weatherSettingsRef.current = renderWeather
  // The cloud pass also samples the local ground texture for shadowing.
  const needsHalo = active && (activeHalo.enabled || activeHalo.viirsGround || renderWeather.enabled)
  const needsHaloRef = useRef(needsHalo)
  needsHaloRef.current = needsHalo
  useEffect(() => {
    reloadLocalHaloRef.current?.()
  }, [localHaloSource, needsHalo])
  const weatherForPlayhead = useMemo(
    () => resolveViewfinderWeatherAt(weatherSettingsLive, skyUtcMs),
    [weatherSettingsLive, skyUtcMs],
  )
  const weatherControls = useMemo(
    () => weatherControlsFromSettings(weatherForPlayhead),
    [weatherForPlayhead],
  )
  const setWeather = useCallback((next: ViewfinderWeather) => {
    if (!next.enabled) setWeatherActivation(null)
    else if (!weatherSettings.enabled) setWeatherActivation('announce')
    setWeatherSettings({
      enabled: next.enabled,
      animateClouds: next.animateClouds,
      wind: next.wind,
      followForecast: next.followForecast,
      low: next.low,
      mid: next.mid,
      high: next.high,
      forecast: null,
    })
  }, [weatherSettings.enabled])

  useEffect(() => {
    if (!active) return
    const onCloseCelestialSearch = () => setCelestialSearchOpen(false)
    window.addEventListener(CLOSE_CELESTIAL_SEARCH_EVENT, onCloseCelestialSearch)
    return () => {
      window.removeEventListener(
        CLOSE_CELESTIAL_SEARCH_EVENT,
        onCloseCelestialSearch,
      )
    }
  }, [active, setCelestialSearchOpen])

  // Keep the normal sky settings saved while previewing the fixed naked-eye sky.
  const [polarMode, setPolarMode] = useState<'closed' | 'open' | 'landmarks'>('closed')
  const polarOpen = polarMode !== 'closed'
  const activeSky = {
    nakedEye,
    starMagLimit,
    showMilkyWay,
    milkyWayNebLook,
    atmosphereAmount: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.atmosphereAmount : atmosphereAmount,
    moonlightEnabled: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.moonlightEnabled : moonlightEnabled,
    showTrajectories: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.showTrajectories : showTrajectories,
    sunGlare,
    moonGlare,
    classicMoon,
    airglowGreen: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.airglowGreen : airglowGreen,
    airglowRed: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.airglowRed : airglowRed,
    airglowWaves: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.airglowWaves : airglowWaves,
    zodiacalAmount: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.zodiacalAmount : zodiacalAmount,
    lightPollutionAmount: nakedEye ? DEFAULT_IMMERSIVE_SETTINGS.lightPollutionAmount : lightPollutionAmount,
    showConstellations: showConstellations && polarMode !== 'landmarks',
    showCelestialGrid,
    showAzimuthGrid,
  }
  const skyTogglesRef = useRef(activeSky)
  skyTogglesRef.current = activeSky
  const lightPollutionBortleFactorRef = useRef(0)
  const lightPollutionMeanRef = useRef(0)
  const lightPollutionPeakIntensityRef = useRef(0)

  useEffect(() => {
    patchAppSettings({
      immersive: {
        focalMm,
        orientation,
        frameRollDeg,
        sensorFormat,
        frameMode: requestedFrameMode,
        photoPoseChosen,
        photoApertureChosen,
        photoPoseS,
        photoAperture,
        panorama,
        timelapse,
        projection: 'stereographic',
        // Wheel/pinch zoom is session-only; always store the default FOV.
        stageVfovDeg: STAGE_VFOV_DEFAULT_DEG,
        eyeHeightM,
        starMagLimit,
        starZoomSpan,
        starBrightness,
        starGlow,
        showMilkyWay,
        showTrajectories,
        sunGlare,
        moonGlare,
        classicMoon,
        atmosphereAmount,
        autoSatellite,
        moonlightEnabled,
        airglowGreen,
        airglowRed,
        airglowWaves,
        zodiacalAmount,
        lightPollutionAmount,
        localHaloEnabled: localHalo.enabled,
        localHaloIntensity: localHalo.intensity,
        localHaloHeightKm: localHalo.heightKm,
        localHaloHaze: localHalo.haze,
        localHaloTempK: localHalo.tempK,
        localHaloViirsGround: false,
        localHaloViirsOpacity: localHalo.viirsOpacity,
        showConstellations,
        showCelestialGrid,
        showAzimuthGrid,
        compositionGuide,
        weatherEnabled: weatherSettings.enabled,
        weatherAnimateClouds: weatherSettings.animateClouds,
        weatherWind: weatherSettings.wind,
        weatherFollowForecast: Boolean(weatherSettings.followForecast),
        weatherLowClouds: weatherSettings.low.cover,
        weatherMidClouds: weatherSettings.mid.cover,
        weatherHighClouds: weatherSettings.high.cover,
        weatherLow: weatherSettings.low,
        weatherMid: weatherSettings.mid,
        weatherHigh: weatherSettings.high,
      },
    })
  }, [
    localHalo,
    focalMm,
    orientation,
    frameRollDeg,
    sensorFormat,
    requestedFrameMode,
    photoPoseChosen,
    photoApertureChosen,
    photoPoseS,
    photoAperture,
    panorama,
    timelapse,
    eyeHeightM,
    starMagLimit,
    starZoomSpan,
    starBrightness,
    starGlow,
    showMilkyWay,
    showTrajectories,
    sunGlare,
    moonGlare,
    classicMoon,
    atmosphereAmount,
    autoSatellite,
    moonlightEnabled,
    airglowGreen,
    airglowRed,
    airglowWaves,
    zodiacalAmount,
    lightPollutionAmount,
    showConstellations,
    showCelestialGrid,
    showAzimuthGrid,
    compositionGuide,
    weatherSettings,
  ])

  useEffect(() => {
    if (!wantsForecast) {
      setWeatherForecast(null)
      setWeatherForecastStatus('idle')
      return
    }
    let cancelled = false
    setWeatherForecastStatus('loading')
    setWeatherForecast(null)
    const end = new Date(`${date}T12:00:00Z`)
    end.setUTCDate(end.getUTCDate() + 1)
    const endDate = end.toISOString().slice(0, 10)
    void fetchWeatherForecast({
      latitude: observerLat,
      longitude: observerLon,
      startDate: date,
      endDate,
    })
      .then((data) => {
        if (cancelled) return
        setWeatherForecast(weatherForecastSnapshot(data))
        setWeatherForecastStatus('ready')
      })
      .catch(() => {
        if (cancelled) return
        setWeatherForecast(null)
        setWeatherForecastStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [wantsForecast, date, observerLat, observerLon])

  const renderDiagLiveRef = useRef<RenderDiagLive>(createRenderDiagLive())
  const qaPerfRef = useRef<QaPerfApi | null>(null)
  const qaUiRef = useRef({
    terrainPhase: 'dem' as string,
    terrainProgress: 0,
    terrainReady: false,
    terrainUnlocked: false,
    loaderVisible: true,
    reloadingRegion: false,
  })

  const apiRef = useRef<{
    syncTarget: () => void
    alignmentSite: (tolerance: number, signal: AbortSignal) => Promise<AlignmentSite | null>
    setLook: (yaw: number, pitch: number, rollDeg?: number) => void
    railGround: (east: number, north: number) => number
    setRail: (east: number, north: number, up: number) => void
    cameraXZ: () => { x: number; z: number }
    cameraY: () => number
    setSkyUtc: (utcMs: number) => void
    setStageFov: (vfovDeg: number) => void
    setEyeHeight: (meters: number) => void
  } | null>(null)

  const getAlignmentSite = useCallback((tolerance: number, signal: AbortSignal) =>
    apiRef.current?.alignmentSite(tolerance, signal) ?? Promise.resolve(null), [])
  const cropFactor = SENSOR_CROP_FACTOR[sensorFormat]
  const optical = useMemo(() => {
    const v = verticalFovDegFromFocalMm(focalMm, orientation, cropFactor)
    const h = horizontalFovDegFromFocalMm(focalMm, orientation, cropFactor)
    return { v, h }
  }, [focalMm, orientation, cropFactor])

  const [chosenProjection, setChosenProjection] = useState<StripProjection | null>(() => {
    if (initialView?.stripProjection) return initialView.stripProjection
    try {
      const saved = localStorage.getItem('astro-landscape.strip-projection')
      return isStripProjection(saved) ? saved : null
    } catch { return null }
  })
  const framePitch = composed ? (composed.high+composed.low)/2 : framesLocked ? lockLook.pitch : pitchDeg
  const frameYaw = composed?.yaw ?? (framesLocked ? lockLook.yaw : yawDeg)
  const planKey = geometryKey(panorama, optical.h, optical.v, framePitch)
  const savedEditor = composed || panorama.editor?.geometry === planKey ? activePanorama.editor : undefined
  const cropStep = panoramaRowStepDeg(optical.v, panorama.overlapPercent, panorama.rows)
  const cropTop = panoramaTopRowPitch(framePitch, panorama.rows, cropStep) + optical.v / 2
  const cropBottom = cropTop - optical.v - (panorama.rows - 1) * cropStep
  const stripProjection = savedEditor?.projection ?? chosenProjection ??
    (cropTop > 80 || cropBottom < -80 ? 'equirectangular' : 'mercator')
  const reviewView = useRef<PanoStripView | null>(null)
  const polarCamera = useRef<PolarCamera>(null)
  const needsProfile = stripOpen || celestialSearchOpen || polarOpen
  const [reviewProfile,setReviewProfile] = useState<Float32Array|null>(null)
  useEffect(() => {
    let current=true
    setReviewProfile(null)
    if(needsProfile && terrainReady && !flatTerrain) {
      void getImmersiveCommands()?.horizonProfile().then(profile=>{
        if(current && profile) setReviewProfile(profile)
      })
    }
    return ()=>{current=false}
  }, [needsProfile,terrainReady,flatTerrain,observerLat,observerLon,eyeHeightM])
  const stripProfile = useMemo(()=>stripOpen && reviewProfile ? Array.from(reviewProfile) : null,[stripOpen,reviewProfile])
  const captureReview = useRef<{utc:number; ready:(source:HTMLCanvasElement)=>void}|null>(null)
  const simulateTime = useCallback((utc:number|null,ready?:(source:HTMLCanvasElement)=>void) => {
    captureReview.current = ready && utc!==null ? {utc,ready} : null
    apiRef.current?.setSkyUtc(utc ?? skyUtcLiveRef.current)
    requestRender()
  }, [])
  const drawingPlan = drawFrame && drawFrame !== 'reframe' ? drawFrame.plan : activePanorama
  const showReview = stripOpen && size.w > 24 && size.h > 0
  const reviewGeometry = useMemo(() => ({
    gridType:panorama.gridType, sizes:classicRows(panorama,optical.h,optical.v,framePitch),
    columns: panorama.columns, rows: panorama.rows, overlapPercent: panorama.overlapPercent,
    h: optical.h, v: optical.v, yaw: frameYaw, pitch: framePitch, projection: stripProjection,
  }), [panorama, optical, frameYaw, framePitch, stripProjection])
  const omissions = useMemo(() => skippedShots(panorama, optical.h, optical.v, framePitch),
    [panorama, optical, framePitch])
  const presentReview = useCallback((view: PanoStripView | null) => {
    reviewView.current = view
    if (stripSessionRef.current) stripSessionRef.current.review = view
    requestRender()
  }, [])
  const cropRef = useRef({ projection: stripProjection, az: yawDeg, alt: framePitch })
  cropRef.current = { projection: stripProjection, az: frameYaw, alt: framePitch }
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const crop = cropRef.current
    stripSessionRef.current?.setProjection(stripProjection, crop.az, crop.alt, host.clientWidth, host.clientHeight)
    requestRender()
    publishViewRef.current()
  }, [stripProjection])
  const chooseStripProjection = (p: StripProjection) => {
    setChosenProjection(p)
    try { localStorage.setItem('astro-landscape.strip-projection', p) } catch { /* Storage unavailable. */ }
  }

  const beforeFree = useRef<FramingViewSnapshot | null>(null)
  const applyFrameMode = (mode: ViewfinderFrameMode) => {
    if (mode === 'off' && cadrageSaveModeRef.current != null) {
      beforeFree.current = framingApiRef?.current?.getSnapshot() ?? null
    }
    if(mode!=='pano'&&followPano){
      setPanorama(activePanorama)
      setFollowPano(false)
    }
    setFrameMode(mode)
    // Mode radios own the sticky save kind (clears a prior Timelapse lock).
    setCadrageSaveMode(
      mode === 'pano' ? 'pano' : mode === 'dslr' ? 'dslr' : null,
    )
    setPanorama((plan) =>
      plan.enabled === (mode === 'pano')
        ? plan
        : { ...plan, enabled: mode === 'pano' },
    )
    if (mode === 'off') setFramesLocked(false)
  }

  const onTimelapseSettingsOpenChange = useCallback((open: boolean) => {
    // Opening Timelapse locks save kind; closing the sheet must not unlock.
    if (open) setCadrageSaveMode('timelapse')
  }, [])

  useEffect(() => {
    onFramingCanSaveChange?.(cadrageSaveMode != null)
  }, [cadrageSaveMode, onFramingCanSaveChange])

  useEffect(() => {
    if (!framingApiRef) return
    const api: ImmersiveFramingApi = {
      canSave: () => cadrageSaveModeRef.current != null,
      locked: framesLocked,
      lockSnapshot: (view, locked = true) => {
        setLockLook({ yaw: view.bearingDeg, pitch: view.pitchDeg })
        setFramesLocked(locked)
        if (view.frameMode === 'pano') {
          if (view.panorama) setPanorama(view.panorama)
          setFollowPano(!locked && !!view.panorama?.editor?.composition?.target)
        }
      },
      // In Free, walking or changing height still edits the tripod, looking around does not.
      getEditSnapshot: () => api.getSnapshot() ?? (beforeFree.current && {
        ...beforeFree.current, foreground:foreground.read().items, eyeHeightM: clampEyeHeightM(eyeHeightM),
      }),
      getSnapshot: (includeFreeView) => {
        const kind = cadrageSaveModeRef.current ?? (includeFreeView ? 'dslr' : null)
        if (kind == null) return null
        // Looking around a locked frame does not change the composition.
        const look = framesLocked ? lockLook : lookRef.current
        const rollDeg = clampFrameRollDeg(
          timelapsePreviewLookLockedRef.current
            ? savedFrameRollRef.current
            : compositionFrameRollRef.current,
        )
        if (kind === 'timelapse') {
          return {
            frameMode: 'timelapse',
            foreground:foreground.read().items,
            focalMm,
            orientation,
            sensorFormat,
            frameRollDeg: rollDeg,
            bearingDeg: look.yaw,
            pitchDeg: look.pitch,
            eyeHeightM: clampEyeHeightM(eyeHeightM),
            panorama: null,
            timelapse,
          }
        }
        return {
          frameMode: kind,
          foreground:foreground.read().items,
          focalMm,
          orientation,
          sensorFormat,
          frameRollDeg: rollDeg,
          bearingDeg: kind === 'pano' ? cropRef.current.az : look.yaw,
          pitchDeg: kind === 'pano' ? cropRef.current.alt : look.pitch,
          eyeHeightM: clampEyeHeightM(eyeHeightM),
          panorama: kind === 'pano' ? activePanorama : null,
          timelapse: null,
        }
      },
      applySnapshot: (view, freeView, vfov) => {
        foreground.restore(view.foreground)
        if (timelapsePreviewLookLockedRef.current) {
          endTimelapsePreviewRef.current()
        }
        if (view.frameMode === 'timelapse') {
          // Keep sticky Timelapse — do not go through applyFrameMode('dslr')
          // which would reset cadrageSaveMode back to Photo.
          setFrameMode('dslr')
          setCadrageSaveMode('timelapse')
          setPanorama((plan) =>
            plan.enabled ? { ...plan, enabled: false } : plan,
          )
          setTimelapse(
            view.timelapse
              ? normalizeTimelapsePlan(view.timelapse)
              : { ...DEFAULT_TIMELAPSE_PLAN },
          )
          window.dispatchEvent(new Event(OPEN_TIMELAPSE_SETTINGS_EVENT))
        } else {
          applyFrameMode(freeView ? 'off' : view.frameMode)
          beforeFree.current = null
          if (view.timelapse) setTimelapse(view.timelapse)
          else if (view.sensorFormat !== sensorFormat) {
            setTimelapse(current => ({ ...current, cameraModel: undefined }))
          }
        }
        setFocalMm(view.focalMm)
        setOrientation(view.orientation)
        setSensorFormat(view.sensorFormat)
        const rollDeg = clampFrameRollDeg(view.frameRollDeg)
        compositionFrameRollRef.current = rollDeg
        savedFrameRollRef.current = 0
        setFrameRollDeg(rollDeg)
        // null / < 0.1 m → clampEyeHeightM (null → 1.7 m, floor 0.1 m).
        setEyeHeightM(clampEyeHeightM(view.eyeHeightM))
        apiRef.current?.setLook(view.bearingDeg, view.pitchDeg)
        if (vfov != null) apiRef.current?.setStageFov(vfov)
      },
      captureThumb: async (view) => {
        try {
          const canvas = renderThumbRef.current?.(view)
          return canvas ? await encodeFramingThumbWebp(canvas, 320) : null
        } catch {
          return null
        } finally {
          wakeRenderLoopRef.current()
        }
      },
    }
    framingApiRef.current = api
    return () => {
      if (framingApiRef.current === api) framingApiRef.current = null
    }
  }, [
    framingApiRef,
    framesLocked,
    lockLook,
    focalMm,
    orientation,
    sensorFormat,
    frameRollDeg,
    eyeHeightM,
    activePanorama,
    timelapse,
  ])

  const applyPanorama = (next: PanoramaPlan) => {
    setPanorama(next)
    if (next.enabled) {
      if (requestedFrameMode !== 'pano') setFrameMode('pano')
      return
    }
    if (requestedFrameMode === 'pano') setFrameMode('dslr')
  }

  const timelapsePreview = useTimelapsePreview({
    lat: observerLat,
    lon: observerLon,
    elevationM: observerElevation,
    selectedCelestial,
    getLook: () => lookRef.current,
    getSkyUtcMs: () => skyUtcLiveRef.current,
    onSkyUtcChange: (utcMs) => {
      // Keep live ref in sync before React commits playhead — EQ start/seek
      // must not read a stale UTC if something re-enters buildSession mid-run.
      skyUtcLiveRef.current = utcMs
      // The controlled playhead applies the sky in its effect after commit.
      if (onSkyUtcChange) onSkyUtcChange(utcMs)
      else apiRef.current?.setSkyUtc(utcMs)
    },
    onLookChange: (yaw, pitch, rollDeg = 0) => {
      apiRef.current?.setLook(
        yaw,
        pitch,
        rollDeg + previewSceneRollRef.current,
      )
    },
    onFrameRollChange: setTimelapseFrameRollDeg,
    onRailChange: (east, north, up) => apiRef.current?.setRail(east, north, up),
  })
  const frameJob = useRef<(() => void) | null>(null)
  const sequenceLens = useRef({ focalMm, sensorFormat, orientation })
  sequenceLens.current = { focalMm, sensorFormat, orientation }
  const renderSequenceFrame = useCallback<RenderSequenceFrame>((canvas, index, signal) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted()
      // Commit sky time, tracking and rail position before drawing.
      if (index !== null) flushSync(() => timelapsePreviewApiRef.current.seek(index))
      const cancel = () => {
        if (frameJob.current === draw) frameJob.current = null
        reject(signal.reason)
      }
      const draw = () => {
        frameJob.current = null
        signal.removeEventListener('abort', cancel)
        try {
          if (!renderThumbRef.current?.({ ...sequenceLens.current, output: canvas })) throw Error('Frame unavailable')
          resolve()
        } catch (error) { reject(error) }
      }
      signal.addEventListener('abort', cancel, {once:true})
      frameJob.current = draw
      wakeRenderLoopRef.current()
    }), [])
  const timelapsePreviewActive = timelapsePreview.status.active
  const range = useTimelineRange()
  const showTimelapseGuides = cadrageSaveMode === 'timelapse' && frameMode === 'dslr' && !timelapsePreviewActive
  const endpointsOnly = showTimelapseGuides && !range && hasTimelapseFraming(timelapse)
  const pinned = !timelapsePreviewActive && timelapse.support === 'equatorial'
    ? range?.equatorialStart : undefined
  const { equatorialTrack } = timelapsePreview
  const track = useMemo(() => {
    if (pinned && range) return equatorialTrack(timelapse, pinned, range.start, range.end)
    if (range || !showTimelapseGuides || timelapse.support !== 'equatorial' || !timelapse.equatorialStart) return
    return equatorialTrack(timelapse, timelapse.equatorialStart, skyUtcMs, skyUtcMs + timelapse.durationMin * 60_000)
  }, [equatorialTrack, pinned, range, timelapse, showTimelapseGuides, skyUtcMs])
  const departure = track?.[0]
  const trackEnd = track?.[track.length - 1]
  const arrival = pinned ? trackEnd : undefined
  const followingEnd = useRef(false)
  // Save the original view once, independently of changes to the end time.
  useLayoutEffect(() => {
    if (!pinned) return
    const { yaw, pitch, roll } = lookRef.current
    followingEnd.current = true
    if (lookAnimRef.current != null) {
      cancelAnimationFrame(lookAnimRef.current)
      lookAnimRef.current = null
    }
    return () => {
      followingEnd.current = false
      apiRef.current?.setLook(yaw, pitch, roll)
    }
  }, [pinned])
  const endYaw = arrival?.yaw
  const endPitch = arrival?.pitch
  useLayoutEffect(() => {
    // Keep the horizon level. The sensor and its composition grid carry the roll.
    if (endYaw != null && endPitch != null) apiRef.current?.setLook(endYaw, endPitch, 0)
  }, [endYaw, endPitch])
  const [editingMotion, setEditingMotion] = useState<MotionGuides>()
  const motion = showTimelapseGuides && timelapse.support === 'motorized'
    ? editingMotion?.motion ?? timelapse.motion : undefined
  const {settings:meteorState, aim:meteorAim} = meteorControl
  const meteorLayer = useRef<ReturnType<typeof createMeteorLayer> | null>(null)
  const meteorSettings = useRef(meteorState)
  useLayoutEffect(() => {
    meteorSettings.current = active && !timelapsePreviewActive ? meteorState : null
    meteorLayer.current?.set(meteorSettings.current)
  }, [active, timelapsePreviewActive, meteorState])
  useLayoutEffect(() => {
    meteorAim.current = (az,alt) => apiRef.current?.setLook(az,alt,0)
    return () => { meteorAim.current = null }
  }, [meteorAim])
  // Only an active preview exposes the live scene. Opening the planner
  // changes the saved framing type, but must leave the viewfinder sharp.
  const sequenceExposure = useRef({ seconds: 0, offset: 0, trail: 0 })
  sequenceExposure.current = timelapsePreviewActive
    ? {
        seconds: timelapse.poseS,
        offset: timelapsePreview.status.shotIndex * timelapse.intervalS,
        trail: timelapsePreview.status.starTrailArcRad,
      }
    : { seconds: 0, offset: 0, trail: 0 }
  useLayoutEffect(() => {
    // Exit can leave both the camera and the playhead unchanged.
    wakeRenderLoopRef.current()
  }, [timelapsePreviewActive])
  useForecastTime(auroraSettings.enabled && auroraSettings.forecast,
    active ? auroraForecast.field?.date.getTime() : undefined, skyUtcMs, onSkyUtcChange, timelapsePreviewActive)
  /** Whole preview session (play / pause / ended) — look stays locked. */
  const timelapsePreviewLookLockedRef = useRef(false)
  timelapsePreviewLookLockedRef.current = timelapsePreviewActive
  if (!timelapsePreviewActive) {
    compositionFrameRollRef.current = clampFrameRollDeg(frameRollDeg)
  }

  useEffect(() => {
    onTimelapsePreviewPlayingChange?.(timelapsePreviewActive)
  }, [timelapsePreviewActive, onTimelapsePreviewPlayingChange])

  const movePadShown =
    movePadOptIn && movePadOpen && !movePadSuppressed && !stripOpen
  usePanelCoach('movement', active && movePadShown && terrainUnlocked)
  useEffect(() => {
    onMovePadOpenChange?.(movePadShown)
  }, [movePadShown, onMovePadOpenChange])

  useEffect(() => {
    if (!active || !movePadOptIn) setMovePadOpen(false)
  }, [active, movePadOptIn])

  useEffect(() => {
    if (!stripOpen) return
    setMovePadOpen(false)
    keyboard.current = emptyMoveHeld()
    pad.current = emptyMoveHeld()
    setKeyHeld(emptyMoveHeld())
    setPointerHeld(emptyMoveHeld())
  }, [stripOpen])

  const endTimelapsePreview = () => {
    // Clear before exit() restores look — otherwise onLookChange would re-add it.
    previewSceneRollRef.current = 0
    timelapsePreview.exit()
  }
  const endTimelapsePreviewRef = useRef(endTimelapsePreview)
  endTimelapsePreviewRef.current = endTimelapsePreview

  useEffect(() => {
    if (timelapsePreviewActive) return
    setPreviewRenderRollDeg(0)
    previewSceneRollRef.current = 0
    if (savedFrameRollRef.current === 0) return
    const restore = savedFrameRollRef.current
    savedFrameRollRef.current = 0
    setFrameRollDeg(restore)
  }, [timelapsePreviewActive])

  // Stage size swaps on 90°/270° CSS rotate — refresh WebGL + FOV layout.
  useEffect(() => {
    if (!timelapsePreviewActive) return
    window.dispatchEvent(new Event('resize'))
  }, [timelapsePreviewActive, previewRenderRollDeg])

  const timelapsePhase = timelapsePreview.status.phase
  useLayoutEffect(() => {
    if (!singlePhoto) return
    return () => {
      reviewLock.current = null
      terrainDepth.current = () => 0
      setFocusPass(null)
      setFocusedPhoto(null)
      window.dispatchEvent(new Event('resize'))
      wakeRenderLoopRef.current()
    }
  }, [singlePhoto])
  const reviewExposure = photoTrails ? photoPoseS : 0
  const reviewTrail = photoTrails && !photoTracked ? timelapseStarTrailArcRad(photoPoseS, 'fixed') : 0
  const reviewPlan: TimelapsePlan = singlePhoto ? {
    ...timelapse, poseS: photoPoseS, aperture: photoAperture,
    support: photoTracked ? 'equatorial' : 'fixed',
  } : timelapse
  useLayoutEffect(() => {
    if (singlePhoto && active && !timelapsePreviewActive) {
      // Hiding the relief layer restores the original pixels, including animated scenery.
      if (!focusPass && reviewLock.current?.cleanTrail === reviewTrail && reviewLock.current.cleanExposure === reviewExposure) return
      photoRequest.current = { focalMm, sensorFormat, orientation, focus:focusPass, frame: {
        ...singlePhoto, roll: timelapseCameraRollFromFrameDeg(singlePhoto.roll),
        trail: reviewTrail, exposureS: reviewExposure,
      } }
      wakeRenderLoopRef.current()
      return () => { photoRequest.current = null }
    }
    setSinglePhoto(null)
    setPhotoSource(undefined)
  }, [active, singlePhoto, focusPass, reviewTrail, reviewExposure,
    timelapsePreviewActive, focalMm, sensorFormat, orientation])
  useEffect(() => {
    if (!timelapsePreviewActive) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('.tl-modal[open]')) return
      if (timelapsePhase === 'ended') {
        endTimelapsePreviewRef.current()
        return
      }
      if (timelapsePhase === 'playing') {
        timelapsePreview.pause()
        return
      }
      if (timelapsePhase === 'paused') {
        timelapsePreview.resume()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    timelapsePreviewActive,
    timelapsePhase,
    timelapsePreview.pause,
    timelapsePreview.resume,
  ])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // Quality / flatTerrain remounts rebuild the WebGL scene but must keep the
    // eye where the user teleported (minimap). Only a real App spot change
    // (lat/lon props) resets back to the tripod props.
    const propKey = `${lat},${lon}`
    const propOriginChanged = propOriginKeyRef.current !== propKey
    propOriginKeyRef.current = propKey
    if (propOriginChanged) liveSiteRef.current = null
    const preserved = !propOriginChanged
      ? (travelSiteRef.current ?? liveSiteRef.current)
      : null
    if (propOriginChanged) setTravelSite(null)
    else if (preserved) setTravelSite(preserved)

    // Keep the map elevation stable until a walking region replaces it.
    let sceneGroundElevM = preserved?.elevation ?? groundElevationRef.current
    setSceneFailure(null)
    setReloadingRegion(false)
    let origin = preserved
      ? { lat: preserved.lat, lon: preserved.lon }
      : { lat, lon }
    const sceneLoads = new AbortController()

    // Narrow desktop windows also use the phone layout. Keep their renderer unchanged.
    const touchRenderer = window.matchMedia('(pointer: coarse)').matches
    const mobileTerrain = window.matchMedia(OPERATE_PHONE_MQ).matches || touchRenderer
    // The compact landscape layout also covers laptops with a fine pointer.
    const compactBuildings = touchRenderer || window.matchMedia('(max-width: 720px)').matches
    const renderer = new THREE.WebGLRenderer({
      antialias: !mobileTerrain || (touchRenderer && sessionMaxPixelRatioRef.current !== 1),
      alpha: false,
      powerPreference: 'high-performance',
      // near=0.08 / far=450km without log depth punches white holes through
      // mid-range ridges (z-fighting + depth precision collapse).
      logarithmicDepthBuffer: true,
      // Needed so cadrage thumbnails can read the last presented frame.
      preserveDrawingBuffer: true,
    })
    const nativePixelRatio = Math.min(
      window.devicePixelRatio || 1,
      mobileTerrain && !touchRenderer ? 1 : 2,
      sessionMaxPixelRatioRef.current ?? Infinity,
    )
    const initialRatio = touchRenderer ? Math.min(nativePixelRatio, 1.5) : nativePixelRatio
    // Fill-rate relief under sustained slow frames; never touched mid-capture.
    const adaptiveDpr =
      nativePixelRatio > 1 && deviceGuardEnabled()
        ? createAdaptivePixelRatio(nativePixelRatio, initialRatio)
        : null
    const startRatio = touchRenderer && adaptiveDpr ? adaptiveDpr.ratio : initialRatio
    renderer.setPixelRatio(startRatio)
    let dprLastFrameAt = 0
    let qaPixelRatioPinned = false
    renderer.setClearColor(0x000000, 1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const framingMarker = createFramingGroundMarker(tripodLayer.current!, setPickedSites)
    scene.add(framingMarker.root)
    // Warp projections break world-space AABBs — frustum culling OFF by default.
    installFrustumCullingControl(scene)
    let stageFov = stageVfovInitRef.current
    // Past celestial shell (~330 km) + sky dome (~360 km).
    // Near plane 0.5 m — eye sits at ~7 m; tighter near improves depth even with log buffer.
    const camera = new THREE.PerspectiveCamera(
      stageFov, 1, RENDER_DIAG_DEFAULTS.cameraNearM, RENDER_DIAG_DEFAULTS.cameraFarM,
    )
    camera.position.set(0, eyeHeightRef.current, 0)
    const stereoPass = createStereoCubemapPass()
    let terrainNearObj: THREE.Object3D | null = null
    let terrainFarObj: THREE.Object3D | null = null
    let fpsFrames = 0
    let fpsLastMs = performance.now()
    let lastWire: boolean | undefined
    let lastCull: boolean | null = null

    const sky = createAstroSkyDome(renderer)
    scene.add(sky.mesh)
    const aurora = createAurora(sky)
    scene.add(aurora.mesh)
    // LP is a post-frame fullscreen overlay (not in the stereo-warped scene).
    scene.add(sky.zodiacalMesh)
    const eclipticPoleLocal = new THREE.Vector3()

    const nightSky = createNightSky({ labelHost: host, mobile: mobileTerrain, onMilkyStatus: setMilkyStatus })
    nightSky.vectors.starProfile.value = sky.lightPollutionProfile
    scene.add(nightSky.root)
    const skyFocusOverlay = createSkyFocusOverlay()
    scene.add(skyFocusOverlay.mesh)
    /** On-sky crosshair for the selected / locked celestial target (VL). */
    const targetSkyMarker = createCelestialTargetSkyMarker(host)

    // Sun/Moon discs + day arcs — same models/sampling as PlanetStudio.
    const skyBodies = createSkyBodies()
    scene.add(skyBodies.root)

    const ambient = new THREE.AmbientLight(0xfff0dd, 0.85)
    scene.add(ambient)
    const hemi = new THREE.HemisphereLight(0xc8dcff, 0x8a6e45, 1.35)
    scene.add(hemi)
    const sunLight = new THREE.DirectionalLight(0xfff2dd, 1.35)
    scene.add(sunLight)
    // Extra sun-side fill so coarse LOD faces stay as readable as the near disc.
    const sunFill = new THREE.DirectionalLight(0xffe8d0, 0.55)
    scene.add(sunFill)

    // Quality remount: keep the live look. Fresh App spot: seed yaw from props.
    let yaw = propOriginChanged ? bearingDeg : lookRef.current.yaw
    let pitch = Math.max(
      LOOK_PITCH_MIN,
      Math.min(LOOK_PITCH_MAX, lookRef.current.pitch),
    )
    lookRef.current = { yaw, pitch, roll: lookRef.current.roll }
    setYawDeg(yaw)
    setPitchDeg(pitch)
    /** Single-finger look; pinch uses a separate activePointers map. */
    let lookPointerId: number | null = null
    let lastX = 0
    let lastY = 0
    const activePointers = new Map<number, { x: number; y: number }>()
    let pinchStartDist = 0
    let pinchStartFov = stageFov
    let raf = 0
    // On-demand rendering: frames run until this deadline, or while something
    // animates (walk, refine, clouds, loading).
    let renderUntil = 0
    let airglowTimer = 0
    let waterTimer = 0
    let waveWake = false
    let waterDamage: ReturnType<typeof createWaterDamage> | undefined
    let retainedSkyPhase = 0
    const savedWaveScissor = new THREE.Vector4()
    let wakeLoop = () => {}
    const invalidate = (settleMs = RENDER_SETTLE_MS) => {
      waveWake = false
      renderUntil = Math.max(renderUntil, performance.now() + settleMs)
      wakeLoop()
    }
    const meteors = createMeteorLayer(host, () => wakeLoop())
    meteorLayer.current = meteors
    meteors.set(meteorSettings.current)
    const renderMeteors = () => {
      if (!photoRequest.current) meteors.render(renderer,camera,Number(camera.userData.stageVfovDeg) || stageFov)
    }
    const gl = renderer.getContext() as WebGL2RenderingContext
    const transientDepth = [gl.DEPTH]
    const pendingVolumeFrames: WebGLSync[] = []
    let disposed = false

    /** False on WebGL context loss — parked GPU objects would be invalid. */
    let parkOnRelease = true
    let terrainDispose: (() => void) | null = null
    let adaptTerrain: ((x: number, y: number, z: number) => boolean) | null = null
    /** DEM mesh Y at ENU — keeps walking glued to the ground. */
    let groundYAt: ((east: number, north: number) => number) | null = null
    let groundElevMslAt: ((east: number, north: number) => number) | null =
      null
    /** Spot MSL under the camera (updates on walk). */
    let eyeGroundElevMsl = sceneGroundElevM
    let landscapeMats: Array<
      THREE.MeshBasicMaterial | THREE.MeshStandardMaterial
    > = []
    let landscapeMat:
      | THREE.MeshBasicMaterial
      | THREE.MeshStandardMaterial
      | null = null
    let requestedSkyUtc = skyUtcMs
    let latestSkyUtc = skyUtcMs
    let cachedWeatherSettings: ViewfinderWeather | undefined
    let cachedWeatherUtc: number | null = null
    let cachedWeather = weatherSettingsRef.current
    const weatherAt = (utc: number | null) => {
      const settings = weatherSettingsRef.current
      if (settings !== cachedWeatherSettings || utc !== cachedWeatherUtc) {
        cachedWeather = resolveViewfinderWeatherAt(settings, utc)
        cachedWeatherSettings = settings
        cachedWeatherUtc = utc
      }
      return cachedWeather
    }
    let eclipseFill = 1
    let latestSolarLight = 1
    let latestSunAltDeg = 0

    const localHaloPass = createLocalHaloPass()
    let localHaloField: LocalHaloField | null = null
    let haloReadyAt = -Infinity
    const haloFadeMs = 700
    let localHaloGen = 0
    let releaseHalo: (() => void) | undefined
    const cancelHalo = () => {
      localHaloGen++
      releaseHalo?.()
      releaseHalo = undefined
    }
    let weatherLastFrameAt = performance.now()
    const cloudMoonDirection = new THREE.Vector3()
    let cloudMoonStrength = 0
    const latestSunDir = new THREE.Vector3(0, 1, 0)
    const latestSkyLight = new THREE.Color(0.45, 0.62, 0.82)
    const loadLocalHalo = () => {
      cancelHalo()
      const gen = localHaloGen
      const source = localHaloSourceRef.current
      // Reuse a completed field when returning to the parked view.
      if (localHaloField && localHaloDebugRef.current.source === source &&
          (!activeRef.current || needsHaloRef.current)) return
      localHaloField = null
      localHaloPass.setField(null)
      if (!needsHaloRef.current) {
        setHaloProgress(null)
        localHaloDebugRef.current = { ...LOCAL_HALO_DEBUG_IDLE, source }
        return
      }
      setHaloProgress(flatTerrain ? null : 0)
      if (flatTerrain) {
        localHaloDebugRef.current = { ...LOCAL_HALO_DEBUG_IDLE, source, status: 'flat-terrain' }
        return
      }
      localHaloDebugRef.current = { ...LOCAL_HALO_DEBUG_IDLE, source, status: 'loading' }
      const started = performance.now()
      const fail = (status: string, error?: unknown) => {
        if (disposed || gen !== localHaloGen) return
        if (error) console.warn('[local-halo]', error)
        setHaloProgress(null)
        localHaloDebugRef.current = { ...localHaloDebugRef.current, status }
      }
      const datasetPromise: Promise<HaloDataset | null> =
        source === 'reference'
          ? loadReferenceHaloDataset()
          : loadAppHaloDataset(origin.lat, origin.lon, () => disposed || gen !== localHaloGen)
      void datasetPromise
        .then(async (dataset) => {
          if (disposed || gen !== localHaloGen) return
          if (!dataset) return fail('no-viirs')
          const prepared = prepareHalo(dataset)
          localHaloDebugRef.current = {
            ...localHaloDebugRef.current,
            status: 'computing',
            label: dataset.label,
            sources: prepared.sources.length,
            referenceAltitudeKm: prepared.referenceAltitudeKm,
            yMinKm: prepared.bounds.yMinKm,
            yMaxKm: prepared.bounds.yMaxKm,
          }
          const request = requestHaloField(
            {
              raster: dataset.raster,
              ground: dataset.ground,
              projector: dataset.projector,
              input: prepared.input,
            },
            (done01) => {
              if (!disposed && gen === localHaloGen) {
                localHaloDebugRef.current.progress = done01
                setHaloProgress(Math.min(95, Math.floor(done01 * 20) * 5))
              }
            },
            mobileTerrain || (renderDiagLiveRef.current.stats.fps > 0 &&
              renderDiagLiveRef.current.stats.fps < 30),
          )
          releaseHalo = request.release
          const field = await request.field.finally(() => {
            request.release()
            if (releaseHalo === request.release) releaseHalo = undefined
          })
          if (disposed || gen !== localHaloGen) return
          const cos0 = Math.cos((origin.lat * Math.PI) / 180)
          localHaloField = {
            field,
            raster: dataset.raster,
            ground: dataset.ground,
            projector: dataset.projector,
            yMinKm: prepared.bounds.yMinKm,
            yMaxKm: prepared.bounds.yMaxKm,
            referenceAltitudeKm: prepared.referenceAltitudeKm,
            centerScene: {
              x: (dataset.center.lon - origin.lon) * ENU_M_PER_DEG * cos0,
              z: -(dataset.center.lat - origin.lat) * ENU_M_PER_DEG,
            },
          }
          localHaloPass.setField(localHaloField)
          haloReadyAt = performance.now()
          setHaloProgress(null)
          invalidate(haloFadeMs + 100)
          localHaloDebugRef.current = {
            ...localHaloDebugRef.current,
            status: 'ready',
            progress: 1,
            cacheKey: request.key,
            readyMs: Math.round(performance.now() - started),
            centerScene: { ...localHaloField.centerScene },
          }
        })
        .catch((error: unknown) => fail('error', error))
    }
    // Let the first explorable mesh paint before sampling the halo DEM.
    let localHaloStarted = false
    reloadLocalHaloRef.current = () => {
      if (localHaloStarted) loadLocalHalo()
    }
    const localHaloTuning = (capture = false): LocalHaloTuning => {
      const c = localHaloRef.current
      const fade = capture ? 1 : THREE.MathUtils.smoothstep(performance.now() - haloReadyAt, 0, haloFadeMs)
      const master = clampLightPollutionAmount(skyTogglesRef.current.lightPollutionAmount)
      return {
        enabled: c.enabled,
        // The volume adds local scatter on top of the existing sky dome.
        // Couple it to the master control and reserve headroom for the stars.
        intensity: c.intensity * master * 0.035 * fade,
        heightKm: c.heightKm,
        haze: c.haze,
        tempK: c.tempK,
        groundView: c.viirsGround,
        groundAlpha: c.viirsOpacity,
        night: localHaloNight(latestSunAltDeg),
        nakedEye: skyTogglesRef.current.nakedEye,
      }
    }
    const localHaloTerrainFrame = (): {
      baseElevationM: number
      verticalExaggeration: number
    } => {
      const t = activeTerrain
      if (t && !isFlatTerrainHandle(t)) {
        return {
          baseElevationM: t.baseElevationM,
          verticalExaggeration: t.verticalExaggeration,
        }
      }
      return {
        baseElevationM: groundElevationRef.current,
        verticalExaggeration: 1,
      }
    }
    localHaloProbeRef.current = (u, v) => {
      const terrain = localHaloTerrainFrame()
      if (!localHaloField || !groundYAt || !activeTerrain) return null
      if (isFlatTerrainHandle(activeTerrain)) return null
      const hit = probeLocalHalo({
        u,
        v,
        camera,
        stelMode: stelModeUniform.value,
        groundYAt,
        terrain,
        field: localHaloField,
      })
      return hit ? formatLocalHaloProbe(hit) : null
    }

    // Heavy atlas / mesh uploads can OOM the GPU — stop fighting a dead context.
    const onWebglContextLost = (event: Event) => {
      setWeatherActivation(null)
      event.preventDefault()
      setSceneFailure('graphicsLost')
      terrainUnlockedRef.current = false
      setTerrainUnlocked(false)
      setTerrainReady(false)
      onTerrainReadyChangeRef.current?.(false)
      disposed = true
      sceneLoads.abort()
      if (building !== activeTerrain) building?.dispose()
      dropRegionPreload()
      parkOnRelease = false
      clearParkedLocalTerrain()
      terrainDispose?.()
      terrainDispose = null
      adaptTerrain = null
      groundYAt = null
      groundElevMslAt = null
      apiRef.current = null
      // A real loss: the retry runs one level lower until a manual pick.
      clearSceneActive()
      if (!flatTerrain && deviceGuardEnabled()) recordContextLost(terrainQuality)
    }
    renderer.domElement.addEventListener(
      'webglcontextlost',
      onWebglContextLost,
      false,
    )

    // Crash watchdog: a mark left behind means the page died under the scene.
    const guardWatchdog = !flatTerrain && deviceGuardEnabled()
    const markSceneAlive = () => {
      if (!guardWatchdog || disposed) return
      if (activeRef.current && document.visibilityState === 'visible') {
        markSceneActive(terrainQuality, Date.now())
      } else {
        clearSceneActive()
      }
    }
    markSceneAlive()
    sceneAliveRef.current = markSceneAlive
    const sceneMarkTimer = guardWatchdog
      ? window.setInterval(markSceneAlive, SCENE_MARK_INTERVAL_MS)
      : 0
    const onSceneVisibility = () => markSceneAlive()
    const onScenePageHide = () => clearSceneActive()
    if (guardWatchdog) {
      document.addEventListener('visibilitychange', onSceneVisibility)
      window.addEventListener('pagehide', onScenePageHide)
    }

    /** Keep a fixed eye-height clearance above local DEM (no cliff flying). */
    const snapEyeToGround = (eyeH = eyeHeightRef.current) => {
      const east = camera.position.x
      const north = -camera.position.z
      const groundY = activeTerrain?.tripodYAt?.(east, north) ?? groundYAt?.(east, north) ?? 0
      camera.position.y = groundY + eyeH
      eyeGroundElevMsl =
        groundElevMslAt?.(east, north) ?? sceneGroundElevM
      const eyeMsl = Math.max(0, eyeGroundElevMsl + eyeH)
      sky.material.uniforms.uEyeElevM.value = eyeMsl
      sky.lightPollutionMaterial.uniforms.uEyeElevM.value = eyeMsl
      sky.zodiacalMaterial.uniforms.uEyeElevM.value = eyeMsl
    }

    let roll = 0

    const lookDirection = new THREE.Vector3()
    // A tile upload or an animated layer requests a redraw, not a camera move.
    const motion = touchRenderer && adaptiveDpr ? createViewMotion(() => wakeLoop()) : null
    const applyCamera = (drag = false) => {
      const yawRad = (yaw * Math.PI) / 180
      const pitchRad = (pitch * Math.PI) / 180
      const look = lookDirection.set(
        Math.sin(yawRad) * Math.cos(pitchRad),
        Math.sin(pitchRad),
        -Math.cos(yawRad) * Math.cos(pitchRad),
      )
      camera.up.set(0, 1, 0)
      camera.lookAt(
        camera.position.x + look.x,
        camera.position.y + look.y,
        camera.position.z + look.z,
      )
      // Equatorial field lock: roll around the view axis after horizon-level lookAt.
      if (roll !== 0) {
        camera.rotateZ((roll * Math.PI) / 180)
      }
      invalidate(motion && drag ? 0 : RENDER_SETTLE_MS)
    }

    const applySky = (utcMs: number) => {
      invalidate()
      latestSkyUtc = utcMs
      const sun = sunPositionAt(origin.lat, origin.lon, sceneGroundElevM, utcMs)
      const alt = sun.altitudeDeg
      latestSunAltDeg = alt
      const dir = sunDirectionFromAltAz(alt, sun.azimuthDeg)
      const palette = skyPaletteFromSunAltitude(alt)
      const night = palette.nightAmount
      {
        // Daytime cloud ambient from painted sky. Night ambient is forced to
        // proto #0b1423 inside the shader (uDayFactor) — never the PL wash.
        const zen = hexToRgb01(palette.zenith)
        const hor = hexToRgb01(palette.horizon)
        latestSkyLight.setRGB(
          zen.r * 0.55 + hor.r * 0.45,
          zen.g * 0.55 + hor.g * 0.45,
          zen.b * 0.55 + hor.b * 0.45,
        )
      }
      const atmosphereAmountLive = clampAtmosphereAmount(
        skyTogglesRef.current.atmosphereAmount,
      )
      const atmosphereOn = atmosphereAmountLive > 0.04
      const manualAirglow = !skyTogglesRef.current.nakedEye && airglowUserAdjustedRef.current
      const glow = manualAirglow ? skyTogglesRef.current : autoAirglow(siteBortleRef.current)
      const zodiacalAmountLive = clampZodiacalAmount(
        skyTogglesRef.current.zodiacalAmount,
      )
      const lightPollutionAmountLive = clampLightPollutionAmount(
        skyTogglesRef.current.lightPollutionAmount,
      )
      eclipticNorthPoleThreeLocal(
        new Date(utcMs),
        origin.lat,
        origin.lon,
        eyeGroundElevMsl + eyeHeightRef.current,
        eclipticPoleLocal,
      )

      const moon = sampleMoonSkyAt({ latitude: origin.lat, longitude: origin.lon, elevationMeters: sceneGroundElevM, utcMs })
      const { light } = solarEclipse(moon)
      latestSolarLight = light
      eclipseFill = 0.12 + 0.88 * Math.sqrt(light)
      latestSkyLight.multiplyScalar(eclipseFill)
      cloudMoonDirection.copy(sunDirectionFromAltAz(moon.altitudeApparentDeg, moon.azimuthDeg))
      cloudMoonStrength = Number(skyTogglesRef.current.moonlightEnabled) * Math.pow(moon.illuminationFraction, 2.5)
        * (lunarShadowAt(utcMs, moon.illuminationFraction)?.light ?? 1)
        * THREE.MathUtils.smoothstep(cloudMoonDirection.y, 0, 0.25)

      updateAstroSkyDome(sky, {
        solarLight: light,
        umbra: moon.umbra,
        nakedEye: skyTogglesRef.current.nakedEye,
        moonDirection: cloudMoonDirection,
        moonStrength: cloudMoonStrength,
        sunAltitudeDeg: alt,
        sunDirection: dir,
        eyeElevationMslM: eyeGroundElevMsl + eyeHeightRef.current,
        atmosphereAmount: atmosphereAmountLive,
        airglowGreen: glow.airglowGreen,
        airglowRed: glow.airglowRed,
        airglowWaves: glow.airglowWaves,
        zodiacalAmount: zodiacalAmountLive,
        lightPollutionAmount: lightPollutionAmountLive,
        lightPollutionBortleFactor: lightPollutionBortleFactorRef.current,
        lightPollutionPeakIntensity: lightPollutionPeakIntensityRef.current,
        lightPollutionMean: lightPollutionMeanRef.current,
        eclipticPole: eclipticPoleLocal,
      })

      latestSunDir.copy(dir)
      sunLight.position.copy(dir).multiplyScalar(10_000)
      sunFill.position.copy(dir).multiplyScalar(8_000)

      // Sun disc color: noon → golden → red twilight → cool moonlight.
      if (alt >= 8) {
        sunLight.color.setRGB(1, 0.96, 0.9)
        sunFill.color.setRGB(0.95, 0.92, 0.88)
      } else if (alt >= 0) {
        const t = (8 - alt) / 8
        sunLight.color.setRGB(1, 0.92 - t * 0.35, 0.82 - t * 0.55)
        sunFill.color.copy(sunLight.color)
      } else if (alt >= -6) {
        const t = (-alt) / 6
        sunLight.color.setRGB(1, 0.45 - t * 0.15, 0.22 - t * 0.1)
        sunFill.color.copy(sunLight.color)
      } else if (atmosphereOn) {
        sunLight.color.setRGB(0.55, 0.65, 0.95)
        sunFill.color.setRGB(0.5, 0.58, 0.85)
      } else {
        // No-atmo night: neutral moonlight, no blue airglow on the ground.
        sunLight.color.setRGB(0.85, 0.86, 0.88)
        sunFill.color.setRGB(0.8, 0.82, 0.85)
      }

      // Same early dusk as ortho albedo — fill must not stay noon while sky is purple.
      const dusk = atmosphereOn ? groundDuskAmount(alt) : 0
      const dayFill = 1 - Math.max(dusk, night) * 0.78

      if (alt > -6) {
        sunLight.intensity = Math.max(0.04, Math.min(1.85, (alt + 10) / 32)) * (0.35 + 0.65 * dayFill)
        sunFill.intensity = Math.max(0.05, Math.min(0.75, (alt + 12) / 28)) * dayFill
      } else {
        // Residual skylight / moonlight — landscape still readable, clearly night.
        sunLight.intensity = Math.max(
          0.02,
          (atmosphereOn ? 0.12 : 0.16) * (1 - night) + (atmosphereOn ? 0 : 0.05),
        )
        sunFill.intensity = sunLight.intensity * 0.85
      }

      let groundMoon = cloudMoonStrength * (1 - THREE.MathUtils.smoothstep(alt, -12, -3))
      const weatherLive = weatherAt(utcMs)
      // Dim ground only when volumetric clouds actually cover — not merely when
      // the Météo master switch is on (that made ON≠OFF with no visible clouds).
      if (localHaloSourceRef.current !== 'reference' && weatherWantsVolumePass(weatherLive)) {
        const groundLight = getWeatherGroundLightFactor(weatherLive)
        const { warmth, overcast } = getWeatherGroundSunWarmth(weatherLive)
        groundMoon *= groundLight
        sunLight.intensity *= groundLight
        sunFill.intensity *= THREE.MathUtils.lerp(1, 0.9, overcast)
        hemi.intensity *= THREE.MathUtils.lerp(1, 0.92, overcast)
        if (warmth > 0.01 && alt > -6) {
          sunLight.color.offsetHSL(0.02 * warmth, 0.08 * warmth, -0.04 * warmth)
          sunFill.color.copy(sunLight.color)
        }
        if (overcast > 0.2) {
          const cool = overcast * 0.12
          sunLight.color.offsetHSL(0, -cool, -cool * 0.5)
          sunFill.color.copy(sunLight.color)
        }
      }

      const groundTint = groundAlbedoFromSky(palette, alt, {
        atmosphereOn,
        nightBrightness: groundNightRef.current.brightness * (skyTogglesRef.current.nakedEye ? 0.12 : 1),
        nightContrast: groundNightRef.current.contrast,
        nightTemperature: groundNightRef.current.temperature,
        nightTint: groundNightRef.current.tint,
      })

      if (atmosphereOn) {
        // Skylight follows sky palette so lit LODs match ortho ground tint.
        const zen = hexToRgb01(palette.zenith)
        const hor = hexToRgb01(palette.horizon)
        const warmSky = Math.max(0, 1 - Math.abs(alt - 2) / 10) // peaks ~sunset
        hemi.color.setRGB(
          zen.r * 0.55 + hor.r * 0.45 + warmSky * 0.12,
          zen.g * 0.55 + hor.g * 0.45 + warmSky * 0.05,
          zen.b * 0.55 + hor.b * 0.45 - warmSky * 0.08,
        )
        hemi.groundColor.setRGB(
          groundTint.r * 0.55,
          groundTint.g * 0.48,
          groundTint.b * 0.4,
        )
        hemi.intensity =
          0.22 +
          dayFill * 0.95 +
          Math.max(0, Math.min(0.35, (alt + 4) / 40))

        ambient.color.setRGB(
          groundTint.r * 0.55 + zen.r * 0.45,
          groundTint.g * 0.55 + zen.g * 0.45,
          groundTint.b * 0.55 + zen.b * 0.45,
        )
        ambient.intensity = 0.14 + dayFill * 0.55
      } else {
        // Dark sky, but terrain still readable — neutral fill, no blue cast.
        hemi.color.setRGB(0.42, 0.42, 0.44)
        hemi.groundColor.setRGB(0.18, 0.16, 0.14)
        hemi.intensity = 0.28 + (1 - night) * 0.5
        ambient.color.setRGB(0.4, 0.4, 0.42)
        ambient.intensity = 0.18 + (1 - night) * 0.32
      }

      sunLight.intensity *= light
      sunFill.intensity *= eclipseFill
      hemi.intensity *= eclipseFill
      ambient.intensity *= eclipseFill
      groundTint.r *= eclipseFill
      groundTint.g *= eclipseFill
      groundTint.b *= 0.06 + 0.94 * eclipseFill

      // Ortho MeshBasic ignores lights — multiply albedo from sky tint.
      // Keep strength moderate (see groundAlbedoFromSky) so 4096 satellite
      // stays sharp, not mud / cream.
      if (landscapeMats.length > 0) {
        const correction = 1 - groundNightRef.current.saturation
        for (const mat of landscapeMats) {
          const satellite = mat.userData.satelliteCorrection
          if (satellite) satellite.value = correction
          const moonLight = mat.userData.moonLight
          if (moonLight) moonLight.value.copy(cloudMoonDirection).multiplyScalar(groundMoon)
          if (mat.userData.isFlatTerrain) {
            // Sky-test stub stays pure black — never inherit day albedo.
            mat.color.setRGB(0, 0, 0)
            continue
          }
          if (mat.userData.isSea) {
            mat.color.setRGB(
              OFFSHORE_ALBEDO.r * groundTint.r,
              OFFSHORE_ALBEDO.g * groundTint.g,
              OFFSHORE_ALBEDO.b * groundTint.b,
            )
            continue
          }
          if (mat.userData.isOrthoTerrain || mat.map) {
            mat.color.setRGB(groundTint.r, groundTint.g, groundTint.b)
          } else if (atmosphereOn) {
            // Untextured LODs: slightly stronger sky multiply + night emissive.
            const boost = 0.85 + night * 0.08
            mat.color.setRGB(
              groundTint.r * boost,
              groundTint.g * boost * (0.96 + night * 0.02),
              groundTint.b * boost * (0.94 + night * 0.06),
            )
            if ('emissive' in mat) {
              ;(mat as THREE.MeshStandardMaterial).emissive.setRGB(
                0.02 * night,
                0.03 * night,
                0.06 * night,
              )
              ;(mat as THREE.MeshStandardMaterial).emissiveIntensity =
                night * 0.35
            }
          } else {
            mat.color.setRGB(groundTint.r, groundTint.g, groundTint.b)
            if ('emissive' in mat) {
              ;(mat as THREE.MeshStandardMaterial).emissive.setRGB(
                0.04 * night,
                0.04 * night,
                0.045 * night,
              )
              ;(mat as THREE.MeshStandardMaterial).emissiveIntensity =
                night * 0.4
            }
          }
        }
      }

      if (getStageProjection() === 'stereographic') {
        // Outside the stereo disk (ultra-wide) must be Stellarium-black,
        // never the muddy day clear that read as a gray hublot.
        renderer.setClearColor(0x000000, 1)
      } else if (atmosphereOn) {
        // Match distant sea/haze under the geometric horizon (not a brown void).
        const elev = eyeGroundElevMsl + eyeHeightRef.current
        const seaAmt = Math.min(1, Math.max(0, (elev - 120) / 780))
        const clearR = (0.05 + (1 - night) * 0.35) * (1 - seaAmt * 0.55)
        const clearG = (0.06 + (1 - night) * 0.3) * (1 - seaAmt * 0.35)
        const clearB = 0.1 + (1 - night) * 0.22 + seaAmt * 0.06
        renderer.setClearColor(
          new THREE.Color(
            clearR * (0.22 + (1 - night) * 0.2),
            clearG * (0.2 + (1 - night) * 0.18),
            clearB * (0.22 + (1 - night) * 0.12),
          ),
          1,
        )
      } else {
        // Dark sky — no Rayleigh; stars / MW read cleanly.
        renderer.setClearColor(0x010208, 1)
      }
    }

    // Bortle + directional PL dome (sample rings → azimuth texture).
    let profileGeneration = 0
    /** Origin the current `siteLight` was sampled for (map dock Bortle). */
    let bortleSite: typeof origin | null = null
    let siteLight: SiteLightPollution | null = null
    const refreshSiteLight = () => {
      const site = origin
      const generation = ++profileGeneration
      const elevM = sceneGroundElevM
      setProfileLoading(true)
      void sampleLightPollution(site.lat, site.lon, {
        observerElevM: elevM,
      }).then((sample) => {
        if (disposed || site !== origin || !sample) return
        bortleSite = site
        siteLight = { lat: site.lat, lon: site.lon, elevM, sample }
        siteBortleRef.current = sample.bortle
        setSiteBortle(sample.bortle)
        setBortleSiteKey(`${site.lat.toFixed(3)},${site.lon.toFixed(3)}`)
        publishViewRef.current()
        lightPollutionBortleFactorRef.current = bortlePollutionFactor(
          sample.bortle,
        )
        applySky(latestSkyUtc)
      })
      void buildHorizonGlowProfile(site.lat, site.lon, {
        observerElevM: sceneGroundElevM,
      }).then((profile) => {
        if (disposed || site !== origin || generation !== profileGeneration) return
        setLightPollutionProfile(sky, profile.azimuth, profile.mean)
        lightPollutionMeanRef.current = profile.mean
        lightPollutionPeakIntensityRef.current = peakIntensity01(profile.peak)
        applySky(latestSkyUtc)
      }).catch(error => console.warn('[horizon-glow]', error)).finally(() => {
        if (!disposed && site === origin && generation === profileGeneration) setProfileLoading(false)
      })
    }
    refreshSiteLight()

    let activeTerrain: LocalTerrainHandle | null = null
    type TargetFocus = {
      point: { east: number; north: number }
      detail: NonNullable<ImmersiveViewSnapshot['targetDetail']>
      terrain: LocalTerrainHandle
      controller: AbortController
      state: 'waiting' | 'loading' | 'ready' | 'failed'
    }
    let focus: TargetFocus | undefined
    let targetSource: TargetTileCache | undefined
    let previewFocus: AbortController | undefined
    let previewMaterial: THREE.MeshBasicMaterial | undefined
    const clearPreviewFocus = () => {
      previewFocus?.abort()
      previewFocus = undefined
      previewMaterial = undefined
    }
    function previewCachedTarget(terrain: LocalTerrainHandle) {
      const target = getLandscapeTarget()
      if (!target || !targetSource || targetSource.lat !== target.lat || targetSource.lon !== target.lon) return
      const controller = new AbortController()
      previewFocus = controller
      const { signal } = controller
      void refineTargetTerrain({
        terrain, origin, ...landscapeOffset(origin, target), quality: terrainQuality,
        signal, source: targetSource, previewOnly: true,
      }).then(rendered => {
        if (rendered && !signal.aborted) {
          previewMaterial = rendered
          invalidate()
        }
      }).catch(error => {
        if (!signal.aborted) console.warn('[terrain:target-preview]', error)
      })
    }
    function clearFocus(keepPreview = false) {
      if (!keepPreview) clearPreviewFocus()
      focus?.controller.abort()
      focus = undefined
    }
    function refreshTargetSurface(terrain: LocalTerrainHandle) {
      groundYAt = (e, n) => terrain.groundYAt(e, n)
      groundElevMslAt = (e, n) => terrain.groundElevationMslAt(e, n)
      horizonCache = null
      lastWire = undefined
      stripSessionRef.current?.refreshTerrain(camera.position)
      lastPublishKey = ''
      publishViewNow()
      invalidate()
    }
    function syncTarget() {
      const terrain = activeTerrain
      const target = getLandscapeTarget()
      const point = target && landscapeOffset(origin, target)
      if (disposed) return
      if (targetSource && (targetSource.lat !== target?.lat || targetSource.lon !== target?.lon)) {
        clearPreviewFocus()
        targetSource = undefined
      }
      if (previewFocus && terrain && !terrain.ready && activeRef.current) return
      if (activeRef.current && focus && focus.terrain === terrain && point) {
        if (focus.point.east === point.east && focus.point.north === point.north) return
        if ((focus.state === 'ready' || focus.state === 'loading') &&
            needsTargetTerrain(point.east, point.north) && coversTarget(focus.point, point)) return
      }
      const previous = focus?.state
      clearFocus(!!terrain?.targetPreview && !!terrain.farMesh && terrain.ready)
      if (previous === 'ready' && terrain) refreshTargetSurface(terrain)
      else if (previous === 'loading') publishViewNow()
      if (!target || !point || !terrain?.ready || !activeRef.current || flatTerrain ||
          !needsTargetTerrain(point.east, point.north, terrain)) {
        clearPreviewFocus()
        setTargetPhase(null)
        return
      }
      const controller = new AbortController()
      const { signal } = controller
      const reused = !!targetSource?.heights.size
      if (!mobileTerrain) targetSource ??= new TargetTileCache(target.lat, target.lon)
      const request: TargetFocus = { point, terrain, controller, state: 'waiting',
        detail: { lat: target.lat, lon: target.lon, radiusM: TARGET_DETAIL } }
      focus = request
      setTargetPhase('waiting')
      const timer = window.setTimeout(async () => {
        request.state = 'loading'
        setTargetPhase('loading')
        publishViewNow()
        try {
          const refined = await refineTargetTerrain({ terrain, origin, ...point, quality: terrainQuality, signal, source: targetSource })
          if (!refined || disposed || signal.aborted || terrain !== activeTerrain) return
          request.state = 'ready'
          // A scene click can land on the coarse mesh before the detailed patch arrives.
          // Replay only that click, never coordinates from the map or a shared URL.
          const current = getLandscapeTarget()
          const ray = current?.scenePick
          if (current && ray && ray.origin === origin) {
            const hit = pickLandscape(ray.eye, ray.dir, terrain.groundYAt, FAR_TERRAIN_RADIUS_M, request.point)
            if (hit && coversTarget(request.point, { east: hit.x, north: -hit.z })) {
              setLandscapeTarget({ ...siteAt(hit.x, hit.z), locked: current.locked })
            }
          }
          refreshTargetSurface(terrain)
        } catch (error) {
          if (!signal.aborted) console.warn('[terrain:target]', error)
        } finally {
          if (!disposed && !signal.aborted) {
            clearPreviewFocus()
            invalidate()
            if (request.state === 'loading') {
              request.state = 'failed'
              publishViewNow()
            }
            setTargetPhase(null)
          }
        }
      }, reused ? 0 : 350)
      signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
    }
    const isFlatTerrainHandle = (terrain: LocalTerrainHandle): boolean => {
      const mat = Array.isArray(terrain.mesh.material)
        ? terrain.mesh.material[0]
        : terrain.mesh.material
      return Boolean((mat as THREE.Material | undefined)?.userData?.isFlatTerrain)
    }
    const releaseTerrain = (terrain: LocalTerrainHandle) => {
      water?.detach(terrain)
      // Flat discs are disposable stubs — never park them as DEM cache.
      // Same spot quit→relaunch: keep GPU mesh. Incomplete builds still die.
      if (parkOnRelease && terrain.ready && !isFlatTerrainHandle(terrain)) {
        parkLocalTerrain(origin.lat, origin.lon, sceneGroundElevM, terrain, terrainQuality)
      } else {
        terrain.dispose()
      }
    }
    const mountTerrain = (terrain: LocalTerrainHandle) => {
      if (disposed) {
        releaseTerrain(terrain)
        return
      }
      if (terrain !== activeTerrain) clearFocus()
      else if ((terrain.farMesh || terrain.ready) && !terrain.targetPreview) clearPreviewFocus()
      activeTerrain = terrain
      invalidate()
      if (!terrain.mesh.parent) scene.add(terrain.mesh)
      if (terrain.farMesh && !terrain.farMesh.parent) scene.add(terrain.farMesh)
      terrainNearObj = terrain.mesh
      terrainFarObj = terrain.farMesh
      lastWire = undefined // Progressive upgrades can add meshes to the same root.
      terrainDispose = () => {
        clearFocus()
        terrainNearObj = null
        terrainFarObj = null
        const t = activeTerrain
        activeTerrain = null
        if (t) releaseTerrain(t)
      }
      adaptTerrain = (x, y, z) => terrain.adaptToEye(x, y, z)
      groundYAt = (east, north) => terrain.groundYAt(east, north)
      groundElevMslAt = (east, north) =>
        terrain.groundElevationMslAt(east, north)
      // Detail upgrades replace the materials array while the far preview
      // remains mounted. Keep its lighting and projection uniforms current.
      if (previewMaterial && !terrain.materials.includes(previewMaterial)) terrain.materials.push(previewMaterial)
      landscapeMats = terrain.materials
      landscapeMat = terrain.mesh.material as
        | THREE.MeshBasicMaterial
        | THREE.MeshStandardMaterial
      setSatelliteSettings(landscapeMat.userData.satelliteSettings ?? DEFAULT_GROUND_NIGHT)
      snapEyeToGround()
      const uniform = landscapeMat.userData.eyeHeight as
        | { value: number }
        | undefined
      if (uniform) uniform.value = camera.position.y
      const eyeXZ = landscapeMat.userData.eyeXZ as
        | { value: THREE.Vector2 }
        | undefined
      eyeXZ?.value.set(camera.position.x, camera.position.z)
      applyCamera()
      applySky(latestSkyUtc)
      // The preview is a complete, explorable scene: drop the loader there and
      // let the sharper passes land behind the discreet refine indicator.
      if (!terrainUnlockedRef.current) {
        terrainUnlockedRef.current = true
        setTerrainUnlocked(true)
        onTerrainReadyChangeRef.current?.(true)
        window.setTimeout(() => {
          if (!disposed && terrainUnlockedRef.current) setLoaderVisible(false)
        }, 650)
      }
      const relief = Math.max(0, terrain.stats.maxH - terrain.stats.minH)
      const farKm = Math.round(terrain.stats.farRadiusM / 1000)
      setTerrainPhase(terrain.stats.phase)
      setTerrainProgress(terrain.stats.progress)
      if (!localHaloStarted) {
        localHaloStarted = true
        const gen = localHaloGen
        window.setTimeout(() => {
          if (!disposed && gen === localHaloGen) loadLocalHalo()
        }, 0)
      }
      if (terrain.ready) {
        syncTarget()
        stripSessionRef.current?.refreshTerrain(camera.position)
        setTerrainReady(true)
        onTerrainReadyChangeRef.current?.(true)
        setTerrainLabel(
          isFlatTerrainHandle(terrain)
            ? { key: 'immersive.terrain.label.flat' }
            : {
                key: 'immersive.terrain.label.lod',
                params: {
                  z: terrain.stats.demMaxZ,
                  tiles: terrain.stats.tiles,
                  relief: Math.round(relief),
                  km: farKm,
                },
              },
        )
        window.setTimeout(() => {
          if (!disposed && !preparing && terrainUnlockedRef.current && activeTerrain?.ready) setLoaderVisible(false)
        }, 650)
        return
      }
      if (!terrain.ready && farKm === 0) {
        setTerrainLabel({
          key:
            terrain.mesh.children.length > 0
              ? 'immersive.terrain.label.loadingOrtho'
              : 'immersive.terrain.label.loadingPreview',
          params: { z: terrain.stats.demMaxZ, tiles: terrain.stats.tiles },
        })
        return
      }
      setTerrainLabel({
        key:
          farKm > 0
            ? 'immersive.terrain.label.lod'
            : 'immersive.terrain.label.ortho18',
        params: {
          z: terrain.stats.demMaxZ,
          tiles: terrain.stats.tiles,
          relief: Math.round(relief),
          km: farKm,
        },
      })
    }

    // TRAVEL_RELOAD_RADIUS_M stays well inside the 3.2 km near ortho so the
    // horizon ahead is sharp.
    let preparing = false
    let building: LocalTerrainHandle | null = null
    /**
     * Foreground terrain build (first load or region reload). Moving the
     * tripod again aborts it, so its late callbacks must never mount.
     */
    let terrainBuild: AbortController | null = null
    const startTerrainBuild = () => {
      terrainBuild?.abort()
      const build = new AbortController()
      terrainBuild = build
      const onSceneAbort = () => build.abort()
      sceneLoads.signal.addEventListener('abort', onSceneAbort, { once: true })
      return {
        signal: build.signal,
        current: () => terrainBuild === build,
        finish: () => {
          sceneLoads.signal.removeEventListener('abort', onSceneAbort)
          if (terrainBuild === build) terrainBuild = null
        },
      }
    }
    const siteAt = (x: number, z: number) => ({
      lat: Math.max(-85, Math.min(85, origin.lat - z / 111320)),
      // Avoid changing a saved longitude by a few ULPs at the tripod origin.
      lon: x === 0 ? origin.lon
        : ((origin.lon + x / (111320 * Math.cos(origin.lat * Math.PI / 180)) + 540) % 360) - 180,
    })

    let spotGuide: AlignmentGuideState | null = null
    const landscape = createLandscapeOverlay(
      host, camera, FAR_TERRAIN_RADIUS_M, siteAt,
      () => ({ ground: groundYAt, elevation: groundElevMslAt, origin,
        detail: focus?.state === 'ready' ? focus.point : undefined }),
      () => stripWantedRef.current ? stripSessionRef.current?.view ?? null : null,
      () => ({
        ...siteAt(camera.position.x, camera.position.z),
        elevationM: eyeGroundElevMsl + eyeHeightRef.current,
        utcMs: latestSkyUtc,
      }),
      onTripodPlaceRequest,
    )
    const objects = createForegroundScene(foreground,scene,renderer,mobileTerrain,host,camera,landscape.rayAt,landscape.screenAt,siteAt,
      () => groundYAt, () => !activeRef.current || timelapsePreviewLookLockedRef.current || preparing)
    const stopLandscape = subscribeLandscapeTarget(() => {
      if (!getLandscapeTarget()?.locked) return
      unlockTargetFollowRef.current()
      if (lookAnimRef.current != null) cancelAnimationFrame(lookAnimRef.current)
      lookAnimRef.current = null
    })

    // Desktop: the next region is built in the background while walking out,
    // held before its refine (CPU-side only) and swapped in at the edge, so
    // the crossing never shows the loader. Phones keep one DEM scene at a time.
    type RegionPreload = {
      center: { x: number; z: number }
      site: { lat: number; lon: number }
      abort: AbortController
      release: () => void
      terrain: LocalTerrainHandle | null
      held: boolean
      warm: boolean
      swapped: boolean
    }
    // Shader links and texture uploads of the held region would otherwise all
    // land on the swap frame (~350 ms at high): spread them while walking.
    const warmRegionPreload = async (p: RegionPreload) => {
      const terrain = p.terrain
      if (!terrain) return
      const roots = terrain.farMesh ? [terrain.mesh, terrain.farMesh] : [terrain.mesh]
      try {
        for (const root of roots) {
          await renderer.compileAsync(root, camera, scene)
          if (regionPreload !== p) return
        }
      } catch {
        // compileAsync is best effort: the swap frame links what is left.
      }
      const textures = new Set<THREE.Texture>()
      // Terrain atlases sit one level down (userData.atlasUniforms.uNearMap).
      const addTexture = (value: unknown, depth = 0) => {
        if (value instanceof THREE.Texture) textures.add(value)
        else if (depth < 3 && value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
          for (const v of Object.values(value)) addTexture(v, depth + 1)
        }
      }
      for (const root of roots) {
        root.traverse((object) => {
          const material = (object as THREE.Mesh).material
          if (!material) return
          for (const mat of Array.isArray(material) ? material : [material]) {
            for (const v of Object.values(mat)) {
              if (v instanceof THREE.Texture) textures.add(v)
            }
            addTexture((mat as THREE.ShaderMaterial).uniforms)
            addTexture(mat.userData)
          }
        })
      }
      const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      for (const texture of textures) {
        await nextFrame()
        if (regionPreload !== p) return
        renderer.initTexture(texture)
      }
      // Geometry has no init API: one clipped draw per root (zero scissor, same
      // canvas target and lights, so the very programs compiled above) uploads
      // its buffers ahead of the swap.
      for (const root of roots) {
        await nextFrame()
        if (regionPreload !== p || disposed) return
        const savedMask = camera.layers.mask
        const savedAutoClear = renderer.autoClear
        const savedScissorTest = renderer.getScissorTest()
        const savedScissor = renderer.getScissor(new THREE.Vector4())
        const lights: THREE.Object3D[] = []
        scene.traverse((o) => {
          if ((o as THREE.Light).isLight) lights.push(o)
        })
        lights.forEach((o) => o.layers.enable(PRELOAD_WARM_LAYER))
        const savedPosition = root.position.clone()
        root.position.set(savedPosition.x + p.center.x, savedPosition.y, savedPosition.z + p.center.z)
        root.traverse((o) => o.layers.enable(PRELOAD_WARM_LAYER))
        scene.add(root)
        camera.layers.set(PRELOAD_WARM_LAYER)
        renderer.autoClear = false
        renderer.setScissorTest(true)
        renderer.setScissor(0, 0, 0, 0)
        try {
          renderer.render(scene, camera)
        } finally {
          renderer.setScissor(savedScissor)
          renderer.setScissorTest(savedScissorTest)
          renderer.autoClear = savedAutoClear
          camera.layers.mask = savedMask
          lights.forEach((o) => o.layers.disable(PRELOAD_WARM_LAYER))
          scene.remove(root)
          root.traverse((o) => o.layers.disable(PRELOAD_WARM_LAYER))
          root.position.copy(savedPosition)
        }
      }
      p.warm = true
    }
    const regionPreloadEnabled = !mobileTerrain && !flatTerrain
    let regionPreload: RegionPreload | null = null
    let regionPreloadFailedAt = -Infinity
    const dropRegionPreload = () => {
      const p = regionPreload
      if (!p) return
      regionPreload = null
      p.abort.abort()
      if (!p.swapped) p.terrain?.dispose()
    }
    const startRegionPreload = (x: number, z: number) => {
      const site = siteAt(x, z)
      const abort = new AbortController()
      const onSceneAbort = () => abort.abort()
      sceneLoads.signal.addEventListener('abort', onSceneAbort, { once: true })
      let release = () => {}
      const gate = new Promise<void>((resolve, reject) => {
        release = resolve
        abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true })
      })
      gate.catch(() => {})
      const p: RegionPreload = {
        center: { x, z },
        site,
        abort,
        release: () => release(),
        terrain: null,
        held: false,
        warm: false,
        swapped: false,
      }
      regionPreload = p
      void createLocalTerrainMesh({
        ...site,
        centerElevationM: groundElevMslAt?.(x, -z) ?? eyeGroundElevMsl,
        radiusM: NEAR_TERRAIN_RADIUS_M,
        quality: terrainQuality,
        mobileTerrain,
        signal: abort.signal,
        onPreview: (terrain) => {
          p.terrain = terrain
        },
        onUpgrade: (terrain) => {
          if (p.swapped && activeTerrain === terrain) mountTerrain(terrain)
        },
        onProgress: ({ phase, progress }) => {
          if (disposed || !p.swapped) return
          setTerrainPhase(phase)
          setTerrainProgress(progress)
        },
        beforeRefine: () => {
          p.held = true
          if (!disposed && regionPreload === p) void warmRegionPreload(p)
          return gate
        },
      })
        .then((terrain) => {
          if (!disposed && p.swapped && activeTerrain === terrain) mountTerrain(terrain)
        })
        .catch((error: unknown) => {
          if (disposed || abort.signal.aborted) return
          console.error('[terrain:preload]', error)
          if (p.swapped) {
            setSceneFailure('loadFailed')
            return
          }
          regionPreloadFailedAt = performance.now()
          if (regionPreload === p) dropRegionPreload()
        })
        .finally(() => sceneLoads.signal.removeEventListener('abort', onSceneAbort))
    }
    const swapToRegionPreload = (p: RegionPreload, terrain: LocalTerrainHandle) => {
      const previous = activeTerrain
      p.swapped = true
      regionPreload = null
      camera.position.x -= p.center.x
      camera.position.z -= p.center.z
      origin = p.site
      resetSiteLight()
      setHaloProgress(null)
      localHaloStarted = false
      cancelHalo()
      localHaloField = null
      localHaloPass.setField(null)
      sceneGroundElevM = terrain.baseElevationM
      {
        const nextTravel = { ...origin, elevation: sceneGroundElevM }
        liveSiteRef.current = nextTravel
        setTravelSite(nextTravel)
      }
      setTerrainReady(false)
      // Mount before releasing the outgoing region so shared programs survive.
      mountTerrain(terrain)
      if (previous && previous !== terrain) {
        // Hidden at once; freed a few frames later, off the upload-heavy swap frame.
        previous.mesh.removeFromParent()
        previous.farMesh?.removeFromParent()
        window.setTimeout(() => previous.dispose(), 400)
      }
      refreshSiteLight()
      p.release()
    }

    // A small nudge after a map drop must not immediately replace the region.
    let exploringLoadedTerrain = false
    const updateWalkingRegion = () => {
      const { x, z } = camera.position
      if (preparing || !activeTerrain?.ready) return
      const dist = Math.hypot(x, z)
      if (exploringLoadedTerrain) {
        if (dist >= REGION_FORCE_RELOAD_M) return reloadRegionHere(eyeGroundElevMsl)
        if (dist >= REGION_PRELOAD_START_M) return
        exploringLoadedTerrain = false
      }
      if (regionPreloadEnabled) {
        if (dist < REGION_PRELOAD_START_M - 300) {
          dropRegionPreload()
          return
        }
        if (dist >= REGION_PRELOAD_START_M) {
          const aimX = (x * TRAVEL_RELOAD_RADIUS_M) / dist
          const aimZ = (z * TRAVEL_RELOAD_RADIUS_M) / dist
          const aimed = regionPreload
          if (aimed && Math.hypot(aimed.center.x - aimX, aimed.center.z - aimZ) > REGION_PRELOAD_REAIM_M) {
            dropRegionPreload()
          }
          if (!regionPreload && performance.now() - regionPreloadFailedAt > 10_000) {
            startRegionPreload(aimX, aimZ)
          }
        }
        const p = regionPreload
        if (
          p?.terrain &&
          dist >= TRAVEL_RELOAD_RADIUS_M &&
          (p.warm || dist >= REGION_PRELOAD_LATE_M) &&
          Math.hypot(x - p.center.x, z - p.center.z) < REGION_PRELOAD_REAIM_M + 200
        ) {
          swapToRegionPreload(p, p.terrain)
          return
        }
        if (dist < REGION_FORCE_RELOAD_M) return
        dropRegionPreload()
      } else if (dist < TRAVEL_RELOAD_RADIUS_M) {
        return
      }
      reloadRegionHere(eyeGroundElevMsl)
    }

    /** Classic region reload centered on the eye, behind the loader. */
    const reloadRegionHere = (elevation: number) => {
      if (!activeTerrain && !terrainBuild) return
      exploringLoadedTerrain = false
      const { x, z } = camera.position
      const nextSite = siteAt(x, z)
      // Free the outgoing region before building the next one: two DEM scenes
      // at once is what exhausts phone GPUs.
      adaptTerrain = null
      groundYAt = null
      groundElevMslAt = null
      landscapeMats = []
      landscapeMat = null
      if (building && building !== activeTerrain) building.dispose()
      building = null
      clearFocus()
      activeTerrain?.dispose()
      activeTerrain = null
      terrainNearObj = null
      terrainFarObj = null
      camera.position.x = 0
      camera.position.z = 0
      origin = nextSite
      resetSiteLight()
      setHaloProgress(null)
      localHaloStarted = false
      cancelHalo()
      localHaloField = null
      localHaloPass.setField(null)
      const settle = (terrain: LocalTerrainHandle) => {
        sceneGroundElevM = terrain.baseElevationM
        const nextTravel = { ...origin, elevation: sceneGroundElevM }
        liveSiteRef.current = nextTravel
        setTravelSite(nextTravel)
        mountTerrain(terrain)
        refreshSiteLight()
      }
      if (flatTerrain) {
        settle(createFlatLocalTerrainMesh({ centerElevationM: elevation }))
        return
      }
      const build = startTerrainBuild()
      preparing = true
      terrainUnlockedRef.current = false
      setTerrainUnlocked(false)
      setTerrainReady(false)
      onTerrainReadyChangeRef.current?.(false)
      setReloadingRegion(true)
      setLoaderVisible(true)
      setTerrainDemFromCache(false)
      setTerrainPhase('dem')
      setTerrainProgress(0)
      netBytesBaseRef.current = getNetworkBytesTotal()
      setNetBytes(0)
      // Let the loading screen paint before allocating the next mesh.
      const afterPaint = new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
      void afterPaint.then(() => {
        build.signal.throwIfAborted()
        return createLocalTerrainMesh({
          ...nextSite,
          centerElevationM: elevation,
          radiusM: NEAR_TERRAIN_RADIUS_M,
          quality: terrainQuality,
          mobileTerrain,
          signal: build.signal,
          onProgress: ({ phase, progress, cacheHitRatio }) => {
            if (disposed || !build.current()) return
            setTerrainPhase(phase)
            setTerrainProgress(progress)
            if (cacheHitRatio != null && cacheHitRatio >= 0.7) {
              setTerrainDemFromCache(true)
            }
          },
          onPreview: terrain => {
            if (disposed || !build.current()) {
              terrain.dispose()
              return
            }
            building = terrain
            settle(terrain)
            previewCachedTarget(terrain)
            wakeRenderLoopRef.current()
          },
          onUpgrade: terrain => {
            if (build.current()) mountTerrain(terrain)
          },
        })
      }).then(terrain => {
        if (disposed || !build.current()) {
          terrain.dispose()
          return
        }
        if (terrain === building) mountTerrain(terrain)
        else settle(terrain)
      }).catch((error: unknown) => {
        if (disposed || !build.current()) return
        console.error('[terrain:walking]', error)
        setSceneFailure('loadFailed')
      }).finally(() => {
        const current = build.current()
        build.finish()
        if (!current) return
        preparing = false
        building = null
        if (!disposed) {
          setReloadingRegion(false)
          wakeRenderLoopRef.current()
        }
      })
    }

    const placeEye = (x: number, z: number) => {
      camera.position.x = x
      camera.position.z = z
      snapEyeToGround()
      syncEyeUniform()
      applyCamera()
    }

    let horizonCache: { key: string; profile: Promise<Float32Array | null> } | null = null
    const horizonProfile = (): Promise<Float32Array | null> => {
      const sample = groundElevMslAt
      if (disposed || !sample || !activeTerrain?.ready || flatTerrain) {
        return Promise.resolve(null)
      }
      const east = camera.position.x
      const north = -camera.position.z
      const eyeMsl = eyeGroundElevMsl + eyeHeightRef.current
      const key = [
        origin.lat.toFixed(5),
        origin.lon.toFixed(5),
        Math.round(east / 25),
        Math.round(north / 25),
        Math.round(eyeMsl),
      ].join('|')
      if (horizonCache?.key === key) return horizonCache.profile
      const profile = computeHorizonProfile({
        sampleElevationMsl: (e, n) => sample(e, n),
        eyeEast: east,
        eyeNorth: north,
        eyeElevationMsl: eyeMsl,
        isCancelled: () => disposed || groundElevMslAt !== sample,
      })
      horizonCache = { key, profile }
      return profile
    }

    let stripHorizon: Float32Array | null = null
    let stripHorizonRequest: Promise<Float32Array | null> | null = null
    const syncStripLook = (view: PanoStripView) => {
      if (reviewView.current) return
      setStripFrameView(view)
      const nextPitch = sphereHeight(projections.indexOf(view.projection), view.centerTan) * 180 / Math.PI
      if (yaw !== view.centerAzDeg || pitch !== nextPitch || roll !== 0) {
        yaw = view.centerAzDeg
        pitch = nextPitch
        roll = 0
        lookRef.current = { yaw, pitch, roll }
        setYawDeg(yaw)
        setPitchDeg(pitch)
        applyCamera()
      }
      scheduleViewPublish()
    }
    let publishTimer = 0
    let lastPublishAt = 0
    let lastPublishKey = ''
    const canMoveTripod = () => !disposed && (!!activeTerrain || !!terrainBuild)
    const publishViewNow = () => {
      publishTimer = 0
      if (disposed || !activeRef.current) return
      lastPublishAt = performance.now()
      const site = siteAt(camera.position.x, camera.position.z)
      const projectionNow = getStageProjection()
      const aspect = bufferWidth / bufferHeight
      const strip = stripWantedRef.current ? stripSessionRef.current?.view : null
      const w = bufferWidth, h = bufferHeight
      const snap: ImmersiveViewSnapshot = {
        lat: site.lat,
        lon: site.lon,
        groundElevM: eyeGroundElevMsl,
        aurora: auroraRef.current.settings,
        water: waterRef.current,
        eyeHeightM: eyeHeightRef.current,
        nakedEye: skyTogglesRef.current.nakedEye,
        panoMode: panoModeRef.current,
        stripRequested: stripRequestedRef.current,
        cylindrical: Boolean(strip),
        yawDeg: yaw,
        pitchDeg: pitch,
        stripProjection: panoModeRef.current ? cropRef.current.projection : undefined,
        stageVfovDeg: strip ? (isOblique(strip.projection)
          ? 2 * sphereHeight(projections.indexOf(strip.projection) - 6, h * Math.PI / (360 * strip.pxPerDeg)) * 180 / Math.PI
          : skyAt(strip,w,h,w/2,0).alt - skyAt(strip,w,h,w/2,h).alt) : stageFov,
        hfovDeg: strip ? Math.min(360, 2 * (skyAt({ ...strip, centerTan: 0 },w,h,w,h/2).az - strip.centerAzDeg)) : horizontalFovDeg(stageFov, aspect, projectionNow),
        projection: projectionNow,
        focalMm: focalMmRef.current,
        regionLat: origin.lat,
        regionLon: origin.lon,
        nearRadiusM: NEAR_TERRAIN_RADIUS_M,
        targetDetail: focus?.state === 'ready' ? focus.detail : undefined,
        teleportPending: preparing,
        canMoveTripod: canMoveTripod(),
        siteLight: bortleSite === origin ? siteLight : null,
      }
      const key = [
        snap.lat.toFixed(6),
        snap.lon.toFixed(6),
        snap.groundElevM.toFixed(0),
        snap.eyeHeightM.toFixed(2),
        encodeAurora(auroraRef.current.settings),
        encodeWater(waterRef.current),
        snap.nakedEye,
        snap.yawDeg.toFixed(1),
        snap.pitchDeg.toFixed(1),
        snap.stageVfovDeg.toFixed(1),
        snap.hfovDeg.toFixed(1),
        snap.stripProjection,
        snap.panoMode,
        snap.stripRequested,
        snap.cylindrical,
        snap.projection,
        snap.focalMm,
        snap.regionLat,
        snap.regionLon,
        snap.targetDetail?.lat,
        snap.targetDetail?.lon,
        snap.teleportPending,
        snap.canMoveTripod,
        snap.siteLight ? `${snap.siteLight.lat},${snap.siteLight.lon},${snap.siteLight.sample.bortle}` : '',
        activeTerrain?.ready,
      ].join('|')
      if (key === lastPublishKey) return
      lastPublishKey = key
      liveSiteRef.current = {
        lat: snap.lat,
        lon: snap.lon,
        elevation: snap.groundElevM,
      }
      publishImmersiveView(snap)
    }
    /** At most 10 Hz, always off the frame (a timer never wakes the renderer). */
    const scheduleViewPublish = () => {
      if (publishTimer || disposed) return
      const wait = Math.max(0, 100 - (performance.now() - lastPublishAt))
      publishTimer = window.setTimeout(publishViewNow, wait)
    }
    publishViewRef.current = () => {
      lastPublishKey = ''
      scheduleViewPublish()
    }
    /**
     * Map-dock place (right-click / long-press). Near: walk the eye.
     * Far: jump the dock tripod immediately and reload behind the immersive
     * loader. Silent region preload stays for walking only — a user click
     * must not look idle for several seconds with only a map pill.
     *
     * Never gated on `.ready`: requiring full refine made "Go there" no-op
     * (dialog closed, pin stuck) until far rings finished. A drop while a
     * build is still running walks inside its preview when one is up, and
     * otherwise restarts the build at the new spot.
     */
    const teleportTo = (lat: number, lon: number, options?: { loadedOnly?: boolean }): TeleportOutcome => {
      if (!canMoveTripod()) return 'ignored'
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'ignored'
      const dLon = ((((lon - origin.lon) % 360) + 540) % 360) - 180
      const x = dLon * 111320 * Math.cos((origin.lat * Math.PI) / 180)
      const z = -(Math.max(-85, Math.min(85, lat)) - origin.lat) * 111320
      const reusable = activeTerrain && canReuseTripodTerrain(activeTerrain, x, -z)
      if (options?.loadedOnly && !reusable) return 'ignored'
      // A drop has no onward heading. Cancel speculative walking work and
      // retain the mounted rings, target, textures and analyses when possible.
      dropRegionPreload()
      if (reusable) {
        exploringLoadedTerrain = Math.hypot(x, z) >= REGION_PRELOAD_START_M
        placeEye(x, z)
        const site = siteAt(camera.position.x, camera.position.z)
        const nextTravel = {
          lat: site.lat,
          lon: site.lon,
          elevation: eyeGroundElevMsl,
        }
        liveSiteRef.current = nextTravel
        setTravelSite(nextTravel)
        lastPublishKey = ''
        publishViewNow()
        return 'moved'
      }
      const elevation = groundElevMslAt?.(x, -z) ?? eyeGroundElevMsl
      camera.position.x = x
      camera.position.z = z
      // Optimistic site so the dock tripod + observers move before DEM settle.
      const nextTravel = { lat, lon, elevation }
      liveSiteRef.current = nextTravel
      setTravelSite(nextTravel)
      reloadRegionHere(elevation)
      // Publish now (not throttled): map pin must jump on the same click.
      lastPublishKey = ''
      publishViewNow()
      return 'loading'
    }
    registerImmersiveCommands({
      alignmentSite: getAlignmentSite,
      setSpotGuide: guide => {
        if (disposed) return
        spotGuide = guide
        invalidate(0)
      },
      spotTerrain: () => disposed || preparing || !activeTerrain?.ready
        ? undefined : activeTerrain.cachedElevationMslAt,
      landscapeAim: (point, preview) => {
        if (disposed || preparing || !activeTerrain?.ready || !groundYAt) return
        return landscapeDirection(origin, point, camera.position, groundYAt,
          FAR_TERRAIN_RADIUS_M, preview, eyeHeightRef.current)
      },
      setYaw: (nextYaw) => {
        if (timelapsePreviewLookLockedRef.current) return
        unlockLandscape()
        unlockTargetFollowRef.current()
        apiRef.current?.setLook(nextYaw, pitch, roll)
      },
      teleportTo,
      horizonProfile,
      zoomStageByFactor: (factor) => {
        if (timelapsePreviewLookLockedRef.current) return
        if (!Number.isFinite(factor) || factor <= 0) return
        const strip = stripWantedRef.current && stripSessionRef.current
        if (strip) {
          strip.zoomAt(1 / factor, host.clientWidth / 2, host.clientHeight / 2, host.clientWidth, host.clientHeight)
          invalidate()
          return
        }
        stageFov = applyStageProjection(camera, stageFov * factor)
        stageVfovLiveRef.current = stageFov
        setStageVfovDeg(stageFov)
        invalidate()
      },
    })

    if (flatTerrain) {
      clearParkedLocalTerrain()
      const flat = createFlatLocalTerrainMesh({
        centerElevationM: sceneGroundElevM,
      })
      setTerrainDemFromCache(false)
      setTerrainPhase('ready')
      setTerrainProgress(1)
      setTerrainReady(true)
      onTerrainReadyChangeRef.current?.(true)
      terrainUnlockedRef.current = true
      setTerrainUnlocked(true)
      setLoaderVisible(false)
      setTerrainLabel({ key: 'immersive.terrain.label.flat' })
      mountTerrain(flat)
    } else {
      const parked = takeParkedLocalTerrain(
        origin.lat,
        origin.lon,
        sceneGroundElevM,
        terrainQuality,
      )
      if (parked) {
        reviveLocalTerrainTextures(parked)
        setTerrainDemFromCache(true)
        setTerrainPhase('ready')
        setTerrainProgress(1)
        setTerrainReady(true)
        onTerrainReadyChangeRef.current?.(true)
        terrainUnlockedRef.current = true
        setTerrainUnlocked(true)
        setLoaderVisible(false)
        mountTerrain(parked)
      } else {
        clearParkedLocalTerrain()
        setTerrainLabel({ key: 'immersive.terrain.label.loading' })
        setTerrainPhase('dem')
        setTerrainDemFromCache(false)
        setTerrainProgress(0)
        setTerrainReady(false)
        onTerrainReadyChangeRef.current?.(false)
        terrainUnlockedRef.current = false
        setTerrainUnlocked(false)
        setLoaderVisible(true)
        // Restart the loader Mo counter for this quality rebuild.
        netBytesBaseRef.current = getNetworkBytesTotal()
        setNetBytes(0)
        const build = startTerrainBuild()
        void createLocalTerrainMesh({
          lat: origin.lat,
          lon: origin.lon,
          centerElevationM: sceneGroundElevM,
          radiusM: NEAR_TERRAIN_RADIUS_M,
          quality: terrainQuality,
          mobileTerrain,
          signal: build.signal,
          onPreview: (terrain) => {
            if (build.current()) mountTerrain(terrain)
            else terrain.dispose()
          },
          onUpgrade: (terrain) => {
            if (build.current()) mountTerrain(terrain)
          },
          onProgress: ({ phase, progress, cacheHitRatio }) => {
            if (disposed || !build.current()) return
            setTerrainPhase(phase)
            setTerrainProgress(progress)
            if (cacheHitRatio != null && cacheHitRatio >= 0.7) {
              setTerrainDemFromCache(true)
            }
            if (phase === 'ready') {
              setTerrainReady(true)
              onTerrainReadyChangeRef.current?.(true)
              window.setTimeout(() => {
                if (!disposed && !preparing && terrainUnlockedRef.current && activeTerrain?.ready) setLoaderVisible(false)
              }, 650)
            }
          },
        })
          .then((terrain) => {
            if (!build.current()) {
              terrain.dispose()
              return
            }
            if (disposed) {
              releaseTerrain(terrain)
              return
            }
            mountTerrain(terrain)
          })
          .catch((err: unknown) => {
            if (!disposed && build.current()) {
              console.error('[terrain]', err)
              setSceneFailure('loadFailed')
              terrainUnlockedRef.current = false
              setTerrainUnlocked(false)
              setTerrainReady(false)
              onTerrainReadyChangeRef.current?.(false)
              setLoaderVisible(false)
            }
          })
          .finally(build.finish)
      }
    }

    // Resizing clears WebGL even with preserveDrawingBuffer. Commit changes
    // only in a frame that will draw, after any GPU fence wait.
    let requestedRatio = startRatio
    let bufferWidth = 0
    let bufferHeight = 0
    let bufferPending = false
    let portraitZoom: { portrait: number; landscape: number } | null = null
    const resize = () => {
      if (reviewLock.current) return
      const w = host.clientWidth || 1
      const h = host.clientHeight || 1
      if (w === bufferWidth && h === bufferHeight) return
      // On a phone rotation, avoid wrapping the edges behind the observer.
      // Change only the finder zoom, never the lens, photo or manual pinch range.
      if (touchRenderer && bufferHeight && !stripWantedRef.current &&
          !timelapsePreviewLookLockedRef.current && getStageProjection() === 'stereographic') {
        if (bufferWidth <= bufferHeight && w > h) {
          const landscape = 720 / Math.PI * Math.atan(h / w)
          portraitZoom = stageFov > landscape ? { portrait: stageFov, landscape } : null
          if (portraitZoom) stageFov = landscape
        } else if (w <= h && portraitZoom) {
          if (stageFov === portraitZoom.landscape) stageFov = portraitZoom.portrait
          portraitZoom = null
        }
        stageVfovLiveRef.current = stageFov
        setStageVfovDeg(stageFov)
      }
      bufferWidth = w
      bufferHeight = h
      bufferPending = true
      camera.aspect = w / h
      applyStageProjection(camera, stageFov)
      setSize({ w, h })
      invalidate()
    }
    const requestRatio = (ratio: number) => {
      requestedRatio = ratio
      bufferPending = true
      invalidate(0)
    }
    // Keep the learned resolution through pointer gestures.
    const applyBufferSize = () => {
      if (!bufferPending) return
      renderer.setDrawingBufferSize(bufferWidth, bufferHeight, requestedRatio)
      bufferPending = false
    }

    const pointerDist = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ) => Math.hypot(a.x - b.x, a.y - b.y)

    let pinchStripView: PanoStripView | null = null
    let stripPresentOnly = false
    const beginPinchFromPoints = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ): void => {
      lookPointerId = null
      pinchStartDist = pointerDist(a, b)
      pinchStripView = stripSessionRef.current ? { ...stripSessionRef.current.view } : null
      pinchStartFov = stageFov
    }

    const applyPinchFromPoints = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ): void => {
      if (pinchStartDist <= 0) return
      const dist = pointerDist(a, b)
      if (dist <= 1) return
      const strip = stripSessionRef.current
      if (stripWantedRef.current && strip && pinchStripView) {
        const rect = host.getBoundingClientRect()
        strip.zoomFrom(
          pinchStripView,
          dist / pinchStartDist,
          (a.x + b.x) / 2 - rect.left,
          (a.y + b.y) / 2 - rect.top,
          rect.width,
          rect.height,
        )
        stripPresentOnly = !strip.building
        invalidate()
        return
      }
      // Spread → zoom in (narrower FOV).
      const ratio = pinchStartDist / dist
      stageFov = applyStageProjection(camera, pinchStartFov * ratio)
      stageVfovLiveRef.current = stageFov
      setStageVfovDeg(stageFov)
      motion?.mark()
      invalidate(motion ? 48 : RENDER_SETTLE_MS)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 2) return
      if (timelapsePreviewLookLockedRef.current) return
      activePointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      })
      // Capturing a touch pointer often swallows the 2nd finger on iOS/Android
      // and kills pinch — mouse still needs capture for drag-off-canvas.
      if (event.pointerType !== 'touch') {
        try {
          host.setPointerCapture(event.pointerId)
        } catch {
          // ignore
        }
      }
      if (activePointers.size === 2) {
        // Touch pinch is owned by TouchEvents (below) — pointer multi-touch
        // on mobile often never arrives; on desktop trackpads it's rare.
        lookPointerId = null
        if (event.pointerType !== 'touch') {
          const pts = [...activePointers.values()]
          beginPinchFromPoints(pts[0]!, pts[1]!)
        }
        return
      }
      if (activePointers.size === 1) {
        lookPointerId = event.pointerId
        lastX = event.clientX
        lastY = event.clientY
      }
    }
    let lastHaloProbeMs = 0
    const updateLocalHaloProbe = (event: PointerEvent) => {
      if (!localHaloRef.current.viirsGround) return
      const now = performance.now()
      if (now - lastHaloProbeMs < 100) return
      lastHaloProbeMs = now
      const rect = renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const u = (event.clientX - rect.left) / rect.width
      const v = 1 - (event.clientY - rect.top) / rect.height
      setLocalHaloProbe(localHaloProbeRef.current?.(u, v) ?? null)
    }
    const onPointerLeave = () => setLocalHaloProbe(null)
    let dragLookPending = false
    const onPointerMove = (event: PointerEvent) => {
      if (!activePointers.has(event.pointerId)) {
        if (lookPointerId == null) updateLocalHaloProbe(event)
        return
      }
      activePointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      })
      if (timelapsePreviewLookLockedRef.current) return

      if (activePointers.size >= 2) {
        if (event.pointerType !== 'touch' && pinchStartDist > 0) {
          const pts = [...activePointers.values()]
          applyPinchFromPoints(pts[0]!, pts[1]!)
        }
        return
      }

      if (lookPointerId !== event.pointerId) return
      if (followingEnd.current) return
      const dx = event.clientX - lastX
      const dy = event.clientY - lastY
      if (dx || dy) unlockLandscape()
      lastX = event.clientX
      lastY = event.clientY
      const strip = stripSessionRef.current
      if (stripWantedRef.current && strip && (dx !== 0 || dy !== 0)) {
        const rect = host.getBoundingClientRect()
        strip.pan(dx, dy, rect.width, rect.height)
        stripPresentOnly = !strip.building
        invalidate()
        return
      }
      // Grab-the-world: drag right → look left. Gain scales with stage FOV
      // so telephoto zoom does not fling the view across the frame.
      const lookGain = lookDegPerPixel(stageFov)
      yaw = (yaw - dx * lookGain + 360) % 360
      pitch = Math.max(
        LOOK_PITCH_MIN,
        Math.min(LOOK_PITCH_MAX, pitch + dy * lookGain),
      )
      roll = 0
      lookRef.current = { yaw, pitch, roll }
      if (dx !== 0 || dy !== 0) {
        dragLookPending = true
        motion?.mark()
        invalidate(motion ? 48 : RENDER_SETTLE_MS)
      }
      // Manual look breaks target follow (timeline lock).
      if (dx !== 0 || dy !== 0) unlockTargetFollowRef.current()
    }
    const onPointerUp = (event: PointerEvent) => {
      invalidate(motion ? 48 : RENDER_SETTLE_MS)
      activePointers.delete(event.pointerId)
      if (lookPointerId === event.pointerId) lookPointerId = null
      if (activePointers.size < 2) {
        pinchStartDist = 0
        // Resume look on the remaining finger without a jump.
        if (activePointers.size === 1) {
          const [id, pt] = [...activePointers.entries()][0]!
          lookPointerId = id
          lastX = pt.x
          lastY = pt.y
          pinchStartFov = stageFov
        }
      }
      try {
        host.releasePointerCapture(event.pointerId)
      } catch {
        // ignore
      }
    }

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const strip = stripSessionRef.current
      if (stripWantedRef.current && strip) {
        const rect = host.getBoundingClientRect()
        const factor = event.deltaY > 0 ? 1 / 1.12 : 1.12
        strip.zoomAt(
          factor,
          event.clientX - rect.left,
          event.clientY - rect.top,
          rect.width,
          rect.height,
        )
        stripPresentOnly = !strip.building
        invalidate()
        return
      }
      const factor = event.deltaY > 0 ? 1.12 : 0.9
      motion?.mark()
      stageFov = applyStageProjection(camera, stageFov * factor)
      stageVfovLiveRef.current = stageFov
      setStageVfovDeg(stageFov)
      invalidate()
    }

    /**
     * Native touch pinch — more reliable than PointerEvents multi-touch on
     * mobile Safari / Chrome Android (capture + 2nd finger often never arrives).
     *
     * Only fingers that *started* on the canvas host count. `event.touches` is
     * document-wide, so a held move-pad arrow + a look finger on the stage
     * used to look like a 2-finger pinch and zoom instead of steering.
     */
    const hostTouchIds = new Set<number>()
    const hostPinchPoints = (
      touches: TouchList,
    ): Array<{ x: number; y: number }> => {
      const pts: Array<{ x: number; y: number }> = []
      for (let i = 0; i < touches.length; i++) {
        const touch = touches.item(i)!
        if (!hostTouchIds.has(touch.identifier)) continue
        pts.push({ x: touch.clientX, y: touch.clientY })
      }
      return pts
    }
    const onTouchStart = (event: TouchEvent) => {
      if (timelapsePreviewLookLockedRef.current) return
      for (let i = 0; i < event.changedTouches.length; i++) {
        const touch = event.changedTouches.item(i)!
        const target = touch.target
        if (target instanceof Node && host.contains(target)) {
          hostTouchIds.add(touch.identifier)
        }
      }
      if (hostTouchIds.size < 2) return
      const pts = hostPinchPoints(event.touches)
      if (pts.length < 2) return
      event.preventDefault()
      beginPinchFromPoints(pts[0]!, pts[1]!)
    }
    const onTouchMove = (event: TouchEvent) => {
      if (timelapsePreviewLookLockedRef.current) return
      if (hostTouchIds.size < 2 || pinchStartDist <= 0) return
      const pts = hostPinchPoints(event.touches)
      if (pts.length < 2) return
      event.preventDefault()
      applyPinchFromPoints(pts[0]!, pts[1]!)
    }
    const onTouchEnd = (event: TouchEvent) => {
      for (let i = 0; i < event.changedTouches.length; i++) {
        hostTouchIds.delete(event.changedTouches.item(i)!.identifier)
      }
      if (hostTouchIds.size < 2) {
        pinchStartDist = 0
      }
    }

    let railOrigin: THREE.Vector3 | null = null
    apiRef.current = {
      cameraY: () => camera.position.y,
      cameraXZ: () => ({ x: camera.position.x, z: camera.position.z }),
      railGround: (east, north) => {
        const eye = railOrigin ?? camera.position
        return (groundYAt?.(eye.x + east, -eye.z + north) ?? 0) - eye.y
      },
      setRail: (east, north, up) => {
        if (!railOrigin && !east && !north && !up) return
        railOrigin ??= camera.position.clone()
        camera.position.copy(railOrigin)
        camera.position.x += east
        camera.position.z -= north
        camera.position.y += up
        if (!east && !north && !up) railOrigin = null
        syncEyeUniform()
        invalidate()
      },
      syncTarget,
      alignmentSite: async (tolerance, signal) => {
        const d = landscape.direction()
        const sample = groundYAt
        if (!d || !sample || preparing || !activeTerrain?.ready) return null
        const eye = camera.position.clone()
        const detailed = focus?.state === 'ready'
        const foreground = sampleAlignmentHorizon(sample, eye, d.az, d.meters, d.meters, detailed)
        const foregroundBlocked = foreground > d.alt + 0.01
        const front = foregroundBlocked && pickLandscape(eye, d.dir.clone().normalize(), sample, d.dir.length(), d)
        const horizons: number[] = []
        const steps = 2 * Math.ceil(tolerance / 0.05)
        let lastYield = performance.now()
        for (let i = 0; i <= steps; i++) {
          if (performance.now() - lastYield > 6) {
            await new Promise(resolve => setTimeout(resolve, 0))
            lastYield = performance.now()
          }
          if (signal.aborted || disposed || groundYAt !== sample || !eye.equals(camera.position)) return null
          const az = d.az + (2 * i / steps - 1) * tolerance
          const crossesTarget = detailed && Math.abs(Math.sin((az - d.az) * Math.PI / 180) * d.meters) < 1000
          horizons.push(sampleAlignmentHorizon(sample, eye, az, d.meters, FAR_TERRAIN_RADIUS_M, crossesTarget))
        }
        return {
          ...siteAt(eye.x, eye.z), elevationM: eyeGroundElevMsl + eyeHeightRef.current,
          az: d.az, alt: d.alt, meters: d.meters, horizons,
          foregroundBlocked,
          visibleSurface: front && coversTarget(d, { east: front.x, north: -front.z })
            ? siteAt(front.x, front.z) : undefined,
        }
      },
      setLook: (nextYaw, nextPitch, nextRoll = 0) => {
        if (yaw !== nextYaw || pitch !== nextPitch || roll !== nextRoll) motion?.mark()
        yaw = ((nextYaw % 360) + 360) % 360
        pitch = Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, nextPitch))
        if (stripWantedRef.current) stripSessionRef.current?.setLook(yaw, pitch, host.clientHeight)
        roll = Number.isFinite(nextRoll) ? nextRoll : 0
        lookRef.current = { yaw, pitch, roll }
        setYawDeg(yaw)
        setPitchDeg(pitch)
        applyCamera()
      },
      setSkyUtc: utc => {
        requestedSkyUtc = utc
        if (stripWantedRef.current && stripSessionRef.current && utc !== latestSkyUtc) invalidate()
        else applySky(utc)
      },
      setStageFov: (vfovDeg) => {
        // Persist the framed stage FOV (per-projection cap), not the raw slider.
        const previousFov = stageFov
        stageFov = applyStageProjection(camera, vfovDeg)
        stageVfovLiveRef.current = stageFov
        setStageVfovDeg(stageFov)
        if (stageFov !== previousFov) motion?.mark()
        invalidate()
      },
      setEyeHeight: (meters) => {
        const h = clampEyeHeightM(meters)
        snapEyeToGround(h)
        syncEyeUniform()
        applyCamera()
      },
    }
    const QA_SAMPLE_CAP = 20_000
    const qaSamples: QaPerfSamples = { renderAt: [], cpuMs: [], gpuMs: [] }
    let qaRenders = 0
    let qaFenceSkips = 0
    let qaKeepAwake = ''
    let qaGpuTiming = false
    let qaAdaptOff = false
    let qaTimerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null
    const qaPendingQueries: WebGLQuery[] = []
    const qaPollGpuQueries = () => {
      while (qaPendingQueries.length > 0) {
        const q = qaPendingQueries[0]!
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break
        qaPendingQueries.shift()
        const disjoint = qaTimerExt
          ? gl.getParameter(qaTimerExt.GPU_DISJOINT_EXT)
          : true
        if (!disjoint && qaSamples.gpuMs.length < QA_SAMPLE_CAP) {
          qaSamples.gpuMs.push(Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) / 1e6)
        }
        gl.deleteQuery(q)
      }
    }
    if (QA_HOOKS_ENABLED) {
      qaPerfRef.current = {
        snapshot: () => ({
          renders: qaRenders,
          airglowTimeSec: sky.material.uniforms.uAirglowTime.value,
          fenceSkips: qaFenceSkips,
          keepAwake: qaKeepAwake,
          regionPreload: regionPreload
            ? regionPreload.warm ? 'warm' : regionPreload.held ? 'held' : 'building'
            : '',
          stats: { ...renderDiagLiveRef.current.stats },
          memory: {
            geometries: renderer.info.memory.geometries,
            textures: renderer.info.memory.textures,
            programs: renderer.info.programs?.length ?? 0,
          },
          pixelRatio: renderer.getPixelRatio(),
          drawingBuffer: {
            width: gl.drawingBufferWidth,
            height: gl.drawingBufferHeight,
          },
          eye: {
            east: camera.position.x,
            north: -camera.position.z,
            y: camera.position.y,
          },
          origin: { ...origin },
          ui: { ...qaUiRef.current },
        }),
        drainSamples: () => {
          const out = {
            renderAt: qaSamples.renderAt.splice(0),
            cpuMs: qaSamples.cpuMs.splice(0),
            gpuMs: qaSamples.gpuMs.splice(0),
          }
          return out
        },
        setGpuTiming: (on) => {
          if (on && !qaTimerExt) {
            qaTimerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2') as
              | { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
              | null
          }
          qaGpuTiming = on && !!qaTimerExt
          return qaGpuTiming
        },
        setDiag: (patch) => {
          Object.assign(renderDiagLiveRef.current.settings, patch)
          invalidate()
        },
        setAdaptTerrain: (on) => {
          qaAdaptOff = !on
          invalidate()
        },
        setPixelRatio: (ratio) => {
          qaPixelRatioPinned = true
          requestRatio(ratio)
        },
        teleport: (east, north) => {
          camera.position.x = east
          camera.position.z = -north
          snapEyeToGround()
          syncEyeUniform()
          applyCamera()
        },
        setMoveStepMult: (mult) => setMoveStepMult(mult),
        gpuInfo: () => {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info')
          return {
            vendor: String(gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
            renderer: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
          }
        },
        sceneInventory: () => {
          const out: Record<string, { meshes: number; points: number; lines: number; triangles: number }> = {}
          for (const top of scene.children) {
            if (!top.visible) continue
            const label =
              top === terrainNearObj
                ? 'terrainNear'
                : top === terrainFarObj
                  ? 'terrainFar'
                  : top.name || top.type
            const row = (out[label] ??= { meshes: 0, points: 0, lines: 0, triangles: 0 })
            top.traverseVisible((obj) => {
              const drawable = obj as THREE.Mesh
              if (!drawable.geometry) return
              if ((obj as THREE.Points).isPoints) row.points += 1
              else if ((obj as THREE.Line).isLine) row.lines += 1
              else if (drawable.isMesh) {
                row.meshes += 1
                const g = drawable.geometry
                const n = g.index ? g.index.count : (g.attributes.position?.count ?? 0)
                row.triangles += Math.floor(n / 3)
              }
            })
          }
          return out
        },
        estimateGpuBytes: () => {
          const geos = new Set<THREE.BufferGeometry>()
          const texs = new Set<THREE.Texture>()
          const collectTex = (value: unknown) => {
            if (value && (value as THREE.Texture).isTexture) texs.add(value as THREE.Texture)
          }
          scene.traverse((obj) => {
            const drawable = obj as THREE.Mesh
            if (drawable.geometry) geos.add(drawable.geometry)
            const mats = drawable.material
              ? Array.isArray(drawable.material) ? drawable.material : [drawable.material]
              : []
            for (const mat of mats) {
              for (const v of Object.values(mat)) collectTex(v)
              const uniforms = (mat as THREE.ShaderMaterial).uniforms
              if (uniforms) for (const u of Object.values(uniforms)) collectTex(u?.value)
            }
          })
          const attrs = new Set<THREE.BufferAttribute>()
          for (const g of geos) {
            for (const attr of Object.values(g.attributes)) attrs.add(attr as THREE.BufferAttribute)
            if (g.index) attrs.add(g.index)
          }
          let geometryBytes = 0
          for (const a of attrs) geometryBytes += a.array?.byteLength ?? 0
          let textureBytes = 0
          for (const tex of texs) {
            const img = tex.image as { width?: number; height?: number; data?: ArrayBufferView } | undefined
            const w = img?.width ?? 0
            const h = img?.height ?? 0
            const base = img?.data?.byteLength ?? w * h * 4
            textureBytes += tex.generateMipmaps ? base * 4 / 3 : base
          }
          return { geometryBytes, textureBytes, geometries: geos.size, textures: texs.size }
        },
      }
    }
    if (import.meta.env.DEV) {
      ;(
        window as unknown as {
          __astroSetLook?: (yaw: number, pitch: number) => void
          __astroSetStageFov?: (vfovDeg: number) => void
          __astroTerrainDebug?: () => unknown
        }
      ).__astroSetLook = (y, p) => apiRef.current?.setLook(y, p)
      ;(
        window as unknown as {
          __astroSetStageFov?: (vfovDeg: number) => void
        }
      ).__astroSetStageFov = (vfovDeg) => {
        apiRef.current?.setStageFov(vfovDeg)
      }
      ;(
        window as unknown as {
          __astroTerrainDebug?: () => unknown
        }
      ).__astroTerrainDebug = () =>
        landscapeMats.map((m) => {
          const map = 'map' in m ? (m.map as THREE.Texture | null) : null
          const img = map?.image as
            | { width?: number; height?: number }
            | undefined
          return {
            sea: !!m.userData.isSea,
            ortho: !!m.userData.isOrthoTerrain,
            mapW: img?.width ?? null,
            mapH: img?.height ?? null,
            flipY: map?.flipY ?? null,
            nearW: m.userData.atlasWeights?.near?.value ?? null,
            ultraW: m.userData.atlasWeights?.ultra?.value ?? null,
            stel: !!m.userData.stelProjector,
            band: m.userData.radiusBand ?? null,
            color: 'color' in m ? m.color.getHexString() : null,
          }
        })
      Object.assign(window, {
        __astroTravelDebug: () => ({
          ...origin, east: camera.position.x, north: -camera.position.z,
          preparing, ready: activeTerrain?.ready,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        }),
      })

    }
    function syncEyeUniform(eye = camera) {
      const uniform = landscapeMat?.userData.eyeHeight as
        | { value: number }
        | undefined
      if (uniform) uniform.value = eye.position.y
      const eyeXZ = landscapeMat?.userData.eyeXZ as
        | { value: THREE.Vector2 }
        | undefined
      eyeXZ?.value.set(eye.position.x, eye.position.z)
    }

    applyCamera()
    applySky(skyUtcMs)
    // Clamp any saved ultra-wide FOV before first paint (avoids shard tunnel +
    // photo-frame / camera FOV desync).
    stageFov = applyStageProjection(camera, stageFov)
    setStageVfovDeg(stageFov)
    resize()

    const ro = new ResizeObserver(resize)
    ro.observe(host)
    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerleave', onPointerLeave)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('pointercancel', onPointerUp)
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('touchstart', onTouchStart, { passive: false })
    host.addEventListener('touchmove', onTouchMove, { passive: false })
    host.addEventListener('touchend', onTouchEnd)
    host.addEventListener('touchcancel', onTouchEnd)

    const applyTerrainWireframe = (root: THREE.Object3D | null, on: boolean) => {
      if (!root) return
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material]
        for (const mat of mats) {
          if (mat && 'wireframe' in mat) {
            ;(mat as THREE.MeshBasicMaterial).wireframe = on
          }
        }
      })
    }

    // Shared by the main view, mirror and offscreen photo, even after the
    // pending capture request has been consumed.
    let exposureS = 0
    let shotOffsetS = 0
    let sequenceClock: number | undefined
    let airglowOriginUtc = skyUtcMs
    let cloudTimeSec = 0
    const cloudFrame = (weather: ReturnType<typeof weatherAt>) =>
      weather.enabled && weatherWantsVolumePass(weather)
        ? {
            weather,
            skyLight: latestSkyLight,
            sunDirection: latestSunDir,
            moonDirection: cloudMoonDirection,
            moonStrength: cloudMoonStrength,
            cloudTimeSec: cloudTimeSec + (weather.animateClouds ? shotOffsetS * weather.wind : 0),
            cloudExposure: weather.animateClouds ? exposureS * weather.wind : 0,
            auroraLight: aurora.cloudLight(renderer),
            reference: localHaloSourceRef.current === 'reference',
            skyLp: clampLightPollutionAmount(
              skyTogglesRef.current.lightPollutionAmount,
            ) * lightPollutionBortleFactorRef.current,
            dayFactor: getWeatherDayFactor(latestSunAltDeg) * eclipseFill,
          }
        : null

    let lastPanAt = -Infinity
    let adaptTimer = 0
    let lastWalkFrame = performance.now()
    const syncTargetSkyMarker = (
      utc: number,
      stripView: PanoStripView | null,
    ) => {
      if (stripView) meteors.view(camera, stageFov, stripView, dir => {
        const az = Math.atan2(dir.x,-dir.z)*180/Math.PI
        if (stripHorizon && Math.asin(dir.y)*180/Math.PI <= horizonAltitudeAt(stripHorizon,az)+.1) return true
        if (!groundYAt) return false
        const origin = camera.position
        for (let d=2; d<(stripHorizon ? 120 : 40000); d*=1.1) {
          if (groundYAt(origin.x+dir.x*d, -origin.z-dir.z*d)>origin.y+dir.y*d) return true
        }
        return false
      })
      const selected = selectedCelestialRef.current
      targetSkyMarker.setTarget(selected)
      targetSkyMarker.setLocked(Boolean(selected && targetLockedRef.current))
      if (!selected) {
        landscape.update(stripView, null)
        targetSkyMarker.hide()
        return
      }
      const viewW = bufferWidth
      const viewH = bufferHeight
      const eyeSite = siteAt(camera.position.x, camera.position.z)
      const pos = objectHorizontalAt(selected, eyeSite.lat, eyeSite.lon,
        eyeGroundElevMsl + eyeHeightRef.current, utc)
      landscape.update(stripView, alignmentWindow.current ?? spotGuide,
        spotGuide && !alignmentWindow.current ? pos : null)
      if (stripView) {
        targetSkyMarker.updateStrip({
          view: stripView,
          canvasWidth: viewW,
          canvasHeight: viewH,
          pos,
        })
        return
      }
      const stage = Number(camera.userData.stageVfovDeg) || stageFov
      targetSkyMarker.updateStel({
        camera,
        stageVfovDeg: stage,
        canvasWidth: viewW,
        canvasHeight: viewH,
        pos,
        terrainOccluded: (sampleOrigin, dir, maxDist) => {
          if (!groundYAt) return false
          const fps = renderDiagLiveRef.current.stats.fps
          if (fps > 0 && fps < 28) return false
          const sample = groundYAt
          const lim = Math.min(Math.max(2, maxDist - 100), 40_000)
          for (let d = 80; d < lim; d += 400) {
            const x = sampleOrigin.x + dir.x * d
            const y = sampleOrigin.y + dir.y * d
            const z = sampleOrigin.z + dir.z * d
            if (sample(x, -z) > y + 3) return true
          }
          return false
        },
      })
    }
    let buildings: ReturnType<typeof createDecorativeBuildings> | undefined
    let { showBuildings, buildingQuality } = loadAppSettings().immersive
    const refreshBuildings = () => {
      if (disposed) return
      stripSessionRef.current?.refreshTerrain(camera.position)
      invalidate()
    }
    const stopBuildingSettings = watchBuildings(() => {
      const settings = loadAppSettings().immersive
      showBuildings = settings.showBuildings
      buildingQuality = settings.buildingQuality
      if (!showBuildings) {
        buildings?.dispose()
        buildings = undefined
      }
      refreshBuildings()
    })
    let water: ReturnType<typeof import('./waterSurface').createWaterSurface> | undefined
    let waterLoading = false
    const refreshWater = () => {
      if (disposed) return
      stripSessionRef.current?.refreshTime()
      invalidate()
    }
    const prepareWater = (view: THREE.PerspectiveCamera, direct: boolean,
      clouds: ReturnType<typeof cloudFrame>, width?: number, height?: number) => {
      if (flatTerrain) return false
      if (!water && !waterLoading && waterRef.current.enabled) {
        waterLoading = true
        void Promise.all([
          import('./waterSurface'),
          (import.meta.env.DEV || import.meta.env.VITE_QA_HOOKS === '1') &&
            new URLSearchParams(location.search).get('lab') === '1' ? import('./waterLab') : null,
        ]).then(([module, lab]) => {
          if (disposed) return
          water = module.createWaterSurface(refreshWater, setWaterStatus, mobileTerrain,
            lab?.waterLab(host, invalidate))
          refreshWater()
        }).catch(() => { if (!disposed) setWaterStatus('unavailable') })
      }
      return water?.frame(renderer, scene, view, origin, activeTerrain,
        latestSunDir, cloudMoonDirection, cloudMoonStrength, direct, sky.material.uniforms.uAtmosphere.value,
        [sky.mesh, sky.zodiacalMesh, aurora.mesh, nightSky.root], framingMarker.root,
        cam => renderImmersiveLightPollution(sky, renderer, cam),
        localHaloField, localHaloTuning(true), localHaloTerrainFrame(), waterRef.current, clouds, width, height, exposureS, shotOffsetS)
    }
    const tick = () => {
      if (disposed) return
      // Parked same-spot scene stays mounted but must NOT spin empty RAF —
      // that burned CPU for the whole map session after quit.
      if (!activeRef.current) {
        raf = 0
        return
      }
      // Only render the frozen shot on demand. Zoom and pan are local to the review.
      if (reviewLock.current && !photoRequest.current) {
        raf = 0
        return
      }
      // Scroll and zoom only blit the strip. They must not re-render the scene.
      const stripNow = stripSessionRef.current
      if (
        stripWantedRef.current &&
        stripNow &&
        !stripNow.building &&
        stripPresentOnly
      ) {
        stripPresentOnly = false
        const viewW = bufferWidth
        const viewH = bufferHeight
        syncStripLook(stripNow.view)
        applyBufferSize()
        stripNow.present(viewW, viewH)
        stripOverlayRef.current?.sync(stripNow.view, viewW, viewH, stripMarksRef.current)
        syncTargetSkyMarker(skyUtcLiveRef.current, stripNow.view)
        if (QA_HOOKS_ENABLED) qaRenders += 1
        raf = 0
        return
      }
      // Leave room for CPU/GPU overlap, but don't queue several expensive
      // views of an orientation the user has already rotated away from.
      if (pendingVolumeFrames.length === 2) {
        const oldest = pendingVolumeFrames[0]!
        if (gl.clientWaitSync(oldest, 0, 0) === gl.TIMEOUT_EXPIRED) {
          if (QA_HOOKS_ENABLED) qaFenceSkips += 1
          raf = window.requestAnimationFrame(tick)
          return
        }
        gl.deleteSync(oldest)
        pendingVolumeFrames.shift()
      }
      // Resume at the learned motion resolution on the very first drag frame.
      if (touchRenderer && adaptiveDpr && !qaPixelRatioPinned && !stripWantedRef.current &&
          motion?.active() && requestedRatio !== adaptiveDpr.ratio) {
        requestedRatio = adaptiveDpr.ratio
        bufferPending = true
        adaptiveDpr.reset()
      }
      applyBufferSize()
      const walkTime = performance.now()
      const frameMs = walkTime - lastWalkFrame
      const elapsed = Math.min(frameMs, 100) / 1000
      let walking = false
      lastWalkFrame = walkTime
      if (!photoRequest.current?.frame && terrainUnlockedRef.current && !stripWantedRef.current && !timelapsePreviewLookLockedRef.current) {
        const keys = keyboard.current
        const buttons = pad.current
        const forward = Number(keys.up || buttons.up) - Number(keys.down || buttons.down)
        const right = Number(keys.right || buttons.right) - Number(keys.left || buttons.left)
        if (forward || right) {
          walking = true
          const distance = MOVE_BASE_SPEED_MPS * moveStepMultRef.current * elapsed / Math.hypot(forward, right)
          const heading = yaw * Math.PI / 180
          camera.position.x += (forward * Math.sin(heading) + right * Math.cos(heading)) * distance
          camera.position.z += (right * Math.sin(heading) - forward * Math.cos(heading)) * distance
          camera.position.z = THREE.MathUtils.clamp(camera.position.z,
            (origin.lat - 85) * 111320, (origin.lat + 85) * 111320)
          snapEyeToGround()
          syncEyeUniform()
        }
      }
      if (walking) updateWalkingRegion()
      if (getLandscapeTarget()?.locked && !timelapsePreviewLookLockedRef.current && !followingEnd.current) {
        const aim = landscape.direction()
        if (aim) {
          const nextPitch = THREE.MathUtils.clamp(aim.alt, LOOK_PITCH_MIN, LOOK_PITCH_MAX)
          if (Math.abs(yaw - aim.az) > 0.0001 || Math.abs(pitch - nextPitch) > 0.0001) {
            apiRef.current?.setLook(aim.az, nextPitch, roll)
          }
        }
      }
      const diag = renderDiagLiveRef.current.settings
      // Consume every drag delta, but update the camera and React overlays
      // together only when the GPU can accept the resulting frame.
      const rotating = dragLookPending
      if (rotating) {
        lastPanAt = walkTime
        dragLookPending = false
        setYawDeg(yaw)
        setPitchDeg(pitch)
        applyCamera(true)
      }
      if (lastCull !== diag.frustumCulling) {
        lastCull = diag.frustumCulling
        setFrustumCullingEnabled(diag.frustumCulling)
      }
      if (
        camera.near !== diag.cameraNearM ||
        camera.far !== diag.cameraFarM
      ) {
        camera.near = diag.cameraNearM
        camera.far = diag.cameraFarM
        camera.updateProjectionMatrix()
      }
      nightSky.root.visible = diag.showNightSky
      if (terrainNearObj) terrainNearObj.visible = diag.showTerrainNear
      if (terrainFarObj) terrainFarObj.visible = diag.showTerrainFar
      if (lastWire !== diag.terrainWireframe) {
        applyTerrainWireframe(terrainNearObj, diag.terrainWireframe)
        applyTerrainWireframe(terrainFarObj, diag.terrainWireframe)
        lastWire = diag.terrainWireframe
      }

      if (photoRequest.current?.frame && !reviewLock.current) {
        reviewLock.current = { utc: requestedSkyUtc, now: performance.now(), camera:camera.clone() }
      }
      const lock = reviewLock.current
      if (lock) {
        camera.position.copy(lock.camera.position)
        camera.quaternion.copy(lock.camera.quaternion)
      }
      sky.mesh.position.copy(camera.position)
      sky.zodiacalMesh.position.copy(camera.position)
      // Drift airglow phase each frame (living folds / mist).
      exposureS = photoRequest.current?.frame?.exposureS ?? sequenceExposure.current.seconds
      shotOffsetS = sequenceExposure.current.offset
      if (!timelapsePreviewLookLockedRef.current) sequenceClock = undefined
      else sequenceClock ??= performance.now()
      // A pan changes orientation only. Leave its frames to the renderer.
      const adapt =
        (QA_HOOKS_ENABLED && qaAdaptOff) || stripWantedRef.current
          ? null
          : adaptTerrain
      let adaptBusy = false
      if (adapt && (walking || (lookPointerId == null && walkTime - lastPanAt > 250))) {
        adaptBusy = adapt(camera.position.x, camera.position.y, camera.position.z)
      } else if (adapt && lookPointerId == null) {
        // Wake once for terrain refinement instead of spinning until its deadline.
        if (!adaptTimer) {
          adaptTimer = window.setTimeout(() => {
            adaptTimer = 0
            wakeLoop()
          }, Math.ceil(251 - (walkTime - lastPanAt)))
        }
      }
      const captureUtc = lock?.utc ?? (stripWantedRef.current
        ? stripSessionRef.current?.captureTime(requestedSkyUtc) ?? requestedSkyUtc
        : requestedSkyUtc)
      if (captureUtc !== latestSkyUtc) applySky(captureUtc)
      // Capture UTC already includes the timelapse shot offset. Freeze only
      // the real-time drift during playback and photo review.
      // Rebase distant calendar jumps to keep shader float precision.
      if (Math.abs(captureUtc - airglowOriginUtc) > 7 * 86_400_000) airglowOriginUtc = captureUtc
      const skyPhaseSec = ((lock?.now ?? sequenceClock ?? performance.now()) +
        (captureUtc - airglowOriginUtc)) * 0.001
      sky.material.uniforms.uAirglowExposure.value = exposureS
      sky.material.uniforms.uAirglowTime.value = skyPhaseSec
      // Decide the active passes after applying the time of this frame.
      sky.mesh.visible = diag.showSky
      sky.lightPollutionMesh.visible = diag.showSky
      const zodiacal = sky.zodiacalMaterial.uniforms
      sky.zodiacalMesh.visible = diag.showSky &&
        zodiacal.uZodiacal.value >= 0.001 && zodiacal.uSunAltitude.value < -6
      const skyToggles = skyTogglesRef.current
      const lpAmt = skyToggles.lightPollutionAmount
      const lpBortle = lightPollutionBortleFactorRef.current
      // LP uniforms every frame (slider + site) — don't wait for applySky.
      const lpMat = sky.lightPollutionMaterial
      lpMat.uniforms.uLightPollution.value = clampLightPollutionAmount(lpAmt)
        * nightGlowGain(skyToggles.nakedEye, localHaloNight(latestSunAltDeg))
      lpMat.uniforms.uLpBortle.value = lpBortle
      lpMat.uniforms.uLpIntensity.value = lightPollutionPeakIntensityRef.current
      lpMat.uniforms.uLpMean.value = lightPollutionMeanRef.current
      nightSky.vectors.starPollution.set(
        clampLightPollutionAmount(lpAmt) * lightPollutionPeakIntensityRef.current,
        lightPollutionMeanRef.current,
      )
      lpMat.uniforms.uSunAltitude.value = latestSunAltDeg
      let auroraAnimating = false
      const updateCelestialLayers = (utc: number) => {
        const sunAlt = utc === latestSkyUtc ? latestSunAltDeg :
          sunPositionAt(origin.lat, origin.lon, sceneGroundElevM, utc).altitudeDeg
        nightSky.update({
          utcMs: utc,
          ...origin,
          elevationM: sceneGroundElevM,
          sunAltitudeDeg: sunAlt,
          solarLight: utc === latestSkyUtc ? latestSolarLight : solarEclipse(sampleMoonSkyAt({
            latitude: origin.lat, longitude: origin.lon, elevationMeters: sceneGroundElevM, utcMs: utc,
          })).light,
          camera,
          nakedEye: skyToggles.nakedEye,
          showMilkyWay: skyToggles.showMilkyWay,
          milkyWayNebLook: skyToggles.milkyWayNebLook,
          atmosphereAmount: skyToggles.atmosphereAmount,
          showConstellations: skyToggles.showConstellations,
          showCelestialGrid: skyToggles.showCelestialGrid,
          showAzimuthGrid: skyToggles.showAzimuthGrid,
          photoCapture: !!photoRequest.current?.frame,
          starMagLimit: skyToggles.starMagLimit,
          starZoomSpan: starZoomSpanRef.current,
          starBrightness: starBrightnessRef.current,
          starGlow: starGlowRef.current,
          starTrailArcRad: photoRequest.current?.frame?.trail ?? sequenceExposure.current.trail,
          lightPollutionMagPenalty: lightPollutionStarMagPenalty(lpBortle, lpAmt),
          lightPollutionStarBrightMul: lightPollutionStarBrightMul(
            lpBortle,
            lpAmt,
          ),
          lightPollutionMilkyWayMul: lightPollutionMilkyWayMul(lpBortle, lpAmt),
          moonDirection: cloudMoonDirection,
          moonStrength: cloudMoonStrength,
          drawingHeight: renderer.domElement.height,
          viewSize: {
            width: bufferWidth,
            height: bufferHeight,
          },
          projectLabels: !stripWantedRef.current,
          // Height-field samples only — Mesh raycasts on the DEM (d1699d4) made
          // night frames take tens of seconds with constellations on.
          terrainOccluded: (sampleOrigin, dir, maxDist) => {
            if (!groundYAt) return false
            // Drop ridge walks when already hitching — labels may peek briefly.
            const fps = renderDiagLiveRef.current.stats.fps
            if (fps > 0 && fps < 28) return false
            const sample = groundYAt
            const lim = Math.min(Math.max(2, maxDist - 100), 40_000)
            for (let d = 80; d < lim; d += 400) {
              const x = sampleOrigin.x + dir.x * d
              const y = sampleOrigin.y + dir.y * d
              const z = sampleOrigin.z + dir.z * d
              if (sample(x, -z) > y + 3) return true
            }
            return false
          },
        })
        skyBodies.update({
          utcMs: utc,
          ...origin,
          elevationM: sceneGroundElevM,
          camera,
          showTrajectories: skyTogglesRef.current.showTrajectories,
          sunGlare: skyTogglesRef.current.sunGlare,
          moonGlare: skyTogglesRef.current.moonGlare,
          // Use the same geometric altitude as the overlay. Refraction on
          // the apparent Sun otherwise leaves a visible twilight seam.
          moonlightStrength: lpMat.uniforms.uMoonStrength.value *
            (1 - THREE.MathUtils.smoothstep(lpMat.uniforms.uSunAltitude.value, -14, -3)),
          classicMoon: skyTogglesRef.current.classicMoon,
        })
        auroraAnimating = aurora.update(auroraRef.current.settings, auroraRef.current.field,
          siteAt(camera.position.x,camera.position.z), utc, sunAlt, lock?.now ?? performance.now(),
          stripWantedRef.current || timelapsePreviewLookLockedRef.current, exposureS)
      }
      updateCelestialLayers(captureUtc)

      if (showBuildings && !flatTerrain && activeTerrain?.ready &&
          !isFlatTerrainHandle(activeTerrain) && groundYAt) {
        buildings ??= createDecorativeBuildings(scene, refreshBuildings, setBuildingsLoading, compactBuildings)
        buildings.update(origin, camera.position.x, -camera.position.z, groundYAt, latestSunAltDeg, buildingQuality)
      } else if (buildings) {
        buildings.dispose()
        buildings = undefined
      }

      objects.update(origin,groundYAt,latestSunAltDeg,cloudMoonDirection,cloudMoonStrength,landscapeMats,latestSunDir,sunLight.intensity,
        localHaloRef.current.haze,activeTerrain,buildings?.group)
      const hideMarker = stripWantedRef.current || timelapsePreviewLookLockedRef.current
      framingMarker.update(hideMarker ? null : markerSettings.current, origin, camera, groundYAt)
      if (stripWantedRef.current) {
        if (!stripSessionRef.current) {
          stripSessionRef.current = createPanoStripSession({
            renderer,
            nightSky,
            initialUtc: captureUtc,
            paths: [...skyBodies.paths, ...nightSky.horizonLines, nightSky.vectors.grid],
            prepareScene: (slice, width, height) => prepareWater(slice, true, cloudFrame(weatherAt(latestSkyUtc)), width, height),
            renderVolume: (sliceCamera, width, height) => {
              const weather = weatherAt(latestSkyUtc)
              const tuning = localHaloTuning()
              if (!localHaloPass.isActive(tuning, weather.enabled ? weather : null)) return false
              localHaloPass.begin(renderer, width, height)
              renderer.render(scene, sliceCamera)
              renderImmersiveLightPollution(sky, renderer, sliceCamera)
              localHaloPass.end(renderer, sliceCamera, localHaloTerrainFrame(), tuning,
                cloudFrame(weather))
              return true
            },
            renderOverlay: sliceCamera => renderImmersiveLightPollution(sky, renderer, sliceCamera),
            quality: terrainQuality,
            phone: stripPhoneRef.current,
            startAzimuthDeg: cropRef.current.az,
            startPitch: cropRef.current.alt,
            projection: cropRef.current.projection,
            eye: camera.position,
          })
        }
        const session = stripSessionRef.current
        session.review = reviewView.current
        if ((skyToggles.showConstellations || meteorSettings.current) && activeTerrain?.ready && !flatTerrain) {
          const request = horizonProfile()
          if (request !== stripHorizonRequest) {
            stripHorizon = null
            stripHorizonRequest = request
            void request.then(profile => {
              if (disposed || request !== stripHorizonRequest) return
              stripHorizon = profile
              invalidate()
            })
          }
        }
        const viewW = bufferWidth
        const viewH = bufferHeight
        const more = session.frame(scene, viewW, viewH, utc => {
          if (utc !== captureUtc) updateCelestialLayers(utc)
        }) || session.displayedUtc !== requestedSkyUtc
        stripMarksRef.current = skyToggles.showConstellations && nightSky.vectors.figures.visible
          ? nightSky.constellationAltAz().filter(mark => !stripHorizon ||
              mark.altitudeDeg > horizonAltitudeAt(stripHorizon, mark.azimuthDeg))
          : []
        syncStripLook(session.view)
        stripOverlayRef.current?.sync(
          session.view,
          viewW,
          viewH,
          stripMarksRef.current,
        )
        syncTargetSkyMarker(session.displayedUtc || captureUtc, session.view)
        if (QA_HOOKS_ENABLED) {
          qaRenders += 1
          qaKeepAwake = more ? 'strip' : ''
        }
        if (more) {
          raf = window.requestAnimationFrame(tick)
          return
        }
        raf = 0
        // Copy synchronously, before WebGL discards the presentation buffer.
        const capture=captureReview.current
        if(capture && capture.utc===session.displayedUtc && session.review) {
          captureReview.current=null
          capture.ready(renderer.domElement)
        }
        return
      }
      if (stripSessionRef.current) {
        stripSessionRef.current.dispose()
        stripSessionRef.current = null
        stripMarksRef.current = []
      }

      const urlAtlas =
        import.meta.env.DEV &&
        typeof window !== 'undefined' &&
        /(?:\?|&)stereoDebug=atlas(?:&|$)/.test(window.location.search)
      const useCubemap =
        diag.useCubemapPass ||
        diag.cubemapAtlasPreview ||
        (getStageProjection() === 'stereographic' && urlAtlas)
      const atlasOn = diag.cubemapAtlasPreview || urlAtlas

      // Sum whole frame (cubemap = 6 faces + composite).
      renderer.info.autoReset = false
      renderer.info.reset()
      const weatherLive = weatherAt(latestSkyUtc)
      const nowMs = performance.now()
      const weatherDt = lock ? 0 : Math.min(0.1, (nowMs - weatherLastFrameAt) / 1000)
      weatherLastFrameAt = nowMs

      let cloudsAnimating = false
      let qaQuery: WebGLQuery | null = null
      if (QA_HOOKS_ENABLED && qaGpuTiming && qaTimerExt) {
        qaPollGpuQueries()
        if (qaPendingQueries.length < 8) {
          qaQuery = gl.createQuery()
          if (qaQuery) gl.beginQuery(qaTimerExt.TIME_ELAPSED_EXT, qaQuery)
        }
      }

      const pass = photoRequest.current?.focus
      if (pass) objects.focus(pass)
      if (pass) skyFocusOverlay.show(pass)
      if (pass) for (const mat of landscapeMats) updateTerrainFocus(mat, pass)
      // Advance once per view, even when the mirror reuses its previous texture.
      const clouds = useCubemap ? null : cloudFrame(weatherLive)
      if (clouds?.weather.animateClouds && !timelapsePreviewLookLockedRef.current) {
        cloudTimeSec += Math.max(0, weatherDt) * clouds.weather.wind
        clouds.cloudTimeSec = cloudTimeSec
      }
      let selectionAnimating = false
      const waveOnly = waveWake
      waveWake = false
      const waterAnimating = prepareWater(camera, !useCubemap, clouds) || auroraAnimating
      if (useCubemap) {
        waterDamage?.reset()
        stereoPass.setAtlasPreview(atlasOn)
        const stage = Number(camera.userData.stageVfovDeg) || stageFov
        stereoPass.render(renderer, scene, camera, stage)
        renderMeteors()
        const overlay = renderImmersiveLightPollution(sky, renderer, camera)
        renderDiagLiveRef.current.stats.passes = 7 + overlay
        renderDiagLiveRef.current.stats.path = atlasOn
          ? 'cubemap-atlas'
          : 'cubemap'
      } else {
        stereoPass.setAtlasPreview(false)
        const haloTuning = localHaloTuning()
        const volumeActive = localHaloPass.isActive(haloTuning, clouds?.weather)
        localHaloDebugRef.current.active = volumeActive
        cloudsAnimating = !timelapsePreviewLookLockedRef.current && !!clouds?.weather.animateClouds && clouds.weather.wind > 0
        // A wave only changes opaque terrain colour. The mirror has already
        // rendered at its normal size and cadence, before applying this clip.
        const canRetain = mobileTerrain && waveOnly && waterAnimating && !auroraAnimating &&
          !cloudsAnimating && !walking && !adaptBusy && !preparing && nowMs >= renderUntil &&
          !lock && !photoRequest.current && !frameJob.current && !meteorSettings.current &&
          !timelapsePreviewLookLockedRef.current && !stripWantedRef.current &&
          !motion?.active() && !renderer.getScissorTest() && !renderer.getRenderTarget() &&
          activeTerrain?.ready && activeTerrain.materials.every(m => m.depthTest && m.depthWrite)
        if (canRetain) waterDamage ??= createWaterDamage(renderer)
        else waterDamage?.reset()
        const region = canRetain && waterDamage?.region(camera, nowMs, AIRGLOW_REFRESH_MS)
        if (region) {
          // Match the retained sky exactly until the next idle airglow update.
          sky.material.uniforms.uAirglowTime.value = retainedSkyPhase
          renderer.getScissor(savedWaveScissor)
          const ratio = renderer.getPixelRatio()
          renderer.setScissor(0, 0, region.z / ratio, region.w / ratio)
          renderer.setScissorTest(true)
        } else retainedSkyPhase = skyPhaseSec
        try {
          if (volumeActive) localHaloPass.begin(renderer)
          if (region && volumeActive) {
            // The offscreen target has its own scissor in physical pixels.
            renderer.state.scissor(region)
            renderer.state.setScissorTest(true)
          }
          renderer.render(scene, camera)
          if (!hideMarker && !lock) selectionAnimating = objects.drawSelection(nowMs)
          renderMeteors()
          const overlay = renderImmersiveLightPollution(sky, renderer, camera)
          if (canRetain && !region) waterDamage?.probe()
          if (volumeActive) {
            const volumePasses = localHaloPass.end(
              renderer,
              camera,
              localHaloTerrainFrame(),
              haloTuning,
              clouds,
              !!clouds?.cloudExposure && timelapsePreviewLookLockedRef.current,
            )
            renderDiagLiveRef.current.stats.passes = 1 + overlay + volumePasses
            renderDiagLiveRef.current.stats.path = weatherWantsVolumePass(
              weatherLive,
            )
              ? 'direct-weather'
              : 'direct-local-halo'
            const submitted = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
            if (submitted) pendingVolumeFrames.push(submitted)
          } else {
            // Only the colour buffer survives for review and thumbnails. After
            // the last overlay, tile GPUs can drop depth instead of storing it.
            // Never invalidate a halo, reflection or capture render target.
            if (renderer.getRenderTarget() === null && renderer.autoClear && renderer.autoClearDepth) {
              gl.invalidateFramebuffer(gl.FRAMEBUFFER, transientDepth)
            }
            renderDiagLiveRef.current.stats.passes = 1 + overlay
            renderDiagLiveRef.current.stats.path = 'direct'
          }
        } finally {
          if (region) {
            renderer.setScissorTest(false)
            renderer.setScissor(savedWaveScissor)
            sky.material.uniforms.uAirglowTime.value = skyPhaseSec
          }
        }
      }
      if (qaQuery && qaTimerExt) {
        gl.endQuery(qaTimerExt.TIME_ELAPSED_EXT)
        qaPendingQueries.push(qaQuery)
      }
      const info = renderer.info.render
      if (weatherActivationRef.current === 'render' && weatherLive.enabled) {
        setWeatherActivation(null)
      }
      renderDiagLiveRef.current.stats.drawCalls = info.calls
      renderDiagLiveRef.current.stats.triangles = info.triangles
      renderDiagLiveRef.current.stats.points = info.points
      renderDiagLiveRef.current.stats.lines = info.lines
      renderer.info.autoReset = true
      syncTargetSkyMarker(captureUtc, null)
      polarCamera.current?.sync(camera, nightSky.celestialRotation, stageFov)
      frameJob.current?.()
      // Capture after the paused shot's camera, sky and rail have all updated.
      if (photoRequest.current) {
        const lens = photoRequest.current
        photoRequest.current = null
        const publish = (canvas: HTMLCanvasElement | null) => {
          if (pass) setFocusedPhoto(canvas)
          else {
            if (lock && canvas) {
              lock.cleanTrail = lens.frame?.trail
              lock.cleanExposure = lens.frame?.exposureS
            }
            setPhotoSource(canvas)
          }
        }
        if (lens.frame && lock) {
          const rad = Math.PI / 180
          const { yaw, pitch, roll } = lens.frame
          const rotation = new THREE.Euler(pitch*rad, -yaw*rad, roll*rad, 'YXZ')
          const axis = new THREE.Vector3(0,0,-1).applyEuler(rotation)
          const crop = SENSOR_CROP_FACTOR[lens.sensorFormat]
          const halfW = Math.tan(horizontalFovDegFromFocalMm(lens.focalMm, lens.orientation, crop)*rad/2)
          const halfH = Math.tan(verticalFovDegFromFocalMm(lens.focalMm, lens.orientation, crop)*rad/2)
          const eye = lock.camera.position
          const ground = groundYAt
          terrainDepth.current = (u,v) => {
            if (!ground) return 0
            const x = 2*u-1, y = 1-2*v
            const dir = new THREE.Vector3(x*halfW,y*halfH,-1).normalize().applyEuler(rotation)
            const hit = pickLandscape(eye, dir, ground, FAR_TERRAIN_RADIUS_M)
            const object = objects.distance(eye,dir)
            if (object && (!hit || object.distanceToSquared(eye)<hit.distanceToSquared(eye))) return object.sub(eye).dot(axis)
            return hit ? hit.sub(eye).dot(axis) : 0
          }
        }
        try {
          publish(renderThumbRef.current?.(lens) ?? null)
        } catch (error) {
          console.error('Timelapse photo capture failed', error)
          publish(null)
        } finally {
          skyFocusOverlay.mesh.visible = false
          if (pass) objects.focus(null)
          if (pass) for (const mat of landscapeMats) updateTerrainFocus(mat, null)
        }
        invalidate()
      }

      fpsFrames += 1
      const now = performance.now()
      if (now - fpsLastMs >= 500) {
        renderDiagLiveRef.current.stats.fps =
          (fpsFrames * 1000) / (now - fpsLastMs)
        fpsFrames = 0
        fpsLastMs = now
      }
      const loading = preparing || (activeTerrain != null && !activeTerrain.ready)
      const animating = walking || adaptBusy || cloudsAnimating || loading
      if (adaptiveDpr && !qaPixelRatioPinned) {
        // Only a settled scene measures fill rate: loads and background
        // builds are CPU stalls a lower DPR would not cure.
        const steady =
          activeTerrain?.ready === true &&
          !preparing &&
          (!regionPreload || regionPreload.warm) &&
          !timelapsePreviewLookLockedRef.current
        const dt = now - dprLastFrameAt
        // Water, selection and airglow redraw even when the camera is still.
        // Keep these frames sharp and out of the motion timing window.
        const moving = walking || motion?.active()
        if (motion && !moving && !stripWantedRef.current && !timelapsePreviewLookLockedRef.current) {
          adaptiveDpr.reset()
          if (requestedRatio !== nativePixelRatio) {
            requestedRatio = nativePixelRatio
            bufferPending = true
            raf = window.requestAnimationFrame(tick)
            return
          }
        } else if (touchRenderer && steady && moving &&
            requestedRatio !== adaptiveDpr.ratio) {
          requestRatio(adaptiveDpr.ratio)
          adaptiveDpr.reset()
        } else if (steady && dprLastFrameAt > 0 && dt < 250 && (!waterAnimating || animating || now < renderUntil)) {
          const next = adaptiveDpr.frame(dt, now)
          if (next != null) {
            requestRatio(next)
          }
        } else {
          adaptiveDpr.reset()
        }
        dprLastFrameAt = now
      }
      if (QA_HOOKS_ENABLED) {
        qaRenders += 1
        if (qaSamples.renderAt.length < QA_SAMPLE_CAP) {
          qaSamples.renderAt.push(walkTime)
          qaSamples.cpuMs.push(performance.now() - walkTime)
        }
      }
      scheduleViewPublish()

      if (QA_HOOKS_ENABLED) {
        qaKeepAwake = [
          walking && 'walk',
          adaptBusy && 'adapt',
          cloudsAnimating && 'clouds',
          loading && 'loading',
          now < renderUntil && 'settle',
        ].filter(Boolean).join(',')
      }
      if (animating || now < renderUntil) {
        raf = window.requestAnimationFrame(tick)
        return
      }
      if (waterAnimating || selectionAnimating) {
        // Input can wake the camera immediately between wave frames.
        raf = 0
        window.clearTimeout(waterTimer)
        waterTimer = window.setTimeout(() => {
          if (raf || disposed || !activeRef.current) return
          waveWake = waterAnimating && !selectionAnimating
          wakeRenderLoop()
        }, waterAnimating ? (mobileTerrain ? 32 : 20) : 64)
        return
      }
      raf = 0
      const airglowVisible =
        !timelapsePreviewLookLockedRef.current && sky.mesh.visible &&
        latestSunAltDeg < -10 &&
        Math.max(sky.material.uniforms.uAirglowGreen.value, sky.material.uniforms.uAirglowRed.value) > 0.001
      if (airglowVisible && !airglowTimer) {
        airglowTimer = window.setTimeout(() => {
          airglowTimer = 0
          wakeRenderLoop()
        }, AIRGLOW_REFRESH_MS)
      }
    }
    const wakeRenderLoop = () => {
      if (disposed || !activeRef.current || raf) return
      const now = performance.now()
      lastWalkFrame = now
      // A sleep is not a slow frame: restart the fps window.
      fpsFrames = 0
      fpsLastMs = now
      dprLastFrameAt = 0
      raf = window.requestAnimationFrame(tick)
    }
    wakeLoop = wakeRenderLoop
    wakeRenderLoopRef.current = invalidate
    // Render synchronously at capture time, independently of the observer's pose and zoom.
    renderThumbRef.current = view => {
      if (disposed || !activeRef.current) return null
      const crop = SENSOR_CROP_FACTOR[view.sensorFormat]
      const h = horizontalFovDegFromFocalMm(view.focalMm, view.orientation, crop)
      const v = verticalFovDegFromFocalMm(view.focalMm, view.orientation, crop)
      const photo = !('frameMode' in view)
      const pano = !photo && view.frameMode === 'pano' ? view.panorama : null
      const rail = photo ? view.railView : undefined
      const vfov = rail ? rail.camera.fov : pano ? Math.min(180, panoramaCoverageDeg(v, pano.rows, pano.overlapPercent)) : v
      const aspect = pano
        ? Math.min(360, panoramaCoverageDeg(h, pano.columns, pano.overlapPercent)) / vfov
        : Math.tan(h * Math.PI / 360) / Math.tan(v * Math.PI / 360)
      const output = photo ? view.output : undefined
      const canvas = output ?? document.createElement('canvas')
      const edge = photo ? 2880 : 320
      const width = output?.width ?? (canvas.width = Math.max(1, Math.round(edge * Math.min(aspect, 1))))
      const height = output?.height ?? (canvas.height = Math.max(1, Math.round(edge * Math.min(1 / aspect, 1))))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      const shot = new THREE.PerspectiveCamera(vfov, rail?.camera.aspect ?? aspect, camera.near, camera.far)
      shot.position.copy(camera.position)
      if (rail) {
        shot.position.copy(railOrigin ?? camera.position).add(rail.camera.position)
        shot.position.y += rail.heightOffset
        shot.quaternion.copy(rail.camera.quaternion)
      } else if (photo && view.frame) {
        const { yaw, pitch, roll } = view.frame
        shot.rotation.set(pitch * Math.PI / 180, -yaw * Math.PI / 180, roll * Math.PI / 180, 'YXZ')
      } else if (photo) shot.quaternion.copy(camera.quaternion)
      else shot.rotation.set(view.pitchDeg * Math.PI / 180, -view.bearingDeg * Math.PI / 180,
        view.frameRollDeg * Math.PI / 180, 'YXZ')
      const target = new THREE.WebGLRenderTarget(width, height, {
        colorSpace: THREE.SRGBColorSpace,
      })
      if (photo) {
        // Match the screen and water reflection pass. Three applies its output
        // transform to terrain and Milky Way tiles only on display targets.
        // Plain RGBA8 keeps the already display-encoded sky from converting twice.
        target.texture.internalFormat = 'RGBA8'
        Object.assign(target, { isXRRenderTarget: true })
      }
      const previous = renderer.getRenderTarget()
      const projection = getStageProjection()
      const visible = framingMarker.root.visible
      const guides = photo ? [nightSky.vectors.figures, nightSky.vectors.grid,
        ...nightSky.horizonLines, ...skyBodies.paths] : []
      const visibility = guides.map(line => line.visible)
      const autoClear = renderer.autoClear
      try {
        framingMarker.root.visible = false
        if (rail) {
          rail.rig.position.copy(railOrigin ?? camera.position)
          rail.rig.position.y += rail.heightOffset
          scene.add(rail.rig)
          syncEyeUniform(shot)
        }
        guides.forEach(line => { line.visible = false })
        if (photo) nightSky.vectors.setStarTrailArcRad(view.frame?.trail ?? sequenceExposure.current.trail, height, vfov)
        setStageProjection(pano ? 'equirectangular' : 'rectilinear')
        if (pano) applyStageProjection(shot, vfov)
        renderer.setRenderTarget(target)
        const clouds = photo ? cloudFrame(weatherAt(latestSkyUtc)) : null
        prepareWater(shot, true, clouds, width, height)
        if (clouds) localHaloPass.begin(renderer, width, height)
        renderer.render(scene, shot)
        renderImmersiveLightPollution(sky, renderer, shot)
        if (clouds) localHaloPass.end(renderer, shot, localHaloTerrainFrame(), localHaloTuning(true), clouds, false, target)
        const pixels = new Uint8Array(width * height * 4)
        renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
        const image = ctx.createImageData(width, height)
        const stride = width * 4
        for (let y = 0; y < height; y++) {
          image.data.set(pixels.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride)
        }
        ctx.putImageData(image, 0, 0)
        return canvas
      } finally {
        renderer.autoClear = autoClear
        renderer.setRenderTarget(previous)
        setStageProjection(projection)
        if (rail) {
          scene.remove(rail.rig)
          syncEyeUniform()
        }
        framingMarker.root.visible = visible
        guides.forEach((line, i) => { line.visible = visibility[i]! })
        if (photo) nightSky.vectors.setStarTrailArcRad(sequenceExposure.current.trail, renderer.domElement.height)
        target.dispose()
      }
    }
    const stopRenderRequests = onRenderRequest(() => invalidate())
    if (activeRef.current) invalidate()

    return () => {
      aurora.dispose()
      water?.dispose()
      disposed = true
      stopBuildingSettings()
      buildings?.dispose()
      clearFocus()
      window.clearTimeout(publishTimer)
      publishViewRef.current = () => {}
      registerImmersiveCommands(null)
      publishImmersiveView(null)
      sceneLoads.abort()
      if (building !== activeTerrain) building?.dispose()
      dropRegionPreload()
      wakeRenderLoopRef.current = () => {}
      renderThumbRef.current = null
      stopRenderRequests()
      waterDamage?.dispose()
      motion?.dispose()
      window.clearTimeout(adaptTimer)
      window.clearTimeout(airglowTimer)
      window.clearTimeout(waterTimer)
      if (import.meta.env.DEV) {
        const w = window as unknown as {
          __astroSetLook?: unknown
          __astroSetStageFov?: unknown
          __astroTravelDebug?: unknown
          __astroTerrainDebug?: unknown
        }
        delete w.__astroSetLook
        delete w.__astroSetStageFov
        delete w.__astroTravelDebug
        delete w.__astroTerrainDebug
      }
      if (lookAnimRef.current != null) {
        window.cancelAnimationFrame(lookAnimRef.current)
        lookAnimRef.current = null
      }
      window.cancelAnimationFrame(raf)
      for (const fence of pendingVolumeFrames) gl.deleteSync(fence)
      for (const q of qaPendingQueries) gl.deleteQuery(q)
      qaPerfRef.current = null
      raf = 0
      ro.disconnect()
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerleave', onPointerLeave)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('pointercancel', onPointerUp)
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('touchstart', onTouchStart)
      host.removeEventListener('touchmove', onTouchMove)
      host.removeEventListener('touchend', onTouchEnd)
      host.removeEventListener('touchcancel', onTouchEnd)
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        onWebglContextLost,
      )
      sceneAliveRef.current = () => {}
      if (guardWatchdog) {
        window.clearInterval(sceneMarkTimer)
        document.removeEventListener('visibilitychange', onSceneVisibility)
        window.removeEventListener('pagehide', onScenePageHide)
        clearSceneActive()
      }
      apiRef.current = null
      sky.geometry.dispose()
      if (sky.lightPollutionMesh.geometry !== sky.geometry) {
        sky.lightPollutionMesh.geometry.dispose()
      }
      sky.material.dispose()
      sky.lightPollutionMaterial.dispose()
      sky.zodiacalMaterial.dispose()
      sky.lightPollutionProfile.dispose()
      stripSessionRef.current?.dispose()
      stripSessionRef.current = null
      nightSky.dispose()
      skyFocusOverlay.dispose()
      framingMarker.dispose()
      targetSkyMarker.dispose()
      meteors.dispose()
      meteorLayer.current = null
      stopLandscape()
      objects.dispose()
      landscape.dispose()
      skyBodies.dispose()
      cancelHalo()
      reloadLocalHaloRef.current = null
      localHaloProbeRef.current = null
      localHaloPass.dispose()
      terrainDispose?.()
      if (mobileTerrain) pruneTileCachesToWorkingSet([], [])
      stereoPass.dispose()
      try {
        renderer.forceContextLoss()
      } catch {
        /* older WebGL backends */
      }
      renderer.dispose()
      renderer.domElement.remove()
    }
    // lat/lon (+ flatTerrain / quality) only — groundElevationM updates from the
    // map DEM must NOT remount (that was reloading the whole terrain on every
    // quit→relaunch). bearingDeg must NOT remount either — that dropped back
    // to muddy preview. flatTerrain toggles a DEM-free sky test stub.
  }, [lat, lon, flatTerrain, terrainQuality, sceneAttempt, LOCAL_HALO_PASS_REV])

  useEffect(() => {
    if (active) wakeRenderLoopRef.current()
    sceneAliveRef.current()
  }, [active])

  // Props and state feed the scene through refs: any commit may change the frame.
  useEffect(() => {
    wakeRenderLoopRef.current(0)
  })

  useLayoutEffect(() => {
    stripSessionRef.current?.refreshTime()
    apiRef.current?.setSkyUtc(skyUtcMs)
  }, [
    skyUtcMs,
    auroraSettings,
    auroraForecast.field,
    waterSettings,
    localHalo,
    nakedEye,
    starMagLimit,
    starBrightness,
    starGlow,
    starZoomSpan,
    showMilkyWay,
    milkyWayNebLook,
    renderWeather,
    localHaloSource,
    atmosphereAmount,
    autoSatellite,
    moonlightEnabled,
    sunGlare,
    moonGlare,
    classicMoon,
    airglowUserAdjusted,
    airglowGreen,
    airglowRed,
    airglowWaves,
    zodiacalAmount,
    lightPollutionAmount,
    effectiveGround,
  ])

  // Target lock: re-aim whenever the playhead / selection / site changes.
  // END and playback both drive the camera from the equatorial track.
  useEffect(() => {
    if (timelapsePreviewActive || pinned) return
    if (!targetLocked || !selectedCelestial) return
    const pos = objectHorizontalAt(
      selectedCelestial,
      observerLat,
      observerLon,
      observerElevation,
      skyUtcMs,
    )
    if (!pos) return
    const targetYaw = ((pos.azimuthDeg % 360) + 360) % 360
    const targetPitch = Math.max(
      LOOK_PITCH_MIN,
      Math.min(LOOK_PITCH_MAX, pos.altitudeDeg),
    )
    if (lookAnimRef.current != null) {
      window.cancelAnimationFrame(lookAnimRef.current)
      lookAnimRef.current = null
    }
    apiRef.current?.setLook(targetYaw, targetPitch)
  }, [
    pinned,
    timelapsePreviewActive,
    targetLocked,
    selectedCelestial,
    skyUtcMs,
    observerLat,
    observerLon,
    observerElevation,
  ])

  useEffect(() => {
    apiRef.current?.syncTarget()
  }, [active, landmark?.lat, landmark?.lon, terrainReady, reloadingRegion])

  useEffect(() => {
    if (!selectedCelestial) setTargetLocked(false)
  }, [selectedCelestial])

  useEffect(() => {
    if (!active) return
    publishTerrainStatus(sceneFailure ? 'failed' : flatTerrain ? 'flat' : terrainReady ? 'ready'
      : Math.max(0, Math.min(99, Math.round(terrainProgress * 100))))
  }, [active, sceneFailure, flatTerrain, terrainReady, terrainProgress])
  useEffect(() => () => publishTerrainStatus(0), [active])

  // Re-entering the parked same-spot view: restore ready flag for the timeline.
  useEffect(() => {
    if (!active) return
    if (terrainReady) onTerrainReadyChangeRef.current?.(true)
  }, [active, terrainReady])

  useEffect(() => {
    if (!active || terrainReady) return
    holdTileStoreWrites(true)
    return () => holdTileStoreWrites(false)
  }, [active, terrainReady])

  useEffect(() => {
    if (active) publishViewRef.current()
    else publishImmersiveView(null)
  }, [active])

  // Publish shareable settings even when the camera is stationary.
  useEffect(() => {
    publishViewRef.current()
  }, [focalMm, eyeHeightM, nakedEye, waterSettings, auroraSettings])

  // Drop session stage zoom when leaving immersive so the next open is default FOV.
  useEffect(() => {
    if (active) return
    setStageVfovDeg(STAGE_VFOV_DEFAULT_DEG)
    stageVfovInitRef.current = STAGE_VFOV_DEFAULT_DEG
    stageVfovLiveRef.current = STAGE_VFOV_DEFAULT_DEG
    apiRef.current?.setStageFov(STAGE_VFOV_DEFAULT_DEG)
  }, [active])

  // Astro tips under the loader bar: random deck, no repeats until exhausted.
  useEffect(() => {
    if (!loaderVisible) return

    const drawNext = () => {
      if (loaderTipDeckRef.current.length === 0) {
        const shuffled = shuffleAstroLoaderTips()
        if (
          shuffled.length > 1 &&
          shuffled[0] === loaderTipRef.current
        ) {
          const first = shuffled.shift()!
          shuffled.push(first)
        }
        loaderTipDeckRef.current = shuffled
      }
      const tip = loaderTipDeckRef.current.shift() ?? ''
      loaderTipRef.current = tip
      setLoaderTip(tip)
      setLoaderTipKey((k) => k + 1)
    }

    loaderTipDeckRef.current = []
    drawNext()
    const id = window.setInterval(drawNext, LOADER_TIP_ROTATE_MS)
    return () => window.clearInterval(id)
  }, [loaderVisible, locale])

  const timelapsePreviewApiRef = useRef(timelapsePreview)
  timelapsePreviewApiRef.current = timelapsePreview
  const timelapsePlanRef = useRef(timelapse)
  timelapsePlanRef.current = timelapse
  const frameRollForPreviewRef = useRef(frameRollDeg)
  frameRollForPreviewRef.current = frameRollDeg

  useEffect(() => {
    if (!QA_HOOKS_ENABLED) return
    qaUiRef.current = {
      terrainPhase,
      terrainProgress,
      terrainReady,
      terrainUnlocked,
      loaderVisible,
      reloadingRegion,
    }
  })

  useEffect(() => {
    if (!QA_HOOKS_ENABLED) return
    const api: QaImmersiveApi = {
      getMapView: getImmersiveView,
      setMapYaw: yaw => getImmersiveCommands()?.setYaw(yaw),
      getStripView: () => stripSessionRef.current?.review ?? stripSessionRef.current?.view ?? null,
      setLook: (yaw, pitch, rollDeg = 0) =>
        apiRef.current?.setLook(yaw, pitch, rollDeg),
      setStageFov: (vfovDeg) => apiRef.current?.setStageFov(vfovDeg),
      setProjection: (mode) => {
        setStageProjection(mode)
        setProjection(mode)
      },
      isTerrainReady: () => terrainReady,
      isCaptureReady: () => {
        if (terrainReady || terrainUnlocked) return true
        const canvas = hostRef.current?.querySelector('canvas')
        if (!canvas || canvas.width < 64 || canvas.height < 64) return false
        // Preview+ already shows textured landscape; enough for FOV QA.
        return (
          terrainPhase === 'preview' ||
          terrainPhase === 'ortho' ||
          terrainPhase === 'detail' ||
          terrainPhase === 'far' ||
          terrainPhase === 'ready' ||
          terrainProgress >= 0.3
        )
      },
      getStageVfovDeg: () => stageVfovLiveRef.current,
      getProjection: () => getStageProjection(),
      getLook: () => ({ ...lookRef.current }),
      startTimelapsePreview: (plan) => {
        const next = normalizeTimelapsePlan({
          ...timelapsePlanRef.current,
          ...plan,
        })
        setTimelapse(next)
        if (frameMode !== 'dslr') applyFrameMode('dslr')
        setFramesLocked(false)
        const fromSettings = clampFrameRollDeg(compositionFrameRollRef.current)
        compositionFrameRollRef.current = fromSettings
        savedFrameRollRef.current = fromSettings
        previewSceneRollRef.current =
          timelapseCameraRollFromFrameDeg(fromSettings)
        setFrameRollDeg(0)
        setTimelapseFrameRollDeg(0)
        const look = lookRef.current
        apiRef.current?.setLook(look.yaw, look.pitch, previewSceneRollRef.current)
        timelapsePreviewApiRef.current.start(next)
      },
      seekTimelapse: (shotIndex) => {
        timelapsePreviewApiRef.current.seek(shotIndex)
      },
      pauseTimelapse: () => {
        timelapsePreviewApiRef.current.pause()
      },
      getTimelapseStatus: () => ({ ...timelapsePreviewApiRef.current.status }),
      getCameraY: () => apiRef.current?.cameraY(),
      getCameraXZ: () => apiRef.current?.cameraXZ(),
      exitTimelapsePreview: () => endTimelapsePreviewRef.current(),
      getLocalHaloDebug: () => ({
        ...localHaloDebugRef.current,
        controls: { ...localHaloRef.current },
      }),
      setLocalHalo: (patch) =>
        patchLocalHalo(patch as Partial<LocalHaloControls>),
      setLocalHaloSource: (source) => setLocalHaloSource(source),
      setSkyLpAmount: (amount01) =>
        setLightPollutionAmount(clampLightPollutionAmount(amount01)),
      probeLocalHalo: (u, v) => localHaloProbeRef.current?.(u, v) ?? null,
      getPerf: () => qaPerfRef.current,
    }
    window.__astroQaImmersive = api
    return () => {
      if (window.__astroQaImmersive === api) delete window.__astroQaImmersive
    }
  }, [
    terrainReady,
    terrainUnlocked,
    terrainPhase,
    terrainProgress,
    projection,
    frameMode,
    patchLocalHalo,
  ])

  // Sync only when the PARENT bearing prop changes. Including pitchDeg here
  // re-applied the stale map bearing and wiped __astroSetLook / drag yaw.
  // Skip while EQ/fixed timelapse owns the look — parent bearing is stale.
  useEffect(() => {
    if (timelapsePreviewLookLockedRef.current) return
    lookRef.current = {
      yaw: bearingDeg,
      pitch: lookRef.current.pitch,
      roll: 0,
    }
    setYawDeg(bearingDeg)
    apiRef.current?.setLook(bearingDeg, lookRef.current.pitch, 0)
  }, [bearingDeg])

  useLayoutEffect(() => {
    setStageProjection(projection)
  }, [projection])

  useLayoutEffect(() => {
    apiRef.current?.setStageFov(stageVfovDeg)
  }, [stageVfovDeg])

  useEffect(() => {
    moveStepMultRef.current = moveStepMult
  }, [moveStepMult])

  useEffect(() => {
    apiRef.current?.setEyeHeight(eyeHeightM)
  }, [eyeHeightM])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const dir = MOVE_KEYS[event.key]
      const cycleSpeed =
        event.key.toLowerCase() === 'x' &&
        !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
        !event.isComposing && !event.repeat
      if (!active || (!dir && !cycleSpeed) || event.defaultPrevented) return
      if (!terrainUnlockedRef.current || stripWantedRef.current) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      if (!event.repeat && (!movePadOptIn || movePadShown)) requestCoachTip('movement')
      if (cycleSpeed) {
        setMoveStepMult(nextMoveStepMultiplier)
        return
      }
      if (keyboard.current[dir]) return
      keyboard.current[dir] = true
      setKeyHeld({ ...keyboard.current })
    }
    const onKeyUp = (event: KeyboardEvent) => {
      const dir = MOVE_KEYS[event.key]
      if (!dir || !keyboard.current[dir]) return
      keyboard.current[dir] = false
      setKeyHeld({ ...keyboard.current })
    }
    const clearKeys = () => {
      keyboard.current = emptyMoveHeld()
      pad.current = emptyMoveHeld()
      setKeyHeld(keyboard.current)
      setPointerHeld(pad.current)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', clearKeys)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', clearKeys)
      clearKeys()
    }
  }, [active, movePadOptIn, movePadShown])

  setStageProjection(projection)

  const previewRotQuarter = ((previewRenderRollDeg / 90) % 4 + 4) % 4
  const refiningVisible =
    terrainUnlocked && !terrainReady && !loaderVisible && !sceneFailure
  const haloPending = !flatTerrain && activeHalo.enabled && haloProgress !== null
  const showBuildingStatus = buildingsLoading && terrainUnlocked && !loaderVisible && !sceneFailure
  const domeLoading = terrainUnlocked && !loaderVisible && !sceneFailure &&
    (haloPending || (profileLoading && lightPollutionAmount > 0))
  const canFind = active && !!onSkyUtcChange && !timelapsePreviewActive && !stripOpen
  const poleYaw = observerLat < 0 ? 180 : 0
  const poleAltitude = Math.abs(observerLat)
  const polarAvailable = active && !stripOpen && !timelapsePreviewActive && !singlePhoto
  useLayoutEffect(() => {
    if (!polarOpen) return
    const stage = hostRef.current
    const camera = apiRef.current
    if (!polarAvailable || !stage || !camera) {
      setPolarMode('closed')
      return
    }
    const previous = { ...lookRef.current }
    const previousFov = stageVfovLiveRef.current
    const followed = targetLockedRef.current
    unlockTargetFollowRef.current()
    if (lookAnimRef.current !== null) cancelAnimationFrame(lookAnimRef.current)
    lookAnimRef.current = null
    wakeRenderLoopRef.current()
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      event.stopPropagation()
      setPolarMode('closed')
    }
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('keydown', escape, true)
      camera.setStageFov(previousFov)
      camera.setLook(previous.yaw, previous.pitch, previous.roll)
      if (followed) setTargetLocked(true)
    }
  }, [polarOpen, polarAvailable])
  const { mode, change } = alignment
  useEffect(() => {
    if (mode && (!canFind || framingsOpen)) change(null)
    else if (mode) setTargetMinimized(true)
  }, [mode, canFind, framingsOpen, change])
  const openFinder = canFind ? () => {
    onFramingsOpenChange?.(false)
    openImmersiveScenePanel(null)
    setTargetMinimized(true)
    setCelestialSearchOpen(false)
    change('date')
  } : undefined

  // Only explicit appearance edits leave the preview. Site changes can also
  // reset airglow internally and must not toggle the eye.
  const editLook = <Args extends unknown[],>(apply: (...args: Args) => void) =>
    (...args: Args) => {
      setNakedEye(false)
      apply(...args)
    }
  const sceneLookProps = {
    aurora: <AuroraSkyControl value={auroraSettings} onChange={setAuroraSettings}
      seek={timelapsePreviewActive ? undefined : onSkyUtcChange}
      lat={observerLat} lon={observerLon} utc={skyUtcMs} {...auroraForecast} />,
    water: {
      value: waterSettings,
      status: waterStatus,
      onChange: (water: WaterSettings) => {
        setWaterSettings(water)
        patchAppSettings({ immersive: { water } })
      },
    },
    quality: {
      value: terrainQuality,
      notice: qualityNotice,
      onChange: (next: TerrainQuality) => {
        patchAppSettings({
          immersive: { terrainQuality: next, terrainQualityChosen: true },
        })
        emitTerrainQualityChange(next)
        // Choosing the saved level clears the cap without changing the prop.
        if (temporaryCap && next === requestedTerrainQuality) {
          setSceneAttempt(n => n + 1)
        }
      },
    },
    landscape: {
      ...effectiveGround,
      autoSatellite,
      onAutoSatelliteChange: setAutoSatellite,
      onSaturationChange: editLook((saturation: number) => onGroundNightChange({ ...groundNight, saturation })),
      onBrightnessChange: editLook((brightness: number) => onGroundNightChange({ ...groundNight, brightness })),
      onContrastChange: editLook((contrast: number) => onGroundNightChange({ ...groundNight, contrast })),
      onTemperatureChange: editLook((temperature: number) => onGroundNightChange({ ...groundNight, temperature })),
      onTintChange: editLook((tint: number) => onGroundNightChange({ ...groundNight, tint })),
      onReset: editLook(() => onGroundNightChange()),
    },
    sky: {
      atmosphereAmount,
      moonlightEnabled,
      onMoonlightChange: editLook(setMoonlightEnabled),
      sunGlare,
      moonGlare,
      classicMoon,
      onClassicMoonChange: editLook(setClassicMoon),
      onSunGlareChange: editLook(setSunGlare),
      onMoonGlareChange: editLook(setMoonGlare),
      showTrajectories,
      onShowTrajectoriesChange: editLook(setShowTrajectories),
      airglowAuto: !airglowUserAdjusted,
      onAirglowAutoChange: editLook(setAirglowAuto),
      airglowGreen: airglowUserAdjusted ? airglowGreen : automaticGlow.airglowGreen,
      airglowRed: airglowUserAdjusted ? airglowRed : automaticGlow.airglowRed,
      airglowWaves,
      zodiacalAmount,
      lightPollutionAmount,
      starZoomSpan,
      starBrightness,
      starGlow,
      onAtmosphereAmountChange: editLook(setAtmosphereAmount),
      onAirglowGreenChange: editLook((value: number) => {
        if (!airglowUserAdjusted) {
          setAirglowRed(automaticGlow.airglowRed)
          setAirglowWaves(AIRGLOW_AUTO_WAVES)
        }
        setAirglowAuto(false)
        setAirglowGreen(value)
      }),
      onAirglowRedChange: editLook((value: number) => {
        if (!airglowUserAdjusted) {
          setAirglowGreen(automaticGlow.airglowGreen)
          setAirglowWaves(AIRGLOW_AUTO_WAVES)
        }
        setAirglowAuto(false)
        setAirglowRed(value)
      }),
      onAirglowWavesChange: editLook(setAirglowWaves),
      onZodiacalAmountChange: editLook(setZodiacalAmount),
      onLightPollutionAmountChange: editLook(setLightPollutionAmount),
      localHalo,
      onLocalHaloChange: editLook(patchLocalHalo),
      starMagLimit,
      onStarMagLimitChange: editLook(setStarMagLimit),
      onStarZoomSpanChange: editLook(setStarZoomSpan),
      onStarBrightnessChange: editLook(setStarBrightness),
      onStarGlowChange: editLook(setStarGlow),
    },
    milkyWayNeb: {
      look: milkyWayNebLook,
      onChange: editLook(patchMilkyWayNebLook),
      onReset: editLook(() => setMilkyWayNebLook(DEFAULT_MILKY_WAY_NEB_LOOK)),
    },
  }

  return (
    <div
      ref={immersiveRootRef}
      className={[
        'immersive',
        loaderVisible ? 'immersive--loading' : '',
        reloadingRegion ? 'immersive--recentering' : '',
        movePadShown ? 'immersive--move-pad' : '',
        chromeAdapted ? 'immersive--chrome-adapted' : '',
        timelapsePreviewActive ? 'immersive--tlapse-playing' : '',
        stripOpen ? 'immersive--strip' : '',
        showReview ? 'immersive--review' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {active && <LandscapeMenu onFind={openFinder} onSelectSky={object => {
        setCelestialSearchOpen(false)
        setTargetMinimized(false)
        onSelectCelestial(object)
      }} />}
      {canFind && (
        <AlignmentFinder
          controls={alignment} landmark={landmark} skySearchOpen={celestialSearchOpen}
          onSearchSky={() => { openImmersiveScenePanel(null); setCelestialSearchOpen(true) }}
          siteKey={[selectedCelestial?.id, landmark?.lat, landmark?.lon, observerLat, observerLon, eyeHeightM, flatTerrain, terrainQuality].join('|')}
          isPhone={isPhone} railWidthPx={railWidthPx} onRailWidthChange={onRailWidthChange}
          object={selectedCelestial ?? null} utcMs={skyUtcMs} lat={observerLat} lon={observerLon}
          flat={flatTerrain}
          terrainPending={!terrainReady || reloadingRegion || targetPending}
          targetPending={targetPending}
          terrainProgress={terrainProgress}
          terrainFailed={!!sceneFailure}
          onWindowChange={showAlignmentWindow}
          getSite={getAlignmentSite}
          onPreview={(utc) => {
            if (!landmark) return
            if (isPhone) change(null)
            setTargetMinimized(true)
            setCelestialSearchOpen(false)
            setLandscapeTarget({ ...landmark, locked: true })
            onSkyUtcChange?.(utc)
          }}
        />
      )}
      <div
        className={
          previewRotQuarter === 0
            ? 'immersive__stage'
            : `immersive__stage immersive__stage--rot${previewRotQuarter}`
        }
      >
        <div ref={hostRef} className="immersive__canvas" />
        {polarOpen && (
          <div className="polar-view" role="dialog" aria-label={t('polar.title')}>
            <PolarAlignment ref={polarCamera} lat={observerLat} showLandmarks={polarMode === 'landmarks'}
              toggleLandmarks={() => setPolarMode(polarMode === 'landmarks' ? 'open' : 'landmarks')}
              host={hostRef} profile={reviewProfile} flat={flatTerrain}
              center={() => apiRef.current?.setLook(poleYaw, poleAltitude)}
              close={() => setPolarMode('closed')} />
          </div>
        )}
        <div ref={tripodLayer} className="shot-tripods" />
        {pickedSites && active && <TripodShots sites={pickedSites} activeId={selectedShot?.id}
          close={() => setPickedSites(null)} pick={onPickTripodShot} />}
        {!stripOpen && !drawFrame && !timelapsePreviewActive && (
          <TripodMarker
            pitchDeg={pitchDeg}
            yawDeg={yawDeg}
            lockedYawDeg={framesLocked ? frameYaw : null}
            stageVfovDeg={stageVfovDeg}
          />
        )}
        <PanoStripOverlay
          ref={stripOverlayRef}
          visible={stripOpen}
        />
        {drawFrame && frameMode==='pano' && !showReview && <PanoDraw
          width={size.w} height={size.h} yaw={yawDeg} pitch={pitchDeg} fov={stageVfovDeg}
          hFov={optical.h} vFov={optical.v} plan={drawingPlan} orientation={orientation}
          initialCenter={drawFrame === 'reframe' ? {yaw:frameYaw,pitch:framePitch} : undefined}
          close={()=>setDrawFrame(null)} apply={({columns,rows,yaw,pitch,composition,extent})=>{
            setLockLook({yaw,pitch})
            apiRef.current?.setLook(yaw,pitch,0)
            setFramesLocked(true)
            setFollowPano(false)
            const next={...drawingPlan,columns,rows,optimization:undefined}
            const editor=drawingPlan.editor
            const updated = {...next,editor:editor && {...editor,composition,crop:undefined,
              geometry:geometryKey(next,optical.h,optical.v,pitch),
              pitch:isCyclic(editor.projection)&&!isOblique(editor.projection)?0:Math.max(-90,Math.min(90,editor.pitch+pitch-framePitch))}}
            applyPanorama({...updated,drawnFrame:{...extent,geometry:frameKey(updated,optical.h,optical.v,pitch)}})
            if (drawFrame !== 'reframe') drawFrame.onApplied()
            setDrawFrame(null)
          }}/>}
        {!drawFrame && !showReview && <PhotoFrameOverlay
          endpointsOnly={endpointsOnly}
          motionPath={track ?? (editingMotion?.active && motion ? {
            ...motion, [editingMotion.active]: { yaw: yawDeg, pitch: pitchDeg },
          } : motion)}
          motionFrames={departure && trackEnd ? [
            { ...departure, roll: pinned?.roll ?? frameRollDeg, label: t('viewfinder.tlapse.start'), endpoint: 'start' as const },
            { ...trackEnd, roll: frameRollDeg - trackEnd.cameraRoll, label: t('viewfinder.tlapse.end'), endpoint: 'end' as const },
          ].filter(frame => !pinned || frame.endpoint === 'start') : motion && (editingMotion || endpointsOnly) ? [
              { ...motion.start, label: t('viewfinder.tlapse.start'), endpoint: 'start' as const },
              { ...motion.end, label: t('viewfinder.tlapse.end'), endpoint: 'end' as const },
            ].filter(frame => frame.endpoint !== editingMotion?.active) : undefined}
          stripView={stripOpen ? stripFrameView : null}
          stageW={size.w}
          stageH={size.h}
          orientation={orientation}
          frameMode={frameMode}
          stageVfovDeg={stageVfovDeg}
          opticalVfovDeg={optical.v}
          opticalHfovDeg={optical.h}
          panorama={manualPreview ?? activePanorama}
          frameRollDeg={pinned && arrival ? pinned.roll - arrival.cameraRoll : frameRollDeg + timelapseFrameRollDeg}
          hideGrid={timelapsePreviewActive}
          compositionGuide={
            frameMode === 'dslr' ? compositionGuide : 'off'
          }
          outsideDimOpacity={timelapsePreviewActive ? 0.72 : 0.28}
          worldLock={{
            // Preview look tracks the sequence — keep the sensor FOV centered
            // (follow frame). A retained landscape lock projects off-screen as
            // equatorial shots advance.
            locked: !!arrival || (framesLocked && !manualPreview && !timelapsePreviewActive),
            lockYawDeg: arrival?.yaw ?? lockLook.yaw,
            lockPitchDeg: arrival?.pitch ?? lockLook.pitch,
            lookYawDeg: yawDeg,
            lookPitchDeg: pitchDeg,
          }}
        />}
        {showReview && <PanoReview geometry={reviewGeometry} width={size.w} height={size.h}
          omitted={omissions} interval={timelapse.intervalS} pose={timelapse.poseS}
          lat={observerLat} lon={observerLon} focal={focalMm} utc={skyUtcMs} profile={stripProfile} onSimulate={simulateTime}
          saved={savedEditor} onView={presentReview} onClose={() => setPreferStrip(false)}
          onApply={(omitted, draft, reframe) => {
            setFollowPano(false)
            if (draft.composition) {
              const {yaw,low,high}=draft.composition.target
              const pitch=(low+high)/2
              setLockLook({yaw,pitch})
              setFramesLocked(false)
              apiRef.current?.setLook(yaw,pitch,0)
            } else if (omitted.length) {
              setLockLook({ yaw: frameYaw, pitch: framePitch })
              setFramesLocked(true)
            }
            chooseStripProjection(draft.projection)
            applyPanorama({ ...panorama, showNumbers: panorama.showNumbers || !!omitted.length,
              editor: { ...draft, geometry: planKey },
              optimization: omitted.length ? { geometry: planKey, omitted } : undefined })
            setPreferStrip(false)
            if(reframe)setDrawFrame('reframe')
          }} />}
      </div>

      <ViewBearingHud
        stripView={stripOpen ? stripFrameView : null}
        bearingDeg={yawDeg}
        altitudeMslM={observerElevation + eyeHeightM}
        altitudeAriaLabel={t('immersive.altAria', {
          m: Math.round(observerElevation + eyeHeightM),
        })}
      />
      {sceneFailure ? (
        <div className="immersive__graphics-error" role="alert">
          <div className="immersive__loader-card">
            <p>{t(`immersive.terrain.${sceneFailure}`)}</p>
            <button type="button" onClick={() => setSceneAttempt(n => n + 1)}>
              {t('immersive.terrain.retryScene')}
            </button>
            <button type="button" onClick={onExit}>{t('immersive.exit')}</button>
          </div>
        </div>
      ) : loaderVisible ? (
        <div
          className={`immersive__loader${terrainReady || terrainUnlocked ? ' immersive__loader--done' : ''}${terrainUnlocked ? ' immersive__loader--upgrading' : ''}`}
          role="status"
          aria-live="polite"
          aria-busy={!terrainReady}
        >
          <div className="immersive__loader-stack">
            <div className="immersive__loader-card">
              <div className="immersive__loader-header">
                <div className="immersive__loader-heading">
                  <p className="immersive__loader-eyebrow">
                    {t('immersive.terrain.eyebrow')}
                    {' · '}
                    {t('immersive.terrain.qualityLine', {
                      quality: t(`terrainQuality.level.${terrainQuality}`),
                      mb: String(getApproxTerrainDownloadMb(terrainQuality)),
                    })}
                  </p>
                  <p className="immersive__loader-phase">
                    {terrainReady
                      ? t('immersive.terrain.ready')
                      : terrainPhase === 'dem' && terrainDemFromCache
                        ? t('immersive.terrain.cache')
                        : terrainPhaseLabel(terrainPhase)}
                  </p>
                  <p className="immersive__loader-detail">
                    {terrainReady
                      ? t('immersive.terrain.detailReady')
                      : reloadingRegion
                        ? t('immersive.terrain.detailTravel')
                        : terrainUnlocked
                        ? t('immersive.terrain.detailRefine')
                        : t('immersive.terrain.detailBuild')}
                    {` ${t('immersive.terrain.bytesReceived', {
                      mb: formatMegabytes(netBytes, t('immersive.terrain.mbUnit')),
                    })}`}
                  </p>
                </div>
                <p className="immersive__loader-pct">
                  {Math.round(terrainProgress * 100)}
                  <span className="immersive__loader-pct-unit">%</span>
                </p>
              </div>
              <LoaderProgress
                progress={terrainProgress}
                label={t('immersive.terrain.eyebrow')}
                active={!terrainReady}
              />
            </div>
            {loaderTip ? (
              <div
                key={loaderTipKey}
                className="immersive__loader-card immersive__loader-tip-card"
                aria-hidden="true"
              >
                <p className="immersive__loader-tip">
                  <span className="immersive__loader-tip-label">
                    {t('immersive.tipLabel')}
                  </span>
                  {loaderTip}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {import.meta.env.DEV && localHalo.viirsGround && localHaloProbe ? (
        <div className="local-halo-probe" role="status">
          {localHaloProbe.split('\n').map((line, i) => (
            <div
              key={line}
              className={i === 1 ? 'local-halo-probe__value' : undefined}
            >
              {line}
            </div>
          ))}
        </div>
      ) : null}
      {active && inspection && <TelescopeInspector observation={inspection} onClose={() => setInspection(null)} />}
      <div className="moon-preview-pitch-stack">
        <ViewPitchHud pitchDeg={pitchDeg} stageVfovDeg={stageVfovDeg} stripView={stripOpen ? stripFrameView : null} viewportHeight={size.h} />
      </div>

      <div
        className="moon-preview-hud-tools"
        role="toolbar"
        aria-label={t('immersive.toolbar.sky')}
      >
        <div className="moon-preview-hud-tools__group">
          <button
            type="button"
            className={nakedEye ? 'moon-preview-hud-tool is-active' : 'moon-preview-hud-tool'}
            aria-pressed={nakedEye}
            title={t('immersive.layer.nakedEye')}
            aria-label={t('immersive.layer.nakedEye')}
            onClick={() => setNakedEye(v => !v)}
          >
            <NakedEyeIcon />
          </button>
        </div>
        {frameMode === 'dslr' || frameMode === 'pano' ? (
          <div
            className="moon-preview-hud-tools__group"
            role="group"
            aria-label={t('immersive.toolbar.framing')}
          >
            <button
              type="button"
              className={
                framesLocked
                  ? 'moon-preview-hud-tool is-active'
                  : 'moon-preview-hud-tool'
              }
              aria-pressed={framesLocked}
              disabled={timelapsePreviewActive}
              data-frame-lock
              title={
                framesLocked
                  ? t('immersive.lock.unlockTitle')
                  : t('immersive.lock.lockTitle')
              }
              aria-label={
                framesLocked
                  ? t('immersive.lock.unlock')
                  : t('immersive.lock.lock')
              }
              onClick={() => {
                if(composed){
                  if(followPano){
                    const {yaw,pitch}=lookRef.current
                    setPanorama(aimPanorama(panorama,yaw,pitch))
                  }
                  setFollowPano(!followPano)
                  return
                }
                if (framesLocked) {
                  setFramesLocked(false)
                  return
                }
                const look = lookRef.current
                setLockLook({ yaw: look.yaw, pitch: look.pitch })
                setFramesLocked(true)
              }}
            >
              <FrameLockIcon open={!framesLocked} />
            </button>
            <button
              type="button"
              className="moon-preview-hud-tool"
              disabled={!framesLocked || timelapsePreviewActive}
              title={t('immersive.lock.recenter')}
              aria-label={t('immersive.lock.recenter')}
              onClick={() => {
                const yaw=frameYaw, pitch=framePitch
                lookRef.current = { yaw, pitch, roll: 0 }
                setYawDeg(yaw)
                setPitchDeg(pitch)
                apiRef.current?.setLook(yaw, pitch, 0)
              }}
            >
              <FrameRecenterIcon />
            </button>
            {frameMode === 'dslr' && (
              <button
                type="button"
                className={
                  frameMode === 'dslr' && compositionGuide !== 'off'
                    ? 'moon-preview-hud-tool is-active'
                    : 'moon-preview-hud-tool'
                }
                aria-pressed={frameMode === 'dslr' && compositionGuide !== 'off'}
                disabled={frameMode !== 'dslr'}
                title={
                  frameMode !== 'dslr'
                    ? t('immersive.guide.photoOnly')
                    : t('immersive.guide.cycle', {
                        label: compositionGuideLabel(compositionGuide),
                      })
                }
                aria-label={
                  frameMode !== 'dslr'
                    ? t('immersive.guide.photoOnly')
                    : t('immersive.guide.cycle', {
                        label: compositionGuideLabel(compositionGuide),
                      })
                }
                onClick={() =>
                  setCompositionGuide((mode) => nextCompositionGuideMode(mode))
                }
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <rect
                    x="2.5"
                    y="2.5"
                    width="11"
                    height="11"
                    rx="1"
                    stroke="currentColor"
                    strokeWidth="1.3"
                  />
                  <path
                    d="M2.5 6.17H13.5M2.5 9.83H13.5M6.17 2.5V13.5M9.83 2.5V13.5"
                    stroke="currentColor"
                    strokeWidth="1.15"
                  />
                </svg>
              </button>
            )}
          </div>
        ) : null}
        <div
          className="moon-preview-hud-tools__group"
          role="group"
          aria-label={t('immersive.layersAria')}
        >
          <button
            type="button"
            className={
              showMilkyWay
                ? 'moon-preview-hud-tool is-active'
                : 'moon-preview-hud-tool'
            }
            aria-pressed={showMilkyWay}
            aria-busy={milkyStatus === 'loading'}
            title={milkyStatus === 'ready' ? t('immersive.layer.milkyWay') :
              milkyStatus === 'loading' ? t('immersive.layer.milkyLoading') : t('immersive.layer.milkyMissing')}
            aria-label={t('immersive.layer.milkyWay')}
            onClick={() => setShowMilkyWay((v) => !v)}
          >
            <MilkyWayIcon />
          </button>
          <button
            type="button"
            className={
              activeSky.showConstellations
                ? 'moon-preview-hud-tool is-active'
                : 'moon-preview-hud-tool'
            }
            aria-pressed={activeSky.showConstellations}
            title={t('immersive.layer.constellations')}
            aria-label={t('immersive.layer.constellations')}
            onClick={() => {
              if (polarMode === 'landmarks') setPolarMode('open')
              setShowConstellations(!activeSky.showConstellations)
            }}
          >
            <ConstellationsIcon />
          </button>
          <button
            type="button"
            className={
              showCelestialGrid
                ? 'moon-preview-hud-tool is-active'
                : 'moon-preview-hud-tool'
            }
            aria-pressed={showCelestialGrid}
            title={t('immersive.layer.radec')}
            aria-label={t('immersive.layer.radec')}
            onClick={() => setShowCelestialGrid((v) => !v)}
          >
            <RaDecGridIcon />
          </button>
          <button
            type="button"
            className={
              showAzimuthGrid
                ? 'moon-preview-hud-tool is-active'
                : 'moon-preview-hud-tool'
            }
            aria-pressed={showAzimuthGrid}
            title={t('immersive.layer.az')}
            aria-label={t('immersive.layer.az')}
            onClick={() => setShowAzimuthGrid((v) => !v)}
          >
            <AzimuthGridIcon />
          </button>

        </div>
      </div>

      <div className="immersive__top-bar" inert={!!drawFrame}>
        <ViewfinderCaptureCapsule
          onReframe={() => setDrawFrame('reframe')}
          onDraw={(plan, onApplied) => setDrawFrame({ plan, onApplied })}
          onReview={() => {setDrawFrame(null);setPreferStrip(true)}}
          compact={chromeCompact}
          focalMm={focalMm}
          orientation={orientation}
          frameRollDeg={frameRollDeg}
          sensorFormat={sensorFormat}
          frameMode={frameMode}
          panorama={activePanorama}
          timelapse={timelapse}
          onSeekTime={onSkyUtcChange}
          railScene={{
            setTripodHeight: setEyeHeightM,
            ground: (east, north) => apiRef.current?.railGround(east, north) ?? -eyeHeightM,
            render: (railView, output) => { renderThumbRef.current?.({ ...sequenceLens.current, railView, output }) },
          }}
          onMotionView={(aim, east, north, up, guides) => {
            setEditingMotion(guides)
            setFramesLocked(false)
            apiRef.current?.setRail(east, north, up)
            apiRef.current?.setLook(aim.yaw, aim.pitch, lookRef.current.roll)
          }}
          timelapseSite={{
            lat: observerLat, lon: observerLon, utcMs: skyUtcMs, eyeHeightM,
            yaw: yawDeg, pitch: pitchDeg,
          }}
          opticalHFovDeg={optical.h}
          opticalVFovDeg={optical.v}
          framingYawDeg={frameYaw}
          framingPitchDeg={framePitch}
          onFocalMmChange={setFocalMm}
          onOrientationChange={setOrientation}
          onFrameRollChange={(deg) => setFrameRollDeg(clampFrameRollDeg(deg))}
          onSensorFormatChange={setSensorFormat}
          onFrameModeChange={applyFrameMode}
          onManualPreview={setManualPreview}
          onPanoramaChange={next=>{
            if(manualPreview || (composed && !next.editor)){setFollowPano(false);setFramesLocked(false)}
            applyPanorama(next)
          }}
          onTimelapseChange={setTimelapse}
          onStartTimelapsePreview={() => {
            if (frameMode !== 'dslr') applyFrameMode('dslr')
            // Sensor overlay must follow the camera during preview playback.
            setFramesLocked(false)
            // Photo frame roll → same angle as camera roll so cadre + paysage
            // turn together (do NOT snap/level — keep the composed angle).
            const fromSettings = clampFrameRollDeg(frameRollDeg)
            compositionFrameRollRef.current = fromSettings
            savedFrameRollRef.current = fromSettings
            previewSceneRollRef.current =
              timelapseCameraRollFromFrameDeg(fromSettings)
            setFrameRollDeg(0)
            setTimelapseFrameRollDeg(0)
            const look = lookRef.current
            apiRef.current?.setLook(
              look.yaw,
              look.pitch,
              previewSceneRollRef.current,
            )
            timelapsePreview.start(timelapse)
          }}
          timelapsePreviewPlaying={timelapsePreviewActive}
          onTimelapseSettingsOpenChange={onTimelapseSettingsOpenChange}
          selectedCelestial={selectedCelestial}
        />
        <div className="immersive__top-bar__tools">
        <div className="celestial-dock">
          <button
            type="button"
            className={
              celestialSearchOpen || selectedCelestial
                ? 'celestial-dock__toggle is-active'
                : 'celestial-dock__toggle'
            }
            data-celestial-search-toggle=""
            aria-pressed={celestialSearchOpen}
            aria-expanded={celestialSearchOpen || (!!selectedCelestial && !targetMinimized)}
            aria-label={searchLabel}
            title={searchLabel}
            onClick={() => {
              if (!celestialSearchOpen) openImmersiveScenePanel(null)
              if (restoreTarget) setTargetMinimized(false)
              else setCelestialSearchOpen(!celestialSearchOpen)
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle
                cx="11"
                cy="11"
                r="6.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path
                d="m16 16 4.5 4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <CelestialSearchPanel
            horizon={reviewProfile} elevationM={observerElevation}
            railWidthPx={railWidthPx}
            onRailWidthChange={onRailWidthChange}
            startWithEvents={startWithEvents}
            meteors={meteorControl}
            onEvent={()=>{
              unlockTargetFollowRef.current()
              if (lookAnimRef.current!==null) cancelAnimationFrame(lookAnimRef.current)
              onSelectCelestial(null)
            }}
            open={celestialSearchOpen}
            onOpenChange={setCelestialSearchOpen}
            selectedId={selectedCelestial?.id ?? null}
            onSelect={onSelectCelestial}
          />
          {selectedCelestial && !targetMinimized && !celestialSearchOpen ? (
            <CelestialTargetCard
              object={selectedCelestial}
              date={date}
              playheadUtcMs={skyUtcMs}
              lat={observerLat}
              lon={observerLon}
              elevationM={observerElevation}
              canCenter
              targetLocked={targetLocked}
              onMinimize={() => setTargetMinimized(true)}
              onInspect={setInspection}
              onFind={openFinder}
              onClose={() => onSelectCelestial(null)}
              onToggleTargetLock={() => {
                if (targetLocked) {
                  setTargetLocked(false)
                  return
                }
                const pos = objectHorizontalAt(
                  selectedCelestial,
                  observerLat,
                  observerLon,
                  observerElevation,
                  skyUtcMs,
                )
                if (!pos) return
                if (Math.abs(pos.altitudeDeg) > LOOK_PITCH_MAX) return
                unlockLandscape()
                // Aim now; the skyUtc effect keeps following while locked.
                const targetYaw = ((pos.azimuthDeg % 360) + 360) % 360
                const targetPitch = Math.max(
                  LOOK_PITCH_MIN,
                  Math.min(LOOK_PITCH_MAX, pos.altitudeDeg),
                )
                if (lookAnimRef.current != null) {
                  window.cancelAnimationFrame(lookAnimRef.current)
                  lookAnimRef.current = null
                }
                apiRef.current?.setLook(targetYaw, targetPitch)
                setTargetLocked(true)
              }}
              onCenter={() => {
                unlockLandscape()
                const pos = objectHorizontalAt(
                  selectedCelestial,
                  observerLat,
                  observerLon,
                  observerElevation,
                  skyUtcMs,
                )
                if (!pos) return
                if (Math.abs(pos.altitudeDeg) > LOOK_PITCH_MAX) return

                const targetYaw = ((pos.azimuthDeg % 360) + 360) % 360
                const targetPitch = Math.max(
                  LOOK_PITCH_MIN,
                  Math.min(LOOK_PITCH_MAX, pos.altitudeDeg),
                )
                const from = lookRef.current
                if (lookAnimRef.current != null) {
                  window.cancelAnimationFrame(lookAnimRef.current)
                  lookAnimRef.current = null
                }

                if (prefersReducedMotion()) {
                  apiRef.current?.setLook(targetYaw, targetPitch)
                  return
                }

                const start = performance.now()
                const duration = 700
                const deltaYaw = shortestYawDelta(from.yaw, targetYaw)
                const deltaPitch = targetPitch - from.pitch
                const tick = (now: number) => {
                  const t = Math.min(1, (now - start) / duration)
                  const eased = 1 - (1 - t) ** 3
                  const yaw = from.yaw + deltaYaw * eased
                  const pitch = from.pitch + deltaPitch * eased
                  apiRef.current?.setLook(yaw, pitch)
                  if (t < 1) {
                    lookAnimRef.current = window.requestAnimationFrame(tick)
                  } else {
                    lookAnimRef.current = null
                    apiRef.current?.setLook(targetYaw, targetPitch)
                  }
                }
                lookAnimRef.current = window.requestAnimationFrame(tick)
              }}
            />
          ) : null}
        </div>
        {toolbarExtras}
        {onFramingsOpenChange ? (
          <button
            type="button"
            className={
              framingsOpen
                ? 'immersive__framings-btn is-active'
                : 'immersive__framings-btn'
            }
            aria-expanded={framingsOpen}
            aria-controls="framings-rail"
            title={t('immersive.framings')}
            aria-label={t('immersive.framings')}
            onClick={() => onFramingsOpenChange(!framingsOpen)}
          >
            <span className="immersive__framings-btn__glyph" aria-hidden="true">
              <FramingsFocusIcon size={18} beacon />
            </span>
          </button>
        ) : null}
        {movePadOptIn && !movePadSuppressed && !stripOpen ? (
          <button
            type="button"
            className={
              movePadOpen
                ? 'celestial-dock__toggle immersive__move-toggle is-active'
                : 'celestial-dock__toggle immersive__move-toggle'
            }
            aria-pressed={movePadOpen}
            aria-label={
              movePadOpen
                ? t('immersive.move.toggleHide')
                : t('immersive.move.toggle')
            }
            title={
              movePadOpen
                ? t('immersive.move.toggleHide')
                : t('immersive.move.toggle')
            }
            onClick={() => {
              setCelestialSearchOpen(false)
              setMovePadOpen((v) => !v)
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2v20" />
              <path d="m15 19-3 3-3-3" />
              <path d="m19 9 3 3-3 3" />
              <path d="M2 12h20" />
              <path d="m5 9-3 3 3 3" />
              <path d="m9 5 3-3 3 3" />
            </svg>
          </button>
        ) : null}
        {chromeCompact ? (
          <>
            <ViewfinderWeatherControl
              open={weatherPanelOpen}
              onOpenChange={setWeatherPanelOpen}
              preparing={weatherActivation !== null}
              manual={weatherSettings}
              weather={weatherControls}
              onWeatherChange={setWeather}
              forecastStatus={weatherForecastStatus}
              forecast={
                weatherForecast
                  ? {
                      timezone: 'UTC',
                      utcOffsetSeconds: weatherForecast.utcOffsetSeconds,
                      hours: weatherForecast.hours,
                    }
                  : null
              }
              playheadUtcMs={skyUtcMs}
              onHourSelect={(utcMs) => {
                if (onSkyUtcChange) onSkyUtcChange(utcMs)
                else apiRef.current?.setSkyUtc(utcMs)
              }}
            />
            <ViewfinderSceneSettingsControl
              iconOnly
              flatTerrain={flatTerrain}
              {...sceneLookProps}
            />
          </>
        ) : (
          <div
            className="immersive__tool-capsule"
            role="group"
            aria-label={t('immersive.toolCapsuleAria')}
          >
            <ViewfinderWeatherControl
              open={weatherPanelOpen}
              onOpenChange={setWeatherPanelOpen}
              preparing={weatherActivation !== null}
              manual={weatherSettings}
              weather={weatherControls}
              onWeatherChange={setWeather}
              forecastStatus={weatherForecastStatus}
              forecast={
                weatherForecast
                  ? {
                      timezone: 'UTC',
                      utcOffsetSeconds: weatherForecast.utcOffsetSeconds,
                      hours: weatherForecast.hours,
                    }
                  : null
              }
              playheadUtcMs={skyUtcMs}
              onHourSelect={(utcMs) => {
                if (onSkyUtcChange) onSkyUtcChange(utcMs)
                else apiRef.current?.setSkyUtc(utcMs)
              }}
            />
            <ViewfinderSceneSettingsControl
              flatTerrain={flatTerrain}
              {...sceneLookProps}
            />
          </div>
        )}
        <ForegroundTools store={foreground} phone={isPhone} share={onShareView}
          onPolar={polarAvailable ? () => { change(null); setPolarMode('open') } : undefined}
          disabled={!active || timelapsePreviewActive || !!singlePhoto}
          onOpen={() => {
            onFramingsOpenChange?.(false)
            openImmersiveScenePanel(null)
            setCelestialSearchOpen(false)
            setTargetMinimized(true)
            setMovePadOpen(false)
          }} />
        <button
          type="button"
          className="immersive__exit"
          onClick={onExit}
          title={t('immersive.exit')}
          aria-label={t('immersive.exit')}
        >
          <CompactCloseIcon size={16} />
        </button>
        </div>
      </div>

      {active && frameMode === 'dslr' && cadrageSaveMode === 'dslr' && !timelapsePreviewActive && (
        <PhotoShutter width={size.w} height={size.h}
          focal={focalMm}
          aperture={photoApertureChosen ? photoAperture : undefined}
          pose={photoPoseChosen ? photoPoseS : undefined}
          capture={() => {
            setPhotoSource(undefined)
            setPhotoTrails(true)
            setSinglePhoto({ yaw: frameYaw, pitch: framePitch, roll: frameRollDeg })
          }} />
      )}
      {singlePhoto && (
        <TimelapsePhoto plan={reviewPlan} focal={focalMm}
          source={photoSource}
          onPoseChange={value => {
            setPhotoPoseS(value)
            setPhotoPoseChosen(true)
          }}
          onApertureChange={value => {
            setPhotoAperture(value)
            setPhotoApertureChosen(true)
          }}
          crop={cropFactor} trails={photoTrails} onTrailsChange={setPhotoTrails}
          terrainDepth={(u,v) => terrainDepth.current(u,v)}
          focused={focusedPhoto} onFocus={setFocusPass} onTracking={setPhotoTracked}
          skyFrame={{ lat: observerLat, yaw: singlePhoto.yaw, pitch: singlePhoto.pitch,
            roll: singlePhoto.roll, stereo: false, vfov: optical.v }}
          npf={npfLimits(reviewPlan, {
            lat: observerLat, crop: cropFactor, orientation, focalMm,
            frameRollDeg: singlePhoto.roll,
          }, singlePhoto)}
          close={() => { photoRequest.current = null; setSinglePhoto(null) }} />
      )}
      {timelapsePreviewActive ? (
        <TimelapsePreviewHud
          renderFrame={renderSequenceFrame}
          fps={timelapse.playbackFps}
          aspect={Math.tan(optical.h * Math.PI / 360) / Math.tan(optical.v * Math.PI / 360)}
          phase={timelapsePreview.status.phase}
          shotIndex={timelapsePreview.status.shotIndex}
          shotCount={timelapsePreview.status.shotCount}
          renderRollDeg={previewRenderRollDeg}
          onPause={timelapsePreview.pause}
          onResume={timelapsePreview.resume}
          onStop={timelapsePreview.stop}
          onReplay={timelapsePreview.replay}
          onExit={endTimelapsePreview}
          onSeek={timelapsePreview.seek}
          onOpenSettings={() => {
            endTimelapsePreview()
            window.dispatchEvent(new Event(OPEN_TIMELAPSE_SETTINGS_EVENT))
          }}
          onRotateRender={() => {
            setPreviewRenderRollDeg((deg) => (deg + 90) % 360)
          }}
        />
      ) : null}

      {!stripOpen ? <div className="move-stack">
        <div className="eye-height">
          <div
            className="eye-height__stepper"
            role="group"
            aria-labelledby="eye-height-label"
          >
            <button
              type="button"
              className="eye-height__btn eye-height__btn--raise"
              aria-label={t('immersive.eye.raise', {
                cm: EYE_HEIGHT_STEP_M * 100,
              })}
              onClick={() => {
                setEyeHeightDraft(null)
                setEyeHeightM((h) =>
                  clampEyeHeightM(
                    Math.round((h + EYE_HEIGHT_STEP_M) * 100) / 100,
                  ),
                )
              }}
            >
              +
            </button>
            <button
              type="button"
              className="eye-height__btn eye-height__btn--lower"
              aria-label={t('immersive.eye.lower', {
                cm: EYE_HEIGHT_STEP_M * 100,
              })}
              disabled={eyeHeightM <= EYE_HEIGHT_MIN_M}
              onClick={() => {
                setEyeHeightDraft(null)
                setEyeHeightM((h) =>
                  clampEyeHeightM(
                    Math.round((h - EYE_HEIGHT_STEP_M) * 100) / 100,
                  ),
                )
              }}
            >
              −
            </button>
          </div>
          <div className="eye-height__info">
            <span className="eye-height__label" id="eye-height-label">
              {t('immersive.eye.label')}
            </span>
            <div className="eye-height__field">
              <input
                className="eye-height__input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={
                  eyeHeightDraft ?? formatEyeHeightDisplay(eyeHeightM)
                }
                aria-label={t('immersive.eye.aria')}
                onChange={(event) => {
                  setEyeHeightDraft(event.target.value)
                }}
                onBlur={() => {
                  if (eyeHeightDraft == null) return
                  const parsed = Number(
                    eyeHeightDraft.trim().replace(',', '.'),
                  )
                  setEyeHeightDraft(null)
                  if (!Number.isFinite(parsed)) return
                  setEyeHeightM(clampEyeHeightM(parsed))
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur()
                  } else if (event.key === 'Escape') {
                    setEyeHeightDraft(null)
                    event.currentTarget.blur()
                  }
                }}
              />
              <span className="eye-height__unit" aria-hidden="true">
                m
              </span>
            </div>
          </div>
        </div>

        <div
          className="move-pad"
          data-tour-anchor="move-pad"
          onPointerDown={(event) => {
            if (terrainUnlocked && event.target instanceof Element && event.target.closest('button')) {
              requestCoachTip('movement')
            }
          }}
          role="group"
          aria-label={t('immersive.move.group', {
            m: MOVE_BASE_SPEED_MPS * moveStepMult,
          })}
        >
          {MOVE_DIRS.map((dir) => {
            const down = keyHeld[dir] || pointerHeld[dir]
            return (
              <button
                key={dir}
                type="button"
                className={
                  down
                    ? `move-pad__key move-pad__key--${dir} is-down`
                    : `move-pad__key move-pad__key--${dir}`
                }
                aria-label={t(`immersive.move.${dir}`)}
                aria-keyshortcuts={`Arrow${dir === 'up' ? 'Up' : dir === 'down' ? 'Down' : dir === 'left' ? 'Left' : 'Right'}`}
                aria-pressed={down}
                disabled={!terrainUnlocked}
                onPointerDown={(event) => {
                  if (!terrainUnlockedRef.current) return
                  event.preventDefault()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  pad.current[dir] = true
                  setPointerHeld({ ...pad.current })
                }}
                onLostPointerCapture={() => {
                  pad.current[dir] = false
                  setPointerHeld({ ...pad.current })
                }}
              >
                <MoveArrow dir={dir} />
              </button>
            )
          })}
          <button
            type="button"
            className={
              moveStepMult > 1
                ? 'move-pad__key move-pad__key--speed is-boosted'
                : 'move-pad__key move-pad__key--speed'
            }
            disabled={!terrainUnlocked}
            aria-keyshortcuts="X"
            title={t('immersive.move.stepAria', {
              m: MOVE_BASE_SPEED_MPS * moveStepMult,
              mult: moveStepMult,
              next: nextMoveStepMultiplier(moveStepMult),
            })}
            aria-label={t('immersive.move.stepAria', {
              m: MOVE_BASE_SPEED_MPS * moveStepMult,
              mult: moveStepMult,
              next: nextMoveStepMultiplier(moveStepMult),
            })}
            onClick={() => setMoveStepMult(nextMoveStepMultiplier)}
          >
            {t('immersive.move.stepBadge', { mult: moveStepMult })}
          </button>
        </div>
      </div> : null}

      <div className="immersive__hint">
        {refiningVisible && (
          <span className="immersive__refining" role="status">
            {t('immersive.terrain.refining', {
              pct: String(Math.round(terrainProgress * 100)),
            })}
          </span>
        )}
        {domeLoading && (
          <span className="immersive__refining immersive__refining--halo" role="status">
            {haloPending && haloProgress > 0
              ? t('immersive.terrain.haloComputing', { pct: String(haloProgress) })
              : t('immersive.terrain.domeLoading')}
          </span>
        )}
        {targetPhase === 'loading' && (
          <span className="immersive__refining" role="status">
            {t('immersive.terrain.targetLoading')}
          </span>
        )}
        {showBuildingStatus && (
          <span className="immersive__refining" role="status">
            {t('immersive.terrain.buildingsLoading')}
          </span>
        )}
        {refiningVisible || domeLoading || targetPending || showBuildingStatus ? null : stripOpen ? (
          <>
            <span>
              {t(isPhone ? 'immersive.hint.zoomTouch' : 'immersive.hint.zoom')}
            </span>
            <span>
              {t(isPhone ? 'immersive.hint.lookTouch' : 'immersive.hint.look')}
            </span>
            <span>{t('immersive.hint.focal')}</span>
          </>
        ) : (
          <>
            <span>
              {t(isPhone ? 'immersive.hint.zoomTouch' : 'immersive.hint.zoom')}
            </span>
            <span>
              {t(isPhone ? 'immersive.hint.lookTouch' : 'immersive.hint.look')}
            </span>
            <span>
              {t(
                isPhone ? 'immersive.hint.arrowsTouch' : 'immersive.hint.arrows',
              )}
            </span>
            <span>{t('immersive.hint.focal')}</span>
            {terrainLabel ? (
              <span>{t(terrainLabel.key, terrainLabel.params)}</span>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

function formatEyeHeightDisplay(meters: number): string {
  const safe = clampEyeHeightM(meters)
  const tenths = Math.round(safe * 10)
  if (Math.abs(safe * 10 - tenths) < 1e-6) return (tenths / 10).toFixed(1)
  return String(safe)
}

function MoveArrow({ dir }: { dir: MoveDir }) {
  const turn = dir === 'right' ? 90 : dir === 'down' ? 180 : dir === 'left' ? 270 : 0
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M8 3.2 12.2 8.4H9.4V12.8H6.6V8.4H3.8Z"
        fill="currentColor"
        transform={`rotate(${turn} 8 8)`}
      />
    </svg>
  )
}
