/**
 * Worker pool for Terrarium decode + offshore spike cleanup (see
 * `demSeaSpikes.ts`). Shared by the MapLibre DEM protocol and the immersive
 * mesh so both draw the same cleaned relief.
 *
 * Jobs route by their z12 ancestor so neighbouring tiles reuse one worker's
 * mosaic / mask cache. Without Worker + OffscreenCanvas (tests, old
 * browsers) callers get `null` and keep their existing decode path.
 */
import { SEA_SPIKE_DETECT_ZOOM } from './demSeaSpikes'
import type { SeaSpikeRequest, SeaSpikeResponse, SeaSpikeStoreMessage } from './demSeaSpikes.worker'
import { storeRelayedTile } from './tileStore'

type Job = {
  resolve: (msg: SeaSpikeResponse) => void
  reject: (error: Error) => void
}

const pending = new Map<number, Job>()
let pool: Worker[] | null = null
let disabled = false
let nextId = 1

function getPool(): Worker[] | null {
  if (pool) return pool
  if (
    disabled ||
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    return null
  }
  const cores = globalThis.navigator?.hardwareConcurrency ?? 4
  const size = Math.min(3, Math.max(1, cores - 2))
  try {
    pool = Array.from({ length: size }, () => {
      const worker = new Worker(
        new URL('./demSeaSpikes.worker.ts', import.meta.url),
        { type: 'module' },
      )
      worker.onmessage = (event: MessageEvent<SeaSpikeResponse | SeaSpikeStoreMessage>) => {
        if ('store' in event.data) {
          const { source, url, blob } = event.data.store
          storeRelayedTile(source, url, blob)
          return
        }
        const job = pending.get(event.data.id)
        if (!job) return
        pending.delete(event.data.id)
        if (event.data.error) job.reject(new Error(event.data.error))
        else job.resolve(event.data)
      }
      worker.onerror = () => {
        // A broken worker disables the pool; callers fall back to main thread.
        disabled = true
        for (const job of pending.values()) job.reject(new Error('dem worker crashed'))
        pending.clear()
        pool?.forEach((w) => w.terminate())
        pool = null
      }
      return worker
    })
  } catch {
    disabled = true
    return null
  }
  return pool
}

function route(z: number, x: number, y: number, size: number): number {
  const shift = Math.max(0, z - SEA_SPIKE_DETECT_ZOOM)
  const ax = x >> shift
  const ay = y >> shift
  return (((ax * 73_856_093) ^ (ay * 19_349_663)) >>> 0) % size
}

function run(
  z: number,
  x: number,
  y: number,
  bytes: ArrayBuffer,
  want: SeaSpikeRequest['want'],
): Promise<SeaSpikeResponse> | null {
  const workers = getPool()
  if (!workers) return null
  const id = nextId++
  // Callers keep their buffer (DEM caches reuse it) — transfer a copy.
  const copy = bytes.slice(0)
  const msg: SeaSpikeRequest = { id, z, x, y, bytes: copy, want }
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    workers[route(z, x, y, workers.length)]!.postMessage(msg, [copy])
  })
}

/** Decoded, cleaned RGBA — or null when the caller should decode itself. */
export async function cleanTerrariumRgba(
  z: number,
  x: number,
  y: number,
  bytes: ArrayBuffer,
): Promise<Uint8ClampedArray | null> {
  try {
    return (await run(z, x, y, bytes, 'rgba'))?.rgba ?? null
  } catch {
    return null
  }
}

/** Image bytes with spikes flattened; the input itself when untouched. */
export async function cleanTerrariumBytes(
  z: number,
  x: number,
  y: number,
  bytes: ArrayBuffer,
): Promise<ArrayBuffer> {
  try {
    const res = await run(z, x, y, bytes, 'bytes')
    return res?.changed && res.bytes ? res.bytes : bytes
  } catch {
    return bytes
  }
}
