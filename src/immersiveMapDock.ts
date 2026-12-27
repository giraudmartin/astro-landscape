/**
 * Turns the app's single MapLibre map into a flat, north-up 2D map while it
 * is docked in the immersive view, and restores the exact previous state on
 * release. Draws the tripod, view cone and detailed-terrain limit from the
 * immersive bridge; never touches the Three.js render loop.
 */

import {pixelsPerMeter,setForegroundMap} from './foregroundMap'
import {
  Marker,
  type GeoJSONSource,
  type LayerSpecification,
  type LngLat,
  type LngLatLike,
  type Map as MapLibreMap,
  type MapMouseEvent,
  type MapTouchEvent,
} from 'maplibre-gl'
import type { Feature, FeatureCollection, GeoJSON, LineString, Polygon } from 'geojson'
import { getActiveLocale, t } from './i18n'
import {
  angleGap, getLandscapeTarget, landscapeAlignment, openLandscapeMenu, reticleSvg, setLandscapeTarget,
  sightLabel, subscribeLandscapeTarget,
} from './landscapeTarget'
import {
  getImmersiveCommands,
  getImmersiveView,
  groundViewSpanDeg,
  subscribeImmersiveView,
  type ImmersiveViewSnapshot,
} from './immersiveViewBridge'
import { TERRAIN_EXAGGERATION } from './globeConstants'
import { IMAGERY_BASE_LAYER_ID } from './globeImageryBase'
import { GLOBE_MILKY_WAY_LAYER_ID } from './globeMilkyWay'
import { NIGHT_SHADE_LAYER_ID } from './nightShadeProtocol'
import { LIGHT_POLLUTION_LAYER_ID } from './lightPollution/tiles'

export type MapDockLayout = 'mini' | 'large' | 'half'

/** One azimuth ray from the tripod, with its DOM label at the tip. */
export type DockRaySpec = {
  id: string
  azimuthDeg: number
  /** Rise / set rays reach past the cone; live bodies stop just beyond it. */
  reach: 'event' | 'live'
  color: string
  dashed?: boolean
  faded?: boolean
  /** Signed altitude for live (`-now`) rays; drives the legend degree chip. */
  altitudeDeg?: number
  label: readonly string[]
}

export type DockSkyOverlay = {
  previewAt?: (lat: number, lon: number) => Pick<DockSkyOverlay, 'rays' | 'target'>
  target?: { name: string; azimuthDeg: number; altitudeDeg: number }
  rays: readonly DockRaySpec[]
  /** Caption on the detailed-terrain circle. */
  terrainLabel: string
}

export type ImmersiveMapDockOptions = {
  onExpandRequest: () => void
  /** Shared by right-click, long press and tripod drop. App confirms distant moves. */
  onPlaceRequest: (lat: number, lon: number, distanceFromRegionM: number) => void
  /** Saved spots drawn on the large / half map: a tripod dropped near one lands on it. */
  snapTargets?: () => readonly TripodSnapTarget[]
}

export type TripodSnapTarget = { lat: number; lon: number; name: string }

export type ImmersiveMapDockHandle = {
  setLayout: (layout: MapDockLayout) => void
  /** Selected target in all layouts, plus ephemeris rays in large / half. */
  setSkyOverlay: (overlay: DockSkyOverlay | null) => void
  /** Jump the docked map back onto the tripod. */
  recenterOnTripod: () => void
  destroy: () => void
}

/** Chrome button ? active dock (MapCanvas owns the handle). */
let dockRecenterHandler: (() => void) | null = null
export function requestMapDockRecenter(): void {
  dockRecenterHandler?.()
}

/** Plain tap on the tripod pin (large / half): the chrome opens the tripod menu. */
type TripodTapListener = (anchor: DOMRect) => void
const tripodTapListeners = new Set<TripodTapListener>()
export function subscribeTripodTap(fn: TripodTapListener): () => void {
  tripodTapListeners.add(fn)
  return () => {
    tripodTapListeners.delete(fn)
  }
}

const SRC_TERRAIN = 'astro-dock-terrain-limit'
const SRC_CONE = 'astro-dock-cone'
const SRC_TRIPOD = 'astro-dock-tripod'
const SRC_RAYS = 'astro-dock-rays'
const LYR_TERRAIN_CASING = 'astro-dock-terrain-limit-casing'
const LYR_TERRAIN = 'astro-dock-terrain-limit'
const LYR_CONE_FILL = 'astro-dock-cone-fill'
/** Legacy outline layers ? removed on attach (02 · Dégradé doux has no stroke). */
const LYR_CONE_CASING = 'astro-dock-cone-casing'
const LYR_CONE_LINE = 'astro-dock-cone-line'
const LYR_RAYS_CASING = 'astro-dock-rays-casing'
const LYR_RAYS = 'astro-dock-rays'
const LYR_RAYS_DASHED = 'astro-dock-rays-dashed'
const LYR_TRIPOD_HALO = 'astro-dock-tripod-halo'
const LYR_TRIPOD = 'astro-dock-tripod'
const DOCK_LAYERS = [
  LYR_TERRAIN_CASING,
  LYR_TERRAIN,
  LYR_CONE_FILL,
  LYR_RAYS_CASING,
  LYR_RAYS,
  LYR_RAYS_DASHED,
  LYR_TRIPOD_HALO,
  LYR_TRIPOD,
]
const DOCK_SOURCES = [SRC_TERRAIN, SRC_CONE, SRC_TRIPOD, SRC_RAYS]
/** Soft radial FOV: nested solid sectors (outside -> in), not annuli. */
const CONE_GRADIENT_RINGS = 28
/** Prototype 02 stops (observer -> outer edge). Keep low so terrain stays readable. */
const CONE_SOFT_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.16],
  [0.5, 0.07],
  [1, 0],
]
/** Theme accent (`--ui-accent`); fallback matches App.css mint. */
const CONE_ACCENT_FALLBACK = '#7ddea8'

/** Ray length as a multiple of the cone radius. */
const RAY_REACH = { event: 1.55, live: 1.2 } as const

const ZOOM_LARGE = 14.5
const ZOOM_MINI = 13.6
const ZOOM_MINI_MIN = 11.5
/**
 * Docked 2D map ceiling. About 4× closer than the globe's z18 cap, enough to
 * frame a road intersection the way Planit Earth does. z20 is the last real
 * Esri zoom here; z21 is the gray "Map data not yet available" plate.
 * Applied only while docked (camera + imagery source). Both are restored on leave
 * so a pitched globe at z18 does not start fetching z19–z20.
 */
const DOCK_MAX_ZOOM = 20
const ZOOM_MINI_MAX = DOCK_MAX_ZOOM
/** Tripod outside this inner box (fraction of each side) ? gentle recenter. */
const FOLLOW_MARGIN = 0.22
/** Tripod drag: the map scrolls once the pin is this close to a visible edge. */
const DRAG_PAN_EDGE_PX = 44
/** Scroll speed with the pin one edge band past the visible map. */
const DRAG_PAN_SPEED_PX_PER_MS = 0.7
/** The dragged pin never leaves the visible map by more than this. */
const DRAG_PIN_INSET_PX = 6
/** Screen radius around a saved spot marker that snaps a tripod drop onto it. */
const TRIPOD_SNAP_PX = 22
const TRIPOD_SNAP_COARSE_PX = 32
/** Chrome may claim at most this share of each map axis as camera padding. */
const MAX_PADDING_FRAC = 0.6
/** Immersive chrome drawn over the large / half map (full-screen layout). */
const CHROME_SELECTOR = [
  '.immersive > :not(.immersive__stage):not(.immersive__loader)',
  '.moon-timeline-dock',
  '.moon-timeline-dock__collapsed',
].join(', ')
const FREE_ZONE_VARS = [
  '--map-dock-free-top',
  '--map-dock-free-right',
  '--map-dock-free-bottom',
  '--map-dock-free-left',
] as const
const M_PER_DEG_LAT = 111_320

type PaintProp = Parameters<MapLibreMap['setPaintProperty']>[1]
type PaintValue = Parameters<MapLibreMap['setPaintProperty']>[2]

const SNAPSHOT_PAINT: Array<[layer: string, prop: PaintProp]> = [
  ['imagery', 'raster-brightness-min'],
  ['imagery', 'raster-brightness-max'],
  ['imagery', 'raster-saturation'],
  ['imagery', 'raster-hue-rotate'],
  ['imagery', 'raster-opacity'],
  ['imagery', 'raster-contrast'],
  [IMAGERY_BASE_LAYER_ID, 'raster-brightness-min'],
  [IMAGERY_BASE_LAYER_ID, 'raster-brightness-max'],
  [IMAGERY_BASE_LAYER_ID, 'raster-saturation'],
  [IMAGERY_BASE_LAYER_ID, 'raster-hue-rotate'],
  [IMAGERY_BASE_LAYER_ID, 'raster-opacity'],
  ['hillshade', 'hillshade-exaggeration'],
  ['hillshade', 'hillshade-illumination-direction'],
  ['hillshade', 'hillshade-illumination-anchor'],
  ['hillshade', 'hillshade-highlight-color'],
  ['hillshade', 'hillshade-shadow-color'],
]
const SNAPSHOT_VISIBILITY = [
  'hillshade',
  NIGHT_SHADE_LAYER_ID,
  GLOBE_MILKY_WAY_LAYER_ID,
  LIGHT_POLLUTION_LAYER_ID,
]

type MapStateSnapshot = {
  center: LngLat
  zoom: number
  pitch: number
  bearing: number
  padding: DockPadding
  maxPitch: number
  maxZoom: number
  /** Imagery source cap before the dock raised it. */
  imagerySourceMaxZoom: number
  terrain: ReturnType<MapLibreMap['getTerrain']>
  projection: ReturnType<MapLibreMap['getProjection']>
  handlers: Record<string, boolean>
  rotation: { touch: boolean; keyboard: boolean }
  paint: Array<[string, PaintProp, unknown]>
  visibility: Array<[string, unknown]>
}

type HandlerName =
  | 'dragPan'
  | 'scrollZoom'
  | 'boxZoom'
  | 'doubleClickZoom'
  | 'touchZoomRotate'
  | 'keyboard'
  | 'dragRotate'
  | 'touchPitch'

const HANDLERS: HandlerName[] = [
  'dragPan',
  'scrollZoom',
  'boxZoom',
  'doubleClickZoom',
  'touchZoomRotate',
  'keyboard',
  'dragRotate',
  'touchPitch',
]

export type DockPadding = { top: number; right: number; bottom: number; left: number }
export type RectLike = Pick<DOMRect, 'top' | 'right' | 'bottom' | 'left'>

const ZERO_PADDING: DockPadding = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * Camera padding that keeps the visible map centre out from under the chrome:
 * each overlapping rect pushes the one edge it costs the least to clear.
 */
export function occlusionPadding(
  map: RectLike,
  rects: readonly RectLike[],
  maxFrac = MAX_PADDING_FRAC,
): DockPadding {
  const pad = { ...ZERO_PADDING }
  const w = map.right - map.left
  const h = map.bottom - map.top
  if (w <= 0 || h <= 0) return pad
  for (const r of rects) {
    if (r.right <= map.left || r.left >= map.right) continue
    if (r.bottom <= map.top || r.top >= map.bottom) continue
    if (r.right - r.left >= w * 0.9 && r.bottom - r.top >= h * 0.9) continue
    const options: Array<[keyof DockPadding, number]> = [
      ['top', r.bottom - map.top],
      ['bottom', map.bottom - r.top],
      ['left', r.right - map.left],
      ['right', map.right - r.left],
    ]
    let best = options[0]
    for (const option of options) if (option[1] < best[1]) best = option
    pad[best[0]] = Math.max(pad[best[0]], best[1])
  }
  const fit = (a: keyof DockPadding, b: keyof DockPadding, size: number) => {
    const sum = pad[a] + pad[b]
    const max = size * maxFrac
    if (sum <= max) return
    const k = max / sum
    pad[a] *= k
    pad[b] *= k
  }
  fit('left', 'right', w)
  fit('top', 'bottom', h)
  return {
    top: Math.round(pad.top),
    right: Math.round(pad.right),
    bottom: Math.round(pad.bottom),
    left: Math.round(pad.left),
  }
}

function chromeRects(): DOMRect[] {
  const out: DOMRect[] = []
  for (const el of document.querySelectorAll(CHROME_SELECTOR)) {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    out.push(rect)
  }
  return out
}

function metersPerPixel(lat: number, zoom: number): number {
  return 1/pixelsPerMeter(lat,zoom)
}

/** Flat-earth offset, accurate to well under a pixel at dock scales. */
export function offsetLngLat(
  lat: number,
  lon: number,
  azimuthDeg: number,
  distanceM: number,
): [number, number] {
  const az = (azimuthDeg * Math.PI) / 180
  const dLat = (distanceM * Math.cos(az)) / M_PER_DEG_LAT
  const dLon =
    (distanceM * Math.sin(az)) /
    (M_PER_DEG_LAT * Math.max(0.01, Math.cos((lat * Math.PI) / 180)))
  return [lon + dLon, lat + dLat]
}

export function bearingDeg(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): number {
  const dx =
    (toLon - fromLon) * Math.cos((((fromLat + toLat) / 2) * Math.PI) / 180)
  const dy = toLat - fromLat
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
}

export function distanceM(
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): number {
  const dx =
    (((((bLon - aLon) % 360) + 540) % 360) - 180) *
    M_PER_DEG_LAT *
    Math.cos((((aLat + bLat) / 2) * Math.PI) / 180)
  const dy = (bLat - aLat) * M_PER_DEG_LAT
  return Math.hypot(dx, dy)
}

/** Closest target within the snap radius of a map-container point, or null. */
export function nearestSnapTarget(
  map: Pick<MapLibreMap, 'project'>,
  targets: readonly TripodSnapTarget[],
  x: number,
  y: number,
  radiusPx = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    ? TRIPOD_SNAP_COARSE_PX
    : TRIPOD_SNAP_PX,
): TripodSnapTarget | null {
  let best: TripodSnapTarget | null = null
  let bestPx = radiusPx
  for (const target of targets) {
    const p = map.project([target.lon, target.lat])
    const d = Math.hypot(p.x - x, p.y - y)
    if (d <= bestPx) {
      best = target
      bestPx = d
    }
  }
  return best
}

/** Preview on the map only. Commit the 3D observer once, on a valid drop. */
function createTripodHandle(
  map: MapLibreMap,
  getView: () => ImmersiveViewSnapshot | null,
  place: ImmersiveMapDockOptions['onPlaceRequest'],
  previewPosition: (point: { lat: number; lon: number } | null) => void,
  /** Tap menu; unavailable in the mini, which keeps its expand-on-click. */
  tapMenu: { available: () => boolean; open: (anchor: DOMRect) => void },
  snapTargets: () => readonly TripodSnapTarget[],
) {
  const el = document.createElement('div')
  el.className = 'map-dock-marker map-tripod-handle'
  const marker = new Marker({ element: el })
  const container = map.getCanvasContainer()
  const preview = document.createElement('div')
  preview.className = 'map-tripod-preview'
  const label = document.createElement('span')
  preview.append(label)
  let frame = 0
  let panFrame = 0
  let panAt = 0
  /** Pointer and pin (pointer + grab offset) in client pixels. */
  let start: { id: number; x: number; y: number; grabX: number; grabY: number } | null = null
  let pointer: { x: number; y: number } | null = null
  let dragged = false

  /** Map area the chrome leaves visible (camera padding), in client pixels. */
  const dragZone = () => {
    const box = map.getContainer().getBoundingClientRect()
    const pad = { ...ZERO_PADDING, ...map.getPadding() }
    const zone = {
      left: box.left + pad.left,
      top: box.top + pad.top,
      right: box.right - pad.right,
      bottom: box.bottom - pad.bottom,
    }
    const usable = zone.right - zone.left > 4 * DRAG_PIN_INSET_PX && zone.bottom - zone.top > 4 * DRAG_PIN_INSET_PX
    return { box, zone: usable ? zone : { left: box.left, top: box.top, right: box.right, bottom: box.bottom } }
  }

  const cancel = () => {
    if (!start) return
    start = null
    pointer = null
    cancelAnimationFrame(frame)
    frame = 0
    cancelAnimationFrame(panFrame)
    panFrame = 0
    panAt = 0
    previewPosition(null)
    preview.remove()
    el.classList.remove('is-moving')
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('blur', cancel)
    // Let pointerup release capture. Releasing on Escape would send the
    // synthetic click to the mini-map and expand it after cancellation.
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    event.preventDefault()
    dragged = true
    cancel()
  }
  const update = () => {
    const view = getView()
    if (!start || !pointer || !view?.canMoveTripod) return
    if (!dragged && Math.hypot(pointer.x - start.x, pointer.y - start.y) < 5) return
    dragged = true
    if (!preview.isConnected) container.append(preview)
    const origin = map.project([view.lon, view.lat])
    const { box, zone } = dragZone()
    // Grab offset kept, pin held inside the visible map while it scrolls.
    const x = Math.min(zone.right - DRAG_PIN_INSET_PX, Math.max(zone.left + DRAG_PIN_INSET_PX, pointer.x + start.grabX)) - box.left
    const y = Math.min(zone.bottom - DRAG_PIN_INSET_PX, Math.max(zone.top + DRAG_PIN_INSET_PX, pointer.y + start.grabY)) - box.top
    const w = map.getContainer().clientWidth
    const h = map.getContainer().clientHeight
    const snap = nearestSnapTarget(map, snapTargets(), x, y)
    const at = snap ? map.project([snap.lon, snap.lat]) : { x, y }
    const valid = Math.hypot(at.x - origin.x, at.y - origin.y) >= 5
    const { lat, lng } = snap ? { lat: snap.lat, lng: snap.lon } : map.unproject([x, y]).wrap()
    const regionM = distanceM(view.regionLat, view.regionLon, lat, lng)
    const far = regionM > view.nearRadiusM
    const meters = distanceM(view.lat, view.lon, lat, lng)
    const distance = meters < 1000
      ? Math.round(meters) + ' m'
      : (meters / 1000).toLocaleString(getActiveLocale(), { maximumFractionDigits: 2 }) + ' km'
    preview.classList.toggle('is-far', far)
    preview.classList.toggle('is-invalid', !valid)
    const labelWidth = Math.min(188, w - 12)
    label.style.width = labelWidth + 'px'
    // Keep the distance readout away from the alignment lines at the pin.
    label.style.left = (w - labelWidth) / 2 + 'px'
    label.style.top = (y < 110 ? h - 38 : 32) + 'px'
    label.textContent = valid
      ? distance + ' · ' + (snap
        ? t('immersive.mapDock.dropOnSpot', { name: snap.name })
        : t(far ? 'immersive.mapDock.dropFar' : 'immersive.mapDock.dropTripod'))
      : t('immersive.mapDock.cancelDrop')
    if (valid) return { lat, lng, regionM }
  }

  // Keep the gesture out of MapLibre's pan and cone handlers.
  el.onmousedown = el.ontouchstart = (event: Event) => event.stopPropagation()
  el.oncontextmenu = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  el.onclick = (event) => {
    if (dragged) {
      event.stopPropagation() // A plain tap still expands the mini.
    } else if (tapMenu.available()) {
      event.stopPropagation()
      tapMenu.open(el.getBoundingClientRect())
    }
  }
  const syncHint = () => {
    const ready = getView()?.canMoveTripod
    el.classList.toggle('is-loading', !ready)
    el.dataset.hint = !ready
      ? t('immersive.mapDock.waitForTerrain')
      : t(tapMenu.available() ? 'immersive.mapDock.dragOrTapTripod' : 'immersive.mapDock.dragTripod')
  }
  el.onpointerenter = syncHint
  const showPreview = () => {
    const drop = update()
    previewPosition(drop ? { lat: drop.lat, lon: drop.lng } : null)
  }
  /** Scroll the map while the pin is near or past an edge of the visible map. */
  const panStep = (now: number) => {
    panFrame = 0
    if (!start || !pointer || !dragged) return
    const { zone } = dragZone()
    const edge = Math.max(16, Math.min(DRAG_PAN_EDGE_PX, (zone.right - zone.left) / 5, (zone.bottom - zone.top) / 5))
    const push = (p: number, lo: number, hi: number) => {
      const depth = p < lo + edge ? p - (lo + edge) : p > hi - edge ? p - (hi - edge) : 0
      return Math.max(-1, Math.min(1, depth / (2 * edge)))
    }
    const vx = push(pointer.x + start.grabX, zone.left, zone.right)
    const vy = push(pointer.y + start.grabY, zone.top, zone.bottom)
    if (!vx && !vy) {
      panAt = 0
      return
    }
    const dt = panAt ? Math.min(48, now - panAt) : 16
    panAt = now
    map.panBy([vx * DRAG_PAN_SPEED_PX_PER_MS * dt, vy * DRAG_PAN_SPEED_PX_PER_MS * dt], { duration: 0 })
    showPreview()
    panFrame = requestAnimationFrame(panStep)
  }
  el.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    dragged = false
    const view = getView()
    if (!view?.canMoveTripod) return
    map.stop()
    const box = map.getContainer().getBoundingClientRect()
    const tripod = map.project([view.lon, view.lat])
    start = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      grabX: box.left + tripod.x - event.clientX,
      grabY: box.top + tripod.y - event.clientY,
    }
    pointer = { x: event.clientX, y: event.clientY }
    el.setPointerCapture(event.pointerId)
    el.classList.add('is-moving')
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', cancel)
  }
  el.onpointermove = (event) => {
    if (event.pointerId !== start?.id) return
    pointer = { x: event.clientX, y: event.clientY }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      showPreview()
      if (!panFrame) panFrame = requestAnimationFrame(panStep)
    })
  }
  el.onpointerup = (event) => {
    if (event.pointerId !== start?.id) return
    pointer = { x: event.clientX, y: event.clientY }
    const drop = update()
    cancel()
    if (drop) place(drop.lat, drop.lng, drop.regionM)
  }
  el.onlostpointercapture = el.onpointercancel = cancel
  return {
    sync(view: ImmersiveViewSnapshot) {
      syncHint()
      marker.setLngLat([view.lon, view.lat])
      if (!el.isConnected) marker.addTo(map)
    },
    cancel,
    remove() {
      cancel()
      marker.remove()
    },
  }
}

/** Piecewise opacity for prototype 02 · Dégradé doux (`t` in 0..1 along radius). */
export function coneSoftOpacityAt(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  for (let i = 1; i < CONE_SOFT_STOPS.length; i += 1) {
    const [t0, a0] = CONE_SOFT_STOPS[i - 1]!
    const [t1, a1] = CONE_SOFT_STOPS[i]!
    if (x <= t1) {
      const u = t1 === t0 ? 0 : (x - t0) / (t1 - t0)
      return a0 + (a1 - a0) * u
    }
  }
  return 0
}

function resolveConeAccent(): string {
  if (typeof document === 'undefined') return CONE_ACCENT_FALLBACK
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--ui-accent')
    .trim()
  return raw || CONE_ACCENT_FALLBACK
}

/** Arc samples for a sector (or full circle) at a fixed radius. */
function sectorArcPoints(
  lat: number,
  lon: number,
  yawDeg: number,
  hfovDeg: number,
  radiusM: number,
): Array<[number, number]> {
  const full = hfovDeg >= 359.5
  const span = full ? 360 : Math.max(1, hfovDeg)
  const steps = Math.max(8, Math.ceil(span / 4))
  const start = yawDeg - span / 2
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= steps; i += 1) {
    pts.push(offsetLngLat(lat, lon, start + (span * i) / steps, radiusM))
  }
  return pts
}

/** View sector polygon; a full disc once the field reaches 360°. */
export function conePolygon(
  lat: number,
  lon: number,
  yawDeg: number,
  hfovDeg: number,
  radiusM: number,
): Polygon {
  const full = hfovDeg >= 359.5
  const outer = sectorArcPoints(lat, lon, yawDeg, hfovDeg, radiusM)
  const ring: Array<[number, number]> = []
  if (!full) ring.push([lon, lat])
  ring.push(...outer)
  ring.push(ring[0]!)
  return { type: 'Polygon', coordinates: [ring] }
}

/**
 * Annular sector (or disc ring). Inner radius 0 collapses to `conePolygon`.
 * Angular edges stay crisp; only radius is stepped for the soft fade.
 */
export function coneAnnulusPolygon(
  lat: number,
  lon: number,
  yawDeg: number,
  hfovDeg: number,
  innerRadiusM: number,
  outerRadiusM: number,
): Polygon {
  if (innerRadiusM <= 1e-3) {
    return conePolygon(lat, lon, yawDeg, hfovDeg, outerRadiusM)
  }
  const outer = sectorArcPoints(lat, lon, yawDeg, hfovDeg, outerRadiusM)
  const inner = sectorArcPoints(lat, lon, yawDeg, hfovDeg, innerRadiusM)
  const ring: Array<[number, number]> = [...outer, ...inner.reverse()]
  ring.push(ring[0]!)
  return { type: 'Polygon', coordinates: [ring] }
}

/**
 * Soft radial FOV fill (02): nested solid sectors, outside -> in.
 * Each disc uses absolute opacity for its radius so the topmost cover wins
 * (no annular holes -> no concentric gap circles).
 */
export function coneSoftGradientCollection(
  lat: number,
  lon: number,
  yawDeg: number,
  hfovDeg: number,
  radiusM: number,
  rings = CONE_GRADIENT_RINGS,
): FeatureCollection {
  const n = Math.max(4, Math.floor(rings))
  const features: Feature[] = []
  for (let i = n; i >= 1; i -= 1) {
    const tMid = (i - 0.5) / n
    const opacity = coneSoftOpacityAt(tMid)
    if (opacity < 0.008) continue
    features.push({
      type: 'Feature',
      properties: { opacity },
      geometry: conePolygon(lat, lon, yawDeg, hfovDeg, (radiusM * i) / n),
    })
  }
  return { type: 'FeatureCollection', features }
}


function circlePolygon(lat: number, lon: number, radiusM: number): Polygon {
  const ring: Array<[number, number]> = []
  for (let i = 0; i <= 96; i += 1) ring.push(offsetLngLat(lat, lon, (i * 360) / 96, radiusM))
  return { type: 'Polygon', coordinates: [ring] }
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const LEGEND_BODY_ORDER = ['sun', 'moon', 'gc'] as const

export type LegendEventRow = {
  kind: 'rise' | 'set'
  flatLine: string
  reliefLine: string | null
}

export type LegendBodyGroup = {
  body: (typeof LEGEND_BODY_ORDER)[number]
  color: string
  name: string
  live: string | null
  liveFaded: boolean
  events: LegendEventRow[]
}

export type LabelBox = {
  /** Anchor point in container pixels (ray tip). */
  x: number
  y: number
  w: number
  h: number
  azimuthDeg: number | null
}

const LABEL_GAP_PX = 6
const LABEL_STACK_PX = 3
const LABEL_STACK_TRIES = 12
type TerrainLabelEntry = {
  marker: Marker
  text: string
  w: number
  h: number
}

function terrainLabelElement(text: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'map-dock-marker map-dock-terrain-label'
  el.setAttribute('aria-hidden', 'true')
  el.textContent = text
  return el
}

/**
 * Top-left corner of each label: past its ray tip (north-up map, so away from
 * the tripod), kept inside `bounds`, off the `obstacles` (chrome) and off
 * earlier labels: at each vertical stacking step, the far side of the tip
 * first, then the near side.
 *
 * Live dock rays use a fixed bottom legend; this helper stays for tests + the
 * detailed-terrain circle caption.
 */
export function placeLabels(
  boxes: readonly LabelBox[],
  bounds: RectLike,
  obstacles: readonly RectLike[] = [],
): Array<{ x: number; y: number }> {
  const placed: RectLike[] = []
  return boxes.map((b) => {
    const right = b.x + LABEL_GAP_PX
    const left = b.x - b.w - LABEL_GAP_PX
    const center = b.x - b.w / 2
    let xs = [center]
    let y = b.y - b.h - LABEL_GAP_PX
    if (b.azimuthDeg != null) {
      const rad = (b.azimuthDeg * Math.PI) / 180
      const dx = Math.sin(rad)
      const dy = -Math.cos(rad)
      xs = dx > 0.38 ? [right, left] : dx < -0.38 ? [left, right] : [center, right, left]
      y = dy > 0.38 ? b.y + LABEL_GAP_PX : dy < -0.38 ? b.y - b.h - LABEL_GAP_PX : b.y - b.h / 2
    }
    const clampX = (v: number) => Math.max(bounds.left, Math.min(bounds.right - b.w, v))
    const clampY = (v: number) => Math.max(bounds.top, Math.min(bounds.bottom - b.h, v))
    const baseY = clampY(y)
    const step = b.h + LABEL_STACK_PX
    const free = (x: number, top: number) =>
      ![...placed, ...obstacles].some(
        (p) => x < p.right && x + b.w > p.left && top < p.bottom && top + b.h > p.top,
      )
    let spot = { x: clampX(xs[0]!), y: baseY }
    search: for (let k = 0; k <= LABEL_STACK_TRIES; k += 1) {
      const top = clampY(baseY + Math.ceil(k / 2) * step * (k % 2 === 1 ? 1 : -1))
      for (const rawX of xs) {
        const x = clampX(rawX)
        if (free(x, top)) {
          spot = { x, y: top }
          break search
        }
      }
    }
    placed.push({ left: spot.x, top: spot.y, right: spot.x + b.w, bottom: spot.y + b.h })
    return spot
  })
}

function clockFromLine(line: string | null | undefined): string | null {
  if (!line) return null
  const m = line.match(/\b(\d{2}:\d{2})\b/)
  return m?.[1] ?? null
}

/** Live legend chip: signed degrees only (e.g. `13°`, `-4°`). */
function liveAltitudeLabel(ray: {
  altitudeDeg?: number
  label: readonly string[]
}): string | null {
  if (typeof ray.altitudeDeg === 'number' && Number.isFinite(ray.altitudeDeg)) {
    return `${Math.round(ray.altitudeDeg)}\u00B0`
  }
  const blob = ray.label[0] ?? ''
  const alt = blob.match(/(-?\d+)\s*°/)
  return alt ? `${alt[1]}\u00B0` : null
}

export function groupSkyLegend(sky: DockSkyOverlay): {
  groups: LegendBodyGroup[]
  reliefPending: boolean
  hasReliefClock: boolean
} {
  const byBody = new Map<string, LegendBodyGroup>()
  let reliefPending = false
  let hasReliefClock = false
  for (const ray of sky.rays) {
    const parsed = /^(sun|moon|gc)-(rise|set|now)$/.exec(ray.id)
    if (!parsed) continue
    const body = parsed[1] as LegendBodyGroup['body']
    const kind = parsed[2] as 'rise' | 'set' | 'now'
    let group = byBody.get(body)
    if (!group) {
      group = {
        body,
        color: ray.color,
        name: t(`immersive.mapDock.body.${body}`),
        live: null,
        liveFaded: false,
        events: [],
      }
      byBody.set(body, group)
    }
    if (kind === 'now') {
      group.live = liveAltitudeLabel(ray)
      group.liveFaded =
        ray.faded === true ||
        (typeof ray.altitudeDeg === 'number' && ray.altitudeDeg < 0)
      continue
    }
    const flatLine = ray.label[1] ?? ''
    const reliefLine = ray.label[2] ?? null
    const reliefClock = clockFromLine(reliefLine)
    if (reliefClock) hasReliefClock = true
    else if (reliefLine === t('immersive.mapDock.reliefPending')) reliefPending = true
    group.events.push({ kind, flatLine, reliefLine })
  }
  const groups = LEGEND_BODY_ORDER.map((id) => byBody.get(id)).filter(
    (g): g is LegendBodyGroup => g != null,
  )
  return { groups, reliefPending, hasReliefClock }
}

function whenStyleReady(map: MapLibreMap, fn: () => void): () => void {
  if (map.isStyleLoaded()) {
    fn()
    return () => {}
  }
  let done = false
  let timer = 0
  const run = () => {
    if (done || !map.isStyleLoaded()) return
    done = true
    if (timer) window.clearTimeout(timer)
    map.off('idle', run)
    map.off('styledata', run)
    fn()
  }
  map.on('idle', run)
  map.on('styledata', run)
  // Style can stall; never leave the dock cover up forever.
  timer = window.setTimeout(() => {
    if (done) return
    done = true
    map.off('idle', run)
    map.off('styledata', run)
    fn()
  }, 1200)
  return () => {
    done = true
    if (timer) window.clearTimeout(timer)
    map.off('idle', run)
    map.off('styledata', run)
  }
}

export function attachImmersiveMapDock(
  map: MapLibreMap,
  initialLayout: MapDockLayout,
  opts: ImmersiveMapDockOptions,
): ImmersiveMapDockHandle {
  let layout = initialLayout
  let snapshot: MapStateSnapshot | null = null
  let active = false
  let destroyed = false
  let lastView: ImmersiveViewSnapshot | null = null
  let dragPoint: { lat: number; lon: number } | null = null
  let dragSky: Pick<DockSkyOverlay, 'rays' | 'target'> | undefined
  const refreshDragSky = () => {
    dragSky = dragPoint ? sky?.previewAt?.(dragPoint.lat, dragPoint.lon) : undefined
  }
  const overlayView = () => lastView && dragPoint ? { ...lastView, ...dragPoint } : lastView
  const tripodHandle = createTripodHandle(
    map,
    () => lastView,
    opts.onPlaceRequest,
    (point) => {
      if (!point && !dragPoint) return
      dragPoint = point
      refreshDragSky()
      if (!destroyed) drawOverlays()
    },
    {
      available: () => active && layout !== 'mini' && tripodTapListeners.size > 0,
      open: (anchor) => {
        for (const fn of tripodTapListeners) fn(anchor)
      },
    },
    () => (layout !== 'mini' ? (opts.snapTargets?.() ?? []) : []),
  )
  let sky: DockSkyOverlay | null = null
  const pin = document.createElement('button')
  pin.type = 'button'
  pin.className = 'map-dock-marker landscape-pin'
  pin.innerHTML = reticleSvg
  const sight = document.createElement('span')
  sight.className = 'landscape-sight'
  const readout = document.createElement('span')
  readout.className = 'landscape-readout'
  pin.append(sight, readout)
  const landmark = new Marker({ element: pin, draggable: true, clickTolerance: 5 })
  let movingPin = false
  let skipPinClick = false
  const drawLandmark = () => {
    const point = getLandscapeTarget()
    const view = overlayView()
    if (!active || !point || !view) {
      if (pin.isConnected) landmark.remove()
      return
    }
    if (!movingPin) {
      if (!pin.isConnected) landmark.setLngLat([point.lon, point.lat]).addTo(map)
      const ll = landmark.getLngLat()
      if (ll.lat !== point.lat || ll.lng !== point.lon) landmark.setLngLat([point.lon, point.lat])
    }
    const dest = landmark.getLngLat()
    const from = map.project([view.lon, view.lat])
    const to = map.project(dest)
    const dx = from.x - to.x
    const dy = from.y - to.y
    const length = Math.hypot(dx, dy)
    sight.style.width = Math.max(0, length - 21) + 'px'
    sight.style.transform = `rotate(${Math.atan2(dy, dx)}rad) translateX(13px)`
    const bearing = (Math.atan2(-dx, dy) * 180 / Math.PI + 360) % 360
    const celestial = (dragSky ?? sky)?.target
    const aim = celestial && length > 0
      ? getImmersiveCommands()?.landscapeAim({ lat: dest.lat, lon: dest.lng }, dragPoint ?? undefined)
      : undefined
    const alignment = celestial && aim ? landscapeAlignment(celestial, aim) : undefined
    const gap = celestial && length > 0 ? alignment?.deltaAz ?? angleGap(celestial.azimuthDeg, bearing) : null
    const distance = distanceM(view.lat, view.lon, dest.lat, dest.lng)
    const deltaAlt = alignment ? Number(alignment.deltaAlt.toFixed(2)) : null
    readout.textContent = sightLabel(distance, aim?.az ?? bearing) + (gap != null && celestial
      ? ' · ' + celestial.name + ' ΔAz ' + gap.toFixed(2) + '°' : '') +
      (deltaAlt != null ? ' · ΔAlt ' + (deltaAlt > 0 ? '+' : '') + deltaAlt.toFixed(2) + '°' : '')
    const width = map.getContainer().clientWidth
    const inset = Math.min(115, width / 2)
    const center = Math.max(inset, Math.min(width - inset, to.x))
    readout.style.left = `calc(50% + ${center - to.x}px)`
    readout.style.maxWidth = Math.max(50, Math.min(220, width - 12)) + 'px'
    readout.style.bottom = to.y < 55 ? 'auto' : '100%'
    readout.style.top = to.y < 55 ? '100%' : 'auto'
    pin.classList.toggle('is-aligned', alignment?.aligned === true)
    pin.classList.toggle('is-measuring', !!dragPoint || movingPin)
    pin.classList.toggle('is-locked', point.locked)
    pin.setAttribute('aria-label', t('landscape.title') + ' · ' + readout.textContent)
  }
  landmark.on('dragstart', () => {
    movingPin = true
    skipPinClick = true
  })
  landmark.on('drag', drawLandmark)
  landmark.on('dragend', () => {
    movingPin = false
    const { lat, lng } = landmark.getLngLat().wrap()
    const point = getLandscapeTarget()
    const pixel = map.project(landmark.getLngLat())
    const box = map.getContainer()
    if (point && pixel.x >= 0 && pixel.y >= 0 && pixel.x < box.clientWidth && pixel.y < box.clientHeight) {
      setLandscapeTarget({ lat, lon: lng, locked: point.locked })
    } else drawLandmark()
    suppressClickUntil = performance.now() + 300
  })
  pin.onpointerdown = () => { skipPinClick = false }
  pin.onclick = pin.oncontextmenu = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (skipPinClick) return
    const box = pin.getBoundingClientRect()
    openLandscapeMenu({ x: box.left, y: box.bottom, existing: true, point: getLandscapeTarget(), info: readout.textContent ?? '' })
  }
  const stopLandmark = subscribeLandscapeTarget(drawLandmark)
  let coneDrag: { pointerId: number | 'mouse' | 'touch' } | null = null
  let suppressClickUntil = 0
  let yawRaf = 0
  let pendingYaw: number | null = null
  let lastConeKey = ''
  let lastTripodKey = ''
  let lastTerrainKey = ''
  let padding: DockPadding = { ...ZERO_PADDING }
  let revealTimer = 0
  let waitingIdle = false
  let cancelReveal: (() => void) | null = null
  let terrainLabel: TerrainLabelEntry | null = null
  let detailLabel: TerrainLabelEntry | null = null
  let terrainObstacles: RectLike[] = []

  const dockHost = (): HTMLElement | null => {
    const host = map.getContainer().closest('.map-host')
    return host instanceof HTMLElement ? host : null
  }

  /**
   * Cover the canvas: never flash the globe / starfield in the dock.
   * CSS hides any `.is-docked:not(.is-dock-ready)` host from the first paint;
   * we only add `is-dock-ready` once mercator framing is idle.
   */
  const setDockLoading = (on: boolean) => {
    const host = dockHost()
    if (!host) return
    host.classList.toggle('is-dock-loading', on)
    host.classList.toggle('is-dock-ready', !on)
    if (on) {
      host.setAttribute('aria-busy', 'true')
      host.setAttribute('data-dock-loading-label', t('immersive.mapDock.loading'))
    } else {
      host.removeAttribute('aria-busy')
      host.removeAttribute('data-dock-loading-label')
    }
  }

  /** Flat 2D only while docked: mercator, no terrain, no pitch. */
  const forceFlatMap = () => {
    map.stop()
    try {
      map.setTerrain(null)
    } catch {
      /* style mid-reload */
    }
    try {
      if (map.getProjection()?.type !== 'mercator') map.setProjection({ type: 'mercator' })
    } catch {
      /* older style spec */
    }
    map.setMaxPitch(0)
    if (map.getPitch() !== 0) map.setPitch(0)
  }

  // Cover immediately so the still-3D globe never flashes in the dock panel.
  // Do NOT flatten yet: enter() must snapshot projection/terrain first, or
  // leave() would restore mercator+no-terrain onto the orbit globe forever.
  setDockLoading(true)

  /**
   * Uncover once framing has painted. Do not wait for full tile `idle`:
   * satellite imagery often never goes idle before the old 2.8s cap, so the
   * spinner felt stuck. A short settle is enough to avoid the globe flash
   * (mercator + terrain already forced off under the cover).
   */
  const revealWhenIdle = (maxWaitMs = 700) => {
    if (destroyed || !active) return
    cancelReveal?.()
    waitingIdle = true
    let frames = 0
    const finish = () => {
      if (destroyed || !active || !waitingIdle) return
      waitingIdle = false
      cancelReveal?.()
      cancelReveal = null
      setDockLoading(false)
    }
    const onRender = () => {
      frames += 1
      // After jumpTo, let a couple of frames land under the cover then reveal.
      if (frames >= 2) finish()
    }
    map.on('idle', finish)
    map.on('render', onRender)
    if (revealTimer) window.clearTimeout(revealTimer)
    revealTimer = window.setTimeout(finish, maxWaitMs)
    cancelReveal = () => {
      if (revealTimer) {
        window.clearTimeout(revealTimer)
        revealTimer = 0
      }
      map.off('idle', finish)
      map.off('render', onRender)
    }
  }

  const takeSnapshot = (): MapStateSnapshot => {
    const handlers: Record<string, boolean> = {}
    for (const name of HANDLERS) handlers[name] = map[name].isEnabled()
    const paint: Array<[string, PaintProp, unknown]> = []
    for (const [layer, prop] of SNAPSHOT_PAINT) {
      if (map.getLayer(layer)) paint.push([layer, prop, map.getPaintProperty(layer, prop)])
    }
    const visibility: Array<[string, unknown]> = []
    for (const layer of SNAPSHOT_VISIBILITY) {
      if (map.getLayer(layer)) visibility.push([layer, map.getLayoutProperty(layer, 'visibility')])
    }
    return {
      center: map.getCenter(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      padding: { ...ZERO_PADDING, ...map.getPadding() },
      maxPitch: map.getMaxPitch(),
      maxZoom: map.getMaxZoom(),
      imagerySourceMaxZoom: map.getSource('imagery')?.maxzoom ?? 18,
      terrain: map.getTerrain(),
      projection: map.getProjection(),
      handlers,
      rotation: {
        touch: map.touchZoomRotate.isEnabled(),
        keyboard: map.keyboard.isEnabled(),
      },
      paint,
      visibility,
    }
  }

  const setPaint = (layer: string, prop: PaintProp, value: unknown) => {
    if (!map.getLayer(layer)) return
    try {
      map.setPaintProperty(layer, prop, value as PaintValue)
    } catch {
      // Unknown property on this layer type: skip.
    }
  }
  const setVisibility = (layer: string, value: unknown) => {
    if (!map.getLayer(layer)) return
    try {
      map.setLayoutProperty(layer, 'visibility', value as 'visible' | 'none' | undefined)
    } catch {
      // style mid-reload
    }
  }

  /** Globe source stays at z18. Raise it only while this dock is open. */
  const setImagerySourceMaxZoom = (zoom: number) => {
    const source = map.getSource('imagery')
    if (!source || source.maxzoom === zoom) return
    source.maxzoom = zoom
  }

  const applyInteractivity = () => {
    const interactive = layout !== 'mini'
    const set = (name: HandlerName, on: boolean) => {
      if (on) map[name].enable()
      else map[name].disable()
    }
    set('dragPan', interactive)
    set('scrollZoom', interactive)
    set('boxZoom', false)
    set('doubleClickZoom', interactive)
    set('touchZoomRotate', interactive)
    set('keyboard', interactive)
    set('dragRotate', false)
    set('touchPitch', false)
    if (interactive) {
      map.touchZoomRotate.disableRotation()
      map.keyboard.disableRotation()
    }
    // Interactive dock: default/grab for pan ? not crosshair (place is right-click).
    map.getCanvas().style.cursor = interactive ? '' : 'pointer'
  }

  const ensureOverlayLayers = () => {
    for (const id of DOCK_SOURCES) {
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY })
    }
    // Drop pre-02 outline layers if a hot reload left them behind.
    for (const id of [LYR_CONE_CASING, LYR_CONE_LINE]) {
      if (map.getLayer(id)) map.removeLayer(id)
    }
    const accent = resolveConeAccent()
    const add = (layer: LayerSpecification) => {
      if (!map.getLayer(layer.id)) map.addLayer(layer)
    }
    add({
      id: LYR_TERRAIN_CASING,
      type: 'line',
      source: SRC_TERRAIN,
      paint: { 'line-color': '#0b0d12', 'line-opacity': 0.55, 'line-width': 3.5 },
    })
    add({
      id: LYR_TERRAIN,
      type: 'line',
      source: SRC_TERRAIN,
      paint: {
        'line-color': ['case', ['has', 'target'], '#82dfb1', '#ffffff'],
        'line-opacity': 0.9,
        'line-width': 1.5,
        'line-dasharray': [3, 3],
      },
    })
    add({
      id: LYR_CONE_FILL,
      type: 'fill',
      source: SRC_CONE,
      paint: {
        'fill-color': accent,
        'fill-opacity': ['get', 'opacity'],
        // Antialias on translucent fills draws a light fringe that reads as a stroke.
        'fill-antialias': false,
      },
    })
    // Refresh paint if the fill layer already existed from an older style.
    try {
      map.setPaintProperty(LYR_CONE_FILL, 'fill-color', accent)
      map.setPaintProperty(LYR_CONE_FILL, 'fill-opacity', ['get', 'opacity'])
      map.setPaintProperty(LYR_CONE_FILL, 'fill-antialias', false)
    } catch {
      /* style mid-reload */
    }
    add({
      id: LYR_RAYS_CASING,
      type: 'line',
      source: SRC_RAYS,
      // Solid rays only: a casing under dashes reads as black gaps, not transparent.
      filter: ['!', ['get', 'dashed']],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': '#0b0d12',
        'line-width': 4.5,
        'line-opacity': ['*', 0.55, ['get', 'opacity']],
      },
    })
    add({
      id: LYR_RAYS,
      type: 'line',
      source: SRC_RAYS,
      filter: ['!', ['get', 'dashed']],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2.2,
        'line-opacity': ['get', 'opacity'],
      },
    })
    add({
      id: LYR_RAYS_DASHED,
      type: 'line',
      source: SRC_RAYS,
      filter: ['get', 'dashed'],
      layout: { 'line-cap': 'butt' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2.2,
        'line-opacity': ['get', 'opacity'],
        'line-dasharray': [2, 1.6],
      },
    })
    // Hot reload: older sessions had casing on every ray (black dash gaps).
    try {
      map.setFilter(LYR_RAYS_CASING, ['!', ['get', 'dashed']])
    } catch {
      /* style mid-reload */
    }
    add({
      id: LYR_TRIPOD_HALO,
      type: 'circle',
      source: SRC_TRIPOD,
      paint: {
        'circle-radius': 9,
        'circle-color': '#0b0d12',
        'circle-opacity': 0.55,
      },
    })
    add({
      id: LYR_TRIPOD,
      type: 'circle',
      source: SRC_TRIPOD,
      paint: {
        'circle-radius': 5.5,
        'circle-color': accent,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    })
  }

  const removeOverlayLayers = () => {
    for (const id of [...DOCK_LAYERS, LYR_CONE_CASING, LYR_CONE_LINE]) {
      if (map.getLayer(id)) map.removeLayer(id)
    }
    for (const id of DOCK_SOURCES) {
      if (map.getSource(id)) map.removeSource(id)
    }
  }

  const setSourceData = (id: string, data: GeoJSON) => {
    const src = map.getSource(id) as GeoJSONSource | undefined
    src?.setData(data)
  }

  /** Map area left visible by the chrome drawn over it (none over the mini). */
  const measurePadding = (): DockPadding => {
    if (layout === 'mini') {
      padding = { ...ZERO_PADDING }
    } else {
      padding = occlusionPadding(map.getContainer().getBoundingClientRect(), chromeRects())
    }
    publishFreeZone()
    return padding
  }
  const publishFreeZone = () => {
    const rect = map.getContainer().getBoundingClientRect()
    const style = document.documentElement.style
    style.setProperty(FREE_ZONE_VARS[0], `${Math.round(rect.top + padding.top)}px`)
    style.setProperty(FREE_ZONE_VARS[1], `${Math.round(rect.right - padding.right)}px`)
    style.setProperty(FREE_ZONE_VARS[2], `${Math.round(rect.bottom - padding.bottom)}px`)
    style.setProperty(FREE_ZONE_VARS[3], `${Math.round(rect.left + padding.left)}px`)
    // Host-relative insets for absolute children (legend, etc.).
    const host = dockHost()
    if (host instanceof HTMLElement) {
      host.style.setProperty('--map-dock-pad-top', `${Math.round(padding.top)}px`)
      host.style.setProperty('--map-dock-pad-right', `${Math.round(padding.right)}px`)
      host.style.setProperty('--map-dock-pad-bottom', `${Math.round(padding.bottom)}px`)
      host.style.setProperty('--map-dock-pad-left', `${Math.round(padding.left)}px`)
    }
  }
  const clearFreeZone = () => {
    for (const name of FREE_ZONE_VARS) document.documentElement.style.removeProperty(name)
    const host = dockHost()
    if (host instanceof HTMLElement) {
      host.style.removeProperty('--map-dock-pad-top')
      host.style.removeProperty('--map-dock-pad-right')
      host.style.removeProperty('--map-dock-pad-bottom')
      host.style.removeProperty('--map-dock-pad-left')
    }
  }

  // Seed free-zone from the docked host (0 chrome pad) so half-dock chrome
  // is not stuck on stale vars / 60px fallbacks from a previous session.
  {
    const host = dockHost()
    if (host instanceof HTMLElement) {
      const rect = host.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        padding = { ...ZERO_PADDING }
        publishFreeZone()
      }
    }
  }

  const rayRadiusPx = () => {
    const c = map.getContainer()
    const w = (c.clientWidth || 200) - padding.left - padding.right
    const h = (c.clientHeight || 200) - padding.top - padding.bottom
    const minSide = Math.max(120, Math.min(w, h))
    return Math.max(56, Math.min(240, minSide * (layout === 'mini' ? 0.34 : 0.3)))
  }

  const coneRadiusM = (lat: number) => rayRadiusPx() * metersPerPixel(lat, map.getZoom())

  const drawOverlays = (force = false) => {
    const view = overlayView()
    if (!active || !view) return
    const radius = coneRadiusM(view.lat)
    const spanDeg = view.cylindrical ? view.hfovDeg : groundViewSpanDeg(
      view.hfovDeg,
      view.stageVfovDeg,
      view.pitchDeg,
    )
    const coneKey = [
      view.lat.toFixed(6),
      view.lon.toFixed(6),
      view.yawDeg.toFixed(1),
      view.hfovDeg.toFixed(1),
      view.stageVfovDeg.toFixed(1),
      view.pitchDeg.toFixed(1),
      spanDeg.toFixed(1),
      radius.toFixed(0),
    ].join('|')
    if (force || coneKey !== lastConeKey) {
      lastConeKey = coneKey
      setSourceData(
        SRC_CONE,
        coneSoftGradientCollection(
          view.lat,
          view.lon,
          view.yawDeg,
          spanDeg,
          radius,
        ),
      )
    }
    const tripodKey = `${view.lat.toFixed(6)}|${view.lon.toFixed(6)}|${view.canMoveTripod}`
    if (force || tripodKey !== lastTripodKey) {
      lastTripodKey = tripodKey
      tripodHandle.sync(view)
      setSourceData(SRC_TRIPOD, {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [view.lon, view.lat] },
      })
    }
    const detail = view.targetDetail
    const terrainKey = [view.regionLat, view.regionLon, view.nearRadiusM, detail?.lat, detail?.lon, detail?.radiusM].join('|')
    if (force || terrainKey !== lastTerrainKey) {
      lastTerrainKey = terrainKey
      setSourceData(SRC_TERRAIN, {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: {}, geometry: circlePolygon(view.regionLat, view.regionLon, view.nearRadiusM) },
          ...(detail ? [{ type: 'Feature' as const, properties: { target: true },
            geometry: circlePolygon(detail.lat, detail.lon, detail.radiusM) }] : []),
        ],
      })
    }
    drawRays(force)
  }

  const labelZone = (): RectLike => {
    const c = map.getContainer()
    const inset = 4
    return {
      left: padding.left + inset,
      top: padding.top + inset,
      right: c.clientWidth - padding.right - inset,
      bottom: c.clientHeight - padding.bottom - inset,
    }
  }

  /** Point on the detailed-terrain circle nearest the visible map area. */
  type TerrainCircle = { lat: number; lon: number; radiusM: number }
  const terrainLabelPoint = (circle: TerrainCircle, zone: RectLike) => {
    const mid = map.unproject([(zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2])
    const toward = bearingDeg(circle.lat, circle.lon, mid.lat, mid.lng)
    const at = offsetLngLat(circle.lat, circle.lon, toward, circle.radiusM)
    const p = map.project(at)
    const inside =
      p.x >= zone.left && p.x <= zone.right && p.y >= zone.top && p.y <= zone.bottom
    return inside ? at : null
  }

  const measureTerrainObstacles = () => {
    const mapRect = map.getContainer().getBoundingClientRect()
    terrainObstacles = chromeRects()
      .filter(
        (r) =>
          r.right > mapRect.left &&
          r.left < mapRect.right &&
          r.bottom > mapRect.top &&
          r.top < mapRect.bottom &&
          !(r.width >= mapRect.width * 0.9 && r.height >= mapRect.height * 0.9),
      )
      .map((r) => ({
        left: r.left - mapRect.left - LABEL_GAP_PX,
        top: r.top - mapRect.top - LABEL_GAP_PX,
        right: r.right - mapRect.left + LABEL_GAP_PX,
        bottom: r.bottom - mapRect.top + LABEL_GAP_PX,
      }))
  }

  const clearTerrainLabel = () => {
    detailLabel?.marker.remove()
    detailLabel = null
    terrainLabel?.marker.remove()
    terrainLabel = null
  }

  const placeTerrainLabel = (label: TerrainLabelEntry, circle: TerrainCircle, zone: RectLike) => {
    const at = label !== detailLabel || circle.radiusM / metersPerPixel(circle.lat, map.getZoom()) >= 20
      ? terrainLabelPoint(circle, zone) : null
    const el = label.marker.getElement()
    if (label === detailLabel && at) {
      // When the map is centred on the summit, the bearing to its centre
      // is unstable. Prefer a fixed position above the ring while it fits.
      const top = offsetLngLat(circle.lat, circle.lon, 0, circle.radiusM)
      const p = map.project(top)
      if (p.y > Math.max(60, zone.top) + label.h + 16 && p.y < zone.bottom &&
          p.x > zone.left + label.w / 2 && p.x < zone.right - label.w / 2) {
        el.style.visibility = ''
        label.marker.setLngLat(top).setOffset([-label.w / 2, -label.h - 10])
        return
      }
    }
    el.style.visibility = at ? '' : 'hidden'
    if (!at) return
    label.marker.setLngLat(at)
    const p = map.project(at)
    const c = map.getContainer()
    const bounds = {
      left: 4,
      top: 4,
      right: c.clientWidth - 4,
      bottom: c.clientHeight - 4,
    }
    // Outward from the circle centre so the pill clears the dashed ring.
    const outward = bearingDeg(circle.lat, circle.lon, at[1], at[0])
    const [spot] = placeLabels(
      [
        {
          x: p.x,
          y: p.y,
          w: label.w,
          h: label.h,
          azimuthDeg: outward,
        },
      ],
      bounds,
      terrainObstacles,
    )
    if (!spot) return
    // Extra air past placeLabels' 6px gap ? was glued to the ring.
    const gapBoost = 8
    const rad = (outward * Math.PI) / 180
    const x = Math.max(bounds.left, Math.min(spot.x + Math.sin(rad) * gapBoost, bounds.right - label.w))
    const y = Math.max(bounds.top, Math.min(spot.y - Math.cos(rad) * gapBoost, bounds.bottom - label.h))
    label.marker.setOffset([
      Math.round(x - p.x),
      Math.round(y - p.y),
    ])
  }

  const layoutTerrainLabel = () => {
    const view = lastView
    if (!active || !view || !terrainLabel || layout === 'mini') return
    const zone = labelZone()
    placeTerrainLabel(terrainLabel, { lat: view.regionLat, lon: view.regionLon, radiusM: view.nearRadiusM }, zone)
    if (detailLabel && view.targetDetail) placeTerrainLabel(detailLabel, view.targetDetail, zone)
  }

  const makeLabel = (text: string, lngLat: LngLatLike) => {
    const el = terrainLabelElement(text)
    const marker = new Marker({ element: el, anchor: 'top-left' }).setLngLat(lngLat).addTo(map)
    return { marker, text, w: el.offsetWidth, h: el.offsetHeight }
  }

  const syncTerrainLabel = (text: string) => {
    if (!active || layout === 'mini' || !text) {
      clearTerrainLabel()
      return
    }
    const view = lastView
    if (!view) {
      clearTerrainLabel()
      return
    }
    measureTerrainObstacles()
    const lngLat = offsetLngLat(view.regionLat, view.regionLon, 0, view.nearRadiusM)
    if (!terrainLabel) {
      terrainLabel = makeLabel(text, lngLat)
    } else if (terrainLabel.text !== text) {
      const el = terrainLabel.marker.getElement()
      el.textContent = text
      terrainLabel.text = text
      terrainLabel.w = el.offsetWidth
      terrainLabel.h = el.offsetHeight
    }
    const d = view.targetDetail
    const detailText = d && `${text} · ${d.radiusM / 1000} km`
    if (detailLabel && detailLabel.text !== detailText) {
      detailLabel.marker.remove()
      detailLabel = null
    }
    if (d && detailText && !detailLabel) {
      detailLabel = makeLabel(detailText, [d.lon, d.lat])
      detailLabel.marker.getElement().classList.add('map-dock-terrain-label--target')
    }
    layoutTerrainLabel()
  }

  let targetMarker: Marker | null = null
  let targetKey = ''
  const clearTarget = () => {
    targetMarker?.remove()
    targetMarker = null
    targetKey = ''
  }

  const drawTarget = (view: ImmersiveViewSnapshot | null, target: DockSkyOverlay['target']) => {
    if (!view || !target) return clearTarget()
    const length = Math.round(rayRadiusPx() * (layout === 'mini' ? 0.85 : 1.15))
    const key = [view.lon, view.lat, length, target.name, target.azimuthDeg, target.altitudeDeg < 0, !!dragPoint].join('|')
    if (key === targetKey) return
    targetKey = key
    if (!targetMarker) {
      const el = document.createElement('div')
      el.className = 'map-dock-marker map-dock-target'
      el.append(document.createElement('span'))
      targetMarker = new Marker({ element: el, anchor: 'bottom' })
        .setLngLat([view.lon, view.lat])
        .addTo(map)
    } else {
      targetMarker.setLngLat([view.lon, view.lat])
    }
    const el = targetMarker.getElement()
    el.style.height = length + 'px'
    el.style.setProperty('--azimuth', target.azimuthDeg + 'deg')
    el.classList.toggle('is-below', target.altitudeDeg < 0)
    el.classList.toggle('is-aligning', !!dragPoint)
    el.querySelector('span')!.dataset.name = target.name
    el.setAttribute('aria-label', target.name + ' ' + target.azimuthDeg.toFixed(1) + '°')
  }

  let lastRaysKey = ''
  const drawRays = (force = false) => {
    if (!active) return
    const view = overlayView()
    const directions = dragSky ?? sky
    drawTarget(view, directions?.target)
    drawLandmark()
    if (!view || !sky || !directions || (layout === 'mini' && !dragPoint)) {
      if (lastRaysKey !== '') setSourceData(SRC_RAYS, EMPTY)
      lastRaysKey = ''
      clearTerrainLabel()
      return
    }
    const radius = coneRadiusM(view.lat)
    const key = [
      view.lat.toFixed(6),
      view.lon.toFixed(6),
      radius.toFixed(0),
      view.regionLat,
      view.regionLon,
      view.nearRadiusM,
      view.targetDetail?.lat,
      view.targetDetail?.lon,
      view.targetDetail?.radiusM,
      !!dragPoint,
      directions.rays.map((r) => r.id).join(','),
      sky.terrainLabel,
    ].join('|')
    if (!force && key === lastRaysKey) {
      layoutTerrainLabel()
      return
    }
    lastRaysKey = key
    const features: Feature<LineString>[] = []
    // A peak may be well beyond the normal ray length. Extend the guides
    // in screen space on this north-up Mercator map while aligning.
    const origin = map.project([view.lon, view.lat])
    const reach = Math.hypot(map.getContainer().clientWidth, map.getContainer().clientHeight)
    for (const ray of directions.rays) {
      const angle = ray.azimuthDeg * Math.PI / 180
      const tip = dragPoint
        ? map.unproject([origin.x + Math.sin(angle) * reach, origin.y - Math.cos(angle) * reach]).toArray()
        : offsetLngLat(view.lat, view.lon, ray.azimuthDeg, radius * RAY_REACH[ray.reach])
      features.push({
        type: 'Feature',
        properties: {
          color: ray.color,
          dashed: ray.dashed === true,
          opacity: ray.faded ? 0.5 : 0.95,
        },
        geometry: { type: 'LineString', coordinates: [[view.lon, view.lat], tip] },
      })
    }
    setSourceData(SRC_RAYS, { type: 'FeatureCollection', features })
    syncTerrainLabel(sky.terrainLabel)
  }

  /**
   * Keep the tripod inside the central part of the map area the chrome leaves
   * visible; the mini stays centered.
   */
  const follow = (view: ImmersiveViewSnapshot, moved: boolean) => {
    if (!moved || coneDrag || dragPoint) return
    const c = map.getContainer()
    const w = c.clientWidth
    const h = c.clientHeight
    if (w < 8 || h < 8) return
    if (layout === 'mini') {
      map.jumpTo({ center: [view.lon, view.lat], padding: ZERO_PADDING })
      return
    }
    const pad = measurePadding()
    const freeW = w - pad.left - pad.right
    const freeH = h - pad.top - pad.bottom
    const p = map.project([view.lon, view.lat])
    const mx = freeW * FOLLOW_MARGIN
    const my = freeH * FOLLOW_MARGIN
    const inside =
      p.x >= pad.left + mx &&
      p.x <= w - pad.right - mx &&
      p.y >= pad.top + my &&
      p.y <= h - pad.bottom - my
    if (inside) return
    map.easeTo({ center: [view.lon, view.lat], padding: pad, duration: 450, essential: true })
  }

  const onView = (view: ImmersiveViewSnapshot | null) => {
    if (!view) return
    const prev = lastView
    lastView = view
    const moved =
      !prev ||
      Math.abs(prev.lat - view.lat) > 1e-7 ||
      Math.abs(prev.lon - view.lon) > 1e-7
    drawOverlays()
    if (active) follow(view, moved)
  }

  const centerOnTripod = (zoom: number, animate = false) => {
    const view = lastView
    if (!view) return
    const camera = {
      center: [view.lon, view.lat] as [number, number],
      zoom,
      pitch: 0,
      bearing: 0,
      padding: measurePadding(),
    }
    if (animate) map.easeTo({ ...camera, duration: 450, essential: true })
    else map.jumpTo(camera)
  }

  const recenterOnTripod = () => {
    if (!active || destroyed) return
    centerOnTripod(layout === 'mini' ? ZOOM_MINI : ZOOM_LARGE, true)
  }

  const enter = () => {
    if (active || destroyed) return
    setDockLoading(true)
    // Snapshot while still in orbit-globe state (3D terrain / globe projection).
    snapshot = takeSnapshot()
    active = true
    map.setMaxZoom(DOCK_MAX_ZOOM)
    setImagerySourceMaxZoom(DOCK_MAX_ZOOM)
    map.stop()
    // MapLibre drops its first ResizeObserver callback: a container docked
    // right after the map was created keeps the full-screen transform.
    map.resize()
    forceFlatMap()
    const view = lastView ?? getImmersiveView()
    if (view) lastView = view
    const center: LngLatLike = view ? [view.lon, view.lat] : map.getCenter()
    map.jumpTo({
      center,
      zoom: layout === 'mini' ? ZOOM_MINI : ZOOM_LARGE,
      pitch: 0,
      bearing: 0,
      padding: measurePadding(),
    })
    applyInteractivity()
    // Readable relief from above: neutral day hillshade, no night dim veil.
    setVisibility('hillshade', 'visible')
    setPaint('hillshade', 'hillshade-exaggeration', 0.35)
    setPaint('hillshade', 'hillshade-illumination-direction', 315)
    setPaint('hillshade', 'hillshade-illumination-anchor', 'viewport')
    setPaint('hillshade', 'hillshade-highlight-color', '#ffffff')
    setPaint('hillshade', 'hillshade-shadow-color', '#1b1e26')
    setPaint('imagery', 'raster-brightness-min', 0)
    setPaint('imagery', 'raster-brightness-max', 1)
    setPaint('imagery', 'raster-saturation', 0)
    setPaint('imagery', 'raster-hue-rotate', 0)
    setPaint('imagery', 'raster-opacity', 1)
    setPaint(IMAGERY_BASE_LAYER_ID, 'raster-brightness-min', 0)
    setPaint(IMAGERY_BASE_LAYER_ID, 'raster-brightness-max', 1)
    setPaint(IMAGERY_BASE_LAYER_ID, 'raster-saturation', 0)
    setPaint(IMAGERY_BASE_LAYER_ID, 'raster-hue-rotate', 0)
    setPaint(IMAGERY_BASE_LAYER_ID, 'raster-opacity', 1)
    setVisibility(NIGHT_SHADE_LAYER_ID, 'none')
    setVisibility(GLOBE_MILKY_WAY_LAYER_ID, 'none')
    setVisibility(LIGHT_POLLUTION_LAYER_ID, 'none')
    ensureOverlayLayers()
    drawOverlays(true)
    setForegroundMap(map)
    revealWhenIdle()
  }

  const leave = () => {
    const host = dockHost()
    if (!active && !host?.classList.contains('is-dock-loading') && !host?.classList.contains('is-dock-ready')) {
      return
    }
    active = false
    setForegroundMap(null)
    waitingIdle = false
    cancelReveal?.()
    cancelReveal = null
    // Stay covered while restoring globe (host may still be `.is-docked`).
    setDockLoading(true)
    clearTerrainLabel()
    clearTarget()
    lastRaysKey = ''
    removeOverlayLayers()
    clearFreeZone()
    const snap = snapshot
    snapshot = null
    if (snap) {
      map.resize()
      for (const [layer, prop, value] of snap.paint) setPaint(layer, prop, value)
      for (const [layer, value] of snap.visibility) setVisibility(layer, value)
      // Old builds snapshotted AFTER forceFlatMap (mercator + no terrain +
      // maxPitch 0). Treat that as "restore orbit globe", not as user intent.
      const snapWasDockFlat =
        snap.maxPitch === 0 &&
        snap.terrain == null &&
        (snap.projection == null || snap.projection.type === 'mercator')
      const maxPitch = snapWasDockFlat ? 85 : snap.maxPitch
      const projection =
        snapWasDockFlat || snap.projection == null
          ? { type: 'globe' as const }
          : snap.projection
      const terrain = snapWasDockFlat
        ? { source: 'terrain', exaggeration: TERRAIN_EXAGGERATION }
        : snap.terrain
      map.setMaxPitch(maxPitch)
      try {
        map.setProjection(projection)
      } catch {
        // keep current projection
      }
      try {
        map.setTerrain(terrain)
      } catch {
        map.setTerrain(null)
      }
      map.jumpTo({
        center: snap.center,
        zoom: snap.zoom,
        pitch: snapWasDockFlat ? 0 : snap.pitch,
        bearing: snap.bearing,
        padding: snap.padding,
      })
      // After jumpTo so a dock framed at the close zoom is not clamped on the way out.
      map.setMaxZoom(snap.maxZoom)
      setImagerySourceMaxZoom(snap.imagerySourceMaxZoom)
      for (const name of HANDLERS) {
        if (snap.handlers[name]) map[name].enable()
        else map[name].disable()
      }
      if (snap.rotation.touch) map.touchZoomRotate.enableRotation()
      if (snap.rotation.keyboard) map.keyboard.enableRotation()
    }
    map.getCanvas().style.cursor = ''
    // Drop cover flags: undocked host ignores them; next dock starts covered.
    if (host) {
      host.classList.remove('is-dock-loading', 'is-dock-ready')
      host.removeAttribute('aria-busy')
      host.removeAttribute('data-dock-loading-label')
    }
  }

  /** Style reloads must not bring the globe / 3D terrain back while docked. */
  const onStyleData = () => {
    if (destroyed || !active) return
    forceFlatMap()
    applyInteractivity()
    setImagerySourceMaxZoom(DOCK_MAX_ZOOM)
    setVisibility(NIGHT_SHADE_LAYER_ID, 'none')
    setVisibility(GLOBE_MILKY_WAY_LAYER_ID, 'none')
  }

  // -- Cone drag (large / half) ---------------------------------------------
  const flushYaw = () => {
    yawRaf = 0
    if (pendingYaw == null) return
    const yaw = pendingYaw
    pendingYaw = null
    getImmersiveCommands()?.setYaw(yaw)
  }
  const aimAt = (point: { x: number; y: number }) => {
    const view = lastView
    if (!view) return
    const ll = map.unproject([point.x, point.y])
    const tripod = map.project([view.lon, view.lat])
    if (Math.hypot(point.x - tripod.x, point.y - tripod.y) < 6) return
    pendingYaw = bearingDeg(view.lat, view.lon, ll.lat, ll.lng)
    if (!yawRaf) yawRaf = window.requestAnimationFrame(flushYaw)
  }
  const hitsCone = (point: { x: number; y: number }) => {
    if (!map.getLayer(LYR_CONE_FILL)) return false
    const pad = 6
    const features = map.queryRenderedFeatures(
      [
        [point.x - pad, point.y - pad],
        [point.x + pad, point.y + pad],
      ],
      { layers: [LYR_CONE_FILL, LYR_TRIPOD] },
    )
    return features.length > 0
  }
  const containerPoint = (clientX: number, clientY: number) => {
    const rect = map.getCanvasContainer().getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }
  const onWindowPointerMove = (event: PointerEvent) => {
    if (!coneDrag) return
    aimAt(containerPoint(event.clientX, event.clientY))
  }
  const endConeDrag = () => {
    if (!coneDrag) return
    coneDrag = null
    suppressClickUntil = performance.now() + 250
    window.removeEventListener('pointermove', onWindowPointerMove)
    window.removeEventListener('pointerup', endConeDrag)
    window.removeEventListener('pointercancel', endConeDrag)
    map.getCanvas().style.cursor = layout === 'mini' ? 'pointer' : ''
  }
  let longPressTimer = 0
  let pendingConeTouch = false
  let longPressStart: { x: number; y: number } | null = null
  const clearLongPress = () => {
    pendingConeTouch = false
    if (longPressTimer) {
      window.clearTimeout(longPressTimer)
      longPressTimer = 0
    }
    longPressStart = null
  }
  const beginConeDrag = (kind: 'mouse' | 'touch', point: { x: number; y: number }) => {
    clearLongPress()
    coneDrag = { pointerId: kind }
    map.getCanvas().style.cursor = 'grabbing'
    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', endConeDrag)
    window.addEventListener('pointercancel', endConeDrag)
    aimAt(point)
  }
  const onMouseDown = (event: MapMouseEvent) => {
    if (pin.contains(event.originalEvent.target as Node)) return
    if (!active || layout === 'mini') return
    if (event.originalEvent.button !== 0) return
    if (!hitsCone(event.point)) return
    // Prevent MapLibre's drag-pan for this gesture.
    event.preventDefault()
    beginConeDrag('mouse', event.point)
  }
  const onTouchStart = (event: MapTouchEvent) => {
    if (pin.contains(event.originalEvent.target as Node)) return
    if (!active || layout === 'mini') return
    if (event.points.length !== 1) {
      clearLongPress()
      return
    }
    if (!hitsCone(event.point)) return
    event.preventDefault()
    // Let a stationary long press inside the cone choose a landmark too.
    pendingConeTouch = true
  }
  const onMouseMove = (event: MapMouseEvent) => {
    if (!active || layout === 'mini' || coneDrag) return
    map.getCanvas().style.cursor = hitsCone(event.point) ? 'grab' : ''
  }

  const onClick = () => {
    if (!active) return
    if (performance.now() < suppressClickUntil) return
    // A plain click still expands the mini.
    if (layout === 'mini') {
      opts.onExpandRequest()
    }
  }

  const mapMenu = (x: number, y: number, location: LngLat) => {
    if (!active || !lastView || performance.now() < suppressClickUntil) return
    const { lat, lng } = location.wrap()
    openLandscapeMenu({
      x, y, point: { lat, lon: lng },
      moveTripod: () => {
        const view = lastView
        if (active && view) opts.onPlaceRequest(lat, lng, distanceM(view.regionLat, view.regionLon, lat, lng))
      },
    })
  }

  const onContextMenu = (event: MapMouseEvent) => {
    event.preventDefault()
    mapMenu(event.originalEvent.clientX, event.originalEvent.clientY, event.lngLat)
  }

  // Touch has no right-click: long-press (mini + large/half) to place.
  const LONG_PRESS_MS = 480
  const LONG_PRESS_MOVE_PX = 10
  const onCanvasPointerDown = (event: PointerEvent) => {
    if (!active) return
    if (event.pointerType === 'mouse') return
    if (event.isPrimary === false) return
    clearLongPress()
    longPressStart = { x: event.clientX, y: event.clientY }
    const start = longPressStart
    longPressTimer = window.setTimeout(() => {
      longPressTimer = 0
      if (!longPressStart || longPressStart !== start) return
      const point = containerPoint(start.x, start.y)
      const ll = map.unproject([point.x, point.y])
      const view = lastView
      if (!view) return
      const tripod = map.project([view.lon, view.lat])
      if (Math.hypot(point.x - tripod.x, point.y - tripod.y) < 10) return
      mapMenu(start.x, start.y, ll)
      suppressClickUntil = performance.now() + 900
      clearLongPress()
    }, LONG_PRESS_MS)
  }
  const onCanvasPointerMove = (event: PointerEvent) => {
    if (!longPressStart) return
    if (
      Math.hypot(event.clientX - longPressStart.x, event.clientY - longPressStart.y) >
      LONG_PRESS_MOVE_PX
    ) {
      if (pendingConeTouch) {
        beginConeDrag('touch', containerPoint(event.clientX, event.clientY))
        return
      }
      clearLongPress()
    }
  }
  const onCanvasPointerUp = (event: PointerEvent) => {
    if (pendingConeTouch && event.type === 'pointerup') {
      aimAt(containerPoint(event.clientX, event.clientY))
    }
    clearLongPress()
  }

  const onZoomEnd = () => drawOverlays()
  const onResize = () => {
    if (active && lastView) follow(lastView, true)
    drawOverlays()
    if (terrainLabel) {
      measureTerrainObstacles()
      layoutTerrainLabel()
    }
  }
  const onMove = () => {
    layoutTerrainLabel()
    drawLandmark()
  }

  /**
   * Mini sits over the 3D: capture wheel on the host so it cannot reach the
   * immersive FOV zoom. Zoom the docked map instead (scrollZoom stays off in
   * mini so MapLibre does not fight this handler).
   */
  const onWheel = (event: WheelEvent) => {
    if (destroyed || !active || layout !== 'mini') return
    event.preventDefault()
    event.stopImmediatePropagation()
    const line =
      event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 800 : event.deltaY
    const next = Math.min(
      ZOOM_MINI_MAX,
      Math.max(ZOOM_MINI_MIN, map.getZoom() - line * 0.01),
    )
    if (Math.abs(next - map.getZoom()) < 1e-4) return
    map.jumpTo({ zoom: next })
  }

  const wheelHost = dockHost()
  const wheelOpts: AddEventListenerOptions = { passive: false, capture: true }

  const canvas = map.getCanvas()
  map.on('mousedown', onMouseDown)
  map.on('touchstart', onTouchStart)
  map.on('mousemove', onMouseMove)
  map.on('click', onClick)
  map.on('contextmenu', onContextMenu)
  map.on('zoomend', onZoomEnd)
  map.on('resize', onResize)
  map.on('move', onMove)
  map.on('styledata', onStyleData)
  canvas.addEventListener('pointerdown', onCanvasPointerDown)
  canvas.addEventListener('pointermove', onCanvasPointerMove)
  canvas.addEventListener('pointerup', onCanvasPointerUp)
  canvas.addEventListener('pointercancel', onCanvasPointerUp)
  canvas.addEventListener('pointerleave', onCanvasPointerUp)
  wheelHost?.addEventListener('wheel', onWheel, wheelOpts)

  lastView = getImmersiveView()
  const unsubscribe = subscribeImmersiveView(onView)
  const cancelReady = whenStyleReady(map, enter)
  dockRecenterHandler = recenterOnTripod

  return {
    recenterOnTripod,
    setLayout: (next) => {
      if (next === layout) return
      tripodHandle.cancel()
      const from = layout
      layout = next
      if (!active) return
      setDockLoading(true)
      forceFlatMap()
      map.resize()
      applyInteractivity()
      if (next === 'mini') centerOnTripod(ZOOM_MINI)
      else if (from === 'mini') centerOnTripod(ZOOM_LARGE)
      drawOverlays(true)
      // Layout morph: map already docked; uncover faster than first enter.
      revealWhenIdle(450)
      // Keep MapLibre's transform in sync while the host box morphs.
      const host = map.getContainer().parentElement
      const reduced =
        typeof matchMedia === 'function' &&
        matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!reduced && (from === 'mini' || next === 'mini')) {
        const started = performance.now()
        const tick = () => {
          if (destroyed || !active) return
          map.resize()
          if (performance.now() - started < 360) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        host?.addEventListener(
          'transitionend',
          () => {
            if (!destroyed && active) map.resize()
          },
          { once: true },
        )
      }
    },
    setSkyOverlay: (next) => {
      const raysChanged = sky?.rays !== next?.rays || sky?.terrainLabel !== next?.terrainLabel
      sky = next
      refreshDragSky()
      drawRays(raysChanged)
    },
    destroy: () => {
      destroyed = true
      if (dockRecenterHandler === recenterOnTripod) dockRecenterHandler = null
      waitingIdle = false
      cancelReveal?.()
      cancelReveal = null
      cancelReady()
      unsubscribe()
      tripodHandle.remove()
      stopLandmark()
      landmark.remove()
      endConeDrag()
      if (yawRaf) window.cancelAnimationFrame(yawRaf)
      clearLongPress()
      map.off('mousedown', onMouseDown)
      map.off('touchstart', onTouchStart)
      map.off('mousemove', onMouseMove)
      map.off('click', onClick)
      map.off('contextmenu', onContextMenu)
      map.off('zoomend', onZoomEnd)
      map.off('resize', onResize)
      map.off('move', onMove)
      map.off('styledata', onStyleData)
      clearTerrainLabel()
      clearTarget()
      canvas.removeEventListener('pointerdown', onCanvasPointerDown)
      canvas.removeEventListener('pointermove', onCanvasPointerMove)
      canvas.removeEventListener('pointerup', onCanvasPointerUp)
      canvas.removeEventListener('pointercancel', onCanvasPointerUp)
      canvas.removeEventListener('pointerleave', onCanvasPointerUp)
      wheelHost?.removeEventListener('wheel', onWheel, wheelOpts)
      leave()
    },
  }
}
