/// <reference lib="webworker" />
/**
 * Off-main-thread Terrarium decode + offshore spike cleanup.
 * Detection runs on the z≤12 planet level over a 3×3 tile mosaic; deeper
 * tiles inherit their z12 ancestor's mask.
 */
import {
  findSeaSpikes,
  flattenSeaSpikes,
  SEA_LEVEL_M,
  SEA_SPIKE_DETECT_ZOOM,
  terrariumHeights,
  terrariumPixelSizeM,
  TERRARIUM_TILE_PX as TILE,
  tileHasCoast,
} from './demSeaSpikes'
import { loadMapterhornTile } from './mapterhornTileUrl'
import { setTileStoreRelay, type TileSource } from './tileStore'

export type SeaSpikeRequest = {
  id: number
  z: number
  x: number
  y: number
  bytes: ArrayBuffer
  /** 'rgba' → decoded pixels; 'bytes' → image bytes (re-encoded only if changed). */
  want: 'rgba' | 'bytes'
}

export type SeaSpikeResponse = {
  id: number
  rgba?: Uint8ClampedArray
  bytes?: ArrayBuffer
  changed?: boolean
  error?: string
}

/** Worker → main: a neighbour tile fetched here, for the main thread to store. */
export type SeaSpikeStoreMessage = { store: { source: TileSource; url: string; blob: Blob } }

setTileStoreRelay((source, url, blob) => {
  self.postMessage({ store: { source, url, blob } } satisfies SeaSpikeStoreMessage)
})

// Per worker: 1 MB per decoded tile, 256 KB per non-empty mask.
const HEIGHTS_LIMIT = 12
const MASK_LIMIT = 48
const heightsCache = new Map<string, Promise<Float32Array | null>>()
const maskCache = new Map<string, Promise<Uint8Array | null>>()

const canvas = new OffscreenCanvas(TILE, TILE)
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
const MOSAIC = TILE * 3
let mosaic: Float32Array | null = null

function remember<T>(map: Map<string, T>, key: string, value: T, limit: number) {
  map.set(key, value)
  while (map.size > limit) map.delete(map.keys().next().value!)
}

async function decode(bytes: ArrayBuffer): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const bitmap = await createImageBitmap(new Blob([bytes]), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  ctx.clearRect(0, 0, TILE, TILE)
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return ctx.getImageData(0, 0, TILE, TILE).data
}

function tileHeights(z: number, x: number, y: number): Promise<Float32Array | null> {
  const n = 2 ** z
  if (y < 0 || y >= n) return Promise.resolve(null)
  x = ((x % n) + n) % n
  const key = `${z}/${x}/${y}`
  const hit = heightsCache.get(key)
  if (hit) return hit
  const pending = (async () => {
    try {
      const tile = await loadMapterhornTile(z, x, y, { timeoutMs: 20_000 })
      if (tile.kind !== 'ok') return null
      return terrariumHeights(await decode(tile.bytes))
    } catch {
      return null
    }
  })()
  remember(heightsCache, key, pending, HEIGHTS_LIMIT)
  return pending
}

function detectMask(
  z: number,
  x: number,
  y: number,
  center?: Float32Array,
): Promise<Uint8Array | null> {
  const key = `${z}/${x}/${y}`
  const hit = maskCache.get(key)
  if (hit) return hit
  const pending = (async () => {
    const mid = center ?? (await tileHeights(z, x, y))
    if (!mid || !tileHasCoast(mid)) return null
    const tiles = await Promise.all(
      [-1, 0, 1].flatMap((dy) =>
        [-1, 0, 1].map((dx) =>
          dx === 0 && dy === 0 ? mid : tileHeights(z, x + dx, y + dy),
        ),
      ),
    )
    mosaic ??= new Float32Array(MOSAIC * MOSAIC)
    // Unknown neighbours count as land so nothing touching them is flagged.
    const unknown = SEA_LEVEL_M + 1
    for (let ty = 0; ty < 3; ty++) {
      for (let tx = 0; tx < 3; tx++) {
        const t = tiles[ty * 3 + tx]
        for (let j = 0; j < TILE; j++) {
          const row = (ty * TILE + j) * MOSAIC + tx * TILE
          if (t) mosaic.set(t.subarray(j * TILE, (j + 1) * TILE), row)
          else mosaic.fill(unknown, row, row + TILE)
        }
      }
    }
    return findSeaSpikes(
      { heights: mosaic, size: MOSAIC, pad: TILE },
      terrariumPixelSizeM(z, y),
    )
  })()
  remember(maskCache, key, pending, MASK_LIMIT)
  return pending
}

function hasLand(rgba: Uint8ClampedArray): boolean {
  // Terrarium R ≥ 128 ⇔ h ≥ 0; anything above sea level needs a check.
  for (let k = 0; k < rgba.length; k += 4) {
    if (rgba[k]! * 256 + rgba[k + 1]! + rgba[k + 2]! / 256 - 32768 > SEA_LEVEL_M) {
      return true
    }
  }
  return false
}

async function clean(z: number, x: number, y: number, rgba: Uint8ClampedArray<ArrayBuffer>) {
  if (!hasLand(rgba)) return false
  if (z <= SEA_SPIKE_DETECT_ZOOM) {
    const mask = await detectMask(z, x, y, terrariumHeights(rgba))
    return mask ? flattenSeaSpikes(rgba, mask) : false
  }
  const shift = z - SEA_SPIKE_DETECT_ZOOM
  const ax = x >> shift
  const ay = y >> shift
  const mask = await detectMask(SEA_SPIKE_DETECT_ZOOM, ax, ay)
  if (!mask) return false
  const span = TILE / 2 ** shift
  return flattenSeaSpikes(
    rgba,
    mask,
    TILE,
    shift,
    (x - (ax << shift)) * span,
    (y - (ay << shift)) * span,
  )
}

async function encode(rgba: Uint8ClampedArray<ArrayBuffer>): Promise<ArrayBuffer> {
  ctx.putImageData(new ImageData(rgba, TILE, TILE), 0, 0)
  // PNG: lossless in every browser (WebP quality 1 is lossy outside Chromium).
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return blob.arrayBuffer()
}

self.onmessage = async (event: MessageEvent<SeaSpikeRequest>) => {
  const { id, z, x, y, bytes, want } = event.data
  try {
    const rgba = await decode(bytes)
    const changed = await clean(z, x, y, rgba)
    if (want === 'rgba') {
      const msg: SeaSpikeResponse = { id, rgba, changed }
      self.postMessage(msg, [rgba.buffer])
      return
    }
    if (!changed) {
      self.postMessage({ id, changed } satisfies SeaSpikeResponse)
      return
    }
    const out = await encode(rgba)
    self.postMessage({ id, bytes: out, changed } satisfies SeaSpikeResponse, [out])
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    } satisfies SeaSpikeResponse)
  }
}
