import { DEFAULT_GROUND_NIGHT, type GroundNight } from './skyLighting'
import { TimelineRangeProvider } from './TimelineRangeContext'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { matchesForecast } from './auroraSettings'
import { track } from './analytics/umami'
import { pushToast } from './toastStore'
import { parseSkyPoint } from './celestialObjects/skyPick'
import { loadCelestialCatalog, SOLAR_SYSTEM_OBJECTS, type CelestialObject } from './celestialObjects'
import {
  ImmersiveView,
  type ImmersiveFramingApi,
} from './ImmersiveView'
import { MapCanvas, type CameraMode, type SpotState } from './MapCanvas'
import { ConfirmCard } from './ConfirmCard'
import { FolderSaveCard } from './FolderSaveCard'
import { MobileTopDrawer } from './MobileTopDrawer'
import {
  OPEN_BUG_REPORT_EVENT,
  OPEN_MAP_SETTINGS_EVENT,
} from './MapSettingsPanel'
import { openOnboardingIntro, replayMapGuidance } from './onboarding'
import { CoachHost } from './onboarding/coach/CoachHost'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { seedDemoIfFirstLaunch } from './onboarding/seedDemo'
import { DEMO_FRAMING_NOTE } from './onboarding/seedDemoRules'
import { TOUR_DEMO_SPOT } from './onboarding/tourDemoSpot'
import {
  FramingsPanel,
  type FramingsEditorDraft,
} from './FramingsPanel'
import { framingField } from './framingLibrary'
import { MySpotsRail } from './MySpotsCard'
import { OverviewCard } from './OverviewCard'
import {
  sampleLightPollution,
  type LightPollutionSample,
} from './lightPollution/sampleLightPollution'
import { SpotBortleCard } from './SpotBortleCard'
import { SkyBrightnessPanel } from './SkyBrightnessPanel'
import { SpotSaveCard } from './SpotSaveCard'
import { PlMapOverlayLegend } from './PlMapOverlayLegend'
import { TimelineDock } from './TimelineDock'
import { useMeteorShowers } from './useMeteorShowers'
import {
  MAP_DOCK_DESKTOP_MQ,
  OPERATE_PHONE_MQ,
  useMatchMedia,
} from './useMatchMedia'
import { useOperatePhoneLandscape } from './useOperatePhoneLandscape'
import { WeatherCard } from './WeatherCard'
import {
  civilDateFromUtc,
  civilDayStartUtcMs,
} from './celestial'
import { useTimeZoneEngineStatus } from './useTimeZoneEngine'
import {
  civilClockAuthoritative,
} from './timeZone'
import type { BasemapMode } from './basemapMode'
import { loadAppSettings, patchAppSettings } from './appSettings'
import { TerrainQualityDialog } from './TerrainQualityDialog'
import {
  DEFAULT_TERRAIN_QUALITY,
  emitTerrainQualityChange,
  shouldPromptTerrainQuality,
  TERRAIN_QUALITY_CHANGE_EVENT,
  type TerrainQuality,
} from './terrainQuality'
import { resolveEffectiveTerrainQuality } from './deviceGuard'
import {
  loadMapRailWidthPx,
  saveMapRailWidthPx,
} from './mapRailWidth'
import {
  deleteFramingThumb,
  putFramingThumb,
} from './framingThumbStore'
import {
  createPersonalFraming,
  framingCaptureTime,
  framingForDisplay,
  framingHasChanges,
  updateFramingCapture,
  framingCoordsLabel,
  framingGeoSpotId,
  framingPanelSpot,
  framingAttachment,
  framingNightGroupDay,
  framingMonthFromDay,
  loadPersonalFramings,
  renamePersonalFraming,
  resolveFramingSpots,
  removePersonalFraming,
  savePersonalFramings,
  suggestFramingName,
  upsertPersonalFraming,
  type FramingViewSnapshot,
  type PersonalFraming,
} from './personalFramings'
import {
  createPersonalSpot,
  createPersonalSpotFolder,
  loadPersonalSpotsState,
  movePersonalSpotToFolder,
  removePersonalSpot,
  removePersonalSpotFolder,
  savePersonalSpotsState,
  setPersonalSpotFolderVisible,
  setPersonalSpotVisible,
  upsertPersonalSpot,
  upsertPersonalSpotFolder,
  type PersonalSpot,
  type PersonalSpotFolder,
} from './personalSpots'
import { DEFAULT_MAP_VIEW } from './presets'
import {
  installThreeGameTestHooks,
  QA_HOOKS_ENABLED,
  qaUtcForSite,
  type QaAppApi,
} from './qaTestHooks'
import { useLocale } from './i18n'
import { useDockSkyOverlay } from './useDockSkyOverlay'
import { setLandscapeTarget } from './landscapeTarget'
import { ToastHost } from './AppToast'
import { useAppToast } from './useAppToast'
import { ShareLinkIcon } from './psIcons'
import { sampleElevationM } from './lightPollution/sampleElevation'
import {
  currentShareUrl,
  readInitialShareLink,
  shareOrCopyUrl,
  useShareLinkUrlSync,
} from './shareLinkSync'
import type { ShareMapMode } from './shareLink'
import { MapDockIcon } from './psIcons'
import type { MapDockLayout } from './immersiveMapDock'
import {
  largeDockLeftCss,
  nextDesktopMapMode,
  nextPhoneMapMode,
  phoneLandscapeHalfDockLeftCss,
  phoneMapMode,
  withDesktopMapMode,
  type ImmersiveMapSettings,
} from './immersiveMapSettings'
import { DockFramings } from './DockFramings'
import { ImmersiveMapDockChrome } from './ImmersiveMapDockChrome'
import {
  getImmersiveCommands,
  getImmersiveView,
} from './immersiveViewBridge'
import { SAME_SPOT_M, tripodDistanceM, nearbyFramingSpot, savedSpotAt, useTripodPosition, useTripodSavedSpot } from './useTripodSavedSpot'
import './App.css'
import './timelineCalendar.css'


type PendingSave = {
  lat: number
  lon: number
  heightM: number
  bearingDeg: number
  pitchDeg: number
}

async function storeFramingThumb(blob: Blob | null | undefined) {
  if (!blob) return null
  const id = crypto.randomUUID?.() ?? `thumb-${Date.now()}`
  try {
    await putFramingThumb(id, blob)
    return id
  } catch {
    return null
  }
}

export default function App() {
  const { t, locale } = useLocale()
  const savedMap = useMemo(() => loadAppSettings().map, [])
  const savedImmersive = useMemo(() => loadAppSettings().immersive, [])
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  // Android and iOS can resize only the visual viewport when the IME opens.
  useLayoutEffect(() => {
    const vv = window.visualViewport
    if (!isPhone || !vv) return
    const root = document.documentElement
    const fit = () => {
      root.style.setProperty('--visible-top', vv.offsetTop + 'px')
      root.style.setProperty('--visible-height', vv.height + 'px')
      root.classList.toggle('keyboard-open', window.innerHeight - vv.height > 150 && vv.scale === 1)
      const field = document.activeElement
      if (field instanceof HTMLElement && field.closest('.spot-save-card')) {
        field.scrollIntoView({ block: 'nearest' })
      }
    }
    fit()
    vv.addEventListener('resize', fit)
    vv.addEventListener('scroll', fit)
    return () => {
      vv.removeEventListener('resize', fit)
      vv.removeEventListener('scroll', fit)
      root.classList.remove('keyboard-open')
      root.style.removeProperty('--visible-top')
      root.style.removeProperty('--visible-height')
    }
  }, [isPhone])
  const isPhoneLandscape = useOperatePhoneLandscape()
  const [mode, setMode] = useState<CameraMode>('orbit')
  /** Immersive without DEM — flat disc for fast sky testing. */
  const [flatTerrain, setFlatTerrain] = useState(false)
  const [terrainQuality, setTerrainQuality] = useState<TerrainQuality>(
    savedImmersive.terrainQuality ?? DEFAULT_TERRAIN_QUALITY,
  )
  const [terrainQualityChosen, setTerrainQualityChosen] = useState(
    () => savedImmersive.terrainQualityChosen === true,
  )
  const effectiveTerrainQuality = resolveEffectiveTerrainQuality({
    quality: terrainQuality,
    chosen: terrainQualityChosen,
    isPhone,
  })

  // One-shot: drop sticky desktop / slow-link "standard" so phone Operate
  // actually lands on low. Later explicit picks (Settings / scène) are kept.
  useEffect(() => {
    if (!isPhone || typeof window === 'undefined') return
    const key = 'astro-landscape.phone-terrain-low-v1'
    try {
      if (window.localStorage.getItem(key) === '1') return
      window.localStorage.setItem(key, '1')
    } catch {
      /* private mode — still apply this session */
    }
    patchAppSettings({
      immersive: { terrainQuality: 'low', terrainQualityChosen: false },
    })
    setTerrainQuality('low')
    setTerrainQualityChosen(false)
  }, [isPhone])

  const [terrainQualityPromptOpen, setTerrainQualityPromptOpen] =
    useState(false)
  const pendingImmersiveEnterRef = useRef<(() => void) | null>(null)

  const gateImmersiveEnter = useCallback(
    (enter: () => void, opts?: { flatTerrain?: boolean }) => {
      // Phone Operate always lands on low without the slow-link picker
      // (that dialog's "standard" suggestion was overriding the mobile default).
      if (isPhone) {
        enter()
        return
      }
      const chosen = loadAppSettings().immersive.terrainQualityChosen
      if (
        shouldPromptTerrainQuality({
          chosen,
          flatTerrain: opts?.flatTerrain,
        })
      ) {
        pendingImmersiveEnterRef.current = enter
        setTerrainQualityPromptOpen(true)
        return
      }
      enter()
    },
    [isPhone],
  )

  const onTerrainQualityChoose = useCallback((quality: TerrainQuality) => {
    patchAppSettings({
      immersive: { terrainQuality: quality, terrainQualityChosen: true },
    })
    setTerrainQuality(quality)
    setTerrainQualityChosen(true)
    emitTerrainQualityChange(quality)
    track('terrain_quality_choose', { quality })
    setTerrainQualityPromptOpen(false)
    const enter = pendingImmersiveEnterRef.current
    pendingImmersiveEnterRef.current = null
    enter?.()
  }, [])

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<TerrainQuality>).detail
      if (
        detail === 'high' ||
        detail === 'standard' ||
        detail === 'medium' ||
        detail === 'low'
      ) {
        setTerrainQuality(detail)
        setTerrainQualityChosen(true)
        return
      }
      const immersive = loadAppSettings().immersive
      setTerrainQuality(immersive.terrainQuality)
      setTerrainQualityChosen(Boolean(immersive.terrainQualityChosen))
    }
    window.addEventListener(TERRAIN_QUALITY_CHANGE_EVENT, onChange)
    return () =>
      window.removeEventListener(TERRAIN_QUALITY_CHANGE_EVENT, onChange)
  }, [])

  const onTerrainQualityCancel = useCallback(() => {
    pendingImmersiveEnterRef.current = null
    setTerrainQualityPromptOpen(false)
  }, [])
  const [threeDimensional, setThreeDimensional] = useState(
    savedMap.threeDimensional,
  )
  const [basemapMode, setBasemapMode] = useState<BasemapMode>(
    savedMap.basemapMode,
  )
  const [basemapApplying, setBasemapApplying] = useState(false)
  const [plHeatmapEnabled, setPlHeatmapEnabled] = useState(
    savedMap.plHeatmapEnabled,
  )
  const [plHeatmapOpacity, setPlHeatmapOpacity] = useState(
    savedMap.plHeatmapOpacity,
  )
  const [plLegendOpen, setPlLegendOpen] = useState(false)
  const [auroraEnabled, setAuroraEnabled] = useState(false)
  const [auroraLegend, setAuroraLegend] = useState<{validAt?:number} | null>(null)
  const [addressSearchOpen, setAddressSearchOpen] = useState(false)
  const [shareLink] = useState(readInitialShareLink)
  useEffect(() => {
    if (shareLink?.landmark) setLandscapeTarget({ ...shareLink.landmark, locked: false })
    return () => setLandscapeTarget(null)
  }, [shareLink])
  /** Opened from a share link: no demo seed, intro or coach until exit. */
  const [linkSession, setLinkSession] = useState(() => shareLink != null)
  const [demoSeed] = useState(() => (shareLink ? null : seedDemoIfFirstLaunch()))
  const [spot, setSpot] = useState<SpotState | null>(() =>
    shareLink
      ? {
          lat: shareLink.lat,
          lon: shareLink.lon,
          heightM: 0,
          bearingDeg: shareLink.azimuthDeg ?? 0,
          pitchDeg: shareLink.pitchDeg ?? 0,
        }
      : demoSeed
      ? {
          lat: demoSeed.spot.lat,
          lon: demoSeed.spot.lon,
          heightM: demoSeed.spot.heightM ?? TOUR_DEMO_SPOT.heightM,
          bearingDeg: demoSeed.spot.bearingDeg,
          pitchDeg: demoSeed.spot.pitchDeg,
        }
      : null,
  )
  const [bortleSample, setBortleSample] = useState<LightPollutionSample | null>(
    null,
  )
  const [skyBrightnessOpen, setSkyBrightnessOpen] = useState(false)
  /** Fold Overview when a spot is picked so Weather + Bortle stay visible. */
  const [overviewCollapsed, setOverviewCollapsed] = useState(false)
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false)

  const [mySpotsOpen, setMySpotsOpen] = useState(false)
  const [showTripods, setShowTripods] = useState(() => {
    try { return localStorage.getItem('astro-landscape.framing-tripods') !== 'off' }
    catch { return true }
  })
  const [framingsOpen, setFramingsOpen] = useState(false)
  const [skySearchOpen, setSkySearchOpen] = useState(false)
  const toggleSkySearch = useCallback((open:boolean)=>{
    if (open) {
      setMySpotsOpen(false)
      setFramingsOpen(false)
    }
    setSkySearchOpen(open)
  },[])
  const [alignmentMode, setAlignmentMode] = useState<import('./AlignmentFinder').AlignmentMode>(null)
  const [pickingGround, setPickingGround] = useState(false)
  const [alignmentMap, setAlignmentMap] = useState<import('maplibre-gl').Map | null>(null)
  const wideLandscape = useMatchMedia('(min-width: 1000px)') && isPhoneLandscape
  const alignmentOpen = alignmentMode === 'date' || alignmentMode === 'spot'
  const spotMode = alignmentMode === 'spot' || alignmentMode === 'collapsed'
  const switchAlignment = useCallback((mode: import('./AlignmentFinder').AlignmentMode) => {
    setPickingGround(false)
    if (mode) {
      setMySpotsOpen(false)
      setFramingsOpen(false)
    }
    setAlignmentMode(mode)
  }, [])
  const [mapRailWidthPx, setMapRailWidthPx] = useState(loadMapRailWidthPx)
  const [initialPersonalSpots] = useState(() => {
    const state = loadPersonalSpotsState()
    return demoSeed ? { ...state, spots: [demoSeed.spot, ...state.spots] } : state
  })
  const [personalSpots, setPersonalSpots] = useState<PersonalSpot[]>(
    initialPersonalSpots.spots,
  )
  const [personalSpotFolders, setPersonalSpotFolders] = useState<
    PersonalSpotFolder[]
  >(initialPersonalSpots.folders)
  const [selectedPersonalSpotId, setSelectedPersonalSpotId] = useState<
    string | null
  >(() => demoSeed?.spot.id ?? null)
  const [personalFramings, setPersonalFramings] = useState<PersonalFraming[]>(
    () => {
      const rows = loadPersonalFramings()
      if (!demoSeed || rows.some((row) => row.note === DEMO_FRAMING_NOTE)) {
        return rows
      }
      return upsertPersonalFraming(rows, demoSeed.framing)
    },
  )
  const [framingsDisplay, setFramingsDisplay] = useState<'list' | 'calendar'>(
    'list',
  )
  const [mapPreview, setMapPreview] = useState<PersonalFraming | null>(null)
  const [librarySession, setLibrarySession] = useState(0)
  const [mapFramingsFilterSpotId, setMapFramingsFilterSpotId] = useState('all')
  const [framingsCalendarDay, setFramingsCalendarDay] = useState(() =>
    civilDateFromUtc(Date.now(), null),
  )
  const [framingsCalendarMonth, setFramingsCalendarMonth] = useState(() =>
    civilDateFromUtc(Date.now(), null).slice(0, 7),
  )
  const [leavePrompt, setLeavePrompt] = useState<{
    exit: boolean
    dirtyName: string | null
    proceed: () => void
  } | null>(null)
  const [framingChanged, setFramingChanged] = useState(false)
  const [activeFramingId, setActiveFramingId] = useState<string | null>(null)
  const [framingsEditor, setFramingsEditor] =
    useState<FramingsEditorDraft | null>(null)
  const unsavedCapture = !!framingsEditor && !framingsEditor.id
  useEffect(() => {
    if (!unsavedCapture) return
    const warnBeforeReload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnBeforeReload)
    return () => window.removeEventListener('beforeunload', warnBeforeReload)
  }, [unsavedCapture])
  const framingApiRef = useRef<ImmersiveFramingApi | null>(null)
  const [immersiveCanSaveFraming, setImmersiveCanSaveFraming] = useState(false)
  const [dockGroup, setDockGroup] = useState<Set<string> | null>(null)
  const [immersiveFilter, setImmersiveFilter] = useState('current')
  type CameraRestore = { view: FramingViewSnapshot; freeView?: boolean; vfov?: number; locked?: boolean }
  const [pendingCamera, setPendingCamera] = useState<CameraRestore | null>(null)
  const [framingOrigin, setFramingOrigin] = useState<{
    spot: SpotState
    spotId: string | null
    date: string
    utcMs: number
    camera: CameraRestore
    activeId: string | null
    flat: boolean
  } | null>(null)
  const [personalSpotPicking, setPersonalSpotPicking] = useState(false)
  const [flyToPersonalSpotId, setFlyToPersonalSpotId] = useState<string | null>(
    null,
  )
  const [markerMenuOpen, setMarkerMenuOpen] = useState(false)

  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null)
  const [pendingSaveName, setPendingSaveName] = useState('')
  const [editingSpot, setEditingSpot] = useState<PersonalSpot | null>(null)
  const [editingName, setEditingName] = useState('')
  /** Snapshot used to restore the pin / list if the edit dialog is cancelled. */
  const editingOriginRef = useRef<PersonalSpot | null>(null)
  /** 3D edit of the spot under the tripod: moving the tripod moves the spot. */
  const [editMovesWithTripod, setEditMovesWithTripod] = useState(false)
  const [folderDialog, setFolderDialog] = useState<{
    mode: 'create' | 'edit'
    folder: PersonalSpotFolder | null
  } | null>(null)
  const [folderDialogName, setFolderDialogName] = useState('')
  const [confirmDialog, setConfirmDialog] = useState<{
    kind: 'spot' | 'folder' | 'framing'
    id: string
    name: string
  } | null>(null)

  const observer = useMemo(() => {
    if (spot) {
      return { lat: spot.lat, lon: spot.lon, elevationM: spot.heightM }
    }
    return {
      lat: DEFAULT_MAP_VIEW.lat,
      lon: DEFAULT_MAP_VIEW.lon,
      elevationM: 0,
    }
  }, [spot])

  useEffect(() => {
    if (!spot) {
      setBortleSample(null)
      setSkyBrightnessOpen(false)
      return
    }
    let cancelled = false
    const { lat, lon, heightM } = spot
    void sampleLightPollution(lat, lon, { observerElevM: heightM }).then(
      (sample) => {
        if (cancelled) return
        setBortleSample(sample)
      },
    )
    return () => {
      cancelled = true
    }
  }, [spot])

  // Collapse Overview on spot place/select (lat/lon), not on DEM height-only updates.
  const spotPickKey = spot
    ? `${spot.lat.toFixed(5)},${spot.lon.toFixed(5)}`
    : null
  useEffect(() => {
    if (spotPickKey) setOverviewCollapsed(true)
    else setOverviewCollapsed(false)
  }, [spotPickKey])

  const bortleCard =
    spot && bortleSample ? (
      <SpotBortleCard
        bortle={bortleSample.bortle}
        label={bortleSample.bortleLabel}
        lat={spot.lat}
        lon={spot.lon}
        elevM={spot.heightM}
        skyBrightnessMag={bortleSample.skyBrightnessMag}
        sourceHint={
          bortleSample.source === 'viirs-cog'
            ? bortleSample.terrainApplied
              ? t('bortle.source.viirsDem')
              : t('bortle.source.viirs')
            : t('bortle.source.blackMarble')
        }
        onOpenSkyBrightness={() => setSkyBrightnessOpen(true)}
      />
    ) : null

  /** No spot → UTC clock; with a spot → legal time there, including daylight saving. */
  const spotLat = spot?.lat
  const spotLon = spot?.lon
  const civilPlace = useMemo(
    () => (spotLat == null || spotLon == null ? null : { lat: spotLat, lon: spotLon }),
    [spotLat, spotLon],
  )
  const timelineLon = spot ? spot.lon : 0
  const zoneStatus = useTimeZoneEngineStatus()
  const clockIsUtc = spot == null
  const zoneUnavailable = spot != null && (
    zoneStatus !== 'ready' || !civilClockAuthoritative(civilPlace)
  )
  const civilKey = civilPlace
    ? `${civilPlace.lat.toFixed(5)},${civilPlace.lon.toFixed(5)}`
    : ''

  const [date, setDate] = useState(() =>
    civilDateFromUtc(shareLink?.utcMs ?? Date.now(), civilPlace),
  )
  /** Wall-clock UTC (minute floor) — never a fixed 18:00, or globe/map disagree with “now”. */
  const [playheadUtcMs, setPlayheadUtcMs] = useState(() => {
    return shareLink?.utcMs ?? Math.floor(Date.now() / 60_000) * 60_000
  })
  const [scrubbingMapTime, setScrubbingMapTime] = useState(false)
  const [mapPreviewTime, setMapPreviewTime] = useState(playheadUtcMs)
  const playheadUtcMsRef = useRef(playheadUtcMs)
  playheadUtcMsRef.current = playheadUtcMs
  useEffect(() => {
    if (!scrubbingMapTime) return
    setMapPreviewTime(playheadUtcMsRef.current)
    const timer = window.setInterval(() => setMapPreviewTime(playheadUtcMsRef.current), 125)
    return () => window.clearInterval(timer)
  }, [scrubbingMapTime])
  const prevCivilKeyRef = useRef(civilKey)
  const prevZoneStatusRef = useRef(zoneStatus)
  const civilPlaceRef = useRef(civilPlace)
  civilPlaceRef.current = civilPlace

  // Spot (or clear) and zone dataset: keep the UTC instant, only refresh the civil date label.
  useEffect(() => {
    const zoneChanged = prevZoneStatusRef.current !== zoneStatus
    prevZoneStatusRef.current = zoneStatus
    if (!zoneChanged && prevCivilKeyRef.current === civilKey) return
    prevCivilKeyRef.current = civilKey
    setDate(civilDateFromUtc(playheadUtcMsRef.current, civilPlaceRef.current))
  }, [civilKey, zoneStatus])
  // Keep the shared ID in the URL while the lazy catalogue is loading.
  const [selection, setSelectedCelestial] = useState<CelestialObject | string | null>(() => {
    const id = shareLink?.targetId
    return id ? parseSkyPoint(id) ?? SOLAR_SYSTEM_OBJECTS.find((object) => object.id === id) ?? id : null
  })
  const selectedCelestial = typeof selection === 'string' ? null : selection
  const targetId = typeof selection === 'string' ? selection : selection?.id
  useEffect(() => {
    if (typeof selection !== 'string') return
    const resolve = (object: CelestialObject | null) => {
      setSelectedCelestial((current) => current === selection ? object : current)
    }
    void loadCelestialCatalog().then(
      (objects) => resolve(objects.find((object) => object.id === selection) ?? null),
      () => resolve(null),
    )
  }, [selection])
  const [immersiveLook, setImmersiveLook] = useState<{
    bearingDeg: number
    pitchDeg: number
  } | null>(() =>
    shareLink
      ? {
          bearingDeg: shareLink.azimuthDeg ?? 0,
          pitchDeg: shareLink.pitchDeg ?? 0,
        }
      : null,
  )
  const [linkInitialView] = useState(() =>
    shareLink
      ? {
          stripProjection: shareLink.stripProjection,
          panoMode: shareLink.panoMode,
          strip: shareLink.strip,
          stageVfovDeg: shareLink.stageVfovDeg,
          projection:
            shareLink.projection === 'rect'
              ? ('rectilinear' as const)
              : shareLink.projection === 'stereo'
                ? ('stereographic' as const)
                : undefined,
          focalMm: shareLink.focalMm,
          eyeHeightM: shareLink.eyeHeightM,
          nakedEye: shareLink.nakedEye,
        }
      : undefined,
  )
  /** Immersive terrain fully loaded — timeline stays hidden until then. */
  const [immersiveTerrainReady, setImmersiveTerrainReady] = useState(false)
  const [stormKp, setStormKp] = useState<number | null>(null)
  /** Timelapse preview occupies the timeline slot — hide the dock. */
  const [timelapsePreviewPlaying, setTimelapsePreviewPlaying] = useState(false)
  const [immersiveMovePadOpen, setImmersiveMovePadOpen] = useState(false)

  useEffect(() => {
    savePersonalSpotsState({
      spots: personalSpots,
      folders: personalSpotFolders,
    })
  }, [personalSpots, personalSpotFolders])

  // Immersive coach: first look at the viewfinder once the terrain is up.
  useEffect(() => {
    if (mode !== 'ground' || !immersiveTerrainReady || linkSession) return
    requestCoachTip('viewfinder')
  }, [mode, immersiveTerrainReady, linkSession])

  // Share link: open the tripod view at once (desktop may still ask quality).
  const shareLinkOpenedRef = useRef(false)
  useEffect(() => {
    if (!shareLink || shareLinkOpenedRef.current) return
    shareLinkOpenedRef.current = true
    gateImmersiveEnter(() => setMode('ground'))
  }, [shareLink, gateImmersiveEnter])

  // Share link carries no ground height: refine the spot from the DEM.
  useEffect(() => {
    if (!shareLink) return
    let cancelled = false
    void sampleElevationM(shareLink.lat, shareLink.lon, 12).then((heightM) => {
      if (cancelled || heightM == null || !Number.isFinite(heightM)) return
      setSpot((prev) =>
        prev &&
        Math.abs(prev.lat - shareLink.lat) < 1e-9 &&
        Math.abs(prev.lon - shareLink.lon) < 1e-9
          ? { ...prev, heightM }
          : prev,
      )
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [shareLink])

  const framingsRef = useRef(personalFramings)
  useEffect(() => {
    if (demoSeed) savePersonalFramings(framingsRef.current)
  }, [demoSeed])

  const commitFramings = useCallback((edit: (list: PersonalFraming[]) => PersonalFraming[]) => {
    const next = edit(framingsRef.current)
    if (!savePersonalFramings(next)) {
      pushToast({ tone: 'error', message: t('framings.saveFailed') })
      return false
    }
    framingsRef.current = next
    setPersonalFramings(next)
    return true
  }, [t])

  useEffect(() => {
    if (!QA_HOOKS_ENABLED) return
    installThreeGameTestHooks()
    const api: QaAppApi = {
      enterImmersive: (opts) => {
        gateImmersiveEnter(
          () => {
            setDate(opts.date)
            setPlayheadUtcMs(
              qaUtcForSite(opts.date, opts.lon, opts.localHour, opts.lat),
            )
            setSpot({
              lat: opts.lat,
              lon: opts.lon,
              heightM: opts.heightM,
              bearingDeg: opts.bearingDeg,
              pitchDeg: opts.pitchDeg,
            })
            setImmersiveLook({
              bearingDeg: opts.bearingDeg,
              pitchDeg: opts.pitchDeg,
            })
            setFlatTerrain(Boolean(opts.flatTerrain))
            setMode('ground')
          },
          { flatTerrain: Boolean(opts.flatTerrain) },
        )
      },
      setPlayheadUtcMs,
      setDate,
      exitImmersive: () => {
        setImmersiveLook(null)
        setMode('orbit')
      },
      isImmersive: () => mode === 'ground' && spot != null,
    }
    window.__astroQaApp = api
    return () => {
      if (window.__astroQaApp === api) delete window.__astroQaApp
    }
  }, [mode, spot, gateImmersiveEnter])

  useEffect(() => {
    patchAppSettings({
      map: {
        threeDimensional,
        basemapMode,
        plHeatmapEnabled,
        plHeatmapOpacity,
      },
    })
  }, [threeDimensional, basemapMode, plHeatmapEnabled, plHeatmapOpacity])

  useEffect(() => {
    const root = document.documentElement
    // Short laptops use the phone layout, but still have room beside the map.
    const railOpen = (mySpotsOpen || framingsOpen || alignmentOpen || skySearchOpen) && !isPhone
    root.style.setProperty(
      '--map-rail-width',
      railOpen ? `${mapRailWidthPx}px` : wideLandscape && alignmentMode === 'spot' ? '340px' : '0px',
    )
    return () => {
      root.style.setProperty('--map-rail-width', '0px')
    }
  }, [mySpotsOpen, framingsOpen, alignmentOpen, skySearchOpen, isPhone, mapRailWidthPx, wideLandscape, alignmentMode])

  const onMapRailWidthChange = useCallback((widthPx: number) => {
    setMapRailWidthPx(widthPx)
    saveMapRailWidthPx(widthPx)
  }, [])

  useEffect(() => {
    if (!isPhone) setInfoDrawerOpen(false)
  }, [isPhone])

  const onFlyToPersonalSpotHandled = useCallback(
    () => setFlyToPersonalSpotId(null),
    [],
  )

  const onDateChange = useCallback(
    (nextDate: string) => {
      const prevStart = civilDayStartUtcMs(date, civilPlace)
      const timeOfDay = playheadUtcMs - prevStart
      setDate(nextDate)
      const nextStart = civilDayStartUtcMs(nextDate, civilPlace)
      setPlayheadUtcMs(
        nextStart + Math.min(Math.max(timeOfDay, 0), 24 * 3600_000 - 1),
      )
    },
    [date, civilPlace, playheadUtcMs],
  )

  /** Timeline scrub (PS-style): unbounded UTC — civil date follows the playhead. */
  const onPlayheadChange = useCallback(
    (utcMs: number) => {
      setPlayheadUtcMs(utcMs)
      setDate((prev) => {
        const next = civilDateFromUtc(utcMs, civilPlaceRef.current)
        return next === prev ? prev : next
      })
    },
    [],
  )

  const findSpotAt = useCallback(
    (lat: number, lon: number) =>
      personalSpots.find(
        (row) =>
          Math.abs(row.lat - lat) < 1e-6 && Math.abs(row.lon - lon) < 1e-6,
      ) ?? null,
    [personalSpots],
  )

  /** Draft edit location overlays the saved list for map markers only. */
  const personalSpotsForMap = useMemo(() => {
    if (!editingSpot) return personalSpots
    return upsertPersonalSpot(personalSpots, {
      ...editingSpot,
      name: editingName.trim() || editingSpot.name,
    })
  }, [personalSpots, editingSpot, editingName])

  const selectPersonalSpot = useCallback((saved: PersonalSpot) => {
    // Don't setSpot yet — night dim for the destination would paint the
    // current framing black mid-fly. Spot lands with the camera.
    setSelectedPersonalSpotId(saved.id)
    setMode('orbit')
    setFlyToPersonalSpotId(saved.id)
  }, [])

  /** Opening the pin panel: bind list selection if this pin matches a saved spot. */
  const activateWorkingPin = useCallback(() => {
    if (!spot) return
    const match = findSpotAt(spot.lat, spot.lon)
    if (match) {
      setSelectedPersonalSpotId(match.id)
      return
    }
    setSelectedPersonalSpotId(null)
  }, [spot, findSpotAt])

  const closeEditDialog = useCallback(() => {
    const origin = editingOriginRef.current
    editingOriginRef.current = null
    setEditingSpot(null)
    setEditingName('')
    setPersonalSpotPicking(false)
    setEditMovesWithTripod(false)
    if (!origin) return
    setSpot({
      lat: origin.lat,
      lon: origin.lon,
      heightM: origin.heightM ?? 0,
      bearingDeg: origin.bearingDeg,
      pitchDeg: origin.pitchDeg,
    })
    setSelectedPersonalSpotId(origin.id)
  }, [])

  const openSaveDialog = useCallback(
    (input: PendingSave) => {
      editingOriginRef.current = null
      setEditingSpot(null)
      setPendingSave(input)
      setPendingSaveName(`${t('common.spot')} ${personalSpots.length + 1}`)
      setPersonalSpotPicking(false)
      setMarkerMenuOpen(false)
    },
    [personalSpots.length, t],
  )

  const openEditDialog = useCallback((saved: PersonalSpot) => {
    setPendingSave(null)
    setEditMovesWithTripod(false)
    editingOriginRef.current = saved
    setEditingSpot(saved)
    setEditingName(saved.name)
    setSelectedPersonalSpotId(saved.id)
    setSpot({
      lat: saved.lat,
      lon: saved.lon,
      heightM: saved.heightM ?? 0,
      bearingDeg: saved.bearingDeg,
      pitchDeg: saved.pitchDeg,
    })
    setPersonalSpotPicking(true)
    setMarkerMenuOpen(false)
  }, [])

  const applyEditingSpotLocation = useCallback(
    (input: {
      lat: number
      lon: number
      heightM: number
      bearingDeg: number
      pitchDeg: number
    }) => {
      setEditingSpot((prev) =>
        prev
          ? {
              ...prev,
              lat: input.lat,
              lon: input.lon,
              heightM: input.heightM,
              bearingDeg: input.bearingDeg,
              pitchDeg: input.pitchDeg,
            }
          : null,
      )
      setSpot({
        lat: input.lat,
        lon: input.lon,
        heightM: input.heightM,
        bearingDeg: input.bearingDeg,
        pitchDeg: input.pitchDeg,
      })
    },
    [],
  )

  const onPlacePersonalSpot = useCallback(
    (input: {
      lat: number
      lon: number
      heightM: number
      bearingDeg: number
      pitchDeg: number
    }) => {
      if (editingSpot) {
        applyEditingSpotLocation(input)
        return
      }
      setSpot({
        lat: input.lat,
        lon: input.lon,
        heightM: input.heightM,
        bearingDeg: input.bearingDeg,
        pitchDeg: input.pitchDeg,
      })
      setSelectedPersonalSpotId(null)
      openSaveDialog(input)
    },
    [editingSpot, applyEditingSpotLocation, openSaveDialog],
  )

  const onRequestSaveSpot = useCallback(() => {
    if (!spot) return
    if (findSpotAt(spot.lat, spot.lon)) return
    openSaveDialog({
      lat: spot.lat,
      lon: spot.lon,
      heightM: spot.heightM,
      bearingDeg: spot.bearingDeg,
      pitchDeg: spot.pitchDeg,
    })
  }, [spot, findSpotAt, openSaveDialog])

  const onRequestEditSpot = useCallback(() => {
    if (!spot) return
    const saved =
      (selectedPersonalSpotId
        ? personalSpots.find((row) => row.id === selectedPersonalSpotId)
        : null) ?? findSpotAt(spot.lat, spot.lon)
    if (!saved) return
    openEditDialog(saved)
  }, [
    spot,
    selectedPersonalSpotId,
    personalSpots,
    findSpotAt,
    openEditDialog,
  ])

  /** My spots rail in 3D, with `id` selected; it shares the rail slot with framings and alignment. */
  const showSpotInImmersiveRail = useCallback((id: string) => {
    setSelectedPersonalSpotId(id)
    setFramingsOpen(false)
    setFramingsEditor(null)
    switchAlignment(null)
    setMySpotsOpen(true)
  }, [switchAlignment])

  const immersive = mode === 'ground' && spot != null
  const tripodSavedSpot = useTripodSavedSpot(personalSpots, immersive, selectedPersonalSpotId)
  // A parked scene can outlive a visit. Only saved spots keep their edits.
  const [draftGround, setDraftGround] = useState<GroundNight>()
  useEffect(() => {
    setDraftGround(undefined)
  }, [mode, spot?.lat, spot?.lon, tripodSavedSpot?.id])

  const changeGroundNight = (groundNight: GroundNight | undefined) => {
    if (!tripodSavedSpot) {
      setDraftGround(groundNight)
      return
    }
    setPersonalSpots(rows => rows.map(row =>
      row.id === tripodSavedSpot.id ? { ...row, groundNight } : row,
    ))
  }

  const groundForNewSpot = useCallback((position: { lat: number; lon: number }) => {
    const view = getImmersiveView()
    return mode === 'ground' && view && tripodDistanceM(position, view.lat, view.lon) <= SAME_SPOT_M
      ? draftGround : undefined
  }, [mode, draftGround])

  const commitPendingSave = useCallback(() => {
    if (!pendingSave) return
    const saved = createPersonalSpot({
      name:
        pendingSaveName.trim() ||
        `${t('common.spot')} ${personalSpots.length + 1}`,
      lat: pendingSave.lat,
      lon: pendingSave.lon,
      heightM: pendingSave.heightM,
      bearingDeg: pendingSave.bearingDeg,
      pitchDeg: pendingSave.pitchDeg,
    })
    saved.groundNight = groundForNewSpot(saved)
    setPersonalSpots((prev) => upsertPersonalSpot(prev, saved))
    track('spot_save')
    setPendingSave(null)
    setPendingSaveName('')
    if (mode === 'ground') {
      // Stay in 3D: selectPersonalSpot would leave for the globe, and the rail
      // would cover the map that now shows the new spot.
      setSelectedPersonalSpotId(saved.id)
      pushToast({
        id: 'spot-saved',
        message: t('spots.savedToast', { name: saved.name }),
        action: {
          label: t('spots.title'),
          onClick: () => showSpotInImmersiveRail(saved.id),
        },
        durationMs: 5_000,
      })
      return
    }
    setMySpotsOpen(true)
    selectPersonalSpot(saved)
  }, [groundForNewSpot, pendingSave, pendingSaveName, personalSpots.length, selectPersonalSpot, t, mode, showSpotInImmersiveRail])

  const commitEditingSpot = useCallback(() => {
    if (!editingSpot) return
    let next = {
      ...editingSpot,
      name: editingName.trim() || editingSpot.name,
    }
    const view = mode === 'ground' && editMovesWithTripod ? getImmersiveView() : null
    // A rename alone keeps the saved position and framing.
    if (view && !savedSpotAt([editingSpot], view.lat, view.lon)) {
      next = {
        ...next,
        lat: view.lat,
        lon: view.lon,
        heightM: view.groundElevM,
        bearingDeg: ((view.yawDeg % 360) + 360) % 360,
      }
    }
    setEditMovesWithTripod(false)
    setPersonalSpots((prev) => upsertPersonalSpot(prev, next))
    editingOriginRef.current = null
    setEditingSpot(null)
    setEditingName('')
    setPersonalSpotPicking(false)
    setSelectedPersonalSpotId(next.id)
    // 3D renames only: moving the App spot would rebuild the scene elsewhere.
    if (mode === 'ground') return
    setSpot({
      lat: next.lat,
      lon: next.lon,
      heightM: next.heightM ?? 0,
      bearingDeg: next.bearingDeg,
      pitchDeg: next.pitchDeg,
    })
  }, [editingSpot, editingName, mode, editMovesWithTripod])

  /**
   * 3D edit: never moves the App spot (that would rebuild the scene). When the
   * spot is under the tripod, moving the tripod relocates it on save.
   */
  const openRenameInImmersive = useCallback((saved: PersonalSpot) => {
    setPendingSave(null)
    editingOriginRef.current = null
    const view = getImmersiveView()
    setEditMovesWithTripod(view != null && savedSpotAt([saved], view.lat, view.lon) != null)
    setEditingSpot(saved)
    setEditingName(saved.name)
    setSelectedPersonalSpotId(saved.id)
  }, [])

  const requestDeleteEditingSpot = useCallback(() => {
    if (!editingSpot) return
    setConfirmDialog({
      kind: 'spot',
      id: editingSpot.id,
      name: editingSpot.name,
    })
  }, [editingSpot])

  const onToggleSpotVisible = useCallback((spotId: string) => {
    setPersonalSpots((prev) => {
      const target = prev.find((row) => row.id === spotId)
      if (!target) return prev
      return setPersonalSpotVisible(prev, spotId, !target.visible)
    })
  }, [])

  const onCreateFolder = useCallback(() => {
    setFolderDialog({ mode: 'create', folder: null })
    setFolderDialogName(
      `${t('spots.folder.defaultName')} ${personalSpotFolders.length + 1}`,
    )
  }, [personalSpotFolders.length, t])

  const onRenameFolder = useCallback((folder: PersonalSpotFolder) => {
    setFolderDialog({ mode: 'edit', folder })
    setFolderDialogName(folder.name)
  }, [])

  const commitFolderDialog = useCallback(() => {
    if (!folderDialog) return
    const fallback =
      folderDialog.mode === 'create'
        ? `${t('spots.folder.defaultName')} ${personalSpotFolders.length + 1}`
        : (folderDialog.folder?.name ?? t('spots.folder.defaultName'))
    const base = folderDialogName.trim() || fallback
    const used = new Set(personalSpotFolders
      .filter(folder => folder.id !== folderDialog.folder?.id)
      .map(folder => folder.name.trim().normalize().toLowerCase()))
    let name = base
    for (let n = 2; used.has(name.normalize().toLowerCase()); n++) {
      const suffix = ` (${n})`
      name = base.slice(0, 80 - suffix.length).trimEnd() + suffix
    }
    if (folderDialog.mode === 'create') {
      const folder = createPersonalSpotFolder({ name })
      setPersonalSpotFolders((prev) => upsertPersonalSpotFolder(prev, folder))
    } else if (folderDialog.folder) {
      setPersonalSpotFolders((prev) =>
        upsertPersonalSpotFolder(prev, {
          ...folderDialog.folder!,
          name,
        }),
      )
    }
    setFolderDialog(null)
    setFolderDialogName('')
  }, [folderDialog, folderDialogName, personalSpotFolders, t])

  const requestDeleteFolderFromDialog = useCallback(() => {
    if (!folderDialog?.folder) return
    setConfirmDialog({
      kind: 'folder',
      id: folderDialog.folder.id,
      name: folderDialog.folder.name,
    })
  }, [folderDialog])

  const commitConfirmDialog = useCallback(() => {
    if (!confirmDialog) return
    if (confirmDialog.kind === 'spot') {
      const id = confirmDialog.id
      setPersonalSpots((prev) => removePersonalSpot(prev, id))
      if (selectedPersonalSpotId === id) setSelectedPersonalSpotId(null)
      if (editingSpot?.id === id) {
        editingOriginRef.current = null
        setEditingSpot(null)
        setEditingName('')
        setPersonalSpotPicking(false)
      }
    } else if (confirmDialog.kind === 'framing') {
      const id = confirmDialog.id
      const row = personalFramings.find((f) => f.id === id)
      if (!commitFramings(list => removePersonalFraming(list, id))) {
        setConfirmDialog(null)
        return
      }
      if (row?.thumbId) void deleteFramingThumb(row.thumbId)
      if (activeFramingId === id) setActiveFramingId(null)
      setFramingsEditor(null)
    } else {
      const next = removePersonalSpotFolder(
        personalSpots,
        personalSpotFolders,
        confirmDialog.id,
      )
      setPersonalSpots(next.spots)
      setPersonalSpotFolders(next.folders)
      if (folderDialog?.folder?.id === confirmDialog.id) {
        setFolderDialog(null)
        setFolderDialogName('')
      }
    }
    setConfirmDialog(null)
  }, [
    confirmDialog,
    selectedPersonalSpotId,
    editingSpot,
    personalSpots,
    personalSpotFolders,
    folderDialog,
    personalFramings,
    commitFramings,
    activeFramingId,
  ])

  const onToggleFolderVisible = useCallback((folderId: string) => {
    setPersonalSpotFolders((prev) => {
      const target = prev.find((row) => row.id === folderId)
      if (!target) return prev
      return setPersonalSpotFolderVisible(prev, folderId, !target.visible)
    })
  }, [])

  const onMoveSpotToFolder = useCallback(
    (spotId: string, folderId: string | null) => {
      if (folderId != null) {
        const exists = personalSpotFolders.some((row) => row.id === folderId)
        if (!exists) return
      }
      setPersonalSpots((prev) =>
        movePersonalSpotToFolder(prev, spotId, folderId),
      )
    },
    [personalSpotFolders],
  )

  const mapColumn = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const column = mapColumn.current
    if (!column) return
    const update = () => {
      column.classList.toggle('has-more', column.scrollHeight - column.scrollTop > column.clientHeight + 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(column)
    if (column.firstElementChild) observer.observe(column.firstElementChild)
    column.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      column.removeEventListener('scroll', update)
    }
  }, [immersive, isPhone])
  // Keep the map preferences across visits, but reserve the timeline slot only on the main map.
  const showMapAurora = !immersive && auroraEnabled
  const showMapPl = !immersive && plHeatmapEnabled
  const forecastTime = showMapAurora ? auroraLegend?.validAt : undefined
  const confirmAuroraTime = forecastTime != null && !scrubbingMapTime && !matchesForecast(playheadUtcMs, forecastTime)
  useEffect(() => {
    const previewVisible = isPhone ? !framingsOpen : framingsOpen
    if (immersive || mySpotsOpen || !previewVisible || framingsEditor) setMapPreview(null)
  }, [immersive, framingsOpen, mySpotsOpen, isPhone, framingsEditor])
  const framingPosition = useTripodPosition(immersive && framingsOpen)

  const libraryFramings = useMemo(
    () => resolveFramingSpots(personalFramings, personalSpots)
      .map(row => framingForDisplay(row, zoneStatus)),
    [personalFramings, personalSpots, zoneStatus],
  )
  const framingCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of libraryFramings) counts.set(row.spotId, (counts.get(row.spotId) ?? 0) + 1)
    return counts
  }, [libraryFramings])
  const showSpotFramings = useCallback((id: string) => {
    setMapPreview(null)
    setMySpotsOpen(false)
    setMarkerMenuOpen(false)
    setFramingsEditor(null)
    setFramingsDisplay('list')
    setLibrarySession(n => n + 1)
    setDockGroup(null)
    if (immersive) setImmersiveFilter(id)
    else setMapFramingsFilterSpotId(id)
    setFramingsOpen(true)
  }, [immersive])

  const framingSpotOptions = useMemo(() => {
    const labels = new Map<string, string>()
    for (const framing of libraryFramings) {
      if (!labels.has(framing.spotId)) labels.set(framing.spotId, framing.spotName)
    }
    return [...labels.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  }, [libraryFramings])

  // Drop a filter that no longer matches any framing (deleted last cadrage).
  useEffect(() => {
    if (mapFramingsFilterSpotId === 'all') return
    if (mapFramingsFilterSpotId === 'unlinked' && framingSpotOptions.some(opt => opt.id.startsWith('geo:'))) return
    if (framingSpotOptions.some((opt) => opt.id === mapFramingsFilterSpotId)) return
    setMapFramingsFilterSpotId('all')
  }, [mapFramingsFilterSpotId, framingSpotOptions])

  const framingPlaceAt = useCallback((lat: number, lon: number) => {
    const saved = savedSpotAt(personalSpots, lat, lon, selectedPersonalSpotId)
    return saved ?? { id: framingGeoSpotId(lat, lon), name: framingCoordsLabel(lat, lon) }
  }, [personalSpots, selectedPersonalSpotId])

  const activeCapture = immersive
    ? libraryFramings.find(row => row.id === activeFramingId)
    : undefined
  const tripodPosition = framingPosition ?? spot
  const tripodPlace = useMemo(() => tripodPosition
    ? framingPlaceAt(tripodPosition.lat, tripodPosition.lon) : null, [tripodPosition, framingPlaceAt])
  const currentFramingSpot = useMemo(() => framingPanelSpot(tripodPlace, activeCapture),
    [tripodPlace, activeCapture])
  const movedM = activeCapture && tripodPosition
    ? tripodDistanceM(activeCapture, tripodPosition.lat, tripodPosition.lon) : 0

  const canSaveFraming =
    mode === 'ground' && tripodPlace != null && immersiveCanSaveFraming

  const nearbySpot = useMemo(() => {
    const pos = framingPosition ?? spot
    if (!immersive || !framingsOpen || !pos || activeCapture) return null
    if (currentFramingSpot && framingCounts.has(currentFramingSpot.id)) return null
    return nearbyFramingSpot(personalSpots, pos, framingCounts)
  }, [immersive, framingsOpen, framingPosition, spot, activeCapture, currentFramingSpot, personalSpots, framingCounts])

  // Camera changes live outside React. Sample only while the editing controls are visible.
  useEffect(() => {
    if (!framingsOpen || !activeCapture || framingsEditor || pendingCamera) {
      setFramingChanged(false)
      return
    }
    const check = () => {
      const view = framingApiRef.current?.getEditSnapshot()
      setFramingChanged(!!view && framingHasChanges(activeCapture, view, playheadUtcMsRef.current, getImmersiveView()))
    }
    check()
    const timer = window.setInterval(check, 250)
    return () => window.clearInterval(timer)
  }, [framingsOpen, activeCapture, framingsEditor, pendingCamera, canSaveFraming])

  function leaveFraming(proceed: () => void, exit = false) {
    const view = framingApiRef.current?.getEditSnapshot()
    if (activeCapture && !pendingCamera && view &&
      framingHasChanges(activeCapture, view, playheadUtcMsRef.current, getImmersiveView())) {
      setLeavePrompt({ exit, dirtyName: activeCapture.name, proceed })
    } else if (exit) {
      setLeavePrompt({ exit, dirtyName: null, proceed })
    } else {
      proceed()
    }
  }

  function requestSaveCurrentFraming() {
    const api = framingApiRef.current
    const view = api?.getSnapshot()
    if (!api || !view || !spot) return
    const live = getImmersiveView()
    const { lat, lon } = live ?? spot
    // Read the tripod at capture time. The list filter is independent of the camera.
    const place = framingPlaceAt(lat, lon)
    const defaultSpot = activeCapture
      ? { id: activeCapture.spotId }
      : nearbyFramingSpot(personalSpots, { lat, lon })?.spot ?? place
    const existingNames = libraryFramings
      .filter(row => row.spotId === defaultSpot.id)
      .map(row => row.name)
    const copyName = activeCapture && t('framings.copyName', { name: activeCapture.name })
    setFramingsEditor({
      name: copyName && !existingNames.includes(copyName) && copyName.length <= 68
        ? copyName : suggestFramingName(view, existingNames),
      ...framingCaptureTime(playheadUtcMs, lat, lon),
      lat,
      lon,
      heightM: live?.groundElevM ?? spot.heightM,
      view,
      attachId: defaultSpot.id.startsWith('geo:') ? '' : defaultSpot.id,
      spotId: place.id,
      spotName: place.name,
    })
  }

  // Persist the shot before touching WebGL or IndexedDB. A late thumbnail
  // must never replace a newer capture, undo a rename, or revive a deleted shot.
  const attachThumbnail = useCallback(async (shot: PersonalFraming) => {
    const thumbId = await storeFramingThumb(await framingApiRef.current?.captureThumb(shot.view))
    if (!thumbId) return
    const current = framingsRef.current.find(row => row.id === shot.id)
    if (!current || current.view !== shot.view) {
      void deleteFramingThumb(thumbId)
      return
    }
    const next = framingsRef.current.map(row => row === current ? { ...row, thumbId } : row)
    if (!savePersonalFramings(next)) {
      void deleteFramingThumb(thumbId)
      return
    }
    framingsRef.current = next
    setPersonalFramings(next)
    if (current.thumbId) void deleteFramingThumb(current.thumbId)
  }, [])

  function saveFramingChanges() {
    const api = framingApiRef.current
    const view = api?.getSnapshot()
    if (!api || !activeCapture || !view || pendingCamera) return
    const { id, name, thumbId: oldThumb } = activeCapture
    const utcMs = playheadUtcMs
    const tripod = getImmersiveView()
    if (!framingHasChanges(activeCapture, view, utcMs, tripod)) return
    const updated = updateFramingCapture(activeCapture, view, utcMs, oldThumb, tripod)
    if (!commitFramings(list => list.map(row => row.id === id ? updated : row))) return
    api.lockSnapshot(view)
    const day = framingNightGroupDay(updated.peakLocal)
    setFramingsCalendarDay(day)
    setFramingsCalendarMonth(framingMonthFromDay(day))
    track('framing_save', { is_new: false })
    pushToast({ message: t('framings.updated', { name }) })
    void attachThumbnail(updated)
  }

  const submitFramingEditor = useCallback(
    (draft: FramingsEditorDraft) => {
      const newSpot = draft.attachId === 'create' && draft.newSpotName
        ? createPersonalSpot({
            name: draft.newSpotName, lat: draft.lat, lon: draft.lon,
            heightM: draft.heightM, bearingDeg: draft.view.bearingDeg,
          }) : null
      if (newSpot) newSpot.groundNight = groundForNewSpot(newSpot)
      const linked = newSpot ?? personalSpots.find(s => s.id === draft.attachId)
      if (draft.id) {
        const { id, name } = draft
        if (!commitFramings((list) => {
          const renamed = renamePersonalFraming(list, id, name)
          return renamed.map(row => row.id !== id ? row : {
            ...row, status: draft.status,
            ...(linked || !draft.spotId.startsWith('geo:') ? framingAttachment(draft, linked) : {}),
          })
        })) return
        if (newSpot) setPersonalSpots(list => upsertPersonalSpot(list, newSpot))
        track('framing_save', { is_new: false })
        setFramingsEditor(null)
        return
      }
      const created = createPersonalFraming({
        ...draft, source: 'immersive',
        ...framingAttachment(draft, linked),
      })
      if (!commitFramings(list => upsertPersonalFraming(list, created))) return
      if (newSpot) setPersonalSpots(list => upsertPersonalSpot(list, newSpot))
      framingApiRef.current?.lockSnapshot(created.view)
      setDockGroup(null)
      setActiveFramingId(created.id)
      track('framing_save', { is_new: true })
      const nightDay = framingNightGroupDay(created.peakLocal)
      setFramingsCalendarDay(nightDay)
      setFramingsCalendarMonth(framingMonthFromDay(nightDay))
      setFramingsDisplay('list')
      setFramingsEditor(null)
      setFramingsOpen(true)
      void attachThumbnail(created)
    },
    [personalSpots, attachThumbnail, commitFramings, groundForNewSpot],
  )

  const editFraming = useCallback((framing: PersonalFraming) => {
    setFramingsEditor({ ...framing, attachId: framing.spotId.startsWith('geo:') ? '' : framing.spotId })
  }, [])

  useEffect(() => {
    if (!immersive) {
      setDockGroup(null)
      setImmersiveFilter('current')
      setActiveFramingId(null)
      setFramingOrigin(null)
      setPendingCamera(null)
    } else if (immersiveFilter === 'unlinked' && framingSpotOptions.some(opt => opt.id.startsWith('geo:'))) {
      return
    } else if (immersiveFilter !== 'current' && immersiveFilter !== 'all' &&
      !framingSpotOptions.some(opt => opt.id === immersiveFilter)) {
      setImmersiveFilter('current')
    }
  }, [immersive, immersiveFilter, framingSpotOptions])

  function moveFramingTripod(next: NonNullable<typeof spot>) {
    // Changing the origin props remounts WebGL. Move the eye first whenever
    // the mounted terrain can cover the shot, just like a drop on the map.
    const sameOrigin = spot?.lat === next.lat && spot.lon === next.lon
    if (immersive || sameOrigin) {
      const result = getImmersiveCommands()?.teleportTo(next.lat, next.lon, { loadedOnly: !sameOrigin })
      if (result === 'moved' || result === 'loading') return
    }
    setSpot(next)
  }

  const enteringFromLibrary = useRef(false)
  function restoreFraming(row: PersonalFraming) {
    // A linked spot organizes the library. Only the capture fixes the tripod.
    const linked = personalSpots.find(s => s.id === row.spotId && s.lat === row.lat && s.lon === row.lon)
    const live = immersive ? getImmersiveView() : null
    const here = live ?? spot
    const samePlace = immersive && here && tripodDistanceM(row, here.lat, here.lon) < 0.001
    const enter = () => {
      if (immersive && spot && !samePlace && row.id !== activeFramingId && !framingOrigin) {
        const api = framingApiRef.current
        const view = api?.getSnapshot(true)
        if (view) {
          const origin = live ? {
            ...spot, lat: live.lat, lon: live.lon, heightM: live.groundElevM,
          } : spot
          setFramingOrigin({
            spot: origin,
            spotId: savedSpotAt(personalSpots, origin.lat, origin.lon, selectedPersonalSpotId)?.id ?? null,
            date, utcMs: playheadUtcMs, activeId: activeFramingId, flat: flatTerrain,
            camera: { view, freeView: !api?.canSave(), vfov: live?.stageVfovDeg, locked: api?.locked },
          })
        }
      }
      setDockGroup(null)
      setActiveFramingId(row.id)
      setSelectedPersonalSpotId(linked?.id ?? null)
      setFramingsEditor(null)
      setMySpotsOpen(false)
      const peak = Date.parse(row.peakUtc)
      if (Number.isFinite(peak)) {
        setDate(civilDateFromUtc(peak, row))
        setPlayheadUtcMs(peak)
      }
      const { bearingDeg, pitchDeg } = row.view
      setImmersiveLook({ bearingDeg, pitchDeg })
      setPendingCamera({ view: row.view })
      if (samePlace) return
      if (!immersive) enteringFromLibrary.current = framingsOpen && !isPhone
      if (isPhone) setFramingsOpen(false)
      moveFramingTripod({
        lat: row.lat, lon: row.lon, heightM: row.heightM ?? 0,
        bearingDeg, pitchDeg,
      })
      if (!immersive) setFlatTerrain(false)
      setMode('ground')
    }
    if (immersive) enter()
    else gateImmersiveEnter(enter)
  }

  function returnToOrigin() {
    if (!framingOrigin) return
    const { camera, spot, date, utcMs, spotId, flat, activeId } = framingOrigin
    if (isPhone) setFramingsOpen(false)
    setMySpotsOpen(false)
    setSelectedPersonalSpotId(spotId)
    setActiveFramingId(activeId)
    moveFramingTripod(spot)
    setDate(date)
    setPlayheadUtcMs(utcMs)
    setFlatTerrain(flat)
    setImmersiveLook({ bearingDeg: camera.view.bearingDeg, pitchDeg: camera.view.pitchDeg })
    setPendingCamera(camera)
    setFramingOrigin(null)
  }

  useEffect(() => {
    if (!immersive || !pendingCamera) return
    const { view, freeView, vfov, locked } = pendingCamera
    let lockApplied = false
    const apply = () => {
      const api = framingApiRef.current
      if (!api) return
      api.applySnapshot(view, freeView, vfov)
      // Camera retries must not undo a manual unlock.
      if (!lockApplied) {
        api.lockSnapshot(view, locked ?? !freeView)
        lockApplied = true
      }
    }
    apply()
    // Reapply after the scene has mounted. Cancel stale retries on navigation.
    const retry = window.setTimeout(apply, 120)
    const finish = window.setTimeout(() => {
      apply()
      setPendingCamera(null)
    }, 400)
    return () => {
      window.clearTimeout(retry)
      window.clearTimeout(finish)
    }
  }, [immersive, pendingCamera])

  const tripodEditMove = immersive && editingSpot != null && editMovesWithTripod
  const tripodPos = useTripodPosition(tripodEditMove)

  /** Save the live tripod: dock moves and walking never update `spot`. */
  const requestSaveTripodSpot = useCallback(() => {
    const view = getImmersiveView()
    if (!view) return
    const saved = savedSpotAt(personalSpots, view.lat, view.lon)
    if (saved) {
      openRenameInImmersive(saved)
      return
    }
    openSaveDialog({
      lat: view.lat,
      lon: view.lon,
      heightM: view.groundElevM,
      bearingDeg: ((view.yawDeg % 360) + 360) % 360,
      // Spot pitch is the globe camera tilt on fly-to, not the 3D view pitch.
      pitchDeg: spot?.pitchDeg ?? 55,
    })
  }, [personalSpots, openRenameInImmersive, openSaveDialog, spot?.pitchDeg])

  /** 3D rail pick: move the scene to that spot instead of leaving for the globe. */
  const selectPersonalSpotInImmersive = useCallback(
    (saved: PersonalSpot) => {
      setSelectedPersonalSpotId(saved.id)
      if (isPhone) setMySpotsOpen(false)
      const view = getImmersiveView()
      if (view && savedSpotAt([saved], view.lat, view.lon)) return
      const isAppSpot =
        spot != null && savedSpotAt([saved], spot.lat, spot.lon) != null
      if (isAppSpot) {
        // Same props would not rebuild the scene: teleport back from the dock move.
        const commands = getImmersiveCommands()
        commands?.teleportTo(saved.lat, saved.lon)
        commands?.setYaw(saved.bearingDeg)
        return
      }
      setImmersiveLook({ bearingDeg: saved.bearingDeg, pitchDeg: 0 })
      setSpot({
        lat: saved.lat,
        lon: saved.lon,
        heightM: saved.heightM ?? 0,
        bearingDeg: saved.bearingDeg,
        pitchDeg: saved.pitchDeg,
      })
    },
    [isPhone, spot],
  )

  const [stripOpen, setStripOpen] = useState(false)
  const [mapDock, setMapDock] = useState<ImmersiveMapSettings>(() => {
    const saved = loadAppSettings().immersiveMap
    if (!shareLink?.map) return saved
    return withDesktopMapMode(saved, shareLink.map)
  })
  useEffect(() => {
    patchAppSettings({ immersiveMap: mapDock })
  }, [mapDock])
  useEffect(() => {
    if (!immersive) setStripOpen(false)
  }, [immersive])
  const mapDockDesktopFits = useMatchMedia(MAP_DOCK_DESKTOP_MQ)
  /** Phone, and tablets too narrow for a side dock: large → top half. */
  const mapDockPhoneBand = isPhone || !mapDockDesktopFits
  const shortViewfinder = useMatchMedia('(orientation: landscape) and (max-height: 480px)')
  const mapDockMode = spotMode || pickingGround ? 'large' : isPhone ? phoneMapMode(mapDock.desktopMode) : mapDock.desktopMode
  // Strip view: hide the map dock without changing the saved preference.
  const dockLayout: MapDockLayout | null = !immersive || stripOpen
    ? null
    : mapDockMode === 'hidden'
      ? null
      : mapDockMode === 'mini'
        ? 'mini'
        : mapDockPhoneBand
          ? 'half'
          : 'large'
  const mapShareMode: ShareMapMode =
    dockLayout === 'half' ? 'large' : (dockLayout ?? 'hidden')
  const dockSky = useDockSkyOverlay(
    dockLayout,
    playheadUtcMs,
    selectedCelestial,
  )
  const cycleMapDock = useCallback(() => {
    if (spotMode || pickingGround) {
      switchAlignment(null)
      setMapDock(prev => withDesktopMapMode(prev, 'hidden'))
      return
    }
    const next = withDesktopMapMode(
      mapDock,
      isPhone ? nextPhoneMapMode(mapDock.desktopMode) : nextDesktopMapMode(mapDock.desktopMode),
    )
    setMapDock(next)
    track('map_dock_change', {
      state: mapDockPhoneBand && next.desktopMode === 'large' ? 'half' : next.desktopMode,
    })
  }, [isPhone, mapDockPhoneBand, mapDock, spotMode, pickingGround, switchAlignment])
  const mapDockButtonLabel =
    mapDockMode === 'hidden'
      ? isPhone
        ? t('immersive.mapDock.toHalf')
        : t('immersive.mapDock.toMini')
      : mapDockMode === 'mini'
        ? mapDockPhoneBand
          ? t('immersive.mapDock.toHalf')
          : t('immersive.mapDock.toLarge')
        : t('immersive.mapDock.toHidden')
  const [teleportConfirm, setTeleportConfirm] = useState<{
    lat: number
    lon: number
    km: number
  } | null>(null)
  const onTripodPlaceRequest = useCallback(
    (lat: number, lon: number, distanceFromRegionM: number) => {
      const nearRadiusM = getImmersiveView()?.nearRadiusM ?? Infinity
      if (distanceFromRegionM > nearRadiusM) {
        setTeleportConfirm({ lat, lon, km: distanceFromRegionM / 1000 })
        return
      }
      getImmersiveCommands()?.teleportTo(lat, lon)
    },
    [],
  )
  const onDockExpandRequest = useCallback(() => {
    setMapDock((prev) => withDesktopMapMode(prev, 'large'))
  }, [])
  const onDockShrinkRequest = useCallback(() => {
    if (spotMode || pickingGround) switchAlignment(null)
    setMapDock((prev) => withDesktopMapMode(prev, 'mini'))
  }, [spotMode, pickingGround, switchAlignment])
  const onDockCloseRequest = useCallback(() => {
    if (spotMode || pickingGround) switchAlignment(null)
    setMapDock((prev) => withDesktopMapMode(prev, 'hidden'))
  }, [spotMode, pickingGround, switchAlignment])
  useEffect(() => {
    if (!immersive || !dockLayout) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pickingGround || alignmentMode) return
      if (event.target instanceof HTMLElement) {
        const tag = event.target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target.isContentEditable) return
      }
      // A modal over the dock (e.g. sky brightness) owns this Escape.
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return
      if (dockLayout === 'large' || dockLayout === 'half') onDockShrinkRequest()
      else onDockCloseRequest()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [immersive, dockLayout, onDockShrinkRequest, onDockCloseRequest, pickingGround, alignmentMode])
  // Phone / short-landscape bands — class mirror so dock CSS cannot miss when
  // @media alone fails (Safari zoom / odd viewports). Geometry via
  // useOperatePhoneLandscape (innerWidth/Height), not matchMedia only.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('operate-phone', isPhone || isPhoneLandscape)
    root.classList.toggle('operate-phone-landscape', isPhoneLandscape)
    return () => {
      root.classList.remove('operate-phone', 'operate-phone-landscape')
    }
  }, [isPhone, isPhoneLandscape])

  // Layout effect: the map dock measures its container in MapCanvas effects.
  useLayoutEffect(() => {
    const root = document.documentElement
    const large = dockLayout === 'large'
    const half = dockLayout === 'half'
    const mini = dockLayout === 'mini'
    // Phone landscape: the half dock splits left/right (a top half leaves ~160px of 3D).
    const halfSide = half && isPhoneLandscape
    root.style.setProperty(
      '--map-dock-left',
      large
        ? largeDockLeftCss(mapDock.largeWidthFrac)
        : halfSide
          ? phoneLandscapeHalfDockLeftCss()
          : '0px',
    )
    root.style.setProperty('--map-dock-top', half && !halfSide ? '50%' : '0px')
    root.classList.toggle('map-dock-mini', mini)
    root.classList.toggle('map-dock-large', large)
    root.classList.toggle('map-dock-half', half)
    return () => {
      root.style.setProperty('--map-dock-left', '0px')
      root.style.setProperty('--map-dock-top', '0px')
      root.classList.remove('map-dock-mini', 'map-dock-large', 'map-dock-half')
    }
  }, [dockLayout, isPhoneLandscape, mapDock.largeWidthFrac])
  useShareLinkUrlSync({
    enabled: immersive,
    utcMs: playheadUtcMs,
    map: mapShareMode,
    targetId,
  })
  const { show: showToast } = useAppToast()
  const shareCurrentView = useCallback(async () => {
    const url = currentShareUrl(playheadUtcMsRef.current, mapShareMode, targetId)
    if (!url) return
    const result = await shareOrCopyUrl(url, {
      preferNativeShare: isPhone,
      title: t('immersive.share.shareTitle'),
    })
    if (result === 'copied') showToast(t('immersive.share.copied'))
    else if (result === 'failed') showToast(t('immersive.share.failed'), 'error')
    track('share_link', { result })
  }, [isPhone, t, showToast, mapShareMode, targetId])
  const wasImmersiveRef = useRef(false)
  useEffect(() => {
    if (immersive && !wasImmersiveRef.current) track('immersive_enter')
    if (!immersive && wasImmersiveRef.current) track('immersive_exit')
    wasImmersiveRef.current = immersive
  }, [immersive])

  // Keep the desktop library mounted when a shot opens the 3D view.
  useEffect(() => {
    if (!immersive) setSkySearchOpen(false)
    setMySpotsOpen(false)
    if (!immersive || !enteringFromLibrary.current) setFramingsOpen(false)
    enteringFromLibrary.current = false
    switchAlignment(null)
    setFramingsEditor(null)
    if (immersive) setInfoDrawerOpen(false)
  }, [immersive, switchAlignment])

  /**
   * Keep the last immersive Three.js scene mounted (hidden) while the user is
   * back on the map at the SAME spot — quit→relaunch must not rebuild terrain.
   */
  const [parkedImmersiveSpot, setParkedImmersiveSpot] =
    useState<SpotState | null>(null)

  useEffect(() => {
    if (immersive && spot) setParkedImmersiveSpot(spot)
  }, [immersive, spot])

  useEffect(() => {
    if (!parkedImmersiveSpot || !spot) return
    const same =
      Math.abs(parkedImmersiveSpot.lat - spot.lat) < 1e-6 &&
      Math.abs(parkedImmersiveSpot.lon - spot.lon) < 1e-6
    if (!same) setParkedImmersiveSpot(null)
  }, [spot, parkedImmersiveSpot])

  const keepImmersiveMounted =
    parkedImmersiveSpot != null &&
    spot != null &&
    Math.abs(parkedImmersiveSpot.lat - spot.lat) < 1e-6 &&
    Math.abs(parkedImmersiveSpot.lon - spot.lon) < 1e-6
  const originName = framingOrigin?.spotId
    ? personalSpots.find(saved => saved.id === framingOrigin.spotId)?.name
    : null
  const returnLabel = originName ? t('framings.returnTo', { name: originName }) : t('framings.returnToStart')
  const mountImmersive = immersive || keepImmersiveMounted
  const showTimeline =
    (!immersive || immersiveTerrainReady) &&
    !timelapsePreviewPlaying &&
    !immersiveMovePadOpen
  const meteors = useMeteorShowers(playheadUtcMs,observer.lat,timelineLon,immersive,onPlayheadChange)
  const weatherLocation = spot
    ? { lat: spot.lat, lon: spot.lon }
    : null

  return (
    <TimelineRangeProvider>
    <div className="app">
      {/* Keep the map mounted across immersive sessions — remounting it was
          rewriting spot.heightM via DEM and forcing a full Three.js rebuild. */}
      <div
        className={
          !immersive
            ? 'map-host'
            : dockLayout
              ? `map-host is-docked is-docked--${dockLayout}`
              : 'map-host is-covered'
        }
        aria-hidden={immersive && !dockLayout}
        role={dockLayout === 'mini' ? 'button' : dockLayout ? 'region' : undefined}
        tabIndex={dockLayout === 'mini' ? 0 : undefined}
        title={dockLayout === 'mini' ? t('immersive.mapDock.expand') : undefined}
        aria-label={
          dockLayout === 'mini'
            ? t('immersive.mapDock.expand')
            : dockLayout
              ? t('immersive.mapDock.regionAria')
              : undefined
        }
        onClick={dockLayout === 'mini' ? () => onDockExpandRequest() : undefined}
        onKeyDown={
          dockLayout === 'mini'
            ? (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onDockExpandRequest()
              }
            : undefined
        }
      >
        <MapCanvas
          mode={mode}
          threeDimensional={threeDimensional}
          basemapMode={basemapMode}
          plHeatmapEnabled={plHeatmapEnabled}
          plHeatmapOpacity={plHeatmapOpacity}
          plLegendOpen={plLegendOpen}
          onPlLegendOpenChange={setPlLegendOpen}
          auroraEnabled={showMapAurora}
          onAuroraEnabledChange={setAuroraEnabled}
          onAuroraLegendChange={setAuroraLegend}
          addressSearchOpen={addressSearchOpen}
          spot={spot}
          onModeChange={(next, opts) => {
            // Only flip flatTerrain on enter — resetting it on exit remounts
            // the parked same-spot scene and starts a DEM load in the background.
            if (next === 'ground') {
              const nextFlat = Boolean(opts?.flatTerrain)
              gateImmersiveEnter(() => {
                setFlatTerrain(nextFlat)
                setMode('ground')
              }, { flatTerrain: nextFlat })
              return
            }
            leaveFraming(() => setMode(next))
          }}
          onSpotChange={(next) => {
            const moved =
              !spot ||
              Math.abs(spot.lat - next.lat) >= 1e-6 ||
              Math.abs(spot.lon - next.lon) >= 1e-6
            setSpot(next)
            // Height-only DEM updates must not clear a saved selection.
            if (!moved) return
            if (editingSpot) {
              setEditingSpot((prev) =>
                prev
                  ? {
                      ...prev,
                      lat: next.lat,
                      lon: next.lon,
                      heightM: next.heightM,
                      bearingDeg: next.bearingDeg,
                      pitchDeg: next.pitchDeg,
                    }
                  : null,
              )
              setSelectedPersonalSpotId(editingSpot.id)
              return
            }
            // Map place → temporary pin (weather follows pin; list selection cleared if moved).
            const saved = selectedPersonalSpotId
              ? personalSpots.find((row) => row.id === selectedPersonalSpotId)
              : null
            const same =
              saved != null &&
              Math.abs(saved.lat - next.lat) < 1e-6 &&
              Math.abs(saved.lon - next.lon) < 1e-6
            if (!same) setSelectedPersonalSpotId(null)
          }}
          onThreeDimensionalChange={(next) => {
            setThreeDimensional(next)
            track('map_3d_toggle', { enabled: next })
          }}
          onBasemapModeChange={(next) => {
            setBasemapMode(next)
            track('basemap_change', { mode: next })
          }}
          onBasemapApplyingChange={setBasemapApplying}
          onPlHeatmapEnabledChange={(next) => {
            setPlHeatmapEnabled(next)
            track('pl_heatmap_toggle', { enabled: next })
            if (!next) setPlLegendOpen(false)
          }}
          onPlHeatmapOpacityChange={setPlHeatmapOpacity}
          onAddressSearchOpenChange={setAddressSearchOpen}
          skyUtcMs={scrubbingMapTime ? mapPreviewTime : playheadUtcMs}
          mySpotsOpen={mySpotsOpen}
          onMySpotsOpenChange={(open) => {
            setMySpotsOpen(open)
            if (!open && !editingSpot) setPersonalSpotPicking(false)
            if (open) {
              track('my_spots_open')
              setFramingsOpen(false)
              setAddressSearchOpen(false)
              setInfoDrawerOpen(false)
            }
          }}
          framingsOpen={framingsOpen}
          onFramingsOpenChange={(open) => {
            setFramingsOpen(open)
            if (open) {
              track('framings_open')
              setMySpotsOpen(false)
              if (!editingSpot) setPersonalSpotPicking(false)
              setAddressSearchOpen(false)
              setInfoDrawerOpen(false)
              setFramingsEditor(null)
            }
          }}
          personalSpots={personalSpotsForMap}
          framingCounts={framingCounts}
          framingPreview={immersive ? null : mapPreview}
          personalSpotFolders={personalSpotFolders}
          selectedPersonalSpotId={selectedPersonalSpotId}
          personalSpotPicking={personalSpotPicking || (editingSpot != null && !immersive)}
          onPlacePersonalSpot={onPlacePersonalSpot}
          onSelectPersonalSpot={selectPersonalSpot}
          onActivateWorkingPin={activateWorkingPin}
          flyToPersonalSpotId={flyToPersonalSpotId}
          onFlyToPersonalSpotHandled={onFlyToPersonalSpotHandled}
          showAllPersonalSpotsToken={0}
          onRequestSaveSpot={onRequestSaveSpot}
          onRequestEditSpot={onRequestEditSpot}
          markerMenuOpen={markerMenuOpen}
          onMarkerMenuOpenChange={setMarkerMenuOpen}
          skipOnboardingIntro={shareLink != null}
          docked={dockLayout}
          onDockExpandRequest={onDockExpandRequest}
          onDockPlaceRequest={onTripodPlaceRequest}
          dockSky={dockSky}
          onMapChange={setAlignmentMap}
          dockActivePersonalSpotId={tripodSavedSpot?.id ?? null}
        />
      </div>
      {dockLayout && alignmentMap && libraryFramings.length > 0 && !pickingGround && !spotMode && !timelapsePreviewPlaying && !framingsEditor && (
        <DockFramings map={alignmentMap} shots={libraryFramings} activeId={activeFramingId}
          onPick={ids => {
            setDockGroup(new Set(ids))
            setLibrarySession(n => n + 1)
            setFramingsDisplay('list')
            setFramingsEditor(null)
            setMySpotsOpen(false)
            setFramingsOpen(true)
          }}
        />
      )}
      {dockLayout ? (
        <ImmersiveMapDockChrome
          alignmentMode={alignmentMode}
          onAlignmentChange={switchAlignment}
          layout={dockLayout}
          largeWidthFrac={mapDock.largeWidthFrac}
          onLargeWidthCommit={(frac) =>
            setMapDock((prev) => ({ ...prev, largeWidthFrac: frac }))
          }
          onShrink={isPhone ? undefined : onDockShrinkRequest}
          onClose={onDockCloseRequest}
          sky={dockSky}
          basemapMode={basemapMode}
          basemapApplying={basemapApplying}
          onBasemapModeChange={(next) => {
            setBasemapMode(next)
            track('basemap_change', { mode: next })
          }}
          savedSpotName={tripodSavedSpot?.name ?? null}
          onSaveSpot={requestSaveTripodSpot}
        />
      ) : null}
      {mountImmersive && spot != null ? (
        <div
          className="immersive-host"
          hidden={!immersive}
          aria-hidden={!immersive}
          style={
            immersive
              ? undefined
              : {
                  position: 'fixed',
                  inset: 0,
                  visibility: 'hidden',
                  pointerEvents: 'none',
                }
          }
        >
          <ImmersiveView
            groundNight={(tripodSavedSpot ? tripodSavedSpot.groundNight : draftGround) ?? DEFAULT_GROUND_NIGHT}
            onGroundNightChange={changeGroundNight}
            meteorControl={meteors}
            celestialSearchOpen={immersive && skySearchOpen}
            setCelestialSearchOpen={toggleSkySearch}
            active={immersive}
            selectedShot={activeCapture}
            tripodShots={showTripods ? libraryFramings : null}
            onPickTripodShot={row => leaveFraming(() => restoreFraming(row))}
            onTripodPlaceRequest={onTripodPlaceRequest}
            lat={spot.lat}
            lon={spot.lon}
            groundElevationM={spot.heightM}
            bearingDeg={immersiveLook?.bearingDeg ?? spot.bearingDeg}
            initialPitchDeg={immersiveLook?.pitchDeg ?? 0}
            skyUtcMs={playheadUtcMs}
            onSkyUtcChange={onPlayheadChange}
            date={date}
            selectedCelestial={selectedCelestial}
            onSelectCelestial={setSelectedCelestial}
            onTerrainReadyChange={setImmersiveTerrainReady}
            onStormKpChange={setStormKp}
            onTimelapsePreviewPlayingChange={setTimelapsePreviewPlaying}
            onMovePadOpenChange={setImmersiveMovePadOpen}
            movePadSuppressed={dockLayout === 'half'}
            onStripOpenChange={setStripOpen}
            flatTerrain={flatTerrain}
            terrainQuality={effectiveTerrainQuality}
            alignment={{ mode: alignmentMode, change: switchAlignment, map: alignmentMap, pickingGround,
              docked: !isPhone || (wideLandscape && alignmentMode === 'spot'),
              onPickingGround: setPickingGround, pollution: plHeatmapEnabled }}
            railWidthPx={mapRailWidthPx}
            onRailWidthChange={onMapRailWidthChange}
            framingsOpen={framingsOpen}
            onFramingsOpenChange={(open) => {
              setFramingsOpen(open)
              if (open) {
                setSkySearchOpen(false)
                setMySpotsOpen(false)
                setFramingsEditor(null)
              }
            }}
            onFramingCanSaveChange={setImmersiveCanSaveFraming}
            framingApiRef={framingApiRef}
            initialView={linkSession ? linkInitialView : undefined}
            onShareView={shareCurrentView}
            toolbarExtras={
              <>
              {!stripOpen ? (
              <button
                type="button"
                className={
                  dockLayout
                    ? 'celestial-dock__toggle immersive__map-dock-btn is-active'
                    : 'celestial-dock__toggle immersive__map-dock-btn'
                }
                aria-pressed={dockLayout != null}
                aria-label={mapDockButtonLabel}
                title={mapDockButtonLabel}
                onClick={cycleMapDock}
              >
                <MapDockIcon size={16} state={dockLayout ?? 'hidden'} />
              </button>
              ) : null}
              {!isPhone && <button
                type="button"
                className="celestial-dock__toggle immersive__share-btn"
                aria-label={
                  isPhone
                    ? t('immersive.share.shareView')
                    : t('immersive.share.copyLink')
                }
                title={
                  isPhone
                    ? t('immersive.share.shareView')
                    : t('immersive.share.copyLink')
                }
                onClick={() => {
                  void shareCurrentView()
                }}
              >
                <ShareLinkIcon size={16} />
              </button>}
              </>
            }
            onExit={() => leaveFraming(() => {
              setLinkSession(false)
              setImmersiveLook(null)
              setImmersiveTerrainReady(false)
              setTimelapsePreviewPlaying(false)
              setImmersiveMovePadOpen(false)
              setMySpotsOpen(false)
              setFramingsOpen(false)
              setFramingsEditor(null)
              setMode('orbit')
            }, true)}
          />
          {immersive && framingOrigin && (!isPhone || !framingsOpen) && !mySpotsOpen && (
            <button type="button" className="framings-return" onClick={() => leaveFraming(returnToOrigin)}
              title={returnLabel}>
              ↶ {returnLabel}
            </button>
          )}
        </div>
      ) : null}

      {!immersive && isPhone ? (
        <MobileTopDrawer
          open={infoDrawerOpen}
          onOpenChange={(open) => {
            setInfoDrawerOpen(open)
            if (open) {
              setMySpotsOpen(false)
              setFramingsOpen(false)
              if (!editingSpot) setPersonalSpotPicking(false)
              setAddressSearchOpen(false)
            }
          }}
        >
          <section className="mobile-top-drawer__section">
            <h3 className="mobile-top-drawer__section-title">
              {t('map.drawer.sectionOverview')}
            </h3>
            <OverviewCard
              lat={observer.lat}
              lon={observer.lon}
              elevationM={observer.elevationM}
              date={date}
              playheadUtcMs={playheadUtcMs}
              onDateChange={onDateChange}
              onPlayheadChange={onPlayheadChange}
              embedded
            />
          </section>
          <section className="mobile-top-drawer__section mobile-top-drawer__section--weather">
            <h3 className="mobile-top-drawer__section-title">
              {t('map.drawer.sectionWeather')}
            </h3>
            <WeatherCard
              date={date}
              playheadUtcMs={playheadUtcMs}
              location={infoDrawerOpen ? weatherLocation : null}
              embedded
              onHourSelect={(utcMs) => onPlayheadChange(utcMs)}
            />
          </section>
          {bortleCard ? (
            <section className="mobile-top-drawer__section">
              <h3 className="mobile-top-drawer__section-title">
                {t('map.drawer.sectionBortle')}
              </h3>
              {bortleCard}
            </section>
          ) : null}
          <section className="mobile-top-drawer__section">
            <h3 className="mobile-top-drawer__section-title">
              {t('map.drawer.sectionApp')}
            </h3>
            <div className="mobile-top-drawer__actions">
              <button
                type="button"
                className="mobile-top-drawer__action"
                onClick={() => {
                  setInfoDrawerOpen(false)
                  window.dispatchEvent(new Event(OPEN_MAP_SETTINGS_EVENT))
                }}
              >
                {t('settings.title')}
              </button>
              <button
                type="button"
                className="mobile-top-drawer__action"
                onClick={() => {
                  setInfoDrawerOpen(false)
                  openOnboardingIntro()
                }}
              >
                {t('settings.onboarding.replayIntro')}
              </button>
              <button
                type="button"
                className="mobile-top-drawer__action"
                onClick={() => {
                  setInfoDrawerOpen(false)
                  replayMapGuidance()
                }}
              >
                {t('settings.onboarding.replayTour')}
              </button>
              <button
                type="button"
                className="mobile-top-drawer__action"
                onClick={() => {
                  setInfoDrawerOpen(false)
                  window.dispatchEvent(new Event(OPEN_BUG_REPORT_EVENT))
                }}
              >
                {t('settings.bugReport')}
              </button>
            </div>
          </section>
        </MobileTopDrawer>
      ) : null}

      {!immersive && !isPhone ? (
        <div ref={mapColumn} className="map-ui" aria-label={t('map.uiAria')}>
          <div className="ov-anchor">
            <OverviewCard
              lat={observer.lat}
              lon={observer.lon}
              elevationM={observer.elevationM}
              date={date}
              playheadUtcMs={playheadUtcMs}
              onDateChange={onDateChange}
              onPlayheadChange={onPlayheadChange}
              collapsed={overviewCollapsed}
              onCollapsedChange={setOverviewCollapsed}
            />
            <WeatherCard
              date={date}
              playheadUtcMs={playheadUtcMs}
              location={weatherLocation}
              onHourSelect={(utcMs) => onPlayheadChange(utcMs)}
            />
            {bortleCard}
          </div>
        </div>
      ) : null}

      {!immersive && spot && bortleSample ? (
        <SkyBrightnessPanel
          open={skyBrightnessOpen}
          onClose={() => setSkyBrightnessOpen(false)}
          lat={spot.lat}
          lon={spot.lon}
          elevM={spot.heightM}
          sample={bortleSample}
        />
      ) : null}

      <MySpotsRail
        open={mySpotsOpen}
        onClose={() => {
          setMySpotsOpen(false)
          if (!editingSpot) setPersonalSpotPicking(false)
        }}
        spots={personalSpots}
        framingCounts={framingCounts}
        onFramings={showSpotFramings}
        folders={personalSpotFolders}
        selectedId={selectedPersonalSpotId}
        onSelect={immersive ? selectPersonalSpotInImmersive : selectPersonalSpot}
        onRename={immersive ? openRenameInImmersive : openEditDialog}
        onToggleSpotVisible={onToggleSpotVisible}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onToggleFolderVisible={onToggleFolderVisible}
        onMoveSpotToFolder={onMoveSpotToFolder}
        railWidthPx={mapRailWidthPx}
        onRailWidthChange={onMapRailWidthChange}
        immersive={immersive}
      />

      {!immersive && mapPreview && (
        <aside className="library-map-preview">
          <strong>{mapPreview.name}</strong>
          <small>{t('framings.azimuth')} {Math.round(mapPreview.view.bearingDeg)}° · {t('framings.field')} {Math.round(framingField(mapPreview))}°</small>
          <div className="library-fields">
            <button type="button" className="library-toggle" onClick={() => {
              setMapPreview(null)
              setFramingsOpen(true)
            }}>{t(framingsOpen ? 'common.close' : 'framings.backList')}</button>
            <button type="button" className="library-toggle" data-active="true" onClick={() => {
              setMapPreview(null)
              restoreFraming(mapPreview)
            }}>{t('framings.openView')}</button>
          </div>
        </aside>
      )}
      <FramingsPanel
        key={librarySession}
        onPreview={row => {
          if (isPhone) setFramingsOpen(false)
          setMarkerMenuOpen(false)
          setMapPreview(row)
        }}
        open={framingsOpen}
        onClose={() => {
          setFramingsOpen(false)
          setFramingsEditor(null)
        }}
        mode={immersive ? 'immersive' : 'map'}
        showTripods={showTripods}
        onTripodsChange={visible => {
          setShowTripods(visible)
          try { localStorage.setItem('astro-landscape.framing-tripods', visible ? 'all' : 'off') }
          catch { /* Session only */ }
        }}
        framings={libraryFramings}
        railWidthPx={mapRailWidthPx}
        onRailWidthChange={onMapRailWidthChange}
        counts={framingCounts}
        spotOptions={framingSpotOptions}
        savedSpots={personalSpots}
        dockGroup={immersive ? dockGroup : null}
        filterSpotId={immersive ? (dockGroup ? 'dock' : immersiveFilter) : mapFramingsFilterSpotId}
        onFilterSpotIdChange={id => {
          if (id === 'dock') return
          setDockGroup(null)
          if (immersive) setImmersiveFilter(id)
          else setMapFramingsFilterSpotId(id)
        }}
        currentSpotId={nearbySpot?.spot.id ?? currentFramingSpot?.id ?? null}
        nearbySpot={nearbySpot}
        currentSpotName={tripodPlace?.name ?? null}
        movedM={movedM}
        display={framingsDisplay}
        onDisplayChange={setFramingsDisplay}
        calendarDay={framingsCalendarDay}
        onCalendarDayChange={(day) => {
          setFramingsCalendarDay(day)
          setFramingsCalendarMonth(framingMonthFromDay(day))
        }}
        calendarMonth={framingsCalendarMonth}
        onCalendarMonthChange={(month) => {
          setFramingsCalendarMonth(month)
          if (!framingsCalendarDay.startsWith(month)) {
            setFramingsCalendarDay(`${month}-01`)
          }
        }}
        activeId={activeFramingId}
        activeCapture={activeCapture}
        onDeselect={() => leaveFraming(() => setActiveFramingId(null))}
        changed={framingChanged}
        onUpdateCapture={saveFramingChanges}
        canSaveCurrent={canSaveFraming}
        onRequestSaveCurrent={requestSaveCurrentFraming}
        editor={framingsEditor}
        onEditorChange={setFramingsEditor}
        onSubmitEditor={(draft) => {
          void submitFramingEditor(draft)
        }}
        onDeleteFraming={(id) => {
          const row = personalFramings.find((f) => f.id === id)
          setConfirmDialog({
            kind: 'framing',
            id,
            name: row?.name ?? t('framings.defaultName'),
          })
        }}
        onRestore={restoreFraming}
        onOpenCapture={row => leaveFraming(() => restoreFraming(row))}
        onEdit={editFraming}
      />

      {pendingSave ? (
        <SpotSaveCard
          mode="save"
          name={pendingSaveName}
          lat={pendingSave.lat}
          lon={pendingSave.lon}
          onNameChange={setPendingSaveName}
          onClose={() => {
            setPendingSave(null)
            setPendingSaveName('')
          }}
          onSubmit={commitPendingSave}
        />
      ) : null}

      {editingSpot ? (
        <SpotSaveCard
          mode="edit"
          name={editingName}
          lat={tripodEditMove && tripodPos ? tripodPos.lat : editingSpot.lat}
          lon={tripodEditMove && tripodPos ? tripodPos.lon : editingSpot.lon}
          mapPass={!immersive || tripodEditMove}
          moveWith={immersive ? 'tripod' : 'map'}
          framingCount={framingCounts.get(editingSpot.id)}
          onFramings={() => {
            closeEditDialog()
            showSpotFramings(editingSpot.id)
          }}
          onNameChange={setEditingName}
          onClose={closeEditDialog}
          onSubmit={commitEditingSpot}
          onDelete={requestDeleteEditingSpot}
        />
      ) : null}

      {folderDialog ? (
        <FolderSaveCard
          mode={folderDialog.mode}
          name={folderDialogName}
          onNameChange={setFolderDialogName}
          onClose={() => {
            setFolderDialog(null)
            setFolderDialogName('')
          }}
          onSubmit={commitFolderDialog}
          onDelete={
            folderDialog.mode === 'edit'
              ? requestDeleteFolderFromDialog
              : undefined
          }
        />
      ) : null}

      {confirmAuroraTime && (
        <ConfirmCard
          tone="primary"
          title={t('map.aurora.syncTitle')}
          message={t('map.aurora.syncMessage', {
            current: new Date(playheadUtcMs).toISOString().slice(0,16).replace('T',' '),
            forecast: new Date(forecastTime).toISOString().slice(0,16).replace('T',' '),
          })}
          confirmLabel={t('map.aurora.syncConfirm')}
          onConfirm={() => onPlayheadChange(forecastTime)}
          onClose={() => setAuroraEnabled(false)}
        />
      )}

      {leavePrompt && (
        <ConfirmCard
          title={leavePrompt.exit ? t('immersive.exit') : t('framings.unsaved')}
          message={leavePrompt.dirtyName === null
            ? t('immersive.exitMessage')
            : t('framings.discardMessage', { name: leavePrompt.dirtyName })}
          confirmLabel={leavePrompt.exit ? t('immersive.confirmExit') : t('framings.discard')}
          tone="danger"
          focusCancel={leavePrompt.exit}
          onClose={() => setLeavePrompt(null)}
          onConfirm={() => {
            setLeavePrompt(null)
            leavePrompt.proceed()
          }}
        />
      )}

      {confirmDialog ? (
        <ConfirmCard
          title={
            confirmDialog.kind === 'spot'
              ? t('spots.confirm.deleteSpotTitle')
              : confirmDialog.kind === 'framing'
                ? t('spots.confirm.deleteFramingTitle')
                : t('spots.confirm.deleteFolderTitle')
          }
          message={
            confirmDialog.kind === 'spot'
              ? t('spots.confirm.deleteSpotMsg', { name: confirmDialog.name })
              : confirmDialog.kind === 'framing'
                ? t('spots.confirm.deleteFramingMsg', {
                    name: confirmDialog.name,
                  })
                : t('spots.confirm.deleteFolderMsg', {
                    name: confirmDialog.name,
                  })
          }
          onConfirm={commitConfirmDialog}
          onClose={() => setConfirmDialog(null)}
        />
      ) : null}

      {showTimeline && !stripOpen ? (
        <TimelineDock
          meteors={immersive ? meteors : undefined}
          stormKp={immersive ? stormKp : null}
          lat={observer.lat}
          lon={timelineLon}
          elevationM={observer.elevationM}
          date={date}
          playheadUtcMs={playheadUtcMs}
          clockIsUtc={clockIsUtc}
          zoneUnavailable={zoneUnavailable}
          coveredByLegend={(showMapAurora && auroraLegend !== null) || (showMapPl && plLegendOpen)}
          selectedCelestial={selectedCelestial}
          forceCompact={(immersive && shortViewfinder) || dockLayout === 'half' ||
            (dockLayout === 'mini' && mapDockPhoneBand)}
          onScrubbingChange={setScrubbingMapTime}
          onDateChange={onDateChange}
          onPlayheadChange={onPlayheadChange}
        />
      ) : null}

      {showMapPl ? <PlMapOverlayLegend open={plLegendOpen} /> : null}

      <TerrainQualityDialog
        open={terrainQualityPromptOpen}
        onChoose={onTerrainQualityChoose}
        onCancel={onTerrainQualityCancel}
      />

      {teleportConfirm && immersive ? (
        <ConfirmCard
          title={t('immersive.mapDock.confirmFarTitle')}
          message={t('immersive.mapDock.confirmFarMsg', {
            km: teleportConfirm.km.toLocaleString(locale, {
              maximumFractionDigits: teleportConfirm.km < 10 ? 1 : 0,
            }),
          })}
          confirmLabel={t('immersive.mapDock.confirmFarAction')}
          tone="primary"
          onConfirm={() => {
            const target = teleportConfirm
            if (!target) return
            const outcome = getImmersiveCommands()?.teleportTo(target.lat, target.lon)
            // Only dismiss when the scene accepted the jump. Closing on
            // `ignored` left the pin stuck with no loader (user had to retry).
            if (outcome === 'moved' || outcome === 'loading') {
              setTeleportConfirm(null)
            }
          }}
          onClose={() => setTeleportConfirm(null)}
        />
      ) : null}

      <ToastHost />

      <CoachHost
        plEnabled={showMapPl}
        scope={
          confirmAuroraTime ||
          linkSession ||
          terrainQualityPromptOpen ||
          pendingSave != null ||
          editingSpot != null ||
          confirmDialog != null ||
          folderDialog != null
            ? null
            : immersive
              ? immersiveTerrainReady
                ? 'immersive'
                : null
              : 'map'
        }
      />
    </div>
    </TimelineRangeProvider>
  )
}
