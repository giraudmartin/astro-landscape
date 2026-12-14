/**
 * Off-main-thread halo field precompute + session cache.
 *
 * The 360-step terrain screening runs once per (raster, relief, zone) in a
 * worker; render-time sliders only touch uniforms. Results are cached by a
 * content hash so re-entering the same spot is instant.
 */
import {
  computeHaloCooperatively,
  HALO_FIELD_SPEC,
  haloFieldCacheKey,
  type HaloFieldInput,
  type HaloGroundGrid,
  type HaloProjector,
  type HaloRaster,
} from './haloFieldCore'

const CACHE_LIMIT = 4
type Job = {
  controller: AbortController
  users: number
  settled: boolean
  field: Promise<Uint16Array>
  progress: number
  listeners: Set<(value: number) => void>
}
const cache = new Map<string, Job>()
let queue = Promise.resolve()

async function runInWorkers(
  input: HaloFieldInput,
  count: number,
  signal: AbortSignal,
  onProgress: (done01: number) => void,
): Promise<Uint16Array> {
  signal.throwIfAborted()
  if (typeof Worker === 'undefined') return computeHaloCooperatively(input, signal, onProgress)
  const workers: Worker[] = []
  try {
    try {
      for (let i = 0; i < count; i++) {
        workers.push(new Worker(new URL('./haloField.worker.ts', import.meta.url), {
          type: 'module',
        }))
      }
    } catch {
      if (!workers.length) return computeHaloCooperatively(input, signal, onProgress)
    }
    const progress = workers.map(() => 0)
    const { nx, ny, nz } = HALO_FIELD_SPEC
    const field = new Uint16Array(nx * ny * nz * 2)
    const cancelled = new Promise<never>((_, reject) => {
      signal.onabort = () => reject(signal.reason)
    })
    const slices = workers.map((worker, id) => new Promise<void>((resolve, reject) => {
      const start = Math.floor(id * nz / workers.length)
      const end = Math.floor((id + 1) * nz / workers.length)
      worker.onmessage = ({ data }) => {
        if (data.progress != null) {
          progress[id] = data.progress
          onProgress(progress.reduce((a, b) => a + b, 0) / workers.length)
        } else if (data.field?.length === (end - start) * nx * ny * 2) {
          field.set(data.field, start * nx * ny * 2)
          resolve()
        } else {
          reject(new Error(data.error ?? 'Invalid halo field slice'))
        }
      }
      worker.onerror = event => reject(new Error(event.message || 'halo worker crashed'))
      worker.postMessage({ id, input, slice: { start, end } })
    }))
    await Promise.race([Promise.all(slices), cancelled])
    return field
  } finally {
    signal.onabort = null
    workers.forEach(worker => worker.terminate())
  }
}

export function requestHaloField(
  args: {
    raster: HaloRaster
    ground: HaloGroundGrid
    projector: HaloProjector
    input: HaloFieldInput
  },
  onProgress?: (done01: number) => void,
  mobile = false,
): { key: string; field: Promise<Uint16Array>; release: () => void } {
  const key = haloFieldCacheKey(args)
  let hit = cache.get(key)
  if (!hit) {
    // Limit CPU pressure during terrain refinement and serialize site changes.
    const cores = typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency || 1
    const count = mobile || cores < 6 ? 1 : cores >= 8 ? 3 : 2
    const controller = new AbortController()
    const field = queue.then(() => runInWorkers(args.input, count, controller.signal, value => {
      job.progress = value
      job.listeners.forEach(listener => listener(value))
    }))
    const job: Job = { field, progress: 0, listeners: new Set(), controller, users: 0, settled: false }
    hit = job
    queue = field.then(() => {
      job.settled = true
      job.progress = 1
    }, () => {
      if (cache.get(key) === job) cache.delete(key)
    }).finally(() => job.listeners.clear())
  }
  cache.delete(key)
  cache.set(key, hit)
  if (onProgress) {
    if (hit.progress < 1) hit.listeners.add(onProgress)
    onProgress(hit.progress)
  }
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  const job = hit
  job.users++
  let released = false
  return { key, field: job.field, release() {
    if (released) return
    released = true
    if (onProgress) job.listeners.delete(onProgress)
    if (--job.users === 0 && !job.settled) {
      if (cache.get(key) === job) cache.delete(key)
      job.controller.abort()
    }
  } }
}
