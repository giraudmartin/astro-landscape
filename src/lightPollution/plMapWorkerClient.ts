import type { NativeRasterWindow } from './sampleFromCog'

// At most one job per worker. Keep the input available for browsers without
// a working OffscreenCanvas or module worker implementation.
const idleWorkers: Worker[] = []
let supported = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'

export async function workerPng(z: number, x: number, y: number, win: NativeRasterWindow) {
  if (!supported) return null
  let worker: Worker | undefined
  try {
    worker = idleWorkers.pop() ?? new Worker(new URL('./plMap.worker.ts', import.meta.url), { type: 'module' })
    const active = worker
    const result = await new Promise<ArrayBuffer | null>((resolve) => {
      active.onmessage = event => resolve(event.data)
      active.onerror = active.onmessageerror = () => resolve(null)
      active.postMessage({ z, x, y, win })
    })
    if (result) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      idleWorkers.push(worker)
      return result
    }
  } catch {
    // Use the same renderer on the main thread.
  }
  worker?.terminate()
  supported = false
  return null
}
