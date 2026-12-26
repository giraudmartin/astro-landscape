import { attachSatelliteCorrection, sampleSatellite } from './satelliteCorrection'
import { phoneSupportsHighTerrain } from './deviceGuard'
import * as THREE from 'three'
import { computeVertexNormalsExact } from './vertexNormals'
import {
  DEM_MAX_ZOOM,
  EARTH_RADIUS_M,
  IMAGERY_MAX_ZOOM,
  TERRAIN_EXAGGERATION as VERTICAL_EXAGGERATION,
} from './globeConstants'
import { TRIPOD_HEIGHT_M } from './presets'
import { t } from './i18n'
import { attachStelProjector } from './stelProjector'
import {
  DEFAULT_TERRAIN_QUALITY,
  getTerrainQualityPreset,
  type TerrainQuality,
  type TerrainQualityPreset,
} from './terrainQuality'
import { loadMapterhornTile } from './mapterhornTileUrl'
import { cleanTerrariumRgba } from './demSeaSpikesClient'
import { loadTile } from './tileStore'
import { gridHeight, targetGeometry, targetHeight, targetWeight, TARGET_RADIUS, TARGET_CORE, TARGET_DETAIL, TARGET_INNER } from './targetTerrain'

const ESRI =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'

const TILE_SIZE = 512
// Linear RGB shared by the sea underlay and the offshore ortho repair.
export const OFFSHORE_ALBEDO = new THREE.Color(0.022, 0.045, 0.066)

/** Parallel Esri/DEM fetches — MapLibre streams; we batch hard for first paint. */
const DEFAULT_FETCH_CONCURRENCY = 28
let activeFetchConcurrency = DEFAULT_FETCH_CONCURRENCY
let activeDemZoomOffset = 0
let activeImageryZoomOffset = 0
let activeImageryMaxZoom = IMAGERY_MAX_ZOOM
/** Bumps on each createLocalTerrainMesh — stale builds must not reset a newer preset. */
let activeQualityGen = 0

function applyTerrainQualityPreset(preset: TerrainQualityPreset): number {
  const gen = ++activeQualityGen
  activeDemZoomOffset = preset.demZoomOffset
  activeImageryZoomOffset = preset.imageryZoomOffset
  activeImageryMaxZoom = preset.imageryMaxZoom
  activeFetchConcurrency = preset.fetchConcurrency
  return gen
}

function releaseTerrainQualityPreset(gen: number): void {
  // Only the latest in-flight build may clear globals (quality-switch race).
  if (gen !== activeQualityGen) return
  activeDemZoomOffset = 0
  activeImageryZoomOffset = 0
  activeImageryMaxZoom = IMAGERY_MAX_ZOOM
  activeFetchConcurrency = DEFAULT_FETCH_CONCURRENCY
}

/** DEM zoom for the in-flight quality preset (export stays pure). */
function demZoomActive(distM: number): number {
  return Math.max(
    DEM_MIN_FALLBACK_Z,
    demZoomForDistance(distM) - activeDemZoomOffset,
  )
}

function shiftImageryZooms(zooms: readonly number[]): number[] {
  return zooms.map((z) =>
    Math.max(
      DEM_MIN_FALLBACK_Z,
      Math.min(activeImageryMaxZoom, z - activeImageryZoomOffset),
    ),
  )
}

/**
 * High-detail core. 6 km @ 4096 ~ 3 m/px — summit FOV ridges stay readable.
 * (12 km @ 4096 was ~6 m/px and read as muddy when filling the frame.)
 */
export const NEAR_TERRAIN_RADIUS_M = 6_000

/** Walking past this distance from the origin reloads the scene around the observer. */
export const TRAVEL_RELOAD_RADIUS_M = 2_000

/** Map drops can use the second DEM band without rebuilding the region. */
export const TRIPOD_REUSE_RADIUS_M = 4_500

export function canReuseTripodTerrain(
  terrain: Pick<LocalTerrainHandle, 'ready' | 'cachedElevationMslAt'>,
  east: number, north: number,
) {
  const distance = Math.hypot(east, north)
  // Preserve short moves even while the preview is still being refined.
  if (distance < TRAVEL_RELOAD_RADIUS_M) return true
  return distance < TRIPOD_REUSE_RADIUS_M && terrain.ready &&
    Number.isFinite(terrain.cachedElevationMslAt?.(east, north))
}
/**
 * Outermost background relief radius â high-mountain clear-air silhouettes.
 * Must stay inside the sky-dome / camera far plane, and inside the celestial
 * shell (CELESTIAL_SKY_DISTANCE_M) so the Milky Way stays behind all terrain.
 */
export const FAR_TERRAIN_RADIUS_M = 300_000
/**
 * Far LOD must start PAST the wide detail disc. Overlapping coarse far rings
 * with mid/wide detail caused a bright horizontal z-fight seam through ridges.
 */
const FAR_TERRAIN_INNER_M = 30_000
const DEM_MIN_FALLBACK_Z = 7

/**
 * Detail annuli (own DEM + ortho) â MUST NOT cover the near disc again.
 * Full stacked discs z-fought into glass shards on steep cliff pans.
 *   mid   ~5.4â14 km
 *   wide  ~12.6â32 km
 */
const WIDE_DETAIL_RADIUS_M = 32_000
const MID_DETAIL_RADIUS_M = 14_000
const MID_DETAIL_INNER_M = NEAR_TERRAIN_RADIUS_M * 0.9
const WIDE_DETAIL_INNER_M = MID_DETAIL_RADIUS_M * 0.9

/**
 * Progressive LOD annuli ? only beyond the wide detail disc.
 */
type TerrainLodRing = {
  name: string
  innerM: number
  outerM: number
  resolution: number
  /** Coarsest Esri zoom painted for this ring's atlas. */
  imageryZooms: number[]
  atlasSize?: number
}

const TERRAIN_LOD_RINGS: readonly TerrainLodRing[] = [
  {
    name: 'second',
    // Starts inside wide outer edge for overlap, stays coarser past 32 km.
    innerM: FAR_TERRAIN_INNER_M,
    outerM: 55_000,
    resolution: 480,
    imageryZooms: [12, 13],
    atlasSize: 2048,
  },
  {
    name: 'mid',
    innerM: 48_000,
    outerM: 95_000,
    resolution: 300,
    imageryZooms: [11, 12],
    atlasSize: 2048,
  },
  {
    name: 'far',
    innerM: 80_000,
    outerM: 180_000,
    resolution: 260,
    imageryZooms: [9, 10, 11],
    atlasSize: 2048,
  },
  {
    name: 'horizon',
    innerM: 150_000,
    outerM: FAR_TERRAIN_RADIUS_M,
    resolution: 240,
    imageryZooms: [8, 9],
    atlasSize: 1536,
  },
]

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

function latLonToTile(lat: number, lon: number, z: number) {
  const n = 2 ** z
  const x = ((lon + 180) / 360) * n
  const latRad = (clamp(lat, -85.0511287, 85.0511287) * Math.PI) / 180
  const y =
    ((1 -
      Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) /
      2) *
    n
  return { x, y, n }
}

/**
 * `latLonToTile` for row-major sweeps: x only depends on lon and y only on
 * lat, so each normalised half is reused while its input repeats.
 */
function createLatLonToTileSweep(): (lat: number, lon: number, z: number) => { x: number; y: number } {
  let lastLat = NaN
  let lastLon = NaN
  let xNorm = 0
  let yNorm = 0
  return (lat, lon, z) => {
    const n = 2 ** z
    if (lon !== lastLon) {
      lastLon = lon
      xNorm = (lon + 180) / 360
    }
    if (lat !== lastLat) {
      lastLat = lat
      const latRad = (clamp(lat, -85.0511287, 85.0511287) * Math.PI) / 180
      yNorm = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2
    }
    return { x: xNorm * n, y: yNorm * n }
  }
}

function enuToLatLon(
  eastM: number,
  northM: number,
  lat0: number,
  lon0: number,
): { lat: number; lon: number } {
  const lat = lat0 + northM / 111_320
  const lon = lon0 + eastM / (111_320 * Math.cos((lat0 * Math.PI) / 180))
  return { lat, lon }
}

type DemTile = {
  base: number
  step: number
  samples: Uint8Array | Uint16Array | Float32Array | null
}

/** Preserve every Terrarium height while discarding alpha and invariant bits. */
export function packTerrainElevations(rgba: Uint8ClampedArray): DemTile {
  let min = 0xffffff
  let max = 0
  let changes = 0
  const first = (rgba[0]! << 16) | (rgba[1]! << 8) | rgba[2]!
  for (let i = 0; i < rgba.length; i += 4) {
    const value = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!
    min = Math.min(min, value)
    max = Math.max(max, value)
    changes |= first ^ value
  }
  const base = min / 256 - 32768
  if (min === max) return { base, step: 0, samples: null }
  const shift = 31 - Math.clz32(changes & -changes)
  const span = (max - min) >>> shift
  const count = rgba.length / 4
  const samples = span <= 255 ? new Uint8Array(count)
    : span <= 65535 ? new Uint16Array(count) : new Float32Array(count)
  for (let n = 0; n < count; n++) {
    const i = n * 4
    const value = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!
    samples[n] = (value - min) >>> shift
  }
  return { base, step: 2 ** shift / 256, samples }
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  )
  return out
}

async function fetchDemBytes(
  z: number,
  x: number,
  y: number,
): Promise<ArrayBuffer | null> {
  const session = tileSession
  const tile = await loadMapterhornTile(z, x, y, { timeoutMs: 20_000 })
  if (tile.kind !== 'ok') return null
  // Counted as a miss by fetchDemBytesCached; a disk copy is a cache hit too.
  if (tile.from === 'disk' && session && session === tileSession) {
    session.demHits += 1
    session.demMisses -= 1
  }
  return tile.bytes
}

const rawDemCache = new Map<string, Promise<ArrayBuffer | null>>()
const esriCache = new Map<string, Promise<ArrayBuffer | null>>()
/** Decoded terrarium tiles â same working-set lifetime as rawDemCache. */
const decodedDemCache = new Map<string, Promise<DemTile | null>>()

/**
 * Keys touched by the in-flight terrain build. Committing prunes module caches
 * down to this footprint so only the current spot stays in memory.
 */
type TerrainTileSession = {
  gen: number
  demKeys: Set<string>
  esriKeys: Set<string>
  demHits: number
  demMisses: number
}

let tileSessionGen = 0
let tileSession: TerrainTileSession | null = null

function beginTerrainTileSession(): number {
  const gen = ++tileSessionGen
  tileSession = {
    gen,
    demKeys: new Set(),
    esriKeys: new Set(),
    demHits: 0,
    demMisses: 0,
  }
  return gen
}

function noteDemKey(key: string, fromCache: boolean) {
  const session = tileSession
  if (!session) return
  session.demKeys.add(key)
  if (fromCache) session.demHits += 1
  else session.demMisses += 1
}

function noteEsriKey(key: string) {
  tileSession?.esriKeys.add(key)
}

/**
 * Drop every DEM/Esri/decoded entry outside the given key sets.
 * Call after a spot build so the previous spot is forgotten.
 */
export function pruneTileCachesToWorkingSet(
  demKeys: Iterable<string>,
  esriKeys: Iterable<string>,
): void {
  const dem = demKeys instanceof Set ? demKeys : new Set(demKeys)
  const esri = esriKeys instanceof Set ? esriKeys : new Set(esriKeys)
  for (const key of [...rawDemCache.keys()]) {
    if (!dem.has(key)) rawDemCache.delete(key)
  }
  for (const key of [...esriCache.keys()]) {
    if (!esri.has(key)) esriCache.delete(key)
  }
  for (const key of [...decodedDemCache.keys()]) {
    if (!dem.has(key)) decodedDemCache.delete(key)
  }
}

function commitTerrainTileSession(gen: number): void {
  const session = tileSession
  if (!session || session.gen !== gen) return
  pruneTileCachesToWorkingSet(session.demKeys, session.esriKeys)
  if (tileSession?.gen === gen) tileSession = null
}

/** Test-only: wipe module tile caches between cases. */
export function resetTerrainTileCachesForTests(): void {
  rawDemCache.clear()
  esriCache.clear()
  decodedDemCache.clear()
  tileSession = null
  tileSessionGen = 0
}

/** Test-only: seed raw byte caches without fetching. */
export function seedTerrainTileCachesForTests(input: {
  dem?: string[]
  esri?: string[]
}): void {
  for (const key of input.dem ?? []) {
    rawDemCache.set(key, Promise.resolve(null))
  }
  for (const key of input.esri ?? []) {
    esriCache.set(key, Promise.resolve(null))
  }
}

/** Test-only: the memoised sweep sampler next to the plain lookup it replaces. */
export function elevationSamplersForTests(
  cache: Map<string, { base: number; step: number; samples: Uint16Array | null }>,
  fallback: number,
): {
  plain: (lat: number, lon: number, distM: number) => number
  sweep: (lat: number, lon: number, distM: number) => number
} {
  return {
    plain: (lat, lon, distM) => elevationFromCache(lat, lon, distM, cache, fallback),
    sweep: createSweepElevationSampler(cache, fallback),
  }
}

/** Test-only: inspect which keys remain after prune. */
export function terrainTileCacheKeysForTests(): {
  dem: string[]
  esri: string[]
  decoded: string[]
} {
  return {
    dem: [...rawDemCache.keys()].sort(),
    esri: [...esriCache.keys()].sort(),
    decoded: [...decodedDemCache.keys()].sort(),
  }
}

/**
 * Single-slot GPU terrain park â quit/re-enter the same spot remounts without
 * rebuild. A different spot disposes the parked handle first.
 */
type ParkedTerrain = {
  lat: number
  lon: number
  centerElevationM: number
  quality: TerrainQuality
  handle: LocalTerrainHandle
}

/** ~0.1 m — same click / same personal spot. */
const PARKED_SPOT_EPS_DEG = 1e-6

let parkedTerrain: ParkedTerrain | null = null

function sameParkedSpot(
  lat: number,
  lon: number,
  quality: TerrainQuality,
  slot: ParkedTerrain,
): boolean {
  // Match lat/lon + quality — DEM height often jumps >1 m when the map remounts,
  // and that must NOT miss the parked GPU mesh.
  return (
    slot.quality === quality &&
    Math.abs(slot.lat - lat) <= PARKED_SPOT_EPS_DEG &&
    Math.abs(slot.lon - lon) <= PARKED_SPOT_EPS_DEG
  )
}

function detachTerrainFromScene(handle: LocalTerrainHandle): void {
  handle.mesh.removeFromParent()
  handle.farMesh?.removeFromParent()
}

/** Park a ready terrain after leaving immersive (keeps GPU meshes in RAM/VRAM). */
export function parkLocalTerrain(
  lat: number,
  lon: number,
  centerElevationM: number,
  handle: LocalTerrainHandle,
  quality: TerrainQuality = DEFAULT_TERRAIN_QUALITY,
): void {
  if (!handle.ready) {
    handle.dispose()
    return
  }
  detachTerrainFromScene(handle)
  if (parkedTerrain && parkedTerrain.handle !== handle) {
    parkedTerrain.handle.dispose()
  }
  parkedTerrain = { lat, lon, centerElevationM, quality, handle }
}

/** Re-upload CanvasTextures after the previous WebGLRenderer was disposed. */
export function reviveLocalTerrainTextures(handle: LocalTerrainHandle): void {
  const mark = (tex: THREE.Texture | null | undefined) => {
    if (tex) tex.needsUpdate = true
  }
  const visitMat = (mat: THREE.Material) => {
    const m = mat as THREE.MeshBasicMaterial & {
      userData?: Record<string, unknown>
    }
    mark(m.map)
    const ud = m.userData
    if (!ud) return
    for (const key of Object.keys(ud)) {
      const v = ud[key] as { value?: unknown } | THREE.Texture | undefined
      if (v && typeof v === 'object' && 'isTexture' in v) {
        mark(v as THREE.Texture)
      } else if (v && typeof v === 'object' && 'value' in v) {
        const val = v.value
        if (val && typeof val === 'object' && 'isTexture' in (val as object)) {
          mark(val as THREE.Texture)
        }
      }
    }
  }
  handle.mesh.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mat = mesh.material
    if (Array.isArray(mat)) mat.forEach(visitMat)
    else if (mat) visitMat(mat)
  })
  handle.farMesh?.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mat = mesh.material
    if (Array.isArray(mat)) mat.forEach(visitMat)
    else if (mat) visitMat(mat)
  })
  for (const mat of handle.materials) visitMat(mat)
}

/** Take the parked terrain if it matches this spot; otherwise null. */
export function takeParkedLocalTerrain(
  lat: number,
  lon: number,
  _centerElevationM?: number,
  quality: TerrainQuality = DEFAULT_TERRAIN_QUALITY,
): LocalTerrainHandle | null {
  const slot = parkedTerrain
  if (!slot || !sameParkedSpot(lat, lon, quality, slot)) return null
  parkedTerrain = null
  reviveLocalTerrainTextures(slot.handle)
  return slot.handle
}

/** Dispose any parked terrain (new spot, or test reset). */
export function clearParkedLocalTerrain(): void {
  if (!parkedTerrain) return
  parkedTerrain.handle.dispose()
  parkedTerrain = null
}

export function resetParkedLocalTerrainForTests(): void {
  parkedTerrain = null
}

export function hasParkedLocalTerrainForTests(): boolean {
  return parkedTerrain != null
}

function fetchDemBytesCached(z: number, x: number, y: number) {
  const span = 2 ** z
  x = ((x % span) + span) % span
  const key = `${z}/${x}/${y}`
  const fromCache = rawDemCache.has(key)
  noteDemKey(key, fromCache)
  let p = rawDemCache.get(key)
  if (!p) {
    p = fetchDemBytes(z, x, y)
    rawDemCache.set(key, p)
  }
  return p
}

async function decodeTerrarium(bytes: ArrayBuffer): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))
  const canvas = document.createElement('canvas')
  canvas.width = TILE_SIZE
  canvas.height = TILE_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    bitmap.close()
    throw new Error('no 2d')
  }
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data
}

/**
 * Mapterhorn planet archive tops out at z12 (~30 m). Regional z13â17 exist
 * only where high-res sources are published (Europe, â¦ â not Namibia).
 * Immersive mesh must NOT nearest-overzoom past native data: that paints
 * flat terraces ("dents de scie") at Spitzkoppe and similar sites.
 */
export const PLANET_DEM_MAX_ZOOM = 12

/**
 * Native DEM tile only. Missing high-z â null; elevationFromCache then
 * bilinear-samples a cached planet parent (see addDemTileKeys).
 * MapLibre's mapterhornSafeDem still nearest-overzooms for the 2D map.
 */
async function resolveDemTileUncached(
  z: number,
  x: number,
  y: number,
): Promise<DemTile | null> {
  const direct = await fetchDemBytesCached(z, x, y)
  if (!direct) return null
  const rgba =
    (await cleanTerrariumRgba(z, x, y, direct)) ?? (await decodeTerrarium(direct))
  return packTerrainElevations(rgba)
}

/** Request z plus planet parents so bilinear fallback always has data. */
// Tile widths shrink with cos(latitude). Match the ground sampling distance
// of the requested equatorial zoom, including the coarse horizon rings.
export function terrainZoomAtLatitude(zoom: number, latitude: number): number {
  if (Math.abs(latitude) < 60) return zoom
  const cos = Math.cos(clamp(latitude, -85, 85) * Math.PI / 180)
  return Math.max(0, zoom + Math.round(Math.log2(cos)))
}

function addDemTileKeys(
  tileKeys: Set<string>,
  lat: number,
  lon: number,
  z: number,
) {
  const add = (zoom: number) => {
    const { x, y } = latLonToTile(lat, lon, zoom)
    tileKeys.add(`${zoom}/${Math.floor(x)}/${Math.floor(y)}`)
  }
  const zoom = terrainZoomAtLatitude(z, lat)
  add(zoom)
  if (zoom > PLANET_DEM_MAX_ZOOM) add(PLANET_DEM_MAX_ZOOM)
  if (zoom > 10) add(10)
}

async function resolveDemTile(
  z: number,
  x: number,
  y: number,
): Promise<DemTile | null> {
  const span = 2 ** z
  x = ((x % span) + span) % span
  const key = `${z}/${x}/${y}`
  // Decoded hit: no byte fetch â count here. Otherwise membership + hit/miss
  // come from fetchDemBytesCached (incl. parent overzoom keys).
  if (decodedDemCache.has(key)) {
    noteDemKey(key, true)
  } else {
    tileSession?.demKeys.add(key)
  }
  let pending = decodedDemCache.get(key)
  if (!pending) {
    pending = resolveDemTileUncached(z, x, y)
    decodedDemCache.set(key, pending)
  }
  return pending
}

/**
 * Bilinear height (m MSL) inside one Terrarium tile.
 * Pixel coords are in [0, TILE_SIZE). The last column/row has no neighbour
 * past the edge — clamp the lerp weight so fx/fy ∈ (TILE_SIZE−1, TILE_SIZE)
 * cannot extrapolate. A coastal step at the tile rim otherwise invents
 * needles (e.g. 200 m cliff → ~400 m spike at fx≈511.999).
 */
export function sampleTerrarium(tile: DemTile, fx: number, fy: number): number {
  const { base, step, samples } = tile
  if (!samples) return base
  // Stay inside the last sampleable cell; never invent past pixel TILE_SIZE-1.
  const x = clamp(fx, 0, TILE_SIZE - 1)
  const y = clamp(fy, 0, TILE_SIZE - 1)
  const x0 = Math.min(Math.floor(x), TILE_SIZE - 2)
  const y0 = Math.min(Math.floor(y), TILE_SIZE - 2)
  const tx = x - x0
  const ty = y - y0
  const i = y0 * TILE_SIZE + x0
  const j = i + TILE_SIZE
  const top = samples[i]! + tx * (samples[i + 1]! - samples[i]!)
  const bottom = samples[j]! + tx * (samples[j + 1]! - samples[j]!)
  return base + step * (top + ty * (bottom - top))
}

/**
 * Square MSL height grid (m) around (lat0, lon0) in the terrain ENU frame,
 * pixel-centre convention, rows north → south. Same Mapterhorn tiles and
 * tile cache as the displayed relief.
 */
export async function sampleDemGridMslM(input: {
  lat0: number
  lon0: number
  extentM: number
  size: number
  zoom?: number
  cancelled?: () => boolean
}): Promise<Float32Array> {
  const z = terrainZoomAtLatitude(input.zoom ?? PLANET_DEM_MAX_ZOOM, input.lat0)
  const n = input.size
  // ENU and Web Mercator are separable here. Each column has one tile X
  // and each row one tile Y, including where the grid crosses the dateline.
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  const columns = new Set<number>()
  const rows = new Set<number>()
  for (let i = 0; i < n; i++) {
    const offset = ((i + 0.5) / n - 0.5) * input.extentM
    const { lat, lon } = enuToLatLon(offset, -offset, input.lat0, input.lon0)
    const { x, y } = latLonToTile(lat, lon, z)
    xs[i] = x
    ys[i] = y
    columns.add(Math.floor(x))
    rows.add(Math.floor(y))
  }
  const checkActive = () => {
    if (input.cancelled?.()) throw new DOMException('Grid no longer needed', 'AbortError')
  }
  const tiles = new Map<number, Map<number, DemTile | null>>()
  const jobs = []
  for (const y of rows) {
    const row = new Map<number, DemTile | null>()
    tiles.set(y, row)
    for (const x of columns) jobs.push({ x, y, row })
  }
  // Leave fetch slots for the visible terrain while it is still sharpening.
  await mapPool(jobs, Math.min(2, activeFetchConcurrency), async ({ x, y, row }) => {
    checkActive()
    row.set(x, await resolveDemTile(z, x, y))
  })
  const out = new Float32Array(n * n)
  let started = performance.now()
  for (let j = 0; j < n; j++) {
    if (performance.now() - started > 3) {
      await yieldToMain()
      started = performance.now()
    }
    checkActive()
    const y = ys[j]!
    const row = tiles.get(Math.floor(y))!
    const fy = (y - Math.floor(y)) * TILE_SIZE
    for (let i = 0; i < n; i++) {
      const x = xs[i]!
      const tx = Math.floor(x)
      const tile = row.get(tx)
      out[j * n + i] = tile ? sampleTerrarium(tile, (x - tx) * TILE_SIZE, fy) : Number.NaN
    }
  }
  return out
}

/** Distance ? DEM zoom: max near tripod, coarser far away. */
export function demZoomForDistance(distM: number): number {
  if (distM < 2_000) return DEM_MAX_ZOOM // 17
  if (distM < TRIPOD_REUSE_RADIUS_M) return 16
  if (distM < 8_000) return 14
  if (distM < 16_000) return 13
  if (distM < 32_000) return 12
  if (distM < 70_000) return 11
  if (distM < 140_000) return 10
  if (distM < 220_000) return 8
  return 7
}

/** Native DEM radius fetched before the preview (spot height + foreground). */
const FIRST_PASS_NATIVE_M = 400

/** Ground distance from (lat0, lon0) to the centre of DEM tile `z/x/y`. */
function demTileDistanceM(key: string, lat0: number, lon0: number): number {
  const [z, x, y] = key.split('/').map(Number) as [number, number, number]
  const n = 2 ** z
  const lon = ((x + 0.5) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI
  const north = (lat - lat0) * 111_320
  const east = (lon - lon0) * 111_320 * Math.cos((lat0 * Math.PI) / 180)
  return Math.hypot(east, north)
}

/** Drop of the sphere below the ENU tangent plane at distance d. */
function earthCurvatureDropM(distM: number): number {
  return (distM * distM) / (2 * EARTH_RADIUS_M)
}

function elevationFromCache(
  lat: number,
  lon: number,
  distM: number,
  cache: Map<string, DemTile | null>,
  fallback: number,
  z = demZoomActive(distM),
): number {
  z = terrainZoomAtLatitude(z, lat)
  const { x, y } = latLonToTile(lat, lon, z)
  const tx = Math.floor(x)
  const ty = Math.floor(y)
  const tile = cache.get(`${z}/${tx}/${ty}`)
  if (!tile) {
    // Fall back through lower zooms already in cache.
    for (let zz = z - 1; zz >= 0; zz--) {
      const scale = 2 ** (zz - z)
      const t = { x: x * scale, y: y * scale }
      const parent = cache.get(`${zz}/${Math.floor(t.x)}/${Math.floor(t.y)}`)
      if (parent) {
        return sampleTerrarium(
          parent,
          (t.x - Math.floor(t.x)) * TILE_SIZE,
          (t.y - Math.floor(t.y)) * TILE_SIZE,
        )
      }
    }
    return fallback
  }
  return sampleTerrarium(tile, (x - tx) * TILE_SIZE, (y - ty) * TILE_SIZE)
}

/**
 * `elevationFromCache` for spatially coherent sweeps: remembers which tile (or
 * cached parent) served the previous sample. Same arithmetic, same result, as
 * long as `cache` does not change during the sweep.
 */
function createSweepElevationSampler(
  cache: Map<string, DemTile | null>,
  fallback: number,
  zoomForDistance = demZoomActive,
): (lat: number, lon: number, distM: number) => number {
  let memoZ = -1
  let memoX = 0
  let memoY = 0
  let memoTile: DemTile | null = null
  let memoScale = 1
  const toTile = createLatLonToTileSweep()
  return (lat, lon, distM) => {
    const z = terrainZoomAtLatitude(zoomForDistance(distM), lat)
    const { x, y } = toTile(lat, lon, z)
    const tx = Math.floor(x)
    const ty = Math.floor(y)
    if (z !== memoZ || tx !== memoX || ty !== memoY) {
      memoZ = z
      memoX = tx
      memoY = ty
      memoScale = 1
      memoTile = cache.get(`${z}/${tx}/${ty}`) ?? null
      if (!memoTile) {
        for (let zz = z - 1; zz >= 0; zz--) {
          const scale = 2 ** (zz - z)
          const parent = cache.get(`${zz}/${Math.floor(x * scale)}/${Math.floor(y * scale)}`)
          if (parent) {
            memoTile = parent
            memoScale = scale
            break
          }
        }
      }
    }
    if (!memoTile) return fallback
    if (memoScale === 1) {
      return sampleTerrarium(memoTile, (x - tx) * TILE_SIZE, (y - ty) * TILE_SIZE)
    }
    const px = x * memoScale
    const py = y * memoScale
    return sampleTerrarium(
      memoTile,
      (px - Math.floor(px)) * TILE_SIZE,
      (py - Math.floor(py)) * TILE_SIZE,
    )
  }
}

const ESRI_TILE_PX = 256
const ESRI_STUB_PROBE = 16_000
const ESRI_MIN_FALLBACK_Z = 7

async function fetchEsriBytes(
  z: number,
  x: number,
  y: number,
): Promise<ArrayBuffer | null> {
  const key = `${z}/${x}/${y}`
  noteEsriKey(key)
  const hit = esriCache.get(key)
  if (hit) return hit
  const pending = (async () => {
    // A never-settling fetch cached in esriCache freezes later builds.
    const tile = await loadTile('esri', `${ESRI}/${z}/${y}/${x}`, { timeoutMs: 20_000 })
    return tile.kind === 'ok' ? tile.bytes : null
  })()
  esriCache.set(key, pending)
  return pending
}

/** Esri gray "Map data not yet available" plates â same detector as MapLibre. */
async function isEsriStubTile(bytes: ArrayBuffer): Promise<boolean> {
  if (bytes.byteLength === 0) return true
  if (bytes.byteLength >= ESRI_STUB_PROBE) return false
  try {
    const bitmap = await createImageBitmap(
      new Blob([bytes], { type: 'image/jpeg' }),
    )
    const canvas = document.createElement('canvas')
    canvas.width = 8
    canvas.height = 8
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) {
      bitmap.close()
      return false
    }
    ctx.drawImage(bitmap, 0, 0, 8, 8)
    bitmap.close()
    const { data } = ctx.getImageData(0, 0, 8, 8)
    let sum = 0
    let sumSq = 0
    const n = data.length / 4
    for (let i = 0; i < data.length; i += 4) {
      const g = (data[i]! + data[i + 1]! + data[i + 2]!) / 3
      sum += g
      sumSq += g * g
    }
    const mean = sum / n
    const variance = sumSq / n - mean * mean
    return mean > 185 && mean < 245 && variance < 90
  } catch {
    return false
  }
}

async function resolveEsriBitmap(
  z: number,
  x: number,
  y: number,
): Promise<ImageBitmap | null> {
  const span = 2 ** z
  x = ((x % span) + span) % span
  const direct = await fetchEsriBytes(z, x, y)
  if (direct && !(await isEsriStubTile(direct))) {
    return createImageBitmap(new Blob([direct], { type: 'image/jpeg' }))
  }

  // Missing tile or gray stub: climb to a real parent and overzoom it.
  for (let parentZ = z - 1; parentZ >= ESRI_MIN_FALLBACK_Z; parentZ--) {
    const shift = z - parentZ
    const parentX = x >> shift
    const parentY = y >> shift
    const parentBytes = await fetchEsriBytes(parentZ, parentX, parentY)
    if (!parentBytes || (await isEsriStubTile(parentBytes))) continue
    const parent = await createImageBitmap(
      new Blob([parentBytes], { type: 'image/jpeg' }),
    )
    try {
      const span = 1 << shift
      const localX = x - (parentX << shift)
      const localY = y - (parentY << shift)
      const srcSize = ESRI_TILE_PX / span
      const canvas = document.createElement('canvas')
      canvas.width = ESRI_TILE_PX
      canvas.height = ESRI_TILE_PX
      const ctx = ortho2d(canvas)
      if (!ctx) return null
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(
        parent,
        localX * srcSize,
        localY * srcSize,
        srcSize,
        srcSize,
        0,
        0,
        ESRI_TILE_PX,
        ESRI_TILE_PX,
      )
      return createImageBitmap(canvas)
    } finally {
      parent.close()
    }
  }
  return null
}

async function paintImageryLayer(
  ctx: CanvasRenderingContext2D,
  size: number,
  lat0: number,
  lon0: number,
  radiusM: number,
  zoom: number,
  clipRadiusM: number,
  signal?: AbortSignal,
  target?: TargetInput,
): Promise<number> {
  // Mercator tiles cover fewer ground metres near the poles. Keep atlas
  // downloads proportional to the displayed ground area.
  zoom = Math.max(0, zoom + Math.min(0, Math.round(Math.log2(Math.cos(lat0 * Math.PI / 180)))))
  const corners = [
    enuToLatLon(-clipRadiusM, -clipRadiusM, lat0, lon0),
    enuToLatLon(clipRadiusM, clipRadiusM, lat0, lon0),
  ]
  const t0 = latLonToTile(corners[0]!.lat, corners[0]!.lon, zoom)
  const t1 = latLonToTile(corners[1]!.lat, corners[1]!.lon, zoom)
  const minX = Math.floor(Math.min(t0.x, t1.x))
  const maxX = Math.floor(Math.max(t0.x, t1.x))
  const minY = Math.floor(Math.min(t0.y, t1.y))
  const maxY = Math.floor(Math.max(t0.y, t1.y))

  let painted = 0
  const jobs: { tx: number; ty: number }[] = []
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      // Only target imagery is clipped to a disc. Other atlases use all four corners.
      if (signal) {
        const dx = Math.max(0, Math.abs(tx + 0.5 - (t0.x + t1.x) / 2) - 0.5)
        const dy = Math.max(0, Math.abs(ty + 0.5 - (t0.y + t1.y) / 2) - 0.5)
        if (Math.hypot(dx, dy) > Math.max(Math.abs(t1.x - t0.x), Math.abs(t1.y - t0.y)) / 2 + 0.02) continue
      }
      jobs.push({ tx, ty })
    }
  }

  await mapPool(jobs, signal ? 4 : activeFetchConcurrency, async ({ tx, ty }) => {
    signal?.throwIfAborted()
    try {
      const bmp = signal ? await targetBitmap(zoom, tx, ty, signal, target) : await resolveEsriBitmap(zoom, tx, ty)
      if (!bmp) return
      const n = 2 ** zoom
      const lonW = (tx / n) * 360 - 180
      const lonE = ((tx + 1) / n) * 360 - 180
      const latN =
        (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI
      const latS =
        (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) /
        Math.PI
      const cosLat = Math.cos((lat0 * Math.PI) / 180)
      const eastW = (lonW - lon0) * 111_320 * cosLat
      const eastE = (lonE - lon0) * 111_320 * cosLat
      const northN = (latN - lat0) * 111_320
      const northS = (latS - lat0) * 111_320
      const x0 = ((eastW + radiusM) / (radiusM * 2)) * size
      const x1 = ((eastE + radiusM) / (radiusM * 2)) * size
      const y0 = ((radiusM - northN) / (radiusM * 2)) * size
      const y1 = ((radiusM - northS) / (radiusM * 2)) * size
      ctx.drawImage(bmp, x0, y0, x1 - x0, y1 - y0)
      bmp.close()
      painted++
    } catch {
      // skip
    }
  })
  if (target?.previewOnly && painted !== jobs.length) target.incomplete = true
  return painted
}

/** Imagery atlases call getImageData (ocean / exposure) â avoid GPU sync stalls. */
function ortho2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently: true })
}

function canvasToTerrainTexture(
  canvas: HTMLCanvasElement,
  opts: {
    anisotropy: number
    mipmaps: boolean
    clamp?: boolean
  },
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  // Mesh / atlas UVs put north at v=0 (canvas top). Default flipY mirrors N/S.
  tex.flipY = false
  tex.anisotropy = opts.anisotropy
  if (opts.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
  }
  if (opts.mipmaps) {
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.generateMipmaps = true
  } else {
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.generateMipmaps = false
  }
  tex.needsUpdate = true
  return tex
}

/** Fast first-paint atlas â coarse Esri only, then upgraded in place. */
async function buildPreviewImageryTexture(
  lat0: number,
  lon0: number,
  radiusM: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    const size = 1024
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = ortho2d(canvas)
    if (!ctx) return null
    ctx.fillStyle = '#6b5a42'
    ctx.fillRect(0, 0, size, size)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 11, radiusM)
    await enhanceOceanPixels(ctx, size)
    return canvasToTerrainTexture(canvas, { anisotropy: 4, mipmaps: true })
  } catch {
    return null
  }
}

/**
 * Near-disc base atlas for the compact 8 km core (~4 m/px @ 4096).
 * Higher zooms still feed nested feet overlays / detail discs.
 */
async function buildImageryTexture(
  lat0: number,
  lon0: number,
  radiusM: number,
  maxSize: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    // Prefer 4096 for ≤16 km cores (~3–8 m/px). Fall back to 2048 if alloc fails.
    const prefer4096 = radiusM <= 16_000 && activeImageryMaxZoom >= 16
    let size = Math.min(maxSize, prefer4096 ? 4096 : 2048)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    let ctx = ortho2d(canvas)
    if (!ctx || canvas.width !== size) {
      size = 2048
      canvas.width = size
      canvas.height = size
      ctx = ortho2d(canvas)
    }
    if (!ctx) return null

    ctx.fillStyle = '#6b5a42'
    ctx.fillRect(0, 0, size, size)

    // Coarse base first so empty atlas never stays solid fill brown.
    const maxZ = activeImageryMaxZoom
    const layers: Array<{ z: number; clipM: number }> = [
      { z: 12, clipM: radiusM },
      { z: 13, clipM: radiusM },
      { z: 14, clipM: radiusM },
      { z: 15, clipM: radiusM },
      { z: 16, clipM: Math.min(radiusM, 4_000) },
      { z: 17, clipM: Math.min(radiusM, 2_000) },
    ]
    for (const layer of layers) {
      if (layer.z > maxZ) continue
      await paintImageryLayer(
        ctx,
        size,
        lat0,
        lon0,
        radiusM,
        layer.z,
        layer.clipM,
      )
    }
    await enhanceOceanPixels(ctx, size)
    await liftImageryExposure(ctx, size, 0.12)
    // No mips on the core atlas — cliff UVs were picking blurry levels.
    // (DEM hillshade bake on 4096² killed the WebGL context — do NOT restore.)
    return canvasToTerrainTexture(canvas, { anisotropy: 16, mipmaps: false })
  } catch {
    return null
  }
}

/** Mid-ground nested atlas (14 km) â summit second-plan ridges ~7 m/px. */
async function buildMidDetailImageryTexture(
  lat0: number,
  lon0: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    const radiusM = MID_DETAIL_RADIUS_M
    // Prefer 4096 (~7 m/px); fall back to 2048 if allocation fails.
    let size = 4096
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    let ctx = ortho2d(canvas)
    if (!ctx || canvas.width !== size) {
      size = 2048
      canvas.width = size
      canvas.height = size
      ctx = ortho2d(canvas)
    }
    if (!ctx) return null
    ctx.fillStyle = '#6b5a42'
    ctx.fillRect(0, 0, size, size)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 12, radiusM)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 13, radiusM)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 14, radiusM)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 15, radiusM)
    await paintImageryLayer(
      ctx,
      size,
      lat0,
      lon0,
      radiusM,
      16,
      Math.min(radiusM, 6_000),
    )
    await paintImageryLayer(
      ctx,
      size,
      lat0,
      lon0,
      radiusM,
      17,
      Math.min(radiusM, 3_000),
    )
    await enhanceOceanPixels(ctx, size)
    return canvasToTerrainTexture(canvas, {
      anisotropy: 16,
      mipmaps: true,
      clamp: true,
    })
  } catch {
    return null
  }
}

/** Wide nested atlas (32 km) â island context at ~16 m/px. */
async function buildWideDetailImageryTexture(
  lat0: number,
  lon0: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    const radiusM = WIDE_DETAIL_RADIUS_M
    let size = 4096
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    let ctx = ortho2d(canvas)
    if (!ctx || canvas.width !== size) {
      size = 2048
      canvas.width = size
      canvas.height = size
      ctx = ortho2d(canvas)
    }
    if (!ctx) return null
    ctx.fillStyle = '#6b5a42'
    ctx.fillRect(0, 0, size, size)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 11, radiusM)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 12, radiusM)
    await paintImageryLayer(ctx, size, lat0, lon0, radiusM, 13, radiusM)
    await paintImageryLayer(
      ctx,
      size,
      lat0,
      lon0,
      radiusM,
      14,
      Math.min(radiusM, 14_000),
    )
    await enhanceOceanPixels(ctx, size)
    await liftImageryExposure(ctx, size, 0.14)
    return canvasToTerrainTexture(canvas, {
      anisotropy: 12,
      mipmaps: true,
      clamp: true,
    })
  } catch {
    return null
  }
}

/**
 * Foreground atlases mixed onto the near mesh. Must reach the ridges that fill
 * a 16 mm Mirador FOV (~1â3 km), not just the 110â480 m feet discs.
 */
const NEAR_RADIUS_M = 3_200
const ULTRA_NEAR_RADIUS_M = 1_100

async function buildForegroundImageryTexture(
  lat0: number,
  lon0: number,
  radiusM: number,
  maxSize: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    let size = maxSize
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    let ctx = ortho2d(canvas)
    if (!ctx || canvas.width !== size) {
      size = 2048
      canvas.width = size
      canvas.height = size
      ctx = ortho2d(canvas)
    }
    if (!ctx) return null
    ctx.fillStyle = '#6b5a42'
    ctx.fillRect(0, 0, size, size)
    const maxZ = activeImageryMaxZoom
    const layers = [13, 15, 16, IMAGERY_MAX_ZOOM]
      .map((z) => Math.min(z, maxZ))
      .filter((z, i, arr) => z >= 10 && arr.indexOf(z) === i)
      .sort((a, b) => a - b)
    for (const z of layers) {
      await paintImageryLayer(ctx, size, lat0, lon0, radiusM, z, radiusM)
    }
    // No mipmaps â grazing cliff UVs were sampling blurry mips.
    return canvasToTerrainTexture(canvas, {
      anisotropy: 16,
      mipmaps: false,
      clamp: true,
    })
  } catch {
    return null
  }
}

async function buildRingImageryTexture(
  lat0: number,
  lon0: number,
  radiusM: number,
  zooms: number[],
  atlasSize?: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    const size = atlasSize ?? (radiusM > 150_000 ? 1536 : 2048)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = ortho2d(canvas)
    if (!ctx) return null
    ctx.fillStyle = '#5a6a4a'
    ctx.fillRect(0, 0, size, size)
    const sorted = [...zooms].sort((a, b) => a - b)
    for (const z of sorted) {
      await paintImageryLayer(ctx, size, lat0, lon0, radiusM, z, radiusM)
    }
    // Real Esri pixels â shadow lift so mid/far LOD matches near readability.
    await enhanceOceanPixels(ctx, size)
    // Keep far rings readable without blowing a white horizon band.
    await liftImageryExposure(ctx, size, radiusM > 80_000 ? 0.18 : 0.14)
    return canvasToTerrainTexture(canvas, { anisotropy: 8, mipmaps: true })
  } catch {
    return null
  }
}

// Fine phases reduce stereographic pan tears without offscreen parking.
// Keep index-order refine (no global sort) — worst-first + mid/wide densify
// OOMed/hung the immersive load on res 1200 / 960 discs.
export const EDGE_PHASES_DEG = [20, 10, 5, 2.5, 1.25, 0.6, 0.35, 0.2]
const MAX_TERRAIN_EXTRA_VERTS = 750_000
// A 70 cm edge under a 1 m tripod spans up to 39°. Even at preview
// quality keep short edges angularly narrow around the projection pole.
const MIN_EDGE_LEN_M = 0.7
const NEAR_EDGE_COS = Math.cos(5 * Math.PI / 180)
const MICRO_EDGE_M = 0.025

function edgeCos(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const la = Math.hypot(ax, ay, az)
  const lb = Math.hypot(bx, by, bz)
  if (la < 1e-8 || lb < 1e-8) return 1
  return Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / (la * lb)))
}

/**
 * Eye-relative edge needs a split for stereographic densify.
 * Uses 3D length (not XZ-only) so near-vertical silhouette edges still refine.
 */
export function terrainEdgeNeedsSplit(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  phaseDeg: number,
  dyWorld: number,
): boolean {
  const len = Math.hypot(bx - ax, by - ay, bz - az)
  if (len < MICRO_EDGE_M) return false
  const cosLimit = Math.cos((phaseDeg * Math.PI) / 180)
  const cos = edgeCos(ax, ay, az, bx, by, bz)
  if (len < MIN_EDGE_LEN_M) return cos < Math.min(cosLimit, NEAR_EDGE_COS)
  if (cos < cosLimit) return true
  if (phaseDeg > 1.25) return false
  const horiz = Math.hypot(bx - ax, bz - az)
  return dyWorld > 4 && horiz > 9
}

/**
 * Split edges that cover too much angle from the tripod, and steep
 * treads that read as stairs. The new point bisects the angle — a
 * geometric midpoint leaves the near half just as wide.
 */
export type RefinedTerrain = {
  positions: Float32Array
  uvs: Float32Array
  indices: Uint32Array
}

/** Main-thread slice before yielding back to rendering / input. */
const REFINE_SLICE_MS = 12

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel()
    ch.port1.onmessage = () => {
      ch.port1.close()
      ch.port2.close()
      resolve()
    }
    ch.port2.postMessage(null)
  })
}

/**
 * Same splits, same vertex order as the original synchronous pass, but
 * float64 typed buffers + numeric edge keys (no per-edge tuples / strings),
 * and the work is sliced so the page keeps rendering. Returns null if
 * `cancelled()` flips while yielding.
 */
export async function refineTerrainEdges(
  srcPos: Float32Array,
  srcUv: Float32Array,
  srcIdx: number[] | Uint32Array,
  sampleY: (east: number, north: number) => number,
  cancelled: () => boolean = () => false,
  maxExtraVertices = MAX_TERRAIN_EXTRA_VERTS,
  opts?: {
    /** Edges shared with faces outside `srcIdx`: splitting them opens T-cracks. */
    frozenEdge?: (i: number, j: number) => boolean
    /** Stop before the phases finer than this. */
    minPhaseDeg?: number
    /** Final square grid, ordered as in fillNearGrid. Preview patches omit this. */
    gridResolution?: number
  },
): Promise<RefinedTerrain | null> {
  const frozenEdge = opts?.frozenEdge
  const minPhaseDeg = opts?.minPhaseDeg ?? 0
  const srcVerts = srcPos.length / 3
  const vertCap = srcVerts + maxExtraVertices
  // Use bounded heights for angular subdivision only. Feeding a cliff's
  // full height back into each pass can exhaust the global vertex budget.
  const resolution = opts?.gridResolution
  const measured = resolution ? new Float32Array(maxExtraVertices) : null
  // The shared-edge cache remains readable after the vertex budget is spent.
  const pos = new Float64Array(vertCap * 3)
  const uv = new Float64Array(vertCap * 2)
  pos.set(srcPos)
  uv.set(srcUv)
  let nVerts = srcVerts
  let indices = srcIdx instanceof Uint32Array ? srcIdx : Uint32Array.from(srcIdx)
  let sliceStart = performance.now()

  // Give prominent summits a vertex before the global angular budget runs
  // out. A coarse saddle can hide a second summit next to a higher grid node,
  // so allow one higher neighbour. Ignore flat areas and ordinary slopes.
  if (resolution && measured) {
    const row = resolution + 1
    const offsets = [-row - 1, -row, -row + 1, -1, 1, row - 1, row, row + 1]
    const peaks = new Map<number, { x: number; n: number; y: number; u: number; v: number }>()
    for (let j = 1; j < resolution; j++) {
      if (performance.now() - sliceStart > REFINE_SLICE_MS) {
        await yieldToMain()
        if (cancelled()) return null
        sliceStart = performance.now()
      }
      for (let i = 1; i < resolution && peaks.size < maxExtraVertices; i++) {
        const id = j * row + i
        const h = pos[id * 3 + 1]!
        let higher = 0, drop = 0
        for (const offset of offsets) {
          const dy = h - pos[(id + offset) * 3 + 1]!
          if (dy < 0 && ++higher > 1) break
          drop = Math.max(drop, dy)
        }
        if (higher > 1 || drop < 4) continue
        const x0 = pos[id * 3]!, n0 = -pos[id * 3 + 2]!
        const step = pos[(id + 1) * 3]! - x0
        let x = x0, n = n0, y = h
        // Search at one fifth of a cell, then one twentieth (0.5 m on
        // the high quality grid). Overlap coarse samples on narrow crests.
        const coarse = step / 5
        for (let spacing = coarse; spacing >= coarse / 4; spacing /= 4) {
          const cx = x, cn = n
          const radius = spacing === coarse ? 4 : 5
          for (let dz = -radius; dz <= radius; dz++) {
            for (let dx = -radius; dx <= radius; dx++) {
              const e = cx + dx * spacing, north = cn + dz * spacing
              if (Math.abs(e - x0) >= step || Math.abs(north - n0) >= step) continue
              const height = sampleY(e, north)
              if (!Number.isFinite(height) || height <= y) continue
              x = e
              n = north
              y = height
            }
          }
        }
        // A search that just ran up a slope to the edge of its window
        // did not find a summit. Leave it to the next grid node.
        if (y <= h || Math.max(Math.abs(x - x0), Math.abs(n - n0)) > step * 0.9) continue
        const col = x < x0 ? i - 1 : i, line = n < n0 ? j - 1 : j
        const base = line * row + col
        // Keep the new vertex strictly inside one triangle. A vertex exactly
        // on a shared edge would require splitting its neighbour as well.
        const edge = 0.005
        let u = Math.max(edge, Math.min(1 - edge, (x - pos[base * 3]!) / step))
        let v = Math.max(edge, Math.min(1 - edge, (n + pos[base * 3 + 2]!) / step))
        const upper = u + v > 1
        if (Math.abs(u + v - 1) < edge) {
          const shift = (1 + (upper ? edge : -edge) - u - v) / 2
          u += shift
          v += shift
        }
        x = pos[base * 3]! + u * step
        n = -pos[base * 3 + 2]! + v * step
        y = sampleY(x, n)
        const face = (line * resolution + col) * 6 + (upper ? 3 : 0)
        if (!Number.isFinite(y) || y <= h || y <= (peaks.get(face)?.y ?? -Infinity)) continue
        peaks.set(face, { x, n, y, u: (col + u) / resolution, v: 1 - (line + v) / resolution })
      }
    }
    if (peaks.size) {
      const next = new Uint32Array(indices.length + peaks.size * 6)
      next.set(indices)
      let end = indices.length
      for (const [face, peak] of peaks) {
        const a = indices[face]!, b = indices[face + 1]!, c = indices[face + 2]!
        const m = nVerts++
        pos.set([peak.x, peak.y, -peak.n], m * 3)
        uv.set([peak.u, peak.v], m * 2)
        measured[m - srcVerts] = peak.y
        next[face + 2] = m
        next.set([b, c, m, c, a, m], end)
        end += 6
      }
      indices = next
    }
  }
  let wake = new Uint8Array(indices.length / 3)

  // No vertex moves during refinement. A face that survives a pass can
  // sleep until the first finer phase that would split one of its edges.
  // Cache one byte per triangle, never a second copy of the mesh.
  const limits = EDGE_PHASES_DEG.map(deg => Math.cos(deg * Math.PI / 180))
  const steepPhase = EDGE_PHASES_DEG.findIndex(deg => deg <= 1.25)
  // Adjacent faces repeatedly use the same eye distances. Bound the scratch
  // storage independently of mesh resolution. Collisions only evict an entry.
  const tags = new Uint32Array(8192)
  const lengths = new Float64Array(tags.length)
  const eyeDistance = (id: number, x: number, y: number, z: number) => {
    const slot = id & (tags.length - 1)
    if (tags[slot] !== id + 1) {
      tags[slot] = id + 1
      lengths[slot] = Math.hypot(x, y, z)
    }
    return lengths[slot]!
  }
  const firstSplit = (i: number, j: number, phase: number): number => {
    if (frozenEdge?.(i, j)) return limits.length
    const ax = pos[i * 3]!, ay = pos[i * 3 + 1]!, az = pos[i * 3 + 2]!
    const bx = pos[j * 3]!, by = pos[j * 3 + 1]!, bz = pos[j * 3 + 2]!
    const y0 = ay - TRIPOD_HEIGHT_M, y1 = by - TRIPOD_HEIGHT_M
    const length = Math.hypot(bx - ax, y1 - y0, bz - az)
    if (length < MICRO_EDGE_M) return limits.length
    const la = eyeDistance(i, ax, y0, az), lb = eyeDistance(j, bx, y1, bz)
    const cos = la < 1e-8 || lb < 1e-8 ? 1 :
      Math.min(1, Math.max(-1, (ax * bx + y0 * y1 + az * bz) / (la * lb)))
    if (length < MIN_EDGE_LEN_M && cos >= NEAR_EDGE_COS) return limits.length
    const stop = Math.abs(ay - by) > 4 && Math.hypot(bx - ax, bz - az) > 9
      ? Math.max(steepPhase, phase) : limits.length
    while (phase < stop && !(cos < limits[phase]!)) phase++
    return phase
  }

  const bisectT = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): number => {
    let lo = 0.04
    let hi = 0.96
    for (let step = 0; step < 8; step += 1) {
      const t = (lo + hi) * 0.5
      const mx = ax + (bx - ax) * t
      const my = ay + (by - ay) * t
      const mz = az + (bz - az) * t
      const ca = edgeCos(ax, ay, az, mx, my, mz)
      const cb = edgeCos(mx, my, mz, bx, by, bz)
      if (ca < cb) hi = t
      else lo = t
    }
    return (lo + hi) * 0.5
  }

  const keyStride = vertCap + 3

  for (let phase = 0; phase < EDGE_PHASES_DEG.length; phase++) {
    if (nVerts >= vertCap || EDGE_PHASES_DEG[phase]! < minPhaseDeg) break
    // Within a phase a face that kept all three edges keeps them on the next
    // pass too (positions and threshold are fixed), so only the faces the
    // previous pass wrote need another look.
    let scan: number[] | null = null
    for (let pass = 0; pass < 6; pass += 1) {
      if (nVerts >= vertCap) break
      const mid = new Map<number, number>()
      const midpoint = (i: number, j: number): number => {
        const key = i < j ? i * keyStride + j : j * keyStride + i
        const found = mid.get(key)
        if (found != null) return found
        if (nVerts >= vertCap) return -1
        const ax = pos[i * 3]!
        const ay = pos[i * 3 + 1]! - TRIPOD_HEIGHT_M
        const az = pos[i * 3 + 2]!
        const bx = pos[j * 3]!
        const by = pos[j * 3 + 1]! - TRIPOD_HEIGHT_M
        const bz = pos[j * 3 + 2]!
        const t = bisectT(ax, ay, az, bx, by, bz)
        const east = ax + (bx - ax) * t
        const z = az + (bz - az) * t
        const north = -z
        const y0 = pos[i * 3 + 1]!
        const y1 = pos[j * 3 + 1]!
        const yLin = y0 + (y1 - y0) * t
        const yDem = sampleY(east, north)
        const parent = Math.acos(edgeCos(ax, ay, az, bx, by, bz))
        let y = yLin
        let lo = 0
        let hi = 1
        for (let step = 0; step < 6; step += 1) {
          const k = (lo + hi) * 0.5
          const yt = yLin + (yDem - yLin) * k
          const my = yt - TRIPOD_HEIGHT_M
          const ca = Math.acos(edgeCos(ax, ay, az, east, my, z))
          const cb = Math.acos(edgeCos(bx, by, bz, east, my, z))
          if (ca < parent * 0.72 && cb < parent * 0.72) {
            y = yt
            lo = k
          } else {
            hi = k
          }
        }
        const n = nVerts
        if (measured) measured[n - srcVerts] = Number.isFinite(yDem) ? yDem : y
        pos[n * 3] = east
        pos[n * 3 + 1] = y
        pos[n * 3 + 2] = z
        uv[n * 2] = uv[i * 2]! + (uv[j * 2]! - uv[i * 2]!) * t
        uv[n * 2 + 1] = uv[i * 2 + 1]! + (uv[j * 2 + 1]! - uv[i * 2 + 1]!) * t
        nVerts += 1
        mid.set(key, n)
        return n
      }
      // Most distant faces never split. Only stage changed faces, then copy
      // contiguous unchanged runs directly into the exact-sized index buffer.
      const offsets: number[] = []
      const ends: number[] = []
      const replacements: number[] = []
      const scanCount = scan ? scan.length : indices.length / 3
      for (let s = 0; s < scanCount; s++) {
        if ((s & 0x3ff) === 0 && performance.now() - sliceStart > REFINE_SLICE_MS) {
          await yieldToMain()
          if (cancelled()) return null
          sliceStart = performance.now()
        }
        const t = scan ? scan[s]! : s * 3
        if (wake[t / 3]! > phase) continue
        const a = indices[t]!
        const b = indices[t + 1]!
        const c = indices[t + 2]!
        const pAB = firstSplit(a, b, phase)
        const pBC = firstSplit(b, c, phase)
        const pCA = firstSplit(c, a, phase)
        const nextPhase = Math.min(pAB, pBC, pCA)
        if (nextPhase > phase) {
          wake[t / 3] = nextPhase
          continue
        }
        const ab = pAB === phase ? midpoint(a, b) : -1
        const bc = pBC === phase ? midpoint(b, c) : -1
        const ca = pCA === phase ? midpoint(c, a) : -1
        const mask = (ab >= 0 ? 1 : 0) | (bc >= 0 ? 2 : 0) | (ca >= 0 ? 4 : 0)
        if (mask === 0) continue
        offsets.push(t)
        if (mask === 7) replacements.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
        else if (mask === 1) replacements.push(a, ab, c, ab, b, c)
        else if (mask === 2) replacements.push(a, b, bc, a, bc, c)
        else if (mask === 4) replacements.push(a, b, ca, ca, b, c)
        else if (mask === 3) replacements.push(a, ab, c, ab, b, bc, ab, bc, c)
        else if (mask === 5) replacements.push(a, ab, ca, ab, b, c, ab, c, ca)
        else replacements.push(a, b, bc, a, bc, ca, bc, c, ca)
        ends.push(replacements.length)
      }
      if (!offsets.length) break
      const next = new Uint32Array(indices.length + replacements.length - 3 * offsets.length)
      const nextWake = new Uint8Array(next.length / 3)
      const written: number[] = []
      let read = 0
      let write = 0
      let split = 0
      for (let n = 0; n < offsets.length; n++) {
        const offset = offsets[n]!
        if (read < offset) {
          next.set(indices.subarray(read, offset), write)
          nextWake.set(wake.subarray(read / 3, offset / 3), write / 3)
          write += offset - read
        }
        read = offset + 3
        while (split < ends[n]!) {
          written.push(write)
          next[write++] = replacements[split++]!
          next[write++] = replacements[split++]!
          next[write++] = replacements[split++]!
        }
        if ((n & 4095) === 0 && performance.now() - sliceStart > REFINE_SLICE_MS) {
          await yieldToMain()
          if (cancelled()) return null
          sliceStart = performance.now()
        }
      }
      next.set(indices.subarray(read), write)
      nextWake.set(wake.subarray(read / 3), write / 3)
      wake = nextWake
      indices = next
      scan = written
    }
  }

  if (measured) {
    for (let i = srcVerts; i < nVerts; i++) pos[i * 3 + 1] = measured[i - srcVerts]!
  }
  return {
    positions: Float32Array.from(pos.subarray(0, nVerts * 3)),
    uvs: Float32Array.from(uv.subarray(0, nVerts * 2)),
    indices,
  }
}

/** Grid cells each side of the spot densified before the preview is shown. */
const PREVIEW_REFINE_CELLS = 64
const PREVIEW_REFINE_EXTRA_VERTS = 60_000
/** Coarse phases only: the full refine brings the fine ones a few seconds later. */
const PREVIEW_REFINE_MIN_PHASE_DEG = 2.5

/** Square of grid cells around the spot, in grid cell coordinates. */
function spotWindow(resolution: number, cells: number) {
  const mid = Math.floor(resolution / 2)
  const k = Math.min(cells, mid, resolution - mid)
  return { c0: mid - k, k, w: 2 * k + 1 }
}

/** Near-grid faces outside the spot window, in grid order. */
export function gridFacesOutsideSpot(
  indices: Uint32Array,
  resolution: number,
  cells = PREVIEW_REFINE_CELLS,
): Uint32Array {
  const { c0, k } = spotWindow(resolution, cells)
  const out = new Uint32Array(indices.length - 4 * k * k * 6)
  let write = 0
  let read = 0
  for (let j = c0; j < c0 + 2 * k; j++) {
    const start = (j * resolution + c0) * 6
    out.set(indices.subarray(read, start), write)
    write += start - read
    read = start + 2 * k * 6
  }
  out.set(indices.subarray(read), write)
  return out
}

export type SpotPatch = RefinedTerrain & {
  /** Grid vertex of each window vertex; the patch appends midpoints after them. */
  gridVertex: Uint32Array
  /** Patch vertices on the window rim, shared with the outer faces. */
  rim: Uint32Array
}

/**
 * Stereo edge densify of the cells around the spot only. The raw grid puts
 * a few faces right under the tripod that span most of the sphere; under the
 * stereographic warp they cross the sky as straight panels until the full
 * refine lands. Edges on the window rim stay whole: the outer faces
 * (`gridFacesOutsideSpot`) share them.
 */
export async function refineGridAroundSpot(
  positions: Float32Array,
  uvs: Float32Array,
  resolution: number,
  sampleY: (east: number, north: number) => number,
  cancelled: () => boolean = () => false,
  cells = PREVIEW_REFINE_CELLS,
  minPhaseDeg = PREVIEW_REFINE_MIN_PHASE_DEG,
): Promise<SpotPatch | null> {
  const row = resolution + 1
  const { c0, k, w } = spotWindow(resolution, cells)
  const gridVertex = new Uint32Array(w * w)
  const rim: number[] = []
  const onRim = new Uint8Array(w * w)
  const localPos = new Float32Array(w * w * 3)
  const localUv = new Float32Array(w * w * 2)
  for (let lj = 0; lj < w; lj++) {
    for (let li = 0; li < w; li++) {
      const g = (c0 + lj) * row + c0 + li
      const l = lj * w + li
      gridVertex[l] = g
      if (li === 0 || lj === 0 || li === w - 1 || lj === w - 1) {
        rim.push(l)
        onRim[l] = 1
      }
      localPos.set(positions.subarray(g * 3, g * 3 + 3), l * 3)
      localUv.set(uvs.subarray(g * 2, g * 2 + 2), l * 2)
    }
  }
  const localIdx = new Uint32Array(4 * k * k * 6)
  for (let lj = 0; lj < 2 * k; lj++) {
    for (let li = 0; li < 2 * k; li++) {
      const a = lj * w + li
      const b = a + 1
      const c = a + w
      const d = c + 1
      localIdx.set([a, b, c, b, d, c], (lj * 2 * k + li) * 6)
    }
  }
  const refined = await refineTerrainEdges(
    localPos,
    localUv,
    localIdx,
    sampleY,
    cancelled,
    PREVIEW_REFINE_EXTRA_VERTS,
    // Midpoints index past w*w and are never on the rim.
    { frozenEdge: (i, j) => onRim[i] === 1 && onRim[j] === 1, minPhaseDeg },
  )
  if (!refined) return null
  return { ...refined, gridVertex, rim: Uint32Array.from(rim) }
}

const ADAPT_EXTRA_VERTS = 220_000
// Pitch-down puts mid-cliff cells on-screen — reach past the old 280 m bubble.
const ADAPT_REACH_M = 520
const TRIPOD_STABLE_RADIUS_M = 12
const DETAIL_FADE_MS = 600
const ADAPT_COS = Math.cos((1.25 * Math.PI) / 180)
// The adaptive pass measures from the actual eye, including low tripods.
const ADAPT_NEAR_COS = Math.cos(9 * Math.PI / 180)
const ADAPT_MIN_EDGE2 = 0.42
const ADAPT_CELL_M = 64
/**
 * Base faces per GPU index chunk. ANGLE (D3D11 / Metal) re-copies a whole
 * buffer on every bufferSubData, so a refine frame costs the size of each
 * buffer it touches, not the bytes it writes (4 M faces: +16 ms GPU per edit).
 */
export const ADAPT_CHUNK_TRIS = 196_608
/**
 * Faces farther than this from the origin share one index buffer that only
 * a walk outrunning the region reload would ever edit.
 */
export const ADAPT_STATIC_BEYOND_M = TRIPOD_REUSE_RADIUS_M + ADAPT_REACH_M
const ADAPT_PATCH_MIN_VERTS = 16_384

export type AdaptiveRefine = {
  /** True while this eye position still has refinement work queued. */
  adapt: (ex: number, ey: number, ez: number) => boolean
  surfaceY: (east: number, north: number) => number | undefined
  /** Midpoints added by the last `adapt` call. */
  lastAdded: () => number
  /** Index chunks + patch child meshes added under the host. */
  dispose: () => void
}

const NOOP_REFINE: AdaptiveRefine = {
  adapt: () => false,
  surfaceY: () => undefined,
  lastAdded: () => 0,
  dispose: () => {},
}

/**
 * Keep splitting edges that become wide once the camera leaves the spot.
 * The base vertices stay static on the GPU. Base faces are spread over
 * spatial index chunks (retiring a face rewrites one small chunk) and every
 * new face lands in a separate, growable patch mesh under `host`.
 */
export async function createAdaptiveRefine(
  host: THREE.Mesh,
  radiusM: number,
  sampleY?: (east: number, north: number) => number,
  cancelled: () => boolean = () => false,
): Promise<AdaptiveRefine> {
  const geometry = host.geometry
  const tightPos = geometry.getAttribute('position').array as Float32Array
  const tightUv = geometry.getAttribute('uv').array as Float32Array
  const tightNor = geometry.getAttribute('normal').array as Float32Array
  const tightIndex = geometry.getIndex()
  if (!tightIndex || tightIndex.count === 0) return NOOP_REFINE
  const srcIndex = tightIndex.array

  const baseVerts = tightPos.length / 3
  const maxVerts = baseVerts + ADAPT_EXTRA_VERTS
  const baseTris = srcIndex.length / 3
  // One midpoint produces at most four new faces (two per adjacent face).
  const maxTris = baseTris + ADAPT_EXTRA_VERTS * 4

  // CPU topology of base + refined faces. Base chunks upload views of it.
  const posBuf = new Float32Array(maxVerts * 3)
  const uvBuf = new Float32Array(maxVerts * 2)
  const norBuf = new Float32Array(maxVerts * 3)
  posBuf.set(tightPos)
  uvBuf.set(tightUv)
  norBuf.set(tightNor)
  // Midpoints append past baseVerts, so these views never change.
  geometry.setAttribute('position', new THREE.BufferAttribute(posBuf.subarray(0, baseVerts * 3), 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvBuf.subarray(0, baseVerts * 2), 2))
  geometry.setAttribute('normal', new THREE.BufferAttribute(norBuf.subarray(0, baseVerts * 3), 3))
  let vertCount = baseVerts

  const indexBuf = new Uint32Array(maxTris * 3)
  const alive = new Uint8Array(maxTris)
  alive.fill(1, 0, baseTris)
  let triCount = baseTris

  const gridN = Math.ceil((radiusM * 2) / ADAPT_CELL_M) + 1
  const gridOrigin = -radiusM
  const buckets: number[][] = new Array(gridN * gridN)
  for (let i = 0; i < buckets.length; i += 1) buckets[i] = []
  const cenX = new Float32Array(maxTris)
  const cenZ = new Float32Array(maxTris)
  const maxEdge = new Float32Array(maxTris)

  const clampCell = (v: number) => (v < 0 ? 0 : v >= gridN ? gridN - 1 : v)

  const edgeBucket = (a: number, b: number) => {
    const x = (posBuf[a * 3]! + posBuf[b * 3]!) * 0.5
    const z = (posBuf[a * 3 + 2]! + posBuf[b * 3 + 2]!) * 0.5
    return clampCell(Math.floor((z - gridOrigin) / ADAPT_CELL_M)) * gridN
      + clampCell(Math.floor((x - gridOrigin) / ADAPT_CELL_M))
  }

  const measure = (id: number) => {
    const o = id * 3
    const ia = indexBuf[o]! * 3
    const ib = indexBuf[o + 1]! * 3
    const ic = indexBuf[o + 2]! * 3
    const ax = posBuf[ia]!
    const ay = posBuf[ia + 1]!
    const az = posBuf[ia + 2]!
    const bx = posBuf[ib]!
    const by = posBuf[ib + 1]!
    const bz = posBuf[ib + 2]!
    const cx = posBuf[ic]!
    const cy = posBuf[ic + 1]!
    const cz = posBuf[ic + 2]!
    cenX[id] = (ax + bx + cx) / 3
    cenZ[id] = (az + bz + cz) / 3
    const ab =
      (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (bz - az) * (bz - az)
    const bc =
      (cx - bx) * (cx - bx) + (cy - by) * (cy - by) + (cz - bz) * (cz - bz)
    const ca =
      (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy) + (az - cz) * (az - cz)
    maxEdge[id] = Math.sqrt(Math.max(ab, bc, ca))
    const minX = Math.min(ax, bx, cx)
    const maxX = Math.max(ax, bx, cx)
    const minZ = Math.min(az, bz, cz)
    const maxZ = Math.max(az, bz, cz)
    let i0 = clampCell(Math.floor((minX - gridOrigin) / ADAPT_CELL_M))
    let i1 = clampCell(Math.floor((maxX - gridOrigin) / ADAPT_CELL_M))
    let j0 = clampCell(Math.floor((minZ - gridOrigin) / ADAPT_CELL_M))
    let j1 = clampCell(Math.floor((maxZ - gridOrigin) / ADAPT_CELL_M))
    // Cropped search bounds must still include all three edge midpoints.
    if (i1 - i0 > 5 || j1 - j0 > 5) {
      buckets[edgeBucket(ia / 3, ib / 3)]!.push(id)
      buckets[edgeBucket(ib / 3, ic / 3)]!.push(id)
      buckets[edgeBucket(ic / 3, ia / 3)]!.push(id)
    }
    if (i1 - i0 > 5) {
      const mid = (i0 + i1) >> 1
      i0 = Math.max(0, mid - 2)
      i1 = Math.min(gridN - 1, mid + 2)
    }
    if (j1 - j0 > 5) {
      const mid = (j0 + j1) >> 1
      j0 = Math.max(0, mid - 2)
      j1 = Math.min(gridN - 1, mid + 2)
    }
    for (let j = j0; j <= j1; j += 1) {
      const row = j * gridN
      for (let i = i0; i <= i1; i += 1) buckets[row + i]!.push(id)
    }
  }

  /** Base-face pass in 5 ms main-thread slices; false once cancelled. */
  const forEachFace = async (body: (id: number) => void): Promise<boolean> => {
    let started = performance.now()
    for (let id = 0; id < baseTris; id += 1) {
      body(id)
      if ((id & 2047) === 0 && performance.now() - started > 5) {
        await yieldToMain()
        if (cancelled()) return false
        started = performance.now()
      }
    }
    return true
  }

  // Balanced spatial index chunks: kd-split the centroid grid on face counts.
  // Faces out of walking reach (2D box beyond ADAPT_STATIC_BEYOND_M) stay out.
  // Partitioning reads the source order; base faces are then renumbered chunk
  // by chunk so every chunk index is a view of indexBuf.
  const STATIC_CELL = 0xffffffff
  const faceCell = new Uint32Array(baseTris)
  const stride = gridN + 1
  const prefix = new Uint32Array(stride * stride)
  let staticFaces = 0
  const classified = await forEachFace((id) => {
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    let sumX = 0
    let sumZ = 0
    for (let k = 0; k < 3; k += 1) {
      const v = srcIndex[id * 3 + k]! * 3
      const x = posBuf[v]!
      const z = posBuf[v + 2]!
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
      sumX += x
      sumZ += z
    }
    const dx = Math.max(minX, -maxX, 0)
    const dz = Math.max(minZ, -maxZ, 0)
    if (dx * dx + dz * dz > ADAPT_STATIC_BEYOND_M * ADAPT_STATIC_BEYOND_M) {
      faceCell[id] = STATIC_CELL
      staticFaces += 1
      return
    }
    const ci = clampCell(Math.floor((sumX / 3 - gridOrigin) / ADAPT_CELL_M))
    const cj = clampCell(Math.floor((sumZ / 3 - gridOrigin) / ADAPT_CELL_M))
    faceCell[id] = cj * gridN + ci
    prefix[(cj + 1) * stride + ci + 1] += 1
  })
  if (!classified) return NOOP_REFINE
  for (let j = 1; j < stride; j += 1) {
    for (let i = 1; i < stride; i += 1) {
      prefix[j * stride + i] +=
        prefix[(j - 1) * stride + i]! + prefix[j * stride + i - 1]! - prefix[(j - 1) * stride + i - 1]!
    }
  }
  const rectFaces = (i0: number, j0: number, i1: number, j1: number) =>
    prefix[(j1 + 1) * stride + i1 + 1]! - prefix[j0 * stride + i1 + 1]!
    - prefix[(j1 + 1) * stride + i0]! + prefix[j0 * stride + i0]!
  const cellChunk = new Uint16Array(gridN * gridN)
  let chunkCount = 0
  const rects: Array<[number, number, number, number]> = [[0, 0, gridN - 1, gridN - 1]]
  while (rects.length > 0) {
    const [i0, j0, i1, j1] = rects.pop()!
    const n = rectFaces(i0, j0, i1, j1)
    if (n === 0) continue
    if (n <= ADAPT_CHUNK_TRIS || (i0 === i1 && j0 === j1)) {
      for (let j = j0; j <= j1; j += 1) cellChunk.fill(chunkCount, j * gridN + i0, j * gridN + i1 + 1)
      chunkCount += 1
      continue
    }
    const alongI = i1 - i0 >= j1 - j0
    let lo = alongI ? i0 : j0
    let hi = (alongI ? i1 : j1) - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const left = alongI ? rectFaces(i0, j0, mid, j1) : rectFaces(i0, j0, i1, mid)
      if (left * 2 >= n) hi = mid
      else lo = mid + 1
    }
    if (alongI) rects.push([i0, j0, lo, j1], [lo + 1, j0, i1, j1])
    else rects.push([i0, j0, i1, lo], [i0, lo + 1, i1, j1])
  }
  // Meshes of one material draw in creation order: nearest chunk first keeps
  // the early depth rejection a single front-to-back mesh had.
  const chunkDist = new Float64Array(chunkCount)
  const chunkN = new Uint32Array(chunkCount)
  const ranked = await forEachFace((id) => {
    const cell = faceCell[id]!
    if (cell === STATIC_CELL) return
    let sumX = 0
    let sumZ = 0
    for (let k = 0; k < 3; k += 1) {
      const v = srcIndex[id * 3 + k]! * 3
      sumX += posBuf[v]!
      sumZ += posBuf[v + 2]!
    }
    const c = cellChunk[cell]!
    chunkDist[c] += Math.hypot(sumX / 3, sumZ / 3)
    chunkN[c] += 1
  })
  if (!ranked) return NOOP_REFINE
  const rank = new Uint16Array(chunkCount)
  Array.from({ length: chunkCount }, (_, c) => c)
    .sort((a, b) => chunkDist[a]! / chunkN[a]! - chunkDist[b]! / chunkN[b]!)
    .forEach((c, r) => {
      rank[c] = r
    })
  for (let k = 0; k < cellChunk.length; k += 1) cellChunk[k] = rank[cellChunk[k]!]!
  // The static chunk is the farthest, so it draws last.
  const staticChunk = staticFaces > 0 ? chunkCount++ : -1
  const chunkOfCell = (cell: number) => (cell === STATIC_CELL ? staticChunk : cellChunk[cell]!)
  const chunkStart = new Uint32Array(chunkCount + 1)
  const counted = await forEachFace((id) => {
    chunkStart[chunkOfCell(faceCell[id]!) + 1] += 1
  })
  if (!counted) return NOOP_REFINE
  for (let c = 0; c < chunkCount; c += 1) chunkStart[c + 1] += chunkStart[c]!
  const cursor = chunkStart.slice(0, chunkCount)
  const chunkOf = new Uint16Array(baseTris)
  const renumbered = await forEachFace((src) => {
    const c = chunkOfCell(faceCell[src]!)
    const id = cursor[c]!
    cursor[c] = id + 1
    chunkOf[id] = c
    indexBuf[id * 3] = srcIndex[src * 3]!
    indexBuf[id * 3 + 1] = srcIndex[src * 3 + 1]!
    indexBuf[id * 3 + 2] = srcIndex[src * 3 + 2]!
  })
  if (!renumbered) return NOOP_REFINE
  if (!(await forEachFace(measure))) return NOOP_REFINE

  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  const sharedSphere = geometry.boundingSphere!
  const childMeshes: THREE.Mesh[] = []
  const addChild = (g: THREE.BufferGeometry, name: string) => {
    g.boundingSphere = sharedSphere.clone()
    const m = new THREE.Mesh(g, host.material)
    m.name = name
    m.frustumCulled = false
    m.renderOrder = host.renderOrder
    m.matrixAutoUpdate = false
    host.add(m)
    childMeshes.push(m)
    return m
  }
  // Patch: every refined face, with its own copies of the vertices it uses.
  const toPatch = new Int32Array(maxVerts).fill(-1)
  let patchPos = new Float32Array(0)
  let patchUv = new Float32Array(0)
  let patchNor = new Float32Array(0)
  let patchIdx = new Uint32Array(0)
  let patchVerts = 0
  let patchUploadedVerts = 0
  let patchUploadedTris = 0
  let patchFresh = false
  const patchKills: number[] = []
  let patchMesh: THREE.Mesh | null = null

  const growPatch = (needVerts: number, needTris: number) => {
    if (needVerts * 3 <= patchPos.length && needTris * 3 <= patchIdx.length) return
    const capV = Math.max(ADAPT_PATCH_MIN_VERTS, (patchPos.length / 3) * 2, needVerts)
    const capT = Math.max(ADAPT_PATCH_MIN_VERTS * 2, (patchIdx.length / 3) * 2, needTris)
    const pos = new Float32Array(capV * 3)
    const uv = new Float32Array(capV * 2)
    const nor = new Float32Array(capV * 3)
    const idx = new Uint32Array(capT * 3)
    pos.set(patchPos.subarray(0, patchVerts * 3))
    uv.set(patchUv.subarray(0, patchVerts * 2))
    nor.set(patchNor.subarray(0, patchVerts * 3))
    idx.set(patchIdx.subarray(0, (triCount - baseTris) * 3))
    patchPos = pos
    patchUv = uv
    patchNor = nor
    patchIdx = idx
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    g.setIndex(new THREE.BufferAttribute(idx, 1))
    g.setDrawRange(0, (triCount - baseTris) * 3)
    if (!patchMesh) {
      patchMesh = addChild(g, 'local-terrain-patch')
    } else {
      g.boundingSphere = sharedSphere.clone()
      const old = patchMesh.geometry
      patchMesh.geometry = g
      old.dispose()
    }
    // Only a resize during a split guarantees a fresh GPU buffer. Three can
    // upload the initial empty patch before the first adapt() (e.g. during a pan).
    patchFresh = triCount > baseTris
    patchKills.length = 0
  }

  const patchVert = (v: number): number => {
    const found = toPatch[v]!
    if (found >= 0) return found
    const p = patchVerts
    patchVerts += 1
    toPatch[v] = p
    patchPos[p * 3] = posBuf[v * 3]!
    patchPos[p * 3 + 1] = posBuf[v * 3 + 1]!
    patchPos[p * 3 + 2] = posBuf[v * 3 + 2]!
    patchUv[p * 2] = uvBuf[v * 2]!
    patchUv[p * 2 + 1] = uvBuf[v * 2 + 1]!
    patchNor[p * 3] = norBuf[v * 3]!
    patchNor[p * 3 + 1] = norBuf[v * 3 + 1]!
    patchNor[p * 3 + 2] = norBuf[v * 3 + 2]!
    return p
  }

  // Patch right after the host (nearest chunk), before the farther chunks.
  growPatch(ADAPT_PATCH_MIN_VERTS, ADAPT_PATCH_MIN_VERTS * 2)
  const chunkAttrs = Array.from({ length: chunkCount }, (_, c) => {
    const attr = new THREE.BufferAttribute(indexBuf.subarray(chunkStart[c]! * 3, chunkStart[c + 1]! * 3), 1)
    if (c === 0) {
      geometry.setIndex(attr)
      geometry.setDrawRange(0, Infinity)
    } else {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', geometry.getAttribute('position'))
      g.setAttribute('uv', geometry.getAttribute('uv'))
      g.setAttribute('normal', geometry.getAttribute('normal'))
      g.setIndex(attr)
      addChild(g, c === staticChunk ? 'local-terrain-static' : 'local-terrain-chunk')
    }
    return attr
  })
  const chunkTouched = new Uint8Array(chunkCount)
  const touchedChunks: number[] = []

  // Only on terrain teardown: chunks share the host's vertex buffers.
  const dispose = () => {
    for (const m of childMeshes.splice(0)) {
      m.removeFromParent()
      m.geometry.dispose()
    }
    patchMesh = null
  }

  const rel = (i: number, ex: number, ey: number, ez: number) =>
    [posBuf[i * 3]! - ex, posBuf[i * 3 + 1]! - ey, posBuf[i * 3 + 2]! - ez] as const

  const edgeLen2 = (i: number, j: number) => {
    const dx = posBuf[i * 3]! - posBuf[j * 3]!
    const dy = posBuf[i * 3 + 1]! - posBuf[j * 3 + 1]!
    const dz = posBuf[i * 3 + 2]! - posBuf[j * 3 + 2]!
    return dx * dx + dy * dy + dz * dz
  }

  const segNear = (
    i: number,
    j: number,
    ex: number,
    ey: number,
    ez: number,
    reach2: number,
  ) => {
    const [ax, ay, az] = rel(i, ex, ey, ez)
    const [bx, by, bz] = rel(j, ex, ey, ez)
    const abx = bx - ax
    const aby = by - ay
    const abz = bz - az
    const ab2 = abx * abx + aby * aby + abz * abz
    let t = ab2 < 1e-8 ? 0 : -(ax * abx + ay * aby + az * abz) / ab2
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const dx = ax + abx * t
    const dy = ay + aby * t
    const dz = az + abz * t
    return dx * dx + dy * dy + dz * dz <= reach2
  }

  const bisectT = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ) => {
    const abx = bx - ax
    const aby = by - ay
    const abz = bz - az
    const ab2 = abx * abx + aby * aby + abz * abz
    let closest = 0.5
    if (ab2 > 1e-8) {
      closest = -(ax * abx + ay * aby + az * abz) / ab2
      const dx = ax + abx * closest
      const dy = ay + aby * closest
      const dz = az + abz * closest
      if (dx * dx + dy * dy + dz * dz < 4) {
        return Math.min(0.92, Math.max(0.08, closest))
      }
    }
    let lo = 0.04
    let hi = 0.96
    for (let step = 0; step < 8; step += 1) {
      const t = (lo + hi) * 0.5
      const mx = ax + (bx - ax) * t
      const my = ay + (by - ay) * t
      const mz = az + (bz - az) * t
      const ca = edgeCos(ax, ay, az, mx, my, mz)
      const cb = edgeCos(mx, my, mz, bx, by, bz)
      if (ca < cb) hi = t
      else lo = t
    }
    return (lo + hi) * 0.5
  }

  let pending = true
  let lastX = Number.NaN
  let lastY = Number.NaN
  let lastZ = Number.NaN
  let lastAdded = 0
  const seen = new Uint32Array(maxTris)
  let adaptStamp = 1
  let scanGen = 1
  let cellCursor = 0
  let bucketCursor = 0
  const cellIds: number[] = []
  const candIds: number[] = []
  const candCos: number[] = []

  // Only new patch vertices move. Protect the entire fan of adjacent faces,
  // including the opposite corner across the split edge. Subsequent splits
  // can only shrink this footprint in XZ.
  // Parents precede their children, so a split during a fade follows the
  // moving edge even if the parent's transition stops on approach.
  const fades: {
    vertex: number; left: number; right: number; fraction: number
    detail: number; stop2: number; elapsed: number
  }[] = []
  let lastFrame = 0
  const advanceDetail = (ex: number, ez: number, now: number) => {
    const dt = Math.min(80, now - lastFrame)
    lastFrame = now
    let keep = 0
    let first = Infinity, last = -1
    for (const fade of fades) {
      const i = fade.vertex * 3
      const dx = posBuf[i]! - ex, dz = posBuf[i + 2]! - ez
      // Commit the current height on a fast approach. Never rewind on retreat.
      if (dx * dx + dz * dz <= fade.stop2) continue
      fade.elapsed += dt
      const t = Math.min(1, fade.elapsed / DETAIL_FADE_MS)
      const left = posBuf[fade.left * 3 + 1]!
      const right = posBuf[fade.right * 3 + 1]!
      const y = left + (right - left) * fade.fraction + fade.detail * t * t * (3 - 2 * t)
      const p = toPatch[fade.vertex]! * 3 + 1
      patchPos[p] = posBuf[i + 1] = y
      first = Math.min(first, p)
      last = Math.max(last, p)
      if (t < 1) fades[keep++] = fade
    }
    fades.length = keep
    if (last >= 0 && patchMesh) {
      const attr = patchMesh.geometry.getAttribute('position') as THREE.BufferAttribute
      attr.addUpdateRange(first, last - first + 1)
      attr.needsUpdate = true
    }
  }

  const adapt = (ex: number, ey: number, ez: number) => {
    lastAdded = 0
    const frameStart = performance.now()
    advanceDetail(ex, ez, frameStart)
    const scanDeadline = frameStart + 0.7
    const splitDeadline = frameStart + 1.8
    const moved =
      !Number.isFinite(lastX) ||
      (ex - lastX) * (ex - lastX) + (ez - lastZ) * (ez - lastZ) > 0.16 ||
      Math.abs(ey - lastY) > 0.35
    if (!pending && !moved) return fades.length > 0
    const travelX = ex - lastX, travelZ = ez - lastZ
    if (moved) {
      lastX = ex
      lastY = ey
      lastZ = ez
      pending = true
    }
    if (vertCount >= maxVerts - 16 || triCount >= maxTris - 16) {
      pending = false
      return fades.length > 0
    }

    const reach2 = ADAPT_REACH_M * ADAPT_REACH_M
    if (moved) {
      scanGen = (adaptStamp += 1)
      if (scanGen === 0xffffffff) {
        seen.fill(0)
        scanGen = adaptStamp = 1
      }
      cellIds.length = 0
      candIds.length = 0
      candCos.length = 0
      cellCursor = 0
      bucketCursor = 0
      const i0 = clampCell(
        Math.floor((ex - ADAPT_REACH_M - gridOrigin) / ADAPT_CELL_M),
      )
      const i1 = clampCell(
        Math.floor((ex + ADAPT_REACH_M - gridOrigin) / ADAPT_CELL_M),
      )
      const j0 = clampCell(
        Math.floor((ez - ADAPT_REACH_M - gridOrigin) / ADAPT_CELL_M),
      )
      const j1 = clampCell(
        Math.floor((ez + ADAPT_REACH_M - gridOrigin) / ADAPT_CELL_M),
      )
      for (let j = j0; j <= j1; j += 1) {
        const row = j * gridN
        for (let i = i0; i <= i1; i += 1) cellIds.push(row + i)
      }
      // Look one cell ahead while walking. The foreground pass below still
      // handles projection-critical edges under the eye before this scan.
      const travel = Math.hypot(travelX, travelZ)
      const lead = travel > 0.4 && travel < ADAPT_CELL_M ? 48 / travel : 0
      const focusX = lead ? ex + travelX * lead : ex
      const focusZ = lead ? ez + travelZ * lead : ez
      const cellDistance2 = (id: number) => {
        const dx = gridOrigin + (id % gridN + 0.5) * ADAPT_CELL_M - focusX
        const dz = gridOrigin + (Math.floor(id / gridN) + 0.5) * ADAPT_CELL_M - focusZ
        return dx * dx + dz * dz
      }
      cellIds.sort((a, b) => cellDistance2(a) - cellDistance2(b))
    }

    // Walking restarts the scan. A coarse face near the eye can span the
    // projection pole before the usual 128-candidate scan reaches it.
    const queueForeground = (id: number) => {
      if (!alive[id] || seen[id] === scanGen) return
      const dx = cenX[id]! - ex
      const dz = cenZ[id]! - ez
      const edge = maxEdge[id]!
      if (edge < MICRO_EDGE_M || dx * dx + dz * dz > 49 * edge * edge) return
      const o = 3 * id
      const a = rel(indexBuf[o]!, ex, ey, ez)
      const b = rel(indexBuf[o + 1]!, ex, ey, ez)
      const c = rel(indexBuf[o + 2]!, ex, ey, ez)
      const cos = Math.min(edgeCos(...a, ...b), edgeCos(...b, ...c), edgeCos(...c, ...a))
      if (cos >= ADAPT_NEAR_COS) return
      seen[id] = scanGen
      candIds.push(id)
      candCos.push(cos)
      return candIds.length - 1
    }
    if (moved) {
      const cell = (v: number) => clampCell(Math.floor((v - gridOrigin) / ADAPT_CELL_M))
      for (let j = cell(ez - 4); j <= cell(ez + 4); j++) {
        for (let i = cell(ex - 4); i <= cell(ex + 4); i++) {
          for (const id of buckets[j * gridN + i]!) queueForeground(id)
        }
      }
    }

    while (cellCursor < cellIds.length && candIds.length < 128 && performance.now() < scanDeadline) {
      const bucket = buckets[cellIds[cellCursor]!]!
      const limit = bucket.length
      let n = bucketCursor
      for (; n < limit; n += 1) {
        if (candIds.length >= 128 || ((n & 31) === 0 && performance.now() >= scanDeadline)) break
        const id = bucket[n]!
        if (alive[id] === 0 || seen[id] === scanGen) continue
        seen[id] = scanGen
        const dx = cenX[id]! - ex
        const dz = cenZ[id]! - ez
        const d2 = dx * dx + dz * dz
        const edge = maxEdge[id]!
        const reachEdge = ADAPT_REACH_M + edge
        if (d2 > reachEdge * reachEdge) continue
        if (edge * edge < d2 * 0.0036) continue
        const o = id * 3
        const a = indexBuf[o]!
        const b = indexBuf[o + 1]!
        const c = indexBuf[o + 2]!
        let worst = 1
        const consider = (p: number, q: number) => {
          const length2 = edgeLen2(p, q)
          if (length2 < MICRO_EDGE_M ** 2) return
          if (!segNear(p, q, ex, ey, ez, reach2)) return
          const [ax, ay, az] = rel(p, ex, ey, ez)
          const [bx, by, bz] = rel(q, ex, ey, ez)
          const cos = edgeCos(ax, ay, az, bx, by, bz)
          if (length2 < ADAPT_MIN_EDGE2 && cos >= ADAPT_NEAR_COS) return
          if (cos < worst) worst = cos
        }
        consider(a, b)
        consider(b, c)
        consider(c, a)
        if (worst < ADAPT_COS) {
          candIds.push(id)
          candCos.push(worst)
        }
      }
      if (n >= limit) {
        cellCursor += 1
        bucketCursor = 0
      } else {
        bucketCursor = n
        break
      }
    }

    if (candIds.length === 0) {
      pending = cellCursor < cellIds.length
      return pending || fades.length > 0
    }

    const order = candIds.map((_, index) => index)
    order.sort((p, q) => candCos[p]! - candCos[q]!)
    // Revisit oversized children before moving on to distant detail. Otherwise
    // the eye can cross a coarse face before the next bucket scan reaches it.
    let k = 0
    const budget = Math.min(64, maxVerts - vertCount, maxTris - triCount)
    const failed = new Set<number>()
    let added = 0

    const midpoint = (i: number, j: number): number => {
      const [ax, ay, az] = rel(i, ex, ey, ez)
      const [bx, by, bz] = rel(j, ex, ey, ez)
      const t = bisectT(ax, ay, az, bx, by, bz)
      const east = posBuf[i * 3]! + (posBuf[j * 3]! - posBuf[i * 3]!) * t
      const z = posBuf[i * 3 + 2]! + (posBuf[j * 3 + 2]! - posBuf[i * 3 + 2]!) * t
      const y0 = posBuf[i * 3 + 1]!
      const y1 = posBuf[j * 3 + 1]!
      // Start on the old surface, even when a finer height is available.
      const y = y0 + (y1 - y0) * t
      const n = vertCount
      vertCount += 1
      posBuf[n * 3] = east
      posBuf[n * 3 + 1] = y
      posBuf[n * 3 + 2] = z
      uvBuf[n * 2] = uvBuf[i * 2]! + (uvBuf[j * 2]! - uvBuf[i * 2]!) * t
      uvBuf[n * 2 + 1] =
        uvBuf[i * 2 + 1]! + (uvBuf[j * 2 + 1]! - uvBuf[i * 2 + 1]!) * t
      norBuf[n * 3] = norBuf[i * 3]! + (norBuf[j * 3]! - norBuf[i * 3]!) * t
      norBuf[n * 3 + 1] = norBuf[i * 3 + 1]! + (norBuf[j * 3 + 1]! - norBuf[i * 3 + 1]!) * t
      norBuf[n * 3 + 2] = norBuf[i * 3 + 2]! + (norBuf[j * 3 + 2]! - norBuf[i * 3 + 2]!) * t
      added += 1
      return n
    }

    const emit = (a: number, b: number, c: number) => {
      if (triCount >= maxTris) return
      const id = triCount
      triCount += 1
      const o = id * 3
      indexBuf[o] = a
      indexBuf[o + 1] = b
      indexBuf[o + 2] = c
      alive[id] = 1
      measure(id)
      const slot = id - baseTris
      growPatch(patchVerts + 3, slot + 1)
      patchIdx[slot * 3] = patchVert(a)
      patchIdx[slot * 3 + 1] = patchVert(b)
      patchIdx[slot * 3 + 2] = patchVert(c)
      const candidate = queueForeground(id)
      if (candidate !== undefined) {
        let at = k
        while (at < order.length && candCos[order[at]!]! < candCos[candidate]!) at++
        order.splice(at, 0, candidate)
      }
    }

    const kill = (id: number) => {
      alive[id] = 0
      const o = id * 3
      indexBuf[o + 1] = indexBuf[o]!
      indexBuf[o + 2] = indexBuf[o]!
      if (id < baseTris) {
        const c = chunkOf[id]!
        chunkAttrs[c]!.addUpdateRange((id - chunkStart[c]!) * 3, 3)
        if (!chunkTouched[c]) {
          chunkTouched[c] = 1
          touchedChunks.push(c)
        }
      } else {
        const lo = (id - baseTris) * 3
        patchIdx[lo + 1] = patchIdx[lo]!
        patchIdx[lo + 2] = patchIdx[lo]!
        if (!patchFresh) patchKills.push(lo)
      }
    }

    while (k < order.length && added < budget) {
      if (k > 0 && performance.now() >= splitDeadline) break
      const id = candIds[order[k++]!]!
      if (alive[id] === 0) continue
      const o = id * 3
      const a = indexBuf[o]!
      const b = indexBuf[o + 1]!
      const c = indexBuf[o + 2]!
      if (vertCount >= maxVerts || triCount + 4 > maxTris) break
      let first = -1
      let second = -1
      let opposite = -1
      let worst = ADAPT_COS
      const consider = (p: number, q: number, other: number) => {
        const length2 = edgeLen2(p, q)
        if (length2 < MICRO_EDGE_M ** 2 || !segNear(p, q, ex, ey, ez, reach2)) return
        const cosine = edgeCos(...rel(p, ex, ey, ez), ...rel(q, ex, ey, ez))
        if (length2 < ADAPT_MIN_EDGE2 && cosine >= ADAPT_NEAR_COS) return
        if (cosine < worst) {
          first = p
          second = q
          opposite = other
          worst = cosine
        }
      }
      consider(a, b, c)
      consider(b, c, a)
      consider(c, a, b)
      if (first < 0) {
        failed.add(id)
        continue
      }
      // Commit both sides of the edge within the same frame and budget.
      const m = midpoint(first, second)
      let neighbor = opposite
      for (const other of buckets[edgeBucket(first, second)]!) {
        if (other === id || !alive[other]) continue
        const offset = other * 3
        let third = -1
        for (let k = 0; k < 3; k++) {
          if (indexBuf[offset + k] === second && indexBuf[offset + (k + 1) % 3] === first)
            third = indexBuf[offset + (k + 2) % 3]!
        }
        if (third < 0) continue
        neighbor = third
        kill(other)
        emit(second, m, third)
        emit(m, first, third)
        break
      }
      emit(first, m, opposite)
      emit(m, second, opposite)
      kill(id)
      if (sampleY) {
        const x = posBuf[m * 3]!, z = posBuf[m * 3 + 2]!
        const span = (v: number) => Math.hypot(posBuf[v * 3]! - x, posBuf[v * 3 + 2]! - z)
        const a = span(first), b = span(second)
        const stop = TRIPOD_STABLE_RADIUS_M + Math.max(a, b, span(opposite), span(neighbor))
        if ((x - ex) ** 2 + (z - ez) ** 2 > stop * stop) {
          // Transfer the DEM's deviation from its own edge, not its offset
          // from a coarser mesh. This preserves peaks and gullies at any scale.
          const fraction = a + b > 0 ? a / (a + b) : 0.5
          const center = sampleY(x, -z)
          const left = sampleY(posBuf[first * 3]!, -posBuf[first * 3 + 2]!)
          const right = sampleY(posBuf[second * 3]!, -posBuf[second * 3 + 2]!)
          const detail = center - (left + (right - left) * fraction)
          // With missing samples follow the parent edge through its fade.
          fades.push({
            vertex: m, left: first, right: second, fraction,
            detail: Number.isFinite(detail) ? detail : 0,
            stop2: stop * stop, elapsed: 0,
          })
        }
      }
    }

    let write = 0
    for (let k = 0; k < candIds.length; k += 1) {
      const id = candIds[k]!
      if (alive[id] === 0 || failed.has(id)) continue
      candIds[write] = id
      candCos[write] = candCos[k]!
      write += 1
    }
    candIds.length = write
    candCos.length = write

    if (added > 0 && cellCursor >= cellIds.length && candIds.length === 0) {
      cellCursor = 0
      bucketCursor = 0
    }

    if (added > 0) {
      for (const c of touchedChunks) {
        chunkAttrs[c]!.needsUpdate = true
        chunkTouched[c] = 0
      }
      touchedChunks.length = 0
      const patchTris = triCount - baseTris
      const patchGeometry = patchMesh?.geometry
      if (patchGeometry) {
        if (!patchFresh) {
          const pos = patchGeometry.getAttribute('position') as THREE.BufferAttribute
          const uv = patchGeometry.getAttribute('uv') as THREE.BufferAttribute
          const nor = patchGeometry.getAttribute('normal') as THREE.BufferAttribute
          const idx = patchGeometry.getIndex()!
          const newVerts = patchVerts - patchUploadedVerts
          pos.addUpdateRange(patchUploadedVerts * 3, newVerts * 3)
          uv.addUpdateRange(patchUploadedVerts * 2, newVerts * 2)
          nor.addUpdateRange(patchUploadedVerts * 3, newVerts * 3)
          for (const lo of patchKills) idx.addUpdateRange(lo, 3)
          idx.addUpdateRange(patchUploadedTris * 3, (patchTris - patchUploadedTris) * 3)
          pos.needsUpdate = true
          uv.needsUpdate = true
          nor.needsUpdate = true
          idx.needsUpdate = true
        }
        patchFresh = false
        patchKills.length = 0
        patchUploadedVerts = patchVerts
        patchUploadedTris = patchTris
        patchGeometry.setDrawRange(0, patchTris * 3)
      }
    }
    lastAdded = added
    pending = cellCursor < cellIds.length || candIds.length > 0
    return pending || fades.length > 0
  }

  // Reuse the spatial index for the tripod only. The DEM can differ from
  // the visible triangle by more than eye height on steep, coarse terrain.
  const surfaceY = (x: number, north: number) => {
    const z = -north
    const col = Math.floor((x - gridOrigin) / ADAPT_CELL_M)
    const row = Math.floor((z - gridOrigin) / ADAPT_CELL_M)
    if (col < 0 || col >= gridN || row < 0 || row >= gridN) return
    for (const id of buckets[row * gridN + col]!) {
      if (!alive[id]) continue
      const a = indexBuf[id * 3]! * 3
      const b = indexBuf[id * 3 + 1]! * 3
      const c = indexBuf[id * 3 + 2]! * 3
      const ax = posBuf[a]!, az = posBuf[a + 2]!
      const bx = posBuf[b]! - ax, bz = posBuf[b + 2]! - az
      const cx = posBuf[c]! - ax, cz = posBuf[c + 2]! - az
      const det = bx * cz - bz * cx
      if (det === 0) continue
      const u = ((x - ax) * cz - (z - az) * cx) / det
      const v = ((z - az) * bx - (x - ax) * bz) / det
      if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue
      return (1 - u - v) * posBuf[a + 1]! + u * posBuf[b + 1]! + v * posBuf[c + 1]!
    }
  }

  return { adapt, surfaceY, lastAdded: () => lastAdded, dispose }
}

/** Mild exposure lift on far ortho (keeps hue â no blue wash). */
async function processAtlasRows(
  ctx: CanvasRenderingContext2D,
  size: number,
  process: (pixels: Uint8ClampedArray) => void,
): Promise<void> {
  let started = performance.now()
  for (let y = 0; y < size; y += 32) {
    const band = ctx.getImageData(0, y, size, Math.min(32, size - y))
    process(band.data)
    ctx.putImageData(band, 0, y)
    if (performance.now() - started > 5) {
      await yieldToMain()
      started = performance.now()
    }
  }
}

async function liftImageryExposure(
  ctx: CanvasRenderingContext2D,
  size: number,
  lift = 0.22,
): Promise<void> {
  await processAtlasRows(ctx, size, d => {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]!
      const g = d[i + 1]!
      const b = d[i + 2]!
      // Lift shadows more than highlights so dark ocean/ortho stays readable.
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      const t = lift * (1 - lum) * (1 - lum)
      d[i] = Math.min(255, r + (255 - r) * t)
      d[i + 1] = Math.min(255, g + (255 - g) * t)
      d[i + 2] = Math.min(255, b + (255 - b) * t)
    }
  })
}

/**
 * Open-ocean Esri tiles crush to near-black in mid/far atlases. Lift dark,
 * cool pixels toward a readable sea tone without inventing inland water.
 */
export function enhanceOceanPixelData(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!
    const g = data[i + 1]!
    const b = data[i + 2]!
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    // Strict sea only â loose "cool+dark" painted basalt ridges blue.
    const seaBlue = b > r + 12 && b > g + 8
    if (lum >= 0.13 || !seaBlue) continue
    const targetR = 58
    const targetG = 96
    const targetB = 118
    const w = 0.55 * (1 - lum / 0.13)
    data[i] = Math.round(r + (targetR - r) * w)
    data[i + 1] = Math.round(g + (targetG - g) * w)
    data[i + 2] = Math.round(b + (targetB - b) * w)
  }
}

export function enhanceOceanPixels(
  ctx: CanvasRenderingContext2D,
  size: number,
): Promise<void> {
  return processAtlasRows(ctx, size, enhanceOceanPixelData)
}


/**
 * One curved DEM annulus. Square grid over outer diameter; cells fully inside
 * inner radius are skipped (no z-fight with nearer rings / near disc).
 */
async function buildTerrainLodRing(input: {
  lat: number
  lon: number
  baseElev: number
  cache: Map<string, DemTile | null>
  ring: TerrainLodRing
  previewZoom?: number
  renderOrder: number
}): Promise<{
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  dispose: () => void
  tiles: number
}> {
  const { ring, cache } = input
  const radiusM = ring.outerM
  const resolution = ring.resolution
  const fallbackZooms = input.previewZoom ? [] : [10, 9, 8, 7]

  const tileKeys = new Set<string>()
  const addKey = (east: number, north: number, forceZ?: number) => {
    const dist = Math.hypot(east, north)
    if (dist < ring.innerM * 0.8) return
    if (dist > ring.outerM * 1.02) return
    const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
    const z = forceZ ?? input.previewZoom ?? demZoomActive(dist)
    addDemTileKeys(tileKeys, lat, lon, z)
  }

  let sliceStarted = performance.now()
  for (let j = 0; j <= resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i <= resolution; i++) {
      const east = -radiusM + (i / resolution) * radiusM * 2
      const north = -radiusM + (j / resolution) * radiusM * 2
      addKey(east, north)
    }
  }
  const step = Math.max(1, Math.floor(resolution / 20))
  for (let j = 0; j <= resolution; j += step) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i <= resolution; i += step) {
      const east = -radiusM + (i / resolution) * radiusM * 2
      const north = -radiusM + (j / resolution) * radiusM * 2
      for (const z of fallbackZooms) addKey(east, north, z)
    }
  }

  const missing = [...tileKeys].filter((key) => !cache.has(key))
  await mapPool(missing, activeFetchConcurrency, async (key) => {
    const parts = key.split('/')
    const tile = await resolveDemTile(
      Number(parts[0]),
      Number(parts[1]),
      Number(parts[2]),
    )
    cache.set(key, tile)
  })

  const vertCount = (resolution + 1) * (resolution + 1)
  const positions = new Float32Array(vertCount * 3)
  const uvs = new Float32Array(vertCount * 2)
  const indices: number[] = []
  let missingHeight: Uint8Array | undefined
  let sampleRing = createSweepElevationSampler(cache, NaN)

  for (let j = 0; j <= resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      // Sibling rings may have populated the cache while we yielded.
      sampleRing = createSweepElevationSampler(cache, NaN)
      sliceStarted = performance.now()
    }
    for (let i = 0; i <= resolution; i++) {
      const u = i / resolution
      const v = j / resolution
      const east = -radiusM + u * radiusM * 2
      const north = -radiusM + v * radiusM * 2
      const dist = Math.hypot(east, north)
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      // An uncovered ocean tile is at MSL. Using the tripod altitude here
      // lifts whole offshore patches above the sea mesh at mountain viewpoints.
      const sample = sampleRing(lat, lon, dist)
      const elev = Number.isFinite(sample) ? sample : 0
      // The visual ocean fallback must never count as a measured elevation.
      if (!Number.isFinite(sample) && dist <= radiusM && dist >= ring.innerM - 3 * radiusM / resolution) {
        missingHeight ??= new Uint8Array(vertCount)
        missingHeight[j * (resolution + 1) + i] = 1
      }
      // Curvature: sphere sits below the ENU tangent plane â critical past ~20 km.
      const h =
        (elev - input.baseElev) * VERTICAL_EXAGGERATION - earthCurvatureDropM(dist)
      const idx = j * (resolution + 1) + i
      positions[idx * 3] = east
      positions[idx * 3 + 1] = h
      positions[idx * 3 + 2] = -north
      uvs[idx * 2] = u
      uvs[idx * 2 + 1] = 1 - v
    }
  }

  const inner2 = ring.innerM * ring.innerM
  for (let j = 0; j < resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i < resolution; i++) {
      const a = j * (resolution + 1) + i
      const b = a + 1
      const c = a + (resolution + 1)
      const d = c + 1
      const ax = positions[a * 3]!
      const az = positions[a * 3 + 2]!
      const bx = positions[b * 3]!
      const bz = positions[b * 3 + 2]!
      const cx = positions[c * 3]!
      const cz = positions[c * 3 + 2]!
      const dx = positions[d * 3]!
      const dz = positions[d * 3 + 2]!
      const maxR2 = Math.max(
        ax * ax + az * az,
        bx * bx + bz * bz,
        cx * cx + cz * cz,
        dx * dx + dz * dz,
      )
      if (maxR2 < inner2) continue
      indices.push(a, b, c, b, d, c)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  computeVertexNormalsExact(geometry)

  geometry.userData.missingHeight = missingHeight
  const texture = await buildRingImageryTexture(
    input.lat,
    input.lon,
    radiusM,
    shiftImageryZooms(ring.imageryZooms),
    ring.atlasSize,
  )
  // Exact same material recipe as the near disc (only DEM/ortho resolution differs).
  const material = new THREE.MeshBasicMaterial({
    color: texture ? 0xffffff : 0xc4a574,
    map: texture ?? null,
    // FrontSide — DoubleSide on overlapping LOD/detail layers = glass shards.
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  })
  material.userData.isOrthoTerrain = true
  attachSatelliteCorrection(material)
  // Overlap bands ? hard outer*0.995 left black gaps between LOD rings on pan.
  attachRadiusBandDiscard(material, ring.innerM * 0.88, ring.outerM)
  attachOffshoreImageryRepair(material, input.baseElev)
  attachOrthoSlopeShade(material)
  // Match sky stereographic â terrain without stel = yellow disk + sea shards.
  attachStelProjector(material, { terrainSafe: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.name = `terrain-lod-${ring.name}`
  mesh.renderOrder = input.renderOrder

  return {
    mesh,
    material,
    tiles: missing.filter((k) => cache.get(k)).length,
    dispose: () => {
      geometry.dispose()
      material.dispose()
      texture?.dispose()
    },
  }
}

/**
 * High-res DEM+ortho annulus outside the previous layer. Full stacked discs
 * over the near mesh z-fought into glass shards on cliff pans.
 */
async function buildDetailTerrainDisc(input: {
  lat: number
  lon: number
  baseElev: number
  cache: Map<string, DemTile | null>
  radiusM: number
  /** Skip quads fully inside this radius (annulus, not a stacked disc). */
  innerRadiusM: number
  resolution: number
  imageryZooms: number[]
  atlasSize: number
  name: string
  renderOrder: number
  buildTexture?: (
    lat: number,
    lon: number,
  ) => Promise<THREE.CanvasTexture | null>
}): Promise<{
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  dispose: () => void
}> {
  const { radiusM, resolution, cache } = input
  const innerM = Math.max(0, input.innerRadiusM)
  const tileKeys = new Set<string>()
  let sliceStarted = performance.now()
  for (let j = 0; j <= resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i <= resolution; i++) {
      const east = -radiusM + (i / resolution) * radiusM * 2
      const north = -radiusM + (j / resolution) * radiusM * 2
      const dist = Math.hypot(east, north)
      if (dist > radiusM * 1.02 || dist < innerM * 0.85) continue
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      addDemTileKeys(tileKeys, lat, lon, demZoomActive(dist))
    }
  }
  const missing = [...tileKeys].filter((key) => !cache.has(key))
  await mapPool(missing, activeFetchConcurrency, async (key) => {
    const parts = key.split('/')
    const tile = await resolveDemTile(
      Number(parts[0]),
      Number(parts[1]),
      Number(parts[2]),
    )
    cache.set(key, tile)
  })

  const vertCount = (resolution + 1) * (resolution + 1)
  const positions = new Float32Array(vertCount * 3)
  const uvs = new Float32Array(vertCount * 2)
  const indices: number[] = []
  const sampleDetail = createSweepElevationSampler(cache, 0)
  for (let j = 0; j <= resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i <= resolution; i++) {
      const u = i / resolution
      const v = j / resolution
      const east = -radiusM + u * radiusM * 2
      const north = -radiusM + v * radiusM * 2
      const dist = Math.hypot(east, north)
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      const elev = sampleDetail(lat, lon, dist)
      // Same height formula as the near disc â any lift here opened a sky slit
      // at the radius-band handoff under log-depth.
      const h =
        (elev - input.baseElev) * VERTICAL_EXAGGERATION -
        earthCurvatureDropM(dist)
      const idx = j * (resolution + 1) + i
      positions[idx * 3] = east
      positions[idx * 3 + 1] = h
      positions[idx * 3 + 2] = -north
      uvs[idx * 2] = u
      uvs[idx * 2 + 1] = 1 - v
    }
  }
  const inner2 = innerM * innerM
  for (let j = 0; j < resolution; j++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let i = 0; i < resolution; i++) {
      const a = j * (resolution + 1) + i
      const b = a + 1
      const c = a + (resolution + 1)
      const d = c + 1
      const ax = positions[a * 3]!
      const az = positions[a * 3 + 2]!
      const bx = positions[b * 3]!
      const bz = positions[b * 3 + 2]!
      const cx = positions[c * 3]!
      const cz = positions[c * 3 + 2]!
      const dx = positions[d * 3]!
      const dz = positions[d * 3 + 2]!
      // Keep a quad if ANY corner is outside the hole â seals the seam.
      const maxR2 = Math.max(
        ax * ax + az * az,
        bx * bx + bz * bz,
        cx * cx + cz * cz,
        dx * dx + dz * dz,
      )
      if (maxR2 < inner2) continue
      indices.push(a, b, c, b, d, c)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  computeVertexNormalsExact(geometry)

  // Prefer a dedicated nested bake (with clipped high zooms) when provided.
  const texture =
    (await input.buildTexture?.(input.lat, input.lon)) ??
    (await buildRingImageryTexture(
      input.lat,
      input.lon,
      radiusM,
      shiftImageryZooms(input.imageryZooms),
      input.atlasSize,
    ))
  const material = new THREE.MeshBasicMaterial({
    color: texture ? 0xffffff : 0xc4a574,
    map: texture ?? null,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
  material.userData.isOrthoTerrain = true
  attachSatelliteCorrection(material)
  attachRadiusBandDiscard(
    material,
    input.innerRadiusM * 0.88,
    input.radiusM,
  )
  attachOffshoreImageryRepair(material, input.baseElev)
  attachOrthoSlopeShade(material)
  attachStelProjector(material, { terrainSafe: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.name = `terrain-detail-${input.name}`
  mesh.renderOrder = input.renderOrder
  return {
    mesh,
    material,
    dispose: () => {
      geometry.dispose()
      material.dispose()
      texture?.dispose()
    },
  }
}

/**
 * The sea is never refined, so it is built polar around the tripod: a square
 * grid cell 1-2 km away spans tens of degrees, and stereo draws that edge as a
 * dark chord flying above the curved horizon.
 */
export const SEA_AZIMUTH_SEGMENTS = 512
const SEA_RING_COUNT = 240
const SEA_INNER_RADIUS_M = 2

/** Log-spaced ring radii: every radial edge subtends a similar angle. */
export function seaPolarRadii(radiusM: number): Float64Array {
  const radii = new Float64Array(SEA_RING_COUNT)
  const ratio = Math.log(radiusM / SEA_INNER_RADIUS_M)
  for (let k = 0; k < SEA_RING_COUNT; k++) {
    radii[k] = SEA_INNER_RADIUS_M * Math.exp((ratio * k) / (SEA_RING_COUNT - 1))
  }
  return radii
}

/**
 * Curved MSL sea disc under DEM. Quads under land (DEM Â» 0) are omitted so the
 * blue mesh can't z-fight through ridges (the salt-and-pepper overlay).
 */
async function buildSeaMesh(input: {
  baseElev: number
  radiusM: number
  lat: number
  lon: number
  cache: Map<string, DemTile | null>
}): Promise<{
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  dispose: () => void
}> {
  const { baseElev, radiusM, cache } = input
  let sliceStarted = performance.now()
  const radii = seaPolarRadii(radiusM)
  const segs = SEA_AZIMUTH_SEGMENTS
  // Vertex 0 sits under the tripod; ring k, segment s is 1 + k * segs + s.
  const vertCount = 1 + radii.length * segs
  const positions = new Float32Array(vertCount * 3)
  const uvs = new Float32Array(vertCount * 2)
  const elevs = new Float32Array(vertCount)
  const indices: number[] = []
  const sampleSea = createSweepElevationSampler(cache, 0)
  const writeVertex = (idx: number, east: number, north: number) => {
    const dist = Math.hypot(east, north)
    const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
    elevs[idx] = sampleSea(lat, lon, dist)
    // Well below MSL so land always wins even with coarse depth at range.
    const h =
      (0 - baseElev) * VERTICAL_EXAGGERATION -
      earthCurvatureDropM(dist) -
      2.5
    positions[idx * 3] = east
    positions[idx * 3 + 1] = h
    positions[idx * 3 + 2] = -north
    uvs[idx * 2] = 0.5 + east / (2 * radiusM)
    uvs[idx * 2 + 1] = 0.5 - north / (2 * radiusM)
  }
  writeVertex(0, 0, 0)
  for (let k = 0; k < radii.length; k++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    const r = radii[k]!
    for (let s = 0; s < segs; s++) {
      const phi = (s / segs) * Math.PI * 2
      writeVertex(1 + k * segs + s, r * Math.cos(phi), r * Math.sin(phi))
    }
  }
  // Keep a sea cell only if at least one corner is open water (= ~3 m ASL).
  const LAND_CUT_M = 3
  const ringVert = (k: number, s: number) => 1 + k * segs + (s % segs)
  for (let s = 0; s < segs; s++) {
    const b = ringVert(0, s)
    const c = ringVert(0, s + 1)
    if (Math.min(elevs[0]!, elevs[b]!, elevs[c]!) > LAND_CUT_M) continue
    indices.push(0, b, c)
  }
  for (let k = 0; k + 1 < radii.length; k++) {
    if (performance.now() - sliceStarted > 5) {
      await yieldToMain()
      sliceStarted = performance.now()
    }
    for (let s = 0; s < segs; s++) {
      const a = ringVert(k, s)
      const b = ringVert(k, s + 1)
      const c = ringVert(k + 1, s)
      const d = ringVert(k + 1, s + 1)
      const minElev = Math.min(elevs[a]!, elevs[b]!, elevs[c]!, elevs[d]!)
      if (minElev > LAND_CUT_M) continue
      indices.push(a, c, d, a, d, b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  computeVertexNormalsExact(geometry)

  const material = new THREE.MeshBasicMaterial({
    color: OFFSHORE_ALBEDO,
    side: THREE.FrontSide,
    // The sky dome renders later and depth-tests against opaque surfaces.
    depthWrite: true,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: 16,
    polygonOffsetUnits: 16,
  })
  material.userData.isSea = true
  attachStelProjector(material, { terrainSafe: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.name = 'terrain-sea'
  mesh.renderOrder = -5
  return {
    mesh,
    material,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
}

/**
 * Background LOD rings with Earth curvature â mid ridges â far â horizon
 * silhouettes out to ~300 km, plus a curved MSL sea underlay.
 */
export function farTerrainRings(farMode: TerrainQualityPreset['farRings']): readonly TerrainLodRing[] {
  if (farMode === 'full') return TERRAIN_LOD_RINGS
  const coarse = farMode === 'coarse'
  // The wide disc (or its preview) ends at 32 km in every preset.
  return TERRAIN_LOD_RINGS.slice(coarse ? 2 : 1).map((ring, i) => ({
    ...ring,
    innerM: i === 0 ? FAR_TERRAIN_INNER_M : ring.innerM,
    ...(coarse && {
      resolution: Math.min(ring.resolution, 200),
      atlasSize: Math.min(ring.atlasSize ?? 1536, 1024),
      imageryZooms: ring.imageryZooms.map(z => Math.max(7, z - 1)),
    }),
  }))
}

async function buildFarTerrainMesh(input: {
  farMode: TerrainQualityPreset['farRings']
  lat: number
  lon: number
  baseElev: number
  cache: Map<string, DemTile | null>
}): Promise<{
  mesh: THREE.Group
  materials: Array<THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>
  dispose: () => void
  tiles: number
}> {
  const group = new THREE.Group()
  group.name = 'far-terrain-lod'
  group.frustumCulled = false

  // Sea underlay â carved under land so blue never z-fights ridges.
  const sea = await buildSeaMesh({
    baseElev: input.baseElev,
    radiusM: FAR_TERRAIN_RADIUS_M,
    lat: input.lat,
    lon: input.lon,
    cache: input.cache,
  })
  group.add(sea.mesh)

  const rings = farTerrainRings(input.farMode)
  const builtRings = await Promise.all(
    rings.map((ring, i) =>
      buildTerrainLodRing({
        ...input,
        ring,
        renderOrder: -3 + i,
      }),
    ),
  )

  const materials: Array<THREE.MeshBasicMaterial | THREE.MeshStandardMaterial> = [
    sea.material,
  ]
  const disposers: Array<() => void> = [sea.dispose]
  let tiles = 0
  for (const built of builtRings) {
    group.add(built.mesh)
    materials.push(built.material)
    disposers.push(built.dispose)
    tiles += built.tiles
  }

  return {
    mesh: group,
    materials,
    tiles,
    dispose: () => {
      for (const d of disposers) d()
    },
  }
}

function mixAtlasGlsl(
  uniformName: string,
  radiusM: number,
): { decl: string; mix: string } {
  const diam = (radiusM * 2).toFixed(1)
  const inner = (radiusM * 0.72).toFixed(1)
  const outer = (radiusM * 0.96).toFixed(1)
  return {
    decl: `\n           uniform sampler2D ${uniformName};`,
    mix: `
           {
             vec2 tuv = vTerrainXZ / ${diam} + vec2(0.5);
             // Circular radius fade + UV-edge fade ? without the edge fade the
             // square atlas prints a visible rectangle on hillsides (the
             // "carré noir / qualité différente" artifact).
             float tw = 1.0 - smoothstep(${inner}, ${outer}, length(vTerrainXZ));
             float edge = min(min(tuv.x, tuv.y), min(1.0 - tuv.x, 1.0 - tuv.y));
             tw *= smoothstep(0.0, 0.1, edge);
             if (tw > 0.001) {
               vec4 sampleTex = texture2D(${uniformName}, clamp(tuv, 0.0, 1.0));
               diffuseColor.rgb = mix(diffuseColor.rgb, sampleTex.rgb * diffuse, tw);
             }
           }`,
  }
}

// Terrain normals and the strength-scaled lunar vector share local ENU axes.
// Keep the original isotropic shading when the Moon is down or disabled.
const MOON_SLOPE_GLSL = /* glsl */ `
  diffuseColor.rgb *= 1.0 + vec3(1.65, 1.9, 2.25) * max(dot(nrm, uMoonLight), 0.0);
`

const ORTHO_SLOPE_SHADE_GLSL = /* glsl */ `
  {
    vec3 nrm = normalize(vOrthoShadeNrm);
    float shade = clamp(0.72 + 0.38 * nrm.y, 0.55, 1.08);
    #ifdef USE_MAP
      // The ortho atlas supplies the interior shading; fade the slope
      // adjustment in at its edge, as in the original two-sample blend.
      vec2 edge = min(vMapUv, 1.0 - vMapUv);
      shade = mix(shade, 1.0, smoothstep(0.0, 0.08, min(edge.x, edge.y)));
    #endif
    diffuseColor.rgb *= shade;
    ${MOON_SLOPE_GLSL}
  }
`

function attachOrthoSlopeShade(material: THREE.Material): void {
  if (material.userData.orthoSlopeShade) return
  material.userData.orthoSlopeShade = true
  material.userData.moonLight = { value: new THREE.Vector3() }
  const previous = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey?.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer)
    shader.uniforms.uMoonLight = material.userData.moonLight
    if (shader.fragmentShader.includes('ASTRO_ORTHO_SLOPE_SHADE')) return
    if (!shader.fragmentShader.includes('#include <map_fragment>')) return
    // MeshBasic omits beginnormal_vertex â no objectNormal. Three's program
    // prefix already injects `attribute vec3 normal` when the geometry has
    // normals â never redeclare it (redefinition kills far LOD shaders â
    // invisible 30â300 km rings, empty geometric horizon at La Palma etc.).
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vOrthoShadeNrm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vOrthoShadeNrm = normal;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         #define ASTRO_ORTHO_SLOPE_SHADE 1
         uniform vec3 uMoonLight;
         varying vec3 vOrthoShadeNrm;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         ${ORTHO_SLOPE_SHADE_GLSL}`,
      )
  }
  material.customProgramCacheKey = () =>
    `ortho-slope-shade-v4|isoY|usePrefixNormal|${previousKey?.() ?? ''}`
}

/**
 * Some Esri mosaics contain black and white coverage strips over open water.
 * The annulus UVs already equal position.xz / diameter + 0.5, so the standard
 * map sample supplies the same ortho without a second texture lookup.
 */
function attachOffshoreImageryRepair(material: THREE.Material, baseElev: number): void {
  const previous = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer)
    shader.uniforms.uTerrainSeaY = { value: -baseElev * VERTICAL_EXAGGERATION }
    shader.uniforms.uOffshoreAlbedo = { value: OFFSHORE_ALBEDO }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTerrainSeaY;
        varying vec2 vOffshore;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float mslHeight = position.y - uTerrainSeaY
          + dot(position.xz, position.xz) / ${(2 * EARTH_RADIUS_M).toFixed(1)};
        vOffshore = vec2(1.0 - step(0.02, abs(mslHeight)),
          smoothstep(6000.0, 10000.0, length(position.xz)));`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOffshore;\nuniform vec3 uOffshoreAlbedo;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
          if (vOffshore.x > 0.999) {
            // Blue water, neutral coverage strips and their filtered edges.
            // Retain warm and green shoreline imagery even at zero elevation.
            float excess = max(sampledDiffuseColor.r, sampledDiffuseColor.g) - sampledDiffuseColor.b;
            float water = 1.0 - smoothstep(0.0, 0.004, excess);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * uOffshoreAlbedo, water * vOffshore.y);
          }
        #endif`)
  }
  material.customProgramCacheKey = () => `offshore-imagery-v1|${previousKey()}`
}

/**
 * Log-depth kills polygonOffset â layers must discard outside their radius
 * band or they z-fight into glass/noise.
 * ENU: length(position.xz) == horizontal range (z = -north).
 */
function attachRadiusBandDiscard(
  material: THREE.Material,
  innerM: number,
  outerM: number,
): void {
  if (material.userData.radiusBand) return
  material.userData.radiusBand = { innerM, outerM }
  const cut = new THREE.Vector3()
  material.userData.targetCut = cut
  const previous = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey?.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer)
    if (shader.fragmentShader.includes('ASTRO_RADIUS_BAND')) return
    shader.uniforms.uTargetCut = { value: cut }
    const lo = Math.max(0, innerM).toFixed(1)
    const hi = Math.max(innerM + 1, outerM).toFixed(1)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vAstroXZ;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vAstroXZ = position.xz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         #define ASTRO_RADIUS_BAND 1
         uniform vec3 uTargetCut;
         varying vec2 vAstroXZ;`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
         {
           float rr = length(vAstroXZ);
           if (rr < ${lo} || rr > ${hi}) discard;
           if (uTargetCut.z > 0.0 && rr > ${NEAR_TERRAIN_RADIUS_M.toFixed(1)} && distance(vAstroXZ, uTargetCut.xy) < uTargetCut.z) discard;
         }`,
      )
  }
  material.customProgramCacheKey = () =>
    `rad-band|${innerM}|${outerM}|${previousKey?.() ?? ''}`
}

/**
 * Max-detail local ENU terrain (Mapterhorn up to z17 + Esri up to z18 near spot)
 * plus curved LOD rings for background ridges out to ~300 km.
 * Origin = spot ground; +X east, +Y up, +Z south.
 */
export type TerrainLoadPhase =
  | 'dem'
  | 'preview'
  | 'ortho'
  | 'detail'
  | 'far'
  | 'ready'


// Target tiles use the persistent tile store without extending the main
// terrain session's working set. Abort belongs to this pick only.
export class TargetTileCache {
  // A single selection owns the source tiles, never a scene or GPU object.
  private used = 0
  readonly imagery = new Map<string, ArrayBuffer>()
  readonly heights = new Map<string, DemTile>()
  readonly lat: number
  readonly lon: number
  constructor(lat: number, lon: number) {
    this.lat = lat
    this.lon = lon
  }

  remember<T>(map: Map<string, T>, key: string, value: T, bytes: number) {
    if (map.has(key) || this.used + bytes > 16 * 1024 * 1024 || map.size >= 160) return
    this.used += bytes
    map.set(key, value)
  }
}

async function targetBitmap(z: number, x: number, y: number, signal: AbortSignal, input?: TargetInput) {
  const span = 2 ** z
  const tx = ((x % span) + span) % span
  const key = `${z}/${tx}/${y}`
  const source = input?.source
  const retained = source?.imagery.get(key)
  if (retained) return createImageBitmap(new Blob([retained], { type: 'image/jpeg' }))
  if (input?.previewOnly) return null
  const cached = esriCache.get(key)
  const tile = cached ? null : await loadTile('esri', `${ESRI}/${z}/${y}/${tx}`, { signal, timeoutMs: 5500 })
  const bytes = cached ? await cached : tile?.kind === 'ok' ? tile.bytes : null
  if (!bytes || signal.aborted || await isEsriStubTile(bytes)) return null
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
  if (!signal.aborted) source?.remember(source.imagery, key, bytes, bytes.byteLength)
  return bitmap
}

type TargetInput = {
  source?: TargetTileCache
  previewOnly?: boolean
  incomplete?: boolean
  terrain: LocalTerrainHandle
  origin: { lat: number; lon: number }
  east: number
  north: number
  quality: TerrainQuality
  signal: AbortSignal
}

async function targetDem({ origin, east, north, quality, signal, source, previewOnly }: TargetInput) {
  const offset = getTerrainQualityPreset(quality).demZoomOffset
  const tiles = new Map<string, DemTile | null>()
  const keys = new Set<string>()
  // The 100 m transition grid can use the existing z12 fallback (~38 m).
  // Keep a short overlap so the height does not jump at the last fine tile.
  const blendEnd = TARGET_DETAIL + 300
  const bands: [number, number][] = [[TARGET_RADIUS, 12], [TARGET_CORE, 17 - offset]]
  if (14 - offset > 12) bands.push([blendEnd, 14 - offset])
  for (const [radius, zoom] of bands) {
    for (let y = -radius; y <= radius; y += 100) {
      for (let x = -radius; x <= radius; x += 100) {
        if (x * x + y * y > (radius + 150) ** 2) continue
        const p = enuToLatLon(east + x, north + y, origin.lat, origin.lon)
        const z = terrainZoomAtLatitude(zoom, p.lat)
        const t = latLonToTile(p.lat, p.lon, z)
        keys.add(`${z}/${Math.floor(t.x)}/${Math.floor(t.y)}`)
      }
    }
  }
  await mapPool([...keys], 5, async key => {
    signal.throwIfAborted()
    const [z, x, y] = key.split('/').map(Number)
    const span = 2 ** z
    const tx = ((x % span) + span) % span
    const tileKey = `${z}/${tx}/${y}`
    const retained = source?.heights.get(tileKey)
    if (retained) {
      tiles.set(key, retained)
      return
    }
    if (previewOnly) return
    const cached = decodedDemCache.get(tileKey)
    const keep = (data: DemTile | null) => {
      tiles.set(key, data)
      if (data && !signal.aborted) source?.remember(source.heights, tileKey, data, data.samples?.byteLength ?? 0)
    }
    try {
      if (cached) {
        keep(await cached)
        return
      }
      const tile = await loadMapterhornTile(z, tx, y, { signal, timeoutMs: 5500 })
      if (tile.kind !== 'ok') return
      const rgba = await cleanTerrariumRgba(z, tx, y, tile.bytes) ?? await decodeTerrarium(tile.bytes)
      signal.throwIfAborted()
      keep(packTerrainElevations(rgba))
    } catch { signal.throwIfAborted() }
  })
  // Coverage is determined per sample, not by tile count. A single
  // parent DEM can cover many absent high-zoom tiles (also on a cold load).
  if (previewOnly && !tiles.size) return null
  const outerHeight = createSweepElevationSampler(tiles, NaN, () => 12)
  const fineHeight = createSweepElevationSampler(tiles, NaN, r => (r <= TARGET_CORE ? 17 : 14) - offset)
  return (e: number, n: number, r: number) => {
    const p = enuToLatLon(e, n, origin.lat, origin.lon)
    const zoom = (r <= TARGET_CORE ? 17 : 14) - offset
    if (r >= blendEnd || zoom === 12) return outerHeight(p.lat, p.lon, r)
    const fine = fineHeight(p.lat, p.lon, r)
    if (r <= TARGET_DETAIL) return fine
    const outer = outerHeight(p.lat, p.lon, r)
    if (!Number.isFinite(outer)) return fine
    return fine + (outer - fine) * ((r - TARGET_DETAIL) / (blendEnd - TARGET_DETAIL))
  }
}

function targetRings(terrain: LocalTerrainHandle) {
  const rings: { geometry: THREE.BufferGeometry; material: THREE.MeshBasicMaterial; radius: number; inner: number }[] = []
  const collect = (obj: THREE.Object3D) => {
    if (!(obj instanceof THREE.Mesh) || obj === terrain.mesh || obj.name === 'terrain-target') return
    // A held preview is visual only. Build the final seam against the new rings.
    if (terrain.farMesh && obj.name === 'terrain-lod-preview-' + FAR_TERRAIN_RADIUS_M) return
    const band = obj.material.userData?.radiusBand
    if (band) rings.push({ geometry: obj.geometry, material: obj.material, radius: band.outerM, inner: band.innerM / 0.88 })
  }
  terrain.mesh.traverse(collect)
  terrain.farMesh?.traverse(collect)
  return rings.sort((a, b) => a.radius - b.radius)
}

async function targetAtlas(input: TargetInput, rings: ReturnType<typeof targetRings>) {
  const { east, north, origin, quality, signal } = input
  const center = enuToLatLon(east, north, origin.lat, origin.lon)
  const z = getTerrainQualityPreset(quality).imageryMaxZoom
  const size = quality === 'high' ? 2048 : quality === 'standard' ? 1536 : 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = ortho2d(canvas)
  if (!ctx) return null
  const outerZoom = Math.min(z, quality === 'high' || quality === 'standard' ? 14 : 13)
  await paintImageryLayer(ctx, size, center.lat, center.lon, TARGET_RADIUS, outerZoom, TARGET_RADIUS, signal, input)
  signal.throwIfAborted()
  await liftImageryExposure(ctx, size, 0.14)

  // Restore the original imagery behind the fading flanks, including where
  // a target crosses two terrain rings. Keep the parent exposure unchanged.
  const scale = size / (2 * TARGET_RADIUS)
  let hasBase = false
  for (const ring of rings) {
    const source = ring.material.map?.image
    if (!(source instanceof HTMLCanvasElement)) continue
    if (!hasBase) {
      const fade = ctx.createRadialGradient(size / 2, size / 2, TARGET_DETAIL * scale, size / 2, size / 2, size / 2)
      for (let i = 0; i <= 16; i++) {
        const t = i / 16
        const weight = targetWeight(TARGET_DETAIL + t * (TARGET_RADIUS - TARGET_DETAIL))
        fade.addColorStop(t, `rgba(0,0,0,${1 - weight})`)
      }
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, size, size)
      ctx.globalCompositeOperation = 'destination-over'
      hasBase = true
    }
    const k = source.width / (2 * ring.radius)
    ctx.save()
    ctx.beginPath()
    ctx.arc(size / 2 - east * scale, size / 2 + north * scale, ring.radius * scale, 0, 2 * Math.PI)
    ctx.clip()
    ctx.drawImage(source, (east - TARGET_RADIUS + ring.radius) * k,
      (ring.radius - north - TARGET_RADIUS) * k, TARGET_RADIUS * 2 * k, TARGET_RADIUS * 2 * k, 0, 0, size, size)
    ctx.restore()
  }

  // Preserve the original summit texel density without a 5K texture.
  let summit: THREE.CanvasTexture | null = null
  if (z > outerZoom) {
    const core = document.createElement('canvas')
    const width = quality === 'high' ? 1536 : 1024
    core.width = core.height = width
    const detail = ortho2d(core)
    if (detail) {
      await paintImageryLayer(detail, width, center.lat, center.lon, TARGET_INNER, 15, TARGET_INNER, signal, input)
      if (z > 15) await paintImageryLayer(detail, width, center.lat, center.lon, TARGET_INNER, 17, TARGET_CORE, signal, input)
      signal.throwIfAborted()
      await liftImageryExposure(detail, width, 0.14)
      signal.throwIfAborted()
      detail.globalCompositeOperation = 'destination-over'
      const side = 2 * TARGET_INNER * scale
      detail.drawImage(canvas, (size - side) / 2, (size - side) / 2, side, side, 0, 0, width, width)
      summit = canvasToTerrainTexture(core, { anisotropy: 4, mipmaps: true })
    }
  }
  signal.throwIfAborted()
  return { map: canvasToTerrainTexture(canvas, { anisotropy: 4, mipmaps: true }), summit }
}

function attachSummitTexture(material: THREE.MeshBasicMaterial, summit: THREE.Texture) {
  const previous = material.onBeforeCompile
  const key = material.customProgramCacheKey.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer)
    shader.uniforms.uSummit = { value: summit }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uSummit;')
      .replace('#include <map_fragment>', `
        vec2 delta = (vMapUv - 0.5) * ${(TARGET_RADIUS * 2).toFixed(1)};
        vec4 flank = texture2D(map, vMapUv);
        vec4 core = texture2D(uSummit, 0.5 + delta / ${(TARGET_INNER * 2).toFixed(1)});
        vec4 sampledDiffuseColor = mix(core, flank, smoothstep(900.0, ${TARGET_INNER.toFixed(1)}, length(delta)));
        diffuseColor *= sampledDiffuseColor;
      `)
  }
  material.customProgramCacheKey = () => 'target-summit|' + key()
}

export function needsTargetTerrain(east: number, north: number, terrain?: LocalTerrainHandle) {
  const distance = Math.hypot(east, north)
  if (!(distance >= 8000 && distance < FAR_TERRAIN_RADIUS_M - TARGET_RADIUS)) return false
  if (!terrain) return true
  if (!terrain.ready || !terrain.cachedElevationMslAt) return false
  const layer = targetRings(terrain).find(r => distance >= r.inner && distance <= r.radius)
  if (!layer) return false
  const cells = Math.sqrt(layer.geometry.getAttribute('position').count) - 1
  return cells > 0 && 2 * layer.radius / cells > 5
}

export async function refineTargetTerrain(input: TargetInput) {
  const { terrain, east, north, signal } = input
  const distance = Math.hypot(east, north)
  const rings = targetRings(terrain).filter(layer =>
    layer.inner - TARGET_RADIUS <= distance && layer.radius + TARGET_RADIUS >= distance)
  const ring = rings.find(r => distance >= r.inner && distance <= r.radius)
  if (!ring || !needsTargetTerrain(east, north)) return
  // Only the outer preview stays in place throughout both detail upgrades.
  if (input.previewOnly && (distance <= WIDE_DETAIL_RADIUS_M + TARGET_RADIUS ||
    terrain.farMesh || terrain.ready || !input.source?.imagery.size)) return
  const fine = await targetDem(input)
  signal.throwIfAborted()
  if (!fine || !Number.isFinite(fine(east, north, 0))) return
  const oldTripodY = terrain.tripodYAt
  const oldY = terrain.groundYAt
  const oldElevation = terrain.groundElevationMslAt
  const oldCached = terrain.cachedElevationMslAt
  const toY = (elev: number, d: number) => (elev - terrain.baseElevationM) * terrain.verticalExaggeration - earthCurvatureDropM(d)
  let missingCore = false
  const height = (e: number, n: number) => {
    const r = Math.hypot(e - east, n - north)
    const d = Math.hypot(e, n)
    // Keep the original mid ring intact over the near disc. The patch
    // approaches its actual triangles in the overlap before taking over.
    if (d < MID_DETAIL_INNER_M) return oldY(e, n)
    const value = r >= TARGET_RADIUS ? NaN : fine(e, n, r)
    if (r <= TARGET_DETAIL && !Number.isFinite(value)) missingCore = true
    const nearBlend = Math.max(0, Math.min(1, (d - NEAR_TERRAIN_RADIUS_M) / 800))
    if (nearBlend === 1 && r <= TARGET_DETAIL && Number.isFinite(value)) return toY(value, d)
    let base = -Infinity
    for (const layer of rings) {
      if (d >= layer.inner && d <= layer.radius) {
        base = Math.max(base, gridHeight(layer.geometry.getAttribute('position'), layer.radius, e, n))
      }
    }
    if (!Number.isFinite(base)) base = oldY(e, n)
    return Number.isFinite(value) ? base + (toY(value, d) - base) * targetWeight(r) * nearBlend : base
  }
  const geometry = await targetGeometry(east, north, height, signal, yieldToMain)
  if (input.previewOnly && missingCore) {
    geometry.dispose()
    return
  }
  let atlas: Awaited<ReturnType<typeof targetAtlas>> = null
  try {
    atlas = await targetAtlas(input, rings)
    signal.throwIfAborted()
  } catch (error) {
    geometry.dispose()
    atlas?.map.dispose()
    atlas?.summit?.dispose()
    throw error
  }
  if (input.previewOnly && (!atlas || input.incomplete || terrain.farMesh || terrain.ready)) {
    geometry.dispose()
    atlas?.map.dispose()
    atlas?.summit?.dispose()
    return
  }
  const material = new THREE.MeshBasicMaterial({ map: atlas?.map ?? null, color: ring.material.color })
  material.userData.isOrthoTerrain = true
  attachSatelliteCorrection(material)
  attachOffshoreImageryRepair(material, terrain.baseElevationM)
  attachOrthoSlopeShade(material)
  // Target patches can arrive between sky updates. Inherit the ring's live light.
  if (ring.material.userData.moonLight) material.userData.moonLight = ring.material.userData.moonLight
  if (distance < MID_DETAIL_INNER_M + TARGET_RADIUS + 300) {
    // The near disc already owns this area. Never draw the patch over it.
    attachRadiusBandDiscard(material, NEAR_TERRAIN_RADIUS_M - 100, FAR_TERRAIN_RADIUS_M)
  }
  if (atlas?.summit) attachSummitTexture(material, atlas.summit)
  attachStelProjector(material, { terrainSafe: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'terrain-target'
  mesh.frustumCulled = false
  terrain.mesh.add(mesh)
  terrain.materials.push(material)
  if (input.previewOnly) terrain.targetPreview = signal
  for (const layer of rings) layer.material.userData.targetCut.set(east, -north, TARGET_RADIUS)
  const grid = geometry.getAttribute('position')
  const inside = (e: number, n: number) => (e - east) ** 2 + (n - north) ** 2 < TARGET_RADIUS ** 2 &&
    e * e + n * n >= NEAR_TERRAIN_RADIUS_M ** 2
  const surface = (e: number, n: number) => targetHeight(grid, e - east, n - north)
  const elevation = (e: number, n: number) =>
    (surface(e, n) + earthCurvatureDropM(Math.hypot(e, n))) / terrain.verticalExaggeration + terrain.baseElevationM
  // A transient preview is display-only, never an input to alignment or elevation queries.
  if (!input.previewOnly) {
    terrain.tripodYAt = (e, n) => inside(e, n) ? surface(e, n) : oldTripodY?.(e, n)
    terrain.groundYAt = (e, n) => inside(e, n) ? surface(e, n) : oldY(e, n)
    terrain.groundElevationMslAt = (e, n) => inside(e, n) ? elevation(e, n) : oldElevation(e, n)
    terrain.cachedElevationMslAt = (e, n) => inside(e, n) ? elevation(e, n) : oldCached?.(e, n) ?? NaN
  }
  signal.addEventListener('abort', () => {
    if (terrain.targetPreview === signal) terrain.targetPreview = undefined
    if (!input.previewOnly) {
      terrain.tripodYAt = oldTripodY
      terrain.groundYAt = oldY
      terrain.groundElevationMslAt = oldElevation
      terrain.cachedElevationMslAt = oldCached
    }
    for (const layer of rings) layer.material.userData.targetCut.set(0, 0, 0)
    mesh.removeFromParent()
    const index = terrain.materials.indexOf(material)
    if (index >= 0) terrain.materials.splice(index, 1)
    geometry.dispose()
    material.dispose()
    atlas?.map.dispose()
    atlas?.summit?.dispose()
  }, { once: true })
  return material
}
export type LocalTerrainHandle = {
  targetPreview?: AbortSignal
  mesh: THREE.Mesh
  /** LOD background rings (~6â300 km); may be null if build failed. */
  farMesh: THREE.Group | null
  /** Materials tinted by day/night in ImmersiveView. */
  materials: Array<THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>
  /** True while refinement around this eye still needs frames. */
  adaptToEye: (ex: number, ey: number, ez: number) => boolean
  /**
   * Mesh Y of the DEM surface at local ENU (east, north). Spot center â 0.
   * Used to keep the camera a fixed eye-height above the ground while walking.
   */
  groundYAt: (east: number, north: number) => number
  /** Height of the rendered mesh under the camera, when available. */
  tripodYAt?: AdaptiveRefine['surfaceY']
  /** True MSL elevation (m) of the DEM surface at local ENU. */
  groundElevationMslAt: (east: number, north: number) => number
  /** Cached DEM only. Missing coverage must not inherit the tripod height. */
  cachedElevationMslAt?: (east: number, north: number) => number
  /**
   * Mesh Y = (MSL − baseElevationM) · verticalExaggeration − curvature drop.
   * Lets screen-space effects map scene points back to true MSL.
   */
  baseElevationM: number
  verticalExaggeration: number
  dispose: () => void
  /** False while preview ortho is up; true after nested atlases + far LOD. */
  ready: boolean
  stats: {
    minH: number
    maxH: number
    tiles: number
    demMaxZ: number
    farRadiusM: number
    /** Human-readable load stage for the immersive loader. */
    phase: TerrainLoadPhase
    /** 0?1 overall load progress (ready ? 1). */
    progress: number
  }
}

/** Localized loader phase label (call at render time). */
export function terrainPhaseLabel(phase: TerrainLoadPhase): string {
  return t(`immersive.terrain.phase.${phase}`)
}

type LocalTerrainInput = {
  lat: number
  lon: number
  centerElevationM: number
  radiusM?: number
  signal?: AbortSignal
  resolution?: number
  /** DEM / ortho download budget (default = full quality). */
  quality?: TerrainQuality
  mobileTerrain?: boolean
  /** Fires as soon as a coarse mesh+ortho is drawable (progressive load). */
  onPreview?: (handle: LocalTerrainHandle) => void
  /** Fires again when sharp core / detail / far layers attach. */
  onUpgrade?: (handle: LocalTerrainHandle) => void
  /**
   * Awaited once the sharp DEM and near atlases are in, before the mesh
   * refine and the detail / far layers: a background build parks there
   * (CPU-side only, nothing uploaded) until it is mounted.
   */
  beforeRefine?: () => Promise<void>
  /** Lightweight load stages for the immersive loader UI. */
  onProgress?: (info: {
    phase: TerrainLoadPhase
    progress: number
    /** 0–1 DEM byte/decoded reuse from the previous spot working set. */
    cacheHitRatio?: number
  }) => void
}

export async function createLocalTerrainMesh(input: LocalTerrainInput): Promise<LocalTerrainHandle> {
  const qualityPreset = getTerrainQualityPreset(
    input.quality ?? DEFAULT_TERRAIN_QUALITY,
  )
  const qualityGen = applyTerrainQualityPreset(qualityPreset)
  const sessionGen = beginTerrainTileSession()
  try {
    return await buildLocalTerrain(input, qualityPreset, sessionGen)
  } finally {
    if (input.signal?.aborted) {
      // A build cut short (tripod moved again) only touched part of its
      // footprint: pruning to it would drop the tiles the next spot reuses.
      // Phones still free everything: memory wins over reuse there.
      if (input.mobileTerrain && tileSession?.gen === sessionGen) {
        pruneTileCachesToWorkingSet([], [])
      }
      if (tileSession?.gen === sessionGen) tileSession = null
    } else {
      commitTerrainTileSession(sessionGen)
    }
    releaseTerrainQualityPreset(qualityGen)
  }
}

async function buildLocalTerrain(
  input: LocalTerrainInput,
  qualityPreset: TerrainQualityPreset,
  sessionGen: number,
): Promise<LocalTerrainHandle> {
  const radiusM = input.radiusM ?? NEAR_TERRAIN_RADIUS_M
  const requestedResolution = input.resolution ?? qualityPreset.nearResolution
  const limitDetail = input.mobileTerrain &&
    !(qualityPreset.id === 'high' && phoneSupportsHighTerrain())
  const resolution = limitDetail ? Math.min(requestedResolution, 640) : requestedResolution
  const cache = new Map<string, DemTile | null>()
  let sliceStarted = performance.now()
  const yieldRow = async () => {
    await yieldToMain()
    input.signal?.throwIfAborted()
    sliceStarted = performance.now()
  }
  const tileKeys = new Set<string>()
  // A tile's planet parents are fixed by the tile itself, so once a fine tile
  // is known every key addDemTileKeys would add for it is already present.
  const seenTiles = new Set<number>()
  let lastTileId = -1
  const toTile = createLatLonToTileSweep()
  for (let j = 0; j <= resolution; j++) {
    if (performance.now() - sliceStarted > 5) await yieldRow()
    for (let i = 0; i <= resolution; i++) {
      const u = i / resolution
      const v = j / resolution
      const east = -radiusM + u * radiusM * 2
      const north = -radiusM + v * radiusM * 2
      const dist = Math.hypot(east, north)
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      const zoom = terrainZoomAtLatitude(demZoomActive(dist), lat)
      const { x, y } = toTile(lat, lon, zoom)
      const tileId = (zoom * 2 ** 24 + Math.floor(x)) * 2 ** 24 + Math.floor(y)
      if (tileId === lastTileId) continue
      lastTileId = tileId
      if (seenTiles.has(tileId)) continue
      seenTiles.add(tileId)
      addDemTileKeys(tileKeys, lat, lon, demZoomActive(dist))
    }
  }

  // Coarse fallback coverage so missing high-z tiles never punch holes.
  for (let j = 0; j <= resolution; j += Math.max(1, Math.floor(resolution / 32))) {
    for (let i = 0; i <= resolution; i += Math.max(1, Math.floor(resolution / 32))) {
      const u = i / resolution
      const v = j / resolution
      const east = -radiusM + u * radiusM * 2
      const north = -radiusM + v * radiusM * 2
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      for (const z of [PLANET_DEM_MAX_ZOOM, 10, 8] as const) {
        addDemTileKeys(tileKeys, lat, lon, z)
      }
    }
  }

  let progressHandle: LocalTerrainHandle | null = null
  let lastCacheHitRatio: number | undefined
  const notifyProgress = (
    phase: TerrainLoadPhase,
    progress: number,
    cacheHitRatio?: number,
  ) => {
    if (cacheHitRatio != null) lastCacheHitRatio = cacheHitRatio
    if (progressHandle) {
      progressHandle.stats.phase = phase
      progressHandle.stats.progress = progress
      if (phase === 'ready') progressHandle.ready = true
    }
    input.onProgress?.({
      phase,
      progress,
      cacheHitRatio: cacheHitRatio ?? lastCacheHitRatio,
    })
  }
  notifyProgress('dem', 0.08)

  // First pass: planet parents (every fine key has one) plus the native tiles
  // under the observer, so the spot height and foreground are final while the
  // rest of the disc is still coarse.
  const firstPassKeys = new Set<string>()
  for (const key of tileKeys) {
    if (Number(key.slice(0, key.indexOf('/'))) <= PLANET_DEM_MAX_ZOOM) firstPassKeys.add(key)
  }
  for (let north = -FIRST_PASS_NATIVE_M; north <= FIRST_PASS_NATIVE_M; north += 50) {
    for (let east = -FIRST_PASS_NATIVE_M; east <= FIRST_PASS_NATIVE_M; east += 50) {
      const dist = Math.hypot(east, north)
      if (dist > FIRST_PASS_NATIVE_M) continue
      const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
      addDemTileKeys(firstPassKeys, lat, lon, demZoomActive(dist))
    }
  }
  const secondPassKeys = [...tileKeys]
    .filter((key) => !firstPassKeys.has(key))
    .map((key) => ({ key, dist: demTileDistanceM(key, input.lat, input.lon) }))
    .sort((a, b) => a.dist - b.dist)
    .map(({ key }) => key)
  const fetchDemKeys = (keys: string[], onTick?: (done: number) => void) => {
    let completedTiles = 0
    let lastProgressAt = performance.now()
    return mapPool(keys, activeFetchConcurrency, async (key) => {
      input.signal?.throwIfAborted()
      const parts = key.split('/')
      const tile = await resolveDemTile(
        Number(parts[0]),
        Number(parts[1]),
        Number(parts[2]),
      )
      cache.set(key, tile)
      completedTiles++
      const now = performance.now()
      if (onTick && now - lastProgressAt >= 200) {
        onTick(completedTiles / keys.length)
        lastProgressAt = now
      }
    })
  }
  await fetchDemKeys([...firstPassKeys], (done) => notifyProgress('dem', 0.08 + 0.14 * done))
  performance.mark('terrain:dem-fetched')
  const demTouch =
    (tileSession?.gen === sessionGen
      ? tileSession.demHits + tileSession.demMisses
      : 0) || 0
  const demHits = tileSession?.gen === sessionGen ? tileSession.demHits : 0
  const cacheHitRatio = demTouch > 0 ? demHits / demTouch : 0
  // Warm working set: DEM phase is mostly reuse â nudge the loader forward.
  notifyProgress('dem', cacheHitRatio >= 0.7 ? 0.28 : 0.22, cacheHitRatio)

  const demAtSpot = elevationFromCache(
    input.lat,
    input.lon,
    0,
    cache,
    input.centerElevationM,
  )

  const positions = new Float32Array((resolution + 1) * (resolution + 1) * 3)
  const uvs = new Float32Array((resolution + 1) * (resolution + 1) * 2)
  const indices = new Uint32Array(resolution * resolution * 6)
  let minH = Infinity
  let maxH = -Infinity

  const mid = Math.floor(resolution / 2)
  const spotIdx = mid * (resolution + 1) + mid
  /** Fills the near grid from the DEM cache as it stands; returns the spot height. */
  const fillNearGrid = async (fixedSpotElev?: number): Promise<number> => {
    const elevationAt = createSweepElevationSampler(cache, demAtSpot)
    for (let j = 0; j <= resolution; j++) {
      if (performance.now() - sliceStarted > 5) await yieldRow()
      for (let i = 0; i <= resolution; i++) {
        const u = i / resolution
        const v = j / resolution
        const east = -radiusM + u * radiusM * 2
        const north = -radiusM + v * radiusM * 2
        const dist = Math.hypot(east, north)
        const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
        const elev = elevationAt(lat, lon, dist)
        const h = (elev - demAtSpot) * VERTICAL_EXAGGERATION
        const idx = j * (resolution + 1) + i
        positions[idx * 3] = east
        positions[idx * 3 + 1] = h
        positions[idx * 3 + 2] = -north
        uvs[idx * 2] = east / (radiusM * 2) + 0.5
        uvs[idx * 2 + 1] = 0.5 - north / (radiusM * 2)
      }
    }

    const spotElev =
      fixedSpotElev ?? positions[spotIdx * 3 + 1]! / VERTICAL_EXAGGERATION + demAtSpot
    if (Number.isFinite(spotElev)) {
      for (let k = 0; k < positions.length; k += 3) {
        const elev = positions[k + 1]! / VERTICAL_EXAGGERATION + demAtSpot
        positions[k + 1] = (elev - spotElev) * VERTICAL_EXAGGERATION
      }
    }
    // Same curvature as far LOD â without this, a ~70 m vertical crack opens at
    // the seam and the sunset sky leaks through as a yellow âholeâ.
    minH = Infinity
    maxH = -Infinity
    for (let k = 0; k < positions.length; k += 3) {
      const dist = Math.hypot(positions[k]!, positions[k + 2]!)
      const h = positions[k + 1]! - earthCurvatureDropM(dist)
      positions[k + 1] = h
      if (h < minH) minH = h
      if (h > maxH) maxH = h
    }
    return spotElev
  }
  const spotGridElev = await fillNearGrid()

  for (let j = 0; j < resolution; j++) {
    if (performance.now() - sliceStarted > 5) await yieldRow()
    for (let i = 0; i < resolution; i++) {
      const a = j * (resolution + 1) + i
      const b = a + 1
      const c = a + (resolution + 1)
      const d = c + 1
      const offset = (j * resolution + i) * 6
      indices[offset] = a
      indices[offset + 1] = b
      indices[offset + 2] = c
      indices[offset + 3] = b
      indices[offset + 4] = d
      indices[offset + 5] = c
    }
  }

  const baseElev = Number.isFinite(spotGridElev) ? spotGridElev : demAtSpot
  const sampleTerrainElevMsl = (east: number, north: number, fallback = demAtSpot) => {
    const dist = Math.hypot(east, north)
    const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
    const zoom = Math.max(DEM_MIN_FALLBACK_Z, demZoomForDistance(dist) - qualityPreset.demZoomOffset)
    return elevationFromCache(lat, lon, dist, cache, fallback, zoom)
  }
  const sampleTerrainY = (east: number, north: number, fallback = demAtSpot) => {
    const dist = Math.hypot(east, north)
    const elev = sampleTerrainElevMsl(east, north, fallback)
    return (
      (elev - baseElev) * VERTICAL_EXAGGERATION - earthCurvatureDropM(dist)
    )
  }

  // Preview mesh first (no edge refine yet) so the view isn't blocked ~10Ã longer
  // than MapLibre's progressive tiles.
  performance.mark('terrain:near-mesh')
  let previewTexture = await buildPreviewImageryTexture(
    input.lat,
    input.lon,
    radiusM,
  )

  performance.mark('terrain:preview-imagery')
  // Until the full refine, the grid draws its outer faces and a child mesh
  // draws the densified spot window, so a DEM refresh only re-uploads the
  // window plus the grid vertices (never the whole index).
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(gridFacesOutsideSpot(indices, resolution), 1))
  let spotMesh: THREE.Mesh | null = null
  const spotGeometry = (patch: SpotPatch): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(patch.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(patch.uvs, 2))
    g.setIndex(new THREE.BufferAttribute(patch.indices, 1))
    computeVertexNormalsExact(g)
    computeVertexNormalsExact(geometry)
    // Rim vertices carry faces from both meshes: one shared normal, no seam.
    const outer = geometry.getAttribute('normal').array as Float32Array
    const inner = g.getAttribute('normal').array as Float32Array
    for (const v of patch.rim) {
      const o = patch.gridVertex[v]! * 3
      const x = outer[o]! + inner[v * 3]!
      const y = outer[o + 1]! + inner[v * 3 + 1]!
      const z = outer[o + 2]! + inner[v * 3 + 2]!
      const s = 1 / (Math.hypot(x, y, z) || 1)
      outer[o] = inner[v * 3] = x * s
      outer[o + 1] = inner[v * 3 + 1] = y * s
      outer[o + 2] = inner[v * 3 + 2] = z * s
    }
    return g
  }
  const firstSpot = await refineGridAroundSpot(
    positions,
    uvs,
    resolution,
    sampleTerrainY,
    () => input.signal?.aborted === true,
  )
  if (!firstSpot) input.signal?.throwIfAborted()
  const firstSpotGeometry = spotGeometry(firstSpot!)
  performance.mark('terrain:preview-grid')
  // Nested atlas textures â filled after preview; shader always declares slots.
  const atlasSlots = {
    wide: null as THREE.CanvasTexture | null,
    mid: null as THREE.CanvasTexture | null,
    near: null as THREE.CanvasTexture | null,
    ultra: null as THREE.CanvasTexture | null,
  }
  const atlasUniforms = {
    uWideMap: { value: null as THREE.Texture | null },
    uMidMap: { value: null as THREE.Texture | null },
    uNearMap: { value: null as THREE.Texture | null },
    uUltraNearMap: { value: null as THREE.Texture | null },
  }

  // MeshBasic = MapLibre-like unlit ortho (Standard+sunset was crushing satellite).
  const material = new THREE.MeshBasicMaterial({
    color: previewTexture ? 0xffffff : 0xc4a574,
    map: previewTexture ?? null,
    side: THREE.FrontSide,
  })
  const eyeHeight = { value: TRIPOD_HEIGHT_M }
  const eyeXZ = { value: new THREE.Vector2(0, 0) }
  const atlasWeights = {
    wide: { value: 0 },
    mid: { value: 0 },
    near: { value: 0 },
    ultra: { value: 0 },
  }
  material.userData.eyeHeight = eyeHeight
  material.userData.eyeXZ = eyeXZ
  material.userData.moonLight = { value: new THREE.Vector3() }
  material.userData.atlasWeights = atlasWeights
  material.userData.atlasUniforms = atlasUniforms
  material.userData.isOrthoTerrain = true
  attachSatelliteCorrection(material)
  material.userData.satelliteSettings = previewTexture ? sampleSatellite(previewTexture.image) : undefined
  const atlasEpoch = { value: 0 }
  const previousCompile = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile?.call(material, shader, renderer)
    shader.uniforms.uMoonLight = material.userData.moonLight
    shader.uniforms.uEyeY = eyeHeight
    shader.uniforms.uEyeXZ = eyeXZ
    shader.uniforms.uWideMap = atlasUniforms.uWideMap
    shader.uniforms.uMidMap = atlasUniforms.uMidMap
    shader.uniforms.uNearMap = atlasUniforms.uNearMap
    shader.uniforms.uUltraNearMap = atlasUniforms.uUltraNearMap
    shader.uniforms.uWideW = atlasWeights.wide
    shader.uniforms.uMidW = atlasWeights.mid
    shader.uniforms.uNearW = atlasWeights.near
    shader.uniforms.uUltraW = atlasWeights.ultra
    if (!shader.vertexShader.includes('uniform float uEyeY')) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uEyeY;
           uniform vec2 uEyeXZ;
           varying vec2 vTerrainXZ;
           varying vec3 vAstroPos;
           varying vec3 vAstroNrm;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainXZ = position.xz;
           vAstroPos = position;
           vAstroNrm = normal;
           float groundDist = length(transformed.xz - uEyeXZ);
           float ceiling = uEyeY - 0.35;
           float rise = smoothstep(4.0, 18.0, groundDist);
           if (transformed.y > ceiling) transformed.y = mix(ceiling, transformed.y, rise);`,
        )
    }
    // Re-inject whenever the program is (re)built â epoch bumps on each atlas.
    if (
      shader.fragmentShader.includes('#include <map_fragment>') &&
      !shader.fragmentShader.includes('ASTRO_NESTED_ATLAS')
    ) {
      const wide = mixAtlasGlsl('uWideMap', WIDE_DETAIL_RADIUS_M)
      const midA = mixAtlasGlsl('uMidMap', MID_DETAIL_RADIUS_M)
      const nearA = mixAtlasGlsl('uNearMap', NEAR_RADIUS_M)
      const ultraA = mixAtlasGlsl('uUltraNearMap', ULTRA_NEAR_RADIUS_M)
      const nearDiam = (radiusM * 2).toFixed(1)
      const feetDetail = `
           {
             // NEVER dFdx/dFdy hillshade under stereographic warp â screen
             // derivatives explode into black squares / crushed tiles.
             vec3 nrm = normalize(vAstroNrm);
             float shade = clamp(0.72 + 0.38 * nrm.y, 0.55, 1.08);
             diffuseColor.rgb *= shade;
             ${MOON_SLOPE_GLSL}
             float groundR = length(vTerrainXZ);
             float closeW = 1.0 - smoothstep(6.0, 160.0, groundR);
             if (closeW > 0.001) {
               vec3 base = diffuseColor.rgb;
               float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
               vec3 contrasted = clamp(base + (base - vec3(luma)) * 1.15, 0.0, 1.0);
               diffuseColor.rgb = mix(base, contrasted, closeW * 0.7);
             }
           }`
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           #define ASTRO_NESTED_ATLAS 1
           uniform vec3 uMoonLight;
           varying vec2 vTerrainXZ;
           varying vec3 vAstroPos;
           varying vec3 vAstroNrm;${wide.decl}${midA.decl}${nearA.decl}${ultraA.decl}
           uniform float uWideW;
           uniform float uMidW;
           uniform float uNearW;
           uniform float uUltraW;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           // World-XZ base sample ? survives stereographic vertex warp.
           #ifdef USE_MAP
           {
             vec2 wuv = vTerrainXZ / ${nearDiam} + vec2(0.5);
             float bedge = min(min(wuv.x, wuv.y), min(1.0 - wuv.x, 1.0 - wuv.y));
             float bw = smoothstep(0.0, 0.04, bedge);
             if (bw > 0.001) {
               vec4 worldTex = texture2D(map, clamp(wuv, 0.0, 1.0));
               diffuseColor.rgb = mix(diffuseColor.rgb, worldTex.rgb * diffuse, bw);
               diffuseColor.a = mix(diffuseColor.a, worldTex.a, bw);
             }
           }
           #endif
           if (uWideW > 0.5) {${wide.mix}}
           if (uMidW > 0.5) {${midA.mix}}
           if (uNearW > 0.5) {${nearA.mix}}
           if (uUltraW > 0.5) {${ultraA.mix}}
           ${feetDetail}`,
        )
    }
  }
  const previousKey = material.customProgramCacheKey.bind(material)
  material.customProgramCacheKey = () =>
    `eye-clear-v21|isoYShade|atlasEdge|stel|e${atlasEpoch.value}|w${atlasWeights.wide.value}|m${atlasWeights.mid.value}|n${atlasWeights.near.value}|u${atlasWeights.ultra.value}|${previousKey()}`
  // Exact handoff â overlap z-fights under log-depth (polygonOffset is a no-op).
  attachRadiusBandDiscard(material, 0, MID_DETAIL_INNER_M * 1.08)
  // Stel on terrain (terrainSafe) so stereo matches the sky. Ortho is sampled
  // from world XZ above â not mesh UVs â so the warp can't smear the satellite.
  attachStelProjector(material, { terrainSafe: true })

  // 1Ã1 placeholders so sampler uniforms are never null before atlases load.
  const placeholder = (() => {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    const t = new THREE.CanvasTexture(c)
    t.needsUpdate = true
    return t
  })()
  atlasUniforms.uWideMap.value = placeholder
  atlasUniforms.uMidMap.value = placeholder
  atlasUniforms.uNearMap.value = placeholder
  atlasUniforms.uUltraNearMap.value = placeholder

  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.name = 'local-terrain'
  mesh.renderOrder = 0
  spotMesh = new THREE.Mesh(firstSpotGeometry, material)
  spotMesh.frustumCulled = false
  spotMesh.name = 'local-terrain-spot'
  mesh.add(spotMesh)
  const replaceSpot = (g: THREE.BufferGeometry | null) => {
    if (!spotMesh) return
    const old = spotMesh.geometry
    if (g) {
      spotMesh.geometry = g
    } else {
      mesh.remove(spotMesh)
      spotMesh = null
    }
    old.dispose()
  }

  let adaptFn: (ex: number, ey: number, ez: number) => boolean = () => false
  const detailDisposers: Array<() => void> = []
  let farDispose: (() => void) | null = null
  let farMaterials: Array<THREE.MeshBasicMaterial | THREE.MeshStandardMaterial> =
    []
  let disposed = false
  let fullTexture: THREE.CanvasTexture | null = null

  const handle: LocalTerrainHandle = {
    mesh,
    farMesh: null,
    materials: [material],
    adaptToEye: (ex, ey, ez) => adaptFn(ex, ey, ez),
    groundYAt: sampleTerrainY,
    groundElevationMslAt: sampleTerrainElevMsl,
    cachedElevationMslAt: (east, north) => sampleTerrainElevMsl(east, north, NaN),
    baseElevationM: baseElev,
    verticalExaggeration: VERTICAL_EXAGGERATION,
    ready: false,
    stats: {
      minH,
      maxH,
      tiles: [...cache.values()].filter(Boolean).length,
      demMaxZ: DEM_MAX_ZOOM,
      farRadiusM: 0,
      phase: 'preview',
      progress: 0.3,
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      for (let i = 0; i < previews.length; i++) retirePreview(i)
      replaceSpot(null)
      geometry.dispose()
      material.dispose()
      previewTexture?.dispose()
      fullTexture?.dispose()
      atlasSlots.wide?.dispose()
      atlasSlots.mid?.dispose()
      atlasSlots.near?.dispose()
      atlasSlots.ultra?.dispose()
      placeholder.dispose()
      mesh.removeFromParent()
      handle.farMesh?.removeFromParent()
      for (const disposeDetail of detailDisposers.splice(0)) disposeDetail()
      farDispose?.()
    },
  }
  // Keep the complete horizon drawable while sharper imagery and DEMs load.
  const previews = await Promise.all([
    { innerM: Math.min(radiusM * 0.9, MID_DETAIL_INNER_M), outerM: MID_DETAIL_RADIUS_M, zoom: 10 },
    { innerM: WIDE_DETAIL_INNER_M, outerM: WIDE_DETAIL_RADIUS_M, zoom: 9 },
    { innerM: FAR_TERRAIN_INNER_M, outerM: FAR_TERRAIN_RADIUS_M, zoom: 7 },
  ].map(({ innerM, outerM, zoom }) => buildTerrainLodRing({
    lat: input.lat, lon: input.lon, baseElev, cache, previewZoom: zoom, renderOrder: -4,
    ring: { name: 'preview-' + outerM, innerM, outerM, resolution: 160,
      imageryZooms: [zoom], atlasSize: 512 },
  })))
  performance.mark('terrain:preview-rings')
  for (const preview of previews) mesh.add(preview.mesh)
  const activePreviews: Array<(typeof previews)[number] | null> = previews
  const retirePreview = (index: number) => {
    const preview = activePreviews[index]
    if (!preview) return
    activePreviews[index] = null
    mesh.remove(preview.mesh)
    preview.dispose()
  }
  const previewMaterials = () => activePreviews.flatMap(p => p ? [p.material] : [])
  handle.materials = [material, ...previewMaterials()]
  progressHandle = handle
  notifyProgress('preview', 0.32)
  if (input.signal?.aborted) {
    handle.dispose()
    input.signal.throwIfAborted()
  }
  input.onPreview?.(handle)
  if (disposed) return handle

  // ?? Upgrade path (full ortho + nested discs + refine + far LOD) ??
  const enableAtlas = (
    slot: 'wide' | 'mid' | 'near' | 'ultra',
    tex: THREE.CanvasTexture | null,
  ) => {
    if (!tex || disposed) {
      tex?.dispose()
      return
    }
    atlasSlots[slot] = tex
    const uniformKey =
      slot === 'wide'
        ? 'uWideMap'
        : slot === 'mid'
          ? 'uMidMap'
          : slot === 'near'
            ? 'uNearMap'
            : 'uUltraNearMap'
    atlasUniforms[uniformKey].value = tex
    atlasWeights[slot].value = 1
    atlasEpoch.value += 1
    // Force program rebuild so sampler uniforms re-bind to the new atlases.
    material.needsUpdate = true
  }

  // Second pass: native DEM tiles nearest-first, while the ortho atlases land
  // nearest-first too (feet, then the near core, then the 6 km base). Each
  // atlas stays sequential: waiting on full+near+ultra together starved the
  // core for minutes while ~6k Esri tiles downloaded.
  const sharpenRelief = async () => {
    await fetchDemKeys(secondPassKeys)
    if (disposed) return
    await fillNearGrid(spotGridElev)
    if (disposed) return
    const spot = await refineGridAroundSpot(positions, uvs, resolution, sampleTerrainY, () => disposed)
    if (!spot || disposed) return
    // Grid vertices and spot window swap in the same frame: no rim crack.
    geometry.getAttribute('position').needsUpdate = true
    replaceSpot(spotGeometry(spot))
    handle.stats.minH = minH
    handle.stats.maxH = maxH
    handle.stats.tiles = [...cache.values()].filter(Boolean).length
    performance.mark('terrain:dem-sharp')
    input.onUpgrade?.(handle)
  }
  const maxAtlasSize = limitDetail ? 2048 : 4096
  const sharpenImagery = async () => {
    if (qualityPreset.loadUltraNear) {
      const ultraMap = await buildForegroundImageryTexture(input.lat, input.lon, ULTRA_NEAR_RADIUS_M, maxAtlasSize)
      if (disposed) {
        ultraMap?.dispose()
        return
      }
      enableAtlas('ultra', ultraMap)
      notifyProgress('ortho', 0.44)
      input.onUpgrade?.(handle)
    }

    if (qualityPreset.loadNearAtlas) {
      const nearMap = await buildForegroundImageryTexture(input.lat, input.lon, NEAR_RADIUS_M, maxAtlasSize)
      if (disposed) {
        nearMap?.dispose()
        return
      }
      enableAtlas('near', nearMap)
      notifyProgress('ortho', 0.5)
      input.onUpgrade?.(handle)
    }
    performance.mark('terrain:near-atlases')

    const fullMap = await buildImageryTexture(input.lat, input.lon, radiusM, maxAtlasSize)
    if (disposed) {
      fullMap?.dispose()
      return
    }
    if (fullMap) {
      const prev = material.map
      if (!previewTexture) material.userData.satelliteSettings = sampleSatellite(fullMap.image)
      material.map = fullMap
      fullTexture = fullMap
      material.color.set(0xffffff)
      material.needsUpdate = true
      if (prev && prev !== fullMap) prev.dispose()
      previewTexture = null
    }
    performance.mark('terrain:full-ortho')
  }
  notifyProgress('ortho', 0.4)
  await Promise.all([sharpenRelief(), sharpenImagery()])
  if (disposed) return handle
  handle.stats.tiles = [...cache.values()].filter(Boolean).length
  notifyProgress('ortho', 0.58)
  input.onUpgrade?.(handle)
  if (input.beforeRefine) {
    await input.beforeRefine()
    if (disposed) return handle
  }

  const refined = await refineTerrainEdges(
    positions,
    uvs,
    indices,
    (east, north) => sampleTerrainY(east, north, NaN),
    () => disposed,
    MAX_TERRAIN_EXTRA_VERTS,
    { gridResolution: resolution },
  )
  if (!refined || disposed) {
    return handle
  }
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(refined.positions, 3),
  )
  geometry.setAttribute('uv', new THREE.BufferAttribute(refined.uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(refined.indices, 1))
  geometry.deleteAttribute('normal')
  computeVertexNormalsExact(geometry)
  replaceSpot(null)
  performance.mark('terrain:refined')
  // A missing tile must not inject the tripod altitude into an edge profile.
  const refine = await createAdaptiveRefine(
    mesh, radiusM, (east, north) => sampleTerrainY(east, north, NaN), () => disposed,
  )
  if (disposed) {
    refine.dispose()
    return handle
  }
  detailDisposers.push(refine.dispose)
  adaptFn = refine.adapt
  handle.tripodYAt = refine.surfaceY

  performance.mark('terrain:adaptive')
  const detailMaterials: THREE.MeshBasicMaterial[] = []

  // Detail discs next (second plan), then far rings — sequential so a slow
  // ring never starves the sharp core.
  notifyProgress('detail', 0.62)
  if (qualityPreset.loadDetailMid) {
    try {
      const detailMid = await buildDetailTerrainDisc({
        lat: input.lat,
        lon: input.lon,
        baseElev,
        cache,
        radiusM: MID_DETAIL_RADIUS_M,
        innerRadiusM: MID_DETAIL_INNER_M,
        resolution: Math.min(qualityPreset.detailMid.resolution, limitDetail ? 384 : Infinity),
        imageryZooms: qualityPreset.detailMid.imageryZooms,
        atlasSize: Math.min(qualityPreset.detailMid.atlasSize, maxAtlasSize),
        name: 'mid',
        renderOrder: 2,
        buildTexture: !limitDetail && qualityPreset.useHighDetailBake
          ? buildMidDetailImageryTexture
          : undefined,
      })
      if (!disposed) {
        mesh.add(detailMid.mesh)
        retirePreview(0)
        detailMaterials.push(detailMid.material)
        detailDisposers.push(detailMid.dispose)
        handle.materials = [material, ...detailMaterials, ...previewMaterials()]
        notifyProgress('detail', 0.72)
        input.onUpgrade?.(handle)
      } else {
        detailMid.dispose()
      }
    } catch (err) {
      console.error('[terrain:detail-mid]', err)
    }
  }

  if (qualityPreset.loadDetailWide) {
    try {
      const detailWide = await buildDetailTerrainDisc({
        lat: input.lat,
        lon: input.lon,
        baseElev,
        cache,
        radiusM: WIDE_DETAIL_RADIUS_M,
        innerRadiusM: WIDE_DETAIL_INNER_M,
        resolution: Math.min(qualityPreset.detailWide.resolution, limitDetail ? 384 : Infinity),
        imageryZooms: qualityPreset.detailWide.imageryZooms,
        atlasSize: Math.min(qualityPreset.detailWide.atlasSize, maxAtlasSize),
        name: 'wide',
        renderOrder: 1,
        buildTexture: !limitDetail && qualityPreset.useHighDetailBake
          ? buildWideDetailImageryTexture
          : undefined,
      })
      if (!disposed) {
        mesh.add(detailWide.mesh)
        retirePreview(1)
        detailMaterials.push(detailWide.material)
        detailDisposers.push(detailWide.dispose)
        handle.materials = [material, ...detailMaterials, ...previewMaterials()]
        notifyProgress('detail', 0.8)
        input.onUpgrade?.(handle)
      } else {
        detailWide.dispose()
      }
    } catch (err) {
      console.error('[terrain:detail-wide]', err)
    }
  }

  if (disposed) {
    return handle
  }

  handle.materials = [material, ...detailMaterials, ...previewMaterials()]
  handle.stats.tiles = [...cache.values()].filter(Boolean).length
  performance.mark('terrain:detail-discs')
  notifyProgress('far', 0.84)
  input.onUpgrade?.(handle)

  try {
    const far = await buildFarTerrainMesh({
      farMode: qualityPreset.farRings,
      lat: input.lat,
      lon: input.lon,
      baseElev,
      cache,
    })
    if (!disposed) {
      farDispose = far.dispose
      farMaterials = [...detailMaterials, ...far.materials]
      handle.farMesh = far.mesh
      // Keep the summit and its matching horizon together until the final
      // patch takes over. Never show a frame of the coarse summit in between.
      const held = activePreviews[2]
      if (held && handle.targetPreview && !handle.targetPreview.aborted) {
        for (const mat of far.materials) mat.visible = false
        handle.targetPreview.addEventListener('abort', () => {
          if (disposed) return
          for (const mat of far.materials) mat.visible = true
          const index = handle.materials.indexOf(held.material)
          if (index >= 0) handle.materials.splice(index, 1)
          retirePreview(2)
        }, { once: true })
      } else retirePreview(2)
      handle.materials = [material, ...farMaterials, ...previewMaterials()]
      handle.stats.farRadiusM = FAR_TERRAIN_RADIUS_M
      handle.stats.tiles = [...cache.values()].filter(Boolean).length
      performance.mark('terrain:far-rings')
      notifyProgress('ready', 1)
      input.onUpgrade?.(handle)
    } else {
      far.dispose()
    }
  } catch (err) {
    console.error('[terrain:far]', err)
    notifyProgress('ready', 1)
  }

  if (input.mobileTerrain) {
    // Keep the near tiles only. Long Find Spot sight lines can use the
    // already rendered far rings without retaining their decoded tiles.
    for (const key of cache.keys()) {
      if (!tileKeys.has(key)) cache.delete(key)
    }
    if (tileSession?.gen === sessionGen) pruneTileCachesToWorkingSet(tileKeys, [])
  }
  const readCached = createSweepElevationSampler(cache, NaN, d =>
    Math.max(DEM_MIN_FALLBACK_Z, demZoomForDistance(d) - qualityPreset.demZoomOffset))
  const farLayers = input.mobileTerrain && handle.farMesh
    ? targetRings(handle).filter(layer => layer.radius > WIDE_DETAIL_RADIUS_M) : []
  handle.cachedElevationMslAt = (east, north) => {
    const d = Math.hypot(east, north)
    const { lat, lon } = enuToLatLon(east, north, input.lat, input.lon)
    const cached = readCached(lat, lon, d)
    if (Number.isFinite(cached)) return cached
    for (const { geometry, inner, radius } of farLayers) {
      if (d < inner || d > radius) continue
      const y = gridHeight(geometry.getAttribute('position'), radius, east, north, geometry.userData.missingHeight)
      if (Number.isFinite(y)) return baseElev + (y + earthCurvatureDropM(d)) / VERTICAL_EXAGGERATION
    }
    return NaN
  }
  handle.ready = true
  handle.stats.phase = 'ready'
  handle.stats.progress = 1
  // Forget previous spot: keep only tiles touched by this build.
  return handle
}

/**
 * Instant black ground for sky-only testing â no DEM / ortho fetches.
 *
 * A flat disc shreds under stereographic (gray wedges / black holes). Use a
 * dense lower hemisphere (same family as the sky dome) so every projector
 * gets a smooth black fill below the horizon.
 */
export function createFlatLocalTerrainMesh(input: {
  centerElevationM: number
  /** Shell radius (m). Default inside the sky dome, past far LOD. */
  radiusM?: number
}): LocalTerrainHandle {
  const radiusM = input.radiusM ?? 300_000
  // Lower hemi: phiStart=Ï/2 (horizon) â Ï (nadir). Dense like the sky dome.
  const geometry = new THREE.SphereGeometry(
    radiusM,
    256,
    128,
    0,
    Math.PI * 2,
    Math.PI / 2,
    Math.PI / 2,
  )
  // Pure black â ImmersiveView must not re-tint this with day albedo.
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000,
    side: THREE.BackSide,
    depthWrite: true,
  })
  const eyeHeight = { value: TRIPOD_HEIGHT_M }
  const eyeXZ = { value: new THREE.Vector2(0, 0) }
  material.userData.eyeHeight = eyeHeight
  material.userData.eyeXZ = eyeXZ
  material.userData.isFlatTerrain = true
  attachStelProjector(material, { terrainSafe: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.name = 'local-terrain-flat'
  mesh.renderOrder = 0
  let disposed = false
  return {
    mesh,
    farMesh: null,
    materials: [material],
    adaptToEye: () => false,
    groundYAt: () => 0,
    groundElevationMslAt: () => input.centerElevationM,
    baseElevationM: input.centerElevationM,
    verticalExaggeration: 1,
    ready: true,
    stats: {
      minH: input.centerElevationM,
      maxH: input.centerElevationM,
      tiles: 0,
      demMaxZ: 0,
      farRadiusM: radiusM,
      phase: 'ready',
      progress: 1,
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      geometry.dispose()
      material.dispose()
      mesh.removeFromParent()
    },
  }
}
