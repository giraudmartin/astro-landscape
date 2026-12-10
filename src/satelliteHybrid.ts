import { satellite } from '@versatiles/style'
import type {
  AddLayerObject,
  LayerSpecification,
  Map as MapLibreMap,
  StyleSpecification,
} from 'maplibre-gl'
import type { BasemapMode } from './basemapMode'
import { IMAGERY_BASE_LAYER_ID } from './globeImageryBase'
import { getPlHeatmapEnabledForMap } from './lightPollution/plMapOverlay'
import { LIGHT_POLLUTION_LAYER_ID } from './lightPollution/tiles'

const basemapModeByMap = new WeakMap<MapLibreMap, BasemapMode>()
/** Bumps on every apply so a stale async switch (glyphs reload) cannot win. */
const basemapApplyGenByMap = new WeakMap<MapLibreMap, number>()

export function getBasemapModeForMap(map: MapLibreMap): BasemapMode | undefined {
  return basemapModeByMap.get(map)
}

/**
 * `map.once('load')` is wrong after setGlyphs/setSprite: the initial `load` already
 * fired, `isStyleLoaded()` goes false, and the queued apply never runs — first
 * basemap click looks like a no-op.
 *
 * Also: after `style.load`, `isStyleLoaded()` can still be false for a tick. If we
 * only listened for the event we already missed, the wait hung forever and the
 * next mode click never reached visibility updates.
 */
/**
 * `isStyleLoaded()` warns ("There is no style added to the map") and returns
 * void when the style was dropped — StrictMode teardown calls `map.remove()`
 * → `setStyle(null)` before an in-flight basemap apply resumes.
 * `map.style` is the live object; `getStyle()` would serialize every poll.
 */
function mapHasStyle(map: MapLibreMap): boolean {
  return map.style != null
}

export function waitForStyleLoaded(map: MapLibreMap): Promise<void> {
  // Removed map: resolve so callers can bail. Do not call isStyleLoaded.
  if (!mapHasStyle(map)) return Promise.resolve()
  if (map.isStyleLoaded()) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      map.off('style.load', done)
      map.off('load', done)
      map.off('remove', done)
      window.clearInterval(poll)
      window.clearTimeout(fallback)
      resolve()
    }
    map.on('style.load', done)
    map.on('load', done)
    map.on('remove', done)
    const poll = window.setInterval(() => {
      if (!mapHasStyle(map) || map.isStyleLoaded()) done()
    }, 32)
    const fallback = window.setTimeout(done, 2000)
    if (map.isStyleLoaded()) done()
  })
}

/**
 * Listen for style.load *before* mutating. Do not resolve on a microtask
 * isStyleLoaded check — setGlyphs often leaves it true until a later task,
 * and resolving early meant visibility was set then wiped by the reload.
 */
function afterStyleMutation(
  map: MapLibreMap,
  mutate: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      map.off('style.load', done)
      window.clearTimeout(fallback)
      resolve()
    }
    map.once('style.load', done)
    // Same-URL no-op may never emit style.load; don't hang the basemap switch.
    const fallback = window.setTimeout(done, 1500)
    try {
      mutate()
    } catch {
      done()
    }
  })
}

const HYBRID_SOURCE_ID = 'astro-versatiles-osm'
const HYBRID_PREFIX = 'astro-versatiles-hybrid-'
const PLAN_PREFIX = 'astro-openfreemap-'
const PLAN_SOURCE_PREFIX = 'astro-ofm-'
const VERSATILES_VECTOR_SOURCE_ID = 'versatiles-shortbread'
const OPENFREEMAP_DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark'

/** Same basin tint Photo Sightline applies on OpenFreeMap dark. */
const BASIN = {
  background: '#22262f',
  water: '#1a2838',
  park: '#242a26',
  wood: '#212822',
  roadMinor: '#6a5f4e',
  roadMajor: '#a89068',
  roadCasing: '#2a2820',
  label: '#e4e7ec',
  labelHalo: '#14161c',
  building: '#464c58',
} as const

let hybridStylePromise: Promise<StyleSpecification> | null = null
let planStylePromise: Promise<StyleSpecification> | null = null

function loadHybridStyle(): Promise<StyleSpecification> {
  if (hybridStylePromise == null) {
    const style = satellite({
      urls: { base: 'https://tiles.versatiles.org' },
      osmOverlay: { layerOpacity: true },
    })
    style.sources[VERSATILES_VECTOR_SOURCE_ID] = {
      type: 'vector',
      scheme: 'xyz',
      tiles: ['https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}'],
      minzoom: 0,
      maxzoom: 14,
      bounds: [-180, -90, 180, 90],
      attribution:
        '<a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a> · VersaTiles',
    }
    hybridStylePromise = Promise.resolve(style)
  }
  return hybridStylePromise
}

function loadPlanStyle(): Promise<StyleSpecification> {
  if (planStylePromise == null) {
    planStylePromise = fetch(OPENFREEMAP_DARK_STYLE).then(async (res) => {
      if (!res.ok) throw new Error(`OpenFreeMap style HTTP ${res.status}`)
      return (await res.json()) as StyleSpecification
    })
  }
  return planStylePromise
}

function stripIcons(layout: Record<string, unknown> | undefined) {
  const next: Record<string, unknown> = { ...(layout ?? {}) }
  delete next['icon-image']
  delete next['icon-size']
  delete next['icon-rotate']
  delete next['icon-rotation-alignment']
  delete next['icon-padding']
  delete next['icon-optional']
  return next
}

function setPrefixedVisibility(
  map: MapLibreMap,
  prefix: string,
  visible: boolean,
): void {
  const layers = map.getStyle()?.layers
  if (!layers) return
  for (const layer of layers) {
    if (!layer.id.startsWith(prefix)) continue
    map.setLayoutProperty(layer.id, 'visibility', visible ? 'visible' : 'none')
  }
}

function setPaintIfLayer(
  map: MapLibreMap,
  layerId: string,
  property: string,
  value: unknown,
): void {
  if (!map.getLayer(layerId)) return
  try {
    // MapLibre paint keys/values are large unions; basin tint is dynamic.
    ;(
      map.setPaintProperty as (
        id: string,
        prop: string,
        val: unknown,
      ) => void
    )(layerId, property, value)
  } catch {
    // property not supported on this layer
  }
}

/** Photo Sightline basin colors on OpenFreeMap dark layer ids (prefixed). */
function applyBasinTint(map: MapLibreMap): void {
  const p = PLAN_PREFIX
  setPaintIfLayer(map, `${p}background`, 'background-color', BASIN.background)
  setPaintIfLayer(map, `${p}water`, 'fill-color', BASIN.water)
  setPaintIfLayer(map, `${p}waterway`, 'line-color', BASIN.water)
  setPaintIfLayer(map, `${p}landuse_park`, 'fill-color', BASIN.park)
  setPaintIfLayer(map, `${p}landcover_grass`, 'fill-color', BASIN.park)
  setPaintIfLayer(map, `${p}landcover_wood`, 'fill-color', BASIN.wood)
  setPaintIfLayer(map, `${p}landuse_residential`, 'fill-color', BASIN.background)
  setPaintIfLayer(map, `${p}landuse`, 'fill-color', BASIN.background)
  setPaintIfLayer(map, `${p}landcover`, 'fill-color', BASIN.background)
  setPaintIfLayer(map, `${p}building`, 'fill-color', BASIN.building)

  for (const id of [
    'highway_path',
    'highway_minor',
    'highway_major_subtle',
    'highway_motorway_subtle',
  ]) {
    setPaintIfLayer(map, `${p}${id}`, 'line-color', BASIN.roadMinor)
    setPaintIfLayer(map, `${p}${id}`, 'line-opacity', 0.5)
  }
  for (const id of ['highway_major_inner', 'highway_motorway_inner']) {
    setPaintIfLayer(map, `${p}${id}`, 'line-color', BASIN.roadMajor)
    setPaintIfLayer(map, `${p}${id}`, 'line-opacity', 0.75)
  }
  for (const id of ['highway_major_casing', 'highway_motorway_casing']) {
    setPaintIfLayer(map, `${p}${id}`, 'line-color', BASIN.roadCasing)
    setPaintIfLayer(map, `${p}${id}`, 'line-opacity', 0.85)
  }

  for (const id of [
    'highway_name_other',
    'highway_name_motorway',
    'place_other',
    'place_suburb',
    'place_village',
    'place_town',
    'place_city',
    'place_city_large',
    'place_state',
    'place_country_other',
    'place_country_minor',
    'place_country_major',
    'water_name',
  ]) {
    setPaintIfLayer(map, `${p}${id}`, 'text-color', BASIN.label)
    setPaintIfLayer(map, `${p}${id}`, 'text-halo-color', BASIN.labelHalo)
  }
}

/** Lines + labels over satellite (same VersaTiles overlay as Photo Sightline). */
export async function ensureSatelliteHybridOverlay(
  map: MapLibreMap,
): Promise<string | undefined> {
  const style = await loadHybridStyle()
  // Same wait as plan — an early return left hybrid with no overlay layers
  // (button said hybrid, map stayed pure satellite).
  await waitForStyleLoaded(map)
  if (!mapHasStyle(map)) return

  if (!map.getSource(HYBRID_SOURCE_ID)) {
    const source = style.sources[VERSATILES_VECTOR_SOURCE_ID]
    if (!source || source.type !== 'vector') {
      throw new Error('VersaTiles OSM source unavailable.')
    }
    map.addSource(HYBRID_SOURCE_ID, source)
  }

  for (const layer of style.layers ?? []) {
    if (
      (layer.type !== 'line' && layer.type !== 'symbol') ||
      layer.source !== VERSATILES_VECTOR_SOURCE_ID
    ) {
      continue
    }
    const id = `${HYBRID_PREFIX}${layer.id}`
    if (map.getLayer(id)) continue
    map.addLayer({
      ...layer,
      id,
      source: HYBRID_SOURCE_ID,
      layout: {
        ...stripIcons(layer.layout as Record<string, unknown>),
        visibility: 'none',
      },
    } as AddLayerObject)
  }
  return style.glyphs
}

/**
 * OpenFreeMap dark plan (Photo Sightline basemap), inserted so hillshade can
 * sit above land fills and shade the relief.
 * Sprite/glyphs are applied by `applyBasemapMode` *before* this runs so a
 * style reload cannot wipe visibility set afterward.
 */
export async function ensurePlanBasemap(
  map: MapLibreMap,
): Promise<string | undefined> {
  const style = await loadPlanStyle()
  await waitForStyleLoaded(map)
  if (!mapHasStyle(map)) return

  for (const [sourceId, source] of Object.entries(style.sources ?? {})) {
    const id = `${PLAN_SOURCE_PREFIX}${sourceId}`
    if (!map.getSource(id)) {
      map.addSource(id, source)
    }
  }

  const beforeHillshade = map.getLayer('hillshade') ? 'hillshade' : undefined

  for (const layer of style.layers ?? []) {
    const id = `${PLAN_PREFIX}${layer.id}`
    if (map.getLayer(id)) continue

    const rewritten: LayerSpecification = {
      ...layer,
      id,
      layout: {
        ...(layer.layout ?? {}),
        visibility: 'none',
      },
    } as LayerSpecification

    if ('source' in rewritten && typeof rewritten.source === 'string') {
      rewritten.source = `${PLAN_SOURCE_PREFIX}${rewritten.source}`
    }

    // Land / water fills under hillshade; roads + labels above it.
    const underShade =
      layer.type === 'background' ||
      layer.type === 'fill' ||
      layer.id.includes('land') ||
      layer.id.includes('water')

    if (underShade && beforeHillshade) {
      map.addLayer(rewritten as AddLayerObject, beforeHillshade)
    } else {
      map.addLayer(rewritten as AddLayerObject)
    }
  }

  applyBasinTint(map)
  return style.glyphs
}

export async function applyBasemapMode(
  map: MapLibreMap,
  mode: BasemapMode,
): Promise<void> {
  const gen = (basemapApplyGenByMap.get(map) ?? 0) + 1
  basemapApplyGenByMap.set(map, gen)
  // Style gone: StrictMode removed this map while the apply was awaiting.
  // A newer apply on the replacement map owns the screen — do not touch layers.
  const alive = () =>
    basemapApplyGenByMap.get(map) === gen && mapHasStyle(map)

  await waitForStyleLoaded(map)
  if (!alive()) return

  basemapModeByMap.set(map, mode)

  // 1) Resolve style assets and apply glyphs/sprite *before* ensuring layers.
  //    setGlyphs/setSprite reload the style; visibility must be set only after.
  let glyphs: string | undefined
  if (mode === 'hybrid') {
    glyphs = (await loadHybridStyle()).glyphs
  } else if (mode === 'plan') {
    glyphs = (await loadPlanStyle()).glyphs
  }
  if (!alive()) return

  // Skip OpenFreeMap sprite here: setSprite reloads the style and was wiping
  // plan layers / visibility when fired without a settled wait (icons optional).

  if (glyphs && map.getStyle()?.glyphs !== glyphs) {
    const glyphsUrl = glyphs
    await afterStyleMutation(map, () => {
      map.setGlyphs(glyphsUrl)
    })
    if (!alive()) return
  }

  await waitForStyleLoaded(map)
  if (!alive()) return

  // 2) Add overlay layers (idempotent) now that style mutations have settled.
  if (mode === 'hybrid') {
    await ensureSatelliteHybridOverlay(map)
  } else if (mode === 'plan') {
    await ensurePlanBasemap(map)
  }
  if (!alive()) return

  // 3) Visibility last — never before a pending style.reload.
  const satOn = mode === 'satellite' || mode === 'hybrid'
  if (map.getLayer('imagery')) {
    map.setLayoutProperty('imagery', 'visibility', satOn ? 'visible' : 'none')
  }
  if (map.getLayer(IMAGERY_BASE_LAYER_ID)) {
    map.setLayoutProperty(
      IMAGERY_BASE_LAYER_ID,
      'visibility',
      satOn ? 'visible' : 'none',
    )
  }
  // Relief stays on for every mode (shaded satellite + shaded plan).
  if (map.getLayer('hillshade')) {
    map.setLayoutProperty('hillshade', 'visibility', 'visible')
    map.setPaintProperty(
      'hillshade',
      'hillshade-exaggeration',
      mode === 'plan' ? 0.35 : 0.22,
    )
  }

  setPrefixedVisibility(map, HYBRID_PREFIX, mode === 'hybrid')
  setPrefixedVisibility(map, PLAN_PREFIX, mode === 'plan')

  // Heatmap toggle owns BM suppression; plan alone no longer implies heatmap.
  if (
    getPlHeatmapEnabledForMap(map) &&
    map.getLayer(LIGHT_POLLUTION_LAYER_ID)
  ) {
    try {
      map.setLayoutProperty(LIGHT_POLLUTION_LAYER_ID, 'visibility', 'none')
    } catch {
      // style not ready
    }
  }
}
