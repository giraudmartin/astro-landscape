import { workerPng } from './plMapWorkerClient'
import * as maplibregl from 'maplibre-gl'
import { glowFromBlackMarbleRgb } from './bortleFromRadiance'
import { colorizePlMapPixel } from './bortleMapColors'
import { lightPollutionCogUrl } from './cogConfig'
import { LIGHT_POLLUTION_YEAR } from './lightPollutionProtocol'
import { loadTile } from '../tileStore'
import { plTileBounds, renderPlPixels } from './plMapRender'
export { mercatorTileBbox, mercatorTilePixelToLonLat } from './plMapRender'
import {
  readNativeRasterWindowFromCog,
  resolveLightPollutionCogUrl,
} from './sampleFromCog'

export const PL_MAP_OVERLAY_PROTOCOL = 'astro-pl-map-v18'
export const PL_MAP_OVERLAY_PROTOCOL_URL = `${PL_MAP_OVERLAY_PROTOCOL}://{z}/{x}/{y}`

const TILE = 256
/** GIBS Level8 is seamless; stay on it longer to avoid mid-zoom COG cost/seams. */
const COG_DETAIL_MIN_ZOOM = 7
const GIBS_BASE =
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/${LIGHT_POLLUTION_YEAR}/GoogleMapsCompatible_Level8`

let registeredName = ''

const EMPTY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d,
  0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
])

const tileCache = new Map<string, ArrayBuffer>()
const TILE_CACHE_MAX = 512

/** Cap parallel decodes — overview is light; keep this modest for COG. */
const MAX_IN_FLIGHT = 3
let inFlight = 0
// MapLibre submits the nearest tiles first. Remove obsolete requests immediately.
const waitQueue = new Set<() => void>()

async function withTileSlot<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  while (inFlight >= MAX_IN_FLIGHT) {
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        waitQueue.delete(wake)
        signal.removeEventListener('abort', abort)
        resolve()
      }
      const abort = () => {
        waitQueue.delete(wake)
        reject(signal.reason)
      }
      waitQueue.add(wake)
      signal.addEventListener('abort', abort, { once: true })
    })
  }
  inFlight += 1
  try {
    return await fn()
  } finally {
    inFlight -= 1
    const next = waitQueue.values().next().value
    if (next) next()
  }
}

function parseTileUrl(url: string): { z: number; x: number; y: number } | null {
  const match = /^astro-pl-map-v18:\/\/(\d+)\/(\d+)\/(\d+)/.exec(url)
  if (!match) return null
  return {
    z: Number(match[1]),
    x: Number(match[2]),
    y: Number(match[3]),
  }
}

async function canvasToPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  const out = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('toBlob failed'))),
      'image/png',
    )
  })
  return out.arrayBuffer()
}

/**
 * Fast seamless overview — colourize GIBS 1:1.
 * Never dilate/expand: edge-clamped expand was the Europe tile seams.
 */
async function renderOverviewHeatmap(
  z: number,
  x: number,
  y: number,
): Promise<ArrayBuffer> {
  const gibsUrl = `${GIBS_BASE}/${z}/${y}/${x}.png`
  const tile = await loadTile('gibs', gibsUrl)
  if (tile.kind === 'error' && tile.status === 0) throw new Error('pl map overlay: GIBS unreachable')
  if (tile.kind !== 'ok') return EMPTY_PNG.buffer.slice(0)

  const bitmap = await createImageBitmap(new Blob([tile.bytes], { type: 'image/png' }))
  const canvas = document.createElement('canvas')
  canvas.width = TILE
  canvas.height = TILE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    bitmap.close()
    throw new Error('pl map overlay: no 2d context')
  }
  // GIBS tiles are already 256; draw 1:1 so neighbour edges stay bit-aligned.
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(bitmap, 0, 0, TILE, TILE)
  bitmap.close()

  const img = ctx.getImageData(0, 0, TILE, TILE)
  const data = img.data
  const n = TILE * TILE
  for (let i = 0; i < n; i += 1) {
    const o = i * 4
    const painted = colorizePlMapPixel(
      glowFromBlackMarbleRgb(
        data[o]! / 255,
        data[o + 1]! / 255,
        data[o + 2]! / 255,
      ),
    )
    if (!painted) {
      data[o] = 0
      data[o + 1] = 0
      data[o + 2] = 0
      data[o + 3] = 0
      continue
    }
    data[o] = painted.r
    data[o + 1] = painted.g
    data[o + 2] = painted.b
    data[o + 3] = painted.a
  }
  ctx.putImageData(img, 0, 0)
  return canvasToPng(canvas)
}

declare const __PL_TILE_INDEX__: {
  version: string
  levels: Record<number, [number, number, number, number]>
} | null

function activeIndex() {
  const index = typeof __PL_TILE_INDEX__ === 'undefined' ? null : __PL_TILE_INDEX__
  return lightPollutionCogUrl() === '/light-pollution/viirs-vnl-2024-500m.cog.tif' ? index : null
}

export function bakedTilePath(z: number, x: number, y: number) {
  const index = activeIndex()
  const bounds = index?.levels[z]
  if (!index || !bounds) return null
  const [left, top, right, bottom] = bounds
  if (x < left || x > right || y < top || y > bottom) return null
  return ['/pl-tiles', index.version, z, x, y + '.png'].join('/')
}

// Use the same input fingerprint as the baked PNGs. Never persist an
// unversioned COG or a GIBS substitute under a VIIRS key.
async function cacheRenderedTile(cache: Cache, path: string, png: ArrayBuffer) {
  await cache.put(path, new Response(png, { headers: { 'Content-Type': 'image/png' } }))
  const keys = await cache.keys()
  if (keys.length > TILE_CACHE_MAX) {
    await Promise.all(keys.slice(0, keys.length - TILE_CACHE_MAX + 32).map(key => cache.delete(key)))
  }
}

async function renderFromCog(z: number, x: number, y: number, url: string, signal: AbortSignal) {
  const win = await readNativeRasterWindowFromCog(plTileBounds(z, x, y), url, { maxDim: Infinity })
  signal.throwIfAborted()
  if (!win || win.width < 2 || win.height < 2) return null
  const png = await workerPng(z, x, y, win)
  if (png) return png
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TILE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('pl map overlay: no 2d context')
  ctx.putImageData(new ImageData(renderPlPixels(z, x, y, win), TILE), 0, 0)
  return canvasToPng(canvas)
}

export async function renderPlMapTile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted()
  const key = [z, x, y].join('/')
  const cached = tileCache.get(key)
  if (cached) return cached

  // Static PNGs do not occupy COG decode slots.
  const path = bakedTilePath(z, x, y)
  let data: ArrayBuffer | null = null
  if (path) {
    try {
      const response = await fetch(path, { signal, cache: 'force-cache' })
      if (response.ok && response.headers.get('content-type')?.startsWith('image/png')) {
        data = await response.arrayBuffer()
      }
    } catch {
      signal.throwIfAborted()
    }
  }

  const version = activeIndex()?.version
  const localPath = '/pl-rendered/' + version + '/' + key
  let cache: Cache | undefined
  if (!data && version && z >= COG_DETAIL_MIN_ZOOM) {
    try {
      cache = await caches.open('pl-rendered')
      const hit = await cache.match(localPath)
      if (hit) data = await hit.arrayBuffer()
    } catch {
      // Storage can be disabled or full. Rendering still works.
    }
  }
  signal.throwIfAborted()
  data ??= await withTileSlot(signal, async () => {
    signal.throwIfAborted()
    const again = tileCache.get(key)
    if (again) return again
    if (z < COG_DETAIL_MIN_ZOOM) return renderOverviewHeatmap(z, x, y)

    const raw = lightPollutionCogUrl()
    const url = raw && resolveLightPollutionCogUrl(raw)
    if (url) {
      // Read the requested window directly instead of probing Paris first.
      const rendered = await renderFromCog(z, x, y, url, signal)
      if (rendered) {
        signal.throwIfAborted()
        if (cache) void cacheRenderedTile(cache, localPath, rendered).catch(() => {})
        return rendered
      }
    }
    signal.throwIfAborted()
    return z <= 8 ? renderOverviewHeatmap(z, x, y) : null
  })
  signal.throwIfAborted()
  if (!data) return EMPTY_PNG.buffer.slice(0)
  if (tileCache.size >= TILE_CACHE_MAX) {
    const first = tileCache.keys().next().value
    if (first != null) tileCache.delete(first)
  }
  tileCache.set(key, data)
  return data
}

export function ensurePlMapOverlayProtocol(): void {
  if (registeredName === PL_MAP_OVERLAY_PROTOCOL) return
  if (registeredName) {
    try {
      maplibregl.removeProtocol(registeredName)
    } catch {
      // gone
    }
    tileCache.clear()
  }
  maplibregl.addProtocol(PL_MAP_OVERLAY_PROTOCOL, async (params, controller) => {
    const parsed = parseTileUrl(params.url)
    if (!parsed) throw new Error(`Bad pl-map URL: ${params.url}`)
    const data = await renderPlMapTile(parsed.z, parsed.x, parsed.y, controller.signal)
    return { data: data.slice(0) }
  })
  registeredName = PL_MAP_OVERLAY_PROTOCOL
}
