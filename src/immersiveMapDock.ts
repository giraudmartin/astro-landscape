/**
 * Turns the app's single MapLibre map into a flat, north-up 2D map while it
 * is docked in the immersive view, and restores the exact previous state on
 * release. Draws the tripod, view cone and detailed-terrain limit from the
 * immersive bridge; never touches the Three.js render loop.
 */

import { Marker } from 'maplibre-gl'
import type {
  GeoJSONSource,
  LayerSpecification,
  LngLat,
  LngLatLike,
  Map,
  MapMouseEvent,
  MapTouchEvent,
} from 'maplibre-gl'
import type { Feature, FeatureCollection, GeoJSON, LineString, Polygon } from 'geojson'
import {
  getImmersiveCommands,
  getImmersiveView,
  subscribeImmersiveView,
  type ImmersiveViewSnapshot,
} from './immersiveViewBridge'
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
  label: readonly string[]
}

export type DockSkyOverlay = {
  rays: readonly DockRaySpec[]
  /** Caption on the detailed-terrain circle. */
  terrainLabel: string
}

export type ImmersiveMapDockOptions = {
  onExpandRequest: () => void
  /** Click / tap on the interactive map: App decides (confirm when far). */
  onPlaceRequest: (lat: number, lon: number, distanceFromRegionM: number) => void
}

export type ImmersiveMapDockHandle = {
  setLayout: (layout: MapDockLayout) => void
  /** Rise / set and live body directions (large / half only). */
  setSkyOverlay: (overlay: DockSkyOverlay | null) => void
  destroy: () => void
}

const SRC_TERRAIN = 'astro-dock-terrain-limit'
const SRC_CONE = 'astro-dock-cone'
const SRC_TRIPOD = 'astro-dock-tripod'
const SRC_RAYS = 'astro-dock-rays'
const LYR_TERRAIN_CASING = 'astro-dock-terrain-limit-casing'
const LYR_TERRAIN = 'astro-dock-terrain-limit'
const LYR_CONE_FILL = 'astro-dock-cone-fill'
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
  LYR_CONE_CASING,
  LYR_CONE_LINE,
  LYR_RAYS_CASING,
  LYR_RAYS,
  LYR_RAYS_DASHED,
  LYR_TRIPOD_HALO,
  LYR_TRIPOD,
]
const DOCK_SOURCES = [SRC_TERRAIN, SRC_CONE, SRC_TRIPOD, SRC_RAYS]

/** Ray length as a multiple of the cone radius. */
const RAY_REACH = { event: 1.55, live: 1.2 } as const

const ZOOM_LARGE = 14.5
const ZOOM_MINI = 13.6
/** Tripod outside this inner box (fraction of each side) ? gentle recenter. */
const FOLLOW_MARGIN = 0.22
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
const EARTH_CIRCUMFERENCE_M = 40_075_016.686
const M_PER_DEG_LAT = 111_320

type PaintProp = Parameters<Map['setPaintProperty']>[1]
type PaintValue = Parameters<Map['setPaintProperty']>[2]

const SNAPSHOT_PAINT: Array<[layer: string, prop: PaintProp]> = [
  ['imagery', 'raster-brightness-min'],
  ['imagery', 'raster-brightness-max'],
  ['imagery', 'raster-saturation'],
  ['imagery', 'raster-hue-rotate'],
  ['imagery', 'raster-opacity'],
  ['imagery', 'raster-contrast'],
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
  terrain: ReturnType<Map['getTerrain']>
  projection: ReturnType<Map['getProjection']>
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
  return (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom)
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

/** View sector polygon; a full disc once the field reaches 360°. */
export function conePolygon(
  lat: number,
  lon: number,
  yawDeg: number,
  hfovDeg: number,
  radiusM: number,
): Polygon {
  const full = hfovDeg >= 359.5
  const span = full ? 360 : Math.max(1, hfovDeg)
  const steps = Math.max(8, Math.ceil(span / 4))
  const start = yawDeg - span / 2
  const ring: Array<[number, number]> = []
  if (!full) ring.push([lon, lat])
  for (let i = 0; i <= steps; i += 1) {
    ring.push(offsetLngLat(lat, lon, start + (span * i) / steps, radiusM))
  }
  ring.push(ring[0]!)
  return { type: 'Polygon', coordinates: [ring] }
}

function circlePolygon(lat: number, lon: number, radiusM: number): Polygon {
  const ring: Array<[number, number]> = []
  for (let i = 0; i <= 96; i += 1) ring.push(offsetLngLat(lat, lon, (i * 360) / 96, radiusM))
  return { type: 'Polygon', coordinates: [ring] }
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

type LabelItem = {
  id: string
  lngLat: [number, number]
  /** Ray direction; null centers the label above its point. */
  azimuthDeg: number | null
  lines: readonly string[]
  color: string
  faded: boolean
}

type LabelEntry = { marker: Marker; item: LabelItem; text: string; w: number; h: number }

const TERRAIN_LABEL_ID = 'terrain-limit'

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

/**
 * Top-left corner of each label: past its ray tip (north-up map, so away from
 * the tripod), kept inside `bounds`, off the `obstacles` (chrome) and off
 * earlier labels: at each vertical stacking step, the far side of the tip
 * first, then the near side.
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

function fillLabel(el: HTMLElement, item: LabelItem): void {
  el.replaceChildren()
  el.style.setProperty('--ray-color', item.color)
  el.classList.toggle('is-faded', item.faded)
  item.lines.forEach((line, i) => {
    const span = document.createElement('span')
    span.className = i === 0 ? 'map-dock-ray-label__title' : 'map-dock-ray-label__line'
    span.textContent = line
    el.appendChild(span)
  })
}

function labelElement(item: LabelItem): HTMLElement {
  const el = document.createElement('div')
  el.className = 'map-dock-marker map-dock-ray-label'
  el.setAttribute('aria-hidden', 'true')
  fillLabel(el, item)
  return el
}

function whenStyleReady(map: Map, fn: () => void): () => void {
  if (map.isStyleLoaded()) {
    fn()
    return () => {}
  }
  let done = false
  const run = () => {
    if (done || !map.isStyleLoaded()) return
    done = true
    map.off('idle', run)
    map.off('styledata', run)
    fn()
  }
  map.on('idle', run)
  map.on('styledata', run)
  return () => {
    done = true
    map.off('idle', run)
    map.off('styledata', run)
  }
}

export function attachImmersiveMapDock(
  map: Map,
  initialLayout: MapDockLayout,
  opts: ImmersiveMapDockOptions,
): ImmersiveMapDockHandle {
  let layout = initialLayout
  let snapshot: MapStateSnapshot | null = null
  let active = false
  let destroyed = false
  let lastView: ImmersiveViewSnapshot | null = null
  let sky: DockSkyOverlay | null = null
  const labels = new globalThis.Map<string, LabelEntry>()
  let coneDrag: { pointerId: number | 'mouse' | 'touch' } | null = null
  let suppressClickUntil = 0
  let yawRaf = 0
  let pendingYaw: number | null = null
  let lastConeKey = ''
  let lastTripodKey = ''
  let lastTerrainKey = ''
  let padding: DockPadding = { ...ZERO_PADDING }
  /** Chrome rects over the map, in map-container pixels. */
  let obstacles: RectLike[] = []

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
    map.getCanvas().style.cursor = interactive ? 'crosshair' : 'pointer'
  }

  const ensureOverlayLayers = () => {
    for (const id of DOCK_SOURCES) {
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY })
    }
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
        'line-color': '#ffffff',
        'line-opacity': 0.9,
        'line-width': 1.5,
        'line-dasharray': [3, 3],
      },
    })
    add({
      id: LYR_CONE_FILL,
      type: 'fill',
      source: SRC_CONE,
      paint: { 'fill-color': '#7ddea8', 'fill-opacity': 0.28 },
    })
    add({
      id: LYR_CONE_CASING,
      type: 'line',
      source: SRC_CONE,
      paint: { 'line-color': '#0b0d12', 'line-width': 4, 'line-opacity': 0.6 },
    })
    add({
      id: LYR_CONE_LINE,
      type: 'line',
      source: SRC_CONE,
      paint: { 'line-color': '#b8f1cf', 'line-width': 1.6, 'line-opacity': 0.95 },
    })
    add({
      id: LYR_RAYS_CASING,
      type: 'line',
      source: SRC_RAYS,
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
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2.2,
        'line-opacity': ['get', 'opacity'],
        'line-dasharray': [2, 1.6],
      },
    })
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
        'circle-color': '#7ddea8',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    })
  }

  const removeOverlayLayers = () => {
    for (const id of DOCK_LAYERS) {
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
  }
  const clearFreeZone = () => {
    for (const name of FREE_ZONE_VARS) document.documentElement.style.removeProperty(name)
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
    const view = lastView
    if (!active || !view) return
    const radius = coneRadiusM(view.lat)
    const coneKey = [
      view.lat.toFixed(6),
      view.lon.toFixed(6),
      view.yawDeg.toFixed(1),
      view.hfovDeg.toFixed(1),
      radius.toFixed(0),
    ].join('|')
    if (force || coneKey !== lastConeKey) {
      lastConeKey = coneKey
      setSourceData(SRC_CONE, {
        type: 'Feature',
        properties: {},
        geometry: conePolygon(view.lat, view.lon, view.yawDeg, view.hfovDeg, radius),
      })
    }
    const tripodKey = `${view.lat.toFixed(6)}|${view.lon.toFixed(6)}`
    if (force || tripodKey !== lastTripodKey) {
      lastTripodKey = tripodKey
      setSourceData(SRC_TRIPOD, {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [view.lon, view.lat] },
      })
    }
    const terrainKey = `${view.regionLat}|${view.regionLon}|${view.nearRadiusM}`
    if (force || terrainKey !== lastTerrainKey) {
      lastTerrainKey = terrainKey
      setSourceData(SRC_TERRAIN, {
        type: 'Feature',
        properties: {},
        geometry: circlePolygon(view.regionLat, view.regionLon, view.nearRadiusM),
      })
    }
    drawRays(force)
  }

  /** Map-container rect the chrome leaves visible, inset for labels. */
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

  /** Point of the detailed-terrain circle nearest the visible area, if visible. */
  const terrainLabelPoint = (view: ImmersiveViewSnapshot, zone: RectLike) => {
    const mid = map.unproject([(zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2])
    const toward = bearingDeg(view.regionLat, view.regionLon, mid.lat, mid.lng)
    const at = offsetLngLat(view.regionLat, view.regionLon, toward, view.nearRadiusM)
    const p = map.project(at)
    const inside = p.x >= zone.left && p.x <= zone.right && p.y >= zone.top && p.y <= zone.bottom
    return inside ? at : null
  }

  const measureObstacles = () => {
    const mapRect = map.getContainer().getBoundingClientRect()
    obstacles = chromeRects()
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

  const layoutLabels = () => {
    const view = lastView
    if (!active || !view || labels.size === 0) return
    const zone = labelZone()
    const entries = [...labels.values()]
    const boxes: LabelBox[] = []
    const shown: LabelEntry[] = []
    for (const entry of entries) {
      if (entry.item.id === TERRAIN_LABEL_ID) {
        const at = terrainLabelPoint(view, zone)
        entry.marker.getElement().style.visibility = at ? '' : 'hidden'
        if (!at) continue
        entry.item = { ...entry.item, lngLat: at }
        entry.marker.setLngLat(at)
      }
      const p = map.project(entry.item.lngLat)
      boxes.push({ x: p.x, y: p.y, w: entry.w, h: entry.h, azimuthDeg: entry.item.azimuthDeg })
      shown.push(entry)
    }
    const c = map.getContainer()
    const bounds = { left: 4, top: 4, right: c.clientWidth - 4, bottom: c.clientHeight - 4 }
    const spots = placeLabels(boxes, bounds, obstacles)
    shown.forEach((entry, i) => {
      const b = boxes[i]!
      const s = spots[i]!
      entry.marker.setOffset([Math.round(s.x - b.x), Math.round(s.y - b.y)])
    })
  }

  const measure = (entry: LabelEntry) => {
    const el = entry.marker.getElement()
    entry.w = el.offsetWidth
    entry.h = el.offsetHeight
  }

  const syncLabels = (items: readonly LabelItem[]) => {
    const keep = new Set<string>()
    for (const item of items) {
      keep.add(item.id)
      const text = item.lines.join('\n')
      const entry = labels.get(item.id)
      if (!entry) {
        const marker = new Marker({ element: labelElement(item), anchor: 'top-left' })
          .setLngLat(item.lngLat)
          .addTo(map)
        const created: LabelEntry = { marker, item, text, w: 0, h: 0 }
        measure(created)
        labels.set(item.id, created)
        continue
      }
      const restyle = entry.text !== text || entry.item.faded !== item.faded
      entry.item = item
      entry.marker.setLngLat(item.lngLat)
      if (restyle) {
        fillLabel(entry.marker.getElement(), item)
        entry.text = text
        measure(entry)
      }
    }
    for (const [id, entry] of labels) {
      if (keep.has(id)) continue
      entry.marker.remove()
      labels.delete(id)
    }
    layoutLabels()
  }

  let lastRaysKey = ''
  const drawRays = (force = false) => {
    if (!active) return
    const view = lastView
    if (!view || !sky || layout === 'mini') {
      if (lastRaysKey !== '') setSourceData(SRC_RAYS, EMPTY)
      lastRaysKey = ''
      syncLabels([])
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
    ].join('|')
    if (!force && key === lastRaysKey) return
    lastRaysKey = key
    measureObstacles()
    const features: Feature<LineString>[] = []
    const items: LabelItem[] = []
    for (const ray of sky.rays) {
      const tip = offsetLngLat(view.lat, view.lon, ray.azimuthDeg, radius * RAY_REACH[ray.reach])
      features.push({
        type: 'Feature',
        properties: {
          color: ray.color,
          dashed: ray.dashed === true,
          opacity: ray.faded ? 0.5 : 0.95,
        },
        geometry: { type: 'LineString', coordinates: [[view.lon, view.lat], tip] },
      })
      items.push({
        id: ray.id,
        lngLat: tip,
        azimuthDeg: ray.azimuthDeg,
        lines: ray.label,
        color: ray.color,
        faded: ray.faded === true,
      })
    }
    items.push({
      id: TERRAIN_LABEL_ID,
      lngLat: offsetLngLat(view.regionLat, view.regionLon, 0, view.nearRadiusM),
      azimuthDeg: null,
      lines: [sky.terrainLabel],
      color: '#ffffff',
      faded: false,
    })
    setSourceData(SRC_RAYS, { type: 'FeatureCollection', features })
    syncLabels(items)
  }

  /**
   * Keep the tripod inside the central part of the map area the chrome leaves
   * visible; the mini stays centered.
   */
  const follow = (view: ImmersiveViewSnapshot, moved: boolean) => {
    if (!moved || coneDrag) return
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

  const centerOnTripod = (zoom: number) => {
    const view = lastView
    if (!view) return
    map.jumpTo({
      center: [view.lon, view.lat],
      zoom,
      pitch: 0,
      bearing: 0,
      padding: measurePadding(),
    })
  }

  const enter = () => {
    if (active || destroyed) return
    snapshot = takeSnapshot()
    active = true
    map.stop()
    // MapLibre drops its first ResizeObserver callback: a container docked
    // right after the map was created keeps the full-screen transform.
    map.resize()
    map.setTerrain(null)
    try {
      map.setProjection({ type: 'mercator' })
    } catch {
      // older style spec: keep projection
    }
    const view = lastView
    const center: LngLatLike = view ? [view.lon, view.lat] : map.getCenter()
    map.jumpTo({
      center,
      zoom: layout === 'mini' ? ZOOM_MINI : ZOOM_LARGE,
      pitch: 0,
      bearing: 0,
      padding: measurePadding(),
    })
    map.setMaxPitch(0)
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
    setVisibility(NIGHT_SHADE_LAYER_ID, 'none')
    setVisibility(GLOBE_MILKY_WAY_LAYER_ID, 'none')
    setVisibility(LIGHT_POLLUTION_LAYER_ID, 'none')
    ensureOverlayLayers()
    drawOverlays(true)
  }

  const leave = () => {
    if (!active) return
    active = false
    syncLabels([])
    lastRaysKey = ''
    removeOverlayLayers()
    clearFreeZone()
    const snap = snapshot
    snapshot = null
    if (!snap) return
    map.resize()
    for (const [layer, prop, value] of snap.paint) setPaint(layer, prop, value)
    for (const [layer, value] of snap.visibility) setVisibility(layer, value)
    map.setMaxPitch(snap.maxPitch)
    try {
      map.setProjection(snap.projection ?? { type: 'globe' })
    } catch {
      // keep current projection
    }
    map.setTerrain(snap.terrain ?? null)
    map.jumpTo({
      center: snap.center,
      zoom: snap.zoom,
      pitch: snap.pitch,
      bearing: snap.bearing,
      padding: snap.padding,
    })
    for (const name of HANDLERS) {
      if (snap.handlers[name]) map[name].enable()
      else map[name].disable()
    }
    if (snap.rotation.touch) map.touchZoomRotate.enableRotation()
    if (snap.rotation.keyboard) map.keyboard.enableRotation()
    map.getCanvas().style.cursor = ''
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
    map.getCanvas().style.cursor = layout === 'mini' ? 'pointer' : 'crosshair'
  }
  const beginConeDrag = (kind: 'mouse' | 'touch', point: { x: number; y: number }) => {
    coneDrag = { pointerId: kind }
    map.getCanvas().style.cursor = 'grabbing'
    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', endConeDrag)
    window.addEventListener('pointercancel', endConeDrag)
    aimAt(point)
  }
  const onMouseDown = (event: MapMouseEvent) => {
    if (!active || layout === 'mini') return
    if (event.originalEvent.button !== 0) return
    if (!hitsCone(event.point)) return
    // Prevent MapLibre's drag-pan for this gesture.
    event.preventDefault()
    beginConeDrag('mouse', event.point)
  }
  const onTouchStart = (event: MapTouchEvent) => {
    if (!active || layout === 'mini') return
    if (event.points.length !== 1) return
    if (!hitsCone(event.point)) return
    event.preventDefault()
    beginConeDrag('touch', event.point)
  }
  const onMouseMove = (event: MapMouseEvent) => {
    if (!active || layout === 'mini' || coneDrag) return
    map.getCanvas().style.cursor = hitsCone(event.point) ? 'grab' : 'crosshair'
  }

  const onClick = (event: MapMouseEvent) => {
    if (!active) return
    if (layout === 'mini') {
      opts.onExpandRequest()
      return
    }
    if (performance.now() < suppressClickUntil) return
    const view = lastView
    if (!view) return
    const { lat, lng } = event.lngLat
    const tripod = map.project([view.lon, view.lat])
    if (Math.hypot(event.point.x - tripod.x, event.point.y - tripod.y) < 10) return
    opts.onPlaceRequest(lat, lng, distanceM(view.regionLat, view.regionLon, lat, lng))
  }

  const onZoomEnd = () => drawOverlays()
  const onResize = () => {
    if (active && lastView) follow(lastView, true)
    drawOverlays()
    if (labels.size > 0) measureObstacles()
    layoutLabels()
  }
  const onMove = () => layoutLabels()

  map.on('mousedown', onMouseDown)
  map.on('touchstart', onTouchStart)
  map.on('mousemove', onMouseMove)
  map.on('click', onClick)
  map.on('zoomend', onZoomEnd)
  map.on('resize', onResize)
  map.on('move', onMove)

  lastView = getImmersiveView()
  const unsubscribe = subscribeImmersiveView(onView)
  const cancelReady = whenStyleReady(map, enter)

  return {
    setLayout: (next) => {
      if (next === layout) return
      const from = layout
      layout = next
      if (!active) return
      map.resize()
      applyInteractivity()
      if (next === 'mini') centerOnTripod(ZOOM_MINI)
      else if (from === 'mini') centerOnTripod(ZOOM_LARGE)
      drawOverlays(true)
    },
    setSkyOverlay: (next) => {
      sky = next
      drawRays(true)
    },
    destroy: () => {
      destroyed = true
      cancelReady()
      unsubscribe()
      endConeDrag()
      if (yawRaf) window.cancelAnimationFrame(yawRaf)
      map.off('mousedown', onMouseDown)
      map.off('touchstart', onTouchStart)
      map.off('mousemove', onMouseMove)
      map.off('click', onClick)
      map.off('zoomend', onZoomEnd)
      map.off('resize', onResize)
      map.off('move', onMove)
      leave()
    },
  }
}
