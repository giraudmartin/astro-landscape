import { describe, expect, it, vi } from 'vitest'
import {
  CRASH_CAP_MS,
  clearQualityCaps,
  clearSceneActive,
  consumeCrashMarker,
  createAdaptivePixelRatio,
  createViewMotion,
  isSoftwareRendererName,
  lowerTerrainQuality,
  markSceneActive,
  memoryCapQuality,
  readQualityCaps,
  recordContextLost,
  resolveSessionQuality,
  supportsHighTerrain,
} from '../deviceGuard'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    size: () => map.size,
  }
}

const hardware = { software: false, maxTextureSize: 16384, renderer: 'ANGLE (NVIDIA)' }

describe('device guard', () => {
  it('requires confirmed memory and hardware texture support for high on phones', () => {
    expect(supportsHighTerrain({ ...hardware, maxTextureSize: 4096 }, 8)).toBe(true)
    expect(supportsHighTerrain(hardware, 4)).toBe(false)
    expect(supportsHighTerrain(hardware, undefined)).toBe(false)
    expect(supportsHighTerrain(null, 8)).toBe(false)
    expect(supportsHighTerrain({ ...hardware, software: true }, 8)).toBe(false)
    expect(supportsHighTerrain({ ...hardware, maxTextureSize: 2048 }, 8)).toBe(false)
  })

  it('recognises software rasterizers', () => {
    expect(isSoftwareRendererName('Google SwiftShader')).toBe(true)
    expect(isSoftwareRendererName('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true)
    expect(isSoftwareRendererName('ANGLE (Microsoft Basic Render Driver Direct3D11)')).toBe(true)
    expect(isSoftwareRendererName('ANGLE (NVIDIA GeForce RTX 3070 Direct3D11)')).toBe(false)
    expect(isSoftwareRendererName('Apple GPU')).toBe(false)
  })

  it('never goes below low', () => {
    expect(lowerTerrainQuality('high')).toBe('standard')
    expect(lowerTerrainQuality('medium')).toBe('low')
    expect(lowerTerrainQuality('low')).toBe('low')
  })

  it('caps by device memory and texture limit', () => {
    expect(memoryCapQuality(8, 16384)).toBeNull()
    expect(memoryCapQuality(undefined, 16384)).toBeNull()
    expect(memoryCapQuality(4, 16384)).toBe('medium')
    expect(memoryCapQuality(2, 16384)).toBe('low')
    expect(memoryCapQuality(0.5, undefined)).toBe('low')
    expect(memoryCapQuality(8, 2048)).toBe('standard')
    expect(memoryCapQuality(8, 1024)).toBe('low')
  })

  it('takes the lowest cap and never raises an explicit low choice', () => {
    const now = 1_000_000
    expect(resolveSessionQuality('high', { gpu: hardware, caps: {}, now })).toEqual({
      requested: 'high', quality: 'high', reason: null, maxPixelRatio: null,
    })
    expect(
      resolveSessionQuality('high', { gpu: { ...hardware, software: true }, caps: {}, now }),
    ).toEqual({ requested: 'high', quality: 'low', reason: 'software', maxPixelRatio: 1 })
    // Already low: no notice, but software still renders at DPR 1.
    expect(
      resolveSessionQuality('low', { gpu: { ...hardware, software: true }, caps: {}, now }),
    ).toEqual({ requested: 'low', quality: 'low', reason: null, maxPixelRatio: 1 })
    expect(
      resolveSessionQuality('high', { gpu: hardware, deviceMemoryGb: 4, caps: { contextLost: 'standard' }, now })
        .reason,
    ).toBe('memory')
    expect(
      resolveSessionQuality('high', { gpu: hardware, caps: { contextLost: 'standard' }, now }),
    ).toMatchObject({ quality: 'standard', reason: 'contextLost' })
    expect(
      resolveSessionQuality('high', { gpu: hardware, caps: { crash: { quality: 'medium', until: now - 1 } }, now })
        .quality,
    ).toBe('high')
    expect(
      resolveSessionQuality('high', { gpu: hardware, caps: { crash: { quality: 'medium', until: now + 1 } }, now }),
    ).toMatchObject({ quality: 'medium', reason: 'crash' })
  })

  it('keeps a context-loss cap until an explicit choice', () => {
    const storage = memoryStorage()
    recordContextLost('high', storage)
    expect(readQualityCaps(storage).contextLost).toBe('standard')
    recordContextLost('standard', storage)
    expect(readQualityCaps(storage).contextLost).toBe('medium')
    // A loss at a higher level never lifts the existing cap.
    recordContextLost('high', storage)
    expect(readQualityCaps(storage).contextLost).toBe('medium')
    clearQualityCaps(storage)
    expect(readQualityCaps(storage)).toEqual({})
    expect(storage.size()).toBe(0)
  })

  it('turns a leftover scene mark into a two-hour crash cap', () => {
    const storage = memoryStorage()
    const t0 = 5_000_000
    markSceneActive('high', t0, storage)
    consumeCrashMarker(t0 + 30_000, storage)
    expect(readQualityCaps(storage).crash).toEqual({ quality: 'standard', until: t0 + 30_000 + CRASH_CAP_MS })
    // Consumed: a second start does not stack another level.
    consumeCrashMarker(t0 + 60_000, storage)
    expect(readQualityCaps(storage).crash?.quality).toBe('standard')

    const clean = memoryStorage()
    markSceneActive('high', t0, clean)
    clearSceneActive(clean)
    consumeCrashMarker(t0 + 1_000, clean)
    expect(readQualityCaps(clean)).toEqual({})

    const stale = memoryStorage()
    markSceneActive('high', t0, stale)
    consumeCrashMarker(t0 + CRASH_CAP_MS + 1, stale)
    expect(readQualityCaps(stale)).toEqual({})

    const floor = memoryStorage()
    markSceneActive('low', t0, floor)
    consumeCrashMarker(t0 + 1_000, floor)
    expect(readQualityCaps(floor).crash?.quality).toBe('low')
  })

  it('steps the pixel ratio down on sustained slow frames and back up when steady', () => {
    const dpr = createAdaptivePixelRatio(2)
    let t = 0
    const run = (ms: number, dt: number) => {
      const changes: number[] = []
      for (const end = t + ms; t < end; ) {
        t += dt
        const next = dpr.frame(dt, t)
        if (next != null) {
          changes.push(next)
          break
        }
      }
      return changes
    }
    expect(run(1_900, 40)).toEqual([])
    expect(run(400, 40)).toEqual([1.75])
    expect(dpr.ratio).toBe(1.75)
    // Short spikes under the p95 do not move it.
    expect(run(1_000, 16)).toEqual([])
    // A steady 5 s at vsync climbs back one step.
    expect(run(5_000, 16.7)).toEqual([2])
    // Slow again right after the climb: drop, and climbing is blocked.
    expect(run(2_200, 40)).toEqual([1.75])
    expect(run(30_000, 16.7)).toEqual([])
    dpr.restoreMax()
    expect(dpr.ratio).toBe(2)
  })

  it('keeps the previous zero-based p95 boundary, including ties at 25 ms', () => {
    for (const slow of [4, 5, 6]) {
      const dpr = createAdaptivePixelRatio(2)
      let next = null
      for (let i = 0; i < 100; i++) {
        next = dpr.frame(i < slow ? 26 : 25, i * 2000 / 99)
      }
      expect(next).toBe(slow >= 5 ? 1.75 : null)
    }
  })

  it('starts mobile at 1.5 and earns higher resolution on sustained fast frames', () => {
    const dpr = createAdaptivePixelRatio(2, 1.5)
    expect(dpr.ratio).toBe(1.5)
    for (let t = 0; t <= 10_000; t += 16) dpr.frame(16, t)
    expect(dpr.ratio).toBe(2)
    expect(createAdaptivePixelRatio(1.25, 1.5).ratio).toBe(1.25)
  })

  it('never goes under 1', () => {
    const dpr = createAdaptivePixelRatio(1.5)
    let t = 0
    const seen: number[] = []
    for (let i = 0; i < 2_000; i++) {
      t += 50
      const next = dpr.frame(50, t)
      if (next != null) seen.push(next)
    }
    expect(seen).toEqual([1.25, 1])
    expect(dpr.ratio).toBe(1)
  })
})

it('wakes once after the last camera movement and cancels on teardown', () => {
  vi.useFakeTimers()
  try {
    const wake = vi.fn()
    const motion = createViewMotion(wake)
    motion.mark()
    vi.advanceTimersByTime(110)
    motion.mark()
    vi.advanceTimersByTime(149)
    expect(motion.active()).toBe(true)
    expect(wake).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(motion.active()).toBe(false)
    expect(wake).toHaveBeenCalledTimes(1)
    motion.mark()
    motion.dispose()
    vi.advanceTimersByTime(500)
    expect(wake).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
