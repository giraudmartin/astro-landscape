import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { setWorkerUrl } from 'maplibre-gl'
import type { Map, MapMouseEvent, Marker, StyleSpecification } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { framingField } from './framingLibrary'
import type { PersonalFraming } from './personalFramings'
import type { AddressSearchResult } from './addressSearch'
import {
  attachImmersiveMapDock,
  distanceM,
  type DockSkyOverlay,
  type ImmersiveMapDockHandle,
  type MapDockLayout,
} from './immersiveMapDock'
import { getImmersiveView } from './immersiveViewBridge'
import { track } from './analytics/umami'
import {
  DEM_MAX_ZOOM,
  IMAGERY_MAX_ZOOM,
  MAPTERHORN_DEM_URL,
  TERRAIN_EXAGGERATION,
} from './globeConstants'
import {
  ensureEsriSafeImageryProtocol,
  ESRI_SAFE_IMAGERY_URL,
} from './esriSafeImagery'
import {
  ensureGlobeImageryBaseProtocol,
  IMAGERY_BASE_LAYER_ID,
  IMAGERY_BASE_SOURCE_ID,
  IMAGERY_BASE_TILE_URL,
} from './globeImageryBase'
import { ensureMapterhornSafeDemProtocol } from './mapterhornSafeDem'
import {
  applyMapSky,
  GROUND_VIEW_UI_THRESHOLD,
  groundViewAmount,
  invalidateMapSkyCache,
  SPOT_ACTION_MIN_ZOOM,
} from './applyMapSky'
import { sunPositionAt } from './celestial'
import { ensureNightShadeLayer, removeCelestialBodyMarkers } from './globeSun'
import { ensureGlobeMilkyWayLayer } from './globeMilkyWay'
import { ensureNightShadeProtocol } from './nightShadeProtocol'
import { ensureLightPollutionProtocol } from './lightPollution/lightPollutionProtocol'
import { ensurePlMapOverlayProtocol } from './lightPollution/plMapOverlayProtocol'
import {
  applyPlMapOverlay,
  getPlHeatmapEnabledForMap,
  isPlMapOverlaySourceReady,
  PL_HEATMAP_ENABLE_ZOOM,
  PL_HEATMAP_MIN_ZOOM,
  PL_MAP_OVERLAY_ATTRIBUTION,
  PL_MAP_OVERLAY_FADE_MS,
  PL_MAP_OVERLAY_LAYER_ID,
  PL_MAP_OVERLAY_MAX_ZOOM,
  PL_MAP_OVERLAY_MIN_ZOOM,
  PL_MAP_OVERLAY_OPACITY_DEFAULT,
  PL_MAP_OVERLAY_REVEAL_TIMEOUT_MS,
  PL_MAP_OVERLAY_SOURCE_ID,
  PL_MAP_OVERLAY_TILE_URL,
  setPlMapOverlayOpacity,
} from './lightPollution/plMapOverlay'
import { AppBrandMark } from './AppBrandMark'
import { MapControlsStack } from './MapControlsStack'
import { loadAppSettings, patchAppSettings } from './appSettings'
import { MapSettingsPanel } from './MapSettingsPanel'
import { OnboardingIntroHost } from './onboarding'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { shouldTriggerMarkerCoach } from './onboarding/coach/coachTriggers'
import {
  filterMapVisiblePersonalSpots,
  fitPersonalSpots,
  renderPersonalSpotMarkers,
  type PersonalMarkerEntry,
  type PersonalSpot,
  type PersonalSpotFolder,
} from './personalSpots'
import { DEFAULT_MAP_VIEW } from './presets'
import { createMapElevationCommitScheduler } from './mapTerrainElevationCommit'
import { skyPaletteFromSunAltitude } from './skyLighting'
import type { BasemapMode } from './basemapMode'
import { applyBasemapMode, waitForStyleLoaded } from './satelliteHybrid'
import {
  LIGHT_POLLUTION_ATTRIBUTION,
  LIGHT_POLLUTION_LAYER_ID,
  LIGHT_POLLUTION_LAYER_MAX_ZOOM,
  LIGHT_POLLUTION_MAX_ZOOM,
  LIGHT_POLLUTION_SOURCE_ID,
  LIGHT_POLLUTION_TILE_URL,
  lightPollutionOpacityExpression,
} from './lightPollution/tiles'
import {
  createSpotActionMarkerElement,
  type SpotActionMarkerController,
} from './spotActionMarker'
import { streetViewUrlAt } from './streetView'
import { useT } from './i18n'

setWorkerUrl(maplibreWorkerUrl)

/** Drop a previous in-flight settle when a new fly starts (avoids stacked polls). */
let cancelActiveGroundSkySettle: (() => void) | null = null

/**
 * After globe→spot flyTo, apply night dim once the camera is in ground framing.
 * Never land on the first frames (that killed the visible zoom-out arc).
 */
function settleGroundSkyAfterFly(
  map: Map,
  minZoom: number,
  onLand: () => void,
): void {
  cancelActiveGroundSkySettle?.()
  let landed = false
  const teardown = () => {
    window.clearInterval(poll)
    window.clearTimeout(hardDeadline)
    map.off('moveend', onMoveEnd)
    if (cancelActiveGroundSkySettle === cancel) cancelActiveGroundSkySettle = null
  }
  const cancel = () => {
    if (landed) return
    landed = true
    teardown()
  }
  cancelActiveGroundSkySettle = cancel
  const finish = (force: boolean) => {
    if (landed) return
    if (!force && map.getZoom() < minZoom) return
    if (!force && map.isMoving()) return
    landed = true
    teardown()
    onLand()
  }
  const onMoveEnd = () => {
    if (map.getZoom() < minZoom) return
    finish(true)
  }
  const poll = window.setInterval(() => finish(false), 160)
  const hardDeadline = window.setTimeout(() => finish(true), 4000)
  map.on('moveend', onMoveEnd)
}

export type CameraMode = 'orbit' | 'ground'

export type SpotState = {
  lat: number
  lon: number
  heightM: number
  bearingDeg: number
  pitchDeg: number
}

type MapCanvasProps = {
  mode: CameraMode
  threeDimensional: boolean
  basemapMode: BasemapMode
  plHeatmapEnabled: boolean
  plHeatmapOpacity: number
  plLegendOpen: boolean
  onPlLegendOpenChange: (next: boolean) => void
  auroraEnabled: boolean
  onAuroraEnabledChange: (enabled: boolean) => void
  onAuroraLegendChange: (next: {validAt?:number} | null) => void
  addressSearchOpen: boolean
  spot: SpotState | null
  onModeChange: (
    mode: CameraMode,
    opts?: { flatTerrain?: boolean },
  ) => void
  onSpotChange: (spot: SpotState) => void
  onThreeDimensionalChange: (next: boolean) => void
  onBasemapModeChange: (next: BasemapMode) => void
  /** Dock chrome (and any host UI) needs the in-flight basemap switch flag. */
  onBasemapApplyingChange?: (applying: boolean) => void
  onPlHeatmapEnabledChange: (next: boolean) => void
  onPlHeatmapOpacityChange: (next: number) => void
  onAddressSearchOpenChange: (open: boolean) => void
  /** UTC ms driving sky / lighting (timeline playhead). */
  skyUtcMs: number
  mySpotsOpen: boolean
  onMySpotsOpenChange: (open: boolean) => void
  framingsOpen: boolean
  onFramingsOpenChange: (open: boolean) => void
  framingPreview: PersonalFraming | null
  framingCounts: ReadonlyMap<string, number>
  personalSpots: PersonalSpot[]
  personalSpotFolders: PersonalSpotFolder[]
  selectedPersonalSpotId: string | null
  personalSpotPicking: boolean
  onPlacePersonalSpot: (input: {
    lat: number
    lon: number
    heightM: number
    bearingDeg: number
    pitchDeg: number
  }) => void
  onSelectPersonalSpot: (spot: PersonalSpot) => void
  /** Opening the pin panel — sync saved-spot list selection if coords match. */
  onActivateWorkingPin: () => void
  flyToPersonalSpotId: string | null
  onFlyToPersonalSpotHandled: () => void
  showAllPersonalSpotsToken: number
  /** Open the save-spot dialog for the current working pin. */
  onRequestSaveSpot: () => void
  /** Open the edit dialog for the selected / matching saved spot. */
  onRequestEditSpot: () => void
  markerMenuOpen: boolean
  onMarkerMenuOpenChange: (open: boolean) => void
  /** Share-link visit: do not auto-open the first-visit intro. */
  skipOnboardingIntro?: boolean
  /** Docked in the immersive view as a flat 2D map (null = normal map). */
  docked?: MapDockLayout | null
  onDockExpandRequest?: () => void
  onDockPlaceRequest?: (lat: number, lon: number, distanceFromRegionM: number) => void
  /** Rise / set and live body rays drawn from the tripod while docked. */
  dockSky?: DockSkyOverlay | null
  onMapChange: (map: Map | null) => void
  /** Saved spot under the tripod while docked: drawn as the active pin. */
  dockActivePersonalSpotId?: string | null
}

const THREE_D_PITCH = 55
const FLAT_PITCH = 0

function demSource(): maplibregl.RasterDEMSourceSpecification {
  return {
    type: 'raster-dem',
    tiles: [MAPTERHORN_DEM_URL],
    encoding: 'terrarium',
    tileSize: 512,
    maxzoom: DEM_MAX_ZOOM - 1,
    attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  }
}

function buildStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    // Globe at low zoom → mercator when close (MapLibre built-in transition).
    projection: { type: 'globe' },
    sources: {
      // Solid z0 under Esri — fills holes while imagery tiles are still loading.
      [IMAGERY_BASE_SOURCE_ID]: {
        type: 'raster',
        tiles: [IMAGERY_BASE_TILE_URL],
        tileSize: 256,
        maxzoom: 0,
      },
      imagery: {
        type: 'raster',
        tiles: [ESRI_SAFE_IMAGERY_URL],
        tileSize: 256,
        maxzoom: IMAGERY_MAX_ZOOM,
        attribution:
          'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      },
      [LIGHT_POLLUTION_SOURCE_ID]: {
        type: 'raster',
        tiles: [LIGHT_POLLUTION_TILE_URL],
        tileSize: 256,
        maxzoom: LIGHT_POLLUTION_MAX_ZOOM,
        attribution: LIGHT_POLLUTION_ATTRIBUTION,
      },
      [PL_MAP_OVERLAY_SOURCE_ID]: {
        type: 'raster',
        tiles: [PL_MAP_OVERLAY_TILE_URL],
        tileSize: 256,
        // The layer gates visibility at camera zoom 6. At a steep pitch its
        // uniform coverage can still need a coarser overview tile.
        minzoom: 0,
        maxzoom: PL_MAP_OVERLAY_MAX_ZOOM,
        attribution: PL_MAP_OVERLAY_ATTRIBUTION,
      },
      terrain: demSource(),
      hillshadeDem: demSource(),
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        // Deep space behind the globe disc.
        paint: { 'background-color': '#1a1c22' },
      },
      {
        id: IMAGERY_BASE_LAYER_ID,
        type: 'raster',
        source: IMAGERY_BASE_SOURCE_ID,
        paint: {
          'raster-opacity': 1,
          'raster-fade-duration': 0,
          'raster-resampling': 'nearest',
        },
      },
      {
        id: 'imagery',
        type: 'raster',
        source: 'imagery',
        paint: {
          'raster-opacity': 1,
          'raster-fade-duration': 0,
          'raster-resampling': 'linear',
        },
      },
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'hillshadeDem',
        paint: {
          'hillshade-exaggeration': 0.22,
          'hillshade-shadow-color': '#1a1208',
          'hillshade-highlight-color': '#fff6e8',
          'hillshade-accent-color': '#5a4630',
          'hillshade-illumination-direction': 315,
          'hillshade-illumination-anchor': 'map',
        },
      },
      {
        id: LIGHT_POLLUTION_LAYER_ID,
        type: 'raster',
        source: LIGHT_POLLUTION_SOURCE_ID,
        // Hard stop before map/city framing — do not overzoom Black Marble blobs.
        maxzoom: LIGHT_POLLUTION_LAYER_MAX_ZOOM,
        paint: {
          'raster-opacity': lightPollutionOpacityExpression(),
          'raster-fade-duration': 0,
          'raster-resampling': 'linear',
        },
      },
      {
        // Coloured PL heatmap — no layer maxzoom; source maxzoom overzooms past z11.
        id: PL_MAP_OVERLAY_LAYER_ID,
        type: 'raster',
        source: PL_MAP_OVERLAY_SOURCE_ID,
        minzoom: PL_MAP_OVERLAY_MIN_ZOOM,
        layout: { visibility: 'none' },
        paint: {
          'raster-opacity': PL_MAP_OVERLAY_OPACITY_DEFAULT,
          'raster-opacity-transition': { duration: 0, delay: 0 },
          // Soft in — avoid tile-by-tile pops after the first reveal.
          'raster-fade-duration': PL_MAP_OVERLAY_FADE_MS,
          // Nearest avoids hairline seams from linear filter across tile edges.
          'raster-resampling': 'nearest',
        },
      },
    ],
    light: {
      anchor: 'map',
      color: '#ffffff',
      intensity: 0.55,
      // Placeholder until playhead applies subsolar — never ease across the disk.
      position: [1.5, 210, 30],
      'position-transition': { duration: 0, delay: 0 },
      'color-transition': { duration: 0, delay: 0 },
      'intensity-transition': { duration: 0, delay: 0 },
    },
    sky: {
      'sky-color': '#87b7ff',
      'sky-horizon-blend': 0.42,
      'horizon-color': '#c8daf0',
      'horizon-fog-blend': 0.55,
      'fog-color': '#b7cce6',
      'fog-ground-blend': 0.25,
      // Strong limb glow when Earth is a sphere in space.
      'atmosphere-blend': [
        'interpolate',
        ['linear'],
        ['zoom'],
        2,
        0.95,
        5,
        0.75,
        10,
        0.3,
        13,
        0,
      ],
    },
  }
}

export function MapCanvas({
  mode,
  threeDimensional,
  basemapMode,
  plHeatmapEnabled,
  plHeatmapOpacity,
  plLegendOpen,
  onPlLegendOpenChange,
  auroraEnabled,
  onAuroraEnabledChange,
  onAuroraLegendChange,
  addressSearchOpen,
  spot,
  onModeChange,
  onSpotChange,
  onThreeDimensionalChange,
  onBasemapModeChange,
  onBasemapApplyingChange,
  onPlHeatmapEnabledChange,
  onPlHeatmapOpacityChange,
  onAddressSearchOpenChange,
  skyUtcMs,
  mySpotsOpen,
  onMySpotsOpenChange,
  framingsOpen,
  onFramingsOpenChange,
  framingPreview,
  framingCounts,
  personalSpots,
  personalSpotFolders,
  selectedPersonalSpotId,
  personalSpotPicking,
  onPlacePersonalSpot,
  onSelectPersonalSpot,
  onActivateWorkingPin,
  flyToPersonalSpotId,
  onFlyToPersonalSpotHandled,
  showAllPersonalSpotsToken,
  onRequestSaveSpot,
  onRequestEditSpot,
  markerMenuOpen,
  onMarkerMenuOpenChange,
  skipOnboardingIntro = false,
  docked = null,
  onDockExpandRequest,
  onDockPlaceRequest,
  dockActivePersonalSpotId = null,
  dockSky, onMapChange,
}: MapCanvasProps) {
  const t = useT()
  const framingCountLabel = useCallback((id: string) => {
    const n = framingCounts.get(id) ?? 0
    return n ? t(n === 1 ? 'framings.countOne' : 'framings.countOther', { n }) : ''
  }, [framingCounts, t])
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const markerRef = useRef<Marker | null>(null)
  const markerUiRef = useRef<SpotActionMarkerController | null>(null)
  const personalMarkersRef = useRef(new globalThis.Map<string, PersonalMarkerEntry>())
  const scheduleElevationRef = useRef<() => void>(() => {})
  const modeRef = useRef(mode)
  const spotRef = useRef(spot)
  const threeDimensionalRef = useRef(threeDimensional)
  const basemapModeRef = useRef(basemapMode)
  const plHeatmapEnabledRef = useRef(plHeatmapEnabled)
  const plHeatmapOpacityRef = useRef(plHeatmapOpacity)
  /** True after the first idle reveal for the current PL-on cycle. */
  const plHeatmapRevealedRef = useRef(false)
  const plRevealSeqRef = useRef(0)
  const beginPlHeatmapRevealRef = useRef<() => void>(() => {})
  const personalSpotPickingRef = useRef(personalSpotPicking)
  const personalSpotsRef = useRef(personalSpots)
  const personalSpotFoldersRef = useRef(personalSpotFolders)
  const selectedPersonalSpotIdRef = useRef(selectedPersonalSpotId)
  const onModeChangeRef = useRef(onModeChange)
  const onSpotChangeRef = useRef(onSpotChange)
  const onThreeDimensionalChangeRef = useRef(onThreeDimensionalChange)
  const onPlHeatmapEnabledChangeRef = useRef(onPlHeatmapEnabledChange)
  const onPlacePersonalSpotRef = useRef(onPlacePersonalSpot)
  const onSelectPersonalSpotRef = useRef(onSelectPersonalSpot)
  const onActivateWorkingPinRef = useRef(onActivateWorkingPin)
  const onRequestSaveSpotRef = useRef(onRequestSaveSpot)
  const onRequestEditSpotRef = useRef(onRequestEditSpot)
  const onMarkerMenuOpenChangeRef = useRef(onMarkerMenuOpenChange)
  const markerMenuOpenRef = useRef(markerMenuOpen)
  /** Open radial after selecting a saved camera pin (working pin remounts). */
  const pendingOpenMarkerMenuRef = useRef(false)
  /** Programmatic spot (tour, etc.): create/move the working pin outside map clicks. */
  const syncWorkingPinRef = useRef<(lat: number, lon: number) => void>(() => {})

  const skyUtcMsRef = useRef(skyUtcMs)
  skyUtcMsRef.current = skyUtcMs
  /**
   * Fly destination for local sun — selectPersonalSpot delays setSpot until
   * landing, and render sync can briefly clobber spotRef with the old spot.
   * Lighting must still track the place we're flying to.
   */
  const skyFocusRef = useRef<{ lat: number; lon: number; elevM: number } | null>(
    null,
  )
  /** Bust in-flight style/idle retries when a newer apply is requested. */
  const skyApplyGenRef = useRef(0)
  const skyRetryPendingRef = useRef(false)

  const dockedRef = useRef(docked)
  const dockHandleRef = useRef<ImmersiveMapDockHandle | null>(null)
  const dockCallbacksRef = useRef({ onDockExpandRequest, onDockPlaceRequest })
  /** Saved spots with a marker on the map; the docked tripod snaps onto them. */
  const mapVisibleSpotsRef = useRef<PersonalSpot[]>([])
  // Keep docked flag sync during render so camera helpers see it before effects.
  dockedRef.current = docked
  useLayoutEffect(() => {
    dockCallbacksRef.current = { onDockExpandRequest, onDockPlaceRequest }
  })
  modeRef.current = mode
  spotRef.current = spot
  threeDimensionalRef.current = threeDimensional
  basemapModeRef.current = basemapMode
  plHeatmapEnabledRef.current = plHeatmapEnabled
  plHeatmapOpacityRef.current = plHeatmapOpacity
  personalSpotPickingRef.current = personalSpotPicking
  personalSpotsRef.current = personalSpots
  personalSpotFoldersRef.current = personalSpotFolders
  selectedPersonalSpotIdRef.current = selectedPersonalSpotId
  onModeChangeRef.current = onModeChange
  onSpotChangeRef.current = onSpotChange
  onThreeDimensionalChangeRef.current = onThreeDimensionalChange
  onPlHeatmapEnabledChangeRef.current = onPlHeatmapEnabledChange
  onPlacePersonalSpotRef.current = onPlacePersonalSpot
  onSelectPersonalSpotRef.current = onSelectPersonalSpot
  onActivateWorkingPinRef.current = onActivateWorkingPin
  onRequestSaveSpotRef.current = onRequestSaveSpot
  onRequestEditSpotRef.current = onRequestEditSpot
  onMarkerMenuOpenChangeRef.current = onMarkerMenuOpenChange
  markerMenuOpenRef.current = markerMenuOpen

  // Drop fly focus once React spot matches the destination.
  if (
    spot &&
    skyFocusRef.current &&
    Math.abs(spot.lat - skyFocusRef.current.lat) < 1e-5 &&
    Math.abs(spot.lon - skyFocusRef.current.lon) < 1e-5
  ) {
    skyFocusRef.current = {
      lat: spot.lat,
      lon: spot.lon,
      elevM: spot.heightM,
    }
  }

  const apiRef = useRef<{
    setMode: (next: CameraMode) => void
    setThreeDimensional: (next: boolean) => void
    setBasemapMode: (next: BasemapMode) => Promise<void>
    setPlHeatmap: (enabled: boolean, opacity: number) => void
    flyToAddress: (result: AddressSearchResult) => void
    flyToMyLocation: () => void
    flyToPersonalSpot: (spot: PersonalSpot) => void
    showAllPersonalSpots: (spots: PersonalSpot[]) => void
  } | null>(null)

  /**
   * Always-fresh playhead apply — mount-effect flyTo closures must not keep a
   * stale copy that paints globe-day ortho after landing on a night spot.
   * Never silent-return on !isStyleLoaded: DEM/imagery load at land makes that
   * true often, and noon ortho then sticks while the timeline shows night.
   */
  const applyPlayheadSkyRef = useRef<() => void>(() => {})
  applyPlayheadSkyRef.current = () => {
    const map = mapRef.current
    // Late tile, basemap and flyTo callbacks share this path. The dock owns
    // daylight paint while its celestial overlays follow the playhead separately.
    if (!map || dockedRef.current) return
    // Imagery layer is enough — isStyleLoaded() stays false for long stretches
    // while DEM/PL tiles stream, and silent-skip left noon ortho stuck.
    if (!map.getLayer('imagery')) {
      if (skyRetryPendingRef.current) return
      skyRetryPendingRef.current = true
      const gen = skyApplyGenRef.current
      const retry = () => {
        if (skyApplyGenRef.current !== gen) return
        skyRetryPendingRef.current = false
        if (mapRef.current !== map) return
        applyPlayheadSkyRef.current()
      }
      void waitForStyleLoaded(map).then(retry)
      map.once('idle', retry)
      return
    }
    skyRetryPendingRef.current = false
    const focus = skyFocusRef.current
    const live = spotRef.current
    const lat = focus?.lat ?? live?.lat ?? DEFAULT_MAP_VIEW.lat
    const lon = focus?.lon ?? live?.lon ?? DEFAULT_MAP_VIEW.lon
    const elev = focus?.elevM ?? live?.heightM ?? 0
    const utc = skyUtcMsRef.current
    const sun = sunPositionAt(lat, lon, elev, utc)
    // Do NOT invalidate here — applyMapSky already keys on utc/zoom/sun/palette.
    // Blanketing the cache forced full setSky on every zoomend/scrub (map thrash).
    applyMapSky(map, skyPaletteFromSunAltitude(sun.altitudeDeg), {
      utcMs: utc,
      sunAzimuthDeg: sun.azimuthDeg,
      sunAltitudeDeg: sun.altitudeDeg,
      zoom: map.getZoom(),
    })
    if (import.meta.env.DEV) {
      ;(window as unknown as { __astroMap?: maplibregl.Map }).__astroMap = map
    }
  }
  /** Apply now and once more when tiles settle — land often races style load. */
  const applyPlayheadSkyNowAndOnIdleRef = useRef<(map: Map) => void>(() => {})
  applyPlayheadSkyNowAndOnIdleRef.current = (map: Map) => {
    skyApplyGenRef.current += 1
    skyRetryPendingRef.current = false
    const gen = skyApplyGenRef.current
    // Fly / focus landings must bust the thrash guard (stale globe-day paint).
    invalidateMapSkyCache(map)
    applyPlayheadSkyRef.current()
    map.once('idle', () => {
      if (skyApplyGenRef.current !== gen) return
      invalidateMapSkyCache(map)
      applyPlayheadSkyRef.current()
    })
  }
  if (import.meta.env.DEV) {
    ;(
      window as unknown as { __astroApplySky?: () => void }
    ).__astroApplySky = () => applyPlayheadSkyRef.current()
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    ensureEsriSafeImageryProtocol()
    ensureGlobeImageryBaseProtocol()
    ensureMapterhornSafeDemProtocol()
    ensureNightShadeProtocol()
    ensureLightPollutionProtocol()
    ensurePlMapOverlayProtocol()

    const map = new maplibregl.Map({
      container,
      style: buildStyle(),
      maxCanvasSize: [8192, 8192],
      center: [DEFAULT_MAP_VIEW.lon, DEFAULT_MAP_VIEW.lat],
      zoom: DEFAULT_MAP_VIEW.zoom,
      pitch: DEFAULT_MAP_VIEW.pitchDeg,
      bearing: DEFAULT_MAP_VIEW.bearingDeg,
      maxPitch: 85,
      minZoom: 0.8,
      // Keep imagery zoomable to 18 while the map overzooms the z16 relief.
      // The docked map raises this temporarily (see DOCK_MAX_ZOOM).
      maxZoom: 18,
      // Instant paint — night dim must not ease from noon ortho after flyTo.
      fadeDuration: 0,
      attributionControl: false,
    })

    mapRef.current = map
    onMapChange(map)
    if (import.meta.env.DEV) {
      ;(window as unknown as { __astroMap?: maplibregl.Map }).__astroMap = map
    }

    let resizeRaf = 0
    const containerResizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (resizeRaf) return
            resizeRaf = window.requestAnimationFrame(() => {
              resizeRaf = 0
              map.resize()
            })
          })
        : null
    containerResizeObserver?.observe(container)

    const readElevation = (lng: number, lat: number) => {
      if (!map.getTerrain()) return null
      const elev = map.queryTerrainElevation({ lng, lat })
      return typeof elev === 'number' && Number.isFinite(elev) ? elev : null
    }

    const matchingSavedSpot = (lat: number, lon: number) =>
      personalSpotsRef.current.find(
        (row) =>
          Math.abs(row.lat - lat) < 1e-6 && Math.abs(row.lon - lon) < 1e-6,
      ) ?? null

    /** Ignore the map click that follows a touch long-press (mobile “right-click”). */
    let suppressMapClickUntil = 0
    let suppressSpotActionMenuUntil = 0
    /** Bumps cancel in-flight “wait → zoom → open” sequences. */
    let spotActionOpenGen = 0
    let spotActionOpenTimer: number | null = null

    const clearSpotActionOpenTimer = () => {
      if (spotActionOpenTimer != null) {
        window.clearTimeout(spotActionOpenTimer)
        spotActionOpenTimer = null
      }
    }

    /**
     * Open the radial when ready: wait out place-suppress, ease in if still on
     * globe, then open. Re-clicks bump gen so only the latest intent wins.
     * Never silent-drop a click (that forced a second click after place/zoom).
     */
    const openSpotActionsWhenReady = () => {
      pendingOpenMarkerMenuRef.current = true
      const gen = ++spotActionOpenGen
      clearSpotActionOpenTimer()

      const finishOpen = () => {
        if (gen !== spotActionOpenGen) return
        if (!pendingOpenMarkerMenuRef.current) return
        pendingOpenMarkerMenuRef.current = false
        markerUiRef.current?.open()
      }

      const attempt = () => {
        if (gen !== spotActionOpenGen) return
        if (!pendingOpenMarkerMenuRef.current) return

        const waitMs = suppressSpotActionMenuUntil - performance.now()
        if (waitMs > 0) {
          spotActionOpenTimer = window.setTimeout(attempt, waitMs + 16)
          return
        }

        if (groundViewAmount(map.getZoom()) >= GROUND_VIEW_UI_THRESHOLD) {
          finishOpen()
          return
        }

        const ll = markerRef.current?.getLngLat()
        if (!ll) return

        // stop() can emit a moveend for the interrupted camera — ignore via gen
        // + zoom check; only open after we are actually at ground framing.
        map.stop()
        map.easeTo({
          center: [ll.lng, ll.lat],
          zoom: Math.max(map.getZoom(), SPOT_ACTION_MIN_ZOOM),
          duration: 750,
          essential: true,
        })
        const onMoveEnd = () => {
          if (gen !== spotActionOpenGen) return
          if (!pendingOpenMarkerMenuRef.current) return
          if (groundViewAmount(map.getZoom()) < GROUND_VIEW_UI_THRESHOLD) {
            // Premature moveend (stop/interrupt) — keep listening for the ease.
            map.once('moveend', onMoveEnd)
            return
          }
          finishOpen()
        }
        map.once('moveend', onMoveEnd)
      }

      attempt()
    }

    const upsertMarker = (lng: number, lat: number) => {
      if (!markerRef.current || !markerUiRef.current) {
        markerUiRef.current?.destroy()
        const savedMatch = matchingSavedSpot(lat, lng)
        const markerUi = createSpotActionMarkerElement(Boolean(savedMatch), {
          onOpenChange: (open) => {
            onMarkerMenuOpenChangeRef.current(open)
            if (open) requestCoachTip('marker')
          },
          shouldBlockOpen: () =>
            performance.now() < suppressSpotActionMenuUntil ||
            // Globe overview: open is deferred — onOpenBlocked eases in first.
            groundViewAmount(map.getZoom()) < GROUND_VIEW_UI_THRESHOLD,
          onOpenBlocked: openSpotActionsWhenReady,
          onActivate: () => {
            onActivateWorkingPinRef.current()
          },
          onStreetView: () => {
            const current = spotRef.current
            if (!current) return
            const url = streetViewUrlAt({
              lat: current.lat,
              lon: current.lon,
              headingDeg: current.bearingDeg,
              pitchDeg: 0,
            })
            window.open(url, '_blank', 'noopener,noreferrer')
          },
          onImmersive: () => {
            if (!spotRef.current) return
            onModeChangeRef.current('ground', { flatTerrain: false })
          },
          onSkyFlat: () => {
            if (!spotRef.current) return
            onModeChangeRef.current('ground', { flatTerrain: true })
          },
          onAdd: () => {
            onRequestSaveSpotRef.current()
            return false
          },
          onEdit: () => {
            onRequestEditSpotRef.current()
          },
        })
        if (savedMatch) markerUi.setLabel(savedMatch.name)
        markerUiRef.current = markerUi
        markerRef.current = new maplibregl.Marker({
          element: markerUi.element,
          anchor: 'center',
        })
          .setLngLat([lng, lat])
          .addTo(map)
      } else {
        markerRef.current.setLngLat([lng, lat])
        const match = matchingSavedSpot(lat, lng)
        markerUiRef.current.setSaved(Boolean(match))
        markerUiRef.current.setLabel(match?.name ?? null)
      }
      // React wants the menu open — sync DOM. Pending open waits for suppress
      // / ground zoom via openSpotActionsWhenReady (do not clear pending here).
      if (markerMenuOpenRef.current) {
        markerUiRef.current?.open()
      } else if (
        pendingOpenMarkerMenuRef.current &&
        performance.now() >= suppressSpotActionMenuUntil &&
        groundViewAmount(map.getZoom()) >= GROUND_VIEW_UI_THRESHOLD
      ) {
        pendingOpenMarkerMenuRef.current = false
        markerUiRef.current?.open()
      }
    }

    syncWorkingPinRef.current = (lat, lon) => {
      upsertMarker(lon, lat)
    }

    const publishSpot = (
      lat: number,
      lon: number,
      bearingDeg: number,
      pitchDeg: number,
    ) => {
      const next: SpotState = {
        lat,
        lon,
        heightM: readElevation(lon, lat) ?? spotRef.current?.heightM ?? 0,
        bearingDeg,
        pitchDeg,
      }
      upsertMarker(lon, lat)
      onSpotChangeRef.current(next)
      return next
    }

    // Ground mode is the Three.js view painted over this map. Flying the
    // camera on the way in or out used to run against a collapsed map and
    // left the spot markers off-screen when the user came back.
    const setMode: (next: CameraMode) => void = () => {}

    const setThreeDimensional = (next: boolean) => {
      threeDimensionalRef.current = next
      // Immersive dock is flat mercator only — never tilt into globe/3D there.
      if (dockedRef.current) {
        map.stop()
        map.setMaxPitch(0)
        if (map.getPitch() !== 0) map.setPitch(0)
        return
      }
      if (modeRef.current === 'ground') {
        map.easeTo({
          pitch: next ? 78 : FLAT_PITCH,
          duration: 500,
          essential: true,
        })
        return
      }
      map.easeTo({
        pitch: next ? THREE_D_PITCH : FLAT_PITCH,
        duration: 500,
        essential: true,
      })
    }

    const setBasemapMode = (next: BasemapMode) => {
      // applyBasemapMode waits for style.load after glyphs — never once('load'),
      // which misses clicks while isStyleLoaded is briefly false.
      return applyBasemapMode(map, next)
        .catch((error) => {
          console.error('[basemap]', error)
        })
        .finally(() => {
          // Stale apply from the map StrictMode just removed — the live map
          // has its own apply. isStyleLoaded on the dead map warns and throws.
          if (mapRef.current !== map) return
          // Hillshade paint is reset by basemap — restore playhead night/day.
          applyPlMapOverlay(map, {
            enabled: plHeatmapEnabledRef.current,
            opacity: plHeatmapOpacityRef.current,
          })
          applyPlayheadSkyRef.current()
          // Basemap wipe mid-reveal — resume tracking the new source.
          if (
            plHeatmapEnabledRef.current &&
            !plHeatmapRevealedRef.current
          ) {
            beginPlHeatmapRevealRef.current()
          }
        })
    }

    const setPlHeatmap = (enabled: boolean, opacity: number) => {
      // Opacity-only when the overlay is truly showing. Never skip full apply if
      // layout visibility was wiped (basemap reload) while WeakMap still says on.
      if (enabled && getPlHeatmapEnabledForMap(map) === true && map.isStyleLoaded()) {
        try {
          if (
            map.getLayoutProperty(PL_MAP_OVERLAY_LAYER_ID, 'visibility') ===
              'visible' &&
            setPlMapOverlayOpacity(map, opacity)
          ) {
            return
          }
        } catch {
          // fall through to full apply
        }
      }
      void waitForStyleLoaded(map).then(() => {
        if (mapRef.current !== map || !map.style) return
        applyPlMapOverlay(map, {
          enabled: plHeatmapEnabledRef.current,
          opacity: plHeatmapOpacityRef.current,
        })
        applyPlayheadSkyRef.current()
      })
    }

    /** Mid-fly Black Marble overzoom looked like a PL map — hide before zooming in. */
    const hideLightPollutionForGroundFly = () => {
      if (!map.getLayer(LIGHT_POLLUTION_LAYER_ID)) return
      try {
        map.setLayoutProperty(LIGHT_POLLUTION_LAYER_ID, 'visibility', 'none')
      } catch {
        // style not ready
      }
    }

    const flyToAddress = (result: AddressSearchResult) => {
      track('place_search')
      onModeChangeRef.current('orbit')
      if (!threeDimensionalRef.current) {
        onThreeDimensionalChangeRef.current(true)
        threeDimensionalRef.current = true
      }
      const pitch = THREE_D_PITCH
      hideLightPollutionForGroundFly()
      const targetZoom = 14
      skyFocusRef.current = {
        lat: result.lat,
        lon: result.lon,
        elevM: spotRef.current?.heightM ?? 0,
      }
      if (result.bbox) {
        const [west, south, east, north] = result.bbox
        map.fitBounds(
          [
            [west, south],
            [east, north],
          ],
          {
            padding: 72,
            pitch,
            bearing: map.getBearing(),
            duration: 1400,
            maxZoom: 16,
          },
        )
      } else {
        map.flyTo({
          center: [result.lon, result.lat],
          zoom: targetZoom,
          pitch,
          essential: true,
          duration: 1400,
        })
      }
      settleGroundSkyAfterFly(map, 10, () => {
        publishSpot(result.lat, result.lon, map.getBearing(), pitch)
        applyPlayheadSkyNowAndOnIdleRef.current(map)
      })
    }

    const flyToMyLocation = () => {
      if (!navigator.geolocation) return
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          track('locate_me')
          const lat = coords.latitude
          const lon = coords.longitude
          onModeChangeRef.current('orbit')
          if (!threeDimensionalRef.current) {
            onThreeDimensionalChangeRef.current(true)
            threeDimensionalRef.current = true
          }
          const pitch = threeDimensionalRef.current ? THREE_D_PITCH : FLAT_PITCH
          hideLightPollutionForGroundFly()
          const targetZoom = Math.max(map.getZoom(), 15)
          skyFocusRef.current = {
            lat,
            lon,
            elevM: spotRef.current?.heightM ?? 0,
          }
          map.flyTo({
            center: [lon, lat],
            zoom: targetZoom,
            pitch,
            essential: true,
            duration: 850,
          })
          settleGroundSkyAfterFly(map, Math.min(targetZoom - 0.5, 12), () => {
            publishSpot(lat, lon, map.getBearing(), pitch)
            applyPlayheadSkyNowAndOnIdleRef.current(map)
          })
        },
        () => {
          // Permission denied / timeout — silent for now
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      )
    }

    const flyToPersonalSpot = (saved: PersonalSpot) => {
      onModeChangeRef.current('orbit')
      const pitch = threeDimensionalRef.current
        ? Math.min(Math.max(saved.pitchDeg, 45), 65)
        : FLAT_PITCH

      hideLightPollutionForGroundFly()

      const targetZoom = 13.5
      // Destination sun for mid-fly ground-crossing applies — delayed setSpot
      // must not leave noon ortho from the previous spot / DEFAULT_MAP_VIEW.
      skyFocusRef.current = {
        lat: saved.lat,
        lon: saved.lon,
        elevM: saved.heightM ?? spotRef.current?.heightM ?? 0,
      }
      skyApplyGenRef.current += 1
      skyRetryPendingRef.current = false
      // One flyTo with zoom-out → zoom-in. Never easeTo at ground zoom across
      // oceans (black void, looks like no camera move then a pop-in).
      cancelActiveGroundSkySettle?.()
      map.stop()
      map.flyTo({
        center: [saved.lon, saved.lat],
        zoom: targetZoom,
        pitch,
        bearing: saved.bearingDeg,
        essential: true,
        duration: 1800,
        curve: 1.42,
      })

      settleGroundSkyAfterFly(map, Math.min(targetZoom - 0.5, 10), () => {
        const heightM =
          saved.heightM ??
          readElevation(saved.lon, saved.lat) ??
          spotRef.current?.heightM ??
          0
        const next: SpotState = {
          lat: saved.lat,
          lon: saved.lon,
          heightM,
          bearingDeg: saved.bearingDeg,
          pitchDeg: pitch,
        }
        skyFocusRef.current = { lat: next.lat, lon: next.lon, elevM: heightM }
        spotRef.current = next
        upsertMarker(saved.lon, saved.lat)
        onSpotChangeRef.current(next)
        applyPlayheadSkyNowAndOnIdleRef.current(map)
      })
    }

    const showAllPersonalSpots = (spots: PersonalSpot[]) => {
      fitPersonalSpots(map, spots)
    }

    apiRef.current = {
      setMode,
      setThreeDimensional,
      setBasemapMode,
      setPlHeatmap,
      flyToAddress,
      flyToMyLocation,
      flyToPersonalSpot,
      showAllPersonalSpots,
    }

    // MapLibre's globe switches to Mercator at z12. Its terrain pass
    // requires a fog matrix that the spherical projection doesn't provide.
    const syncTerrain = () => {
      if (!map.style || dockedRef.current) return
      const enabled = map.getZoom() >= 12
      if (enabled === Boolean(map.getTerrain())) return
      map.setTerrain(enabled ? { source: 'terrain', exaggeration: TERRAIN_EXAGGERATION } : null)
    }
    let mapReadyDone = false
    const onMapReady = () => {
      if (mapReadyDone) return
      mapReadyDone = true
      // A single raster level avoids a visible boundary between the overview
      // and detailed light maps when the camera looks towards the horizon.
      map.setSourceTileLodParams(1, 3, PL_MAP_OVERLAY_SOURCE_ID)
      syncTerrain()
      map.on('zoom', syncTerrain)
      ensureGlobeMilkyWayLayer(map)
      // Playhead UTC — never Date.now(), or first shade tiles disagree with the dock.
      ensureNightShadeLayer(map, skyUtcMsRef.current)
      removeCelestialBodyMarkers(map)
      // Terminator + light before first paint settle — don't wait for a user pan.
      applyPlayheadSkyRef.current()
      // Show incoming PL tiles in parallel with basemap glyphs — cuts the
      // long gap after map settle without touching the immersive terrain loader.
      if (
        plHeatmapEnabledRef.current &&
        map.getZoom() >= PL_HEATMAP_MIN_ZOOM
      ) {
        applyPlMapOverlay(map, { enabled: true, opacity: plHeatmapOpacityRef.current })
      }
      setBasemapMode(basemapModeRef.current)
      // Don't restore PL at globe zoom — would flash the opacity bar then auto-close.
      if (
        plHeatmapEnabledRef.current &&
        map.getZoom() < PL_HEATMAP_MIN_ZOOM
      ) {
        onPlHeatmapEnabledChangeRef.current(false)
        setPlHeatmap(false, plHeatmapOpacityRef.current)
      } else if (plHeatmapEnabledRef.current) {
        // Keep the spinner until PL source tiles are in.
        beginPlHeatmapRevealRef.current()
      } else {
        setPlHeatmap(false, plHeatmapOpacityRef.current)
      }
      // One re-apply after first tiles are in; never on every moveend (that
      // rewrote light/veil and looked like time jumping on drag-release).
      map.once('idle', () => applyPlayheadSkyRef.current())

    }
    map.on('load', onMapReady)
    // Inline style can finish before 'load' is attached — don't skip basemap/PL.
    if (map.isStyleLoaded()) onMapReady()

    /** Place / move the working pin — temporary until saved; never opens panel. */
    const placeWorkingPin = (lat: number, lng: number) => {
      selectedPersonalSpotIdRef.current = null
      const bearing = map.getBearing()
      const pitch = threeDimensionalRef.current
        ? Math.max(map.getPitch(), THREE_D_PITCH)
        : FLAT_PITCH
      onModeChangeRef.current('orbit')
      publishSpot(lat, lng, bearing, pitch)
    }

    /** Globe overview: left-click zooms toward the cursor — no pin, no panel. */
    const zoomTowardCursor = (lng: number, lat: number) => {
      const z = map.getZoom()
      const nextZoom = Math.min(Math.max(z + 2.4, 5.8), 11.5)
      map.easeTo({
        center: [lng, lat],
        zoom: nextZoom,
        duration: 750,
        essential: true,
      })
    }

    const onMapClick = (event: MapMouseEvent) => {
      // Docked: the immersive dock owns clicks (place tripod / expand).
      if (dockedRef.current) return
      if (performance.now() < suppressMapClickUntil) return
      // Right-button / non-primary must never select or place via `click`
      // (some stacks synthesize click after contextmenu).
      const button = event.originalEvent?.button
      if (typeof button === 'number' && button !== 0) return

      const { lng, lat } = event.lngLat
      const bearing = map.getBearing()
      const pitch = threeDimensionalRef.current
        ? Math.max(map.getPitch(), THREE_D_PITCH)
        : FLAT_PITCH
      const heightM = readElevation(lng, lat) ?? 0

      // "Mes spots" picking / edit-relocate still uses left-click.
      if (personalSpotPickingRef.current) {
        publishSpot(lat, lng, bearing, pitch)
        onPlacePersonalSpotRef.current({
          lat,
          lon: lng,
          heightM,
          bearingDeg: bearing,
          pitchDeg: pitch,
        })
        // Keep crosshair while picking stays on (edit relocate is multi-click).
        map.getCanvas().style.cursor = 'crosshair'
        return
      }

      // Globe: zoom to cursor only — do not place a pin or open the panel.
      if (groundViewAmount(map.getZoom()) < GROUND_VIEW_UI_THRESHOLD) {
        zoomTowardCursor(lng, lat)
        return
      }

      // Left-click empty map does nothing — right-click / long-press places.
      // Left-click on a pin selects + opens the panel.
    }

    const onMapContextMenu = (event: MapMouseEvent) => {
      event.preventDefault()
      if (dockedRef.current || personalSpotPickingRef.current) return

      // Always place — never select. Suppress a follow-up `click` so a
      // right-click near a saved pin cannot be turned into a selection.
      const until = performance.now() + 900
      suppressMapClickUntil = until
      suppressSpotActionMenuUntil = until
      placeWorkingPin(event.lngLat.lat, event.lngLat.lng)
    }

    // Mobile has no right-click: long-press on the map canvas places the pin.
    // Strict: any real finger travel OR MapLibre pan/zoom/rotate cancels —
    // only a still hold places a marker.
    const LONG_PRESS_MS = 480
    const LONG_PRESS_MOVE_PX = 10
    let longPressTimer: number | null = null
    let longPressStart: { x: number; y: number; pointerId: number } | null =
      null

    const clearLongPressTimer = () => {
      if (longPressTimer != null) {
        window.clearTimeout(longPressTimer)
        longPressTimer = null
      }
      longPressStart = null
    }

    const onCanvasPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return
      if (event.button !== 0) return
      if (dockedRef.current || personalSpotPickingRef.current) return
      clearLongPressTimer()
      const canvas = map.getCanvas()
      const rect = canvas.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      const pointerId = event.pointerId
      longPressStart = {
        x: event.clientX,
        y: event.clientY,
        pointerId,
      }
      longPressTimer = window.setTimeout(() => {
        // Still holding the same finger with no cancel → place.
        if (!longPressStart || longPressStart.pointerId !== pointerId) return
        longPressTimer = null
        longPressStart = null
        const lngLat = map.unproject([x, y])
        const until = performance.now() + 900
        suppressMapClickUntil = until
        suppressSpotActionMenuUntil = until
        try {
          navigator.vibrate?.(12)
        } catch {
          /* optional */
        }
        placeWorkingPin(lngLat.lat, lngLat.lng)
      }, LONG_PRESS_MS)
    }

    const onCanvasPointerMove = (event: PointerEvent) => {
      if (!longPressStart || longPressTimer == null) return
      if (event.pointerId !== longPressStart.pointerId) return
      const dx = event.clientX - longPressStart.x
      const dy = event.clientY - longPressStart.y
      if (dx * dx + dy * dy > LONG_PRESS_MOVE_PX * LONG_PRESS_MOVE_PX) {
        clearLongPressTimer()
      }
    }

    const onCanvasPointerEnd = (event: PointerEvent) => {
      if (
        longPressStart &&
        event.pointerId != null &&
        event.pointerId !== longPressStart.pointerId
      ) {
        return
      }
      clearLongPressTimer()
    }

    // DEM→React height: coalesce + gesture lock. Never bind sourcedata→setSpot —
    // steep pitch used to stampede App re-renders (hard no-go on the map).
    const elevCommit = createMapElevationCommitScheduler()
    const commitElevation = () => {
      // Never rewrite height while immersive — that remounts the Three.js scene.
      if (modeRef.current === 'ground') return
      const current = spotRef.current
      if (!current) return
      const heightM = readElevation(current.lon, current.lat)
      if (!elevCommit.shouldApplyHeight(current.heightM, heightM)) return
      onSpotChangeRef.current({ ...current, heightM })
    }
    const scheduleElevation = () => {
      if (!spotRef.current || modeRef.current === 'ground') return
      elevCommit.request(commitElevation)
    }
    scheduleElevationRef.current = scheduleElevation
    // Idle only (settled frames). Tile `sourcedata` storms stay off the React path.
    map.on('idle', scheduleElevation)

    // MapLibre often captures the pointer once a drag starts — canvas
    // pointermove may stop firing, so cancel on camera gesture start too.
    const onMapGestureStart = () => {
      elevCommit.setGestureActive(true)
      clearLongPressTimer()
    }
    const onMapGestureEnd = () => {
      elevCommit.flushAfterGesture(commitElevation)
    }

    map.on('click', onMapClick)
    map.on('contextmenu', onMapContextMenu)
    map.on('dragstart', onMapGestureStart)
    map.on('zoomstart', onMapGestureStart)
    map.on('rotatestart', onMapGestureStart)
    map.on('pitchstart', onMapGestureStart)
    map.on('dragend', onMapGestureEnd)
    map.on('zoomend', onMapGestureEnd)
    map.on('rotateend', onMapGestureEnd)
    map.on('pitchend', onMapGestureEnd)
    {
      const canvas = map.getCanvas()
      canvas.addEventListener('pointerdown', onCanvasPointerDown)
      // Window move: still cancel if the finger slides after MapLibre capture.
      window.addEventListener('pointermove', onCanvasPointerMove)
      window.addEventListener('pointerup', onCanvasPointerEnd)
      window.addEventListener('pointercancel', onCanvasPointerEnd)
      canvas.addEventListener('lostpointercapture', onCanvasPointerEnd)
    }

    /** Close PL + opacity bar when the user dezooms past the useful floor. */
    const gatePlHeatmapZoom = () => {
      if (!plHeatmapEnabledRef.current) return
      if (map.getZoom() >= PL_HEATMAP_MIN_ZOOM) return
      onPlHeatmapEnabledChangeRef.current(false)
    }
    map.on('zoomend', gatePlHeatmapZoom)
    void waitForStyleLoaded(map).then(() => {
      if (mapRef.current === map) gatePlHeatmapZoom()
    })

    return () => {
      scheduleElevationRef.current = () => {}
      syncWorkingPinRef.current = () => {}
      elevCommit.dispose()
      cancelActiveGroundSkySettle?.()
      map.off('idle', scheduleElevation)
      map.off('zoomend', gatePlHeatmapZoom)
      // Keep MapLibre in sync when the spots rail resizes the map stage.
      containerResizeObserver?.disconnect()
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf)
      clearLongPressTimer()
      clearSpotActionOpenTimer()
      spotActionOpenGen += 1
      map.off('zoom', syncTerrain)
      map.off('click', onMapClick)
      map.off('contextmenu', onMapContextMenu)
      map.off('dragstart', onMapGestureStart)
      map.off('zoomstart', onMapGestureStart)
      map.off('rotatestart', onMapGestureStart)
      map.off('pitchstart', onMapGestureStart)
      map.off('dragend', onMapGestureEnd)
      map.off('zoomend', onMapGestureEnd)
      map.off('rotateend', onMapGestureEnd)
      map.off('pitchend', onMapGestureEnd)
      {
        const canvas = map.getCanvas()
        canvas.removeEventListener('pointerdown', onCanvasPointerDown)
        window.removeEventListener('pointermove', onCanvasPointerMove)
        window.removeEventListener('pointerup', onCanvasPointerEnd)
        window.removeEventListener('pointercancel', onCanvasPointerEnd)
        canvas.removeEventListener('lostpointercapture', onCanvasPointerEnd)
      }
      apiRef.current = null
      for (const { marker } of personalMarkersRef.current.values()) marker.remove()
      personalMarkersRef.current.clear()
      markerUiRef.current?.destroy()
      markerUiRef.current = null
      markerRef.current?.remove()
      markerRef.current = null
      map.remove()
      mapRef.current = null
      onMapChange(null)
    }
  }, [onMapChange])

  useEffect(() => {
    apiRef.current?.setMode(mode)
  }, [mode])

  useEffect(() => {
    apiRef.current?.setThreeDimensional(threeDimensional)
  }, [threeDimensional])

  useEffect(() => {
    // Lat/lon/mode only — height-only DEM commits must not re-arm the scheduler.
    scheduleElevationRef.current()
  }, [spot?.lat, spot?.lon, mode])

  const [basemapApplying, setBasemapApplying] = useState(false)
  // Show the small PL spinner immediately when restored on at launch.
  const [plHeatmapLoading, setPlHeatmapLoading] = useState(plHeatmapEnabled)
  const basemapApplySeqRef = useRef(0)
  const onBasemapApplyingChangeRef = useRef(onBasemapApplyingChange)
  onBasemapApplyingChangeRef.current = onBasemapApplyingChange

  useEffect(() => {
    onBasemapApplyingChangeRef.current?.(basemapApplying)
  }, [basemapApplying])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    const seq = ++basemapApplySeqRef.current
    setBasemapApplying(true)
    void api.setBasemapMode(basemapMode).finally(() => {
      if (basemapApplySeqRef.current === seq) setBasemapApplying(false)
    })
  }, [basemapMode])

  /**
   * Track PL loading independently from the progressive tile fade.
   * Runs in parallel with map/basemap work; never extends immersive terrain loader.
   */
  useEffect(() => {
    if (!plHeatmapEnabled) {
      plRevealSeqRef.current += 1
      plHeatmapRevealedRef.current = false
      setPlHeatmapLoading(false)
      apiRef.current?.setPlHeatmap(false, plHeatmapOpacityRef.current)
      return
    }

    const seq = ++plRevealSeqRef.current
    plHeatmapRevealedRef.current = false
    setPlHeatmapLoading(true)

    let cancelled = false
    let timeoutId: number | null = null
    let sourceHandler: ((e: { sourceId?: string; isSourceLoaded?: boolean }) => void) | null =
      null
    let idleHandler: (() => void) | null = null

    const finishReveal = (map: Map) => {
      if (cancelled || seq !== plRevealSeqRef.current) return
      if (!plHeatmapEnabledRef.current) return
      plHeatmapRevealedRef.current = true
      applyPlMapOverlay(map, {
        enabled: true,
        opacity: plHeatmapOpacityRef.current,
      })
      setPlHeatmapLoading(false)
    }

    const clearWait = (map: Map) => {
      if (timeoutId != null) {
        window.clearTimeout(timeoutId)
        timeoutId = null
      }
      if (sourceHandler) {
        map.off('sourcedata', sourceHandler)
        sourceHandler = null
      }
      if (idleHandler) {
        map.off('idle', idleHandler)
        idleHandler = null
      }
    }

    const tryFinish = (map: Map) => {
      if (cancelled || seq !== plRevealSeqRef.current) return
      if (!isPlMapOverlaySourceReady(map)) return
      clearWait(map)
      finishReveal(map)
    }

    const run = () => {
      const map = mapRef.current
      if (!map || cancelled || seq !== plRevealSeqRef.current) return
      clearWait(map)
      void waitForStyleLoaded(map).then(() => {
        if (cancelled || seq !== plRevealSeqRef.current) return
        // Show each tile as it arrives, independently of the spinner.
        applyPlMapOverlay(map, { enabled: true, opacity: plHeatmapOpacityRef.current })
        sourceHandler = (e) => {
          if (e.sourceId !== PL_MAP_OVERLAY_SOURCE_ID) return
          if (e.isSourceLoaded) tryFinish(map)
        }
        idleHandler = () => tryFinish(map)
        map.on('sourcedata', sourceHandler)
        map.on('idle', idleHandler)
        timeoutId = window.setTimeout(() => {
          clearWait(map)
          finishReveal(map)
        }, PL_MAP_OVERLAY_REVEAL_TIMEOUT_MS)
        tryFinish(map)
      })
    }

    beginPlHeatmapRevealRef.current = run
    run()

    return () => {
      cancelled = true
      const map = mapRef.current
      if (map) clearWait(map)
      else if (timeoutId != null) window.clearTimeout(timeoutId)
    }
  }, [plHeatmapEnabled])

  const opacityRafRef = useRef<number | null>(null)
  const pendingOpacityRef = useRef(plHeatmapOpacity)

  useEffect(() => {
    return () => {
      if (opacityRafRef.current != null) {
        cancelAnimationFrame(opacityRafRef.current)
        opacityRafRef.current = null
      }
    }
  }, [])

  /**
   * Paint map opacity immediately. Coalesce React/localStorage to one update
   * per frame; use commit to flush the final value on pointer release.
   */
  const paintPlHeatmapOpacity = useCallback((next: number) => {
    const map = mapRef.current
    if (!map || !plHeatmapEnabledRef.current) return
    if (setPlMapOverlayOpacity(map, next)) return
    // Layer missing (e.g. after basemap swap) — full apply restores it.
    if (map.isStyleLoaded()) {
      applyPlMapOverlay(map, { enabled: true, opacity: next })
    }
  }, [])

  const requestPlHeatmapOpacity = useCallback(
    (next: number) => {
      plHeatmapOpacityRef.current = next
      pendingOpacityRef.current = next
      paintPlHeatmapOpacity(next)
      if (opacityRafRef.current != null) return
      opacityRafRef.current = requestAnimationFrame(() => {
        opacityRafRef.current = null
        onPlHeatmapOpacityChange(pendingOpacityRef.current)
      })
    },
    [onPlHeatmapOpacityChange, paintPlHeatmapOpacity],
  )

  const commitPlHeatmapOpacity = useCallback(
    (next: number) => {
      plHeatmapOpacityRef.current = next
      pendingOpacityRef.current = next
      paintPlHeatmapOpacity(next)
      if (opacityRafRef.current != null) {
        cancelAnimationFrame(opacityRafRef.current)
        opacityRafRef.current = null
      }
      onPlHeatmapOpacityChange(next)
    },
    [onPlHeatmapOpacityChange, paintPlHeatmapOpacity],
  )

  /**
   * Enable PL from globe: ease into a useful zoom. Zooming back out past the
   * floor closes the control (opacity bar animates shut via CSS).
   */
  const requestPlHeatmapEnabled = useCallback(
    (next: boolean) => {
      if (next) {
        const map = mapRef.current
        if (map && map.getZoom() < PL_HEATMAP_MIN_ZOOM) {
          map.easeTo({
            zoom: PL_HEATMAP_ENABLE_ZOOM,
            duration: 900,
            essential: true,
          })
        }
      }
      onPlHeatmapEnabledChange(next)
    },
    [onPlHeatmapEnabledChange],
  )

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.getCanvas().style.cursor = personalSpotPicking ? 'crosshair' : ''
    return () => {
      map.getCanvas().style.cursor = ''
    }
  }, [personalSpotPicking])

  const [scaleUnit, setScaleUnit] = useState(() => loadAppSettings().map.scaleUnit)
  const showScale = docked === 'large' || docked === 'half'
  useEffect(() => {
    const map = mapRef.current
    if (!map || !showScale) return
    const scale = new maplibregl.ScaleControl({ unit: scaleUnit, maxWidth: 120 })
    map.addControl(scale, 'bottom-right')
    return () => {
      if (map.hasControl(scale)) map.removeControl(scale)
    }
  }, [showScale, scaleUnit])

  const isDocked = docked != null
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const mapVisible = filterMapVisiblePersonalSpots(
      personalSpots,
      personalSpotFolders,
    )
    mapVisibleSpotsRef.current = mapVisible
    const sync = (reproject = false) => {
      // Docked: no working pin stands in for the selected / App spot, so every
      // saved spot shows, and a click moves the tripod there (same confirm as a drop).
      renderPersonalSpotMarkers(
        map,
        mapVisible,
        (saved) => {
          if (dockedRef.current) {
            const view = getImmersiveView()
            if (!view) return
            dockCallbacksRef.current.onDockPlaceRequest?.(
              saved.lat,
              saved.lon,
              distanceM(view.regionLat, view.regionLon, saved.lat, saved.lon),
            )
            return
          }
          // Globe click zooms in — don't also open the actions panel.
          if (groundViewAmount(map.getZoom()) >= GROUND_VIEW_UI_THRESHOLD) {
            pendingOpenMarkerMenuRef.current = true
          }
          onSelectPersonalSpotRef.current(saved)
        },
        isDocked ? null : spot,
        personalMarkersRef.current,
        {
          reproject,
          framingCountLabel,
          clusterAriaLabel: (count) => t('spots.countAria', { n: count }),
          activeId: isDocked ? dockActivePersonalSpotId : selectedPersonalSpotId,
        },
      )
    }

    // Projection and viewport can change after the first render, even without
    // a zoom. Refresh single pins as well as clusters once the map settles.
    const refresh = () => sync(true)
    let clusterTimer = 0
    const scheduleCluster = () => {
      if (!mapVisible.length || clusterTimer) return
      clusterTimer = window.setTimeout(() => {
        clusterTimer = 0
        refresh()
      }, 120)
    }
    sync()
    map.on('load', refresh)
    map.on('style.load', refresh)
    map.once('idle', refresh)
    map.on('projectiontransition', scheduleCluster)
    map.on('moveend', scheduleCluster)
    map.on('resize', scheduleCluster)

    return () => {
      if (clusterTimer) window.clearTimeout(clusterTimer)
      map.off('load', refresh)
      map.off('style.load', refresh)
      map.off('idle', refresh)
      map.off('projectiontransition', scheduleCluster)
      map.off('moveend', scheduleCluster)
      map.off('resize', scheduleCluster)
    }
    // A selected destination still needs its marker until the working pin arrives.
  }, [personalSpots, personalSpotFolders, spot?.lat, spot?.lon, t, isDocked, dockActivePersonalSpotId, selectedPersonalSpotId, framingCountLabel])

  useEffect(() => {
    if (!spot) {
      markerUiRef.current?.destroy()
      markerUiRef.current = null
      markerRef.current?.remove()
      markerRef.current = null
      return
    }
    // App may setSpot without a map click / fly settle (tour place) — ensure pin exists.
    syncWorkingPinRef.current(spot.lat, spot.lon)
    const ui = markerUiRef.current
    if (!ui) return
    const match =
      personalSpots.find(
        (row) =>
          Math.abs(row.lat - spot.lat) < 1e-6 &&
          Math.abs(row.lon - spot.lon) < 1e-6,
      ) ?? null
    ui.setSaved(Boolean(match))
    ui.setLabel(match?.name ?? null, match ? framingCountLabel(match.id) : '')
    // Pending open is owned by openSpotActionsWhenReady (suppress + zoom).
    // Only mirror React-controlled open state here.
    if (markerMenuOpen) ui.open()
    // Ignore heightM-only DEM refreshes — they used to thrash the pin UI on pitch.
  }, [spot?.lat, spot?.lon, personalSpots, selectedPersonalSpotId, markerMenuOpen, framingCountLabel])

  useEffect(() => {
    const map = mapRef.current
    if (!map || isDocked || !framingPreview) return
    const { lon, lat, view } = framingPreview
    const cone = document.createElement('div')
    cone.className = 'library-cone'
    cone.style.setProperty('--field', framingField(framingPreview) + 'deg')
    const marker = new maplibregl.Marker({
      element: cone, rotation: view.bearingDeg, rotationAlignment: 'map', pitchAlignment: 'map',
    }).setLngLat([lon,lat]).addTo(map)
    map.easeTo({ center:[lon,lat], zoom: Math.max(13, map.getZoom()), pitch:0, duration:650 })
    return () => { marker.remove() }
  }, [framingPreview, isDocked])

  useEffect(() => {
    if (markerMenuOpen) {
      markerUiRef.current?.open()
      return
    }
    markerUiRef.current?.close()
  }, [markerMenuOpen])

  // Coach: user zoomed in on the working pin → explain its radial actions.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !spot || mode !== 'orbit') return
    const check = () => {
      const marker = markerRef.current
      if (!marker) return
      const canvas = map.getCanvas()
      const px = map.project(marker.getLngLat())
      if (
        shouldTriggerMarkerCoach(map.getZoom(), px, {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
        })
      ) {
        requestCoachTip('marker')
      }
    }
    map.on('moveend', check)
    // Pin placed after a fly-to already landed (saved spot click): no moveend follows.
    const raf = requestAnimationFrame(() => {
      if (!map.isMoving()) check()
    })
    return () => {
      cancelAnimationFrame(raf)
      map.off('moveend', check)
    }
  }, [mode, spot?.lat, spot?.lon]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!flyToPersonalSpotId) return
    const saved = personalSpots.find((row) => row.id === flyToPersonalSpotId)
    if (saved) apiRef.current?.flyToPersonalSpot(saved)
    onFlyToPersonalSpotHandled()
  }, [flyToPersonalSpotId, personalSpots, onFlyToPersonalSpotHandled])

  useEffect(() => {
    if (showAllPersonalSpotsToken <= 0) return
    apiRef.current?.showAllPersonalSpots(
      filterMapVisiblePersonalSpots(
        personalSpotsRef.current,
        personalSpotFoldersRef.current,
      ),
    )
  }, [showAllPersonalSpotsToken])

  useEffect(() => {
    const map = mapRef.current
    // The immersive renderer owns the visible sky while the map is covered.
    if (!map || (mode === 'ground' && spot != null)) return
    let lastAppliedZoom = map.getZoom()
    let lastGround = groundViewAmount(lastAppliedZoom) >= GROUND_VIEW_UI_THRESHOLD
    const apply = () => {
      map.off('idle', apply)
      if (!map.getLayer('imagery')) {
        map.once('idle', apply)
        return
      }
      lastAppliedZoom = map.getZoom()
      lastGround = groundViewAmount(lastAppliedZoom) >= GROUND_VIEW_UI_THRESHOLD
      // Use the live ref so night dim matches current zoom after flyTo landing.
      applyPlayheadSkyRef.current()
    }
    /** Catch globe→spot flyTo (and pans that change framing) without thrashing every frame. */
    const onMoveEnd = () => {
      const z = map.getZoom()
      const ground = groundViewAmount(z) >= GROUND_VIEW_UI_THRESHOLD
      // Always re-apply when crossing globe↔ground — spot list paints day at
      // globe zoom, then fly lands without a large lastAppliedZoom delta miss.
      if (ground !== lastGround) {
        apply()
        return
      }
      if (Math.abs(z - lastAppliedZoom) < 0.15) return
      apply()
    }
    let active = true
    void waitForStyleLoaded(map).then(() => { if (active) apply() })
    map.on('zoomend', apply)
    map.on('moveend', onMoveEnd)
    return () => {
      active = false
      map.off('idle', apply)
      map.off('zoomend', apply)
      map.off('moveend', onMoveEnd)
    }
    // heightM must NOT be a dep: DEM idle rewrites tear down pending idle
    // retries and leave noon ortho stuck after a night-spot fly.
  }, [mode, skyUtcMs, spot?.lat, spot?.lon])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !isDocked) return
    const handle = attachImmersiveMapDock(map, dockedRef.current ?? 'large', {
      onExpandRequest: () => dockCallbacksRef.current.onDockExpandRequest?.(),
      onPlaceRequest: (lat, lon, dist) =>
        dockCallbacksRef.current.onDockPlaceRequest?.(lat, lon, dist),
      snapTargets: () => mapVisibleSpotsRef.current,
    })
    dockHandleRef.current = handle
    return () => {
      dockHandleRef.current = null
      handle.destroy()
    }
  }, [isDocked])

  useEffect(() => {
    if (docked) dockHandleRef.current?.setLayout(docked)
  }, [docked])

  useEffect(() => {
    dockHandleRef.current?.setSkyOverlay(dockSky ?? null)
  }, [dockSky, isDocked])

  return (
    <div className="globe-shell">
      <div ref={containerRef} className="globe-canvas" />
      {isDocked ? null : (
      <MapControlsStack
        mapRef={mapRef}
        threeDimensional={threeDimensional}
        onThreeDimensionalChange={onThreeDimensionalChange}
        basemapMode={basemapMode}
        basemapApplying={basemapApplying}
        onBasemapModeChange={onBasemapModeChange}
        plHeatmapEnabled={plHeatmapEnabled}
        plHeatmapLoading={plHeatmapLoading}
        plHeatmapOpacity={plHeatmapOpacity}
        onPlHeatmapEnabledChange={requestPlHeatmapEnabled}
        onPlHeatmapOpacityChange={requestPlHeatmapOpacity}
        onPlHeatmapOpacityCommit={commitPlHeatmapOpacity}
        plLegendOpen={plLegendOpen}
        onPlLegendOpenChange={onPlLegendOpenChange}
        auroraEnabled={auroraEnabled}
        onAuroraEnabledChange={onAuroraEnabledChange}
        onAuroraLegendChange={onAuroraLegendChange}
        addressSearchOpen={addressSearchOpen}
        onAddressSearchOpenChange={onAddressSearchOpenChange}
        onAddressSelect={(result) => apiRef.current?.flyToAddress(result)}
        onMyLocation={() => apiRef.current?.flyToMyLocation()}
        mySpotsOpen={mySpotsOpen}
        onMySpotsOpenChange={onMySpotsOpenChange}
        framingsOpen={framingsOpen}
        onFramingsOpenChange={onFramingsOpenChange}
      />
      )}
      <MapSettingsPanel
        scaleUnit={scaleUnit}
        onScaleUnitChange={(unit) => {
          setScaleUnit(unit)
          patchAppSettings({ map: { scaleUnit: unit } })
        }}
      />
      <OnboardingIntroHost skipAutoOpen={skipOnboardingIntro} />
      {isDocked ? null : <AppBrandMark />}
    </div>
  )
}
